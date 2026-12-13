// In-memory dependency tests of gateway decisions. NOT SQL/RLS/Storage tests.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHandler, createSupabaseAdapter, readBounded, ProtocolError } from '../functions/memory-media/protocol.mjs';
const owner = '00000000-0000-4000-8000-000000000001';
const op = '00000000-0000-4000-8000-000000000002';
const attachment = '00000000-0000-4000-8000-000000000003';
const token = '00000000-0000-4000-8000-000000000004';
const object = '00000000-0000-4000-8000-000000000005';
const origin = 'https://example.invalid';
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r; }); return { promise, resolve }; };
const error = code => { throw new ProtocolError(code); };
function request(action, bytes = null, query = '') {
  const search = action === 'recover' ? '' : `?operation_id=${op}${action === 'upload' ? `&attachment_id=${attachment}` : ''}`;
  return new Request(`${origin}/functions/v1/memory-media/${action}${search}${query}`, {
    method: 'POST', headers: { Authorization: 'Bearer test-session', Origin: origin, 'Content-Type': 'image/jpeg' }, body: bytes,
  });
}
function fixture() {
  const state = { operation: 'uploading', file: 'staged', upload: 'ready', charge: 8, visible: false,
    dispatches: 0, removes: 0, calls: [], receipt: null, result: null };
  const adapter = {
    randomUUID: () => token,
    authenticate: async () => owner,
    async rpc(name, args) {
      state.calls.push(name);
      assert.equal(args.p_owner_id, owner);
      assert.equal(args.p_operation_id, op);
      const manifest = { state: state.operation, files: state.file === 'purged' || state.file === 'active' ? [] : [
        { id: attachment, state: state.file, upload_state: state.upload, bucket: 'memory-photos',
          path: `${owner}/${op}/${attachment}.jpg`, mime_type: 'image/jpeg', reserved_bytes: 8 },
      ] };
      if (name === 'mmp_service_manifest') return manifest;
      if (name === 'mmp_claim_upload') {
        if (state.upload !== 'ready') return { claimed: false, upload_state: state.upload };
        if (state.operation !== 'uploading' || state.file !== 'staged') error('MMP_UPLOAD_CLOSED');
        state.upload = 'in_flight';
        return { claimed: true, ...manifest.files[0] };
      }
      if (name === 'mmp_ack_upload') {
        assert.equal(args.p_token, token); assert.equal(args.p_object_id, object);
        assert.equal(state.visible, true);
        state.upload = 'succeeded'; state.receipt = args.p_bytes;
        return { acknowledged: true };
      }
      if (name === 'mmp_verify_uploads') {
        if (state.operation !== 'sealed') error('MMP_NOT_SEALED');
        if (state.upload !== 'succeeded') error('MMP_UPLOAD_UNSETTLED');
        state.charge = state.receipt; return { verified: true };
      }
      if (name === 'mmp_confirm_cleanup') {
        if (state.upload === 'in_flight') error('MMP_UPLOAD_UNSETTLED');
        if (state.visible) error('MMP_OBJECT_STILL_PRESENT');
        state.charge = 0; state.file = 'purged';
        state.operation = state.operation === 'committed_pending' ? 'committed' : 'cancelled';
        return { purged: true };
      }
      throw new Error(name);
    },
    async userRpc(name, args, authorization) {
      assert.equal(name, 'mmp_recover'); assert.equal(authorization, 'Bearer test-session');
      return { operations: [{ id: op, state: state.operation, result: state.result }], charged_bytes: state.charge };
    },
    async upload() { state.dispatches++; state.visible = true; return object; },
    async remove(file) { assert.equal(file.state, 'cleanup'); state.removes++; state.visible = false; },
  };
  const cancel = () => { state.operation = 'cancelled_pending'; state.file = 'cleanup'; };
  return { state, adapter, cancel, handle: createHandler(adapter, origin) };
}

test('normal upload receipt -> seal -> verify reduces full reserve to bytes', async () => {
  const f = fixture();
  assert.equal((await f.handle(request('upload', new Uint8Array(3)))).status, 200);
  assert.equal(f.state.charge, 8); assert.equal(f.state.upload, 'succeeded');
  f.state.operation = 'sealed';
  assert.equal((await f.handle(request('verify'))).status, 200);
  assert.equal(f.state.charge, 3);
  assert.equal(f.state.dispatches, 1);
});
test('repeated upload never dispatches again, including separate handler/worker', async () => {
  const f = fixture(); const second = createHandler(f.adapter, origin);
  await f.handle(request('upload', new Uint8Array(3)));
  await second(request('upload', new Uint8Array(3)));
  assert.equal(f.state.dispatches, 1);
});
test('parallel workers both read ready: durable claim grants just one dispatch', async () => {
  const f = fixture(); const both = deferred(); let readers = 0;
  const rpc = f.adapter.rpc;
  f.adapter.rpc = async (name, args) => {
    const result = await rpc(name, args);
    if (name === 'mmp_service_manifest') { readers++; if (readers === 2) both.resolve(); await both.promise; }
    return result;
  };
  const responses = await Promise.all([
    f.handle(request('upload', new Uint8Array(3))),
    createHandler(f.adapter, origin)(request('upload', new Uint8Array(3))),
  ]);
  assert.deepEqual(responses.map(r => r.status).sort(), [200, 202]);
  assert.equal(f.state.dispatches, 1);
});
test('one worker rejects concurrent buffered uploads before extra dispatch', async () => {
  const f = fixture(); const entered = deferred(); const release = deferred();
  f.adapter.upload = async () => { f.state.dispatches++; entered.resolve(); await release.promise; f.state.visible = true; return object; };
  const a = f.handle(request('upload', new Uint8Array(3))); await entered.promise;
  assert.equal((await f.handle(request('upload', new Uint8Array(3)))).status, 429);
  release.resolve(); await a;
});
test('cancel during outbound upload retains reserve; late success ack enables next recover cleanup', async () => {
  const f = fixture(); const entered = deferred(); const release = deferred();
  f.adapter.upload = async () => { f.state.dispatches++; entered.resolve(); await release.promise; f.state.visible = true; return object; };
  const pending = f.handle(request('upload', new Uint8Array(3))); await entered.promise;
  f.cancel();
  const before = await f.handle(request('recover'));
  assert.equal(before.status, 202); assert.equal(f.state.removes, 0); assert.equal(f.state.charge, 8);
  release.resolve(); await pending;
  assert.equal((await f.handle(request('recover'))).status, 200);
  assert.equal(f.state.removes, 1); assert.equal(f.state.charge, 0);
});
test('unknown upload, even with visible object, stays charged and is never retried', async () => {
  const f = fixture(); f.adapter.upload = async () => { f.state.dispatches++; f.state.visible = true; throw new Error('lost'); };
  assert.equal((await f.handle(request('upload', new Uint8Array(3)))).status, 202);
  await f.handle(request('upload', new Uint8Array(3)));
  f.cancel(); const response = await f.handle(request('recover'));
  assert.equal(response.status, 202); assert.equal(f.state.dispatches, 1);
  assert.equal(f.state.removes, 0); assert.equal(f.state.charge, 8);
});
test('claim response lost: no dispatch; reserve cannot be released from assumed absence', async () => {
  const f = fixture(); const rpc = f.adapter.rpc;
  f.adapter.rpc = async (name, args) => { const result = await rpc(name, args); if (name === 'mmp_claim_upload') throw new Error('lost'); return result; };
  assert.equal((await f.handle(request('upload', new Uint8Array(3)))).status, 503);
  f.cancel(); assert.equal((await f.handle(request('recover'))).status, 202);
  assert.equal(f.state.dispatches, 0); assert.equal(f.state.charge, 8);
});
test('ack committed but response lost: recover retains durable success and can clean', async () => {
  const f = fixture(); const rpc = f.adapter.rpc;
  f.adapter.rpc = async (name, args) => { const result = await rpc(name, args); if (name === 'mmp_ack_upload') throw new Error('lost'); return result; };
  assert.equal((await f.handle(request('upload', new Uint8Array(3)))).status, 202);
  assert.equal(f.state.upload, 'succeeded'); f.cancel();
  assert.equal((await f.handle(request('recover'))).status, 200); assert.equal(f.state.charge, 0);
});
test('crash window after Storage success before receipt retains unknown reservation', async () => {
  const f = fixture(); const rpc = f.adapter.rpc;
  f.adapter.rpc = (name, args) => name === 'mmp_ack_upload' ? Promise.reject(new Error('no commit')) : rpc(name, args);
  await f.handle(request('upload', new Uint8Array(3))); f.cancel();
  assert.equal((await f.handle(request('recover'))).status, 202);
  assert.equal(f.state.charge, 8); assert.equal(f.state.visible, true);
});
test('cancel before claim prevents outgoing upload, ready reservation can clear', async () => {
  const f = fixture(); const rpc = f.adapter.rpc;
  f.adapter.rpc = (name, args) => { if (name === 'mmp_claim_upload') f.cancel(); return rpc(name, args); };
  assert.equal((await f.handle(request('upload', new Uint8Array(3)))).status, 409);
  assert.equal(f.state.dispatches, 0);
  await f.handle(request('recover')); assert.equal(f.state.charge, 0);
});
test('lost remove response retains charge; idempotent retry then confirms absence', async () => {
  const f = fixture(); await f.handle(request('upload', new Uint8Array(3))); f.cancel();
  const remove = f.adapter.remove; let first = true;
  f.adapter.remove = async file => { await remove(file); if (first) { first = false; throw new Error('lost delete response'); } };
  assert.equal((await f.handle(request('recover'))).status, 503); assert.equal(f.state.charge, 8);
  assert.equal((await f.handle(request('recover'))).status, 200); assert.equal(f.state.charge, 0);
});
test('lost finalize response: saved result survives recover, active files never removed', async () => {
  const f = fixture(); f.state.operation = 'committed'; f.state.file = 'active'; f.state.result = { status: 'saved' };
  const response = await f.handle(request('recover'));
  assert.equal((await response.json()).operations[0].result.status, 'saved');
  assert.equal(f.state.removes, 0);
  assert.equal(f.state.calls.some(name => /cancel|finalize/.test(name)), false);
});
test('invalid JWT, foreign operation, owner/path override all stop before upload', async () => {
  const f = fixture(); f.adapter.authenticate = async () => { throw new ProtocolError('MMP_AUTH_REQUIRED', 401); };
  assert.equal((await f.handle(request('upload', new Uint8Array(3)))).status, 401); assert.equal(f.state.calls.length, 0);
  f.adapter.authenticate = async () => owner;
  assert.equal((await f.handle(request('upload', new Uint8Array(3), '&owner_id=foreign&path=active'))).status, 400);
  f.adapter.rpc = async () => { throw new ProtocolError('MMP_OPERATION_NOT_FOUND'); };
  assert.equal((await f.handle(request('upload', new Uint8Array(3)))).status, 409); assert.equal(f.state.dispatches, 0);
});
test('MIME/size/empty ingress denied before claim; exact cap accepted', async () => {
  const f = fixture();
  assert.equal((await f.handle(request('upload', new Uint8Array(9)))).status, 413);
  assert.equal((await f.handle(request('upload', new Uint8Array()))).status, 413);
  const wrong = request('upload', new Uint8Array(3)); wrong.headers.set('content-type', 'video/mp4');
  assert.equal((await f.handle(wrong)).status, 415);
  assert.equal(f.state.calls.includes('mmp_claim_upload'), false);
  assert.equal((await f.handle(request('upload', new Uint8Array(8)))).status, 200);
});
test('bounded reader checks untrusted length and chunked overflow', async () => {
  await assert.rejects(readBounded(new Request(origin, { method: 'POST', headers: { 'Content-Length': '2' }, body: new Uint8Array(3) }), 8));
  const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(5)); c.enqueue(new Uint8Array(4)); c.close(); } });
  await assert.rejects(readBounded(new Request(origin, { method: 'POST', body: stream, duplex: 'half' }), 8));
});
test('CORS exact origin and method restrictions do not expose internal errors', async () => {
  const f = fixture(); const bad = request('recover'); bad.headers.set('Origin', 'https://other.invalid');
  assert.equal((await f.handle(bad)).status, 403);
  assert.equal((await f.handle(new Request(origin))).status, 405);
  const preflight = await f.handle(new Request(origin, { method: 'OPTIONS', headers: { Origin: origin } }));
  assert.equal(preflight.status, 204); assert.equal(preflight.headers.get('Access-Control-Allow-Origin'), origin);
  f.adapter.authenticate = async () => { throw new Error('private credential payload'); };
  assert.equal((await (await f.handle(request('recover'))).text()).includes('private credential'), false);
});
test('REST adapter exact raw upload/delete/auth requests, no upload retry', async () => {
  const calls = [];
  const adapter = createSupabaseAdapter({ url: origin, serviceKey: 'test-only-placeholder', fetchImpl: async (url, options) => {
    calls.push([url, options]);
    if (url.endsWith('/auth/v1/user')) return Response.json({ id: owner, email_confirmed_at: 'test', is_anonymous: false });
    if (options.method === 'DELETE') return Response.json([]);
    return Response.json({ Id: object, Key: 'memory-photos/a/b.jpg' });
  } });
  assert.equal(await adapter.authenticate('Bearer test-session'), owner);
  const file = { bucket: 'memory-photos', path: 'a/b.jpg', mime_type: 'image/jpeg' };
  assert.equal(await adapter.upload(file, new Uint8Array(3)), object);
  await adapter.remove(file);
  assert.equal(calls[0][1].headers.Authorization, 'Bearer test-session');
  assert.equal(calls[1][1].headers['x-upsert'], 'false'); assert.equal(calls[1][1].redirect, 'error');
  assert.deepEqual(JSON.parse(calls[2][1].body), { prefixes: ['a/b.jpg'] });
  let attempts = 0;
  const broken = createSupabaseAdapter({ url: origin, serviceKey: 'test-only-placeholder', fetchImpl: async () => { attempts++; return new Response('', { status: 503 }); } });
  await assert.rejects(broken.upload(file, new Uint8Array(3))); assert.equal(attempts, 1);
});

test('mixed cleanup skips unknown and active, purges safe files independently', async () => {
  const f = fixture(); const removed = []; const confirmed = [];
  const files = ['ready', 'succeeded', 'in_flight'].map((upload_state, n) => ({
    id: String(n), state: 'cleanup', upload_state,
  })).concat([{ id: 'active', state: 'active', upload_state: 'succeeded' }]);
  f.state.operation = 'cancelled_pending';
  f.adapter.rpc = async (name, args) => {
    if (name === 'mmp_service_manifest') return { files };
    if (name === 'mmp_confirm_cleanup') { confirmed.push(args.p_attachment_id); return { purged: true }; }
    throw new Error(name);
  };
  f.adapter.remove = async file => { removed.push(file.id); };
  assert.equal((await f.handle(request('cleanup'))).status, 202);
  assert.deepEqual(removed, ['1']); assert.deepEqual(confirmed, ['0', '1']);
});
test('real byte caps in local reader: exact photo/video sizes accepted, +1 rejected', async () => {
  for (const cap of [15728640, 50000000]) {
    const result = await readBounded(new Request(origin, { method: 'POST', body: new Uint8Array(cap) }), cap);
    assert.equal(result.byteLength, cap);
    const tooLarge = new Request(origin, { method: 'POST', headers: { 'Content-Length': String(cap + 1) }, body: new Uint8Array(1) });
    await assert.rejects(readBounded(tooLarge, cap));
  }
});
test('broken inbound body causes no claim or outgoing upload', async () => {
  const f = fixture();
  const body = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(2)); c.error(new Error('broken stream')); } });
  const response = await f.handle(new Request(`${origin}/upload?operation_id=${op}&attachment_id=${attachment}`, {
    method: 'POST', headers: { Authorization: 'Bearer test-session', 'Content-Type': 'image/jpeg' }, body, duplex: 'half',
  }));
  assert.equal(response.status, 503); assert.equal(f.state.upload, 'ready'); assert.equal(f.state.dispatches, 0);
});

test('hosted zero-byte control POST stream is accepted; nonempty body rejected', async () => {
  const f = fixture();
  for (const action of ['recover', 'verify', 'cleanup']) {
    if (action === 'verify') { f.state.operation = 'sealed'; f.state.upload = 'succeeded'; }
    const url = `${origin}/${action}${action === 'recover' ? '' : `?operation_id=${op}`}`;
    const empty = new Request(url, { method: 'POST', headers: { Authorization: 'Bearer test-session', 'Content-Length': '0' }, body: new Uint8Array() });
    assert.equal((await f.handle(empty)).status, 200);
    const bad = new Request(url, { method: 'POST', headers: { Authorization: 'Bearer test-session' }, body: new Uint8Array([1]) });
    assert.equal((await f.handle(bad)).status, 400);
  }
});

test('oversized ingress discards bounded bytes through EOF; larger stream cancels', async () => {
  let cancelled=false,pulls=0;
  const exact=new ReadableStream({pull(c){pulls++;if(pulls===1)c.enqueue(new Uint8Array(11));else c.close();},cancel(){cancelled=true;}});
  await assert.rejects(readBounded(new Request(origin,{method:'POST',headers:{'Content-Length':'11'},body:exact,duplex:'half'}),10),e=>e.status===413);
  assert.equal(cancelled,false);assert.equal(pulls,2);
  const huge=new ReadableStream({start(c){c.enqueue(new Uint8Array(12));},cancel(){cancelled=true;}});
  await assert.rejects(readBounded(new Request(origin,{method:'POST',headers:{'Content-Length':'9999999'},body:huge,duplex:'half'}),10),e=>e.status===413);
  assert.equal(cancelled,true);
});
