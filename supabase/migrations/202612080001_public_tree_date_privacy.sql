-- The dated original stays with the author. Both publication paths copy only the public fields.
do $migration$
declare
  change record;
  definition text;
begin
  for change in select * from (values
    ('private.command_before_completion(uuid,jsonb)'::regprocedure,
      'insert into public.forest_tree_notes select id,kind,body,day',
      'insert into public.forest_tree_notes (id,kind,body) select id,kind,body'),
    ('private.command_before_restart(uuid,jsonb)'::regprocedure,
      'insert into public.forest_tree_notes select id,kind,body,day',
      'insert into public.forest_tree_notes (id,kind,body) select id,kind,body'),
    ('private.forest_action(uuid,text,jsonb)'::regprocedure,
      'select * from public.forest_posts where', 'select id,kind,body from public.forest_posts where'),
    ('private.forest_action(uuid,text,jsonb)'::regprocedure,
      'select * from public.forest_tree_notes where', 'select id,kind,body from public.forest_tree_notes where')
  ) as edits(target,old_text,new_text) loop
    definition := pg_get_functiondef(change.target);
    if strpos(definition,change.old_text)=0 then raise exception 'Unexpected definition for %',change.target; end if;
    execute replace(definition,change.old_text,change.new_text);
  end loop;
end; $migration$;

alter table public.forest_tree_notes drop column day;
