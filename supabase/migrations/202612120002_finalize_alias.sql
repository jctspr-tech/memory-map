-- Hosted PostgreSQL 17.12: 42702 a.owner_id ambiguous (record variable/table alias).
-- Preserve applied migration 001, data, states, grants, search_path and protocol.
begin;
do $$ begin
  if to_regprocedure('public.mmp_finalize(uuid)') is null then raise exception 'MMP_UPGRADE_PREFLIGHT'; end if;
end $$;
create or replace function public.mmp_finalize(p_operation_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := memory_map.lock_account(); op memory_map.operations; p jsonb; keep uuid[]; persons uuid[];
  v uuid; old_place uuid; place uuid; removed uuid; rev bigint; answer jsonb; a memory_map.attachments; m jsonb; object_id uuid;
begin
  select * into op from memory_map.operations where owner_id=u and id=p_operation_id;
  if not found then raise exception 'MMP_OPERATION_NOT_FOUND'; end if;
  if op.state in ('committed','committed_pending') then return op.result; end if;
  if op.state<>'sealed' or not op.uploads_verified then raise exception 'MMP_UPLOADS_NOT_VERIFIED'; end if;
  if (select coalesce(sum(charged_bytes),0) from memory_map.attachments where owner_id=u)>
     (select quota_bytes from memory_map.account_limits where owner_id=u) then raise exception 'MMP_QUOTA'; end if;
  if op.kind<>'create' then
    select revision,place_id into rev,old_place from memory_map.visits where owner_id=u and id=op.visit_id;
    if not found then raise exception 'MMP_VISIT_NOT_FOUND'; end if;
    if rev is distinct from op.expected_revision then raise exception 'MMP_REVISION_CONFLICT'; end if;
  end if;
  if op.kind='delete' then
    -- ONLY the explicitly targeted visit; its people are never deleted.
    update memory_map.attachments set state='cleanup',cleanup_operation_id=op.id,visit_id=null
      where owner_id=u and visit_id=op.visit_id and state='active';
    delete from memory_map.visits where owner_id=u and id=op.visit_id;
    v:=(op.request->>'visit_id')::uuid;
  else
    p:=op.request->'payload';
    perform memory_map.validate_payload(u,op.visit_id,p);
    -- Local wall clock, no UTC conversion. Fresh server clock at final save.
    if memory_map.minute_value(p->>'local_date_time') > date_trunc('minute',clock_timestamp() at time zone
      (select validation_timezone from memory_map.account_limits where owner_id=u)) then raise exception 'MMP_FUTURE_MINUTE'; end if;
    keep:=memory_map.uuid_array(p->'keep_attachment_ids'); persons:=memory_map.uuid_array(p->'person_ids');
    if (select count(*) from memory_map.attachments where owner_id=u and
          (id=any(keep) or (operation_id=op.id and state='staged')) and bucket='memory-photos')>10
       or (select count(*) from memory_map.attachments where owner_id=u and
          (id=any(keep) or (operation_id=op.id and state='staged')) and bucket='memory-videos')>2 then raise exception 'MMP_FILE_COUNT'; end if;
    -- Re-read server metadata. A missing retained file is never silently discarded.
    for a in select * from memory_map.attachments where owner_id=u and
        (id=any(keep) or (operation_id=op.id and state='staged')) loop
      select id,metadata into object_id,m from storage.objects where bucket_id=a.bucket and name=a.object_path;
      if not found or object_id is distinct from a.storage_object_id or a.upload_state<>'succeeded' or m->>'size' is distinct from a.size_bytes::text or m->>'mimetype' is distinct from a.mime_type then raise exception 'MMP_OBJECT_CHANGED'; end if;
    end loop;
    if p->>'place_id' is not null then place:=(p->>'place_id')::uuid;
    else
      insert into memory_map.places(owner_id,name,lat,lng) values(u,btrim(p->'new_place'->>'name'),
        (p->'new_place'->>'lat')::double precision,(p->'new_place'->>'lng')::double precision) returning id into place;
    end if;
    if op.kind='create' then
      insert into memory_map.visits(owner_id,place_id,local_date_time,title,note,date_source,date_file)
        values(u,place,memory_map.minute_value(p->>'local_date_time'),btrim(p->>'title'),btrim(p->>'note'),p->>'date_source',p->>'date_file') returning id,revision into v,rev;
      update memory_map.operations set visit_id=v where owner_id=u and id=op.id;
    else
      v:=op.visit_id;
      update memory_map.visits set place_id=place,local_date_time=memory_map.minute_value(p->>'local_date_time'),
        title=btrim(p->>'title'),note=btrim(p->>'note'),date_source=p->>'date_source',date_file=p->>'date_file',revision=revision+1
        where owner_id=u and id=v returning revision into rev;
      update memory_map.attachments set state='cleanup',cleanup_operation_id=op.id,visit_id=null
        where owner_id=u and visit_id=v and state='active' and not (id=any(keep));
      delete from memory_map.visit_people where owner_id=u and visit_id=v;
    end if;
    update memory_map.attachments kept_file set position=x.n-1 from unnest(keep) with ordinality x(id,n)
      where kept_file.owner_id=u and kept_file.id=x.id;
    update memory_map.attachments set state='active',visit_id=v where owner_id=u and operation_id=op.id and state='staged';
    insert into memory_map.visit_people(owner_id,visit_id,person_id,position)
      select u,v,x.id,x.n-1 from unnest(persons) with ordinality x(id,n);
  end if;
  if old_place is not null and (op.kind='delete' or old_place is distinct from place) then
    delete from memory_map.places x where x.owner_id=u and x.id=old_place
      and not exists (select 1 from memory_map.visits y where y.owner_id=u and y.place_id=x.id) returning id into removed;
  end if;
  answer:=jsonb_build_object('status',case when op.kind='delete' then 'deleted' else 'saved' end,
    'visit_id',v,'revision',case when op.kind='delete' then null else rev end,'removed_place_id',removed);
  update memory_map.operations set result=answer,state=case when exists
    (select 1 from memory_map.attachments where owner_id=u and cleanup_operation_id=op.id and state='cleanup')
    then 'committed_pending' else 'committed' end where owner_id=u and id=op.id;
  return answer;
end $$;
commit;
