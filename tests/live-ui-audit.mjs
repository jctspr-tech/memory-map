// Explicit read-only corroboration of the authorized UI QA. No mutations except
// normal password sign-in; secrets are read only from ignored trusted work/.
import {readFile,writeFile,chmod} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root='work/supabase-live/';
const cfg=JSON.parse(await readFile(root+'.env.json','utf8'));
const users=JSON.parse(await readFile(root+'.state.json','utf8')).users;
assert.equal(cfg.project_ref,'ggjumoklbfiqssvabewt');
const phase=process.argv[2];assert(['before','edited','final'].includes(phase));
const evidencePath='docs/ui-supabase-results-2026-12-13.json';
const beforePath=root+'ui-before.json';
const hash=b=>createHash('sha256').update(b).digest('hex');
const output={phase,at:new Date().toISOString(),accounts:{}};
const diaries={};
for(const who of ['A','B']) {
 const login=await fetch(cfg.url+'/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:cfg.public_key,'Content-Type':'application/json'},body:JSON.stringify({email:users[who].email,password:users[who].password})});
 assert.equal(login.status,200);const auth=await login.json();assert.equal(auth.user.id,users[who].id);
 const headers={apikey:cfg.public_key,Authorization:`Bearer ${auth.access_token}`,'Content-Type':'application/json'};
 const rpc=async(name,body={})=>{const r=await fetch(cfg.url+'/rest/v1/rpc/'+name,{method:'POST',headers,body:JSON.stringify(body)});assert.equal(r.status,200);return r.json();};
 const diary=await rpc('mmp_read_diary');diaries[who]=diary;
 const recovery=await rpc('mmp_recover',{p_operation_id:null});
 const pending=recovery.operations.map(op=>({idHash:hash(op.id).slice(0,16),state:op.state,files:op.files.map(f=>({upload_state:f.upload_state,state:f.state,charged_bytes:f.charged_bytes}))}));
 output.accounts[who]={places:diary.places.length,visits:diary.visits.length,people:diary.people.length,charged_bytes:recovery.charged_bytes,pending};
 assert.equal(pending.length,1);assert.equal(pending[0].state,'cancelled_pending');assert.equal(pending[0].files[0].upload_state,'in_flight');
 assert.equal(pending[0].files[0].charged_bytes,15728640);
 if(who==='B')assert.equal(diary.visits.length,0);
 if(who==='A' && phase!=='final') {
   assert.equal(diary.visits.length,1);const visit=diary.visits[0];assert(visit.title.startsWith('QA прогулка A'));
   output.accounts[who].visit={id:visit.id,revision:visit.revision,createdAt:visit.createdAt,media:[]};
   for(const media of visit.media) {
     assert(['qa-photo.png','qa-motion.webm'].includes(media.name));
     const r=await fetch(cfg.url+'/storage/v1/object/authenticated/'+media.bucket+'/'+media.path,{headers});assert.equal(r.status,200);
     const bytes=Buffer.from(await r.arrayBuffer()),fixture=await readFile(root+media.name);assert.equal(hash(bytes),hash(fixture));
     output.accounts[who].visit.media.push({name:media.name,bytes:bytes.length,sha256:hash(bytes)});
   }
 }
}
if(phase==='before') {await writeFile(beforePath,JSON.stringify({output,diaries}),{mode:0o600});await chmod(beforePath,0o600);}
else {
 const before=JSON.parse(await readFile(beforePath,'utf8'));
 for(const who of ['A','B'])assert.deepEqual(output.accounts[who].pending,before.output.accounts[who].pending);
 if(phase==='edited') {
   const old=before.diaries.A.visits[0],now=diaries.A.visits[0];
   assert.equal(now.id,old.id);assert.equal(now.createdAt,old.createdAt);assert.equal(now.revision,old.revision+1);
   output.identityPreserved=true;
 } else {
   for(const who of ['A','B']) {assert.equal(diaries[who].visits.length,0);assert.equal(diaries[who].places.length,0);assert.equal(output.accounts[who].charged_bytes,15728640);}
   output.knownUiRecordsCleaned=true;output.unknownUnchanged=true;
 }
}
let evidence=[];try{evidence=JSON.parse(await readFile(evidencePath,'utf8'));}catch{}
evidence.push(output);await writeFile(evidencePath,JSON.stringify(evidence,null,2)+'\n');
console.log(JSON.stringify({phase,accounts:Object.fromEntries(Object.entries(output.accounts).map(([k,v])=>[k,{visits:v.visits,people:v.people,charged_bytes:v.charged_bytes,pending:v.pending.length}])),identityPreserved:output.identityPreserved,unknownUnchanged:output.unknownUnchanged}));
