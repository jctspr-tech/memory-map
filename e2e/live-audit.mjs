import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createCloudDiary } from '../src/cloud-storage.js';
import { photoBytes } from './fixtures.mjs';

// Only public config and genuine password-login tokens observed from this test's
// UI requests; never stored in output, storageState, trace, or report.
export function liveAudit(page, marker) {
  let url, key, token, owner;
  let authPending = Promise.resolve();
  const attempts = new Set();
  const network = [];
  const visits = new Set();
  const output = `outputs/${marker}.json`;
  mkdirSync('outputs', { recursive: true });
  const record = extra => writeFileSync(output, JSON.stringify({ marker, operationIds: [...attempts], network, ...extra }, null, 2) + '\n', { mode: 0o600 });
  page.on('request', request => {
    if (!request.url().endsWith('/rpc/mmp_begin')) return;
    const body = request.postDataJSON();
    if ((body?.p_kind === 'create' && body.p_payload?.title === marker && body.p_payload?.new_place?.name === marker) || (body?.p_kind === 'delete' && visits.has(body.p_visit_id))) {
      attempts.add(body.p_operation_id); record({ status: 'started' });
    }
  });
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (/\/(auth|rest|functions|storage)\/v1\//.test(path) && network.length < 128) {
      network.push({ endpoint: path.startsWith('/storage/') ? 'attachment-download' : path.split('/').at(-1), status: response.status() });
    }
    if (!response.url().includes('/auth/v1/token?grant_type=password') || response.status() !== 200) return;
    authPending = (async () => {
      const session = await response.json();
      url = new URL(response.url()).origin;
      key = response.request().headers().apikey;
      token = session.access_token; owner = session.user.id;
    })().catch(() => { url = key = token = owner = undefined; });
  });
  async function request(path, body) {
    await authPending;
    assert(url && key && token && owner, 'UI Auth session not available');
    const r = await fetch(url + path, { method: body === undefined && !path.startsWith('/functions/') ? 'GET' : 'POST',
      headers: { apikey: key, Authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(45000) });
    if (!r.ok) throw new Error(`Live audit request failed (${r.status})`);
    return path.startsWith('/storage/') ? Buffer.from(await r.arrayBuffer()) : r.json();
  }
  const rpc = (name, body = {}) => request('/rest/v1/rpc/' + name, body);
  async function snapshot() {
    return { diary: await rpc('mmp_read_diary'), recovery: await rpc('mmp_recover', { p_operation_id: null }) };
  }
  async function verifyPhoto(visit) {
    visits.add(visit.id);
    assert.equal(visit.media.length, 1);
    const file = visit.media[0];
    assert.equal(file.name, 'e2e-pixel.png');
    const bytes = await request(`/storage/v1/object/authenticated/${file.bucket}/${file.path}`);
    const sha = value => createHash('sha256').update(value).digest('hex');
    assert.equal(sha(bytes), sha(photoBytes));
    return { bytes: bytes.length, sha256: sha(bytes) };
  }
  async function foreignPhotoDenied(file) {
    await authPending;
    // Called after UI sign-in as B. Browser requests exercise actual public-origin
    // Storage CORS; no token, path or response body is persisted in the report.
    const statuses = await page.evaluate(async ({ url, key, token, file }) => {
      const path = `/storage/v1/object/authenticated/${file.bucket}/${file.path}`;
      const foreign = await fetch(url + path, { headers: { apikey: key, Authorization: `Bearer ${token}` } });
      const anon = await fetch(url + path, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
      const publicFile = await fetch(`${url}/storage/v1/object/public/${file.bucket}/${file.path}`);
      return { foreign: foreign.status, anon: anon.status, publicFile: publicFile.status };
    }, { url, key, token, file });
    for (const status of Object.values(statuses)) assert([400, 401, 403, 404].includes(status), 'Private photo unexpectedly accessible');
    return statuses;
  }
  async function cleanupKnown() {
    // Recover exact IDs FIRST. Never reset unknown writers, cancel committed
    // operations, use age/metadata heuristics, or iterate unrelated operations.
    for (const id of attempts) {
      const state = await rpc('mmp_recover', { p_operation_id: id });
      const op = state.operations.find(op => op.id === id);
      if (op && ['uploading', 'sealed'].includes(op.state)) await rpc('mmp_cancel', { p_operation_id: id });
      await request('/functions/v1/memory-media/cleanup?operation_id=' + id);
    }
    const client = createCloudDiary(owner, 0, {
      configure: () => {}, check: () => {}, getToken: async () => token,
      fetch: (path, init) => fetch(new URL(path, url), init),
      storage: { getItem: () => null, setItem: (_key, value) => {
        const journal = JSON.parse(value);
        if (journal.id) { attempts.add(journal.id); record({ status: 'cleanup' }); }
      }, removeItem: () => {} },
    });
    const { diary } = await client.initialize();
    for (const visit of diary.visits.filter(v => v.title === marker)) {
      assert(diary.places.some(p => p.id === visit.placeId && p.name === marker), 'Refuse cleanup: place marker mismatch');
      // The exact create result must identify this visit, not just its name.
      let owned = false;
      for (const id of attempts) {
        const state = await rpc('mmp_recover', { p_operation_id: id });
        if (state.operations.some(op => op.id === id && op.result?.visit_id === visit.id)) owned = true;
      }
      assert(owned, 'Refuse cleanup: unknown visit ID');
      await client.deleteMemory(visit);
    }
  }
  const stableRecovery = recovery => ({ charged_bytes: recovery.charged_bytes, quota_bytes: recovery.quota_bytes,
    operations: recovery.operations.map(op => ({ id: op.id, state: op.state, files: op.files })).sort((a,b) => a.id.localeCompare(b.id)) });
  function unchanged(before, after) {
    assert.deepEqual(after.diary, before.diary, 'Diary did not return to baseline');
    assert.deepEqual(stableRecovery(after.recovery), stableRecovery(before.recovery), 'Reserved/pending state changed');
  }
  return { snapshot, verifyPhoto, foreignPhotoDenied, cleanupKnown, unchanged, record };
}
