import test from 'node:test';
import assert from 'node:assert/strict';
import { loader } from './growth-test-loader.mjs';

const readerMod = () => loader()('src/lib/server/brand-site-reader.ts');

function htmlResponse(html, statusCode = 200, extraHeaders = {}) {
  return {
    statusCode,
    headers: { 'content-type': 'text/html; charset=utf-8', ...extraHeaders },
    body: (async function* () {
      yield Buffer.from(html, 'utf8');
    })(),
  };
}

test('reads public https site with pinned DNS and deterministic about/services subpages', async () => {
  const { createBrandSiteReader } = readerMod();
  const requests = [];
  const lookupCalls = [];

  const reader = createBrandSiteReader({
    lookup: async (hostname) => {
      lookupCalls.push(hostname);
      return [{ address: '93.184.216.34', family: 4 }];
    },
    transport: async (req) => {
      requests.push({
        url: req.url.toString(),
        addresses: req.addresses,
        headers: req.headers,
      });
      if (req.url.pathname === '/') {
        return htmlResponse(`
          <html>
            <head><title>Örnek Marka</title></head>
            <body>
              <nav>
                <a href="/blog?page=2">Blog</a>
                <a href="/login">Giriş</a>
                <a href="/logout">Çıkış</a>
                <a href="mailto:info@ornek.test">Mail</a>
                <a href="tel:+905551112233">Tel</a>
                <a href="javascript:void(0)">JS</a>
                <a href="https://dis-site.example/hakkimizda">Dış</a>
                <a href="/egitimler">Eğitimler</a>
                <a href="/hakkimizda">Hakkımızda</a>
                <a href="/iletisim">İletişim</a>
              </nav>
              <main>Ana sayfa içeriği: ${'detay '.repeat(300)}</main>
            </body>
          </html>
        `);
      }
      if (req.url.pathname === '/hakkimizda') {
        return htmlResponse('<html><head><title>Hakkımızda</title></head><body>Kuruluş hikayemiz.</body></html>');
      }
      if (req.url.pathname === '/egitimler') {
        return htmlResponse('<html><head><title>Eğitimler</title></head><body>Uygulamalı atölyeler.</body></html>');
      }
      return htmlResponse('Not found', 404);
    },
    now: () => Date.parse('2026-12-07T10:00:00.000Z'),
  });

  const result = await reader('https://ornek.test/');
  assert.equal(result.warnings.length, 0);
  assert.deepEqual(
    result.pages.map((p) => p.url),
    [
      'https://ornek.test/',
      'https://ornek.test/hakkimizda',
      'https://ornek.test/egitimler',
    ],
  );
  assert.equal(result.pages[0].title, 'Örnek Marka');
  assert.match(result.pages[1].text, /Kuruluş hikayemiz/);
  assert.match(result.pages[2].text, /Uygulamalı atölyeler/);
  assert.equal(requests.length, 3);
  assert.deepEqual(requests[0].addresses, [{ address: '93.184.216.34', family: 4 }]);
  assert.equal(requests[0].headers.cookie, undefined);
  assert.equal(requests[0].headers.authorization, undefined);
  assert.ok(lookupCalls.every((h) => h === 'ornek.test'));
});

test('rejects literal private, loopback, link-local, IPv6, and IPv4-mapped addresses before network', async () => {
  const { createBrandSiteReader } = readerMod();
  let networkCalls = 0;
  const reader = createBrandSiteReader({
    lookup: async () => {
      networkCalls++;
      return [{ address: '93.184.216.34', family: 4 }];
    },
    transport: async () => {
      networkCalls++;
      return htmlResponse('ok');
    },
  });

  const blockedUrls = [
    'http://127.0.0.1/',
    'http://10.0.0.1/',
    'http://169.254.169.254/latest/meta-data',
    'http://[::1]/',
    'http://[fe80::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://localhost/',
    'https://user:pass@ornek.test/',
    'https://ornek.test:8443/',
  ];

  for (const url of blockedUrls) {
    await assert.rejects(() => reader(url), (err) => err instanceof Error, `Expected reject for ${url}`);
  }
  assert.equal(networkCalls, 0);
});

test('rejects DNS resolving to private or mixed public+private addresses before transport', async () => {
  const { createBrandSiteReader } = readerMod();
  let transportCalls = 0;

  const privateDnsReader = createBrandSiteReader({
    lookup: async () => [{ address: '10.0.0.5', family: 4 }],
    transport: async () => {
      transportCalls++;
      return htmlResponse('ok');
    },
  });
  await assert.rejects(() => privateDnsReader('https://public-name.example/'), /özel|public|IP/i);

  const mixedDnsReader = createBrandSiteReader({
    lookup: async () => [
      { address: '93.184.216.34', family: 4 },
      { address: '127.0.0.1', family: 4 },
    ],
    transport: async () => {
      transportCalls++;
      return htmlResponse('ok');
    },
  });
  await assert.rejects(() => mixedDnsReader('https://mixed.example/'), /özel|public|IP/i);
  assert.equal(transportCalls, 0);
});

test('does not follow 302 to private IP or different domain and emits source warning; allows www equivalent', async () => {
  const { createBrandSiteReader } = readerMod();

  const seenHosts = [];
  const blockedRedirectReader = createBrandSiteReader({
    lookup: async (host) => {
      seenHosts.push(host);
      return [{ address: '93.184.216.34', family: 4 }];
    },
    transport: async (req) => {
      if (req.url.hostname === 'ornek.test') {
        return {
          statusCode: 302,
          headers: { location: 'http://127.0.0.1/secret' },
          body: (async function* () {})(),
        };
      }
      throw new Error('Must not follow blocked redirect');
    },
  });

  const privateRes = await blockedRedirectReader('https://ornek.test/');
  assert.equal(privateRes.pages.length, 0);
  assert.ok(privateRes.warnings.length >= 1);
  assert.deepEqual(seenHosts, ['ornek.test']);

  const foreignRedirectReader = createBrandSiteReader({
    lookup: async (host) => {
      seenHosts.push(host);
      return [{ address: '93.184.216.34', family: 4 }];
    },
    transport: async () => ({
      statusCode: 302,
      headers: { location: 'https://baska-alan.example/' },
      body: (async function* () {})(),
    }),
  });
  const foreignRes = await foreignRedirectReader('https://ornek.test/');
  assert.equal(foreignRes.pages.length, 0);
  assert.ok(foreignRes.warnings.some((w) => /alan|host|yönlendirme/i.test(w)));

  // www equivalent redirect is followed cleanly
  const wwwReader = createBrandSiteReader({
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (req) => {
      if (req.url.hostname === 'ornek.test') {
        return {
          statusCode: 301,
          headers: { location: 'https://www.ornek.test/' },
          body: (async function* () {})(),
        };
      }
      return htmlResponse('<html><title>WWW Ornek</title><body>Merhaba dünya</body></html>');
    },
  });
  const wwwRes = await wwwReader('https://ornek.test/');
  assert.equal(wwwRes.pages.length, 1);
  assert.equal(wwwRes.pages[0].url, 'https://www.ornek.test/');
});

test('aborts oversized stream without content-length, >3 redirects, and non-text content-types', async () => {
  const { createBrandSiteReader } = readerMod();

  let streamAborted = false;
  const bigStreamReader = createBrandSiteReader({
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (req) => ({
      statusCode: 200,
      headers: { 'content-type': 'text/html' },
      body: (async function* () {
        req.signal.addEventListener('abort', () => {
          streamAborted = true;
        });
        for (let i = 0; i < 20; i++) {
          yield Buffer.alloc(64 * 1024, 'a');
        }
      })(),
    }),
  });
  await assert.rejects(() => bigStreamReader('https://ornek.test/'), /512 KiB|boyut/i);
  assert.equal(streamAborted, true);

  const tooManyRedirects = createBrandSiteReader({
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (req) => ({
      statusCode: 302,
      headers: { location: `/hop-${Number(req.url.pathname.replace('/hop-', '') || 0) + 1}` },
      body: (async function* () {})(),
    }),
  });
  await assert.rejects(() => tooManyRedirects('https://ornek.test/'), /yönlendirme/i);

  const pdfReader = createBrandSiteReader({
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async () => ({
      statusCode: 200,
      headers: { 'content-type': 'application/pdf' },
      body: (async function* () {
        yield Buffer.from('%PDF-1.4');
      })(),
    }),
  });
  await assert.rejects(() => pdfReader('https://ornek.test/'), /içerik türü/i);
});

test('aborts stalled HTML stream at page timeout and enforces total site budget and 24k text cap', async () => {
  const { createBrandSiteReader } = readerMod();

  let aborted = false;
  const slowReader = createBrandSiteReader({
    pageTimeoutMs: 40,
    totalBudgetMs: 120,
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (req) => ({
      statusCode: 200,
      headers: { 'content-type': 'text/html' },
      body: {
        [Symbol.asyncIterator]() {
          return {
            next() {
              return new Promise((_resolve, reject) => {
                req.signal.addEventListener('abort', () => {
                  aborted = true;
                  reject(new Error('aborted'));
                });
              });
            },
          };
        },
      },
    }),
  });
  await assert.rejects(() => slowReader('https://ornek.test/'), /zaman aşımı|bütçe/i);
  assert.equal(aborted, true);

  // Total site text combined limit 24000 chars across homepage + subpages
  const capReader = createBrandSiteReader({
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (req) => {
      if (req.url.pathname === '/') {
        return htmlResponse(
          `<html><title>Ana</title><body><a href="/hakkimizda">Hakkımızda</a><p>${'a'.repeat(18000)}</p></body></html>`,
        );
      }
      return htmlResponse(
        `<html><title>Hakkımızda</title><body><p>${'b'.repeat(18000)}</p></body></html>`,
      );
    },
  });
  const capped = await capReader('https://ornek.test/');
  const totalLen = capped.pages.reduce((sum, p) => sum + p.text.length, 0);
  assert.ok(totalLen <= 24000, `Expected combined text <= 24000, got ${totalLen}`);

  // Total site budget stops subpage reads when elapsed >= totalBudgetMs
  let tick = 0;
  const requestedPaths = [];
  const budgetReader = createBrandSiteReader({
    totalBudgetMs: 100,
    now: () => {
      const current = tick;
      tick += 60;
      return 1_700_000_000_000 + current;
    },
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (req) => {
      requestedPaths.push(req.url.pathname);
      return htmlResponse(
        '<html><title>Ana</title><body><a href="/hakkimizda">Hakkımızda</a><p>Ana içerik</p></body></html>',
      );
    },
  });
  const budgetRes = await budgetReader('https://ornek.test/');
  assert.deepEqual(requestedPaths, ['/']);
  assert.equal(budgetRes.pages.length, 1);

  // Sparse homepage fetches contact page as fallback
  const contactPaths = [];
  const contactReader = createBrandSiteReader({
    lookup: async () => [{ address: '93.184.216.34', family: 4 }],
    transport: async (req) => {
      contactPaths.push(req.url.pathname);
      if (req.url.pathname === '/') {
        return htmlResponse('<html><title>Ana</title><body><a href="/iletisim">İletişim</a><p>Kısa</p></body></html>');
      }
      return htmlResponse('<html><title>İletişim</title><body><p>İstanbul atölye adresi ve destek saatleri.</p></body></html>');
    },
  });
  const contactRes = await contactReader('https://ornek.test/');
  assert.deepEqual(contactPaths, ['/', '/iletisim']);
  assert.equal(contactRes.pages.length, 2);
});
