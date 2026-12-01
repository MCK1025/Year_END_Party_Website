import { expect, it } from "vitest";
import { musicPolicySchema } from "../../supabase/functions/_shared/music";
import { admin, call, client, dashboard, signAdmin } from "./helpers";

it("exposes only the sound setting before sign-in and restricts updates to administrators", async () => {
  await signAdmin();
  const visitor = client();
  const read = async () => {
    const response = await visitor.from("guest_music_policy").select("*").single();
    expect(response.error).toBeNull();
    expect(Object.keys(response.data ?? {}).sort()).toEqual(["id", "muted", "revision"]);
    return musicPolicySchema.parse(response.data);
  };
  const initial = await read();
  const event = (await dashboard()).state;
  const payload = { muted: !initial.muted, revision: initial.revision };
  expect(
    (await visitor.from("guest_music_policy").update({ muted: payload.muted }).eq("id", true)).error,
  ).toBeTruthy();
  const staff = client();
  try {
    const { error } = await staff.auth.signInAnonymously();
    expect(error).toBeNull();
    await expect(call(staff, { action: "guest_music", payload }, musicPolicySchema)).rejects.toThrow();
    const saved = await call(admin, { action: "guest_music", payload }, musicPolicySchema);
    expect(saved).toEqual({ muted: payload.muted, revision: initial.revision + 1 });
    expect(await read()).toEqual(saved);
    await expect(call(admin, { action: "guest_music", payload }, musicPolicySchema)).rejects.toThrow();
    expect((await dashboard()).state).toEqual(event);
  } finally {
    const current = await read();
    if (current.muted !== initial.muted)
      await call(
        admin,
        { action: "guest_music", payload: { ...current, muted: initial.muted } },
        musicPolicySchema,
      );
    await staff.auth.signOut();
  }
});
