import { spawn, spawnSync } from 'node:child_process';

// Mock builds never overwrite the release artifact. Prebuilt mode never builds.
const prebuilt = process.env.E2E_PREBUILT === '1';
const outDir = prebuilt ? 'dist' : '.e2e-dist';
if (!prebuilt) {
  const build = spawnSync('npm', ['run', 'build', '--', '--outDir', outDir], { stdio: 'inherit' });
  if (build.status !== 0) process.exit(build.status || 1);
}
const server = spawn('npm', ['run', 'preview', '--', '--port', process.env.E2E_PORT || '8766', '--outDir', outDir], { stdio: 'inherit' });
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.kill(signal));
server.on('exit', code => process.exit(code || 0));
