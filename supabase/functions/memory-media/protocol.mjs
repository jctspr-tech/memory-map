// Local draft. Native Web APIs only. No SDK retries, redirects or background jobs.
export class ProtocolError extends Error {
  constructor(code, status = 409) { super(code); this.code = code; this.status = status; }
}
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const fail = (code, status) => { throw new ProtocolError(code, status); };
const json = (value, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
});

// Hosted Edge may expose a stream for a zero-byte POST. Test the bytes, not
// stream presence, while still rejecting every nonempty control request.
async function requireEmptyBody(request) {
  const length = request.headers.get('content-length');
  if (length !== null && !/^0+$/.test(length)) fail('MMP_INVALID_REQUEST', 400);
  if (request.body === null) return;
  const reader = request.body.getReader();
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) return;
      if (value.byteLength) {
        void reader.cancel().catch(() => {});
        fail('MMP_INVALID_REQUEST', 400);
      }
    }
  } finally { reader.releaseLock(); }
}

// Allocate at most one cap-sized buffer. Never trust Content-Length for allocation
// or quota. Read fully before claim: interrupted ingress cannot leave a writer.
export async function readBounded(request, cap) {
  const length = request.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > cap)) {
    // Hosted gateways can lose an early response on an unread request body.
    // Discard at most cap+1 bytes (no file-sized allocation), then consume EOF
    // for the exact +1 boundary. Larger/never-ending ingress is cancelled;
    // its transport error is best effort, and no DB claim has been issued.
    if(request.body) {
      const rejected=request.body.getReader();
      try { await discardRejected(rejected,0,cap+1); }
      finally { rejected.releaseLock(); }
    }
    fail('MMP_FILE_BYTES', 413);
  }
  if (!request.body) fail('MMP_FILE_BYTES', 413);
  const reader = request.body.getReader();
  const buffer = new Uint8Array(cap);
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (size + value.byteLength > cap) {
        await discardRejected(reader,size+value.byteLength,cap+1);
        fail('MMP_FILE_BYTES', 413);
      }
      buffer.set(value, size); size += value.byteLength;
    }
    if (!size || (length !== null && Number(length) !== size)) fail('MMP_FILE_BYTES', 413);
    return buffer.subarray(0, size);
  } catch (error) {
    // Do not wait on cancellation of an already broken/hostile inbound stream.
    void reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
}

async function discardRejected(reader,seen,budget) {
  while(seen<=budget) {
    const {done,value}=await reader.read();
    if(done)return;
    seen+=value.byteLength;
  }
  void reader.cancel().catch(()=>{});
}

export function exactOrigins(value) {
  const values = Array.isArray(value) ? value : [value];
  if (!values.length || values.length > 8) throw new Error('MMP_ENV');
  for (const origin of values) {
    if (typeof origin !== 'string' || origin.includes('*')) throw new Error('MMP_ENV');
    let url;
    try { url = new URL(origin); } catch { throw new Error('MMP_ENV'); }
    if (url.origin !== origin || (url.protocol !== 'https:' &&
        !(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)))) throw new Error('MMP_ENV');
  }
  return new Set(values);
}

export function createHandler(adapter, allowedOrigin) {
  const allowedOrigins = exactOrigins(allowedOrigin);
  // Workers may serve simultaneous requests. Keep one buffered upload per worker,
  // including the outgoing request; DB claim serializes across ALL workers.
  let uploadBusy = false;
  async function cleanup(owner, operation) {
    const manifest = await adapter.rpc('mmp_service_manifest', { p_owner_id: owner, p_operation_id: operation });
    for (const file of manifest.files) {
      if (file.state !== 'cleanup' || file.upload_state === 'in_flight') continue;
      if (file.upload_state === 'succeeded') await adapter.remove(file);
      // ready means claim never happened; DB rechecks closure and object absence.
      await adapter.rpc('mmp_confirm_cleanup', {
        p_owner_id: owner, p_operation_id: operation, p_attachment_id: file.id,
      });
    }
  }
  return async function handle(request) {
    const origin = request.headers.get('origin');
    let response;
    try {
      if (origin && !allowedOrigins.has(origin)) fail('MMP_ORIGIN', 403);
      if (request.method === 'OPTIONS') {
        response = new Response(null, { status: 204 });
      } else {
        if (request.method !== 'POST') fail('MMP_METHOD', 405);
        const authorization = request.headers.get('authorization');
        if (!authorization || !/^Bearer [^\s]+$/.test(authorization)) fail('MMP_AUTH_REQUIRED', 401);
        // Auth server validates token, not a local decode of untrusted JWT claims.
        const owner = await adapter.authenticate(authorization);
        if (!uuid.test(owner)) fail('MMP_AUTH_REQUIRED', 401);
        const url = new URL(request.url);
        const action = url.pathname.split('/').at(-1);
        const allowed = action === 'upload' ? ['operation_id', 'attachment_id'] : ['operation_id'];
        if ([...url.searchParams.keys()].some(k => !allowed.includes(k)) ||
            (action !== 'recover' && allowed.some(k => url.searchParams.getAll(k).length !== 1))) fail('MMP_INVALID_REQUEST', 400);
        if (!['upload', 'verify', 'cleanup', 'recover'].includes(action)) fail('MMP_ACTION', 404);
        if (action !== 'upload') await requireEmptyBody(request);
        const operation = url.searchParams.get('operation_id');
        if (action !== 'recover' && !uuid.test(operation ?? '')) fail('MMP_INVALID_REQUEST', 400);
        if (action === 'recover' && operation !== null && (!uuid.test(operation) || url.searchParams.getAll('operation_id').length !== 1)) fail('MMP_INVALID_REQUEST', 400);
        if (action === 'upload') {
          const attachment = url.searchParams.get('attachment_id');
          if (!uuid.test(attachment ?? '')) fail('MMP_INVALID_REQUEST', 400);
          if (uploadBusy) fail('MMP_WORKER_BUSY', 429);
          uploadBusy = true;
          try {
            const manifest = await adapter.rpc('mmp_service_manifest', { p_owner_id: owner, p_operation_id: operation });
            const file = manifest.files.find(f => f.id === attachment && f.state === 'staged');
            if (!file || manifest.state !== 'uploading') fail('MMP_UPLOAD_CLOSED');
            if (file.upload_state !== 'ready') {
              response = json({ upload_state: file.upload_state, retry_upload: false }, file.upload_state === 'succeeded' ? 200 : 202);
            } else {
              if (request.headers.get('content-type') !== file.mime_type) fail('MMP_MIME', 415);
              const bytes = await readBounded(request, file.reserved_bytes);
              const token = adapter.randomUUID();
              const claim = await adapter.rpc('mmp_claim_upload', {
                p_owner_id: owner, p_operation_id: operation, p_attachment_id: attachment, p_token: token,
              });
              if (!claim.claimed) {
                response = json({ upload_state: claim.upload_state, retry_upload: false }, 202);
              } else {
                // The ONE dispatch. If response/receipt is lost, never resend.
                // Never wire caller disconnect/AbortController to an inference
                // that Storage has stopped. Only a full success allows ack.
                try {
                  const objectId = await adapter.upload(claim, bytes);
                  await adapter.rpc('mmp_ack_upload', {
                    p_owner_id: owner, p_operation_id: operation, p_attachment_id: attachment,
                    p_token: token, p_bytes: bytes.byteLength, p_object_id: objectId,
                  });
                  response = json({ upload_state: 'succeeded' });
                } catch {
                  response = json({ upload_state: 'unknown', retry_upload: false,
                    code: 'MMP_UPLOAD_OUTCOME_UNKNOWN', reserve_retained: true }, 202);
                }
              }
            }
          } finally { uploadBusy = false; }
        } else if (action === 'verify') {
          response = json(await adapter.rpc('mmp_verify_uploads', { p_owner_id: owner, p_operation_id: operation }));
        } else {
          if (action === 'cleanup') await cleanup(owner, operation);
          else {
            const recovered = await adapter.userRpc('mmp_recover', { p_operation_id: operation }, authorization);
            // No auto-finalize/cancel here. Caller resolves unknown save by id.
            // Cleanup is already authorized by durable cancelled/committed state.
            for (const op of recovered.operations) {
              if (['committed_pending', 'cancelled_pending'].includes(op.state)) await cleanup(owner, op.id);
            }
          }
          const result = await adapter.userRpc('mmp_recover', { p_operation_id: operation }, authorization);
          const pending = result.operations.some(op => ['committed_pending', 'cancelled_pending'].includes(op.state));
          response = json({ ...result, cleanup_pending: pending }, pending ? 202 : 200);
        }
      }
    } catch (error) {
      response = json({ code: error instanceof ProtocolError ? error.code : 'MMP_SERVICE_UNAVAILABLE' },
        error instanceof ProtocolError ? error.status : 503);
    }
    if (allowedOrigins.has(origin)) response.headers.set('Access-Control-Allow-Origin', origin);
    response.headers.set('Vary', 'Origin');
    response.headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    response.headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type');
    response.headers.set('Cache-Control', 'no-store');
    return response;
  };
}

export function createSupabaseAdapter({ url, serviceKey, fetchImpl = fetch, randomUUID = () => crypto.randomUUID() }) {
  // Use only trusted env configuration. Paths from client input never reach API.
  const base = new URL(url);
  if (base.protocol !== 'https:' || base.pathname !== '/' || base.username || base.password || base.search || base.hash) throw new Error('MMP_ENV');
  const headers = authorization => ({ apikey: serviceKey, Authorization: authorization ?? `Bearer ${serviceKey}` });
  async function rpc(name, args, authorization) {
    const response = await fetchImpl(`${base.origin}/rest/v1/rpc/${name}`, {
      method: 'POST', headers: { ...headers(authorization), 'Content-Type': 'application/json' },
      body: JSON.stringify(args), redirect: 'error', signal: AbortSignal.timeout(20000),
    });
    if (!response.ok) {
      // Never forward raw database messages, URLs or credentials.
      let code;
      try { code = (await response.json()).message; } catch { /* generic */ }
      throw new ProtocolError(/^MMP_[A-Z_]+$/.test(code ?? '') ? code : 'MMP_DATABASE_UNAVAILABLE', response.status >= 500 ? 503 : 409);
    }
    return response.json();
  }
  return {
    rpc, randomUUID, userRpc: rpc,
    async authenticate(authorization) {
      const response = await fetchImpl(`${base.origin}/auth/v1/user`, {
        headers: headers(authorization), redirect: 'error', signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) fail('MMP_AUTH_REQUIRED', 401);
      const user = await response.json();
      if (!user.email_confirmed_at || user.is_anonymous) fail('MMP_AUTH_REQUIRED', 401);
      return user.id;
    },
    async upload(file, bytes) {
      const path = [file.bucket, ...file.path.split('/')].map(encodeURIComponent).join('/');
      const response = await fetchImpl(`${base.origin}/storage/v1/object/${path}`, {
        method: 'POST', headers: { ...headers(), 'Content-Type': file.mime_type, 'x-upsert': 'false' },
        body: bytes, redirect: 'error', signal: AbortSignal.timeout(90000),
      });
      if (!response.ok) fail('MMP_STORAGE_UPLOAD');
      const body = await response.json(); // consume complete response BEFORE ack
      if (!uuid.test(body.Id ?? '') || body.Key !== `${file.bucket}/${file.path}`) fail('MMP_STORAGE_RESPONSE');
      return body.Id;
    },
    async remove(file) {
      const response = await fetchImpl(`${base.origin}/storage/v1/object/${encodeURIComponent(file.bucket)}`, {
        method: 'DELETE', headers: { ...headers(), 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: [file.path] }), redirect: 'error', signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) fail('MMP_STORAGE_REMOVE');
      const result = await response.json();
      // A complete acknowledged response plus subsequent SQL absence check.
      // [] is valid on idempotent remove of an already absent object.
      if (!Array.isArray(result)) fail('MMP_STORAGE_RESPONSE');
    },
  };
}
