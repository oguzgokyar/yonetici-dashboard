import 'server-only';
import type { DatabaseSync } from 'node:sqlite';
import {
  extractLegacyDescriptionText,
  validateDescription,
} from '@/lib/brand-description';
import {
  MAX_SITE_TEXT_CHARS,
  type SiteReadPage,
  type SiteReadResult,
} from './brand-site-reader';

export type BrandDescriptionContext = {
  brandName: string;
  profile: {
    source: 'project_profile';
    website: string;
    industry: string;
    description: string;
    audience: string;
    tone: string;
    defaultCta: string;
  };
  concept: {
    source: 'brand_concept';
    summary: string;
    personality: string;
  };
  userDirection: string;
  userDirectionSource:
    | 'brand_description'
    | 'legacy_brief'
    | 'strategy_description'
    | 'none';
  socialChannels: string[];
  competitors: string[];
};

export type ProjectContextRow = {
  id: string;
  name?: string | null;
  brand_json?: string | null;
  brand_concept_json?: string | null;
};

export type StrategyContextRow = {
  brand_name?: string | null;
  brand_description?: string | null;
  social_channels_json?: string | null;
  competitors_json?: string | null;
};

function parseJsonObjectStrict(raw: string | null | undefined, label: string): Record<string, unknown> {
  if (raw === null || raw === undefined || raw.trim() === '') return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${label} JSON verisi bozuk`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`${label} JSON verisi bozuk`);
  }
  return parsed as Record<string, unknown>;
}

function parseJsonStringArrayStrict(raw: string | null | undefined, label: string): string[] {
  if (raw === null || raw === undefined || raw.trim() === '') return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${label} JSON verisi bozuk`);
  }
  if (!Array.isArray(parsed)) {
    throw new Error(`${label} JSON dizisi bozuk`);
  }
  return parsed
    .map((item) => {
      if (typeof item !== 'string') {
        throw new Error(`${label} öğeleri metin olmalıdır`);
      }
      return item.trim();
    })
    .filter(Boolean);
}

function strField(obj: Record<string, unknown>, key: string): string {
  const val = obj[key];
  return typeof val === 'string' ? val.trim() : '';
}

function tableExists(db: DatabaseSync, tableName: string): boolean {
  return Boolean(
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
      .get(tableName),
  );
}

const DEFAULT_SOCIAL_CHANNELS = ['Instagram', 'TikTok', 'YouTube'] as const;

export function buildBrandDescriptionContext(
  project: ProjectContextRow | null | undefined,
  strategy: StrategyContextRow | null | undefined,
  oldBrief: unknown,
  currentDescription: string | null,
): BrandDescriptionContext {
  if (!project) {
    throw new Error('404 Proje bulunamadı');
  }

  const brandProfile = parseJsonObjectStrict(project.brand_json, 'brand_json');
  const brandConcept = parseJsonObjectStrict(project.brand_concept_json, 'brand_concept_json');

  const socialChannels = strategy
    ? parseJsonStringArrayStrict(strategy.social_channels_json, 'social_channels_json')
    : [...DEFAULT_SOCIAL_CHANNELS];
  const competitors = parseJsonStringArrayStrict(
    strategy?.competitors_json,
    'competitors_json',
  );

  let userDirection = '';
  let userDirectionSource: BrandDescriptionContext['userDirectionSource'] = 'none';

  if (currentDescription !== null) {
    userDirection = validateDescription(currentDescription);
    userDirectionSource = userDirection ? 'brand_description' : 'none';
  } else {
    const legacyText = extractLegacyDescriptionText(oldBrief);
    if (legacyText !== null) {
      userDirection = legacyText;
      userDirectionSource = 'legacy_brief';
    } else if (typeof strategy?.brand_description === 'string' && strategy.brand_description.trim()) {
      userDirection = validateDescription(strategy.brand_description);
      userDirectionSource = 'strategy_description';
    }
  }

  const brandName =
    (typeof strategy?.brand_name === 'string' && strategy.brand_name.trim()) ||
    (typeof project.name === 'string' && project.name.trim()) ||
    '';

  return {
    brandName,
    profile: {
      source: 'project_profile',
      website: strField(brandProfile, 'website'),
      industry: strField(brandProfile, 'industry'),
      description: strField(brandProfile, 'description'),
      audience: strField(brandProfile, 'audience'),
      tone: strField(brandProfile, 'tone'),
      defaultCta: strField(brandProfile, 'defaultCta'),
    },
    concept: {
      source: 'brand_concept',
      summary: strField(brandConcept, 'summary'),
      personality: strField(brandConcept, 'personality'),
    },
    userDirection,
    userDirectionSource,
    socialChannels,
    competitors,
  };
}

export function readBrandDescriptionContext(
  db: DatabaseSync,
  projectId: string,
): BrandDescriptionContext {
  const project = db
    .prepare('SELECT * FROM projects WHERE id = ?')
    .get(projectId) as ProjectContextRow | undefined;

  if (!project) {
    throw new Error('404 Proje bulunamadı');
  }

  const strategy = tableExists(db, 'project_brand_strategies')
    ? (db
        .prepare(
          'SELECT brand_name, brand_description, social_channels_json, competitors_json FROM project_brand_strategies WHERE project_id = ?',
        )
        .get(projectId) as StrategyContextRow | undefined)
    : undefined;

  let currentDescription: string | null = null;
  if (tableExists(db, 'project_brand_descriptions')) {
    const row = db
      .prepare('SELECT description FROM project_brand_descriptions WHERE project_id = ?')
      .get(projectId) as { description: string } | undefined;
    if (row) {
      currentDescription = row.description;
    }
  }

  let oldBrief: unknown = null;
  if (tableExists(db, 'project_brand_briefs')) {
    const row = db
      .prepare('SELECT state_json FROM project_brand_briefs WHERE project_id = ?')
      .get(projectId) as { state_json: string } | undefined;
    if (row) {
      try {
        oldBrief = JSON.parse(row.state_json);
      } catch {
        throw new Error('Kayıtlı eski marka brifi JSON verisi bozuk');
      }
    }
  }

  return buildBrandDescriptionContext(project, strategy, oldBrief, currentDescription);
}

export function capSiteReadResult(
  siteResult: SiteReadResult | null | undefined,
  maxChars = MAX_SITE_TEXT_CHARS,
): SiteReadResult {
  if (!siteResult) return { pages: [], warnings: [] };
  let remaining = Math.max(0, maxChars);
  const pages: SiteReadPage[] = [];
  for (const page of siteResult.pages ?? []) {
    if (remaining <= 0) break;
    const text = (typeof page.text === 'string' ? page.text : '').slice(0, remaining);
    remaining -= text.length;
    pages.push({
      url: page.url,
      title: page.title || '',
      text,
      fetchedAt: page.fetchedAt,
    });
  }
  return {
    pages,
    warnings: [...(siteResult.warnings ?? [])],
  };
}

export function hasSufficientBrandContext(
  context: BrandDescriptionContext,
  siteResult?: SiteReadResult | null,
): boolean {
  const hasSiteText = Boolean(
    siteResult?.pages?.some((page) => typeof page.text === 'string' && page.text.trim().length > 0),
  );
  if (hasSiteText) return true;
  if (context.userDirection.trim().length > 0) return true;
  if (
    context.profile.description.trim().length > 0 ||
    context.profile.industry.trim().length > 0 ||
    context.profile.audience.trim().length > 0 ||
    context.concept.summary.trim().length > 0 ||
    context.concept.personality.trim().length > 0
  ) {
    return true;
  }
  return false;
}
