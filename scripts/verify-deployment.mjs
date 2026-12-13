// Read-only acceptance of the uploaded artifact; never rebuilds or uses secrets.
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { setTimeout } from 'node:timers/promises';

const sha = value => createHash('sha256').update(value).digest('hex');
try {
  const base = new URL(process.env.PUBLIC_APP_URL);
  assert(base.protocol === 'https:' && base.href === base.origin + '/' && base.hostname.endsWith('.pages.dev'), 'Exact HTTPS Pages URL required');
  const expected = JSON.parse(await readFile('dist/release.json', 'utf8'));
  assert(expected.sourceDirty === false && expected.commit === process.env.RELEASE_SHA);
  let actual;
  // Bounded propagation wait, not a rebuild or another upload.
  for (let attempt = 0; attempt < 12; attempt++) {
    try {
      const response = await fetch(new URL(`release.json?commit=${expected.commit}&attempt=${attempt}`, base), { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) });
      if (response.ok) actual = await response.json();
      if (actual?.commit === expected.commit) break;
    } catch { /* DNS propagation or non-JSON fallback; retry the read only. */ }
    await setTimeout(5000);
  }
  assert.deepEqual(actual, expected, 'Public manifest does not match the tested artifact');
  for (const file of expected.files) {
    assert(!file.path.startsWith('/') && !file.path.includes('..'));
    // Pages canonicalizes /index.html to /. Verify identical document bytes at
    // the canonical URL while still refusing unexpected redirects for assets.
    const response = await fetch(new URL(file.path === 'index.html' ? '' : file.path, base), { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(15000) });
    assert(response.ok);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.length, file.bytes);
    assert.equal(sha(bytes), file.sha256, 'Public file differs from the tested artifact');
  }
  console.log(JSON.stringify({ url: base.href, commit: expected.commit, artifactSha256: expected.artifactSha256, verifiedPublicFiles: expected.files.length }));
} catch {
  console.error('Public deployment verification failed; do not report the release as accepted.');
  process.exitCode = 1;
}
