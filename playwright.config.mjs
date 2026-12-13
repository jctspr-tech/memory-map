import { defineConfig } from '@playwright/test';
import { existsSync } from 'node:fs';

// Optional local credentials, never VITE_* passwords or committed session state.
if (existsSync('.env.e2e.local')) process.loadEnvFile('.env.e2e.local');
const live = process.env.E2E_LIVE === '1';
const external = process.env.E2E_BASE_URL;
const port = process.env.E2E_PORT || '8766';
if (!/^\d+$/.test(port) || Number(port) < 1024 || Number(port) > 65535) throw new Error('Invalid E2E_PORT');
const baseURL = external || `http://127.0.0.1:${port}`;
if (external && (new URL(external).protocol !== 'https:' || new URL(external).origin + '/' !== external)) {
  throw new Error('E2E_BASE_URL must be an exact HTTPS origin with a trailing slash.');
}
if (external && (!live || !process.env.E2E_EMAIL_B || !process.env.E2E_PASSWORD_B)) {
  throw new Error('Public acceptance requires explicit live mode and both existing A/B accounts.');
}
// Pinned Playwright also creates error-context.md unless page snapshots are disabled.
if (live) process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';
if (live && (!process.env.E2E_EMAIL_A || !process.env.E2E_PASSWORD_A)) {
  throw new Error('Live e2e requires E2E_EMAIL_A and E2E_PASSWORD_A in the trusted environment.');
}
export default defineConfig({
  testDir: './e2e',
  testMatch: live ? 'live.spec.mjs' : 'mocked.spec.mjs',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: live ? 240000 : 45000,
  expect: { timeout: live ? 45000 : 10000 },
  outputDir: './test-results',
  preserveOutput: live ? 'never' : 'failures-only',
  reporter: live ? './e2e/safe-reporter.mjs' : 'list',
  use: {
    browserName: 'chromium',
    baseURL,
    viewport: { width: 1280, height: 800 },
    timezoneId: 'Europe/Moscow',
    serviceWorkers: 'block',
    actionTimeout: 15000,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: external ? undefined : {
    command: 'node e2e/serve.mjs',
    url: baseURL,
    reuseExistingServer: process.env.E2E_REUSE_SERVER === '1',
    timeout: 60000,
    stdout: 'ignore',
    stderr: live ? 'ignore' : 'pipe',
    // Mocked tests run even without a Supabase account or local public config.
    env: live ? {} : {
      VITE_SUPABASE_URL: 'https://e2emock.supabase.co',
      VITE_SUPABASE_ANON_KEY: 'sb_publishable_e2e_fake',
    },
  },
});
