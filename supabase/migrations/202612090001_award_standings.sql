-- Official exports still use private.awards() for first place. The live page
-- and its preview share this bounded, reviewed snapshot.
create function private.award_payload() returns jsonb
language sql stable security definer set search_path='' as $$
  with totals as (
    select e.id, e.name, e.department, count(*)::int as votes,
      coalesce(jsonb_agg(r.public_text order by r.public_text)
        filter (where r.approved and r.public_text ~ '[^[:space:]]'), '[]'::jsonb) as reasons
    from public.nominations n
    join private.employees e on e.id=n.nominee_id and e.active
    join private.employees v on v.id=n.voter_id and v.active
    left join private.reason_reviews r on r.voter_id=n.voter_id
    group by e.id
  ), top_five as (
    select totals.*, rank() over (order by votes desc) as place
    from totals order by votes desc, name, id limit 5
  )
  select jsonb_build_object(
    'standings', coalesce(jsonb_agg(to_jsonb(t) order by votes desc, name, id), '[]'::jsonb),
    'winners', coalesce(jsonb_agg(to_jsonb(t)-'place' order by name, id)
      filter (where place=1), '[]'::jsonb)
  ) from top_five t;
$$;
revoke all on function private.award_payload() from public, anon, authenticated;

create or replace function private.award_changed() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.event_public_state set payload=private.award_payload(), revision=revision+1, updated_at=now()
    where id and phase='AWARDS';
  return null;
end; $$;
create trigger award_employee_changed after update of active, name, department on private.employees
for each statement execute function private.award_changed();

do $migration$
declare change record; definition text;
begin
  for change in select * from (values
    ('private.progress(jsonb,text,jsonb)'::regprocedure,
      $old$body:=jsonb_build_object('winners',private.awards());$old$,
      $new$body:=private.award_payload();$new$),
    ('private.command_before_edit_lock(uuid,jsonb)'::regprocedure,
      $old$result:=result||jsonb_build_object('revision',$old$,
      $new$if result->>'phase'='AWARDS' then result:=jsonb_set(result,'{payload}',private.award_payload()); end if;
    result:=result||jsonb_build_object('revision',$new$)
  ) as edits(target, original, replacement) loop
    definition:=pg_get_functiondef(change.target);
    if strpos(definition,change.original)=0 then raise exception 'Unexpected award handler in %',change.target; end if;
    execute replace(definition,change.original,change.replacement);
  end loop;
end; $migration$;

update public.event_public_state set payload=private.award_payload(), revision=revision+1, updated_at=now()
  where id and phase='AWARDS';
