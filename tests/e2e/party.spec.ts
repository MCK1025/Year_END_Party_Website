import { expect, type Page, type Route, test } from "@playwright/test";
import postgres from "postgres";
import { okSchema } from "../../supabase/functions/_shared/contracts";
import { admin, call, command, dashboard, env, eventDate, signAdmin } from "../integration/helpers";
import { openLogin } from "./invitation-helper";

const sql = postgres(env.DB_URL ?? "postgresql://postgres:postgres@127.0.0.1:54322/postgres");
async function holdAwardsRead(reader: Page, action: "bootstrap" | "dashboard") {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  let claimed = false;
  let delivered: Promise<void> | undefined;
  const portal = "**/functions/v1/portal";
  const intercept = async (route: Route) => {
    if (claimed || route.request().postDataJSON().action !== action) return route.continue();
    claimed = true;
    const response = await route.fetch();
    expect((await response.json()).state.phase).toBe("AWARDS");
    delivered = reader.waitForEvent("requestfinished", (req) => req === route.request()).then(() => {});
    await gate;
    await route.fulfill({ response });
  };
  await reader.route(portal, intercept);
  if (action === "bootstrap") await reader.evaluate(() => window.dispatchEvent(new Event("online")));
  else await reader.getByRole("button", { name: "새로고침", exact: true }).click();
  await expect.poll(() => Boolean(delivered)).toBe(true);
  return async () => {
    release();
    await delivered;
    await reader.unroute(portal, intercept);
    await reader.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
  };
}
test.beforeAll(async () => {
  await signAdmin();
  await sql`delete from public.surveys where employee_id=(select id from private.employees where employee_no='TEST-001')`;
  await sql`delete from public.forest_posts where id in (
    select o.post_id from private.forest_owners o join private.employees e on e.id=o.employee_id
    where e.employee_no='TEST-001')`;
  await sql`delete from private.forest_limits where employee_id=(select id from private.employees where employee_no='TEST-001')`;
  await sql`update private.settings set started_at=null,enabled=true,survey_open=true,nomination_open=true`;
  await command("waiting");
  await eventDate(false);
  await sql`delete from private.login_attempts`;
  await sql`delete from public.nominations`;
});
test.afterAll(async () => {
  await sql.end();
});

test("guest saves a story, then sees organizer reveals live through the ending", async ({
  page,
  browser,
}) => {
  // Given: a genuine mobile browser, a separate organizer session, five synthetic employees.
  await openLogin(page);
  await page.getByLabel("비밀번호", { exact: true }).fill("900101");
  await page.getByRole("button", { name: "우리의 자리로" }).click();
  await expect(page.getByRole("link", { name: "나의 이야기" })).toBeVisible();
  await page.getByRole("link", { name: "나의 이야기" }).click();
  const pagerLinks = page.locator(".book-pager a");
  await expect(pagerLinks).toHaveCount(0);
  await page.getByLabel("오늘 가장 먹고 싶은 음식은?").selectOption("고기");
  await page.getByLabel("퇴근 뒤, 나를 가장 나답게 만드는 취미는?").selectOption("운동");
  await page.getByLabel("최근 즐겨보는 유튜브 채널은?").fill("가상 산책 채널");
  await page.getByLabel("어릴 적 나의 꿈은?").fill("우주를 걷는 사람");
  await page.getByLabel("동료들이 아직 모르는 나의 반전은?").fill("새벽에 빵을 굽습니다");
  await page.getByLabel("올해, 오래 기억하고 싶은 순간은?").fill("함께 끝낸 첫 프로젝트");
  await expect(page.getByRole("checkbox")).toHaveCount(0);
  await page.getByRole("button", { name: "이야기 저장하고 다음으로" }).click();
  await expect(page.getByLabel("추천할 동료")).toBeVisible();
  await expect(pagerLinks).toHaveCount(0);
  const d = await dashboard();
  const colleague = d.employees.find((e) => e.employee_no === "TEST-002");
  const self = d.employees.find((e) => e.employee_no === "TEST-001");
  if (!colleague || !self) throw new Error("Missing local fixtures");
  await page.getByLabel("추천할 동료").selectOption(colleague.id);
  await expect(page.getByLabel("고마운 이유 (선택)")).toBeEmpty();
  await page.getByRole("button", { name: "마음을 전하고 이야기 트리로" }).click();
  await expect(page.getByRole("heading", { name: "혜성식품 이야기 트리" })).toBeVisible();
  await expect(pagerLinks).toHaveCount(0);
  await page.getByLabel("혜성식품에게 전하고 싶은 말").fill("함께해서 고마운 한 해였습니다.");
  await expect(pagerLinks).toHaveCount(0);
  await page.getByRole("button", { name: "익명으로 마음 남기기" }).click();
  await expect(pagerLinks).toHaveCount(2);
  await page.reload();
  await expect(pagerLinks).toHaveCount(2);
  const body = page.getByLabel("혜성식품에게 전하고 싶은 말");
  await page.getByRole("button", { name: "내 글 삭제하기" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "확인", exact: true }).click();
  await expect(body).toBeVisible();
  await expect(pagerLinks).toHaveCount(0);
  const pager = page.locator(".book-pager");
  await pager.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "artifacts/screens/saved-pager/forest-incomplete.png" });
  await body.fill("서로를 응원하는 한 해가 되기를 바랍니다.");
  await page.getByRole("button", { name: "익명으로 마음 남기기" }).click();
  await expect(pagerLinks).toHaveCount(2);
  await pager.scrollIntoViewIfNeeded();
  await page.screenshot({ path: "artifacts/screens/saved-pager/forest-complete.png" });
  await page.getByRole("link", { name: "다음 장 →" }).click();
  await expect(page).toHaveURL(/#\/event$/);
  await expect(page.getByText("당신의 이야기가 잘 도착했습니다.")).toBeVisible();
  await page.reload();
  await expect(page.getByText("설문 저장 완료 · 동료 추천 저장 완료")).toBeVisible();
  // When: organizer publishes real content via the same server used by the admin UI.
  await call(
    admin,
    {
      action: "recap",
      payload: { caption: "함께 완성한, 우리의 첫 장면", asset_path: null, published: true, sort_order: 1 },
    },
    okSchema,
  );
  await call(
    admin,
    {
      action: "round",
      payload: {
        employee_id: self.id,
        question_keys: ["dream", "surprise", "moment"],
        hints: ["우주를 걷는 사람", "새벽에 빵을 굽습니다", "함께 끝낸 첫 프로젝트"],
        approved: true,
        sort_order: 1,
      },
    },
    okSchema,
  );
  const organizer = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await organizer.goto("/#/admin");
  await organizer.getByLabel("관리자 이메일").fill(env.ADMIN_EMAIL);
  await organizer.getByLabel("비밀번호", { exact: true }).fill(env.ADMIN_PASSWORD);
  await organizer.getByRole("button", { name: "운영 화면으로" }).click();
  await expect(organizer.getByRole("heading", { name: "우리의 저녁을 준비합니다." })).toBeVisible();
  await organizer.getByRole("button", { name: "행사 시작 · 응답 마감" }).click();
  await organizer.getByRole("dialog").getByRole("button", { name: "확인", exact: true }).click();
  await organizer.getByRole("button", { name: "다음 순서 · 1년의 장면들" }).click();
  await organizer.locator(".progress-preview").evaluate((preview) => {
    const observer = new MutationObserver(() => {
      if (!preview.getAnimations().some((animation) => animation.id === "live-page-turn")) return;
      preview.dataset.testTurnObserved = "yes";
      observer.disconnect();
    });
    observer.observe(preview, { childList: true, subtree: true, characterData: true });
  });
  await organizer.getByRole("dialog").getByRole("button", { name: "확인", exact: true }).click();
  await expect(organizer.locator(".progress-preview")).toHaveAttribute("data-test-turn-observed", "yes");
  await expect(page.getByText("함께 완성한, 우리의 첫 장면").first()).toBeVisible({ timeout: 10000 });
  await organizer.getByRole("button", { name: "다음 순서 · 이 사람, 누구일까요?" }).click();
  await organizer.getByRole("dialog").getByRole("button", { name: "확인", exact: true }).click();
  const ready = await dashboard();
  const round = ready.rounds.find(
    (r) => r.approved && r.eligible && r.employee_id === self.id && r.hints[0] === "우주를 걷는 사람",
  );
  if (!round) throw new Error("Round not saved");
  await organizer.getByLabel("출제할 인물").selectOption(round.id);
  await organizer.getByRole("button", { name: "이 인물로 시작" }).click();
  await organizer.getByRole("button", { name: "다음 힌트 공개" }).click();
  // Then: real Realtime visibility, no future hints, refresh recovery, real ending.
  await expect(page.getByText("우주를 걷는 사람", { exact: true })).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("새벽에 빵을 굽습니다", { exact: true })).toHaveCount(0);
  await page.reload();
  await expect(page.getByText("우주를 걷는 사람", { exact: true })).toBeVisible();
  await organizer.getByRole("button", { name: "다음 힌트 공개" }).click();
  await expect(page.getByText("새벽에 빵을 굽습니다", { exact: true })).toBeVisible({ timeout: 10000 });
  await expect(page.getByText("함께 끝낸 첫 프로젝트", { exact: true })).toHaveCount(0);
  await organizer.getByRole("button", { name: "정답 공개", exact: true }).click();
  await organizer.getByRole("dialog").getByRole("button", { name: "확인", exact: true }).click();
  await expect(page.getByRole("heading", { name: "가상직원 하나" })).toBeVisible({ timeout: 10000 });
  await page.locator(".book-surface").screenshot({ path: "artifacts/screens/live-sequence/quiz-answer.png" });
  const lastClue = page.locator("article.hint").filter({ hasText: "올해, 오래 기억하고 싶은 순간은?" });
  await expect(lastClue.getByText("함께 끝낸 첫 프로젝트", { exact: true })).toBeVisible();
  const previousTastes = new Set((await dashboard()).tastes.map((t) => t.id));
  await call(
    admin,
    {
      action: "taste",
      payload: { question_id: "food", prompt: "우리의 저녁 취향은?", results: null, approved: false },
    },
    okSchema,
  );
  const question = (await dashboard()).tastes.find(
    (t) => !previousTastes.has(t.id) && !t.approved && t.prompt === "우리의 저녁 취향은?",
  );
  if (!question) throw Error("Test question was not aggregated");
  const reviewed = question.results.filter((row) => row.label === "고기");
  expect(reviewed).toHaveLength(1);
  await call(
    admin,
    { action: "taste", payload: { ...question, results: reviewed, approved: true } },
    okSchema,
  );
  await Promise.all([
    organizer.waitForResponse(
      (r) => r.url().endsWith("/functions/v1/portal") && r.request().postDataJSON()?.action === "dashboard",
    ),
    organizer.getByRole("button", { name: "새로고침", exact: true }).click(),
  ]);
  await organizer.getByRole("button", { name: "다음 순서 · 우리의 취향" }).click();
  await organizer.getByRole("dialog").getByRole("button", { name: "확인", exact: true }).click();
  await organizer.getByLabel("공개할 취향").selectOption(question.id);
  await organizer.getByRole("button", { name: "질문 먼저 공개" }).click();
  await expect(page.getByRole("heading", { name: "우리의 저녁 취향은?" })).toBeVisible({ timeout: 10000 });
  await organizer.getByRole("button", { name: "결과 공개", exact: true }).click();
  await organizer.getByRole("dialog").getByRole("button", { name: "확인", exact: true }).click();
  await expect(page.getByText("고기", { exact: true })).toBeVisible({ timeout: 10000 });
  await page
    .locator(".book-surface")
    .screenshot({ path: "artifacts/screens/live-sequence/taste-results.png" });
  await organizer.getByRole("button", { name: "다음 순서 · 고마운 동료" }).click();
  await organizer.getByRole("dialog").getByRole("button", { name: "확인", exact: true }).click();
  const awardCard = page.getByRole("button", { name: /1위.*가상직원 둘/ });
  await expect(awardCard).toBeVisible({ timeout: 10000 });
  for (const viewer of [page, organizer]) {
    await viewer.getByRole("button", { name: /1위.*가상직원 둘/ }).click();
    await expect(viewer.getByRole("dialog")).toContainText("공개된 추천 이유가 아직 없습니다.");
    await viewer.getByRole("button", { name: "닫기", exact: true }).click();
  }
  await organizer.getByRole("button", { name: "새로고침", exact: true }).click();
  const endingButton = organizer.getByRole("button", { name: "다음 순서 · 다음 한 걸음" });
  await expect(endingButton).toBeVisible();

  // Both reads start during the awards, but arrive after Realtime and the organizer's command refresh.
  const [releaseAdmin, releaseGuest] = await Promise.all([
    holdAwardsRead(organizer, "dashboard"),
    holdAwardsRead(page, "bootstrap"),
  ]);
  const ending = "다음 한 걸음도, 함께.";
  try {
    await endingButton.click();
    await organizer.getByRole("dialog").getByRole("button", { name: "확인", exact: true }).click();
    await expect(organizer.getByRole("heading", { name: ending })).toBeVisible();
    await expect(page.getByRole("heading", { name: ending })).toBeVisible({ timeout: 10000 });
  } finally {
    await Promise.all([releaseAdmin(), releaseGuest()]);
  }
  await expect(endingButton).toHaveCount(0);
  await expect(organizer.getByRole("heading", { name: ending })).toBeVisible();
  await expect(page.getByRole("heading", { name: ending })).toBeVisible();
  await expect(awardCard).toHaveCount(0);
  await organizer
    .locator(".progress-preview")
    .screenshot({ path: "artifacts/screens/live-sequence/ending-admin.png" });
  await page
    .locator(".book-surface")
    .screenshot({ path: "artifacts/screens/live-sequence/ending-guest.png" });
  await page.reload();
  await expect(page.getByRole("heading", { name: ending })).toBeVisible();

  await organizer.getByRole("button", { name: "행사 종료 및 자유 관람 시작" }).click();
  const finish = organizer.getByRole("dialog");
  await expect(finish.getByRole("button", { name: "확인", exact: true })).toBeDisabled();
  await finish.getByRole("checkbox").check();
  await finish.getByRole("button", { name: "확인", exact: true }).click();
  await expect(page).toHaveURL(/#\/afterparty$/, { timeout: 10000 });
  await page.reload();
  await expect(page.getByRole("navigation", { name: "자유 관람 콘텐츠" })).toBeVisible();
  await page.screenshot({ path: "artifacts/screens/live-sequence/afterparty-guest.png" });
  await expect(organizer.getByText(/자유 관람 · REV/)).toBeVisible();
  await organizer.getByRole("button", { name: "처음부터 다시 진행" }).click();
  await organizer.getByRole("dialog").getByRole("button", { name: "확인", exact: true }).click();
  await expect(page).toHaveURL(/#\/event$/, { timeout: 10000 });
  await expect(page.getByText("설문 저장 완료 · 동료 추천 저장 완료")).toBeVisible();
  await organizer.close();
});
