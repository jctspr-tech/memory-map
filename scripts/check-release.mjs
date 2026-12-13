import { readdir, readFile, writeFile, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, relative } from 'node:path';
import { existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';

const digest = value => createHash('sha256').update(value).digest('hex');
export async function inspectRelease(directory, config) {
  const url = new URL(config.url);
  assert(url.protocol === 'https:' && url.origin === config.url && url.hostname === 'ggjumoklbfiqssvabewt.supabase.co', 'Unexpected release backend');
  assert(typeof config.key === 'string' && config.key.length > 20, 'Public key missing');
  if (!config.key.startsWith('sb_publishable_')) {
    let payload;
    try { payload = JSON.parse(Buffer.from(config.key.split('.')[1], 'base64url')); } catch { /* rejected below */ }
    assert(payload?.role === 'anon' && payload?.ref === 'ggjumoklbfiqssvabewt', 'Only this backend public anon key is allowed');
  }
  const root = resolve(directory), files = [];
  let bundle = '';
  async function visit(path) {
    for (const name of (await readdir(path)).sort()) {
      const full = resolve(path, name), stat = await lstat(full);
      assert(!stat.isSymbolicLink(), 'Release contains symlink');
      assert(!name.startsWith('.') && !/^(?:work|outputs|node_modules|src|docs|supabase|test-results|playwright-report)$/.test(name), 'Private or source path in release');
      if (stat.isDirectory()) { await visit(full); continue; }
      const file = relative(root, full).replaceAll('\\', '/');
      if (file === 'release.json') continue;
      assert(!/\.(?:map|env|pem|key|sql|md|zip|log)$/i.test(file), 'Unexpected release file type');
      assert(stat.size <= 25 * 1024 * 1024, 'File exceeds static hosting free limit');
      const bytes = await readFile(full);
      if (/\.(?:html|js|css|json)$/.test(file)) {
        const content = bytes.toString();
        assert(!/e2emock\.supabase\.co|sb_publishable_e2e_fake|sb_secret_[A-Za-z0-9_-]{20,}|-----BEGIN [^-]*PRIVATE KEY|\/Users\/|gh[pousr]_[A-Za-z0-9]{20,}/.test(content), 'Fake config, private key or local path in release');
        for (const jwt of content.match(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g) || []) {
          let role;
          try { role = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url')).role; } catch { /* no trusted role */ }
          assert(role === 'anon', 'Non-public JWT in release');
        }
        if (file.endsWith('.js')) bundle += content;
      }
      files.push({ path: file, bytes: bytes.length, sha256: digest(bytes) });
    }
  }
  await visit(root);
  assert(files.length > 1 && files.length <= 20000, 'Invalid release file count');
  assert(files.some(f => f.path === 'index.html'), 'index.html missing');
  assert(bundle.includes(config.url) && bundle.includes(config.key), 'Expected public configuration absent from bundle');
  const html = await readFile(resolve(root, 'index.html'), 'utf8');
  for (const match of html.matchAll(/(?:src|href)="(\/(?:assets\/)[^"]+)"/g)) {
    assert(files.some(f => '/' + f.path === match[1]), 'Missing HTML asset');
  }
  return { files, artifactSha256: digest(JSON.stringify(files)) };
}

async function main() {
  if (existsSync('.env.local')) process.loadEnvFile('.env.local');
  const inspected = await inspectRelease('dist', { url: process.env.VITE_SUPABASE_URL, key: process.env.VITE_SUPABASE_ANON_KEY });
  const commit = process.env.RELEASE_SHA || execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  assert(/^[a-f0-9]{40}$/.test(commit), 'Invalid release commit');
  const sourceDirty = !!execFileSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).trim();
  if (process.env.CI) assert(!sourceDirty, 'CI release source must match the commit');
  const manifest = { schema: 1, commit, sourceDirty, backend: 'ggjumoklbfiqssvabewt', ...inspected };
  if (process.argv.includes('--write')) await writeFile('dist/release.json', JSON.stringify(manifest, null, 2) + '\n');
  else assert.deepEqual(JSON.parse(await readFile('dist/release.json', 'utf8')), manifest, 'Release changed since verification');
  console.log(JSON.stringify({ commit, sourceDirty, artifactSha256: inspected.artifactSha256, files: inspected.files.length, verified: true }));
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(() => { console.error('Release validation failed. No deployment allowed.'); process.exitCode = 1; });
}
