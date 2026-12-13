-- Hosted acceptance SQL, not a migration. Dedicated synthetic project only.
-- First part is read-only; role/default-function probe always rolls back.
-- Expected checkpoint: A has one visit with two active files; B has none.
select n.nspname,c.relname,c.relrowsecurity,
  has_table_privilege('authenticated',c.oid,'SELECT') as authenticated_select,
  has_table_privilege('authenticated',c.oid,'INSERT,UPDATE,DELETE') as authenticated_write,
  has_table_privilege('anon',c.oid,'SELECT') as anon_select
from pg_class c join pg_namespace n on n.oid=c.relnamespace
where n.nspname='memory_map' and c.relkind='r';
select n.nspname,p.proname,p.prosecdef,p.proconfig,
  has_function_privilege('anon',p.oid,'EXECUTE') as anon_execute,
  has_function_privilege('authenticated',p.oid,'EXECUTE') as authenticated_execute,
  has_function_privilege('service_role',p.oid,'EXECUTE') as service_execute
from pg_proc p join pg_namespace n on n.oid=p.pronamespace
where n.nspname='memory_map' or (n.nspname='public' and p.proname like 'mmp_%');
select schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check
from pg_policies where schemaname='memory_map' or
  (schemaname='storage' and policyname like 'mmp_%');

begin;
create function public.mmp_default_probe() returns boolean
language sql set search_path='' as 'select true';
do $$ declare n bigint; begin
  if has_function_privilege('anon','public.mmp_default_probe()','EXECUTE')
     or has_function_privilege('authenticated','public.mmp_default_probe()','EXECUTE')
     or has_function_privilege('service_role','public.mmp_default_probe()','EXECUTE')
  then raise exception 'DEFAULT_GRANT_OPEN'; end if;
  perform set_config('request.jwt.claims',
    '{"sub":"e1c1641c-a41e-48d9-86df-c5ce9a124214","role":"authenticated"}',true);
  execute 'set local role authenticated';
  select count(*) into n from memory_map.visits;
  if n<>1 then raise exception 'A_VISITS_%',n; end if;
  select count(*) into n from memory_map.attachments;
  if n<>2 then raise exception 'A_FILES_%',n; end if;
  perform set_config('request.jwt.claims',
    '{"sub":"acd10fee-379c-40a1-b532-40475bb2f66a","role":"authenticated"}',true);
  select count(*) into n from memory_map.visits;
  if n<>0 then raise exception 'B_VISITS_%',n; end if;
  select count(*) into n from memory_map.attachments;
  if n<>0 then raise exception 'B_FILES_%',n; end if;
  execute 'reset role';
end $$;
select 'PASS: A visits=1/files=2; B visits=0/files=0; new function private; all rolled back' as result;
rollback;
