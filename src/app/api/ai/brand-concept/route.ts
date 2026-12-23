import { BrandConcept, normalizeBrandConcept } from "@/lib/brand-concept";
import { lockedPaletteInstruction, lockedPaletteOverrides } from "@/lib/brand-logo-policy";
import { conceptSurfaceInstruction, preserveSurfaceFields, resolveEffectiveSurface } from "@/lib/brand-logo-surface";
import { loadMedia, type MediaInput } from "@/lib/server/cliproxy-creative";
import { ensureLogoSurfaceSample } from "@/lib/server/logo-surface";
import { completeText, parseJsonResponse } from "@/lib/server/cliproxy-text";
import { getDatabase } from "@/lib/server/database";

export const runtime = "nodejs";
type ProjectRow = { brand_json: string; brand_concept_json: string };

function project(projectId: string) {
  return getDatabase().prepare("SELECT brand_json, brand_concept_json FROM projects WHERE id = ?").get(projectId) as ProjectRow | undefined;
}

export async function GET(request: Request) {
  const projectId = new URL(request.url).searchParams.get("projectId");
  if (!projectId) return Response.json({ ok: false, message: "Proje gerekli." }, { status: 400 });
  const row = project(projectId);
  if (!row) return Response.json({ ok: false, message: "Proje bulunamadı." }, { status: 404 });
  const concept = normalizeBrandConcept(JSON.parse(row.brand_concept_json || "{}"));
  const sample = await refreshLogoSurfaceSample(projectId, row, concept);
  return Response.json({ ok: true, concept: normalizeBrandConcept({ ...concept, logoSurfaceSample: sample }) });
}

/** Resmî logonun zemin ölçümünü günceller (logo değiştiyse) ve yalnız bu alanı kaydeder. */
async function refreshLogoSurfaceSample(projectId: string, row: ProjectRow, concept: BrandConcept) {
  const brand = JSON.parse(row.brand_json || "{}") as Record<string, string>;
  const { sample, changed } = await ensureLogoSurfaceSample(brand.logo, concept.logoSurfaceSample, loadMedia);
  if (changed) {
    const raw = JSON.parse(row.brand_concept_json || "{}") as Record<string, unknown>;
    if (sample) raw.logoSurfaceSample = sample;
    else delete raw.logoSurfaceSample;
    getDatabase().prepare("UPDATE projects SET brand_concept_json = ? WHERE id = ?").run(JSON.stringify(raw), projectId);
  }
  return sample;
}

export async function POST(request: Request) {
  const input = await request.json() as {
    projectId?: string;
    direction?: { vibe?: string; targetAudience?: string; focus?: string };
    mode?: "single" | "alternatives";
  };
  if (!input.projectId) return Response.json({ ok: false, message: "Proje gerekli." }, { status: 400 });
  const row = project(input.projectId);
  if (!row) return Response.json({ ok: false, message: "Proje bulunamadı." }, { status: 404 });
  const brand = JSON.parse(row.brand_json) as Record<string, string>;
  const existingConcept = normalizeBrandConcept(JSON.parse(row.brand_concept_json || "{}"));
  const logoPolicy = existingConcept.logoPolicy || "keep";
  const { sample: logoSurfaceSample } = await ensureLogoSurfaceSample(brand.logo, existingConcept.logoSurfaceSample, loadMedia);
  const effectiveSurface = resolveEffectiveSurface(existingConcept.logoSurface, logoSurfaceSample);
  const lockedColors = lockedPaletteOverrides(logoPolicy, existingConcept, brand, effectiveSurface);
  const lockText = [lockedPaletteInstruction(lockedColors), conceptSurfaceInstruction(effectiveSurface, logoSurfaceSample)]
    .filter(Boolean)
    .join("\n");
  const surfaceFields = { logoSurface: existingConcept.logoSurface, logoSurfaceSample };
  const warnings: string[] = [];

  try {
    const systemPrompt = `Sen Agency Agents Swarm içerisindeki kıdemli Brand Guardian (Marka Koruyucusu ve Tasarım Direktörü) uzmanısın.
Görevin: Sosyal medya ve medya üretimlerinde tutarlı, birbirinden kopuk olmayan, markanın kimliğini yansıtan katı bir marka görsel kimlik sözleşmesi oluşturmaktır. Yalnızca geçerli JSON döndür.`;

    const isAlternatives = input.mode === "alternatives";
    const directionContext = input.direction ? `
KULLANICI YÖNLENDİRMESİ / TERCİHLERİ:
- Tasarım Hissi & Atmosfer: ${input.direction.vibe || "Aydınlık, ferah ve güvenilir"}
- Hedef Kitle Vurgusu: ${input.direction.targetAudience || brand.audience || "Aileler ve çocuklar"}
- Öne Çıkarılacak Alan: ${input.direction.focus || brand.industry || "STEM ve üretim"}
` : "";

    const userPrompt = isAlternatives ? `Bu marka için birbiriyle yarışan 2 FARKLI, yüksek kaliteli marka stili ve tasarım sistemi konsepti oluştur.
Marka: ${brand.brandName || "Belirtilmedi"}
Sektör: ${brand.industry || "Belirtilmedi"}
Açıklama: ${brand.description || "Belirtilmedi"}
${directionContext}
${lockText}

JSON Şeması:
{
  "alternatives": [
    {
      "summary": "1. Konsept özeti (Aydınlık, net ve özgün tasarım sözleşmesi)",
      "personality": "3-5 marka karakter sıfatı",
      "visualStyle": "Görsel tasarım dili, dokular, kompozisyon kuralları (aydınlık zemin)",
      "photographyStyle": "Işık, mekan, insan ve malzeme kuralları",
      "typographyStyle": "Başlık için güçlü sans-serif + gövde için temiz font",
      "layoutGuidelines": "%60 zemin, %30 yapı, %10 marka vurgu rengi dağılım kuralı",
      "groundColor": "#RRGGBB (Ferah zemin rengi, örn: #FDFBF7)",
      "primaryColor": "#RRGGBB (Ana kimlik ve aksiyon rengi)",
      "secondaryColor": "#RRGGBB (Yapı ve metin rengi)",
      "accentColor": "#RRGGBB (Canlı vurgu rengi)"
    },
    {
      "summary": "2. Konsept özeti (Farklı bir renk ve kompozisyon yaklaşımı)",
      "personality": "3-5 marka karakter sıfatı",
      "visualStyle": "Görsel tasarım dili ve dokular",
      "photographyStyle": "Işık ve mekan kuralları",
      "typographyStyle": "Başlık ve gövde kuralı",
      "layoutGuidelines": "Yerleşim ve renk dengesi",
      "groundColor": "#RRGGBB",
      "primaryColor": "#RRGGBB",
      "secondaryColor": "#RRGGBB",
      "accentColor": "#RRGGBB"
    }
  ]
}` : `Bu marka için tüm sosyal medya, Canva karosel ve video üretimlerinde uygulanacak kurumsal marka stili sözleşmesini oluştur.
Marka: ${brand.brandName || "Belirtilmedi"}
Sektör: ${brand.industry || "Belirtilmedi"}
Açıklama: ${brand.description || "Belirtilmedi"}
Hedef kitle: ${brand.audience || "Belirtilmedi"}
Ton: ${brand.tone || "Belirtilmedi"}
Mevcut renkler: ${brand.primaryColor || ""} ${brand.secondaryColor || ""}
${directionContext}
${lockText}

JSON Şeması:
{
  "summary": "Tek paragrafta markayı özetleyen güçlü görsel konsept ve tasarım sözleşmesi",
  "personality": "3-5 ayırt edici marka karakter sıfatı",
  "visualStyle": "Net görsel tasarım dili, dokular, kompozisyon kuralları",
  "photographyStyle": "Sahne ışığı, gerçekçi atölye/çalışma anı, derinlik kuralları",
  "typographyStyle": "Başlık için kalın ve net font ailesi + gövde için temiz sans-serif font kuralı",
  "layoutGuidelines": "%60 zemin, %30 yapı, %10 marka vurgu rengi dağılım kuralı ve kenar boşlukları",
  "sampleVisualPrompt": "Bu marka stilini ve atmosferini mükemmel temsil eden, yüksek kaliteli, tek kare konsept anahtar görsel (key visual) promptu",
  "groundColor": "#RRGGBB (Zemin rengi, örn: #FDFBF7)",
  "primaryColor": "#RRGGBB (Ana kimlik rengi)",
  "secondaryColor": "#RRGGBB (Yapı ve gövde rengi)",
  "accentColor": "#RRGGBB (Dikkat çekici canlı vurgu rengi)"
}`;

    const { content, model } = await completeText(systemPrompt, userPrompt, { temperature: 0.35, maxTokens: 1600 });

    if (isAlternatives) {
      const parsedAlt = parseJsonResponse<{ alternatives?: Partial<BrandConcept>[] }>(content);
      const alternatives = (parsedAlt.alternatives || []).slice(0, 2).map((item) => normalizeBrandConcept({
        ...item,
        ...lockedColors,
        logoPolicy,
        ...surfaceFields,
        updatedAt: new Date().toISOString(),
      }));
      return Response.json({ ok: true, alternatives, model });
    }

    const parsed = parseJsonResponse<Partial<BrandConcept>>(content);
    Object.assign(parsed, lockedColors);

    let sampleVisualUrl = parsed.sampleVisualUrl || "";
    if (parsed.sampleVisualPrompt) {
      try {
        const { getDatabase } = await import("@/lib/server/database");
        const { decryptSecret } = await import("@/lib/server/secrets");
        const { renderCreative, loadMedia } = await import("@/lib/server/cliproxy-creative");
        const path = await import("node:path");
        const fs = await import("node:fs");
        const crypto = await import("node:crypto");
        const sharp = (await import("sharp")).default;

        type ProviderDbRow = { base_url: string; encrypted_api_key: string; image_model: string };
        const provider = getDatabase().prepare("SELECT base_url, encrypted_api_key, image_model FROM ai_provider_configs WHERE provider = 'cliproxy' AND enabled = 1").get() as ProviderDbRow | undefined;
        if (provider?.base_url && provider?.encrypted_api_key) {
          const apiKey = decryptSecret(provider.encrypted_api_key);
          const baseUrl = provider.base_url.replace(/\/+$/, "");
          const imgModel = provider.image_model || "gemini-3.1-flash-image";

          const boardReferences: MediaInput[] = [];
          if (logoPolicy !== "regenerate" && brand.logo) {
            const logoMedia = await loadMedia(brand.logo);
            if (logoMedia) boardReferences.push(logoMedia);
            else warnings.push("Resmî logo stil panosuna eklenemedi (logo dosyası okunamadı).");
          }

          const current = await renderCreative({
            baseUrl,
            apiKey,
            model: imgModel,
            prompt: `Brand design system and visual style guideline sheet for '${brand.brandName || "Atölye"}'. A clean graphic design poster layout on a ${effectiveSurface} background showing: color swatches (${parsed.groundColor || "#FAFAFA"}, ${parsed.primaryColor}, ${parsed.secondaryColor}, ${parsed.accentColor}), modern bold typography hierarchy sample, UI design components, minimal icons, and visual texture inspiration. Graphic design presentation, brand identity board, clean editorial layout, crisp vector aesthetics.${effectiveSurface === "dark" ? " The board is a dark-mode identity: dark ground, light typography; keep the logo light-on-dark." : ""}${boardReferences.length ? " The attached image is the official brand logo: show it once, unchanged, in the top-left header of the board. Do NOT redraw, recolor or re-letter it; derive the board's mood from it." : ""}`,
            ratio: "1:1",
            references: boardReferences.length ? boardReferences : undefined,
          });

          if (current?.bytes) {
            const assetDir = path.join(process.cwd(), ".data", "assets");
            fs.mkdirSync(assetDir, { recursive: true });
            const assetId = crypto.randomUUID();
            const bytes = await sharp(current.bytes).png().toBuffer();
            fs.writeFileSync(path.join(assetDir, `${assetId}.png`), bytes);
            fs.writeFileSync(path.join(assetDir, `${assetId}.json`), JSON.stringify({ mimeType: "image/png", extension: "png" }));
            sampleVisualUrl = `/api/assets/${assetId}`;
          }
        }
      } catch (renderErr) {
        console.warn("[Brand Concept] Sample visual render skipped:", renderErr);
        warnings.push("Stil panosu görseli üretilemedi; metin konsepti kaydedildi.");
      }
    }

    const concept = normalizeBrandConcept({
      ...parsed,
      ...lockedColors,
      logoPolicy,
      ...surfaceFields,
      sampleVisualUrl: sampleVisualUrl || undefined,
      updatedAt: new Date().toISOString(),
    });

    getDatabase().prepare("UPDATE projects SET brand_concept_json = ? WHERE id = ?").run(JSON.stringify(concept), input.projectId);
    return Response.json({ ok: true, concept, model, warnings });
  } catch (error) {
    return Response.json({ ok: false, message: error instanceof Error ? error.message : "Marka konsepti oluşturulamadı." }, { status: 502 });
  }
}

export async function PUT(request: Request) {
  const input = await request.json() as { projectId?: string; concept?: Partial<BrandConcept> };
  if (!input.projectId || !input.concept) return Response.json({ ok: false, message: "Proje ve konsept gerekli." }, { status: 400 });
  const row = project(input.projectId);
  if (!row) return Response.json({ ok: false, message: "Proje bulunamadı." }, { status: 404 });
  const existing = normalizeBrandConcept(JSON.parse(row.brand_concept_json || "{}"));
  const freshSample = await refreshLogoSurfaceSample(input.projectId, row, existing);
  const concept = normalizeBrandConcept({
    ...(preserveSurfaceFields(input.concept as Record<string, unknown>, { ...existing, logoSurfaceSample: freshSample }) as Partial<BrandConcept>),
    updatedAt: new Date().toISOString(),
  });
  getDatabase().prepare("UPDATE projects SET brand_concept_json = ? WHERE id = ?").run(JSON.stringify(concept), input.projectId);
  return Response.json({ ok: true, concept });
}
