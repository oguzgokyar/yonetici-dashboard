import {
  BRIEF_FIELDS,
  DOCUMENT_FIELDS,
  type BrandDocumentProvenance,
} from './strategy-brand-brief';

export const MAX_BRAND_DESCRIPTION_CHARS = 20000;

export type SiteSource = {
  url: string;
  title: string;
  fetchedAt: string;
};

export type BrandDescriptionSource =
  | 'none'
  | 'legacy'
  | 'manual'
  | 'ai_generated'
  | 'ai_edited';

export type BrandDescriptionRunMode = 'ensure' | 'refresh';

export type BrandDescriptionRunStatus =
  | 'queued'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

export type BrandDescriptionWorkspace = {
  description: string;
  revision: number;
  source: BrandDescriptionSource;
  provenance: BrandDocumentProvenance | null;
  sources: SiteSource[];
  warnings: string[];
  strategyStale: boolean;
  activeRun: {
    id: string;
    mode: BrandDescriptionRunMode;
    status: 'queued' | 'running';
  } | null;
  latestRun: {
    id: string;
    status: 'completed' | 'failed' | 'cancelled';
    error: string | null;
  } | null;
};

export function validateDescription(value: unknown): string {
  if (typeof value !== 'string') {
    throw new Error('Marka açıklaması metin olmalıdır');
  }
  const text = value.trim();
  if (text.length > MAX_BRAND_DESCRIPTION_CHARS) {
    throw new Error(`Marka açıklaması en fazla ${MAX_BRAND_DESCRIPTION_CHARS} karakter`);
  }
  return text;
}

export function extractLegacyDescriptionText(legacy: unknown): string | null {
  if (!legacy || typeof legacy !== 'object' || Array.isArray(legacy)) {
    return null;
  }
  const value = legacy as {
    brief?: Record<string, unknown>;
    document?: Record<string, unknown>;
  };
  const lines: string[] = [];
  for (const [key, label] of BRIEF_FIELDS) {
    const text = value.brief?.[key];
    if (typeof text === 'string' && text.trim()) {
      lines.push(`${label}:\n${text.trim()}`);
    }
  }
  for (const [key, label] of DOCUMENT_FIELDS) {
    const text = value.document?.[key];
    if (typeof text === 'string' && text.trim()) {
      lines.push(`${label}\n${text.trim()}`);
    }
  }
  if (!lines.length) return null;
  return validateDescription(lines.join('\n\n'));
}

export function resolveDescription(
  current: string | null,
  legacy: unknown,
  fallback: string,
): string {
  if (current !== null) return validateDescription(current);
  const legacyText = extractLegacyDescriptionText(legacy);
  if (legacyText !== null) return legacyText;
  return validateDescription(fallback || '');
}
