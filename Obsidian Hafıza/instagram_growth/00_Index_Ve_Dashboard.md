---
title: "Instagram STEM & Kids AI Büyüme ve Gelir Ekosistemi Dashboard"
tags: [instagram, growth, stem, kids-ai, dashboard, dataview]
date_created: 2026-10-23
author: Atölye Hanem Strateji Motoru
score_matrix: "Kaydetme %35 + Paylaşım %30 + Kolaylık %20 + Kanca %15"
---

# 🚀 STEM & Kids AI Instagram Büyüme ve Gelir Stratejisi Dashboard

Bu bilgi mimarisi, **Atölye Hanem** (`@atolye.hanem`) markasının çocuklara yönelik kodlama, yapay zeka, robotik ve STEM nişinde organik olarak büyümesi, veli ve öğretmen güvenini kazanması ve kârlı bir eğitim/ürün ekosistemine dönüşmesi için tasarlanmış kapsamlı strateji ve içerik kütüphanesidir.

Tüm içerikler **0–100 Skorlama Matrisi**, **Hedef Persona (Veli vs. Öğretmen)** ve **Ticari Dönüşüm (Monetization Fit)** etiketleriyle donatılmıştır.

---

## 🧭 Kütüphane Dizin Haritası

- [[00_Benchmarking/60_Hesap_Detayli_Analizi|00. Benchmarking: 60 Rakip ve Örnek Hesap İncelemesi (30 TR + 30 Global)]]
- [[00_Monetization/TR_Kanitlanmis_Gelir_Ve_Yan_Is_Modelleri|00. Gelir Modelleri: Türkiye Pazarında Kanıtlanmış 5 Monetization Sütunu]]
- [[01_Strateji/100_Buyume_Stratejileri_Puanli|01. Strateji: 100 Puanlı Organik Büyüme ve Algoritma Taktiği]]
- [[02_Icerik_Fikirleri/100_Viral_Icerik_Fikri_Puanli|02. İçerik Fikirleri: 100 Viral Reels, Karosel ve İnfografik Fikri]]
- [[03_Post_Konulari/100_Kaydetme_Odakli_Konu_Puanli|03. Post Konuları: 100 Kaydetme Odaklı Ebeveyn & Öğretmen Rehberi]]
- [[04_Kaynaklar/100_Stem_Kaynagi_Ve_Araci_Puanli|04. Kaynaklar: 100 Doğrulanmış STEM, Kodlama ve Çocuk AI Aracı]]
- [[05_Video_Kesitleri/100_Broll_Ve_Video_Kesit_Fikri_Puanli|05. B-Roll & Görseller: 100 Hipnotik Video Kesit ve Kanca Fikri]]
- [[06_Stratejik_Eslesmeler/100_Stratejiye_Ozel_Pilot_Uygulama|06. Uygulama: 100 Stratejiye Özel Birebir Pilot Eylem Senaryosu]]

---

## 📊 Skorlama Matrisi Formülü
Tüm girdiler (Stratejiler, Fikirler, Konular, Araçlar, B-Roll'lar) için formül:
$$\text{Skor} = (\text{Kaydetme} \times 0.35) + (\text{Paylaşım} \times 0.30) + (\text{Uygulanabilirlik} \times 0.20) + (\text{Kanca Gücü} \times 0.15)$$

- **Kaydetme Potansiyeli (%35):** Ebeveynin veya öğretmenin “Bunu kesinlikle arşivlemeliyim” deme gücü.
- **Paylaşılabilirlik / Viralite (%30):** Veli WhatsApp gruplarına, okul zümrelerine veya eşe iletilme isteği.
- **Uygulanabilirlik & Kolaylık (%20):** Evde veya sınıfta sıradan bir veli/öğrenci tarafından düşük maliyetle hayata geçirilebilme derecesi.
- **Algoritmik Kanca Gücü (%15):** İlk 3 saniyede izletme ve tutma (stop-rate) gücü.

---

## 🎯 Entegre Stratejik Katmanlar (Özel Geliştirmeler)
1. **İkili Kitle Huni Kurgusu (Persona):**
   - `target_persona:: Veli` ➔ Ekran bağımlılığı endişesi, hafta sonu ev etkinliği, çocuk zekası geliştirme.
   - `target_persona:: Ogretmen` ➔ TÜBİTAK 4006 proje fikirleri, sınıf içi STEM atölyesi, fen şenliği deneyleri.
2. **Ticari Dönüşüm Potansiyeli (Monetization):**
   - `monetization_fit:: Yuksek | Orta | Dusuk`
   - `monetization_type:: Dijital Urun | Atolye Kaydi | Fiziki Kit | Topluluk | Marka Isbirligi`

---

## ⚡ Obsidian Dataview Dinamik Sorgu Şablonları

Obsidian'da **Dataview** eklentisi kurulu olduğunda aşağıdaki bloklar kütüphaneyi canlı bir yönetim paneline dönüştürür:

### 1. En Yüksek Puanlı 20 Viral İçerik Fikri (Skor 90+)
```dataview
TABLE score AS "Skor", target_persona AS "Persona", format AS "Format", monetization_fit AS "Gelir Potansiyeli"
FROM "instagram_growth/02_Icerik_Fikirleri"
WHERE score >= 90
SORT score DESC
LIMIT 20
```

### 2. Öğretmen & Okul Odaklı En Yüksek Kaydetme Potansiyelli Konular
```dataview
TABLE score AS "Skor", format AS "Format", cta_keyword AS "DM Tetikleyici"
FROM "instagram_growth/03_Post_Konulari"
WHERE target_persona = "Ogretmen" OR target_persona = "Veli & Ogretmen"
SORT score DESC
LIMIT 15
```

### 3. Doğrudan Gelir Getiren (Yüksek Monetization Fit) Pilot Uygulamalar
```dataview
TABLE score AS "Skor", monetization_type AS "Gelir Türü", strategy_ref AS "Strateji #"
FROM "instagram_growth/06_Stratejik_Eslesmeler"
WHERE monetization_fit = "Yuksek"
SORT score DESC
LIMIT 15
```

---
*Son Güncelleme: 23 Ekim 2026 | Hazırlayan: Atölye Hanem Autonomous Growth Marketer Engine*
