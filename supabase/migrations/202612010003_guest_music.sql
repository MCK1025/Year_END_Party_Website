-- The invitation can read the sound setting before sign-in. Keep it separate
-- from the employee-only event state, including its phase and published hints.
create table public.guest_music_policy (
  id boolean primary key default true check (id),
  muted boolean not null default false,
  revision integer not null default 0
);
insert into public.guest_music_policy (id) values (true);
alter table public.guest_music_policy enable row level security;
revoke all on public.guest_music_policy from public, anon, authenticated;
grant select on public.guest_music_policy to anon, authenticated;
create policy read_guest_music on public.guest_music_policy for select to anon, authenticated using (true);
alter publication supabase_realtime add table public.guest_music_policy;

-- Use the existing service-role gateway's admin and MFA checks for changes.
do $migration$
declare
  original text := $old$when 'dashboard' then return private.dashboard(p_actor);$old$;
  definition text := pg_get_functiondef('public.portal_legacy(uuid,text,jsonb)'::regprocedure);
begin
  if strpos(definition,original)=0 then raise exception 'Missing administrator dispatch'; end if;
  execute replace(definition,original,original || $new$
  when 'guest_music' then
    if jsonb_typeof(p->'muted') is distinct from 'boolean' then raise exception '음소거 여부를 선택해주세요.'; end if;
    update public.guest_music_policy set muted=(p->>'muted')::boolean,revision=revision+1
      where id and revision=(p->>'revision')::integer
      returning jsonb_build_object('muted',muted,'revision',revision) into result;
    if not found then raise exception '음악 설정이 변경되었습니다. 다시 확인해주세요.' using errcode='PT409'; end if;
    insert into private.audit(admin_id,action) values(p_actor,'guest_music');
    return result;$new$);
end; $migration$;
