import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import ts from '../node_modules/typescript/lib/typescript.js';
const native = createRequire(import.meta.url);
export function loader(stubs = {}) {
  const cache = new Map();
  function load(file) {
    file = path.resolve(file);
    if (cache.has(file)) return cache.get(file);
    const exports = {}; cache.set(file, exports);
    const output = ts.transpile(fs.readFileSync(file, 'utf8'), { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX });
    new Function('require', 'exports', output)((name) => {
      if (name in stubs) return stubs[name];
      if (name.startsWith('.') && ('@/' + path.relative(path.resolve('src'), path.resolve(path.dirname(file), name)).replace(/\.ts$/, '')) in stubs) return stubs['@/' + path.relative(path.resolve('src'), path.resolve(path.dirname(file), name)).replace(/\.ts$/, '')];
      if (name === 'server-only') return {};
      if (name.startsWith('@/')) return load(path.resolve('src', name.slice(2)) + '.ts');
      if (name.startsWith('.')) return load(path.resolve(path.dirname(file), name).replace(/\.ts$/, '') + '.ts');
      return native(name);
    }, exports);
    return exports;
  }
  return load;
}
export const request = { platforms: ['instagram'], objective: 'Nitelikli topluluk', capacity: { postsPerWeek: 2, hoursPerWeek: 3 }, idempotencyKey: 'fixture-key' };
export const result = (platform = 'instagram') => ({ objective: 'Nitelikli topluluk', diagnosis: 'Analytics yok; uzman hipotezi', missingData: ['Analytics'], evidence: [], recommendations: [{ title: 'Ürün sürecini anlat', rationale: 'Personanın güven ihtiyacı', steps: ['Süreci çek', 'Soru sor'], effort: 'low', impactHypothesis: 'Güven artabilir', evidenceIds: [], experimentIds:['e1'], kpiIds:['k1'], contentEligible: true, format: platform === 'youtube' ? 'shorts' : platform === 'tiktok' ? 'video' : 'reels' }], contentMix: [{ format: platform === 'youtube' ? 'shorts' : platform === 'tiktok' ? 'video' : 'reels', postsPerWeek: 2, purpose: 'Keşif' }], weeklyCadence: 'Haftada iki içerik', first7Days: ['İlk çekim'], experiments: [{ id:'e1', title: 'Kanca deneyi', hypothesis: 'Sorulu açılış izlemeyi artırabilir', steps: ['İki kanca karşılaştır'], metric: 'Tamamlama oranı', periodDays: 30, contentEligible: true, format: platform === 'youtube' ? 'shorts' : platform === 'tiktok' ? 'video' : 'reels' }], kpis: [{ id:'k1', name: 'Tamamlama', definition: 'Tam izleme / başlangıç', baseline: null, target: 'İlk haftaya göre iyileşme', targetType: 'proposed', periodDays: 30 }], constraints: ['Kapasite sınırı'] });
