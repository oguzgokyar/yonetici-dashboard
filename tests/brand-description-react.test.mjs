import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from '/opt/data/backlink-pilot/node_modules/playwright/index.mjs';

const cssRaw = fs
  .readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8')
  .replace(/@import\s+url\([^)]+\);?/g, '');

const SAMPLE_PROVENANCE = {
  engineMode: 'specialist_prompt',
  model: 'configured-test-model',
  generatedAt: '2026-12-07T09:00:00.000Z',
  specialists: [
    {
      slug: 'business-strategist',
      name: 'Business Strategist',
      source: 'specialized/business-strategist.md',
      fingerprint: 'fp-biz-111',
    },
    {
      slug: 'brand-guardian',
      name: 'Brand Guardian',
      source: 'design/design-brand-guardian.md',
      fingerprint: 'fp-grd-222',
    },
    {
      slug: 'social-media-research',
      name: 'Social Media Research',
      source: 'social-media/social-media-research/SKILL.md#stage-1-4',
      fingerprint: 'fp-soc-333',
    },
  ],
};

const SAMPLE_SOURCES = [
  {
    url: 'https://atolye.example/',
    title: 'Atölye Hanem Ana Sayfa',
    fetchedAt: '2026-12-07T08:59:00.000Z',
  },
  {
    url: 'https://atolye.example/hakkimizda',
    title: 'Hakkımızda',
    fetchedAt: '2026-12-07T08:59:02.000Z',
  },
];

async function compileEditorBundle() {
  const result = await build({
    stdin: {
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { BrandDescriptionEditor } from './src/features/strategy/brand-description-editor';

        function Harness({ initialValue, initialEditing, disabled, provenance, sources, warnings, placeholderText }) {
          const [val, setVal] = React.useState(initialValue ?? '');
          const [editing, setEditing] = React.useState(Boolean(initialEditing));
          window.__latestState = { value: val, editing };
          return React.createElement(BrandDescriptionEditor, {
            value: val,
            onChange: (next) => {
              window.__changeLog.push(next);
              setVal(next);
            },
            editing,
            onEdit: () => setEditing(true),
            onDoneEditing: () => setEditing(false),
            disabled: Boolean(disabled),
            placeholderText,
            provenance: provenance ?? null,
            sources: sources ?? [],
            warnings: warnings ?? [],
          });
        }

        window.__changeLog = [];
        window.__mountSeq = 0;
        window.__mountEditor = (props = {}) => {
          const el = document.getElementById('root');
          if (!window.__root) {
            window.__root = createRoot(el);
          }
          window.__root.render(React.createElement(Harness, { ...props, key: String(++window.__mountSeq) }));
        };
      `,
      resolveDir: process.cwd(),
      loader: 'tsx',
    },
    bundle: true,
    platform: 'browser',
    write: false,
    tsconfig: 'tsconfig.json',
    define: {
      'process.env.NODE_ENV': '"production"',
    },
  });
  return result.outputFiles[0].text;
}

async function openEditorPage(bundleCode, props = {}, viewport = { width: 1280, height: 900 }) {
  const browser = await chromium.launch({
    executablePath: '/opt/data/bin/chromium',
    headless: true,
    args: ['--no-sandbox'],
  });
  const page = await browser.newPage({ viewport });
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (url === 'https://strategy-test.local/') {
      return route.fulfill({
        contentType: 'text/html; charset=utf-8',
        body: `<!doctype html><html lang="tr"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><style>${cssRaw}</style></head><body><div id="root" class="cockpit-tab-content-panel"></div></body></html>`,
      });
    }
    return route.abort();
  });
  await page.goto('https://strategy-test.local/');
  await page.addScriptTag({ content: bundleCode });
  await page.evaluate((p) => window.__mountEditor(p), props);
  await page.getByRole('region', { name: 'Marka Değer Vaadi ve Niş Özeti' }).waitFor();
  return { browser, page };
}

test('BrandDescriptionEditor renders single preview without 11 questionnaire fields or approval button', async () => {
  const bundleCode = await compileEditorBundle();
  const { browser, page } = await openEditorPage(bundleCode, {
    initialValue: 'Atölye Hanem marka açıklaması özeti.',
    initialEditing: false,
  });
  try {
    await page.getByText('Atölye Hanem marka açıklaması özeti.').waitFor();
    assert.equal(await page.locator('textarea').count(), 0);
    assert.equal(await page.getByText('Ürün / Hizmet').count(), 0);
    assert.equal(await page.getByText('Hedef Kitle ve Karar Verici').count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Belgeyi Onayla' }).count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Düzenle' }).count(), 1);
  } finally {
    await browser.close();
  }
});

test('clicking Düzenle opens single 20k textarea allowing freeform edits without headings', async () => {
  const bundleCode = await compileEditorBundle();
  const { browser, page } = await openEditorPage(bundleCode, {
    initialValue: 'İlk metin',
    initialEditing: false,
  });
  try {
    await page.getByRole('button', { name: 'Düzenle' }).click();
    assert.equal(await page.locator('textarea').count(), 1);
    const textarea = page.locator('#brand-description-text');
    assert.equal(await textarea.getAttribute('maxlength'), '20000');

    await textarea.fill('Başlıksız tamamen serbest kullanıcı açıklaması.');
    const state = await page.evaluate(() => window.__latestState);
    assert.equal(state.editing, true);
    assert.equal(state.value, 'Başlıksız tamamen serbest kullanıcı açıklaması.');
  } finally {
    await browser.close();
  }
});

test('preview renders untrusted HTML safely as plain text without XSS execution', async () => {
  const bundleCode = await compileEditorBundle();
  const payload = '<img src=x onerror="window.__xssTriggered=true"> Güvenli metin';
  const { browser, page } = await openEditorPage(bundleCode, {
    initialValue: payload,
    initialEditing: false,
    sources: [
      { url: 'javascript:alert(1)', title: 'Kötü Bağlantı', fetchedAt: '2026-12-07T00:00:00Z' },
      ...SAMPLE_SOURCES,
    ],
  });
  try {
    await page.getByText(payload).waitFor();
    const xss = await page.evaluate(() => ({
      triggered: Boolean(window.__xssTriggered),
      imgCount: document.querySelectorAll('img').length,
      badLinks: Array.from(document.querySelectorAll('a')).filter((a) =>
        (a.getAttribute('href') || '').toLowerCase().startsWith('javascript:'),
      ).length,
    }));
    assert.equal(xss.triggered, false);
    assert.equal(xss.imgCount, 0);
    assert.equal(xss.badLinks, 0);
  } finally {
    await browser.close();
  }
});

test('disabled locks Düzenle button and textarea', async () => {
  const bundleCode = await compileEditorBundle();
  const { browser, page } = await openEditorPage(bundleCode, {
    initialValue: 'Kilitli metin',
    initialEditing: false,
    disabled: true,
  });
  try {
    assert.equal(await page.getByRole('button', { name: 'Düzenle' }).isDisabled(), true);
    await page.evaluate(() =>
      window.__mountEditor({ initialValue: 'Kilitli metin', initialEditing: true, disabled: true }),
    );
    assert.equal(await page.locator('#brand-description-text').isDisabled(), true);
  } finally {
    await browser.close();
  }
});

test('provenance and site sources stay collapsed in Üretim ayrıntıları and expand cleanly', async () => {
  const bundleCode = await compileEditorBundle();
  const { browser, page } = await openEditorPage(bundleCode, {
    initialValue: 'Sentez metni',
    provenance: SAMPLE_PROVENANCE,
    sources: SAMPLE_SOURCES,
    warnings: ['Alt sayfa 404 döndü; ana sayfa kullanıldı.'],
  });
  try {
    await page.getByText('Alt sayfa 404 döndü; ana sayfa kullanıldı.').waitFor();
    const details = page.locator('details.strategy-description-details');
    assert.equal(await details.evaluate((el) => el.open), false);

    await details.locator('summary').click();
    assert.equal(await details.evaluate((el) => el.open), true);

    const detailsText = await details.textContent();
    assert.match(detailsText, /configured-test-model/);
    assert.match(detailsText, /Business Strategist/);
    assert.match(detailsText, /Brand Guardian/);
    assert.match(detailsText, /Social Media Research/);
    assert.match(detailsText, /fp-biz-111/);
    assert.match(detailsText, /Atölye Hanem Ana Sayfa/);
  } finally {
    await browser.close();
  }
});

test('390px mobile viewport fits without horizontal overflow in preview and edit modes', async () => {
  const bundleCode = await compileEditorBundle();
  const { browser, page } = await openEditorPage(
    bundleCode,
    {
      initialValue: 'UzunKesintisizKelime_'.repeat(10) + ' ' + 'Açıklama metni '.repeat(25),
      initialEditing: false,
      provenance: SAMPLE_PROVENANCE,
      sources: SAMPLE_SOURCES,
    },
    { width: 390, height: 844 },
  );
  try {
    const previewOverflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    assert.ok(
      previewOverflow.scrollWidth <= previewOverflow.innerWidth,
      `Preview overflow: ${previewOverflow.scrollWidth} > ${previewOverflow.innerWidth}`,
    );

    await page.getByRole('button', { name: 'Düzenle' }).click();
    const editLayout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      textareaRight: document.querySelector('#brand-description-text')?.getBoundingClientRect().right ?? 0,
    }));
    assert.ok(
      editLayout.scrollWidth <= editLayout.innerWidth,
      `Edit overflow: ${editLayout.scrollWidth} > ${editLayout.innerWidth}`,
    );
    assert.ok(editLayout.textareaRight <= editLayout.innerWidth, 'Textarea overflows 390px viewport');
  } finally {
    await browser.close();
  }
});
