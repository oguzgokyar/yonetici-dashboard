import test from 'node:test';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from '/opt/data/backlink-pilot/node_modules/playwright/index.mjs';

const bundled = await build({
  stdin: {
    contents: `import React from 'react'; import {createRoot} from 'react-dom/client'; import {ProjectsProvider,useProjects} from './src/features/projects/projects-context'; import {BrandSettings} from './src/features/projects/brand-settings'; function Probe(){const context=useProjects(); window.projectContext=context; return React.createElement(React.Fragment,null,React.createElement('span',null,context.ready?'ready':'loading'),window.showBrandSettings?React.createElement(BrandSettings,{projectId:'test-brand'}):null)} window.root=createRoot(document.getElementById('root')); window.root.render(React.createElement(ProjectsProvider,null,React.createElement(Probe)));`,
    resolveDir: process.cwd(), loader: 'tsx',
  }, bundle: true, platform: 'browser', write: false, tsconfig: 'tsconfig.json',
});

async function setup() {
  const browser = await chromium.launch({ executablePath: '/opt/data/bin/chromium', headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const project = { id: 'test-brand', name: 'Eski', createdAt: '2026-01-01T00:00:00.000Z', brand: { brandName: 'Eski', email: '', primaryColor: '#111111' }, brandConcept: { summary: 'Eski' } };
  await page.route('https://brand-test.local/', route => route.fulfill({ contentType: 'text/html', body: '<div id="root"></div>' }));
  await page.goto('https://brand-test.local/');
  await page.evaluate(project => {
    window.process = { env: { NODE_ENV: 'production' } };
    window.showBrandSettings = true;
    window.serverProject = structuredClone(project);
    window.writes = [];
    window.deferWrites = false;
    window.waitingWrites = [];
    window.failWrite = false;
    window.localStorage.setItem('yonetici-projects-v1', JSON.stringify([project]));
    window.fetch = async (url, options) => {
      if (url === '/api/brand/import') return { ok: true, text: async () => JSON.stringify({ ok: true, brand: { brandName: 'Yeni', email: 'info@ornek.com', brandConcept: { summary: 'Yeni konsept' } } }) };
      if (url === '/api/ai/brand-concept') return { ok: true, text: async () => JSON.stringify({ ok: true, concept: { summary: 'Yeni konsept' } }) };
      if (options?.method === 'PUT') {
        const body = JSON.parse(options.body).project;
        window.writes.push(body);
        if (window.deferWrites) await new Promise(resolve => window.waitingWrites.push(resolve));
        if (window.failWrite) return { ok: false, status: 500, json: async () => ({ ok: false, message: 'Save failed' }) };
        window.serverProject = structuredClone(body);
        return { ok: true, json: async () => ({ ok: true }) };
      }
      return { ok: true, json: async () => [window.serverProject] };
    };
  }, project);
  await page.addScriptTag({ content: bundled.outputFiles[0].text });
  await page.waitForFunction(() => window.projectContext?.ready && window.projectContext?.getProject('test-brand'), null, { timeout: 5000 });
  return { browser, page };
}

test('out-of-order responses cannot roll back a newer project write', async () => {
  const { browser, page } = await setup();
  try {
    const result = await page.evaluate(async () => {
      window.deferWrites = true;
      const first = window.projectContext.updateProject('test-brand', { brand: { ...window.projectContext.getProject('test-brand').brand, brandName: 'Yeni' } });
      const second = window.projectContext.updateProject('test-brand', { brandConcept: { summary: 'Yeni stil' } });
      await new Promise(resolve => setTimeout(resolve, 50));
      const simultaneous = window.waitingWrites.length;
      if (simultaneous === 2) window.waitingWrites[1]();
      await new Promise(resolve => setTimeout(resolve, 20));
      window.waitingWrites[0]();
      await new Promise(resolve => setTimeout(resolve, 20));
      if (window.waitingWrites[1]) window.waitingWrites[1]();
      await Promise.all([first, second]);
      return { simultaneous, saved: window.serverProject };
    });
    assert.equal(result.simultaneous, 1, 'same project writes must be serialized');
    assert.equal(result.saved.brand.brandName, 'Yeni');
    assert.equal(result.saved.brandConcept.summary, 'Yeni stil');
  } finally { await browser.close(); }
});

test('failed project PUT rejects instead of reporting success', async () => {
  const { browser, page } = await setup();
  try {
    const result = await page.evaluate(async () => {
      window.failWrite = true;
      try {
        await window.projectContext.updateProject('test-brand', { brand: { ...window.projectContext.getProject('test-brand').brand, brandName: 'Yeni' } });
        return { rejected: false };
      } catch (error) {
        return { rejected: true, message: error.message, saved: window.serverProject.brand.brandName };
      }
    });
    assert.equal(result.rejected, true);
    assert.equal(result.message, 'Save failed');
    assert.equal(result.saved, 'Eski');
  } finally { await browser.close(); }
});

test('successful HTTP status with rejected JSON is not a saved project', async () => {
  const { browser, page } = await setup();
  try {
    const result = await page.evaluate(async () => {
      window.fetch = async (url, options) => options?.method === 'PUT'
        ? { ok: true, json: async () => ({ ok: false, message: 'Rejected' }) }
        : { ok: true, json: async () => [window.serverProject] };
      try { await window.projectContext.updateProject('test-brand', { brandConcept: { summary: 'Yeni' } }); return 'success'; }
      catch (error) { return error.message; }
    });
    assert.equal(result, 'Rejected');
  } finally { await browser.close(); }
});

test('website import writes the new brand and concept once', async () => {
  const { browser, page } = await setup();
  try {
    await page.getByPlaceholder('https://www.ornek.com').fill('https://ornek.com');
    await page.getByRole('button', { name: 'Marka bilgilerini getir' }).click();
    await page.getByText(/mevcut alan güncellendi/).waitFor();
    const result = await page.evaluate(() => ({ writes: window.writes, saved: window.serverProject }));
    assert.equal(result.writes.length, 1);
    assert.equal(result.saved.brand.brandName, 'Yeni');
    assert.equal(result.saved.brand.email, 'info@ornek.com');
    assert.equal(result.saved.brandConcept.summary, 'Yeni konsept');
  } finally { await browser.close(); }
});

test('website import waits for project persistence before announcing success', async () => {
  const { browser, page } = await setup();
  try {
    await page.evaluate(() => { window.deferWrites = true; });
    await page.getByPlaceholder('https://www.ornek.com').fill('https://ornek.com');
    await page.getByRole('button', { name: 'Marka bilgilerini getir' }).click();
    await page.waitForFunction(() => window.waitingWrites.length === 1);
    assert.equal(await page.locator('.import-result.success').count(), 0);
    await page.evaluate(() => window.waitingWrites[0]());
    await page.locator('.import-result.success').waitFor();
  } finally { await browser.close(); }
});

test('website import reports project save failure', async () => {
  const { browser, page } = await setup();
  try {
    await page.evaluate(() => { window.failWrite = true; });
    await page.getByPlaceholder('https://www.ornek.com').fill('https://ornek.com');
    await page.getByRole('button', { name: 'Marka bilgilerini getir' }).click();
    await page.locator('.import-result.error').waitFor();
    assert.equal(await page.locator('.import-result.success').count(), 0);
  } finally { await browser.close(); }
});

test('back-to-back partial project updates never restore old brand', async () => {
  const { browser, page } = await setup();
  try {
    const result = await page.evaluate(async () => {
      const context = window.projectContext;
      const first = context.updateProject('test-brand', { brand: { ...context.getProject('test-brand').brand, brandName: 'Yeni', email: 'info@ornek.com' }, brandConcept: { summary: 'Yeni' } });
      const second = context.updateProject('test-brand', { brandConcept: { summary: 'Yeni stil' } });
      await Promise.all([first, second]);
      return { writes: window.writes, saved: window.serverProject };
    });
    assert.equal(result.writes.length, 2);
    assert.equal(result.writes[1].brand.brandName, 'Yeni');
    assert.equal(result.saved.brand.email, 'info@ornek.com');
    assert.equal(result.saved.brandConcept.summary, 'Yeni stil');
  } finally { await browser.close(); }
});
