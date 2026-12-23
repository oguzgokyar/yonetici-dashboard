import type { LogoPolicy } from "@/lib/brand-logo-policy";
import { normalizeLogoPolicy } from "@/lib/brand-logo-policy";
import type { LogoSurface, LogoSurfaceSample } from "@/lib/brand-logo-surface";
import { normalizeLogoSurface, normalizeLogoSurfaceSample } from "@/lib/brand-logo-surface";

export type BrandConcept = {
  summary: string;
  personality: string;
  visualStyle: string;
  photographyStyle: string;
  typographyStyle?: string;
  layoutGuidelines?: string;
  sampleVisualUrl?: string;
  sampleVisualPrompt?: string;
  groundColor?: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  logoPolicy?: LogoPolicy;
  /** Logo zemini: auto (resmî logodan ölçülür) / dark / light. */
  logoSurface?: LogoSurface;
  /** Resmî logodan ölçülen zemin/ön plan (önbellek). */
  logoSurfaceSample?: LogoSurfaceSample;
  updatedAt: string;
};

export const emptyBrandConcept: BrandConcept = {
  summary: "",
  personality: "",
  visualStyle: "",
  photographyStyle: "",
  typographyStyle: "Başlık: Montserrat / Poppins (Bold/Black), Gövde: Inter / Plus Jakarta Sans (Regular/Medium)",
  layoutGuidelines: "%60 Ferah zemin, %30 Koyu tipografik yapı, %10 Marka vurgu rengi (60-30-10 Kuralı). 120px güvenli marjin.",
  sampleVisualUrl: "",
  sampleVisualPrompt: "",
  groundColor: "#FDFBF7",
  primaryColor: "#6d5dfc",
  secondaryColor: "#171826",
  accentColor: "#ffffff",
  logoPolicy: "keep",
  logoSurface: "auto",
  updatedAt: "",
};

// AI çıktıları bazen metin alanlarını dizi/nesne olarak döndürür (ör. personality: ["Güvenilir", "Modern"]).
// Arayüz ve prompt'lar bu alanları string kabul ettiği için her zaman string'e indirgenir.
function toConceptText(value: unknown, fallback: string | undefined): string | undefined {
  if (value === undefined || value === null) return fallback;
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => toConceptText(item, "") ?? "")
      .map((item) => item.trim())
      .filter(Boolean)
      .join(", ");
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (typeof value === "object") {
    return Object.values(value as Record<string, unknown>)
      .map((item) => toConceptText(item, "") ?? "")
      .map((item) => item.trim())
      .filter(Boolean)
      .join(", ");
  }
  return fallback;
}

export function normalizeBrandConcept(value?: Partial<BrandConcept> | null): BrandConcept {
  const source = (value && typeof value === "object" ? value : {}) as Record<string, unknown>;
  const merged = { ...emptyBrandConcept, ...source } as Record<string, unknown>;
  for (const key of Object.keys(emptyBrandConcept) as Array<keyof BrandConcept>) {
    if (key === "logoSurface") continue;
    merged[key] = toConceptText(source[key], emptyBrandConcept[key] as string | undefined);
  }
  merged.logoPolicy = normalizeLogoPolicy(source.logoPolicy);
  merged.logoSurface = normalizeLogoSurface(source.logoSurface);
  const sample = normalizeLogoSurfaceSample(source.logoSurfaceSample);
  if (sample) merged.logoSurfaceSample = sample;
  else delete merged.logoSurfaceSample;
  return merged as BrandConcept;
}

export function brandConceptInstruction(concept: Partial<BrandConcept> | null | undefined) {
  if (!concept?.summary) return "Marka konsepti henüz tanımlı değil; marka bilgilerine uygun, temiz ve güvenilir bir görsel dil kullan.";
  return [
    `Marka konsepti: ${concept.summary}`,
    concept.personality && `Marka karakteri: ${concept.personality}`,
    concept.visualStyle && `Görsel dil: ${concept.visualStyle}`,
    concept.photographyStyle && `Fotoğraf yaklaşımı: ${concept.photographyStyle}`,
    concept.typographyStyle && `Tipografi kuralı: ${concept.typographyStyle}`,
    concept.layoutGuidelines && `Yerleşim ve renk dengesi: ${concept.layoutGuidelines}`,
    `Renk sistemi: ${concept.groundColor ? `zemin ${concept.groundColor}, ` : ""}${concept.primaryColor || "belirtilmedi"}, ${concept.secondaryColor || "belirtilmedi"}, vurgu ${concept.accentColor || "belirtilmedi"}`,
    concept.logoPolicy && concept.logoPolicy !== "regenerate" && `Logo kuralı: Resmî marka logosu verildiğinde yeniden çizilmez; harfleri, biçimi ve renkleri değiştirilmez.`,
    concept.sampleVisualUrl && `Referans anahtar stil panosu mevcuttur; renk, aydınlatma ve atmosfer bütünlüğünü bu stile sadık tut.`,
  ].filter(Boolean).join("\n");
}
