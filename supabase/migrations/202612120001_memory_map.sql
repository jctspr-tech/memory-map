-- Memory Map / IDZ2. LOCAL DRAFT, NOT APPLIED OR RUNTIME-TESTED.
-- Apply only to a dedicated Supabase project as its migration owner (postgres).
-- Prerequisites and single-dispatch media protocol: docs/supabase-contract-2026-12-12.md.
-- Never mutate storage.objects/buckets with SQL. Create empty private buckets via API first.
begin;

-- Fail rather than overwrite an existing application or reuse existing RPC names.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'memory_map')
     or exists (select 1 from pg_proc p join pg_namespace n on n.oid=p.pronamespace
                where n.nspname='public' and p.proname like 'mmp\_%' escape '\') then
    raise exception 'MMP_PREFLIGHT: application schema/RPC already exists';
  end if;
  if current_setting('server_version_num')::integer < 150000 then
    raise exception 'MMP_PREFLIGHT: PostgreSQL 15+ required';
  end if;
  if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
      where n.nspname='storage' and c.relname in ('objects','buckets') and c.relrowsecurity)<>2 then
    raise exception 'MMP_PREFLIGHT: Storage RLS must be enabled';
  end if;
  if to_regprocedure('storage.allow_only_operation(text)') is null then
    raise exception 'MMP_PREFLIGHT: operation-aware Storage helper required';
  end if;
  if not exists (select 1 from storage.buckets where id='memory-photos' and name=id
       and not public and file_size_limit=15728640
       and allowed_mime_types @> array['image/jpeg','image/png','image/webp']::text[]
       and allowed_mime_types <@ array['image/jpeg','image/png','image/webp']::text[])
     or not exists (select 1 from storage.buckets where id='memory-videos' and name=id
       and not public and file_size_limit=50000000
       and allowed_mime_types @> array['video/mp4','video/webm']::text[]
       and allowed_mime_types <@ array['video/mp4','video/webm']::text[]) then
    raise exception 'MMP_PREFLIGHT: configure exact private bucket limits via Storage API first';
  end if;
  if exists (select 1 from storage.objects where bucket_id in ('memory-photos','memory-videos')) then
    raise exception 'MMP_PREFLIGHT: dedicated buckets must be empty';
  end if;
end $$;

create schema memory_map;
revoke all on schema memory_map from public, anon, authenticated, service_role;
-- These defaults concern FUTURE functions owned by the executing migration role.
-- Global PUBLIC default must be revoked globally, not only per schema.
alter default privileges revoke execute on functions from public, anon, authenticated, service_role;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated, service_role;
alter default privileges in schema memory_map revoke execute on functions from public, anon, authenticated, service_role;
alter default privileges in schema memory_map revoke all on tables from public, anon, authenticated, service_role;
alter default privileges in schema memory_map revoke all on sequences from public, anon, authenticated, service_role;

create table memory_map.account_limits (
  owner_id uuid primary key references auth.users(id) on delete restrict,
  quota_bytes bigint not null default 300000000 check (quota_bytes=300000000),
  validation_timezone text not null default 'Europe/Moscow' check (validation_timezone='Europe/Moscow')
);
-- Empty allowlist. No UUIDs, credentials, automatic enrollment or sign-up here.
create table memory_map.places (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references memory_map.account_limits(owner_id),
  name text not null check (name=btrim(name) and char_length(name) between 1 and 120),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  unique (owner_id,id)
);
create table memory_map.visits (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references memory_map.account_limits(owner_id),
  place_id uuid not null,
  local_date_time timestamp without time zone not null
    check (isfinite(local_date_time) and local_date_time=date_trunc('minute',local_date_time)),
  title text not null default '' check (char_length(title)<=160),
  note text not null default '' check (char_length(note)<=5000),
  created_at timestamptz not null default date_trunc('milliseconds',clock_timestamp()),
  date_source text not null check (date_source in ('manual','exif')),
  date_file text not null default '' check (char_length(date_file)<=255),
  revision bigint not null default 1 check (revision>0),
  unique (owner_id,id),
  foreign key (owner_id,place_id) references memory_map.places(owner_id,id)
);
create index visits_chronological on memory_map.visits(owner_id,local_date_time,created_at,id);
create index visits_place on memory_map.visits(owner_id,place_id);
create table memory_map.people (
  id uuid primary key,
  owner_id uuid not null references memory_map.account_limits(owner_id),
  name text not null check (name=btrim(name) and char_length(name) between 2 and 60),
  color text not null check (color ~ '^#[0-9A-Fa-f]{6}$'),
  created_at timestamptz not null default date_trunc('milliseconds',clock_timestamp()),
  unique (owner_id,id)
);
-- Database collation must be checked for Russian case folding before acceptance.
create unique index people_name_ci on memory_map.people(owner_id,lower(name));
create table memory_map.visit_people (
  owner_id uuid not null,
  visit_id uuid not null,
  person_id uuid not null,
  position integer not null check (position>=0),
  primary key (owner_id,visit_id,person_id),
  unique (owner_id,visit_id,position),
  foreign key (owner_id,visit_id) references memory_map.visits(owner_id,id) on delete cascade,
  foreign key (owner_id,person_id) references memory_map.people(owner_id,id)
);
create index visit_people_person on memory_map.visit_people(owner_id,person_id);
create table memory_map.operations (
  id uuid primary key,
  owner_id uuid not null references memory_map.account_limits(owner_id),
  kind text not null check (kind in ('create','edit','delete')),
  visit_id uuid,
  expected_revision bigint,
  state text not null check (state in ('uploading','sealed','committed_pending','committed','cancelled_pending','cancelled')),
  request jsonb not null check (jsonb_typeof(request)='object'),
  uploads_verified boolean not null default false,
  verification_evidence text,
  cleanup_evidence text,
  result jsonb,
  created_at timestamptz not null default date_trunc('milliseconds',clock_timestamp()),
  unique (owner_id,id),
  foreign key (owner_id,visit_id) references memory_map.visits(owner_id,id) on delete set null (visit_id),
  check ((kind='create' and expected_revision is null) or (kind in ('edit','delete') and expected_revision is not null and expected_revision>0))
);
create unique index one_unfinished_operation on memory_map.operations(owner_id)
  where state in ('uploading','sealed');
create table memory_map.attachments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references memory_map.account_limits(owner_id),
  visit_id uuid,
  operation_id uuid not null,
  cleanup_operation_id uuid,
  bucket text not null check (bucket in ('memory-photos','memory-videos')),
  object_path text not null,
  name text not null check (char_length(name) between 1 and 255),
  mime_type text not null,
  size_bytes bigint check (size_bytes>0),
  -- A durable one-use dispatch, never leased/reissued, even after a timeout.
  upload_state text not null default 'ready' check (upload_state in ('ready','in_flight','succeeded')),
  upload_token uuid,
  uploaded_bytes bigint,
  storage_object_id uuid,
  check ((upload_state='ready' and upload_token is null and uploaded_bytes is null and storage_object_id is null)
      or (upload_state='in_flight' and upload_token is not null and uploaded_bytes is null and storage_object_id is null)
      or (upload_state='succeeded' and upload_token is not null and uploaded_bytes is not null and uploaded_bytes>0 and storage_object_id is not null)),
  reserved_bytes bigint not null,
  charged_bytes bigint not null check (charged_bytes>=0),
  shot_at timestamp without time zone check (isfinite(shot_at) and shot_at=date_trunc('minute',shot_at)),
  position integer not null check (position>=0),
  state text not null check (state in ('staged','active','cleanup','purged')),
  unique (owner_id,id),
  unique (bucket,object_path),
  foreign key (owner_id,visit_id) references memory_map.visits(owner_id,id) on delete set null (visit_id),
  foreign key (owner_id,operation_id) references memory_map.operations(owner_id,id),
  foreign key (owner_id,cleanup_operation_id) references memory_map.operations(owner_id,id),
  check ((bucket='memory-photos' and mime_type in ('image/jpeg','image/png','image/webp') and reserved_bytes=15728640)
      or (bucket='memory-videos' and mime_type in ('video/mp4','video/webm') and reserved_bytes=50000000)),
  check (size_bytes<=reserved_bytes and uploaded_bytes<=reserved_bytes and charged_bytes<=reserved_bytes),
  check (object_path=owner_id::text||'/'||operation_id::text||'/'||id::text||
    case mime_type when 'image/jpeg' then '.jpg' when 'image/png' then '.png'
      when 'image/webp' then '.webp' when 'video/mp4' then '.mp4' when 'video/webm' then '.webm' end),
  check ((state='staged' and visit_id is null and cleanup_operation_id is null and charged_bytes>0)
      or (state='active' and upload_state='succeeded' and visit_id is not null and size_bytes is not null and cleanup_operation_id is null and charged_bytes=size_bytes)
      or (state='cleanup' and visit_id is null and cleanup_operation_id is not null and charged_bytes>0)
      or (state='purged' and visit_id is null and cleanup_operation_id is not null and charged_bytes=0))
);
create index attachments_visit on memory_map.attachments(owner_id,visit_id);
create index attachments_operation on memory_map.attachments(owner_id,operation_id);
create index attachments_cleanup on memory_map.attachments(owner_id,cleanup_operation_id) where state='cleanup';

create function memory_map.allowed() returns boolean
language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from memory_map.account_limits a where a.owner_id=auth.uid());
$$;
create function memory_map.lock_account() returns uuid
language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'MMP_AUTH_REQUIRED'; end if;
  perform 1 from memory_map.account_limits where owner_id=u for update;
  if not found then raise exception 'MMP_ACCOUNT_NOT_ALLOWED'; end if;
  return u;
end $$;
create function memory_map.immutable_identity() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id
     or new.created_at is distinct from old.created_at then raise exception 'MMP_IMMUTABLE_IDENTITY'; end if;
  return new;
end $$;
create trigger visits_identity before update on memory_map.visits
  for each row execute function memory_map.immutable_identity();
create trigger people_identity before update on memory_map.people
  for each row execute function memory_map.immutable_identity();
create trigger operations_identity before update on memory_map.operations
  for each row execute function memory_map.immutable_identity();

-- Reject unexpected JSON keys, including owner/id/createdAt/path/claimed sizes.
create function memory_map.keys_only(j jsonb, keys text[]) returns void
language plpgsql set search_path = '' as $$
begin
  if jsonb_typeof(j) is distinct from 'object' then raise exception 'MMP_INVALID_OBJECT'; end if;
  if exists (select 1 from jsonb_object_keys(j) k where not (k=any(keys))) then raise exception 'MMP_UNKNOWN_FIELD'; end if;
end $$;
create function memory_map.minute_value(value text) returns timestamp without time zone
language plpgsql set search_path = '' as $$
declare t timestamp without time zone;
begin
  if value is null or value !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$' then
    raise exception 'MMP_INVALID_MINUTE';
  end if;
  t := value::timestamp without time zone;
  if not isfinite(t) or to_char(t,'YYYY-MM-DD"T"HH24:MI')<>value then raise exception 'MMP_INVALID_MINUTE'; end if;
  return t;
end $$;
create function memory_map.uuid_array(j jsonb) returns uuid[]
language plpgsql set search_path = '' as $$
declare a uuid[];
begin
  if jsonb_typeof(j) is distinct from 'array' then raise exception 'MMP_INVALID_ID_ARRAY'; end if;
  if exists (select 1 from jsonb_array_elements(j) v where jsonb_typeof(v)<>'string') then raise exception 'MMP_INVALID_ID_ARRAY'; end if;
  select coalesce(array_agg(v::uuid order by n),'{}'::uuid[]) into a from jsonb_array_elements_text(j) with ordinality x(v,n);
  if cardinality(a)<>(select count(distinct v) from unnest(a) v) then raise exception 'MMP_DUPLICATE_ID'; end if;
  return a;
end $$;

-- Validates all live references again at finalization. Does not create a place.
create function memory_map.validate_payload(u uuid, target uuid, p jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare ids uuid[]; keep uuid[]; q jsonb; t timestamp without time zone;
begin
  perform memory_map.keys_only(p,array['place_id','new_place','local_date_time','title','note','date_source','date_file','person_ids','keep_attachment_ids']);
  if ((p->>'place_id') is null)=((p->'new_place') is null) then raise exception 'MMP_CHOOSE_ONE_PLACE'; end if;
  if p->>'place_id' is not null then
    if not exists (select 1 from memory_map.places where owner_id=u and id=(p->>'place_id')::uuid) then raise exception 'MMP_PLACE_NOT_FOUND'; end if;
  else
    q := p->'new_place'; perform memory_map.keys_only(q,array['name','lat','lng']);
    if jsonb_typeof(q->'name') is distinct from 'string' or char_length(btrim(q->>'name')) not between 1 and 120
       or jsonb_typeof(q->'lat') is distinct from 'number' or jsonb_typeof(q->'lng') is distinct from 'number'
       or (q->>'lat')::double precision not between -90 and 90 or (q->>'lng')::double precision not between -180 and 180 then
      raise exception 'MMP_INVALID_PLACE';
    end if;
  end if;
  t := memory_map.minute_value(p->>'local_date_time');
  if jsonb_typeof(p->'local_date_time') is distinct from 'string'
     or jsonb_typeof(p->'title') is distinct from 'string' or char_length(p->>'title')>160
     or jsonb_typeof(p->'note') is distinct from 'string' or char_length(p->>'note')>5000
     or jsonb_typeof(p->'date_source') is distinct from 'string' or p->>'date_source' not in ('manual','exif')
     or jsonb_typeof(p->'date_file') is distinct from 'string' or char_length(p->>'date_file')>255 then
    raise exception 'MMP_INVALID_VISIT';
  end if;
  if p->>'date_source'='manual' and p->>'date_file'<>'' then raise exception 'MMP_INVALID_DATE_SOURCE'; end if;
  ids := memory_map.uuid_array(p->'person_ids'); keep := memory_map.uuid_array(p->'keep_attachment_ids');
  if exists (select 1 from unnest(ids) v where not exists (select 1 from memory_map.people x where x.owner_id=u and x.id=v)) then raise exception 'MMP_PERSON_NOT_FOUND'; end if;
  if exists (select 1 from unnest(keep) v where not exists (select 1 from memory_map.attachments x
      where x.owner_id=u and x.id=v and x.visit_id=target and x.state='active')) then raise exception 'MMP_ATTACHMENT_NOT_FOUND'; end if;
end $$;

-- All seven tables have RLS; service tables have no client policies/grants.
alter table memory_map.account_limits enable row level security;
alter table memory_map.places enable row level security;
alter table memory_map.visits enable row level security;
alter table memory_map.people enable row level security;
alter table memory_map.visit_people enable row level security;
alter table memory_map.operations enable row level security;
alter table memory_map.attachments enable row level security;
create policy own_places on memory_map.places for select to authenticated using (owner_id=auth.uid() and memory_map.allowed());
create policy own_visits on memory_map.visits for select to authenticated using (owner_id=auth.uid() and memory_map.allowed());
create policy own_people on memory_map.people for select to authenticated using (owner_id=auth.uid() and memory_map.allowed());
create policy own_visit_people on memory_map.visit_people for select to authenticated using (owner_id=auth.uid() and memory_map.allowed());
create policy own_active_attachments on memory_map.attachments for select to authenticated using (owner_id=auth.uid() and state='active' and memory_map.allowed());

create function public.mmp_create_person(p_id uuid, p_name text, p_color text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := memory_map.lock_account(); r memory_map.people;
begin
  select * into r from memory_map.people where owner_id=u and id=p_id;
  if found then
    if r.name is distinct from btrim(p_name) or r.color is distinct from p_color then raise exception 'MMP_ID_REUSED'; end if;
  else
    insert into memory_map.people(id,owner_id,name,color) values(p_id,u,btrim(p_name),p_color) returning * into r;
  end if;
  return jsonb_build_object('id',r.id,'name',r.name,'color',r.color,'createdAt',(extract(epoch from r.created_at)*1000)::bigint);
end $$;

create function public.mmp_recover(p_operation_id uuid default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := memory_map.lock_account(); result jsonb;
begin
  -- Explicit NULL means all unfinished operations; a specific id also returns terminal results.
  select coalesce(jsonb_agg(jsonb_build_object('id',o.id,'kind',o.kind,'state',o.state,
      'request',o.request,'result',o.result,'uploads_verified',o.uploads_verified,
      'files',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'bucket',a.bucket,'path',a.object_path,
        'name',a.name,'mime_type',a.mime_type,'state',a.state,'size_bytes',a.size_bytes,'charged_bytes',a.charged_bytes,
        'position',a.position,'upload_state',a.upload_state) order by a.position,a.id) from memory_map.attachments a
        where a.owner_id=u and (a.operation_id=o.id or a.cleanup_operation_id=o.id)), '[]'::jsonb)) order by o.created_at,o.id),'[]'::jsonb)
    into result from memory_map.operations o where o.owner_id=u and
      ((p_operation_id is null and o.state in ('uploading','sealed','committed_pending','cancelled_pending')) or o.id=p_operation_id);
  return jsonb_build_object('operations',result,'quota_bytes',300000000,'validation_timezone','Europe/Moscow',
    'charged_bytes',(select coalesce(sum(charged_bytes),0) from memory_map.attachments where owner_id=u));
end $$;

create function public.mmp_begin(p_operation_id uuid, p_kind text, p_visit_id uuid,
  p_expected_revision bigint, p_payload jsonb, p_files jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := memory_map.lock_account(); op memory_map.operations; req jsonb;
  f jsonb; a uuid; cap bigint; total bigint := 0; photo_count integer := 0; video_count integer := 0;
  b text; mt text; ext text; i integer := 0; keep uuid[]; actual_revision bigint;
begin
  req := jsonb_build_object('kind',p_kind,'visit_id',p_visit_id,'expected_revision',p_expected_revision,'payload',p_payload,'files',p_files);
  select * into op from memory_map.operations where owner_id=u and id=p_operation_id;
  if found then
    if op.request is distinct from req then raise exception 'MMP_ID_REUSED'; end if;
    return public.mmp_recover(p_operation_id);
  end if;
  if p_kind is null or p_kind not in ('create','edit','delete') then raise exception 'MMP_INVALID_KIND'; end if;
  if exists (select 1 from memory_map.operations where owner_id=u and state in ('uploading','sealed')) then raise exception 'MMP_OPERATION_PENDING'; end if;
  if p_kind='create' then
    if p_visit_id is not null or p_expected_revision is not null then raise exception 'MMP_INVALID_TARGET'; end if;
  else
    select revision into actual_revision from memory_map.visits where owner_id=u and id=p_visit_id;
    if not found then raise exception 'MMP_VISIT_NOT_FOUND'; end if;
    if actual_revision is distinct from p_expected_revision then raise exception 'MMP_REVISION_CONFLICT'; end if;
  end if;
  if jsonb_typeof(p_files) is distinct from 'array' or jsonb_array_length(p_files)>12 then raise exception 'MMP_INVALID_FILES'; end if;
  if p_kind='delete' then
    if p_payload is distinct from '{}'::jsonb or p_files<>'[]'::jsonb then raise exception 'MMP_INVALID_DELETE'; end if;
    keep := '{}'::uuid[];
  else
    perform memory_map.validate_payload(u,p_visit_id,p_payload);
    keep := memory_map.uuid_array(p_payload->'keep_attachment_ids');
    select count(*) filter (where bucket='memory-photos'), count(*) filter (where bucket='memory-videos')
      into photo_count,video_count from memory_map.attachments where owner_id=u and id=any(keep);
  end if;
  -- Validate before writing any rows; transaction rollback also protects reservations.
  for f in select value from jsonb_array_elements(p_files) loop
    perform memory_map.keys_only(f,array['name','mime_type','shot_at']);
    mt := f->>'mime_type';
    if jsonb_typeof(f->'name') is distinct from 'string' or char_length(f->>'name') not between 1 and 255
       or jsonb_typeof(f->'mime_type') is distinct from 'string' or mt not in ('image/jpeg','image/png','image/webp','video/mp4','video/webm') then raise exception 'MMP_INVALID_FILE'; end if;
    if f ? 'shot_at' and f->'shot_at'<>'null'::jsonb then perform memory_map.minute_value(f->>'shot_at'); end if;
    if mt like 'image/%' then photo_count:=photo_count+1; cap:=15728640; else video_count:=video_count+1; cap:=50000000; end if;
    total:=total+cap;
  end loop;
  if photo_count>10 or video_count>2 then raise exception 'MMP_FILE_COUNT'; end if;
  if (select coalesce(sum(charged_bytes),0) from memory_map.attachments where owner_id=u)+total >
      (select quota_bytes from memory_map.account_limits where owner_id=u) then raise exception 'MMP_QUOTA'; end if;
  insert into memory_map.operations(id,owner_id,kind,visit_id,expected_revision,state,request)
    values(p_operation_id,u,p_kind,p_visit_id,p_expected_revision,'uploading',req);
  for f in select value from jsonb_array_elements(p_files) loop
    a:=gen_random_uuid(); mt:=f->>'mime_type';
    b:=case when mt like 'image/%' then 'memory-photos' else 'memory-videos' end;
    cap:=case when mt like 'image/%' then 15728640 else 50000000 end;
    ext:=case mt when 'image/jpeg' then '.jpg' when 'image/png' then '.png' when 'image/webp' then '.webp' when 'video/mp4' then '.mp4' else '.webm' end;
    insert into memory_map.attachments(id,owner_id,operation_id,bucket,object_path,name,mime_type,reserved_bytes,charged_bytes,shot_at,position,state)
      values(a,u,p_operation_id,b,u::text||'/'||p_operation_id::text||'/'||a::text||ext,f->>'name',mt,cap,cap,
        case when f->>'shot_at' is null then null else memory_map.minute_value(f->>'shot_at') end,cardinality(keep)+i,'staged');
    i:=i+1;
  end loop;
  return public.mmp_recover(p_operation_id);
end $$;

create function public.mmp_seal(p_operation_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := memory_map.lock_account(); op memory_map.operations;
begin
  select * into op from memory_map.operations where owner_id=u and id=p_operation_id;
  if not found then raise exception 'MMP_OPERATION_NOT_FOUND'; end if;
  if op.state='uploading' then
    update memory_map.operations set state='sealed', uploads_verified=not exists
      (select 1 from memory_map.attachments where owner_id=u and operation_id=op.id and state='staged') where id=op.id and owner_id=u;
  end if;
  return public.mmp_recover(p_operation_id);
end $$;

-- Service-only dispatch. A second call (including with the SAME token) NEVER
-- grants dispatch again. Lost claim response burns the attempt; retain reserve.
create function public.mmp_claim_upload(p_owner_id uuid, p_operation_id uuid, p_attachment_id uuid, p_token uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a memory_map.attachments;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'MMP_SERVICE_ONLY'; end if;
  perform 1 from memory_map.account_limits where owner_id=p_owner_id for update;
  if not found then raise exception 'MMP_ACCOUNT_NOT_ALLOWED'; end if;
  select * into a from memory_map.attachments where owner_id=p_owner_id and operation_id=p_operation_id and id=p_attachment_id;
  if not found then raise exception 'MMP_ATTACHMENT_NOT_FOUND'; end if;
  if a.upload_state<>'ready' then return jsonb_build_object('claimed',false,'upload_state',a.upload_state); end if;
  if p_token is null or a.state<>'staged' or not exists
    (select 1 from memory_map.operations where owner_id=p_owner_id and id=p_operation_id and state='uploading') then
    raise exception 'MMP_UPLOAD_CLOSED';
  end if;
  update memory_map.attachments set upload_state='in_flight',upload_token=p_token where owner_id=p_owner_id and id=a.id;
  return jsonb_build_object('claimed',true,'bucket',a.bucket,'path',a.object_path,'mime_type',a.mime_type,'reserved_bytes',a.reserved_bytes);
end $$;

-- Call ONLY after a complete successful Storage response, never on timeout,
-- error, object visibility alone, or a client assertion. May arrive AFTER cancel.
create function public.mmp_ack_upload(p_owner_id uuid, p_operation_id uuid, p_attachment_id uuid,
  p_token uuid, p_bytes bigint, p_object_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare a memory_map.attachments; m jsonb; object_id uuid; n integer;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'MMP_SERVICE_ONLY'; end if;
  perform 1 from memory_map.account_limits where owner_id=p_owner_id for update;
  if not found then raise exception 'MMP_ACCOUNT_NOT_ALLOWED'; end if;
  select * into a from memory_map.attachments where owner_id=p_owner_id and operation_id=p_operation_id and id=p_attachment_id;
  if not found or a.upload_token is distinct from p_token or p_token is null then raise exception 'MMP_ATTEMPT_MISMATCH'; end if;
  if a.upload_state='succeeded' then
    if a.uploaded_bytes is distinct from p_bytes or a.storage_object_id is distinct from p_object_id then raise exception 'MMP_ATTEMPT_MISMATCH'; end if;
    return jsonb_build_object('acknowledged',true);
  end if;
  if a.upload_state<>'in_flight' or a.state not in ('staged','cleanup') then raise exception 'MMP_UPLOAD_CLOSED'; end if;
  select count(*) into n from storage.objects where bucket_id=a.bucket and name=a.object_path;
  if n<>1 then raise exception 'MMP_OBJECT_MISSING_OR_VERSIONED'; end if;
  select id,metadata into object_id,m from storage.objects where bucket_id=a.bucket and name=a.object_path;
  if p_object_id is null or object_id is distinct from p_object_id or p_bytes is null or p_bytes<=0 or p_bytes>a.reserved_bytes
    or m->>'size' is distinct from p_bytes::text or m->>'mimetype' is distinct from a.mime_type then
    raise exception 'MMP_OBJECT_METADATA';
  end if;
  -- Storage service-role uploads have no end-user owner_id. Ownership here comes
  -- from the trusted manifest and composite application relations, not that field.
  update memory_map.attachments set upload_state='succeeded',uploaded_bytes=p_bytes,storage_object_id=object_id
    where owner_id=p_owner_id and id=a.id;
  return jsonb_build_object('acknowledged',true);
end $$;

create function public.mmp_verify_uploads(p_owner_id uuid, p_operation_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare op memory_map.operations; a memory_map.attachments; m jsonb; object_id uuid; n integer;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'MMP_SERVICE_ONLY'; end if;
  perform 1 from memory_map.account_limits where owner_id=p_owner_id for update;
  if not found then raise exception 'MMP_ACCOUNT_NOT_ALLOWED'; end if;
  select * into op from memory_map.operations where owner_id=p_owner_id and id=p_operation_id;
  if not found or op.state<>'sealed' then raise exception 'MMP_NOT_SEALED'; end if;
  if op.uploads_verified then return jsonb_build_object('verified',true); end if;
  for a in select * from memory_map.attachments where owner_id=p_owner_id and operation_id=op.id and state='staged' loop
    if a.upload_state<>'succeeded' then raise exception 'MMP_UPLOAD_UNSETTLED'; end if;
    select count(*) into n from storage.objects where bucket_id=a.bucket and name=a.object_path;
    if n<>1 then raise exception 'MMP_OBJECT_MISSING_OR_VERSIONED'; end if;
    select id,metadata into object_id,m from storage.objects where bucket_id=a.bucket and name=a.object_path;
    if object_id is distinct from a.storage_object_id or m->>'size' is distinct from a.uploaded_bytes::text
      or m->>'mimetype' is distinct from a.mime_type then raise exception 'MMP_OBJECT_CHANGED'; end if;
    update memory_map.attachments set size_bytes=uploaded_bytes,charged_bytes=uploaded_bytes where owner_id=p_owner_id and id=a.id;
  end loop;
  update memory_map.operations set uploads_verified=true,verification_evidence='single-dispatch-v1'
    where owner_id=p_owner_id and id=op.id;
  return jsonb_build_object('verified',true);
end $$;

create function public.mmp_finalize(p_operation_id uuid) returns jsonb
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
    update memory_map.attachments a set position=x.n-1 from unnest(keep) with ordinality x(id,n)
      where a.owner_id=u and a.id=x.id;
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

create function public.mmp_cancel(p_operation_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := memory_map.lock_account(); op memory_map.operations;
begin
  select * into op from memory_map.operations where owner_id=u and id=p_operation_id;
  if not found then raise exception 'MMP_OPERATION_NOT_FOUND'; end if;
  -- A lost successful response MUST NOT turn a committed operation into cancellation.
  if op.state in ('uploading','sealed') then
    update memory_map.attachments set state='cleanup',cleanup_operation_id=op.id
      where owner_id=u and operation_id=op.id and state='staged';
    update memory_map.operations set state=case when exists
      (select 1 from memory_map.attachments where owner_id=u and cleanup_operation_id=op.id and state='cleanup')
      then 'cancelled_pending' else 'cancelled' end,result=jsonb_build_object('status','cancelled')
      where owner_id=u and id=op.id;
  end if;
  return public.mmp_recover(p_operation_id);
end $$;

-- Per-file acknowledgment: call only after successful Storage remove (or for
-- ready: no writer ever claimed). No global switch/evidence bypass exists.
create function public.mmp_confirm_cleanup(p_owner_id uuid, p_operation_id uuid, p_attachment_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare op memory_map.operations; a memory_map.attachments;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'MMP_SERVICE_ONLY'; end if;
  perform 1 from memory_map.account_limits where owner_id=p_owner_id for update;
  if not found then raise exception 'MMP_ACCOUNT_NOT_ALLOWED'; end if;
  select * into op from memory_map.operations where owner_id=p_owner_id and id=p_operation_id;
  if not found then raise exception 'MMP_OPERATION_NOT_FOUND'; end if;
  select * into a from memory_map.attachments where owner_id=p_owner_id and cleanup_operation_id=op.id and id=p_attachment_id;
  if not found then raise exception 'MMP_ATTACHMENT_NOT_FOUND'; end if;
  if a.state='purged' then return jsonb_build_object('purged',true); end if;
  if op.state not in ('committed_pending','cancelled_pending') or a.state<>'cleanup' then raise exception 'MMP_NOT_CLEANUP'; end if;
  if a.upload_state='in_flight' then raise exception 'MMP_UPLOAD_UNSETTLED'; end if;
  if exists (select 1 from storage.objects where bucket_id=a.bucket and name=a.object_path) then raise exception 'MMP_OBJECT_STILL_PRESENT'; end if;
  update memory_map.attachments set state='purged',charged_bytes=0 where owner_id=p_owner_id and id=a.id;
  if not exists (select 1 from memory_map.attachments where owner_id=p_owner_id and cleanup_operation_id=op.id and state='cleanup') then
    update memory_map.operations set state=case when op.state='committed_pending' then 'committed' else 'cancelled' end,
      cleanup_evidence='single-dispatch-v1' where owner_id=p_owner_id and id=op.id;
  end if;
  return jsonb_build_object('purged',true);
end $$;

-- Only staged files of this operation and irreversible cleanup candidates.
-- Active attachments can NEVER be returned as delete candidates.
create function public.mmp_service_manifest(p_owner_id uuid, p_operation_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare op memory_map.operations; result jsonb;
begin
  if coalesce(auth.role(),'')<>'service_role' then raise exception 'MMP_SERVICE_ONLY'; end if;
  perform 1 from memory_map.account_limits where owner_id=p_owner_id for update;
  if not found then raise exception 'MMP_ACCOUNT_NOT_ALLOWED'; end if;
  select * into op from memory_map.operations where owner_id=p_owner_id and id=p_operation_id;
  if not found then raise exception 'MMP_OPERATION_NOT_FOUND'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'bucket',a.bucket,'path',a.object_path,
    'state',a.state,'upload_state',a.upload_state,'mime_type',a.mime_type,'reserved_bytes',a.reserved_bytes,
    'charged_bytes',a.charged_bytes) order by a.position,a.id),'[]'::jsonb)
    into result from memory_map.attachments a where a.owner_id=p_owner_id and
      ((a.operation_id=op.id and a.state='staged') or (a.cleanup_operation_id=op.id and a.state='cleanup'));
  return jsonb_build_object('operation_id',op.id,'owner_id',p_owner_id,'state',op.state,'files',result);
end $$;

create function public.mmp_read_diary() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare u uuid := memory_map.lock_account(); answer jsonb;
begin
  select jsonb_build_object(
    'places',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'lat',lat,'lng',lng) order by id) from memory_map.places where owner_id=u),'[]'::jsonb),
    'people',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'color',color,'createdAt',(extract(epoch from created_at)*1000)::bigint) order by created_at,id) from memory_map.people where owner_id=u),'[]'::jsonb),
    'visits',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'placeId',v.place_id,
      'localDateTime',to_char(v.local_date_time,'YYYY-MM-DD"T"HH24:MI'),'title',v.title,'note',v.note,
      'createdAt',(extract(epoch from v.created_at)*1000)::bigint,'revision',v.revision,'dateSource',v.date_source,'dateFile',v.date_file,
      'personIds',coalesce((select jsonb_agg(x.person_id order by x.position) from memory_map.visit_people x where x.owner_id=u and x.visit_id=v.id),'[]'::jsonb),
      'media',coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'type',a.mime_type,'size',a.size_bytes,
        'bucket',a.bucket,'path',a.object_path,'shotAt',case when a.shot_at is null then null else
          jsonb_build_object('date',to_char(a.shot_at,'YYYY-MM-DD'),'time',to_char(a.shot_at,'HH24:MI')) end) order by a.position,a.id)
        from memory_map.attachments a where a.owner_id=u and a.visit_id=v.id and a.state='active'),'[]'::jsonb))
      order by v.local_date_time,v.created_at,v.id) from memory_map.visits v where v.owner_id=u),'[]'::jsonb)) into answer;
  return answer;
end $$;

-- Client Storage writes are completely closed. Only the trusted gateway has a
-- write credential. Read authorization uses application ownership, not service
-- upload storage.objects.owner_id (which is empty).
create function memory_map.storage_read_allowed(b text, path text) returns boolean
language sql stable security definer set search_path = '' as $$
  select memory_map.allowed() and
    (storage.allow_only_operation('storage.object.get_authenticated') or
      storage.allow_only_operation('object.get_authenticated_info')) and exists (
        select 1 from memory_map.attachments a where a.owner_id=auth.uid()
          and a.bucket=b and a.object_path=path and a.state='active');
$$;

-- Restrictive guards prevent another permissive policy from widening these buckets.
-- No authenticated DELETE/UPDATE, copying, moving, signed URLs, signed uploads or listing.
create policy mmp_storage_guard on storage.objects as restrictive for all to anon,authenticated
  using (bucket_id not in ('memory-photos','memory-videos') or memory_map.storage_read_allowed(bucket_id,name))
  with check (bucket_id not in ('memory-photos','memory-videos'));
create policy mmp_storage_read on storage.objects for select to authenticated
  using (bucket_id in ('memory-photos','memory-videos') and memory_map.storage_read_allowed(bucket_id,name));
-- Separate restrictive guards explicitly deny UPDATE/DELETE even if future SELECT helpers change.
create policy mmp_storage_no_update on storage.objects as restrictive for update to anon,authenticated
  using (bucket_id not in ('memory-photos','memory-videos')) with check (bucket_id not in ('memory-photos','memory-videos'));
create policy mmp_storage_no_delete on storage.objects as restrictive for delete to anon,authenticated
  using (bucket_id not in ('memory-photos','memory-videos'));
create policy mmp_bucket_guard on storage.buckets as restrictive for all to anon,authenticated
  using (id not in ('memory-photos','memory-videos')) with check (id not in ('memory-photos','memory-videos'));

-- Clear any automatic Supabase default grants on all application objects.
revoke all on all tables in schema memory_map from public,anon,authenticated,service_role;
revoke all on all functions in schema memory_map from public,anon,authenticated,service_role;
grant usage on schema memory_map to authenticated,anon;
grant select on memory_map.places,memory_map.visits,memory_map.people,memory_map.visit_people,memory_map.attachments to authenticated;
grant execute on function memory_map.allowed(),memory_map.storage_read_allowed(text,text) to authenticated,anon;
-- Only our newly defined public functions, without altering unrelated existing functions.
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
      where n.nspname='public' and p.proname like 'mmp\_%' escape '\' loop
    execute format('revoke all on function %s from public,anon,authenticated,service_role',f.signature);
  end loop;
end $$;
grant execute on function public.mmp_create_person(uuid,text,text),public.mmp_begin(uuid,text,uuid,bigint,jsonb,jsonb),
  public.mmp_recover(uuid),public.mmp_seal(uuid),public.mmp_finalize(uuid),public.mmp_cancel(uuid),public.mmp_read_diary() to authenticated;
grant execute on function public.mmp_verify_uploads(uuid,uuid),public.mmp_confirm_cleanup(uuid,uuid,uuid),public.mmp_service_manifest(uuid,uuid),
  public.mmp_claim_upload(uuid,uuid,uuid,uuid),public.mmp_ack_upload(uuid,uuid,uuid,uuid,bigint,uuid) to service_role;
commit;
