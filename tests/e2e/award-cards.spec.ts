import { expect, test } from "@playwright/test";
import type { Dashboard, EventState } from "../../supabase/functions/_shared/contracts";
import { env } from "../integration/helpers";
import { fixture } from "./notebook-fixture";

for (const role of ["employee", "preview"] as const) {
  test(`top five gratitude cards and reviewed messages on the ${role} screen`, async ({ page }) => {
    const nominees = [
      { name: "윤가람", department: "사원", votes: 5, place: 1 },
      { name: "최다온", department: "과장", votes: 3, place: 2 },
      { name: "김나래", department: "부장", votes: 3, place: 2 },
      { name: "강다인", department: "과장", votes: 3, place: 2 },
      { name: "박소담", department: "주임", votes: 1, place: 5 },
    ];
    const standings = nominees.map((nominee, i) => ({
      id: crypto.randomUUID(),
      ...nominee,
      reasons: i === 4 ? [] : [`함께해 주셔서 고맙습니다 ${i + 1}`, "늘 도와주셨어요."],
    }));
    const state: EventState = {
      phase: "AWARDS",
      revision: 3,
      paused: false,
      tree_open: false,
      editing_locked: true,
      payload: { standings },
    };
    if (role === "employee") {
      await fixture(page, undefined, { state });
      await page.goto("/#/event");
    } else {
      await page.clock.install();
      const data: Dashboard = {
        settings: {
          enabled: true,
          require_admin_mfa: false,
          event_start_at: null,
          deletion_date: null,
          started_at: null,
          survey_open: false,
          nomination_open: false,
          forest_multiple: false,
          welcome: "",
          ending: "",
          logo_path: null,
        },
        state,
        employees: [],
        surveys: [],
        nominations: [],
        reviews: [],
        card_reviews: [],
        questions: [],
        rounds: [],
        tastes: [],
        recaps: [],
        winners: [],
        logs: [],
        rehearsal: null,
      };
      await page.route("**/functions/v1/portal", (route) => route.fulfill({ json: data }));
      await page.goto("/#/admin");
      await page.getByLabel("관리자 이메일").fill(env.ADMIN_EMAIL);
      await page.getByLabel("비밀번호", { exact: true }).fill(env.ADMIN_PASSWORD);
      await page.getByRole("button", { name: "운영 화면으로" }).click();
    }
    const cards = page.getByRole("list", { name: "고마운 동료 순위" }).getByRole("button");
    await expect(cards).toHaveCount(5);
    await expect(cards.locator("strong")).toHaveText(["윤가람", "김나래", "강다인", "최다온", "박소담"]);
    await expect(page.getByText("늘 도와주셨어요.")).toHaveCount(0);
    await cards.first().scrollIntoViewIfNeeded();
    await page
      .getByRole("list", { name: "고마운 동료 순위" })
      .screenshot({ path: `artifacts/screens/award-cards/${role}.png` });
    for (const [i, row] of standings.entries()) {
      const card = cards.filter({ hasText: row.name });
      await expect(card).toContainText(`${row.place}위`);
      await card.click();
      const dialog = page.getByRole("dialog", { name: `${row.name} · 추천 이유` });
      await expect(dialog).toBeVisible();
      if (i === 4) await expect(dialog).toContainText("공개된 추천 이유가 아직 없습니다.");
      else await expect(dialog.getByRole("listitem")).toHaveText(row.reasons);
      if (i === 0) await dialog.screenshot({ path: `artifacts/screens/award-cards/${role}-reasons.png` });
      await page.keyboard.press("Escape");
      await expect(card).toBeFocused();
    }
    await cards.filter({ hasText: "윤가람" }).click();
    async function refresh() {
      state.revision++;
      if (role === "employee") await page.evaluate(() => window.dispatchEvent(new Event("online")));
      else await page.clock.fastForward(21000);
    }
    state.payload.standings = standings.map((row, i) => (i === 0 ? { ...row, reasons: [] } : row));
    await refresh();
    await expect(page.getByRole("dialog")).toContainText("공개된 추천 이유가 아직 없습니다.");
    state.payload.standings = standings.slice(1);
    await refresh();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(cards).toHaveCount(4);
    const tied = standings.map((row) => ({ ...row, votes: 2, place: 1 }));
    state.payload.standings = tied.map((row) =>
      row.name === "강다인" ? { ...row, department: "대리" } : row,
    );
    await refresh();
    await expect(cards.locator("strong")).toHaveText(["김나래", "최다온", "강다인", "박소담", "윤가람"]);
    const otherTitles = ["사원", "책임연구원", "반장", "상무", "팀장"];
    state.payload.standings = tied.map((row, i) => ({ ...row, department: otherTitles[i] ?? "" }));
    await refresh();
    await expect(cards.locator("strong")).toHaveText(["윤가람", "강다인", "김나래", "박소담", "최다온"]);
  });
}
