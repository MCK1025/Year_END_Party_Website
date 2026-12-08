import { expect, type Page, test } from "@playwright/test";
import { publicTreeFixture } from "./public-tree-fixture";

async function freeBrowsing(page: Page, total = 2) {
  await publicTreeFixture(page, total, { revision: 2, phase: "COMPLETED" });
  await page.goto("/#/event");
  await expect(page.getByText("공개된 회고 장면이 아직 없습니다.")).toBeVisible();
  return page
    .getByRole("navigation", { name: "자유 관람 콘텐츠" })
    .getByRole("link", { name: "이야기 트리" });
}

test("the first visit to the free-browsing tree stays readable when additional script downloads fail", async ({
  page,
}) => {
  const tree = await freeBrowsing(page);
  await page.route("**/*", (route) =>
    route.request().resourceType() === "script" ? route.abort() : route.fallback(),
  );
  await tree.click();
  await expect(page.locator(".paper-fir")).toBeVisible();
  await expect(page.getByText("2개의 이야기")).toBeVisible();
  await page.getByRole("button", { name: /이야기 01 열기/ }).click();
  await expect(page.getByRole("dialog", { name: "이야기 쪽지" })).toHaveText(
    /^고마운 점\s*가상의 겨울 이야기 2$/,
  );
  await page
    .getByRole("dialog")
    .screenshot({ path: "artifacts/screens/public-tree-date/anonymous-note.png" });
  await page.getByRole("button", { name: "트리로 돌아가기" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

for (const recovery of ["button", "reconnect"] as const) {
  test(`a failed second branch recovers by ${recovery} on the same published revision`, async ({ page }) => {
    const tree = await freeBrowsing(page, 31);
    await tree.click();
    const next = page.getByRole("button", { name: "다음 이야기들" });
    await expect(next).toBeVisible();
    let failing = true;
    await page.route("**/functions/v1/portal", (route) =>
      failing && route.request().postDataJSON().action === "forest_tree"
        ? route.fulfill({ status: 503, json: { error: "이야기 연결 일시 중단" } })
        : route.fallback(),
    );
    await next.click();
    await expect(page.getByText("이야기 연결 일시 중단")).toBeVisible();
    await expect(page.locator(".tree-ornament")).toHaveCount(0);
    await expect(page.getByText(/양말이나 선물을 눌러/)).toHaveCount(0);
    if (recovery === "button") {
      await page.locator(".message-tree").screenshot({
        path: "artifacts/screens/free-tree-recovery/failed-branch.png",
        animations: "disabled",
      });
    }
    failing = false;
    if (recovery === "button") await page.getByRole("button", { name: "이야기 다시 불러오기" }).click();
    else await page.evaluate(() => window.dispatchEvent(new Event("online")));
    await expect(page.getByText(/양말이나 선물을 눌러/)).toBeVisible();
    await page.getByRole("button", { name: /이야기 31 열기/ }).click();
    await expect(page.getByRole("dialog")).toContainText("가상의 겨울 이야기 1");
  });
}

test("completion opens the home and a delayed tree read cannot outlive publication", async ({ page }) => {
  const publication: { revision: number; open: boolean; phase: "WAITING" | "COMPLETED" } = {
    revision: 1,
    open: true,
    phase: "WAITING",
  };
  await publicTreeFixture(page, 2, publication);
  await page.goto("/#/event");
  await expect(page.getByText("2개의 이야기")).toBeVisible();
  publication.revision++;
  publication.phase = "COMPLETED";
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("공개된 회고 장면이 아직 없습니다.")).toBeVisible();

  let release = () => {};
  const delayed = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/functions/v1/portal", async (route) => {
    if (route.request().postDataJSON().action === "forest_tree") await delayed;
    await route.fallback();
  });
  const treeRead = page.waitForRequest(
    (r) => r.url().includes("/functions/v1/portal") && r.postDataJSON()?.action === "forest_tree",
  );
  await page.locator('.afterparty-link[href="#/tree"]').click();
  await treeRead;
  await expect(page.locator(".paper-fir")).toBeVisible();
  publication.revision++;
  publication.open = false;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(page.getByText("공개 트리는 관리자가 승인한 뒤 열립니다.")).toBeVisible();
  const arrived = page.waitForResponse(
    (r) => r.url().includes("/functions/v1/portal") && r.request().postDataJSON()?.action === "forest_tree",
  );
  release();
  await arrived;
  await expect(page.locator(".message-tree")).toHaveCount(0);
});
