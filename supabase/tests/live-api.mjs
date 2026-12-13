// Explicit isolated hosted acceptance. Native Node APIs, no dependencies.
// Credentials/tokens/passwords only in ignored work/, never in output/evidence.
import { readFile, writeFile, chmod } from 'node:fs/promises';
import { randomBytes, randomUUID, createHash, createHmac } from 'node:crypto';
import assert from 'node:assert/strict';
import {request as httpsRequest} from 'node:https';
import {openSync,closeSync,unlinkSync} from 'node:fs';
import {createHandler,createSupabaseAdapter} from '../functions/memory-media/protocol.mjs';
const dir = 'work/supabase-live/';
// Every phase writes one shared evidence/state journal: forbid parallel runs.
const lockPath=dir+'.run.lock',lock=openSync(lockPath,'wx',0o600);
process.on('exit',()=>{closeSync(lock);unlinkSync(lockPath);});
const cfg = JSON.parse(await readFile(dir + '.env.json', 'utf8'));
assert.equal(cfg.project_ref, 'ggjumoklbfiqssvabewt');
assert.equal(cfg.url, 'https://ggjumoklbfiqssvabewt.supabase.co');
for (const [name, role] of [['public_key', 'anon'], ['service_key', 'service_role']]) {
  const claims = JSON.parse(Buffer.from(cfg[name].split('.')[1], 'base64url'));
  assert.equal(claims.ref, cfg.project_ref); assert.equal(claims.role, role);
}
let state;
try { state = JSON.parse(await readFile(dir + '.state.json', 'utf8')); }
catch { state = { users: {}, cases: {}, run: '20261212-' + randomBytes(4).toString('hex') }; }
async function persist() {
  await writeFile(dir + '.state.json', JSON.stringify(state), { mode: 0o600 });
  await chmod(dir + '.state.json', 0o600);
}
let evidence;
try { evidence = JSON.parse(await readFile(dir + 'results.json', 'utf8')); } catch { evidence = []; }
async function record(name, details) {
  const entry = { at: new Date().toISOString(), name, ...details };
  evidence.push(entry);
  await writeFile(dir + 'results.json', JSON.stringify(evidence, null, 2), { mode: 0o600 });
  console.log(JSON.stringify(entry));
}
async function request(method, path, { who = 'anon', body, raw, mime, headers = {}, timeout = 120000 } = {}) {
  assert(path.startsWith('/') && !path.startsWith('//'));
  const key = who === 'service' ? cfg.service_key : cfg.public_key;
  const token = who === 'service' ? key : who === 'anon' ? key : state.users[who].access_token;
  const h = { apikey: key, Authorization: `Bearer ${token}`, Origin: cfg.origin, ...headers };
  if (body !== undefined) h['Content-Type'] = 'application/json';
  if (mime) h['Content-Type'] = mime;
  const start = performance.now();
  if(raw?.length>1000000) {
    // Native HTTPS makes early 413 observable while a large request is being
    // written. Exactly one request; never retries an upload after uncertainty.
    h['Content-Length']=String(raw.length);
    return await new Promise((resolve,reject)=>{
      const q=httpsRequest(cfg.url+path,{method,headers:h},r=>{
        const chunks=[];r.on('data',c=>chunks.push(c));r.on('error',reject);r.on('end',()=>{
          const bytes=Buffer.concat(chunks);let value;try{value=JSON.parse(bytes);}catch{value=null;}
          resolve({status:r.statusCode,value,bytes,ms:Math.round(performance.now()-start),request_id:r.headers['sb-request-id'],cors:r.headers['access-control-allow-origin']});q.destroy();
        });
      });
      q.setTimeout(180000,()=>q.destroy(new Error('large request timeout')));q.on('error',reject);q.end(raw);
    });
  }
  const r = await fetch(cfg.url + path, { method, headers: h,
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
    redirect: 'error', signal: AbortSignal.timeout(timeout) });
  const bytes = new Uint8Array(await r.arrayBuffer());
  let value;
  try { value = JSON.parse(new TextDecoder().decode(bytes)); } catch { value = null; }
  return { status: r.status, value, bytes, ms: Math.round(performance.now() - start),
    request_id: r.headers.get('sb-request-id'), cors: r.headers.get('access-control-allow-origin') };
}
const rpc = (who, name, body = {}) => request('POST', '/rest/v1/rpc/' + name, { who, body });
const ok = (r) => { assert(r.status >= 200 && r.status < 300, `HTTP ${r.status}; code=${r.value?.code ?? 'none'}; message=${/^MMP_/.test(r.value?.message ?? '') ? r.value.message : 'provider error'}`); return r.value; };
const op = () => randomUUID();
const diary = async who => ok(await rpc(who, 'mmp_read_diary'));
const recover = async (who, id = null) => ok(await rpc(who, 'mmp_recover', {p_operation_id:id}));
const edge = (who, action, id, attachment, options={}) => request('POST', '/functions/v1/memory-media/' + action
  + (id ? '?operation_id=' + id + (attachment ? '&attachment_id=' + attachment : '') : ''), {who,...options});
async function denied(name, response, expected) {
  assert(response.status >= 400, name + ': unexpectedly allowed');
  if (expected) assert.equal(response.value?.message, expected, name);
  await record(name, {status:response.status, code:response.value?.code,
    mmp:/^MMP_[A-Z_]+$/.test(response.value?.message??'')?response.value.message:undefined,
    rls:/row.level security|permission denied/i.test(response.value?.message??'')});
}
async function begin(who, kind, p, files=[], target=null, revision=null, label='') {
  const id=(label && state.operations?.find(x=>x.who===who && x.label===label)?.id)||op();
  (state.operations??=[]).push({who,id,kind,label}); await persist();
  const args={p_operation_id:id,p_kind:kind,p_visit_id:target,p_expected_revision:revision,p_payload:p,p_files:files};
  const result=ok(await rpc(who,'mmp_begin',args));
  return {id,args,result,file:result.operations.find(o=>o.id===id)?.files?.[0]};
}
async function finalize(who, b) {
  ok(await rpc(who,'mmp_seal',{p_operation_id:b.id}));
  return ok(await rpc(who,'mmp_finalize',{p_operation_id:b.id}));
}
async function cancel(who, id) { return ok(await rpc(who,'mmp_cancel',{p_operation_id:id})); }
function atPlace(id, extra={}) { const p=payload(extra); delete p.new_place; p.place_id=id; return p; }
const payload = (more = {}) => ({ new_place: { name: 'Synthetic park', lat: 55.72, lng: 37.6 },
  local_date_time: '2026-12-10T12:30', title: 'Synthetic acceptance', note: '', date_source: 'manual', date_file: '', person_ids: [], keep_attachment_ids: [], ...more });
async function login(who) {
  const user = state.users[who];
  const r = await request('POST', '/auth/v1/token?grant_type=password', { body: { email: user.email, password: user.password } });
  const value = ok(r); assert.equal(value.user.id, user.id); assert(value.user.email_confirmed_at);
  user.access_token = value.access_token; user.refresh_token = value.refresh_token; await persist();
  await record('email_password_login_' + who, { status: r.status, confirmed: true });
}

async function bootstrap() {
  const settings = ok(await request('GET', '/auth/v1/settings'));
  assert.equal(settings.disable_signup, true); assert.equal(settings.external.email, true);
  assert.equal(settings.external.anonymous_users, false);
  await record('auth_settings', { disable_signup: true, email: true, anonymous: false });
  let users = ok(await request('GET', '/auth/v1/admin/users?page=1&per_page=100', { who: 'service' })).users;
  assert(users.every(u => Object.values(state.users).some(v => v.email === u.email)), 'Unexpected existing users; stop');
  for (const who of ['A', 'B']) {
    let user = state.users[who];
    if (!user) {
      user = state.users[who] = { email: `memory-map-${who.toLowerCase()}-${state.run}@example.test`, password: randomBytes(30).toString('base64url') + '!Aa4' };
      await persist();
    }
    let existing = users.find(u => u.email === user.email);
    if (!existing) existing = ok(await request('POST', '/auth/v1/admin/users', { who: 'service', body: {
      email: user.email, password: user.password, email_confirm: true,
      user_metadata: { test_environment: 'memory-map-idz2', alias: who },
    } }));
    user.id = existing.id; await persist(); await login(who);
  }
  users = ok(await request('GET', '/auth/v1/admin/users?page=1&per_page=100', { who: 'service' })).users;
  assert.equal(users.length, 2);
  await record('two_confirmed_test_accounts', { count: users.length, A: state.users.A.id, B: state.users.B.id });
  const buckets = ok(await request('GET', '/storage/v1/bucket', { who: 'service' }));
  assert.equal(buckets.length, 2);
  for (const [id, cap, mime] of [['memory-photos', 15728640, ['image/jpeg','image/png','image/webp']], ['memory-videos',50000000,['video/mp4','video/webm']]]) {
    const b = buckets.find(x => x.id === id); assert(b); assert.equal(b.public,false); assert.equal(b.file_size_limit,cap); assert.deepEqual(b.allowed_mime_types.sort(),mime.sort());
  }
  await record('private_bucket_limits', { photos:15728640, videos:50000000, count:2 });
  const unsigned = await fetch(cfg.url + '/functions/v1/memory-media/recover', { method:'POST', headers:{apikey:cfg.public_key}, redirect:'error' });
  await unsigned.arrayBuffer();
  await record('edge_missing_jwt', { status: unsigned.status });
  console.log('ALLOWLIST_UUIDS_ONLY', state.users.A.id, state.users.B.id);
}

async function probe() {
  for (const who of ['A','B']) await login(who);
  for (const who of ['A','B','anon']) {
    const r = await rpc(who,'mmp_read_diary');
    await record('diary_probe_' + who, { status:r.status, code:r.value?.code, message:/^MMP_/.test(r.value?.message ?? '')?r.value.message:undefined,
      visits:r.value?.visits?.length });
  }
  const r = await request('POST','/functions/v1/memory-media/recover',{who:'A'});
  await record('edge_probe_A',{status:r.status,code:r.value?.code,cleanup_pending:r.value?.cleanup_pending});
}

async function core() {
  assert(!state.core_complete,'Core already completed; do not create duplicates');
  for(const who of ['A','B']) await login(who);
  assert.equal((await diary('A')).visits.length,0); assert.equal((await diary('B')).visits.length,0);
  for(const name of ['mmp_read_diary','mmp_create_person','mmp_begin','mmp_recover','mmp_seal','mmp_finalize','mmp_cancel']) {
    const args={mmp_read_diary:{},mmp_create_person:{p_id:op(),p_name:'Anon',p_color:'#123456'},
      mmp_begin:{p_operation_id:op(),p_kind:'create',p_visit_id:null,p_expected_revision:null,p_payload:payload(),p_files:[]},
      mmp_recover:{p_operation_id:null},mmp_seal:{p_operation_id:op()},mmp_finalize:{p_operation_id:op()},mmp_cancel:{p_operation_id:op()}}[name];
    await denied('anon_'+name,await rpc('anon',name,args));
  }
  state.people??={A:op(),B:op()}; const personA=state.people.A,personB=state.people.B; await persist();
  const person=ok(await rpc('A','mmp_create_person',{p_id:personA,p_name:'Аня',p_color:'#B9A0FF'}));
  assert.deepEqual(ok(await rpc('A','mmp_create_person',{p_id:personA,p_name:'Аня',p_color:'#B9A0FF'})),person);
  await denied('person_id_reuse',await rpc('A','mmp_create_person',{p_id:personA,p_name:'Other name',p_color:'#B9A0FF'}),'MMP_ID_REUSED');
  await denied('russian_case_duplicate',await rpc('A','mmp_create_person',{p_id:op(),p_name:'аня',p_color:'#123456'}));
  ok(await rpc('B','mmp_create_person',{p_id:personB,p_name:'Аня',p_color:'#B9A0FF'}));
  await record('people_owner_scope_case_and_repeat',{passed:true});
  const b1=await begin('A','create',payload({person_ids:[personA]}),[],null,null,'core-first');
  assert.deepEqual(ok(await rpc('A','mmp_begin',b1.args)),b1.result);
  await denied('operation_id_reused_changed_payload',await rpc('A','mmp_begin',{...b1.args,p_payload:payload({title:'changed'})}),'MMP_ID_REUSED');
  const saved1=await finalize('A',b1);
  assert.deepEqual(ok(await rpc('A','mmp_finalize',{p_operation_id:b1.id})),saved1);
  const v1=(await diary('A')).visits.find(v=>v.id===saved1.visit_id); assert(v1); assert.equal(v1.localDateTime,'2026-12-10T12:30');
  state.core={first:v1.id,place:v1.placeId,createdAt:v1.createdAt}; await persist();
  assert.equal((await diary('B')).visits.length,0);
  assert.equal((await recover('B',b1.id)).operations.length,0);
  await denied('B_cancel_A_operation',await rpc('B','mmp_cancel',{p_operation_id:b1.id}),'MMP_OPERATION_NOT_FOUND');
  for(const kind of ['edit','delete']) await denied('B_'+kind+'_A_visit',await rpc('B','mmp_begin',{
    p_operation_id:op(),p_kind:kind,p_visit_id:v1.id,p_expected_revision:1,p_payload:kind==='delete'?{}:atPlace(v1.placeId),p_files:[]}), 'MMP_VISIT_NOT_FOUND');
  await denied('B_foreign_place',await rpc('B','mmp_begin',{...b1.args,p_operation_id:op(),p_payload:atPlace(v1.placeId)}),'MMP_PLACE_NOT_FOUND');
  await denied('B_foreign_person',await rpc('B','mmp_begin',{...b1.args,p_operation_id:op(),p_payload:payload({person_ids:[personA]})}),'MMP_PERSON_NOT_FOUND');
  await denied('client_owner_override',await rpc('A','mmp_begin',{...b1.args,p_owner_id:state.users.B.id}));
  await denied('payload_owner_override',await rpc('A','mmp_begin',{...b1.args,p_operation_id:op(),p_payload:payload({owner_id:state.users.B.id})}),'MMP_UNKNOWN_FIELD');
  for(const [name,args] of [
    ['mmp_service_manifest',{p_owner_id:state.users.A.id,p_operation_id:b1.id}],
    ['mmp_claim_upload',{p_owner_id:state.users.A.id,p_operation_id:b1.id,p_attachment_id:op(),p_token:op()}],
    ['mmp_ack_upload',{p_owner_id:state.users.A.id,p_operation_id:b1.id,p_attachment_id:op(),p_token:op(),p_bytes:1,p_object_id:op()}],
    ['mmp_verify_uploads',{p_owner_id:state.users.A.id,p_operation_id:b1.id}],
    ['mmp_confirm_cleanup',{p_owner_id:state.users.A.id,p_operation_id:b1.id,p_attachment_id:op()}]]) {
    await denied('A_service_rpc_'+name,await rpc('A',name,args));
    await denied('anon_service_rpc_'+name,await rpc('anon',name,args));
  }
  for(const method of ['GET','POST','PATCH','DELETE']) await denied('direct_memory_map_'+method,
    await request(method,'/rest/v1/visits?select=*',{who:'A',headers:{'Accept-Profile':'memory_map','Content-Profile':'memory_map'},
      ...(method==='POST'||method==='PATCH'?{body:{title:'forbidden'}}:{})}));
  const b2=await begin('A','create',atPlace(v1.placeId),[],null,null,'core-second'); const saved2=await finalize('A',b2);
  assert.equal((await diary('A')).places.length,1); assert.equal((await diary('A')).visits.length,2);
  const edit=await begin('A','edit',atPlace(v1.placeId,{title:'Edited',person_ids:[personA]}),[],v1.id,1,'core-edit');
  const edited=await finalize('A',edit); assert.equal(edited.revision,2);
  const after=(await diary('A')).visits.find(v=>v.id===v1.id); assert.equal(after.createdAt,v1.createdAt); assert.equal(after.id,v1.id); assert.equal(after.title,'Edited');
  await denied('stale_revision',await rpc('A','mmp_begin',{...edit.args,p_operation_id:op()}),'MMP_REVISION_CONFLICT');
  // Simulated client loss AFTER an actual committed response: recover first.
  const recovered=await recover('A',edit.id); assert.deepEqual(recovered.operations[0].result,edited);
  await cancel('A',edit.id); assert.equal((await diary('A')).visits.length,2);
  const d1=await begin('A','delete',{},[],v1.id,2,'core-delete-one'); const deleted1=await finalize('A',d1); assert.equal(deleted1.removed_place_id,null);
  assert.equal((await diary('A')).places.length,1);
  const d2=await begin('A','delete',{},[],saved2.visit_id,1,'core-delete-last'); const deleted2=await finalize('A',d2); assert.equal(deleted2.removed_place_id,v1.placeId);
  const empty=await diary('A'); assert.equal(empty.visits.length,0); assert.equal(empty.places.length,0); assert.equal(empty.people.length,1);
  await record('CRUD_id_createdAt_revision_repeat_recover_delete_place_people',{passed:true,simulated_lost_finalize:true});
  const future=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(Date.now()+120000).replace(' ','T');
  const f=await begin('A','create',payload({local_date_time:future}),[],null,null,'future');
  ok(await rpc('A','mmp_seal',{p_operation_id:f.id})); await denied('Moscow_future_minute',await rpc('A','mmp_finalize',{p_operation_id:f.id}),'MMP_FUTURE_MINUTE'); await cancel('A',f.id);
  for(const value of ['2026-12-10T12:30:00','2026-12-10T12:30Z','2026-12-10T24:00','2026-02-30T12:30','0000-01-01T12:30']) await denied('invalid_minute_'+value,
    await rpc('A','mmp_begin',{...b1.args,p_operation_id:op(),p_payload:payload({local_date_time:value})}));
  const parallelArgs=[op(),op()].map(id=>({...b1.args,p_operation_id:id,p_payload:payload()}));
  state.parallel=parallelArgs.map(x=>x.p_operation_id); await persist();
  const races=await Promise.all(parallelArgs.map(args=>rpc('A','mmp_begin',args)));
  assert.equal(races.filter(r=>r.status===200).length,1);
  const won=races.findIndex(r=>r.status===200); await cancel('A',parallelArgs[won].p_operation_id);
  await record('concurrent_begin_one_winner',{statuses:races.map(r=>r.status),passed:true});
  state.core_complete=true; await persist();
}

const photo = {name:'synthetic.png',mime_type:'image/png',shot_at:null};
const video = {name:'synthetic.webm',mime_type:'video/webm',shot_at:null};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a6X0AAAAASUVORK5CYII=','base64');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const pathOf = file => `/storage/v1/object/authenticated/${file.bucket}/${file.path}`;
async function cleanup(who,id) {
  const r=await edge(who,'cleanup',id); ok(r); assert.equal(r.status,200,'Cleanup must be completed, not pending'); assert.equal(r.value.cleanup_pending,false); return r.value;
}
async function quota() {
  assert(state.core_complete && !state.quota_complete);
  assert.equal((await recover('A')).charged_bytes,0);
  const base={p_operation_id:op(),p_kind:'create',p_visit_id:null,p_expected_revision:null,p_payload:payload()};
  await denied('eleven_photos',await rpc('A','mmp_begin',{...base,p_files:Array(11).fill(photo)}),'MMP_FILE_COUNT');
  await denied('three_videos',await rpc('A','mmp_begin',{...base,p_files:Array(3).fill(video)}),'MMP_FILE_COUNT');
  await denied('forbidden_mime',await rpc('A','mmp_begin',{...base,p_files:[{name:'bad.mov',mime_type:'video/quicktime'}]}),'MMP_INVALID_FILE');
  await denied('claimed_size_field',await rpc('A','mmp_begin',{...base,p_files:[{...photo,size:1}]}),'MMP_UNKNOWN_FIELD');
  const max=await begin('A','create',payload(),[...Array(10).fill(photo),...Array(2).fill(video)],null,null,'quota-count-max');
  assert.equal(max.result.charged_bytes,257286400); await cancel('A',max.id); await cleanup('A',max.id);
  assert.equal((await recover('A')).charged_bytes,0);
  const pending=[];
  for(let i=0;i<3;i++) {const b=await begin('A','create',payload(),[video,video],null,null,'quota-100m-'+i); pending.push(b); await cancel('A',b.id);}
  assert.equal((await recover('A')).charged_bytes,300000000);
  await denied('quota_300000000_plus_photo',await rpc('A','mmp_begin',{...base,p_operation_id:op(),p_files:[photo]}),'MMP_QUOTA');
  const without=await begin('A','create',payload(),[],null,null,'quota-no-media'); const saved=await finalize('A',without);
  const del=await begin('A','delete',{},[],saved.visit_id,1,'quota-delete'); await finalize('A',del);
  for(const b of pending) await cleanup('A',b.id);
  assert.equal((await recover('A')).charged_bytes,0);
  await record('quota_reservations_and_ready_cleanup',{full_charge:300000000,final_charge:0,no_media_mutation_while_full:true,max_files:12,passed:true});
  state.quota_complete=true; await persist();
}
async function upload(who,id,file,bytes,label) {
  const r=await edge(who,'upload',id,file.id,{raw:bytes,mime:file.mime_type});
  await record(label,{status:r.status,upload_state:r.value?.upload_state,code:r.value?.code,bytes:bytes.length,ms:r.ms,request_id:r.request_id});
  if(r.status===202) { (state.unknown??=[]).push({who,operation:id,attachment:file.id,reason:'hosted_upload_unknown'}); await persist(); }
  assert.equal(r.status,200,'Hosted upload did not complete; reserve retained'); assert.equal(r.value.upload_state,'succeeded');
  return r;
}
async function finishMedia(who,b) {
  ok(await rpc(who,'mmp_seal',{p_operation_id:b.id}));
  const v=await edge(who,'verify',b.id); ok(v); assert.equal(v.value.verified,true);
  return ok(await rpc(who,'mmp_finalize',{p_operation_id:b.id}));
}
async function media() {
  assert(state.quota_complete && !state.media_active);
  const webm=await readFile(dir+'synthetic.webm'); assert(webm.length>100);
  const b=await begin('A','create',payload({person_ids:[state.people.A]}),[photo,video],null,null,'media-small');
  const files=b.result.operations.find(o=>o.id===b.id).files;
  const ph=files.find(f=>f.mime_type==='image/png'),vi=files.find(f=>f.mime_type==='video/webm');
  state.media_attempt={id:b.id,files}; await persist();
  await denied('staged_download_denied',await request('GET',pathOf(ph),{who:'A'}));
  await denied('direct_standard_upload',await request('POST',`/storage/v1/object/${ph.bucket}/${ph.path}`,{who:'A',raw:png,mime:ph.mime_type}));
  await denied('direct_upsert_upload',await request('POST',`/storage/v1/object/${ph.bucket}/${ph.path}`,{who:'A',raw:png,mime:ph.mime_type,headers:{'x-upsert':'true'}}));
  await denied('direct_signed_upload',await request('POST',`/storage/v1/object/upload/sign/${ph.bucket}/${ph.path}`,{who:'A',body:{}}));
  await denied('edge_empty_upload',await edge('A','upload',b.id,ph.id,{raw:new Uint8Array(),mime:ph.mime_type}));
  await denied('edge_wrong_mime',await edge('A','upload',b.id,ph.id,{raw:png,mime:'video/mp4'}));
  await denied('edge_owner_path_override',await request('POST',`/functions/v1/memory-media/upload?operation_id=${b.id}&attachment_id=${ph.id}&owner_id=${state.users.B.id}&path=foreign`,{who:'A',raw:png,mime:ph.mime_type}));
  await upload('A',b.id,ph,png,'hosted_small_png');
  const rep=await upload('A',b.id,ph,png,'hosted_repeated_png'); assert.equal(rep.value.upload_state,'succeeded');
  await upload('A',b.id,vi,webm,'hosted_small_webm');
  await denied('download_before_finalize',await request('GET',pathOf(ph),{who:'A'}));
  const saved=await finishMedia('A',b);
  const d=await diary('A'); const visit=d.visits.find(v=>v.id===saved.visit_id); assert.equal(visit.media.length,2);
  for(const [file,bytes] of [[ph,png],[vi,webm]]) {
    const mine=await request('GET',pathOf(file),{who:'A'}); assert.equal(mine.status,200); assert.equal(hash(mine.bytes),hash(bytes));
    await record('active_own_download_'+file.mime_type,{status:mine.status,bytes:mine.bytes.length,sha256:hash(mine.bytes)});
    await denied('B_download_A_'+file.mime_type,await request('GET',pathOf(file),{who:'B'}));
    await denied('anon_download_A_'+file.mime_type,await request('GET',pathOf(file),{who:'anon'}));
    await denied('public_url_private_'+file.mime_type,await request('GET',`/storage/v1/object/public/${file.bucket}/${file.path}`,{who:'anon'}));
  }
  for(const [name,method,path,body] of [
    ['list','POST',`/storage/v1/object/list/${ph.bucket}`,{prefix:state.users.A.id,limit:100}],
    ['delete','DELETE',`/storage/v1/object/${ph.bucket}`,{prefixes:[ph.path]}],
    ['sign','POST',`/storage/v1/object/sign/${ph.bucket}/${ph.path}`,{expiresIn:60}],
    ['copy','POST','/storage/v1/object/copy',{bucketId:ph.bucket,sourceKey:ph.path,destinationKey:ph.path+'.copy'}],
    ['move','POST','/storage/v1/object/move',{bucketId:ph.bucket,sourceKey:ph.path,destinationKey:ph.path+'.move'}],
  ]) {
    const r=await request(method,path,{who:'A',body});
    if(['list','delete'].includes(name) && r.status===200 && Array.isArray(r.value) && r.value.length===0) {
      await record('client_storage_'+name,{status:200,empty_result:true,no_effect:true});
    } else await denied('client_storage_'+name,r);
    const intact=await request('GET',pathOf(ph),{who:'A'});assert.equal(intact.status,200);assert.equal(hash(intact.bytes),hash(png));
  }
  await denied('B_keep_A_attachment',await rpc('B','mmp_begin',{p_operation_id:op(),p_kind:'create',p_visit_id:null,p_expected_revision:null,p_payload:payload({keep_attachment_ids:[ph.id]}),p_files:[]}),'MMP_ATTACHMENT_NOT_FOUND');
  const before=await recover('A'); assert.equal(before.charged_bytes,png.length+webm.length);
  state.media_active={visit,operation:b.id,ph,vi,webm_hash:hash(webm),png_hash:hash(png)}; await persist();
  await record('media_active_checkpoint',{visit:saved.visit_id,operation:b.id,charge:before.charged_bytes,passed:true});
}
function paddedWebm(base,cap) {const out=Buffer.alloc(cap);base.copy(out);const n=cap-base.length;assert(n>=5);out[base.length]=0xec;out.writeUInt32BE(0x10000000|(n-5),base.length+1);return out;}
function paddedPng(cap) {
  const size=cap-png.length-12;assert(size>=0); const chunk=Buffer.alloc(size+12);chunk.writeUInt32BE(size);chunk.write('npAD',4);
  let crc=0xffffffff; for(let i=4;i<chunk.length-4;i++){crc^=chunk[i];for(let k=0;k<8;k++)crc=(crc>>>1)^(crc&1?0xedb88320:0);}
  chunk.writeUInt32BE((crc^0xffffffff)>>>0,chunk.length-4);return Buffer.concat([png.subarray(0,-12),chunk,png.subarray(-12)]);
}
async function boundaries() {
  assert(state.media_active && !state.boundaries_complete);
  const base=await readFile(dir+'synthetic.webm');
  for(const [spec,cap,bytes] of [[photo,15728640,paddedPng(15728640)],[video,50000000,paddedWebm(base,50000000)]]) {
    const label=spec.mime_type==='image/png'?'photo-cap':'video-cap';
    const b=await begin('B','create',payload(),[spec],null,null,label); state.cap_attempt={who:'B',id:b.id,file:b.file,cap}; await persist();
    await record(label+'_attempt_started',{cap});
    await denied(label+'_plus_one',await edge('B','upload',b.id,b.file.id,{raw:Buffer.alloc(cap+1),mime:spec.mime_type}));
    const ready=(await recover('B',b.id)).operations[0].files[0]; assert.equal(ready.upload_state,'ready'); assert.equal(ready.charged_bytes,cap);
    await upload('B',b.id,b.file,bytes,'hosted_'+label+'_exact');
    const saved=await finishMedia('B',b); const got=await request('GET',pathOf(b.file),{who:'B'}); assert.equal(got.status,200);assert.equal(got.bytes.length,cap);assert.equal(hash(got.bytes),hash(bytes));
    const del=await begin('B','delete',{},[],saved.visit_id,1,label+'-delete'); await finalize('B',del); await cleanup('B',del.id);
    await denied(label+'_deleted_physical',await request('GET',pathOf(b.file),{who:'service'}));
    assert.equal((await recover('B')).charged_bytes,0);
    await record(label+'_upload_hash_delete_cleanup',{cap,sha256:hash(bytes),charge:0,passed:true});
  }
  // A's existing active files must survive all B boundary operations.
  const still=await request('GET',pathOf(state.media_active.ph),{who:'A'});assert.equal(still.status,200);assert.equal(hash(still.bytes),state.media_active.png_hash);
  state.boundaries_complete=true;await persist();
}
async function mediaClean() {
  assert(state.media_active && !state.media_clean_complete);
  await login('A');
  const m=state.media_active;
  await login('B');
  await denied('B_Edge_upload_A_manifest',await edge('B','upload',m.operation,m.ph.id,{raw:png,mime:photo.mime_type}));
  await denied('B_direct_upsert_A_active',await request('POST',`/storage/v1/object/${m.ph.bucket}/${m.ph.path}`,{who:'B',raw:png,mime:photo.mime_type,headers:{'x-upsert':'true'}}));
  const foreignDelete=await request('DELETE','/storage/v1/object/'+m.ph.bucket,{who:'B',body:{prefixes:[m.ph.path]}});
  assert.equal(foreignDelete.status,200);assert.deepEqual(foreignDelete.value,[]);
  const unchanged=await request('GET',pathOf(m.ph),{who:'A'});assert.equal(hash(unchanged.bytes),m.png_hash);
  await record('B_delete_A_active_no_effect',{status:200,empty_result:true,owner_sha256_unchanged:true});
  const edit=await begin('A','edit',atPlace(m.visit.placeId,{title:'Retain video',person_ids:[state.people.A],keep_attachment_ids:[m.vi.id]}),[],m.visit.id,1,'media-edit-remove-photo');
  assert.equal((await request('GET',pathOf(m.ph),{who:'A'})).status,200);
  const saved=await finalize('A',edit);assert.equal(saved.revision,2);
  const retainedReserve=(state.unknown??[]).filter(x=>x.who==='A').reduce((sum,x)=>sum+(x.reserve??0),0);
  const before=await recover('A');assert.equal(before.charged_bytes,retainedReserve+png.length+(await readFile(dir+'synthetic.webm')).length);
  await cleanup('A',edit.id);
  await denied('edit_removed_photo_physically_absent',await request('GET',pathOf(m.ph),{who:'service'}));
  const retained=await request('GET',pathOf(m.vi),{who:'A'});assert.equal(retained.status,200);assert.equal(hash(retained.bytes),m.webm_hash);
  const del=await begin('A','delete',{},[],m.visit.id,2,'media-delete');await finalize('A',del);await cleanup('A',del.id);
  await denied('delete_video_physically_absent',await request('GET',pathOf(m.vi),{who:'service'}));
  const d=await diary('A');assert.equal(d.visits.length,0);assert.equal(d.people.length,1);assert.equal((await recover('A')).charged_bytes,retainedReserve);
  await record('edit_delete_cleanup_active_retention',{passed:true,final_charge:retainedReserve});
  state.media_clean_complete=true;await persist();
}

const deferred=()=>{let resolve;const promise=new Promise(r=>{resolve=r;});return {promise,resolve};};
const boundedWait=async promise=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('controlled test timed out')),20000);})]);}finally{clearTimeout(timer);}};
function localRequest(who,action,b,file,bytes=null) {
  return new Request(cfg.origin+'/'+action+'?operation_id='+b.id+(file?'&attachment_id='+file.id:''),{
    method:'POST',headers:{Authorization:'Bearer '+state.users[who].access_token,Origin:cfg.origin,...(file?{'Content-Type':file.mime_type}:{})},body:bytes});
}
const realAdapter=()=>createSupabaseAdapter({url:cfg.url,serviceKey:cfg.service_key});
async function faultTests() {
  assert(state.boundaries_complete && !state.faults_complete);
  for(const who of ['A','B']) await login(who);
  const baselineA=(await recover('A')).charged_bytes;
  // Actual PostgreSQL claim concurrency; a controlled local barrier synchronizes
  // two native handlers after REAL manifest reads, never a database mock.
  const b=await begin('A','create',payload(),[photo],null,null,'fault-claim-race');
  const a=realAdapter(), originalRpc=a.rpc, originalUpload=a.upload, barrier=deferred();let readers=0,dispatches=0;
  a.rpc=async(name,args)=>{const r=await originalRpc(name,args);if(name==='mmp_service_manifest' && readers<2){readers++;if(readers===2)barrier.resolve();await boundedWait(barrier.promise);}return r;};
  a.upload=async(...args)=>{dispatches++;return originalUpload(...args);};
  const raced=await Promise.all([createHandler(a,cfg.origin)(localRequest('A','upload',b,b.file,png)),createHandler(a,cfg.origin)(localRequest('A','upload',b,b.file,png))]);
  assert.deepEqual(raced.map(r=>r.status).sort(),[200,202]);assert.equal(dispatches,1);
  await cancel('A',b.id);await cleanup('A',b.id);
  await record('real_DB_claim_race_local_handlers',{statuses:raced.map(r=>r.status),outgoing_storage_posts:dispatches,real_backend:true,controlled_barrier:true});
  // Cancel after durable claim, before a deliberately delayed real Storage POST.
  const late=await begin('A','create',payload(),[photo],null,null,'fault-late-ack');
  const ad=realAdapter(), send=ad.upload, entered=deferred(), release=deferred();
  ad.upload=async(...args)=>{entered.resolve();await boundedWait(release.promise);return send(...args);};
  const running=createHandler(ad,cfg.origin)(localRequest('A','upload',late,late.file,png));
  await boundedWait(entered.promise);await cancel('A',late.id);
  const waiting=await edge('A','cleanup',late.id);assert.equal(waiting.status,202);
  assert.equal((await recover('A')).charged_bytes,baselineA+15728640);
  release.resolve();assert.equal((await running).status,200);
  assert.equal((await recover('A',late.id)).operations[0].files[0].upload_state,'succeeded');await cleanup('A',late.id);
  await record('cancel_after_claim_late_ack_real_Storage',{before_ack:202,after_ack:200,real_backend:true,artificial_delay:true});
  for(const close of ['cancel','seal']) {
    const closed=await begin('A','create',payload(),[photo],null,null,'fault-'+close+'-before-claim');
    ok(await rpc('A','mmp_'+close,{p_operation_id:closed.id}));
    await denied(close+'_before_claim_stops_upload',await edge('A','upload',closed.id,closed.file.id,{raw:png,mime:photo.mime_type}));
    if(close==='seal')await cancel('A',closed.id);await cleanup('A',closed.id);
  }
  const incomplete=await begin('A','create',payload(),[photo,photo],null,null,'fault-incomplete-verify');
  await upload('A',incomplete.id,incomplete.file,png,'hosted_partial_set_upload');
  ok(await rpc('A','mmp_seal',{p_operation_id:incomplete.id}));await denied('verify_incomplete_set',await edge('A','verify',incomplete.id));
  assert.equal((await recover('A')).charged_bytes,baselineA+2*15728640);
  await cancel('A',incomplete.id);await cleanup('A',incomplete.id);
  await record('verify_failure_full_rollback_and_mixed_cleanup',{real_backend:true,full_reserves_retained:true,passed:true});
  const ack=await begin('A','create',payload(),[photo],null,null,'fault-ack-response-lost');
  const aa=realAdapter(), arpc=aa.rpc;aa.rpc=async(name,args)=>{const r=await arpc(name,args);if(name==='mmp_ack_upload')throw new Error('simulated dropped committed ack response');return r;};
  assert.equal((await createHandler(aa,cfg.origin)(localRequest('A','upload',ack,ack.file,png))).status,202);
  assert.equal((await recover('A',ack.id)).operations[0].files[0].upload_state,'succeeded');await cancel('A',ack.id);await cleanup('A',ack.id);
  await record('lost_ack_response_recovered_durable_success',{simulated_response_loss:true,real_backend:true,passed:true});
  const rem=await begin('A','create',payload(),[photo],null,null,'fault-remove-response-lost');await upload('A',rem.id,rem.file,png,'hosted_remove_fault_fixture');await cancel('A',rem.id);
  const ra=realAdapter(), remove=ra.remove;ra.remove=async file=>{await remove(file);throw new Error('simulated dropped completed remove response');};
  assert.equal((await createHandler(ra,cfg.origin)(localRequest('A','cleanup',rem))).status,503);
  assert.equal((await recover('A')).charged_bytes,baselineA+15728640);await cleanup('A',rem.id);
  await record('lost_remove_response_keeps_charge_until_safe_retry',{simulated_response_loss:true,real_backend:true,passed:true});
  // Two deliberate UNKNOWN examples remain charged; NEVER repair their state
  // from timeout or object visibility, and NEVER delete their objects by guess.
  for(const [who,kind] of [['B','claim-response'],['A','upload-receipt']]) {
    const unknown=await begin(who,'create',payload(),[photo],null,null,'unknown-'+kind);
    const ua=realAdapter();let posts=0,claimToken;
    if(kind==='claim-response') {const fn=ua.rpc;ua.rpc=async(name,args)=>{const r=await fn(name,args);if(name==='mmp_claim_upload'){claimToken=args.p_token;throw new Error('simulated dropped claim response');}return r;};}
    const fn=ua.upload;ua.upload=async(...args)=>{posts++;const r=await fn(...args);if(kind==='upload-receipt')throw new Error('simulated lost receipt after completed Storage response');return r;};
    const response=await createHandler(ua,cfg.origin)(localRequest(who,'upload',unknown,unknown.file,png));
    assert.equal(response.status,kind==='claim-response'?503:202);assert.equal(posts,kind==='claim-response'?0:1);
    await cancel(who,unknown.id);const pending=await edge(who,'cleanup',unknown.id);assert.equal(pending.status,202);
    const file=(await recover(who,unknown.id)).operations[0].files[0];assert.equal(file.upload_state,'in_flight');assert.equal(file.charged_bytes,15728640);
    if(claimToken) {const again=ok(await rpc('service','mmp_claim_upload',{p_owner_id:state.users[who].id,p_operation_id:unknown.id,p_attachment_id:unknown.file.id,p_token:claimToken}));assert.equal(again.claimed,false);}
    const visible=await request('GET',pathOf(unknown.file),{who:'service'});assert.equal(visible.status===200,kind==='upload-receipt');
    (state.unknown??=[]).push({who,operation:unknown.id,attachment:unknown.file.id,reserve:15728640,reason:kind,object_visible:visible.status===200});await persist();
    await record('unknown_'+kind,{who,status:response.status,cleanup:202,reserve:15728640,storage_posts:posts,object_visible:visible.status===200,simulated_fault:true,real_backend:true});
    const remaining=await begin(who,'create',payload(),[],null,null,'unknown-'+kind+'-no-media');const saved=await finalize(who,remaining);
    const del=await begin(who,'delete',{},[],saved.visit_id,1,'unknown-'+kind+'-delete');await finalize(who,del);
  }
  const preserved=await request('GET',pathOf(state.media_active.ph),{who:'A'});assert.equal(preserved.status,200);assert.equal(hash(preserved.bytes),state.media_active.png_hash);
  await record('unknown_reservations_explicit_boundary',{A:(await recover('A')).charged_bytes,B:(await recover('B')).charged_bytes,existing_active_intact:true,no_media_mutations_continue:true});
  state.faults_complete=true;await persist();
}

async function alternateStorageBypass() {
  assert(state.media_active && !state.alternate_storage_complete);await login('A');
  const b=await begin('A','create',payload(),[photo],null,null,'alternate-storage-bypass');
  const host=cfg.project_ref+'.storage.supabase.co';
  const metadata=[['bucketName',b.file.bucket],['objectName',b.file.path],['contentType',photo.mime_type],['cacheControl','3600']].map(([k,v])=>k+' '+Buffer.from(v).toString('base64')).join(',');
  const tus=await fetch('https://'+host+'/storage/v1/upload/resumable',{method:'POST',headers:{apikey:cfg.public_key,Authorization:'Bearer '+state.users.A.access_token,'Tus-Resumable':'1.0.0','Upload-Length':String(png.length),'Upload-Metadata':metadata,'Upload-Offset':'0','Content-Type':'application/offset+octet-stream','x-upsert':'false'},body:png,redirect:'error',signal:AbortSignal.timeout(20000)});
  const tr=await tus.text();await record('client_TUS_creation_upload',{status:tus.status,rls:/row.level security|access denied|unauthorized/i.test(tr)});assert(tus.status>=400,'Unexpected TUS access; no cleanup permitted');
  for(const [method,file] of [['PUT',b.file],['GET',state.media_active.ph]]) {
    const bytes=method==='PUT'?png:Buffer.alloc(0),date=new Date().toISOString().replace(/[:-]|\.\d{3}/g,''),day=date.slice(0,8),region='eu-central-1';
    const path='/storage/v1/s3/'+file.bucket+'/'+file.path;
    const h={host,'x-amz-date':date,'x-amz-content-sha256':hash(bytes),'x-amz-security-token':state.users.A.access_token};
    if(method==='PUT')h['content-type']=photo.mime_type;
    const names=Object.keys(h).sort(),signed=names.join(';'),canonical=[method,path,'',names.map(k=>k+':'+h[k]+'\n').join(''),signed,hash(bytes)].join('\n');
    const scope=day+'/'+region+'/s3/aws4_request',toSign='AWS4-HMAC-SHA256\n'+date+'\n'+scope+'\n'+hash(Buffer.from(canonical));
    const hm=(key,value)=>createHmac('sha256',key).update(value).digest();
    const signature=hm(hm(hm(hm(hm('AWS4'+cfg.public_key,day),region),'s3'),'aws4_request'),toSign).toString('hex');
    h.Authorization='AWS4-HMAC-SHA256 Credential='+cfg.project_ref+'/'+scope+', SignedHeaders='+signed+', Signature='+signature;
    const r=await fetch('https://'+host+path,{method,headers:h,body:method==='PUT'?bytes:undefined,redirect:'error',signal:AbortSignal.timeout(20000)});
    const value=await r.text(),code=value.match(/<Code>([A-Za-z0-9]+)<\/Code>/)?.[1];
    await record('client_S3_'+method,{status:r.status,code,session_token:true});
    assert(r.status>=400,'Unexpected S3 access; no cleanup permitted');assert(code==='AccessDenied'||code==='NoSuchKey','S3 authentication/protocol not verified');
  }
  assert.equal((await request('GET',pathOf(b.file),{who:'service'})).status,400);await cancel('A',b.id);await cleanup('A',b.id);
  const original=await request('GET',pathOf(state.media_active.ph),{who:'A'});assert.equal(hash(original.bytes),state.media_active.png_hash);
  await denied('wrong_origin',await edge('A','recover',null,null,{headers:{Origin:'https://unapproved.invalid'}}));
  await denied('invalid_JWT',await edge('A','recover',null,null,{headers:{Authorization:'Bearer invalid-test-token'}}));
  state.alternate_storage_complete=true;await persist();
}

async function overflowTests() {
  assert(state.faults_complete && !state.overflow_complete);await login('B');
  for(const previous of state.operations.filter(x=>x.who==='B' && x.label.startsWith('overflow-final-'))) {
    const r=await recover('B',previous.id),o=r.operations[0];
    if(o?.files.some(f=>f.charged_bytes>0)) {
      assert(o.files.every(f=>f.upload_state==='ready'),'Prior overflow has uncertain writer; stop');
      await cancel('B',previous.id);await cleanup('B',previous.id);
      await record('previous_overflow_ready_cleanup',{operation:previous.id,passed:true});
    }
  }
  const baseline=(await recover('B')).charged_bytes;
  for(const [spec,cap] of [[photo,15728640],[video,50000000]]) {
    const b=await begin('B','create',payload(),[spec],null,null,'overflow-bounded-'+cap);
    const r=await edge('B','upload',b.id,b.file.id,{raw:Buffer.alloc(cap+1),mime:spec.mime_type});
    const f=(await recover('B',b.id)).operations[0].files[0];
    await record('hosted_overflow_final_'+cap,{status:r.status,code:r.value?.code,ms:r.ms,upload_state:f.upload_state,charged_bytes:f.charged_bytes,expected_413:r.status===413,request_id:r.request_id});
    assert(r.status>=400);assert.equal(f.upload_state,'ready');assert.equal(f.charged_bytes,cap);
    await cancel('B',b.id);await cleanup('B',b.id);assert.equal((await recover('B')).charged_bytes,baseline);
  }
  state.overflow_complete=true;await persist();
}

async function finalAudit() {
  assert(state.faults_complete && state.media_clean_complete);
  for(const who of ['A','B']) {
    await login(who);const d=await diary(who),r=await recover(who);
    assert.equal(d.visits.length,0);assert.equal(d.places.length,0);assert.equal(d.people.length,1);
    assert.equal(r.charged_bytes,15728640);assert.equal(r.operations.length,1);
    const f=r.operations[0].files[0];assert.equal(f.upload_state,'in_flight');assert.equal(f.state,'cleanup');assert.equal(f.charged_bytes,15728640);
    const unknown=state.unknown.find(x=>x.who===who);assert.equal(r.operations[0].id,unknown.operation);
    const manifest=ok(await rpc('service','mmp_service_manifest',{p_owner_id:state.users[who].id,p_operation_id:unknown.operation}));
    const known=manifest.files.find(x=>x.id===unknown.attachment);assert(known);
    const visible=await request('GET',pathOf(known),{who:'service'});assert.equal(visible.status===200,who==='A');
    if(who==='A'){assert.equal(visible.bytes.length,png.length);assert.equal(hash(visible.bytes),hash(png));}
    await denied('unknown_cleanup_file_private_'+who,await request('GET',pathOf(known),{who}));
    const nextLoginCleanup=await edge(who,'recover');assert.equal(nextLoginCleanup.status,202);assert.equal(nextLoginCleanup.value.charged_bytes,15728640);
    await record('final_audit_'+who,{visits:d.visits.length,places:d.places.length,people:d.people.length,charge:r.charged_bytes,state:r.operations[0].state,upload_state:f.upload_state,visible_object:visible.status===200,object_bytes:visible.status===200?visible.bytes.length:0,recover:202,operation:unknown.operation,attachment:unknown.attachment});
  }
  const users=ok(await request('GET','/auth/v1/admin/users?page=1&per_page=100',{who:'service'})).users;assert.equal(users.length,2);assert(users.every(u=>u.email_confirmed_at));
  const settings=ok(await request('GET','/auth/v1/settings'));assert.equal(settings.disable_signup,true);assert.equal(settings.external.anonymous_users,false);
  await record('final_auth_configuration',{confirmed_users:2,signup:false,anonymous:false});state.final_audit_complete=true;await persist();
}

async function settleOverflowAndRetryVideo() {
  await login('B');
  for(const previous of state.operations.filter(x=>x.who==='B' && x.label.startsWith('overflow-'))) {
    const r=await recover('B',previous.id),o=r.operations[0];
    if(o?.files.some(f=>f.charged_bytes>0)) {
      assert(o.files.every(f=>f.upload_state==='ready'),'Do not clean uncertain overflow writer');
      await cancel('B',previous.id);await cleanup('B',previous.id);
      await record('overflow_interrupted_ready_cleanup',{operation:previous.id,passed:true});
    }
  }
  const b=await begin('B','create',payload(),[video],null,null,'overflow-final-video-one-retry');
  await record('video_plus_one_final_attempt_started',{cap:50000000});
  let r;try {r=await edge('B','upload',b.id,b.file.id,{raw:Buffer.alloc(50000001),mime:video.mime_type});}
  catch(e){await record('video_plus_one_final_transport_error',{error:e.name,code:/^[A-Z0-9_]+$/.test(e.code??'')?e.code:undefined});}
  const f=(await recover('B',b.id)).operations[0].files[0];assert.equal(f.upload_state,'ready');assert.equal(f.charged_bytes,50000000);
  await record('video_plus_one_final_result',{status:r?.status??null,code:r?.value?.code,ms:r?.ms,expected_413:r?.status===413,upload_state:f.upload_state,charged_bytes:f.charged_bytes,request_id:r?.request_id});
  await cancel('B',b.id);await cleanup('B',b.id);assert.equal((await recover('B')).charged_bytes,15728640);
  state.overflow_complete=true;await persist();
}

const command = process.argv[2];
try {
  if (command === 'bootstrap') await bootstrap();
  else if (command === 'probe') await probe();
  else if (command === 'core') await core();
  else if (command === 'quota') await quota();
  else if (command === 'media') await media();
  else if (command === 'boundaries') await boundaries();
  else if (command === 'media-clean') await mediaClean();
  else if (command === 'faults') await faultTests();
  else if (command === 'alternate-storage') await alternateStorageBypass();
  else if (command === 'overflow') await overflowTests();
  else if (command === 'final-audit') await finalAudit();
  else if (command === 'overflow-video-retry') await settleOverflowAndRetryVideo();
  else if (command === 'inspect') {
    for (const who of ['A','B']) { await login(who); const r=await recover(who); await record('current_state_'+who,{charged_bytes:r.charged_bytes,operations:r.operations.map(o=>({id:o.id,state:o.state,files:o.files?.map(f=>({id:f.id,state:f.state,upload_state:f.upload_state,charged_bytes:f.charged_bytes}))}))}); }
  }
  else throw new Error('Unknown command');
} catch (error) {
  // No raw provider body, URLs or credential-bearing responses in errors.
  console.error(error instanceof assert.AssertionError ? 'ASSERTION: ' + error.message.slice(0,300) : 'LIVE_TEST_ERROR: ' + error.name);
  const safeCode=error?.code??error?.cause?.code;
  if(typeof safeCode==='string' && /^[A-Z0-9_]+$/.test(safeCode))console.error('TRANSPORT_CODE: '+safeCode);
  process.exitCode = 1;
}
