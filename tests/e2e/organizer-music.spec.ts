import { expect, test } from "@playwright/test";
import { musicPolicySchema } from "../../supabase/functions/_shared/music";
import { admin, call, env, signAdmin } from "../integration/helpers";

test.use({
  reducedMotion: "reduce",
  launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
});

test("organizer silences playing and newly opened invitations and preserves personal mute on release", async ({
  browser,
  page,
}) => {
  await signAdmin();
  const read = async () => {
    const { data } = await admin.from("guest_music_policy").select("muted,revision").single();
    return musicPolicySchema.parse(data);
  };
  const original = await read();
  const organizer = await browser.newPage();
  const late = await browser.newPage({ reducedMotion: "reduce" });
  try {
    if (original.muted)
      await call(admin, { action: "guest_music", payload: { ...original, muted: false } }, musicPolicySchema);
    await organizer.goto("/#/admin");
    await organizer.getByLabel("관리자 이메일").fill(env.ADMIN_EMAIL);
    await organizer.getByLabel("비밀번호", { exact: true }).fill(env.ADMIN_PASSWORD);
    await organizer.getByRole("button", { name: "운영 화면으로" }).click();
    const master = organizer.getByRole("checkbox", { name: "직원 배경음악 전체 음소거" });
    await expect(master).toBeEnabled();
    await page.goto("/#/invite");
    const audio = page.locator("audio");
    await expect.poll(() => audio.evaluate((el: HTMLAudioElement) => el.currentTime)).toBeGreaterThan(0);
    await master.check();
    await expect(page.getByRole("button", { name: "배경음악" })).toHaveText("진행자 음소거", {
      timeout: 9000,
    });
    await expect(audio).toHaveJSProperty("paused", true);
    await expect(audio).toHaveJSProperty("muted", true);
    await organizer.getByRole("heading", { name: "배경음악" }).scrollIntoViewIfNeeded();
    await organizer.screenshot({ path: "artifacts/screens/organizer-music/admin.png" });
    await page.screenshot({ path: "artifacts/screens/organizer-music/guest.png" });
    await late.addInitScript(() => localStorage.setItem("hyeseong:2026:music-muted", "1"));
    await late.goto("/#/invite");
    const lateControl = late.getByRole("button", { name: "배경음악" });
    await expect(lateControl).toHaveText("진행자 음소거");
    await expect(late.locator("audio")).toHaveJSProperty("paused", true);
    await expect(lateControl).toBeDisabled();
    await master.uncheck();
    await expect(lateControl).toHaveText("음악 꺼짐", { timeout: 9000 });
    await expect(late.locator("audio")).toHaveJSProperty("paused", true);
    await expect(audio).toHaveJSProperty("paused", false);
  } finally {
    await late.close();
    await organizer.close();
    const current = await read();
    if (current.muted !== original.muted)
      await call(
        admin,
        { action: "guest_music", payload: { ...current, muted: original.muted } },
        musicPolicySchema,
      );
  }
});
