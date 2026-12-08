import { afterAll, expect, it } from "vitest";
import { stateSchema } from "../../supabase/functions/_shared/contracts";
import { sql } from "./helpers";

afterAll(() => sql.end());

it("publishes at most five active nominees with tied ranks and only their approved messages", async () => {
  const tx = await sql.reserve();
  await tx`begin`;
  try {
    await tx`update private.settings set enabled=true, started_at=now(), event_start_at=now()-interval '1 hour',
      nomination_open=false where id`;
    await tx`update public.event_public_state set phase='TASTES', paused=false, tree_open=false, payload='{}' where id`;
    await tx`delete from public.nominations`;
    const empty = await tx`select private.award_payload() as p`;
    expect(empty[0]?.p).toEqual({ standings: [], winners: [] });
    await tx`insert into private.employees(employee_no,name,department,dob)
      select 'award-fixture-'||n, '동료 '||n, '사원', date '1971-05-01'+n from generate_series(1,21) n`;
    await tx`update private.employees set department=case employee_no
      when 'award-fixture-2' then '과장' when 'award-fixture-3' then '부장' when 'award-fixture-5' then '팀장' end
      where employee_no in ('award-fixture-2','award-fixture-3','award-fixture-5')`;
    // Six nominees receive 4,3,3,2,1,1 votes. The extra voter is inactive.
    await tx`update private.employees set active=false where employee_no='award-fixture-21'`;
    await tx`insert into public.nominations(voter_id,nominee_id,reason)
      select v.id,e.id,'private original' from
      unnest(array[1,1,1,1,2,2,2,3,3,3,4,4,5,6,6]) with ordinality ballot(recipient,n)
      join private.employees v on v.employee_no='award-fixture-'||(n+6)
      join private.employees e on e.employee_no='award-fixture-'||recipient`;
    await tx`insert into private.reason_reviews(voter_id,public_text,approved)
      select id, case employee_no when 'award-fixture-7' then '보여줄 이유' when 'award-fixture-8' then '   '
        when 'award-fixture-11' then '두 번째 동료의 이유' else 'unapproved' end, employee_no<>'award-fixture-9'
      from private.employees where employee_no in ('award-fixture-7','award-fixture-8','award-fixture-9','award-fixture-11')`;
    const command = (
      action: string,
      phase?: string,
    ) => tx`select public.portal((select user_id from private.admins limit 1),'command',
      jsonb_build_object('command',${action}::text,'phase',${phase ?? null}::text,'_aal','aal2','revision',
        (select revision from public.event_public_state where id))) as state`;
    const read = async () =>
      stateSchema.parse(
        (await tx`select to_jsonb(s) as state from public.event_public_state s where id`)[0]?.state,
      );
    expect((await read()).payload.standings).toBeUndefined();
    const award = stateSchema.parse((await command("phase", "AWARDS"))[0]?.state);
    expect((await read()).payload).toEqual(award.payload);
    const ranked = award.payload.standings ?? [];
    expect(ranked.map((r) => [r.name, r.votes, r.place])).toEqual([
      ["동료 1", 4, 1],
      ["동료 3", 3, 2],
      ["동료 2", 3, 2],
      ["동료 4", 2, 4],
      ["동료 6", 1, 5],
    ]);
    expect(ranked.map((r) => r.reasons)).toEqual([["보여줄 이유"], [], ["두 번째 동료의 이유"], [], []]);
    const raw = (await tx`select payload from public.event_public_state where id`)[0]?.payload;
    expect(Object.keys(raw.standings[0]).sort()).toEqual([
      "department",
      "id",
      "name",
      "place",
      "reasons",
      "votes",
    ]);
    expect(award.payload.winners?.map((r) => r.name)).toEqual(["동료 1"]);
    await command("phase", "END");
    expect((await read()).payload.standings).toBeUndefined();
    await command("undo");
    expect((await read()).payload.standings).toEqual(ranked);
    // At the cutoff two unlisted titles share the same priority. Their names decide the last place.
    await tx`update private.employees set department='상무' where employee_no='award-fixture-6'`;
    expect((await read()).payload.standings?.at(-1)?.name).toBe("동료 5");
    await tx`update private.reason_reviews set approved=false where public_text='보여줄 이유'`;
    expect((await read()).payload.standings?.[0]?.reasons).toEqual([]);
    await tx`update private.employees set active=false where employee_no='award-fixture-1'`;
    const changed = (await read()).payload;
    expect(changed.standings?.map((row) => row.place)).toEqual([1, 1, 3, 4, 4]);
    expect(changed.winners).toHaveLength(2);
    expect(
      (
        await tx`select has_function_privilege('authenticated','private.award_payload()','execute') as allowed`
      )[0]?.allowed,
    ).toBe(false);
  } finally {
    await tx`rollback`;
    tx.release();
  }
});
