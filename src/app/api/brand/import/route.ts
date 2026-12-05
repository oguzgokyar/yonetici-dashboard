import { getDatabase } from "@/lib/server/database";
import { decryptSecret } from "@/lib/server/secrets";
import { normalizeBrandConcept } from "@/lib/brand-concept";
import {
  cleanHtml,
  discoverContactUrls,
  extractMetadata,
  parseBrandJson,
  safeWebsite,
} from "@/lib/server/brand-import-utils";

export const runtime = "nodejs";

type ProviderRow = { base_url: string; encrypted_api_key: string; text_model: string };

const FETCH_HEADERS = {
  "User-Agent": "Mozilla/5.0 (compatible; YoneticiBrandImporter/1.0)",
  Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
};

async function pickBestModel(baseUrl: string, apiKey: string): Promise<string> {
  try {
    const modelsResponse = await fetch(`${baseUrl}/models`, {
      headers: { Authorization: `Bearer ${apiKey}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!modelsResponse.ok) return "";
    const modelsBody = (await modelsResponse.json()) as { data?: { id?: string }[] };
    const ids = modelsBody.data?.map((item) => item.id).filter((id): id is string => Boolean(id)) || [];
    return (
      ids.find((id) => id === "gpt-4.1") ||
      ids.find((id) => /gemini.*flash|gemini.*pro|claude.*sonnet|gpt-4/i.test(id)) ||
      ids[0] ||
      ""
    );
  } catch {
    return "";
  }
}

async function requestBrandAnalysis(baseUrl: string, apiKey: string, model: string, prompt: string) {
  const aiResponse = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model,
      temperature: 0.2,
      max_tokens: 2500,
      messages: [
        { role: "system", content: "Sen bir marka araştırma uzmanısın. Yanıtın yalnızca geçerli JSON olmalı." },
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(60_000),
  });

  const rawText = await aiResponse.text();
  let aiBody: { choices?: { message?: { content?: string } }[]; error?: { message?: string } } = {};
  try {
    aiBody = JSON.parse(rawText);
  } catch {
    // Non-JSON upstream error body
  }

  return { ok: aiResponse.ok, status: aiResponse.status, aiBody, rawText };
}

export async function POST(request: Request) {
  let input: { website?: string; mode?: "full" | "logo-only" };
  try {
    input = (await request.json()) as { website?: string; mode?: "full" | "logo-only" };
  } catch {
    return Response.json({ ok: false, message: "Geçersiz istek gövdesi." }, { status: 400 });
  }

  if (!input.website?.trim()) {
    return Response.json({ ok: false, message: "Önce web sitesi adresini girin." }, { status: 400 });
  }

  let website: URL;
  try {
    website = safeWebsite(input.website.trim());
  } catch {
    return Response.json({ ok: false, message: "Geçerli ve herkese açık bir web sitesi adresi girin." }, { status: 400 });
  }

  try {
    const siteResponse = await fetch(website, {
      headers: FETCH_HEADERS,
      redirect: "follow",
      signal: AbortSignal.timeout(15_000),
    });
    if (!siteResponse.ok) {
      return Response.json({ ok: false, message: `Web sitesi ${siteResponse.status} yanıtı verdi.` }, { status: 502 });
    }

    const finalUrl = siteResponse.url ? new URL(siteResponse.url) : website;
    const html = (await siteResponse.text()).slice(0, 750_000);
    const meta = extractMetadata(html, finalUrl);

    if (input.mode === "logo-only") {
      if (!meta.logo) {
        return Response.json(
          { ok: false, message: "Siteden logo tespit edilemedi. Lütfen manuel dosya yükleyin veya URL girin." },
          { status: 422 }
        );
      }
      return Response.json({ ok: true, brand: { logo: meta.logo }, source: finalUrl.toString() });
    }

    const provider = getDatabase()
      .prepare("SELECT base_url, encrypted_api_key, text_model FROM ai_provider_configs WHERE provider = 'cliproxy' AND enabled = 1")
      .get() as ProviderRow | undefined;
    if (!provider?.base_url || !provider.encrypted_api_key) {
      return Response.json(
        { ok: false, message: "Önce Sistem Ayarları'ndan CliProxyAPI bağlantısını kaydedin." },
        { status: 409 }
      );
    }

    let content = cleanHtml(html);
    if (!content) {
      return Response.json({ ok: false, message: "Web sitesinden okunabilir içerik alınamadı." }, { status: 422 });
    }

    if (!content.includes("@")) {
      const contactUrls = discoverContactUrls(html, finalUrl);
      if (contactUrls.length > 0) {
        try {
          const contactRes = await fetch(contactUrls[0], {
            headers: FETCH_HEADERS,
            redirect: "follow",
            signal: AbortSignal.timeout(6_000),
          });
          if (contactRes.ok) {
            const contactText = cleanHtml((await contactRes.text()).slice(0, 250_000), 6000);
            if (contactText) {
              content = `${content}\n\nİletişim sayfası (${contactUrls[0]}):\n${contactText}`.slice(0, 26000);
            }
          }
        } catch {
          // Best-effort; ignore subpage fetch errors
        }
      }
    }

    const apiKey = decryptSecret(provider.encrypted_api_key);
    const baseUrl = provider.base_url.replace(/\/+$/, "");
    let model = provider.text_model?.trim() || "";
    if (!model) {
      model = await pickBestModel(baseUrl, apiKey);
    }
    if (!model) {
      return Response.json({ ok: false, message: "Analiz için kullanılabilecek metin modeli bulunamadı." }, { status: 422 });
    }

    const prompt = `Aşağıdaki web sitesi içeriğini incele; marka bilgilerini çıkar ve aynı anda kısa bir marka konsepti belirle. Yalnızca içerikte açıkça bulunan bilgileri kullan, iletişim bilgisi veya iddia uydurma. Görsel dil için tasarım, sektör ve kullanılan anlatımdan makul çıkarım yapabilirsin. Türkçe ve kısa yaz. Sadece geçerli JSON döndür.\n\nJSON yapısı: {"brandName":"","phone":"","email":"","address":"","industry":"","description":"","audience":"","tone":"","primaryColor":"#RRGGBB","secondaryColor":"#RRGGBB","defaultCta":"","brandConcept":{"summary":"tek paragraf kısa konsept","personality":"3-5 sıfat","visualStyle":"kısa tasarım dili","photographyStyle":"kısa fotoğraf yaklaşımı","primaryColor":"#RRGGBB","secondaryColor":"#RRGGBB","accentColor":"#RRGGBB"}}. Bulamadığın marka bilgi alanını boş string yap.\n\nSayfa başlığı: ${meta.title}\nMeta açıklaması: ${meta.description}\nURL: ${finalUrl.toString()}\n\nİçerik:\n${content}`;

    let aiAttempt = await requestBrandAnalysis(baseUrl, apiKey, model, prompt);
    if (!aiAttempt.ok) {
      const fallbackModel = await pickBestModel(baseUrl, apiKey);
      if (fallbackModel && fallbackModel !== model) {
        model = fallbackModel;
        aiAttempt = await requestBrandAnalysis(baseUrl, apiKey, model, prompt);
      }
    }

    if (!aiAttempt.ok) {
      const detail = aiAttempt.aiBody.error?.message || aiAttempt.rawText.slice(0, 160) || `HTTP ${aiAttempt.status}`;
      return Response.json(
        { ok: false, message: `AI analizi tamamlanamadı (${detail}).` },
        { status: 502 }
      );
    }

    const result = parseBrandJson(aiAttempt.aiBody.choices?.[0]?.message?.content || "");
    if (meta.logo) result.logo = meta.logo;
    result.brandConcept = normalizeBrandConcept({
      ...result.brandConcept,
      primaryColor: result.brandConcept?.primaryColor || result.primaryColor,
      secondaryColor: result.brandConcept?.secondaryColor || result.secondaryColor,
      updatedAt: new Date().toISOString(),
    });
    return Response.json({ ok: true, brand: result, model, source: finalUrl.toString() });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    const detail = error instanceof Error ? error.message : "Bilinmeyen hata";
    return Response.json(
      { ok: false, message: timedOut ? "Web sitesi veya AI servisi zaman aşımına uğradı." : `Marka bilgileri alınırken bir hata oluştu: ${detail}` },
      { status: 502 }
    );
  }
}
