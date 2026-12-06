import 'server-only';
import { createHash } from 'node:crypto';
import { BRAND_SPECIALIST_SOURCES } from './brand-specialist-sources';

export type BrandSpecialist = {
  slug: string;
  name: string;
  source: string;
  instructions: string;
  fingerprint: string;
};
const required = ['business-strategist', 'brand-guardian', 'social-media-research'];

export function validateBrandSpecialists(sources: readonly { slug: string; name?: string; source?: string; instructions: string }[]): BrandSpecialist[] {
  if (sources.length !== required.length) throw new Error('Marka belgesi için gerekli uzman yönergeleri yüklenemedi.');
  return required.map(slug => {
    const source = sources.find(item => item.slug === slug);
    if (!source?.name || !source.source || !source.instructions?.trim()) {
      throw new Error(`Gerekli uzman yönergesi yüklenemedi: ${slug}`);
    }
    return { ...source, name: source.name, source: source.source,
      fingerprint: createHash('sha256').update(source.instructions).digest('hex') };
  });
}

export function loadBrandSpecialists(): BrandSpecialist[] {
  return validateBrandSpecialists(BRAND_SPECIALIST_SOURCES);
}
