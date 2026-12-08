create or replace function private.award_payload() returns jsonb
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
  ), ranked as (
    select totals.*, rank() over (order by votes desc) as place,
      row_number() over (
        order by votes desc,
          array_position(array['부장','과장','대리','주임','사원'], btrim(department)) nulls last,
          btrim(name) collate pg_catalog."ko-x-icu", id
      ) as display_order
    from totals
  )
  select jsonb_build_object(
    'standings', coalesce(jsonb_agg(to_jsonb(t)-'display_order' order by display_order), '[]'::jsonb),
    'winners', coalesce(jsonb_agg(to_jsonb(t)-'display_order'-'place' order by display_order)
      filter (where place=1), '[]'::jsonb)
  ) from ranked t where display_order <= 5;
$$;

-- Lock in the same order as event commands. Read the latest approvals after waiting for the locks.
do $refresh$
declare live_phase text; fresh_payload jsonb;
begin
  perform 1 from private.settings where id for update;
  select phase into live_phase from public.event_public_state where id for update;
  if live_phase='AWARDS' then
    fresh_payload:=private.award_payload();
    update public.event_public_state set payload=fresh_payload, revision=revision+1, updated_at=now()
      where id and payload is distinct from fresh_payload;
  end if;
end; $refresh$;
