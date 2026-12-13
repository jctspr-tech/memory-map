import { CLOUD_URL, PUBLIC_KEY, accessToken, assertOwner, validConfig, rejectAccessToken } from './cloud-auth.js';
import { LIMITS } from './domain.js';
const error = code => Object.assign(new Error(code), { code });
const editable = op => ['uploading', 'sealed'].includes(op?.state);
const committed = op => ['committed', 'committed_pending'].includes(op?.state);
export function createCloudDiary(owner, epoch, dependencies = {}) {
  let diary = { places: [], visits: [], people: [] };
  let recovery = { operations: [], charged_bytes: 0, quota_bytes: LIMITS.totalBytes };
  let current = null;
  const journalKey = `memory-map-cloud-operation-v1:${owner}`;
  const check = dependencies.check || (() => assertOwner(owner, epoch));
  const getToken = dependencies.getToken || (() => accessToken(owner, epoch));
  const fetchRequest = dependencies.fetch || globalThis.fetch;
  const store = dependencies.storage || globalThis.localStorage;
  const configure = dependencies.configure || validConfig;
  const rejectToken = dependencies.rejectToken || (() => rejectAccessToken(owner, epoch));
  function journal(value) {
    check();
    // Persist BEFORE begin/upload/finalize. Storage failure must stop dispatch.
    try { if (value) store.setItem(journalKey, JSON.stringify(value)); else store.removeItem(journalKey); }
    catch { throw error('NETWORK'); }
  }
  async function request(path, { body, raw, type, blob = false } = {}) {
    configure(); const token = await getToken(); check();
    let r;
    try { r = await fetchRequest(CLOUD_URL + path, { method: blob ? 'GET' : 'POST', headers: { apikey: PUBLIC_KEY,
      Authorization: `Bearer ${token}`, ...(raw ? { 'Content-Type': type } : body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: raw || (body === undefined ? undefined : JSON.stringify(body)), redirect: 'error', cache: 'no-store',
      signal: AbortSignal.timeout(raw ? 145000 : 30000) }); }
    catch { throw error('NETWORK'); }
    check();
    if (blob && r.ok) { const result = await r.blob(); check(); return result; }
    const value = await r.json().catch(() => ({})); check();
    if (!r.ok) {
      if (r.status === 401) rejectToken();
      const code = /MMP_[A-Z_]+/.exec(value.code?.startsWith('MMP_') ? value.code : value.message || '')?.[0];
      throw error(code || (r.status === 401 ? 'AUTH' : r.status === 403 ? 'NOT_ALLOWED' : 'NETWORK'));
    }
    return { ...value, httpStatus: r.status };
  }
  const rpc = (name, body = {}) => request('/rest/v1/rpc/' + name, { body });
  const edge = (action, id, file, options = {}) => request('/functions/v1/memory-media/' + action + (id ? '?operation_id=' + id + (file ? '&attachment_id=' + file : '') : ''), options);
  async function recover(id = null, cleanup = false) {
    const result = cleanup ? await edge('recover', id) : await rpc('mmp_recover', { p_operation_id: id });
    if (!id) recovery = result;
    return result;
  }
  async function readMemories() { const result = await rpc('mmp_read_diary'); diary = result; return result; }
  async function snapshot() { const data = await readMemories(); await recover(); return { diary: data, recovery }; }
  let initializing;
  function initialize() {
    if (!initializing) initializing = (async () => {
      let previous;
      try { previous = JSON.parse(store.getItem(journalKey)); } catch { /* No usable journal. */ }
      let priorResult;
      if (previous?.id) {
        const op = (await recover(previous.id)).operations.find(o => o.id === previous.id);
        if (committed(op)) priorResult = op.result;
        if (!op || !editable(op)) { try { journal(null); } catch { check(); } }
      }
      await recover();
      try { await recover(null, true); } catch { /* RPC snapshot exposes reserved pending even offline from Edge. */ }
      return { ...(await snapshot()), priorResult };
    })().finally(() => { initializing = null; });
    return initializing;
  }
  async function abandonPending() {
    const state = await recover();
    for (const op of state.operations.filter(editable)) {
      // Explicit UI action, with a fresh state check. Committed operations are never cancelled.
      const latest = (await recover(op.id)).operations.find(o => o.id === op.id);
      if (editable(latest)) await rpc('mmp_cancel', { p_operation_id: op.id });
    }
    await recover(null, true);
    current = null; journal(null);
    return snapshot();
  }
  async function cancelCurrent() {
    if (!current) { check(); return { diary, recovery }; }
    const op = (await recover(current.id)).operations.find(o => o.id === current.id);
    if (committed(op)) return finish(op.result);
    if (editable(op)) {
      const cancelled = await rpc('mmp_cancel', { p_operation_id: current.id });
      const latest = cancelled.operations.find(o => o.id === current.id);
      if (committed(latest)) return finish(latest.result);
    }
    try { await edge('cleanup', current.id); } catch { /* Reserved cleanup stays visible. */ }
    current = null; journal(null);
    return snapshot();
  }
  async function finish(result) {
    // A successful DB result remains success even if cleanup/read response fails.
    const id = current?.id;
    let cleanupPending = false;
    try { if (id) { const r = await edge('cleanup', id); cleanupPending = r.cleanup_pending; } }
    catch { cleanupPending = true; }
    check(); current = null;
    try { journal(null); } catch { check(); /* A failed journal removal cannot undo committed DB success. */ }
    let next;
    try { next = await snapshot(); } catch { check(); }
    return { ...next, result, cleanupPending, refreshNeeded: !next };
  }
  async function mutate(kind, newPlace, visit, files = []) {
    check();
    const kept = kind === 'edit' ? files.filter(f => (diary.visits.find(v => v.id === visit.id)?.media || []).some(m => m.id === f.id)) : [];
    const fresh = files.filter(f => !kept.includes(f));
    const payload = kind === 'delete' ? {} : { ...(newPlace ? { new_place: { name: newPlace.name, lat: newPlace.lat, lng: newPlace.lng } } : { place_id: visit.placeId }),
      local_date_time: visit.localDateTime, title: visit.title, note: visit.note, date_source: visit.dateSource, date_file: visit.dateFile || '',
      person_ids: visit.personIds, keep_attachment_ids: kept.map(f => f.id) };
    const pfiles = fresh.map(f => ({ name: f.name, mime_type: f.type, shot_at: f.shotAt ? `${f.shotAt.date}T${f.shotAt.time}` : null }));
    const fingerprint = JSON.stringify([kind, kind === 'create' ? null : visit.id, visit.revision, payload, pfiles, fresh.map(f => f.id)]);
    if (current) {
      const op = (await recover(current.id)).operations.find(o => o.id === current.id);
      if (committed(op)) {
        const changed = current.fingerprint !== fingerprint;
        return { ...(await finish(op.result)), previousSavedDraftChanged: changed };
      }
      if (current.fingerprint !== fingerprint) {
        const cancelled = await cancelCurrent();
        if (cancelled?.result) return { ...cancelled, previousSavedDraftChanged: true };
      } else if (op && !editable(op)) { current = null; journal(null); throw error('CANCELLED_RETRY'); }
      else if (op?.files.some(f => f.upload_state === 'in_flight' || (current.issued.includes(f.id) && f.upload_state !== 'succeeded'))) {
        if (editable(op)) await rpc('mmp_cancel', { p_operation_id: current.id });
        try { await edge('cleanup', current.id); } catch { /* Never free unknown. */ }
        current = null; journal(null); await recover(); throw error('CANCELLED_RETRY');
      }
    }
    if (!current) {
      current = { id: crypto.randomUUID(), fingerprint, issued: [], finalizeAttempted: false };
      current.args = { p_operation_id: current.id, p_kind: kind, p_visit_id: kind === 'create' ? null : visit.id,
        p_expected_revision: kind === 'create' ? null : visit.revision, p_payload: payload, p_files: pfiles };
      journal({ id: current.id });
    }
    const begun = await rpc('mmp_begin', current.args);
    let op = begun.operations.find(o => o.id === current.id);
    if (committed(op)) return finish(op.result);
    if (op.state === 'uploading') {
      const manifest = op.files.filter(f => f.state === 'staged').sort((a,b) => a.position - b.position);
      for (let i = 0; i < manifest.length; i++) {
        const file = manifest[i];
        if (file.upload_state === 'succeeded') continue;
        if (file.upload_state !== 'ready' || current.issued.includes(file.id)) throw error('MMP_UPLOAD_OUTCOME_UNKNOWN');
        current.issued.push(file.id); journal({ id: current.id, issued: current.issued });
        const result = await edge('upload', current.id, file.id, { raw: fresh[i].file, type: file.mime_type });
        if (result.httpStatus === 202 || result.upload_state !== 'succeeded') throw error('MMP_UPLOAD_OUTCOME_UNKNOWN');
      }
      const sealed = await rpc('mmp_seal', { p_operation_id: current.id });
      op = sealed.operations.find(o => o.id === current.id);
    }
    if (!op.uploads_verified) await edge('verify', current.id);
    current.finalizeAttempted = true; journal({ id: current.id, finalizeAttempted: true });
    let result;
    try { result = await rpc('mmp_finalize', { p_operation_id: current.id }); }
    catch (failure) {
      // Even an ambiguous network error must first resolve this same id.
      const recovered = (await recover(current.id)).operations.find(o => o.id === current.id);
      if (!committed(recovered)) throw failure;
      result = recovered.result;
    }
    return finish(result);
  }
  async function readAttachments(visitId) {
    const media = diary.visits.find(v => v.id === visitId)?.media || [];
    const records = [];
    for (const item of media) {
      const blob = await request('/storage/v1/object/authenticated/' + encodeURIComponent(item.bucket) + '/' + item.path.split('/').map(encodeURIComponent).join('/'), { blob: true });
      if (blob.size !== item.size) throw error('MMP_OBJECT_CHANGED');
      records.push({ id: item.id, blob });
    }
    return records;
  }
  return { hasCurrent: () => !!current, initialize, abandonPending, readMemories, readAttachments, recover, cancelCurrent, snapshot,
    savePerson: person => rpc('mmp_create_person', { p_id: person.id, p_name: person.name, p_color: person.color }),
    saveMemory: (place, visit, files) => mutate('create', place, visit, files),
    updateMemory: (place, visit, files) => mutate('edit', place, visit, files),
    deleteMemory: visit => mutate('delete', null, visit),
  };
}
