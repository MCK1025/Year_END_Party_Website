import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { okSchema } from "../../supabase/functions/_shared/contracts";
import { forestListSchema } from "../../supabase/functions/_shared/forest";
import { admin, boot, call, command, dashboard, employee, eventDate, signAdmin, sql } from "./helpers";

describe.sequential("own-only forest and reviewed Christmas publication", () => {
  beforeAll(async () => {
    await signAdmin();
    await sql`update public.event_public_state set phase='WAITING',payload='{}',paused=false,tree_open=false,revision=revision+1 where id`;
    await sql`update private.settings set started_at=null,enabled=true,survey_open=true,nomination_open=true,forest_multiple=false`;
    await sql`delete from public.forest_posts`;
    await sql`delete from private.forest_limits`;
    await command("waiting");
    await eventDate(false);
  });
  afterAll(async () => {
    await sql.end();
  });
  it("one story per employee across simultaneous sessions unless the organizer allows multiple", async () => {
    const original = (await dashboard()).settings;
    expect(original.forest_multiple).toBe(false);
    const [first, second, other] = await Promise.all([employee(4), employee(4), employee(3)]);
    const marker = `동시 작성 시험 ${crypto.randomUUID()}`;
    const post = (c: typeof first) =>
      c.functions.invoke("portal", {
        body: { action: "forest_post", payload: { kind: "wish", body: marker } },
      });
    const change = (multiple: boolean) =>
      call(admin, { action: "forest_policy", payload: { multiple } }, okSchema);
    const mine = () => call(first, { action: "forest_mine", payload: {} }, forestListSchema);
    try {
      await sql`update private.settings set started_at=null,enabled=true where id`;
      await change(false);
      const setting = await boot(first);
      expect(setting.settings.forest_multiple).toBe(false);
      expect(
        (
          await first.functions.invoke("portal", {
            body: { action: "forest_policy", payload: { multiple: true } },
          })
        ).error?.context?.status,
      ).toBe(403);
      const race = await Promise.all([post(first), post(second)]);
      expect(race.map((r) => r.error?.context?.status ?? 200).sort()).toEqual([200, 409]);
      expect((await boot(second)).has_forest_post).toBe(true);
      expect((await boot(other)).has_forest_post).toBe(false);
      expect((await post(other)).error).toBeNull();
      await change(true);
      expect((await boot(second)).settings.forest_multiple).toBe(true);
      expect((await dashboard()).settings.forest_multiple).toBe(true);
      expect((await post(second)).error).toBeNull();
      await change(false);
      const posts = await mine();
      expect(posts).toHaveLength(2);
      expect((await post(first)).error?.context?.status).toBe(409);
      for (const item of posts) {
        await call(
          second,
          { action: "forest_edit", payload: { id: item.id, body: marker, kind: "thanks" } },
          okSchema,
        );
        await call(first, { action: "forest_delete", payload: { id: item.id } }, okSchema);
      }
      expect((await boot(second)).has_forest_post).toBe(false);
      expect((await boot(other)).has_forest_post).toBe(true);
      expect((await post(second)).error).toBeNull();
      await sql`update private.settings set started_at=now() where id`;
      await change(true);
      expect((await post(first)).error?.context?.status).toBe(403);
    } finally {
      await sql`delete from public.forest_posts where body=${marker}`;
      await sql`update private.settings set started_at=${original.started_at},enabled=${original.enabled},forest_edit_open=${original.forest_edit_open ?? false},forest_multiple=${original.forest_multiple} where id`;
      await Promise.all([first, second, other].map((c) => c.auth.signOut()));
    }
  });
  it("saves a recommendation with no reason or a short reason and still rejects over 300 characters", async () => {
    const c = await employee(0);
    const me = await boot(c);
    const nominee = me.directory.find((p) => p.id !== me.self.id);
    if (!nominee) throw new Error("Missing fixture");
    for (const payload of [{ nominee_id: nominee.id }, { nominee_id: nominee.id, reason: "감사" }]) {
      const { error } = await c.functions.invoke("portal", { body: { action: "nominate", payload } });
      expect(error).toBeNull();
      expect((await boot(c)).nomination?.reason).toBe(payload.reason ?? "");
    }
    const invalid = await c.functions.invoke("portal", {
      body: { action: "nominate", payload: { nominee_id: nominee.id, reason: "가".repeat(301) } },
    });
    expect(invalid.error?.context?.status).toBe(400);
    const actor = (await c.auth.getUser()).data.user;
    if (!actor) throw new Error("Missing authenticated fixture");
    await expect(
      sql`select public.portal(${actor.id},'nominate',${sql.json({ nominee_id: nominee.id, reason: "가".repeat(301) })})`,
    ).rejects.toThrow();
    await call(
      c,
      { action: "nominate", payload: { nominee_id: nominee.id, reason: "함께 도와주셔서 정말 고맙습니다." } },
      okSchema,
    );
    await c.auth.signOut();
  });
  it("restricts API and direct reads to own posts, and permits only owners to delete before start", async () => {
    const c = await employee(0);
    const other = await employee(1);
    await call(
      c,
      { action: "forest_post", payload: { kind: "thanks", body: "가상 내 글 소유권" } },
      okSchema,
    );
    const own = await c.functions.invoke("portal", { body: { action: "forest_mine", payload: {} } });
    const id = own.data[0].id;
    expect((await other.from("forest_posts").select("*").eq("id", id)).data).toEqual([]);
    expect(
      (await other.functions.invoke("portal", { body: { action: "forest_list", payload: {} } })).error
        ?.context?.status,
    ).toBe(403);
    expect(
      (await other.functions.invoke("portal", { body: { action: "forest_delete", payload: { id } } })).error
        ?.context?.status,
    ).toBe(403);
    expect(
      (await c.functions.invoke("portal", { body: { action: "forest_delete", payload: { id } } })).error,
    ).toBeNull();
    expect(
      (await c.functions.invoke("portal", { body: { action: "forest_mine", payload: {} } })).data,
    ).toHaveLength(0);
    await Promise.all([c.auth.signOut(), other.auth.signOut()]);
  });
  it("gates publication, paginates all anonymous notes, restores on reconnect and revokes on close", async () => {
    const c = await employee(0);
    await sql`insert into public.forest_posts(kind,body) select 'wish','가상 트리 쪽지 '||n from generate_series(1,15) n`;
    const invoke = async (action: string, payload = {}) =>
      c.functions.invoke("portal", { body: { action, payload } });
    expect((await invoke("forest_tree")).error?.context?.status).toBe(403);
    const send = async (command: string) =>
      admin.functions.invoke("portal", {
        body: {
          action: "command",
          payload: { command, reviewed: true, revision: (await dashboard()).state.revision },
        },
      });
    expect((await send("tree_open")).error).toBeTruthy();
    await send("start_event");
    await eventDate(true);
    expect((await send("tree_open")).error).toBeTruthy();
    await eventDate(false);
    expect((await send("tree_open")).error).toBeNull();
    expect((await boot(c)).state.tree_open).toBe(true);
    const first = await invoke("forest_tree");
    expect(first.data.notes).toHaveLength(12);
    expect(first.data.total).toBe(15);
    const next = await invoke("forest_tree", { before: first.data.notes.at(-1).id });
    expect(next.data.notes).toHaveLength(3);
    const snapshot = await c.from("forest_tree_notes").select("*");
    expect(snapshot.data).toHaveLength(15);
    for (const note of [...first.data.notes, ...next.data.notes, ...(snapshot.data ?? [])]) {
      expect(Object.keys(note).sort()).toEqual(["body", "id", "kind"]);
    }
    const fresh = await employee(1);
    expect((await boot(fresh)).state.tree_open).toBe(true);
    const own = await invoke("forest_post", { kind: "wish", body: "가상 마감 거절" });
    expect(own.error?.context?.status).toBe(403);
    expect((await send("tree_close")).error).toBeNull();
    expect((await invoke("forest_tree")).error?.context?.status).toBe(403);
    expect((await c.from("forest_tree_notes").select("*")).data).toEqual([]);
    expect((await boot(c)).state.tree_open).toBe(false);
    await Promise.all([c.auth.signOut(), fresh.auth.signOut()]);
  });
});
