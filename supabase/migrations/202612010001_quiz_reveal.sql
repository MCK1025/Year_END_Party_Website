-- Both rehearsal and live commands publish the reviewed round through private.progress.
do $migration$
declare
  definition text := replace(pg_get_functiondef('private.progress(jsonb,text,jsonb)'::regprocedure),E'\r\n',E'\n');
  original text := $old$      body:=jsonb_set(body,'{hints}',to_jsonb(r.hints[1:hints_count]));
      body:=jsonb_set(body,'{hint_questions}',(select jsonb_agg(q.prompt order by k.n)
        from unnest(r.question_keys[1:hints_count]) with ordinality k(id,n)
        join public.questions q on q.id=k.id));
    else
      if jsonb_array_length(body->'hints')=0 then raise exception '힌트를 먼저 공개해주세요.'; end if;
      body:=jsonb_set(body,'{person}',(select jsonb_build_object('name',name,'department',department) from private.employees where id=r.employee_id));
    end if;$old$;
  replacement text := $new$    else
      if jsonb_array_length(body->'hints')=0 then raise exception '힌트를 먼저 공개해주세요.'; end if;
      hints_count:=cardinality(r.hints);
      body:=jsonb_set(body,'{person}',(select jsonb_build_object('name',name,'department',department) from private.employees where id=r.employee_id));
    end if;
    body:=jsonb_set(body,'{hints}',to_jsonb(r.hints[1:hints_count]));
    body:=jsonb_set(body,'{hint_questions}',(select jsonb_agg(q.prompt order by k.n)
      from unnest(r.question_keys[1:hints_count]) with ordinality k(id,n)
      join public.questions q on q.id=k.id));$new$;
begin
  original := replace(original,E'\r\n',E'\n');
  if strpos(definition,original)=0 then raise exception 'Unexpected quiz publication definition'; end if;
  execute replace(definition,original,replacement);
end;
$migration$;
