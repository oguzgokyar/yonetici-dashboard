import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'server-only') {
      return { url: 'data:text/javascript,export {};', shortCircuit: true };
    }
    if (specifier.startsWith('@/')) {
      const target = specifier.slice(2);
      const candidates = [
        new URL(`../src/${target}.ts`, import.meta.url),
        new URL(`../src/${target}.tsx`, import.meta.url),
        new URL(`../src/${target}/index.ts`, import.meta.url),
      ];
      for (const url of candidates) {
        try {
          readFileSync(url);
          return { url: url.href, shortCircuit: true };
        } catch {
          /* try next */
        }
      }
      return { url: candidates[0].href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
});

test('disk-report and disk-cleanup routes reject unauthenticated access (401)', async () => {
  const reportRoute = await import('../src/app/api/system/server-status/disk-report/route.ts');
  const cleanupRoute = await import('../src/app/api/system/server-status/disk-cleanup/route.ts');
  const ramCleanupRoute = await import('../src/app/api/system/server-status/cleanup/route.ts');

  const r1 = await reportRoute.GET(new Request('https://dashboard.example/api/system/server-status/disk-report'));
  assert.equal(r1.status, 401);

  const r2 = await cleanupRoute.POST(
    new Request('https://dashboard.example/api/system/server-status/disk-cleanup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tasks: ['uv_cache'] }),
    })
  );
  assert.equal(r2.status, 401);

  const r3 = await ramCleanupRoute.POST(
    new Request('https://dashboard.example/api/system/server-status/cleanup', { method: 'POST' })
  );
  assert.equal(r3.status, 401);
});

test('disk-cleanup rejects unknown task IDs even when authenticated', async () => {
  const security = await import('../src/lib/server/server-monitor-security.ts');
  const cleanupRoute = await import('../src/app/api/system/server-status/disk-cleanup/route.ts');
  process.env.SERVER_MONITOR_ADMIN_TOKEN = 'synthetic-admin-token';
  try {
    const cookie = security.createServerMonitorSession('synthetic-admin-token').split(';')[0];
    const res = await cleanupRoute.POST(
      new Request('https://dashboard.example/api/system/server-status/disk-cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookie },
        body: JSON.stringify({ tasks: ['../etc/passwd'] }),
      })
    );
    assert.equal(res.status, 400);
    const data = await res.json();
    assert.equal(data.ok, false);
  } finally {
    delete process.env.SERVER_MONITOR_ADMIN_TOKEN;
  }
});

test('legacy server-cleanup route no longer exposes GET handler', async () => {
  const legacyRoute = await import('../src/app/api/system/server-cleanup/route.ts');
  assert.equal(legacyRoute.GET, undefined);
  assert.equal(typeof legacyRoute.POST, 'function');
});

test('ServerMonitor and ServerImprovements expose disk UI and avoid stale static claims', () => {
  const monitor = readFileSync(new URL('../src/features/settings/server-monitor.tsx', import.meta.url), 'utf8');
  assert.match(monitor, /\/api\/system\/server-status\/disk-report/);
  assert.match(monitor, /\/api\/system\/server-status\/disk-cleanup/);
  assert.match(monitor, /\/api\/system\/server-status\/cleanup/);
  assert.match(monitor, /Disk Temizliği/);

  const improvements = readFileSync(new URL('../src/features/settings/server-improvements.tsx', import.meta.url), 'utf8');
  assert.match(improvements, /\/api\/system\/server-status\/disk-report/);
  assert.doesNotMatch(improvements, /14\.0 GB/);
  assert.doesNotMatch(improvements, /%76 Doluluk/);
});
