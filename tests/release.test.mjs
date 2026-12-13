import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inspectRelease } from '../scripts/check-release.mjs';

test('release gate hashes artifacts and rejects fake config, private files, JWTs and symlinks', async () => {
  const root = await mkdtemp(join(tmpdir(), 'memory-release-'));
  const config = { url: 'https://ggjumoklbfiqssvabewt.supabase.co', key: 'sb_publishable_test_public_config' };
  const source = JSON.stringify(config);
  try {
    await mkdir(join(root, 'assets'));
    await writeFile(join(root, 'index.html'), '<script src="/assets/app.js"></script>');
    await writeFile(join(root, 'assets/app.js'), source);
    const first = await inspectRelease(root, config);
    assert.equal(first.files.length, 2);
    await writeFile(join(root, 'assets/app.js'), source + ';changed');
    assert.notEqual((await inspectRelease(root, config)).artifactSha256, first.artifactSha256);
    for (const bad of ['e2emock.supabase.co', 'sb_secret_' + 'fake'.repeat(10), ['', 'Users', 'example', 'private'].join('/'), 'eyJhbGciOiJIUzI1NiJ9.' + Buffer.from('{"role":"service_role"}').toString('base64url') + '.signature']) {
      await writeFile(join(root, 'assets/app.js'), source + bad);
      await assert.rejects(inspectRelease(root, config));
    }
    await writeFile(join(root, 'assets/app.js'), source);
    await writeFile(join(root, '.env'), 'private');
    await assert.rejects(inspectRelease(root, config));
    await rm(join(root, '.env'));
    await symlink(join(root, 'index.html'), join(root, 'linked.html'));
    await assert.rejects(inspectRelease(root, config));
  } finally { await rm(root, { recursive: true, force: true }); }
});
