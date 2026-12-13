// REST/session unit checks with fake Auth responses. No credentials or cloud I/O.
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const source=(await readFile(new URL('../src/cloud-auth.js',import.meta.url),'utf8')).replace('const config = import.meta.env || {};', "const config={VITE_SUPABASE_URL:'https://test.supabase.co',VITE_SUPABASE_ANON_KEY:'sb_publishable_test'};");
let counter=0;
const json=(v,status=200)=>new Response(JSON.stringify(v),{status,headers:{'Content-Type':'application/json'}});
const session=(owner='A',expiry=3600)=>({user:{id:owner,email_confirmed_at:'confirmed'},access_token:'access-'+owner,refresh_token:'refresh-'+owner,expires_in:expiry});
async function isolated(run) {
  const originalFetch=globalThis.fetch, originalStorage=globalThis.localStorage;
  const map=new Map(),calls=[];let handler=async()=>json({});
  globalThis.localStorage={getItem:k=>map.get(k)||null,setItem:(k,v)=>map.set(k,v),removeItem:k=>map.delete(k)};
  globalThis.fetch=async(path,init)=>{calls.push({path,init});return handler(path,init);};
  try {const auth=await import('data:text/javascript;base64,'+Buffer.from(source+`\n//${counter++}`).toString('base64'));await run({auth,map,calls,handle:fn=>handler=fn});}
  finally {globalThis.fetch=originalFetch;if(originalStorage===undefined)delete globalThis.localStorage;else globalThis.localStorage=originalStorage;}
}
test('login requires admission and never stores password',()=>isolated(async({auth,map,calls,handle})=>{
  handle(async path=>path.includes('/token?')?json(session()):json({operations:[]}));
  await auth.signIn('synthetic@example.test','test password');assert.equal(auth.authState().session.user.id,'A');
  assert.equal(map.size,1);assert(![...map.values()][0].includes('test password'));assert(calls[1].path.endsWith('/rpc/mmp_recover'));
}));
test('not allowed and wrong password never establish a session',()=>isolated(async({auth,map,handle})=>{
  handle(async path=>path.includes('/token?')?json(session()):json({message:'MMP_ACCOUNT_NOT_ALLOWED'},403));
  await assert.rejects(auth.signIn('synthetic@example.test','bad'),{code:'NOT_ALLOWED'});assert.equal(auth.authState().session,null);assert.equal(map.size,0);
  handle(async()=>json({},400));await assert.rejects(auth.signIn('synthetic@example.test','bad'),{code:'AUTH'});
}));
test('parallel refresh has one exchange and rotates persisted tokens',()=>isolated(async({auth,calls,map,handle})=>{
  let refreshing=false;
  handle(async path=>path.includes('refresh_token')?(refreshing=true,json({...session(),access_token:'rotated',refresh_token:'new-refresh'})):path.includes('/token?')?json(session('A',1)):json({operations:[]}));
  await auth.signIn('synthetic@example.test','test');const {generation}=auth.authState();
  const tokens=await Promise.all([auth.accessToken('A',generation),auth.accessToken('A',generation)]);
  assert(refreshing);assert.deepEqual(tokens,['rotated','rotated']);assert.equal(calls.filter(c=>c.path.includes('grant_type=refresh_token')).length,1);assert([...map.values()][0].includes('new-refresh'));
}));
test('logout immediately detaches user even when revocation is offline',()=>isolated(async({auth,map,handle})=>{
  handle(async path=>path.includes('/token?')?json(session()):json({operations:[]}));await auth.signIn('synthetic@example.test','test');
  const epoch=auth.authState().generation;handle(async()=>{throw new Error('offline');});
  await auth.signOut();assert.equal(auth.authState().session,null);assert.equal(map.size,0);assert.throws(()=>auth.assertOwner('A',epoch),{code:'SESSION_CHANGED'});
}));
test('logout during refresh cannot resurrect the old session',()=>isolated(async({auth,handle})=>{
  handle(async path=>path.includes('/token?')?json(session('A',1)):json({operations:[]}));await auth.signIn('synthetic@example.test','test');
  let release,entered;const started=new Promise(r=>entered=r),gate=new Promise(r=>release=r);
  handle(async path=>{if(path.includes('refresh_token')){entered();await gate;return json(session());}return json({});});
  const pending=auth.accessToken('A',auth.authState().generation);await started;await auth.signOut();release();
  await assert.rejects(pending,{code:'SESSION_CHANGED'});assert.equal(auth.authState().session,null);
}));
test('expired/revoked refresh clears auth instead of falling back',()=>isolated(async({auth,map,handle})=>{
  handle(async path=>path.includes('/token?')?json(session('A',1)):json({operations:[]}));await auth.signIn('synthetic@example.test','test');
  handle(async()=>json({},400));await assert.rejects(auth.accessToken('A',auth.authState().generation),{code:'AUTH'});assert.equal(map.size,0);assert.equal(auth.authState().session,null);
}));

test('shared logout before storage event prevents stale refresh/dispatch',()=>isolated(async({auth,map,handle})=>{
  handle(async path=>path.includes('/token?')?json(session()):json({operations:[]}));await auth.signIn('synthetic@example.test','test');const epoch=auth.authState().generation;
  map.clear();await assert.rejects(auth.accessToken('A',epoch),{code:'SESSION_CHANGED'});assert.equal(auth.authState().session,null);
}));
