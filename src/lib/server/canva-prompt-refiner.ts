import 'server-only';

import { completeText } from '@/lib/server/cliproxy-text';
import { CANVA_CONTENT_TYPES, type CanvaContentType } from '@/lib/server/hermes-canva-task';

export interface RefineCanvaPromptInput {
  prompt: string;
  contentType: CanvaContentType;
  slideCount: number;
  style?: string;
  brandConcept?: string;
}

export interface RefineCanvaPromptResult {
  refinedPrompt: string;
  originalPrompt: string;
  slideCount: number;
  characterCount: number;
}

export async function refineCanvaPrompt(
  input: RefineCanvaPromptInput
): Promise<RefineCanvaPromptResult> {
  const rawPrompt = (input.prompt || '').trim();
  if (!rawPrompt) {
    throw new Error('İyileştirilecek bir prompt metni bulunamadı.');
  }

  const meta = CANVA_CONTENT_TYPES[input.contentType] || CANVA_CONTENT_TYPES.instagram_carousel;
  const isCarousel = meta.packageType === 'carousel';
  const isVideo = meta.category === 'video';
  const slideCount = isCarousel
    ? Math.max(meta.minSlides, Math.min(meta.maxSlides, Number(input.slideCount) || meta.defaultSlides))
    : isVideo
    ? Math.max(2, Math.min(10, Number(input.slideCount) || meta.defaultSlides))
    : 1;

  let formatGuidance = '';
  if (isCarousel) {
    formatGuidance = `HEDEF FORMAT: Carousel (Çoklu Slayt)
- Hedef Slayt Sayısı: Tam olarak ${slideCount} slayt üretilmelidir.
- [Slayt 1 - Kapak]: Tek bir net ve vurucu kanca + ana başlık + yönlendirme ("👉 Kaydırın")
- [Slayt 2 .. ${slideCount - 1}]: Slayt Başlığı (Tek satır, kalın, maks 4-6 kelime) + Açıklama/Madde İmleri (mobilde tek bakışta okunan, 1-2 kısa net cümle, maks 20 kelime)
- [Slayt ${slideCount} - Kapanış & CTA]: Kısa özet veya rutin önerisi + net eylem çağrısı (📌 Kaydet | 💬 Yorum yap)`;
  } else if (isVideo) {
    formatGuidance = `HEDEF FORMAT: Video (Reels / TikTok / Video Akışı)
- Sahne Sayısı: Tam olarak ${slideCount} sahne üretilmelidir.
- [Sahne 1 - Kanca]: İlk 3 saniyede izleyiciyi durduracak güçlü kanca metni ve görsel aksiyon.
- [Sahne 2 .. ${slideCount - 1}]: Sahne başlığı ve kısa, akıcı seslendirme/alt yazı cümlesi.
- [Sahne ${slideCount} - Kapanış & CTA]: Güçlü eylem çağrısı (Takip et / Kaydet / Yorum yap).`;
  } else {
    formatGuidance = `HEDEF FORMAT: Tekil Görsel (${meta.label})
- Tek sayfalık, güçlü bir odak noktası olan görsel düzen.
- Ana Başlık (Maks 5-7 kelime, yüksek kontrast)
- Alt Başlık / Değer Vaadi (1 kısa cümle)
- Vurgu Noktaları (Varsa 2-3 kısa hap madde)
- Alt Eylem Çağrısı (CTA)`;
  }

  const systemPrompt = `Sen uzman bir Sosyal Medya İçerik Mimarı ve Canva Kreatif Direktörüsün.
Görevin: Kullanıcının girdiği ham konuyu veya içerik stratejisi kütüphanesinden gelen fikir metnini, Canva AI'nın slaytlara kusursuz oturtabileceği, taşma veya karmaşa yaratmayan, yüksek kaliteli bir kreatif briefe dönüştürmektir.

${formatGuidance}

DÖNÜŞTÜRME VE DÜZENLEME KURALLARI:
1. GİRİŞ TÜRÜ TESPİTİ VE DÜZELTME:
   - Eğer metin "Başlık:", "Kanca:", "Konu & İçerik Özeti:", "Akış ve Slayt Planı:", "Acı Noktası:", "Neden?" gibi kavramsal strateji formatındaysa:
     * Felsefi dolguları, strateji jargonu ifadelerini ve genel kavramsal anlatımları ayıkla.
     * Slayt planındaki fikirleri doğrudan slaytta görünecek net başlıklara ve kısa vurucu cümlelere dönüştür.
     * Sayısal çelişkileri gider (örn: başlıkta 5 soru denip akışta 2 soru yazılmışsa, eksik soruları tamamla veya başlığı hedef slayt sayısına (${slideCount}) tam olarak uyarla).
     * Slayt sayısını hedef slayt sayısına (${slideCount}) BİREBİR eşitle.
   - Eğer metin kısa veya ham bir konu ise (örn: "Çocuklara girişimcilik"):
     * Bu konuyu ${slideCount} slaytlık/sahnelik akıcı, problem-çözüm odaklı ve viral bir akışa genişlet.

2. KESİN SINIRLAR (ÇOK ÖNEMLİ):
   - UZUNLUK LİMİTİ: Çıktı MUTLAKA 600 ile 1200 karakter arasında olmalıdır. ASLA 1600 karakteri aşamaz.
   - TEKNİK BİLGİ YASAKTIR: Format boyutları (1080x1350), piksel ölçüleri, HEX renk kodları (#FFF), font isimleri (Inter, Roboto vb.) veya Canva AI talimatları ("arka planı açık yap", "kutu ekle") YAZMA. Bu teknik ayarlar sistem tarafından arka planda otomatik eklenmektedir.
   - SADECE ÇIKTI: Ön açıklama, "İşte iyileştirilmiş prompt:", sohbet veya kapanış cümlesi kurma. Sadece doğrudan prompt metnini ver.`;

  const { content } = await completeText(systemPrompt, rawPrompt, {
    temperature: 0.4,
    maxTokens: 1200,
  });

  const refined = content.trim();

  return {
    refinedPrompt: refined,
    originalPrompt: rawPrompt,
    slideCount,
    characterCount: refined.length,
  };
}
