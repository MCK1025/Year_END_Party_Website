import { expect, test } from "@playwright/test";
import type { Dashboard, EventState } from "../../supabase/functions/_shared/contracts";
import { env } from "../integration/helpers";
import { fixture } from "./notebook-fixture";

for (const role of ["employee", "preview"] as const) {
  test(`top five gratitude cards and reviewed messages on the ${role} screen`, async ({ page }) => {
    const standings = [5, 3, 3, 2, 1].map((votes, i) => ({
      id: crypto.randomUUID(),
      name: `가상동료 ${i + 1}`,
      department: "사원",
      votes,
      place: [1, 2, 2, 4, 5][i] ?? 5,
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
    await expect(page.getByText("늘 도와주셨어요.")).toHaveCount(0);
    await cards.first().scrollIntoViewIfNeeded();
    await page
      .getByRole("list", { name: "고마운 동료 순위" })
      .screenshot({ path: `artifacts/screens/award-cards/${role}.png` });
    for (const [i, row] of standings.entries()) {
      await expect(cards.nth(i)).toContainText(`${row.place}위`);
      await cards.nth(i).click();
      const dialog = page.getByRole("dialog", { name: `${row.name} · 추천 이유` });
      await expect(dialog).toBeVisible();
      if (i === 4) await expect(dialog).toContainText("공개된 추천 이유가 아직 없습니다.");
      else await expect(dialog.getByRole("listitem")).toHaveText(row.reasons);
      if (i === 0) await dialog.screenshot({ path: `artifacts/screens/award-cards/${role}-reasons.png` });
      await page.keyboard.press("Escape");
      await expect(cards.nth(i)).toBeFocused();
    }
    await cards.first().click();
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
  });
}
