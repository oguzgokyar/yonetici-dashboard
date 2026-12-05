# Platform Büyümesi — MVP doğrulama ve sınırlar

## Akış
- Strateji Kokpiti → Platform Büyümesi. Kanallar kaydedilmiş marka kanalları ve bağlı hesaplardan türetilir.
- POST growth, kaydedilmiş marka snapshot'ı ile kalıcı iş açar; HTTP 202 döner. Medya kuyruğundan bağımsız, tek iş/tek platform concurrency.
- Her platform ayrı mevcut completeText çağrısı kullanır. `specialist_prompt` gerçek otonom Hermes delegasyonu değildir. İki completion/platform sınırı (hata veya schema repair), restart claim sınırı üç.
- Lease 90 saniye, heartbeat 20 saniye; health recovery Docker'ın mevcut 30 saniyelik healthcheck girişine bağlıdır. Eski owner ve cancelled run yazamaz. Platform başarılı çıktıları hemen kaydedilir; restart tekrar üretmez.
- Kaynak eşleşmesi platform+rakip+native URL ile sınırlı; scraper read-only ve fallback yok. Container compose scraper volume mount etmediğinden o ortamda degraded context beklenir. `GROWTH_SCRAPER_DB_PATH` mevcut erişilebilir dosya için opsiyonel override'dır; yeni servis kurulmaz.
- Baseline null, hedef proposed. Hash timestamp yerine anlamsal girdilerden. Eski başarı silinmez; değişen marka bağlamı stale görünür.
- Fikir üret → server kaydedilmiş öneri ve marka snapshot'ından native taslak → ayrı Panoya ekle. Preview ve add kaynak bazında idempotent; otomatik yayın/medya üretimi yok.

## Güvenlik sınırı
Repo içinde uygulama genelinde auth middleware/proxy veya proje kullanıcı sahipliği guard'ı bulunmadı. Docker compose erişim kimlik doğrulamasını tanımlamıyor. Yeni route'lar proje varlığını ve tüm run/strategy/recommendation kaynaklarının aynı projeye ait olduğunu doğrular; bu kullanıcı bazlı yetkilendirme değildir. Deployment reverse-proxy erişim koruması burada doğrulanmadı; üretime açmadan ayrıca doğrulanmalı. Kapsam dışı yeni auth sistemi eklenmedi.

## Gerçek doğrulama
- Node testleri izole `:memory:` SQLite ve stub completion kullanır; canlı DB/provider çağrısı yok.
- 20 fixture offline sözleşme/eval girdisidir, canlı model kalitesi veya prompt injection dayanıklılığı ölçümü değildir. Partial/restart ayrı worker davranış testinde.
- Hedefli lint, tsc ve git diff --check başarılı.
- Repo genel lint: 98 problem (49 error / 49 warning), mevcut eski dosyalarda. Log: `/opt/data/cache/scratch/growth-repo-lint.log`.
- Production webpack build kaynak kopyasında, 768 MB Node heap ve nice 15 ile çalıştırıldı; repo next-env ve canlı DB etkilenmedi. Log: `/opt/data/cache/scratch/growth-build.log`. Repo config build type-check'i kapatıyor; bağımsız tsc çalıştırıldı.
- Gerçek Chromium'da izole gerçek React panel fixture'ı: 1280/390 px, overflow yok, mount POST sıfır, explicit submit bir, queued görünür, JS hata yok. Harness: `/opt/data/cache/scratch/growth-browser/`. Tam uygulama/live hesap UI smoke testi yapılmadı.

## Kalan doğrulama
Canlı model kalite rubric'i (marka özgüllüğü, platform ayrışması, kapasite, ölçülebilirlik, kanıt dürüstlüğü, uygulanabilirlik), üretim auth/proxy koruması, container scraper erişimi ve gerçek uygulamadaki başarılı sonuç kartları ayrıca gözden geçirilmeli. Commit/push/deploy yapılmadı.
