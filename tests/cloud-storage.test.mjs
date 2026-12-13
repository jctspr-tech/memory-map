// Client state-machine checks with a simulated transport, not cloud acceptance.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCloudDiary } from '../src/cloud-storage.js';
import { attachmentError, reservationError, localMinute, validateDraft, LIMITS } from '../src/domain.js';
const json = (v, status=200) => new Response(JSON.stringify(v), {status,headers:{'Content-Type':'application/json'}});
const place = {name:'QA park',lat:55.7,lng:37.6};
const visit = {id:'client-id',localDateTime:'2026-12-10T12:30',title:'QA',note:'',personIds:[],dateSource:'manual',dateFile:''};
const file = () => ({id:crypto.randomUUID(),name:'qa.png',type:'image/png',size:3,file:new Blob(['png'],{type:'image/png'}),shotAt:null});
function harness(options={}) {
  const operations = new Map(), calls=[], store = new Map();
  let alive=true, index=0, finalizes=0, uploads=0, lostRecover=false;
  let diary={places:[],people:[],visits:[]};
  const recovery = id => ({operations:[...operations.values()].filter(o=>id?o.id===id:!['committed','cancelled'].includes(o.state)),charged_bytes:15728640,quota_bytes:300000000});
  const fetch = async (path, init) => {
    const name=path.split('?')[0].split('/').at(-1), body=typeof init.body==='string'?JSON.parse(init.body):null;
    calls.push({name,body,init});
    if(options.before) await options.before(name);
    if(options.deny===name) return json({message:'MMP_ACCOUNT_NOT_ALLOWED'},403);
    if(name==='mmp_read_diary') return json(diary);
    const id=body?.p_operation_id || new URL(path,'https://test').searchParams.get('operation_id');
    if(name==='mmp_recover' && options.lostRecover && finalizes && !lostRecover) {lostRecover=true;throw new Error('recover offline');}
    if(name==='mmp_recover' || name==='recover' || name==='cleanup') return json({...recovery(id),cleanup_pending:[...operations.values()].some(o=>o.state.endsWith('_pending'))},202);
    if(name==='mmp_begin') {
      if(!operations.has(id)) operations.set(id,{id,state:'uploading',kind:body.p_kind,request:body,uploads_verified:!body.p_files.length,files:body.p_files.map((f,i)=>({id:`server-file-${index++}`,position:i,mime_type:f.mime_type,state:'staged',upload_state:'ready'}))});
      return json(recovery(id));
    }
    const op=operations.get(id);
    if(name==='upload') {
      uploads++; const fid=new URL(path,'https://test').searchParams.get('attachment_id'),f=op.files.find(f=>f.id===fid);
      if(options.unknown && uploads===1){f.upload_state='in_flight';return json({upload_state:'unknown'},202);}
      if(options.lostUpload && uploads===1){f.upload_state='succeeded';throw new Error('lost response');}
      f.upload_state='succeeded';return json({upload_state:'succeeded'});
    }
    if(name==='mmp_cancel') {op.state=op.files.some(f=>f.upload_state==='in_flight')?'cancelled_pending':'cancelled';return json(recovery(id));}
    if(name==='mmp_seal'){op.state='sealed';return json(recovery(id));}
    if(name==='verify'){op.uploads_verified=true;return json({verified:true});}
    if(name==='mmp_finalize') {
      finalizes++;
      if(options.future && finalizes===1)return json({message:'MMP_FUTURE_MINUTE'},400);
      if(options.revision)return json({message:'MMP_REVISION_CONFLICT'},400);
      const p=op.request.p_payload;
      op.state='committed';op.result={status:op.kind==='delete'?'deleted':'saved',visit_id:'server-visit',revision:finalizes,removed_place_id:null};
      if(op.kind!=='delete') diary={places:[{id:'server-place',...place}],people:[],visits:[{...visit,id:'server-visit',placeId:'server-place',title:p.title,revision:finalizes,media:[]}]};
      if(options.lostFinalize && finalizes===1)throw new Error('lost finalize response');
      return json(op.result);
    }
    throw new Error('unexpected path '+name);
  };
  const client=createCloudDiary('owner-A',1,{fetch,check:()=>{if(!alive)throw Object.assign(new Error('SESSION_CHANGED'),{code:'SESSION_CHANGED'});},getToken:async()=>'user-JWT',configure:()=>{},rejectToken:()=>{},storage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>{store.set(k,v);},removeItem:k=>store.delete(k)}});
  return {client,calls,operations,detach:()=>{alive=false;},counts:()=>({finalizes,uploads}),store};
}
test('lost finalize response is recovered by same id; no cancel, duplicate or direct storage write',async()=>{
  const h=harness({lostFinalize:true}),result=await h.client.saveMemory(place,visit,[file()]);
  assert.equal(result.result.visit_id,'server-visit');assert.equal(result.diary.visits[0].id,'server-visit');
  assert.deepEqual(h.counts(),{finalizes:1,uploads:1});assert(!h.calls.some(c=>c.name==='mmp_cancel'));
  const at=h.calls.findIndex(c=>c.name==='mmp_finalize');assert.equal(h.calls[at+1].name,'mmp_recover');
  assert(h.calls.every(c=>c.init.headers.Authorization==='Bearer user-JWT'));assert(!h.calls.some(c=>c.name==='object'));
});
test('202 unknown never repeats upload; cancellation keeps unknown and new attempt gets another id',async()=>{
  const h=harness({unknown:true}),files=[file()];
  await assert.rejects(h.client.saveMemory(place,visit,files),{code:'MMP_UPLOAD_OUTCOME_UNKNOWN'});
  const id=[...h.operations.keys()][0];
  await assert.rejects(h.client.saveMemory(place,visit,files),{code:'CANCELLED_RETRY'});
  assert.equal(h.operations.get(id).state,'cancelled_pending');assert.equal(h.counts().uploads,1);
  await h.client.saveMemory(place,visit,files);assert.equal(h.operations.size,2);assert.equal(h.counts().uploads,2);
});
test('lost successful upload response resumes from durable succeeded without resend',async()=>{
  const h=harness({lostUpload:true}),files=[file()];
  await assert.rejects(h.client.saveMemory(place,visit,files),{code:'NETWORK'});
  await h.client.saveMemory(place,visit,files);assert.equal(h.counts().uploads,1);assert.equal(h.counts().finalizes,1);
});
test('a corrected sealed form cancels previous attempt before a new operation',async()=>{
  const h=harness({future:true});await assert.rejects(h.client.saveMemory(place,visit,[]),{code:'MMP_FUTURE_MINUTE'});
  await h.client.saveMemory(place,{...visit,title:'corrected'},[]);
  assert.equal([...h.operations.values()][0].state,'cancelled');assert.equal(h.operations.size,2);
  assert.equal(h.calls.filter(c=>c.name==='mmp_cancel').length,1);
});
test('reload/recovery never automatically finalizes or cancels pending operations',async()=>{
  const h=harness();h.operations.set('unknown',{id:'unknown',state:'cancelled_pending',files:[{upload_state:'in_flight'}]});
  h.operations.set('lost-form',{id:'lost-form',state:'sealed',files:[]});
  const result=await h.client.initialize();assert.equal(result.recovery.operations.length,2);
  assert(!h.calls.some(c=>['mmp_cancel','mmp_finalize','upload'].includes(c.name)));
});
test('discarding an untouched form works without a network request',async()=>{
  const h=harness();await h.client.cancelCurrent();assert.equal(h.calls.length,0);
});
test('revision conflict remains an error; no silent overwrite/new operation',async()=>{
  const h=harness({revision:true});await assert.rejects(h.client.updateMemory(place,{...visit,revision:3},[]),{code:'MMP_REVISION_CONFLICT'});
  assert.equal(h.operations.size,1);assert.equal(h.counts().finalizes,1);
});
test('account switch while response is outstanding rejects stale data',async()=>{
  let release,entered;const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
  const h=harness({before:async n=>{if(n==='mmp_read_diary'){entered();await gate;}}});
  const pending=h.client.readMemories();await started;h.detach();release();await assert.rejects(pending,{code:'SESSION_CHANGED'});
});
test('403 never falls back to IndexedDB',async()=>{
  const h=harness({deny:'mmp_read_diary'});await assert.rejects(h.client.readMemories(),{code:'MMP_ACCOUNT_NOT_ALLOWED'});
});
test('caps are exact bytes; full reservations include old pending and do not double count kept files',()=>{
  const item=file();item.size=50000001;item.type='video/webm';assert.match(attachmentError([item]),/50 000 000/);
  item.size=50000000;assert.equal(attachmentError([item]),'');
  assert(reservationError([file()],300000000-15728640+1));assert.equal(reservationError([file()],300000000-15728640),'');
  assert.equal(reservationError([{...file(),path:'own/active'}],300000000),'');assert.equal(LIMITS.totalBytes,300000000);
});
test('Moscow boundary is independent of host timezone, local event is not converted',()=>{
  assert.deepEqual(localMinute(new Date('2026-12-12T21:05:00Z')),{date:'2026-12-13',time:'00:05'});
  assert(validateDraft({placeId:'own',date:'2099-01-01',time:'00:00'}).date);
});

test('reload resolves journal id before general recovery, including terminal finalize',async()=>{
  const h=harness();h.operations.set('saved-id',{id:'saved-id',state:'committed',files:[],result:{status:'saved',visit_id:'saved-visit'}});
  h.store.set('memory-map-cloud-operation-v1:owner-A',JSON.stringify({id:'saved-id',finalizeAttempted:true}));
  const result=await h.client.initialize();assert.equal(h.calls[0].name,'mmp_recover');assert.equal(h.calls[0].body.p_operation_id,'saved-id');assert.equal(result.priorResult.visit_id,'saved-visit');
});

test('changed draft after unknown finalize is preserved as a separate explicit edit',async()=>{
  const h=harness({lostFinalize:true,lostRecover:true});await assert.rejects(h.client.saveMemory(place,visit,[]),{code:'NETWORK'});
  const result=await h.client.saveMemory(place,{...visit,title:'new unsaved correction'},[]);
  assert.equal(result.previousSavedDraftChanged,true);assert.equal(result.result.visit_id,'server-visit');assert.equal(h.counts().finalizes,1);assert(!h.calls.some(c=>c.name==='mmp_cancel'));
});
