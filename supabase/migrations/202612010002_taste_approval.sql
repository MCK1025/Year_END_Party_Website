do $migration$
declare
  change record;
  definition text;
begin
  for change in select * from (values
    ('private.admin_content(uuid,text,jsonb)'::regprocedure,
      $old$when 'taste' then$old$,
      $new$when 'taste' then
    if exists(select 1 from private.tastes t where t.id=(p->>'id')::uuid and t.question_id<>p->>'question_id')
       and (coalesce(p->'results','null'::jsonb)<>'null'::jsonb or (p->>'approved')::boolean) then
      raise exception '변경한 설문의 답변을 다시 집계한 뒤 검수해주세요.';
    end if;$new$),
    ('private.progress(jsonb,text,jsonb)'::regprocedure,
      $old$when 'taste_question','taste_reveal' then$old$,
      $new$when 'taste_question','taste_reveal' then
    if p_action='taste_reveal' and p ? 'taste_id' and (p->>'taste_id') is distinct from (body->>'taste_id') then
      raise exception '선택한 취향 질문을 먼저 공개해주세요.';
    end if;$new$)
  ) as edits(target, original, replacement) loop
    definition := pg_get_functiondef(change.target);
    if strpos(definition, change.original)=0 then raise exception 'Unexpected taste handler in %',change.target; end if;
    execute replace(definition, change.original, change.replacement);
  end loop;
end;
$migration$;
