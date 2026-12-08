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

-- Refresh an already-open award page, retaining the current phase and pause state.
with snapshot as materialized (select private.award_payload() as payload)
update public.event_public_state s set payload=snapshot.payload, revision=s.revision+1, updated_at=now()
from snapshot where s.id and s.phase='AWARDS' and s.payload is distinct from snapshot.payload;
