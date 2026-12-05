import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';

const require = createRequire(import.meta.url);

test('canva prompt refiner rejects empty prompt', async () => {
  let completeCalls = 0;
  const stubs = {
    '@/lib/server/cliproxy-text': {
      completeText: async () => {
        completeCalls++;
        return { content: 'refined' };
      },
    },
    '@/lib/server/hermes-canva-task': {
      CANVA_CONTENT_TYPES: {
        instagram_carousel: {
          packageType: 'carousel',
          category: 'carousel',
          minSlides: 3,
          maxSlides: 10,
          defaultSlides: 5,
          label: 'Instagram Carousel',
        },
      },
    },
  };

  const code = fs.readFileSync(new URL('../src/lib/server/canva-prompt-refiner.ts', import.meta.url), 'utf8');
  const transpiled = ts.transpile(code, {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  });

  const moduleObj = { exports: {} };
  const mockRequire = (id) => {
    if (id === 'server-only') return {};
    if (stubs[id]) return stubs[id];
    return require(id);
  };

  const fn = new Function('require', 'module', 'exports', transpiled);
  fn(mockRequire, moduleObj, moduleObj.exports);

  const { refineCanvaPrompt } = moduleObj.exports;

  await assert.rejects(
    () => refineCanvaPrompt({ prompt: '   ', contentType: 'instagram_carousel', slideCount: 5 }),
    /İyileştirilecek bir prompt metni bulunamadı/
  );
  assert.equal(completeCalls, 0);
});

test('canva prompt refiner generates structured prompt and returns stats', async () => {
  let capturedSystem = '';
  let capturedPrompt = '';
  const mockRefinedOutput = `Başlık: Girişimci Çocuk

[Slayt 1 - Kapak]
Büyüyünce ne olacaksın sorusunu bırakın 👉 Kaydırın

[Slayt 2]
Sorunları Fırsata Çevirin
Çocuğunuza şikayet etmek yerine çözüm üretmeyi öğretin.

[Slayt 3]
Hata Yapmaktan Korkmayın
Hatalar öğrenmenin en güçlü basamağıdır.

[Slayt 4]
Yeni İcatlar Tasarlayın
Eski eşyaları dönüştürün.

[Slayt 5 - Kapanış & CTA]
📌 Bu akşam sofrada denemek için kaydet!`;

  const stubs = {
    '@/lib/server/cliproxy-text': {
      completeText: async (system, prompt) => {
        capturedSystem = system;
        capturedPrompt = prompt;
        return { content: mockRefinedOutput };
      },
    },
    '@/lib/server/hermes-canva-task': {
      CANVA_CONTENT_TYPES: {
        instagram_carousel: {
          packageType: 'carousel',
          category: 'carousel',
          minSlides: 3,
          maxSlides: 10,
          defaultSlides: 5,
          label: 'Instagram Carousel',
        },
      },
    },
  };

  const code = fs.readFileSync(new URL('../src/lib/server/canva-prompt-refiner.ts', import.meta.url), 'utf8');
  const transpiled = ts.transpile(code, {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
    esModuleInterop: true,
  });

  const moduleObj = { exports: {} };
  const mockRequire = (id) => {
    if (id === 'server-only') return {};
    if (stubs[id]) return stubs[id];
    return require(id);
  };

  const fn = new Function('require', 'module', 'exports', transpiled);
  fn(mockRequire, moduleObj, moduleObj.exports);

  const { refineCanvaPrompt } = moduleObj.exports;

  const result = await refineCanvaPrompt({
    prompt: 'Çocuklara girişimcilik zihniyeti kazandırma',
    contentType: 'instagram_carousel',
    slideCount: 5,
  });

  assert.equal(result.slideCount, 5);
  assert.equal(result.refinedPrompt, mockRefinedOutput);
  assert.equal(result.characterCount, mockRefinedOutput.length);
  assert.ok(capturedSystem.includes('Carousel (Çoklu Slayt)'));
  assert.ok(capturedSystem.includes('Tam olarak 5 slayt'));
  assert.equal(capturedPrompt, 'Çocuklara girişimcilik zihniyeti kazandırma');
});
