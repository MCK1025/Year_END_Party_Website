-- Employees only need to know whether they have saved their own tree story.
do $migration$
declare
  marker text := $old$'nomination',(select to_jsonb(n) from public.nominations n where voter_id=eid),$old$;
  definition text := pg_get_functiondef('private.employee_action(uuid,text,jsonb)'::regprocedure);
begin
  if strpos(definition, marker)=0 then raise exception 'Missing employee bootstrap fields'; end if;
  execute replace(definition, marker, marker || $new$
      'has_forest_post',exists(select 1 from private.forest_owners where employee_id=eid),$new$);
end; $migration$;
