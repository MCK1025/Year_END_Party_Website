import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { okSchema, stateSchema } from "../../supabase/functions/_shared/contracts";
import { admin, boot, call, command, dashboard, employee, signAdmin, sql } from "./helpers";

beforeAll(async () => {
  await signAdmin();
});
beforeEach(async () => {
  await sql`update private.settings set started_at=null,enabled=true,survey_open=true,nomination_open=false,
    event_start_at=now()-interval '1 hour' where id`;
  await sql`update public.event_public_state set phase='WAITING',payload='{}',paused=false,revision=revision+1 where id`;
});
afterAll(async () => {
  await sql.end();
});

it.each([
  { mode: "live", count: 6 },
  { mode: "live", count: 1 },
  { mode: "rehearsal", count: 2 },
])("publishes all approved pairs on $mode reveal after $count hints", async ({ mode, count }) => {
  const guest = await employee(0);
  const me = await boot(guest);
  const rehearsal = mode === "rehearsal";
  // Include a reviewed subset in a different order from the survey for early reveals.
  const questions = me.questions.slice(0, count === 6 ? 6 : 4).reverse();
  expect(questions).toHaveLength(count === 6 ? 6 : 4);
  const hints = questions.map((q) => `REVIEWED_HINT_${q.id}`);
  await call(
    guest,
    {
      action: "save_survey",
      payload: {
        answers: Object.fromEntries(me.questions.map((q) => [q.id, `RAW_ANSWER_${q.id}`])),
        excluded: me.questions.filter((q) => !questions.includes(q)).map((q) => q.id),
      },
    },
    okSchema,
  );
  await call(
    admin,
    {
      action: "round",
      payload: {
        employee_id: me.self.id,
        question_keys: questions.map((q) => q.id),
        hints,
        approved: true,
        sort_order: 100,
      },
    },
    okSchema,
  );
  const initial = await dashboard();
  const round = initial.rounds.find((r) => r.employee_id === me.self.id && r.hints[0] === hints[0]);
  if (!round) throw new Error("Missing reviewed round");
  let revision = rehearsal ? (initial.rehearsal?.revision ?? 0) : initial.state.revision;
  async function step(action: "start_person" | "hint" | "reveal" | "waiting", roundId?: string) {
    const state = await call(
      admin,
      { action: "command", payload: { command: action, rehearsal, revision, round_id: roundId } },
      stateSchema,
    );
    revision = state.revision;
    return state;
  }
  try {
    if (!rehearsal) {
      expect((await command("phase", { phase: "RECAP" })).error).toBeNull();
      const game = await command("phase", { phase: "WHO_AM_I" });
      expect(game.error).toBeNull();
      revision = stateSchema.parse(game.data).revision;
    }
    expect((await step("start_person", round.id)).payload.hints).toEqual([]);
    for (let released = 1; released <= count; released++) {
      const state = await step("hint");
      expect(state.payload.hints).toEqual(hints.slice(0, released));
      expect(state.payload.hint_questions).toEqual(questions.slice(0, released).map((q) => q.prompt));
      expect(state.payload.person).toBeNull();
      const direct = await guest.from("event_public_state").select("*").single();
      expect(stateSchema.parse(direct.data).payload).toEqual(
        rehearsal ? initial.state.payload : state.payload,
      );
      for (const future of hints.slice(released)) expect(JSON.stringify(direct.data)).not.toContain(future);
    }
    if (count === hints.length) await expect(step("hint")).rejects.toThrow();
    const revealed = await step("reveal");
    expect(revealed.payload.hints).toEqual(hints);
    expect(revealed.payload.hint_questions).toEqual(questions.map((q) => q.prompt));
    expect(revealed.payload.person).toEqual({ name: me.self.name, department: me.self.department });
    expect(JSON.stringify(revealed.payload)).not.toContain("RAW_ANSWER_");
    expect((await boot(guest)).state.payload).toEqual(rehearsal ? initial.state.payload : revealed.payload);
  } finally {
    await step("waiting");
    await call(admin, { action: "delete_round", payload: { id: round.id } }, okSchema);
    await guest.auth.signOut();
  }
});
