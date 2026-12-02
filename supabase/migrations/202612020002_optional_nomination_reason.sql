do $migration$
declare
  definition text := pg_get_functiondef('public.portal_before_completion(uuid,text,jsonb)'::regprocedure);
  guard text := $old$coalesce(char_length(btrim(p->>'reason')),0) not between 10 and 300$old$;
begin
  if strpos(definition,guard)=0 then raise exception 'Missing nomination length check'; end if;
  execute replace(replace(definition,guard,$new$char_length(btrim(p->>'reason')) > 300$new$),
    '추천 이유를 10자 이상 300자 이하로 작성해주세요.', '추천 이유는 300자 이하로 작성해주세요.');
end; $migration$;
