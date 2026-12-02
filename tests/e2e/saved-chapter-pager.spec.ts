import { expect, test } from "@playwright/test";
import { fixture } from "./notebook-fixture";

test.use({ reducedMotion: "reduce" });
const complete = { survey: true, nomination: true, tree: true };
const chapters = ["나의 이야기", "고마운 동료", "이야기 트리"] as const;

for (const missing of ["survey", "nomination", "tree", "newQuestion"] as const) {
  test(`all three entry pages hide their pager when ${missing} is unsaved`, async ({ page }) => {
    await fixture(page, undefined, {
      savedEntries: { ...complete, [missing]: false },
      extraQuestions: missing === "newQuestion" ? 1 : 0,
      phase: "WAITING",
    });
    await page.goto("/#/event");
    const pager = page.locator(".book-pager a");
    await expect(pager).toHaveCount(1);
    for (const name of chapters) {
      await page.getByRole("link", { name, exact: true }).click();
      await expect(page.getByRole("region", { name, exact: true })).toBeVisible();
      await expect(pager).toHaveCount(0);
    }
  });
}

test("saved submissions unlock navigation; drafts, failed saves and reverting changes apply across chapters", async ({
  page,
}) => {
  await fixture(page, undefined, { savedEntries: complete, forestMultiple: true, phase: "WAITING" });
  await page.goto("/#/survey");
  const pager = page.locator(".book-pager a");
  await expect(pager).toHaveCount(1);
  const survey = page.getByLabel("어릴 적 나의 꿈은?");
  const original = await survey.inputValue();
  await survey.fill("아직 저장하지 않은 새 답변");
  await expect(pager).toHaveCount(0);
  await page.getByRole("link", { name: "고마운 동료", exact: true }).click();
  await expect(pager).toHaveCount(0);
  await page.getByRole("link", { name: "나의 이야기", exact: true }).click();
  await expect(survey).toHaveValue("아직 저장하지 않은 새 답변");
  await survey.fill(original);
  await expect(pager).toHaveCount(1);
  await page.getByRole("link", { name: "다음 장 →" }).click();
  await expect(pager).toHaveCount(2);
  await page.getByRole("button", { name: "추천 수정하기" }).click();
  await page.getByLabel("고마운 이유 (선택)").fill("오늘도 고맙습니다. 작성 중인 이유입니다.");
  await expect(pager).toHaveCount(0);
  await page.getByRole("button", { name: "수정 취소" }).click();
  await expect(pager).toHaveCount(2);
  await page.getByRole("link", { name: "다음 장 →" }).click();
  const body = page.getByLabel("혜성식품에게 전하고 싶은 말");
  await body.fill("두 번째 이야기 초안");
  await expect(pager).toHaveCount(0);
  await page.route("**/functions/v1/portal", (route) =>
    route.request().postDataJSON().action === "forest_post"
      ? route.fulfill({ status: 503, json: { error: "이야기를 저장하지 못했습니다." } })
      : route.fallback(),
  );
  await page.getByRole("button", { name: "익명으로 마음 남기기" }).click();
  await expect(page.getByRole("alert")).toContainText("저장하지 못했습니다");
  await expect(body).toHaveValue("두 번째 이야기 초안");
  await expect(pager).toHaveCount(0);
  await body.fill("");
  await expect(pager).toHaveCount(2);
});

test("a route alias and a competing single-story save cannot bypass or permanently block the pager", async ({
  page,
}) => {
  const savedEntries = { ...complete, tree: false };
  await fixture(page, undefined, { savedEntries, phase: "WAITING" });
  await page.goto("/#/%46oReSt/");
  const body = page.getByLabel("혜성식품에게 전하고 싶은 말");
  await body.fill("이 기기에 남은 초안");
  const pager = page.locator(".book-pager a");
  await expect(pager).toHaveCount(0);
  await page.route("**/functions/v1/portal", (route) => {
    if (route.request().postDataJSON().action !== "forest_post") return route.fallback();
    savedEntries.tree = true;
    return route.fulfill({ status: 409, json: { error: "이미 마음을 남기셨습니다." } });
  });
  await page.getByRole("button", { name: "익명으로 마음 남기기" }).click();
  const discard = page.getByRole("button", { name: "저장할 수 없는 이야기 초안 취소" });
  await expect(discard).toBeVisible();
  await expect(pager).toHaveCount(0);
  await discard.click();
  await expect(pager).toHaveCount(2);
});
