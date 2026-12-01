import { expect, type Page, test } from "@playwright/test";
import type { Dashboard } from "../../supabase/functions/_shared/contracts";
import { requestSchema } from "../../supabase/functions/_shared/requests";

const food = {
  id: "11111111-1111-4111-8111-111111111111",
  question_id: "food",
  prompt: "함께 먹고 싶은 음식은?",
  results: [{ label: "고기", count: 3 }],
  approved: true,
};
const hobby = {
  id: "22222222-2222-4222-8222-222222222222",
  question_id: "hobby",
  prompt: "즐겨 하는 취미는?",
  results: [{ label: "독서", count: 2 }],
  approved: true,
};

async function openAdmin(page: Page) {
  const data: Dashboard = {
    settings: {
      enabled: true,
      require_admin_mfa: false,
      event_start_at: null,
      started_at: null,
      deletion_date: null,
      survey_open: true,
      nomination_open: true,
      forest_multiple: false,
      welcome: "",
      ending: "",
      logo_path: null,
    },
    employees: [],
    surveys: [],
    nominations: [],
    reviews: [],
    card_reviews: [],
    rounds: [],
    recaps: [],
    winners: [],
    logs: [],
    questions: [food, hobby].map((t, i) => ({
      id: t.question_id,
      prompt: t.prompt,
      sort_order: i,
      active: true,
      choices: [],
    })),
    tastes: [food, hobby],
    state: {
      phase: "TASTES",
      paused: false,
      revision: 2,
      editing_locked: true,
      tree_open: false,
      payload: { taste_id: food.id, question: food.prompt },
    },
    rehearsal: null,
  };
  const user = {
    id: food.id,
    email: "organizer@example.invalid",
    aud: "authenticated",
    role: "authenticated",
    is_anonymous: false,
    app_metadata: {},
    user_metadata: {},
    factors: [],
    created_at: "2026-12-01T00:00:00Z",
  };
  const token = Buffer.from(
    JSON.stringify({
      sub: user.id,
      role: user.role,
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  ).toString("base64url");
  await page.route("**/rest/v1/guest_music_policy?*", (route) =>
    route.fulfill({ json: { muted: false, revision: 0 } }),
  );
  await page.route("**/auth/v1/**", (route) =>
    route.fulfill({
      json: route.request().url().includes("/token")
        ? {
            access_token: `e30.${token}.fixture`,
            refresh_token: "test",
            token_type: "bearer",
            expires_in: 3600,
            user,
          }
        : user,
    }),
  );
  await page.route("**/functions/v1/portal", (route) => {
    const request = requestSchema.parse(route.request().postDataJSON());
    if (request.action === "dashboard") return route.fulfill({ json: data });
    if (request.action === "taste") {
      const saved = {
        ...request.payload,
        id: request.payload.id ?? crypto.randomUUID(),
        results: request.payload.results ?? hobby.results,
      };
      data.tastes = [...data.tastes.filter((t) => t.id !== saved.id), saved];
      return route.fulfill({ json: { ok: true } });
    }
    if (request.action === "command") {
      const taste = data.tastes.find((t) => t.id === request.payload.taste_id);
      if (!taste) throw new Error("Missing taste ID in command");
      data.state.payload = {
        taste_id: taste.id,
        question: taste.prompt,
        ...(request.payload.command === "taste_reveal" && { results: taste.results }),
      };
      data.state.revision++;
      return route.fulfill({ json: data.state });
    }
    throw new Error(`Unexpected action ${request.action}`);
  });
  await page.goto("/#/admin");
  await page.getByLabel("관리자 이메일").fill(user.email);
  await page.getByLabel("비밀번호", { exact: true }).fill("test-password");
  await page.getByRole("button", { name: "운영 화면으로" }).click();
  await expect(page.getByLabel("공개할 취향")).toBeVisible();
  return data;
}

test("changing a survey updates the default prompt and requires fresh results before approval", async ({
  page,
}) => {
  const data = await openAdmin(page);
  await page.getByRole("button", { name: "취향 통계", exact: true }).click();
  const create = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "새로운 취향 질문" }) });
  await create.getByLabel("집계할 설문").selectOption("hobby");
  await expect(create.getByLabel("직원에게 보여줄 질문")).toHaveValue(hobby.prompt);
  const width = page.viewportSize()?.width;
  await create.screenshot({ path: `artifacts/screens/taste-approval/new-source-${width}.png` });

  const old = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: food.prompt, exact: true }) });
  await old.getByLabel("집계할 설문").selectOption("hobby");
  await expect(old.getByLabel("직원에게 보여줄 질문")).toHaveValue(hobby.prompt);
  await expect(old.getByLabel("항목 1", { exact: true })).toHaveCount(0);
  await expect(old.getByRole("button", { name: "검수 결과 저장" })).toBeDisabled();
  await old.screenshot({ path: `artifacts/screens/taste-approval/changed-source-${width}.png` });
  await old.getByLabel("직원에게 보여줄 질문").fill("퇴근 뒤 가장 즐기는 일은?");
  await old.getByRole("button", { name: "최신 답변으로 다시 집계" }).click();
  const fresh = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "퇴근 뒤 가장 즐기는 일은?" }) });
  await expect(fresh.getByLabel("항목 1", { exact: true })).toHaveValue("독서");
  expect(data.tastes.find((t) => t.id === food.id)?.approved).toBe(false);
  await fresh.getByLabel("인원", { exact: true }).fill("0");
  await fresh.getByRole("button", { name: "최신 답변으로 다시 집계" }).click();
  await expect(fresh.getByLabel("인원", { exact: true })).toHaveValue("2");
  await fresh.getByLabel("인원", { exact: true }).fill("1");
  await fresh.getByRole("button", { name: "검수 결과 저장" }).click();
  await expect
    .poll(() => data.tastes.find((t) => t.id === food.id))
    .toEqual({
      ...hobby,
      id: food.id,
      prompt: "퇴근 뒤 가장 즐기는 일은?",
      results: [{ label: "독서", count: 1 }],
    });
});

test("reveals only the selected approved taste whose question is already live", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await openAdmin(page);
  const selected = page.getByLabel("공개할 취향");
  const reveal = page.getByRole("button", { name: "결과 공개", exact: true });
  await expect(selected).toHaveValue(food.id);
  await selected.selectOption(hobby.id);
  await expect(reveal).toBeDisabled();
  const width = page.viewportSize()?.width;
  await page.screenshot({
    path: `artifacts/screens/taste-approval/pending-question-${width}.png`,
    fullPage: true,
  });
  await page.getByRole("button", { name: "질문 먼저 공개" }).click();
  const preview = page.locator(".progress-preview");
  await expect(preview.getByRole("heading", { name: hobby.prompt })).toBeVisible();
  await expect(preview.getByText("독서")).toHaveCount(0);
  await reveal.click();
  await page.getByRole("dialog").getByRole("button", { name: "확인" }).click();
  await expect(preview.getByText("독서")).toBeVisible();
  await expect(preview.getByText("2명")).toBeVisible();
  await expect(preview.getByText("고기")).toHaveCount(0);
  await preview.screenshot({ path: `artifacts/screens/taste-approval/revealed-${width}.png` });
});
