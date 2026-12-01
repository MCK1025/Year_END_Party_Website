-- Aggregation reads raw survey text. Only a later save with explicit reviewed
-- rows can publish it, including when the survey being aggregated is unchanged.
do $migration$
declare
  marker text := $old$if p->'results' is null or p->'results'='null' then$old$;
  definition text := pg_get_functiondef('private.admin_content(uuid,text,jsonb)'::regprocedure);
begin
  if strpos(definition,marker)=0 then raise exception 'Missing survey aggregation branch'; end if;
  execute replace(definition,marker,marker || $new$
      if (p->>'approved')::boolean then
        raise exception '응답을 먼저 집계하고 검수한 결과를 저장해주세요.';
      end if;$new$);
end; $migration$;
