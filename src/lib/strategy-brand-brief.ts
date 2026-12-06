export const BRIEF_FIELDS = [
  ['offering', 'Ürün / Hizmet'],
  ['audience', 'Hedef Kitle ve Karar Verici'],
  ['transformation', 'Problem ve Hedeflenen Dönüşüm'],
  ['differentiation', 'Farklılaşma'],
  ['valuesAndBoundaries', 'Değerler ve Sınırlar'],
  ['vision', 'Gelecek Vizyonu'],
] as const;

export const DOCUMENT_FIELDS = [
  ['valueProposition', '1. Marka Değer Vaadi'],
  ['nicheAndPositioning', '2. Stratejik Niş ve Konumlandırma'],
  ['brandDna', '3. Marka DNA’sı'],
  ['contentPillars', '4. Temel İçerik Sütunları'],
  ['slogans', '5. Slogan ve Motto'],
] as const;

export type BrandBrief = Record<(typeof BRIEF_FIELDS)[number][0], string>;
export type BrandDocument = Record<(typeof DOCUMENT_FIELDS)[number][0], string>;

export type BrandSpecialistProvenance = {
  slug: string;
  name: string;
  source: string;
  fingerprint: string;
};

export type BrandDocumentProvenance = {
  engineMode: 'specialist_prompt';
  model: string;
  generatedAt: string;
  specialists: BrandSpecialistProvenance[];
};

export type BrandDocumentSource = 'none' | 'manual' | 'ai_generated' | 'ai_edited';
export type BrandWorkspaceDocumentStatus = 'draft' | 'approved' | 'needs_review';

export type BrandBriefState = {
  schemaVersion: 1;
  brief: BrandBrief;
  document: BrandDocument;
  approvedDocument: BrandDocument | null;
  approvedSourceKey: string;
  provenance: BrandDocumentProvenance | null;
  documentSource: BrandDocumentSource;
  generatedDocumentHash: string;
};

export type BrandWorkspacePayload = {
  mode: 'legacy' | 'structured';
  state: BrandBriefState;
  revision: number;
  documentStatus: BrandWorkspaceDocumentStatus;
  strategyStale: boolean;
};

function fields<T extends string>(keys: readonly T[], input: unknown): Record<T, string> {
  if (input !== undefined && (input === null || typeof input !== 'object' || Array.isArray(input))) {
    throw new Error('Alanlar nesne olmalıdır');
  }
  const value = (input || {}) as Record<string, unknown>;
  return Object.fromEntries(
    keys.map((key) => {
      const item = value[key] ?? '';
      if (typeof item !== 'string') throw new Error(`${key}: string gereklidir`);
      return [key, item.trim()];
    }),
  ) as Record<T, string>;
}

export function hasDocumentContent(doc: BrandDocument): boolean {
  return DOCUMENT_FIELDS.some(([key]) => doc[key].trim().length > 0);
}

export function normalizeProvenance(input: unknown): BrandDocumentProvenance | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  const raw = input as Record<string, unknown>;
  if (raw.engineMode !== 'specialist_prompt') return null;
  if (typeof raw.model !== 'string' || !raw.model.trim()) return null;
  if (typeof raw.generatedAt !== 'string' || !raw.generatedAt.trim()) return null;
  if (!Array.isArray(raw.specialists) || raw.specialists.length === 0) return null;

  const specialists: BrandSpecialistProvenance[] = [];
  for (const item of raw.specialists) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const s = item as Record<string, unknown>;
    if (
      typeof s.slug !== 'string' || !s.slug.trim() ||
      typeof s.name !== 'string' || !s.name.trim() ||
      typeof s.source !== 'string' || !s.source.trim() ||
      typeof s.fingerprint !== 'string' || !s.fingerprint.trim()
    ) {
      return null;
    }
    specialists.push({
      slug: s.slug.trim(),
      name: s.name.trim(),
      source: s.source.trim(),
      fingerprint: s.fingerprint.trim(),
    });
  }

  return {
    engineMode: 'specialist_prompt',
    model: raw.model.trim(),
    generatedAt: raw.generatedAt.trim(),
    specialists,
  };
}

export function normalizeState(input: unknown = undefined): BrandBriefState {
  if (input !== undefined && (input === null || typeof input !== 'object' || Array.isArray(input))) {
    throw new Error('Geçersiz belge durumu');
  }
  const value = (input || {}) as Record<string, unknown>;
  const brief = fields(BRIEF_FIELDS.map(([key]) => key), value.brief);
  const document = fields(DOCUMENT_FIELDS.map(([key]) => key), value.document);
  const approvedDocument = value.approvedDocument
    ? fields(DOCUMENT_FIELDS.map(([key]) => key), value.approvedDocument)
    : null;
  const approvedSourceKey = typeof value.approvedSourceKey === 'string' ? value.approvedSourceKey : '';
  const hasDoc = hasDocumentContent(document);
  const provenance = hasDoc ? normalizeProvenance(value.provenance) : null;
  const generatedDocumentHash =
    provenance && typeof value.generatedDocumentHash === 'string' ? value.generatedDocumentHash : '';

  let documentSource: BrandDocumentSource;
  if (!hasDoc) {
    documentSource = 'none';
  } else if (provenance) {
    documentSource = value.documentSource === 'ai_edited' ? 'ai_edited' : 'ai_generated';
  } else {
    documentSource = 'manual';
  }

  return {
    schemaVersion: 1,
    brief,
    document,
    approvedDocument,
    approvedSourceKey,
    provenance,
    documentSource,
    generatedDocumentHash,
  };
}

export function validateState(state: BrandBriefState): void {
  for (const [key] of BRIEF_FIELDS) {
    if (typeof state.brief[key] !== 'string' || state.brief[key].length > 2000) {
      throw new Error(`${key}: en fazla 2000 karakter`);
    }
  }
  for (const [key] of DOCUMENT_FIELDS) {
    if (typeof state.document[key] !== 'string' || state.document[key].length > 3000) {
      throw new Error(`${key}: en fazla 3000 karakter`);
    }
  }
  if (formatBrandContext(state).length > 20000) {
    throw new Error('Birleşik marka bağlamı en fazla 20000 karakter');
  }
}

export function sourceKey(brandName: string, state: BrandBriefState): string {
  return JSON.stringify([
    brandName.trim(),
    BRIEF_FIELDS.map(([key]) => state.brief[key]),
    DOCUMENT_FIELDS.map(([key]) => state.document[key]),
  ]);
}

export function documentStatus(brandName: string, state: BrandBriefState): BrandWorkspaceDocumentStatus {
  if (!state.approvedDocument) return 'draft';
  return state.approvedSourceKey === sourceKey(brandName, state) ? 'approved' : 'needs_review';
}

export function approveState(brandName: string, state: BrandBriefState): BrandBriefState {
  validateState(state);
  if (!brandName.trim()) throw new Error('Marka adı zorunludur');
  if (['offering', 'audience', 'transformation'].some((key) => !state.brief[key as keyof BrandBrief])) {
    throw new Error('Ürün, hedef kitle ve dönüşüm zorunludur');
  }
  if (DOCUMENT_FIELDS.some(([key]) => !state.document[key])) {
    throw new Error('Belge bölümleri eksiksiz olmalıdır');
  }
  return {
    ...state,
    approvedDocument: { ...state.document },
    approvedSourceKey: sourceKey(brandName, state),
  };
}

export function formatBrandContext(state: BrandBriefState): string {
  return [
    ...BRIEF_FIELDS.map(([key, label]) => `${label}:\n${state.brief[key] || 'Belirtilmedi'}`),
    ...DOCUMENT_FIELDS.map(([key, label]) => `${label}:\n${state.document[key] || 'Belirtilmedi'}`),
  ].join('\n\n');
}

export function prefillState(brand: Record<string, unknown>, legacyDescription = ''): BrandBriefState {
  const str = (key: string) => (typeof brand[key] === 'string' ? (brand[key] as string).trim() : '');
  return normalizeState({
    brief: {
      offering: legacyDescription.trim() || str('description') || str('concept'),
      audience: str('audience'),
      valuesAndBoundaries: str('tone') ? `İletişim tonu: ${str('tone')}` : '',
    },
  });
}
