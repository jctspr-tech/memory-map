import { randomUUID } from 'node:crypto';
import { photoBytes } from './fixtures.mjs';

// Browser integration only. This intentionally does NOT emulate PostgreSQL RLS,
// SQL transaction isolation, hosted Storage barriers, or genuine Auth security.
export async function mockBackend(page) {
  const diary = { places: [], visits: [], people: [{ id: 'person-a', name: 'QA участник', color: '#B9A0FF' }] };
  const ops = new Map();
  const stats = { begins: 0, uploads: 0, finalizes: 0, creates: 0 };
  const controls = { badPassword: false, failBegin: false, loseFinalize: false };
  const recovery = id => ({ operations: [...ops.values()].filter(op => id ? op.id === id : !['committed', 'cancelled'].includes(op.state)), charged_bytes: diary.visits.reduce((n, v) => n + v.media.reduce((m, f) => m + f.size, 0), 15728640), quota_bytes: 300000000 });
  await page.route('https://tiles.stadiamaps.com/**', route => route.fulfill({ contentType: 'image/png', body: photoBytes }));
  await page.route('https://*.supabase.co/**', async route => {
    const request = route.request(), url = new URL(request.url()), name = url.pathname.split('/').at(-1);
    const body = request.headers()['content-type']?.includes('application/json') ? request.postDataJSON() : {};
    const headers = { 'access-control-allow-origin': request.headers().origin || new URL(page.url()).origin, 'access-control-allow-headers': 'apikey,authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS' };
    const reply = (value, status = 200) => route.fulfill({ status, headers, contentType: 'application/json', body: JSON.stringify(value) });
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers });
    if (url.pathname.includes('/auth/v1/token')) return controls.badPassword ? reply({}, 400) : reply({ user: { id: 'owner-a', email_confirmed_at: 'confirmed', user_metadata: { alias: 'A' } }, access_token: 'fake-access', refresh_token: 'fake-refresh', expires_in: 3600 });
    if (name === 'logout') return reply({});
    if (url.pathname.includes('/storage/v1/object/')) return route.fulfill({ headers, contentType: 'image/png', body: photoBytes });
    if (name === 'mmp_read_diary') return reply(diary);
    const id = body?.p_operation_id || url.searchParams.get('operation_id');
    if (['mmp_recover', 'recover', 'cleanup'].includes(name)) return reply({ ...recovery(id), cleanup_pending: false });
    if (name === 'mmp_begin') {
      stats.begins++;
      if (controls.failBegin) { controls.failBegin = false; return route.abort('failed'); }
      if (!ops.has(id)) ops.set(id, { id, kind: body.p_kind, request: body, state: 'uploading', uploads_verified: !body.p_files.length, files: body.p_files.map((f, position) => ({ ...f, id: randomUUID(), position, state: 'staged', upload_state: 'ready' })) });
      return reply(recovery(id));
    }
    const op = ops.get(id);
    if (name === 'upload') { stats.uploads++; op.files.find(f => f.id === url.searchParams.get('attachment_id')).upload_state = 'succeeded'; return reply({ upload_state: 'succeeded' }); }
    if (name === 'mmp_seal') { op.state = 'sealed'; return reply(recovery(id)); }
    if (name === 'verify') { op.uploads_verified = true; return reply({ verified: true }); }
    if (name === 'mmp_cancel') { op.state = 'cancelled'; return reply(recovery(id)); }
    if (name === 'mmp_finalize') {
      stats.finalizes++;
      const p = op.request.p_payload;
      const old = diary.visits.find(v => v.id === op.request.p_visit_id);
      if (op.kind === 'delete') {
        diary.visits = diary.visits.filter(v => v !== old);
        diary.places = diary.places.filter(place => diary.visits.some(v => v.placeId === place.id));
        op.result = { status: 'deleted', visit_id: old.id, removed_place_id: diary.places.some(place => place.id === old.placeId) ? null : old.placeId };
      } else {
        let place = diary.places.find(place => place.id === p.place_id);
        if (!place) { place = { id: randomUUID(), ...p.new_place }; diary.places.push(place); }
        const media = [...(old?.media || []).filter(f => p.keep_attachment_ids.includes(f.id)), ...op.files.map(f => ({ id: f.id, name: f.name, type: f.mime_type, size: photoBytes.length, bucket: 'memory-photos', path: `owner-a/${f.id}`, shotAt: null }))];
        const visit = { id: old?.id || randomUUID(), placeId: place.id, localDateTime: p.local_date_time, title: p.title, note: p.note, personIds: p.person_ids, dateSource: p.date_source, dateFile: p.date_file, createdAt: old?.createdAt || Date.now(), revision: (old?.revision || 0) + 1, media };
        diary.visits = [...diary.visits.filter(v => v !== old), visit];
        if (!old) stats.creates++;
        op.result = { status: 'saved', visit_id: visit.id, revision: visit.revision };
      }
      op.state = 'committed';
      if (controls.loseFinalize) { controls.loseFinalize = false; return route.abort('failed'); }
      return reply(op.result);
    }
    throw new Error(`Unexpected mock endpoint: ${name}`);
  });
  return { diary, ops, stats, controls };
}
