import { randomUUID } from "node:crypto";
import { expect, test } from "vitest";
import { stateSchema, tasteSchema } from "../../supabase/functions/_shared/contracts";
import { sql } from "./helpers";

test("a changed taste source must be aggregated and reviewed before its exact results reach employees", async () => {
  const rollback = new Error("roll back taste approval fixtures");
  try {
    await sql.begin(async (tx) => {
      const id = randomUUID();
      const source = randomUUID();
      const priorId = randomUUID();
      const guest = randomUUID();
      const [actor] = await tx<{ id: string }[]>`select user_id as id from private.admins limit 1`;
      if (!actor) throw new Error("Local administrator fixture required");
      await tx`insert into auth.users(id,is_anonymous) values(${guest},true)`;
      await tx`insert into private.sessions(auth_user_id,employee_id)
      select ${guest},id from private.employees where active limit 1`;
      await tx`update private.settings set enabled=true,event_start_at=now()-interval '1 hour',
      started_at=now()-interval '1 hour',require_admin_mfa=false where id`;
      await tx`update public.event_public_state set phase='TASTES',paused=false,tree_open=false,payload='{}' where id`;
      await tx`insert into public.questions(id,prompt) values(${source},'즐겨 하는 취미는?')`;
      await tx`insert into public.surveys(employee_id, answers)
      select employee_id,jsonb_build_object(${source}::text,'독서') from private.sessions where auth_user_id=${guest}
      on conflict(employee_id) do update set answers=public.surveys.answers||excluded.answers`;
      const rows = [{ label: "고기", count: 3 }];
      const save = (
        tasteId: string,
        questionId: string,
        prompt: string,
        results: typeof rows | null,
        approved: boolean,
      ) => tx`
      select public.portal(${actor.id},'taste',${tx.json({ id: tasteId, question_id: questionId, prompt, results, approved })})`;
      const command = (name: string, target: string) => tx`
      select public.portal(${actor.id}, 'command',jsonb_build_object('command',${name}::text,
        'taste_id',${target}::text,'revision',(select revision from public.event_public_state where id)))`;
      const employeeState = async () => {
        const [row] = await tx`select public.portal(${guest},'bootstrap','{}')->'state' as state`;
        return stateSchema.parse(row?.state).payload;
      };

      await expect(tx.savepoint(() => save(priorId, "food", "새 질문", null, true))).rejects.toThrow(/검수/);
      await save(priorId, "food", "먼저 공개할 음식 질문", rows, true);
      await expect(tx.savepoint(() => save(priorId, "food", "같은 질문", null, true))).rejects.toThrow(
        /검수/,
      );
      await save(id, "food", "기존 음식 질문", rows, true);
      await expect(tx.savepoint(() => save(id, source, "새 취미 질문", rows, true))).rejects.toThrow(
        /다시 집계/,
      );
      await expect(tx.savepoint(() => save(id, source, "새 취미 질문", null, true))).rejects.toThrow(
        /다시 집계/,
      );
      await save(id, source, "새 취미 질문", null, false);
      const aggregate = tasteSchema.parse(
        (await tx`select to_jsonb(t) as data from private.tastes t where id=${id}`)[0]?.data,
      );
      expect(aggregate).toMatchObject({
        question_id: source,
        approved: false,
        results: [{ label: "독서", count: 1 }],
      });
      await expect(tx.savepoint(() => command("taste_question", id))).rejects.toThrow(/승인/);
      const reviewed = [{ label: "책 읽기", count: 1 }];
      await save(id, source, "검수한 취미 질문", reviewed, true);
      await command("taste_question", priorId);
      await expect(tx.savepoint(() => command("taste_reveal", id))).rejects.toThrow(/질문/);
      expect(await employeeState()).toEqual({ taste_id: priorId, question: "먼저 공개할 음식 질문" });
      await command("taste_question", id);
      expect(await employeeState()).toEqual({ taste_id: id, question: "검수한 취미 질문" });
      await command("taste_reveal", id);
      expect(await employeeState()).toEqual({
        taste_id: id,
        question: "검수한 취미 질문",
        results: reviewed,
      });
      throw rollback;
    });
  } catch (error) {
    if (error !== rollback) throw error;
  }
});
