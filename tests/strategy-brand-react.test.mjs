import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { build } from 'esbuild';
import { chromium } from '/opt/data/backlink-pilot/node_modules/playwright/index.mjs';
import { loader } from './growth-test-loader.mjs';

const model = loader()('src/lib/strategy-brand-brief.ts');

const cssRaw = fs.readFileSync(path.join(process.cwd(), 'src/app/globals.css'), 'utf8')
  .replace(/@import\s+url\([^)]+\);?/g, '');

async function compileEditorBundle() {
  const result = await build({
    stdin: {
      contents: `
        import React from 'react';
        import { createRoot } from 'react-dom/client';
        import { BrandBriefEditor } from './src/features/strategy/brand-brief-editor';
        import { normalizeState } from './src/lib/strategy-brand-brief';

        function Harness({ initialValue, disabled }) {
          const [val, setVal] = React.useState(() => normalizeState(initialValue));
          window.__latestState = val;
          return React.createElement(BrandBriefEditor, {
            value: val,
            onChange: (next) => {
              window.__changeLog.push(next);
              setVal(next);
            },
            disabled: Boolean(disabled),
          });
        }

        window.__changeLog = [];
        window.__mountEditor = (initialValue, disabled = false) => {
          const el = document.getElementById('root');
          if (!window.__root) {
            window.__root = createRoot(el);
          }
          window.__root.render(React.createElement(Harness, { initialValue, disabled }));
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

async function openEditorPage(bundleCode, initialValue = {}, disabled = false, viewport = { width: 1280, height: 900 }) {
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
  await page.evaluate(
    ({ initialValue: iv, disabled: dis }) => window.__mountEditor(iv, dis),
    { initialValue, disabled },
  );
  await page.getByLabel('Ürün / Hizmet').waitFor();
  return { browser, page };
}

test('BrandBriefEditor exposes all 6 brief and 5 document fields with accessible labels', async () => {
  const bundleCode = await compileEditorBundle();
  const { browser, page } = await openEditorPage(bundleCode);
  try {
    for (const [, label] of model.BRIEF_FIELDS) {
      await page.getByLabel(label).waitFor();
    }
    for (const [, label] of model.DOCUMENT_FIELDS) {
      await page.getByLabel(label).waitFor();
    }
    assert.equal(await page.locator('textarea').count(), 11);
  } finally {
    await browser.close();
  }
});

test('editing Ürün / Hizmet updates controlled state without altering other fields', async () => {
  const bundleCode = await compileEditorBundle();
  const initialValue = {
    brief: {
      offering: 'Eski ürün',
      audience: 'Ebeveynler',
      transformation: 'Üretime geçiş',
      differentiation: 'Uygulamalı atölye',
      valuesAndBoundaries: 'Güvenlik',
      vision: 'Robotik',
    },
    document: {
      valueProposition: 'Mevcut vaat',
      nicheAndPositioning: 'STEM nişi',
      brandDna: 'İlke 1',
      contentPillars: 'Sütun 1',
      slogans: 'Ana slogan',
    },
  };
  const { browser, page } = await openEditorPage(bundleCode, initialValue);
  try {
    await page.getByLabel('Ürün / Hizmet').fill('Yeni Maker atölyesi');
    const state = await page.evaluate(() => window.__latestState);
    assert.equal(state.brief.offering, 'Yeni Maker atölyesi');
    assert.equal(state.brief.audience, 'Ebeveynler');
    assert.equal(state.brief.vision, 'Robotik');
    assert.equal(state.document.valueProposition, 'Mevcut vaat');
    assert.equal(state.document.slogans, 'Ana slogan');
  } finally {
    await browser.close();
  }
});

test('draft document edit does not fabricate client-side approval or provenance', async () => {
  const bundleCode = await compileEditorBundle();
  const { browser, page } = await openEditorPage(bundleCode, {
    brief: { offering: 'Ürün', audience: 'Kitle', transformation: 'Dönüşüm' },
  });
  try {
    await page.getByLabel('5. Slogan ve Motto').fill('Kullanıcı eliyle yazılan slogan');
    const state = await page.evaluate(() => window.__latestState);
    assert.equal(state.document.slogans, 'Kullanıcı eliyle yazılan slogan');
    assert.equal(state.approvedDocument, null);
    assert.equal(state.approvedSourceKey, '');
    assert.equal(state.provenance, null);
  } finally {
    await browser.close();
  }
});

test('disabled locks all 11 textareas', async () => {
  const bundleCode = await compileEditorBundle();
  const { browser, page } = await openEditorPage(bundleCode, {}, true);
  try {
    const disabledStates = await page.locator('textarea').evaluateAll((els) => els.map((el) => el.disabled));
    assert.equal(disabledStates.length, 11);
    assert.ok(disabledStates.every((d) => d === true));
  } finally {
    await browser.close();
  }
});

test('390px mobile viewport has no horizontal overflow and native details toggle cleanly', async () => {
  const bundleCode = await compileEditorBundle();
  const { browser, page } = await openEditorPage(
    bundleCode,
    {
      brief: { offering: 'Ürün', audience: 'Kitle', transformation: 'Dönüşüm' },
      document: { valueProposition: 'Uzun metin ' + 'kelime '.repeat(30) },
    },
    false,
    { width: 390, height: 844 },
  );
  try {
    const layout = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      textareaWidths: Array.from(document.querySelectorAll('textarea')).map((t) => t.getBoundingClientRect().right),
    }));
    assert.ok(layout.scrollWidth <= layout.innerWidth, `scrollWidth=${layout.scrollWidth} > innerWidth=${layout.innerWidth}`);
    assert.ok(layout.textareaWidths.every((r) => r <= layout.innerWidth), 'textarea must fit inside 390px viewport');

    const summary = page.locator('details > summary', { hasText: 'Marka Temeli' });
    await summary.click();
    const openAfterClose = await page.locator('details').first().evaluate((d) => d.open);
    assert.equal(openAfterClose, false);
    await summary.click();
    const openAfterReopen = await page.locator('details').first().evaluate((d) => d.open);
    assert.equal(openAfterReopen, true);
  } finally {
    await browser.close();
  }
});
