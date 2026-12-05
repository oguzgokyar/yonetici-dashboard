"use client";

import { useEffect, useState } from "react";
import { Bot, Check, CircleAlert, Eye, EyeOff, KeyRound, LoaderCircle, Network, RefreshCw, Save, Share2, ShieldCheck, Sparkles, Send } from "lucide-react";

type Provider = { id: string; name: string; description: string; color: string; baseUrl: string; textModel: string; imageModel: string };
type StoredProvider = { provider: string; enabled: boolean; baseUrl: string; hasApiKey: boolean; maskedKey: string; textModel: string; imageModel: string; visionModel: string; editModel: string; priority: number };
type PostizState = { enabled: boolean; baseUrl: string; hasApiKey: boolean; maskedKey: string };
type OpenPostState = { enabled: boolean; baseUrl: string; hasApiKey: boolean; maskedKey: string; defaultWorkspaceId?: string };
type TelegramState = { configured: boolean; source: string; chatId: string; threadId: string; hasApiKey: boolean; maskedToken: string };

const providers: Provider[] = [
  { id: "cliproxy", name: "CliProxyAPI", description: "Prompt, görsel ve video isteklerini özel dağıtım servisiniz üzerinden yönetin.", color: "#725cff", baseUrl: "", textModel: "", imageModel: "" },
  { id: "openai", name: "OpenAI", description: "Prompt geliştirme ve GPT Image modelleri için doğrudan bağlantı.", color: "#111827", baseUrl: "https://api.openai.com/v1", textModel: "", imageModel: "" },
  { id: "gemini", name: "Gemini", description: "Gemini TTS (Seslendirme), metin ve görsel üretim modellerini doğrudan Google API ile kullanın.", color: "#3b82f6", baseUrl: "https://generativelanguage.googleapis.com", textModel: "gemini-2.5-flash-preview-tts", imageModel: "" },
  { id: "openpost", name: "OpenPost", description: "Hafif, çok markalı sosyal medya yayınlama, doğrudan medya yükleme ve zamanlama motoru.", color: "#f97316", baseUrl: "https://sm.atolyehanem.com", textModel: "", imageModel: "" },
  { id: "postiz", name: "Postiz", description: "Instagram, Reels, Hikâye ve çoklu kanal zamanlama motoru (Eski Altyapı).", color: "#612bd3", baseUrl: "http://postiz.43.131.47.253.sslip.io", textModel: "", imageModel: "" },
  { id: "telegram", name: "Telegram Bot", description: "Üretilen medyaları doğrudan Telegram kanalınıza veya hesabınıza aktarın.", color: "#0284c7", baseUrl: "https://api.telegram.org", textModel: "", imageModel: "" },
];

export function AiProviders() {
  const [active, setActive] = useState("cliproxy");
  const [enabled, setEnabled] = useState<Record<string, boolean>>({ cliproxy: true, openai: false, gemini: false, openpost: true, postiz: false, telegram: true });
  const [keys, setKeys] = useState<Record<string, string>>({});
  const [visible, setVisible] = useState(false);
  const [saved, setSaved] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string; models?: string[] } | null>(null);
  const provider = providers.find((item) => item.id === active)!;
  const [baseUrls, setBaseUrls] = useState<Record<string, string>>(Object.fromEntries(providers.map((item) => [item.id, item.baseUrl])));
  const [stored, setStored] = useState<Record<string, StoredProvider>>({});
  const [openPostConfig, setOpenPostConfig] = useState<OpenPostState>({ enabled: true, baseUrl: "https://sm.atolyehanem.com", hasApiKey: false, maskedKey: "", defaultWorkspaceId: "" });
  const [postizConfig, setPostizConfig] = useState<PostizState>({ enabled: false, baseUrl: "http://postiz.43.131.47.253.sslip.io", hasApiKey: false, maskedKey: "" });
  const [telegramConfig, setTelegramConfig] = useState<TelegramState>({ configured: false, source: "none", chatId: "", threadId: "", hasApiKey: false, maskedToken: "" });
  const [tgChatId, setTgChatId] = useState("");
  const [tgThreadId, setTgThreadId] = useState("");
  const [textModels, setTextModels] = useState<Record<string, string>>({});
  const [imageModels, setImageModels] = useState<Record<string, string>>({});
  const [visionModels, setVisionModels] = useState<Record<string, string>>({});
  const [editModels, setEditModels] = useState<Record<string, string>>({});
  const [availableModels, setAvailableModels] = useState<Record<string, string[]>>({});
  const [loadingModels, setLoadingModels] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);

  async function refreshModels(providerId: string, overrideBaseUrl?: string, overrideApiKey?: string) {
    if (!["cliproxy", "openai", "gemini"].includes(providerId)) return;
    setLoadingModels((current) => ({ ...current, [providerId]: true }));
    try {
      const response = await fetch("/api/ai/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider: providerId,
          baseUrl: overrideBaseUrl ?? baseUrls[providerId],
          apiKey: (overrideApiKey ?? keys[providerId])?.trim() || undefined,
        }),
      });
      const res = (await response.json()) as { ok?: boolean; models?: string[]; message?: string };
      if (res.ok && Array.isArray(res.models)) {
        setAvailableModels((current) => ({ ...current, [providerId]: res.models! }));
      }
    } catch {
      // Ignore silent background model refresh errors
    } finally {
      setLoadingModels((current) => ({ ...current, [providerId]: false }));
    }
  }

  useEffect(() => {
    // 1. Fetch AI Providers
    fetch("/api/ai/providers")
      .then((response) => response.json())
      .then((rows: StoredProvider[]) => {
        if (!Array.isArray(rows)) return;
        setStored(Object.fromEntries(rows.map((row) => [row.provider, row])));
        setEnabled((current) => ({ ...current, ...Object.fromEntries(rows.map((row) => [row.provider, row.enabled])) }));
        setBaseUrls((current) => ({ ...current, ...Object.fromEntries(rows.map((row) => [row.provider, row.baseUrl])) }));
        setTextModels(Object.fromEntries(rows.map((row) => [row.provider, row.textModel])));
        setImageModels(Object.fromEntries(rows.map((row) => [row.provider, row.imageModel])));
        setVisionModels(Object.fromEntries(rows.map((row) => [row.provider, row.visionModel])));
        setEditModels(Object.fromEntries(rows.map((row) => [row.provider, row.editModel])));
        for (const row of rows) {
          if (["cliproxy", "openai", "gemini"].includes(row.provider) && row.hasApiKey && row.baseUrl) {
            void refreshModels(row.provider, row.baseUrl);
          }
        }
      })
      .catch(() => undefined);

    // 2. Fetch OpenPost Config
    fetch("/api/settings/openpost")
      .then((response) => response.json())
      .then((data: OpenPostState) => {
        if (!data) return;
        setOpenPostConfig(data);
        setEnabled((current) => ({ ...current, openpost: data.enabled }));
        if (data.baseUrl) {
          setBaseUrls((current) => ({ ...current, openpost: data.baseUrl }));
        }
      })
      .catch(() => undefined);

    // 3. Fetch Postiz Config
    fetch("/api/settings/postiz")
      .then((response) => response.json())
      .then((data: PostizState) => {
        if (!data) return;
        setPostizConfig(data);
        setEnabled((current) => ({ ...current, postiz: data.enabled }));
        if (data.baseUrl) {
          setBaseUrls((current) => ({ ...current, postiz: data.baseUrl }));
        }
      })
      .catch(() => undefined);

    // 4. Fetch Telegram Config
    fetch("/api/settings/telegram")
      .then((response) => response.json())
      .then((data: TelegramState) => {
        if (!data) return;
        setTelegramConfig(data);
        if (data.chatId) setTgChatId(data.chatId);
        if (data.threadId) setTgThreadId(data.threadId);
      })
      .catch(() => undefined);
  }, []);

  async function save() {
    setSaving(true);
    setSaved(false);
    try {
      if (active === "telegram") {
        const response = await fetch("/api/settings/telegram", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            enabled: enabled.telegram,
            botToken: keys.telegram?.trim() || undefined,
            chatId: tgChatId.trim(),
            threadId: tgThreadId.trim(),
          }),
        });
        if (!response.ok) throw new Error("telegram save failed");
        setSaved(true);
        setTelegramConfig((prev) => ({
          ...prev,
          configured: true,
          chatId: tgChatId.trim(),
          threadId: tgThreadId.trim(),
          hasApiKey: Boolean(keys.telegram?.trim() || prev.hasApiKey),
        }));
        setKeys((current) => ({ ...current, telegram: "" }));
      } else if (active === "openpost") {
        const response = await fetch("/api/settings/openpost", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            enabled: enabled.openpost,
            baseUrl: baseUrls.openpost,
            apiKey: keys.openpost?.trim() || undefined,
            defaultWorkspaceId: openPostConfig.defaultWorkspaceId || undefined,
          }),
        });
        if (!response.ok) throw new Error("openpost save failed");
        const result = (await response.json()) as OpenPostState;
        setOpenPostConfig(result);
        setKeys((current) => ({ ...current, openpost: "" }));
        setSaved(true);
      } else if (active === "postiz") {
        const response = await fetch("/api/settings/postiz", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            enabled: enabled.postiz,
            baseUrl: baseUrls.postiz,
            apiKey: keys.postiz || undefined,
          }),
        });
        if (!response.ok) throw new Error("postiz save failed");
        const result = (await response.json()) as PostizState;
        setPostizConfig(result);
        setKeys((current) => ({ ...current, postiz: "" }));
        setSaved(true);
      } else {
        const response = await fetch("/api/ai/providers", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: active,
            enabled: enabled[active],
            baseUrl: baseUrls[active],
            apiKey: keys[active] || undefined,
            textModel: textModels[active] || "",
            imageModel: imageModels[active] || "",
            visionModel: visionModels[active] || "",
            editModel: editModels[active] || "",
            priority: providers.findIndex((item) => item.id === active),
          }),
        });
        if (!response.ok) throw new Error("save failed");
        setStored((current) => ({
          ...current,
          [active]: {
            provider: active,
            enabled: enabled[active],
            baseUrl: baseUrls[active],
            hasApiKey: Boolean(keys[active]?.trim() || current[active]?.hasApiKey),
            maskedKey: current[active]?.maskedKey || "Güvenle kaydedildi",
            textModel: textModels[active] || "",
            imageModel: imageModels[active] || "",
            visionModel: visionModels[active] || "",
            editModel: editModels[active] || "",
            priority: providers.findIndex((item) => item.id === active),
          },
        }));
        setKeys((current) => ({ ...current, [active]: "" }));
        setSaved(true);
      }
    } catch {
      setTestResult({ ok: false, message: "Yapılandırma kaydedilemedi." });
    } finally {
      setSaving(false);
    }
  }

  async function testConnection() {
    setTesting(true);
    setTestResult(null);
    try {
      if (active === "telegram") {
        const response = await fetch("/api/settings/telegram", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "test",
            botToken: keys.telegram?.trim() || undefined,
            chatId: tgChatId.trim() || undefined,
            threadId: tgThreadId.trim() || undefined,
          }),
        });
        const res = await response.json();
        setTestResult(res);
      } else if (active === "openpost") {
        const response = await fetch("/api/settings/openpost/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            baseUrl: baseUrls.openpost,
            apiKey: keys.openpost?.trim() || undefined,
          }),
        });
        const res = await response.json();
        setTestResult(res);
      } else if (active === "postiz") {
        const response = await fetch("/api/settings/postiz/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            baseUrl: baseUrls.postiz,
            apiKey: keys.postiz || undefined,
          }),
        });
        const res = await response.json();
        setTestResult(res);
      } else {
        const response = await fetch("/api/ai/test", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            provider: active,
            baseUrl: baseUrls[active],
            apiKey: keys[active] || undefined,
          }),
        });
        const res = (await response.json()) as { ok: boolean; message: string; models?: string[] };
        setTestResult(res);
        if (res.ok && Array.isArray(res.models)) {
          setAvailableModels((current) => ({ ...current, [active]: res.models! }));
        }
      }
    } catch {
      setTestResult({ ok: false, message: "Test isteği tamamlanamadı." });
    } finally {
      setTesting(false);
    }
  }

  const isOpenPost = active === "openpost";
  const isPostiz = active === "postiz";
  const isTelegram = active === "telegram";
  const hasKey = isTelegram
    ? telegramConfig.hasApiKey
    : isOpenPost
    ? openPostConfig.hasApiKey
    : isPostiz
    ? postizConfig.hasApiKey
    : stored[active]?.hasApiKey;
  const maskedKeyDisplay = isTelegram
    ? telegramConfig.maskedToken
    : isOpenPost
    ? openPostConfig.maskedKey
    : isPostiz
    ? postizConfig.maskedKey
    : stored[active]?.maskedKey;

  return (
    <div className="provider-settings">
      <aside className="provider-sidebar">
        <div>
          <span>AYARLAR</span>
          <h2>API Yönetimi</h2>
          <p>AI ve sosyal medya dağıtım servislerini yönetin.</p>
        </div>
        <nav>
          {providers.map((item) => {
            const isItemOpenPost = item.id === "openpost";
            const isItemPostiz = item.id === "postiz";
            const isItemTelegram = item.id === "telegram";
            const itemHasKey = isItemTelegram
              ? telegramConfig.hasApiKey
              : isItemOpenPost
              ? openPostConfig.hasApiKey
              : isItemPostiz
              ? postizConfig.hasApiKey
              : stored[item.id]?.hasApiKey;
            const itemEnabled = enabled[item.id];
            return (
              <button
                key={item.id}
                className={active === item.id ? "active" : ""}
                onClick={() => {
                  setActive(item.id);
                  setSaved(false);
                  setTestResult(null);
                }}
              >
                <i style={{ background: item.color }}>
                  {isItemTelegram ? <Send size={16} /> : (isItemOpenPost || isItemPostiz) ? <Share2 size={16} /> : <Bot size={16} />}
                </i>
                <span>
                  <strong>{item.name}</strong>
                  <small>{itemHasKey ? "Bağlı" : itemEnabled ? "Etkin" : "Yapılandırılmadı"}</small>
                </span>
              </button>
            );
          })}
        </nav>
        <div className="security-note">
          <ShieldCheck size={18} />
          <span>
            <strong>Anahtar güvenliği</strong>
            <small>API anahtarları AES-256-GCM ile şifrelenerek sunucuda saklanır.</small>
          </span>
        </div>
      </aside>

      <section className="provider-card">
        <div className="provider-heading">
          <div className="provider-logo" style={{ background: provider.color }}>
            {isTelegram ? <Send size={20} /> : (isOpenPost || isPostiz) ? <Share2 size={20} /> : <Sparkles size={20} />}
          </div>
          <div>
            <h2>{provider.name}</h2>
            <p>{provider.description}</p>
          </div>
          <label className="toggle">
            <input
              type="checkbox"
              checked={enabled[active]}
              onChange={(e) => setEnabled((current) => ({ ...current, [active]: e.target.checked }))}
            />
            <span />
          </label>
        </div>

        <div className="provider-form">
          <label className="field-label full">
            {isOpenPost ? "OpenPost API Base URL" : isPostiz ? "Postiz API Base URL" : isTelegram ? "Telegram Bot API Base URL" : "Base URL"}
            <div className="input-with-icon">
              <Network size={16} />
              <input
                value={baseUrls[active]}
                onChange={(e) => setBaseUrls((current) => ({ ...current, [active]: e.target.value }))}
                placeholder={isOpenPost ? "https://sm.atolyehanem.com" : isPostiz ? "http://10.0.1.1:4007/api" : isTelegram ? "https://api.telegram.org" : "https://api.servisiniz.com/v1"}
              />
            </div>
            {isOpenPost && (
              <small className="field-note">
                Standart OpenPost servis adresi: <code>https://sm.atolyehanem.com</code>
              </small>
            )}
            {isPostiz && (
              <small className="field-note">
                VPS içi doğrudan hızlı erişim: <code>http://10.0.1.1:4007/api</code> (veya genel URL: <code>https://sm.atolyehanem.com/api</code>)
              </small>
            )}
            {isTelegram && (
              <small className="field-note">
                Standart resmi Telegram Bot API adresi: <code>https://api.telegram.org</code>
              </small>
            )}
          </label>

          <label className="field-label full">
            {isOpenPost ? "OpenPost API Token (Bearer Token)" : isPostiz ? "Postiz API Anahtarı (API Key)" : isTelegram ? "Telegram Bot Token" : "API anahtarı"}
            <div className="input-with-icon">
              <KeyRound size={16} />
              <input
                type={visible ? "text" : "password"}
                value={keys[active] || ""}
                onChange={(e) => setKeys((current) => ({ ...current, [active]: e.target.value }))}
                placeholder={
                  hasKey
                    ? maskedKeyDisplay || "Kayıtlı anahtarı değiştirmek için yenisini girin"
                    : isOpenPost
                    ? "op_cli_..."
                    : isPostiz
                    ? "Postiz API anahtarını girin"
                    : isTelegram
                    ? "123456789:ABCdefGHIjklMNOpqr..."
                    : "API anahtarını girin"
                }
              />
              <button type="button" onClick={() => setVisible(!visible)} aria-label="Anahtarı göster veya gizle">
                {visible ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
            <small className="field-note">
              {hasKey
                ? "Token şifreli olarak kayıtlı. Değiştirmek istemiyorsanız alanı boş bırakın."
                : isOpenPost
                ? "OpenPost'tan aldığınız op_cli_... API tokenini buraya girin."
                : isPostiz
                ? "Postiz API anahtarını girin."
                : "BotFather'dan aldığınız HTTP API bot tokenini buraya girin."}
            </small>
          </label>

          {isTelegram ? (
            <>
              <label className="field-label">
                Hedef Chat / Kanal ID
                <input
                  value={tgChatId}
                  onChange={(e) => setTgChatId(e.target.value)}
                  placeholder="Örn: 6970405468 veya -100xxxxxxxxxx"
                />
              </label>
              <label className="field-label">
                Konu / Thread ID (İsteğe bağlı)
                <input
                  value={tgThreadId}
                  onChange={(e) => setTgThreadId(e.target.value)}
                  placeholder="Grup konusu/topic varsa ID"
                />
              </label>
              <div className="capabilities full">
                <span><Check size={14} />Tek tıkla görsel iletimi</span>
                <span><Check size={14} />Tek tıkla video iletimi</span>
                <span><Check size={14} />Doğrudan yerel disk yüklemesi</span>
                <span><Check size={14} />Sıfır dış port gereksinimi</span>
              </div>
            </>
          ) : isOpenPost ? (
            <div className="capabilities full">
              <span><Check size={14} />YouTube (Video & Shorts)</span>
              <span><Check size={14} />Instagram (Reels & Gönderi)</span>
              <span><Check size={14} />Facebook (Sayfa Paylaşımları)</span>
              <span><Check size={14} />100 Marka / Çoklu Çalışma Alanı</span>
            </div>
          ) : isPostiz ? (
            <div className="capabilities full">
              <span><Check size={14} />Instagram Gönderi</span>
              <span><Check size={14} />Instagram Reels</span>
              <span><Check size={14} />Instagram Hikâye</span>
              <span><Check size={14} />Zamanlama Kuyruğu</span>
            </div>
          ) : (
            <>
              <div
                className="full"
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: "12px",
                  paddingTop: "4px",
                  borderTop: "1px solid var(--border)",
                }}
              >
                <div style={{ fontSize: "12px", color: "var(--muted)" }}>
                  <strong style={{ color: "var(--foreground)" }}>Model Seçimleri</strong>
                  {availableModels[active]?.length
                    ? ` • ${availableModels[active].length} model yüklendi`
                    : " • Listeyi çekmek için yenileyin"}
                </div>
                <button
                  type="button"
                  className="button secondary compact"
                  onClick={() => refreshModels(active)}
                  disabled={Boolean(loadingModels[active])}
                  style={{ height: "30px", fontSize: "12px", display: "inline-flex", alignItems: "center", gap: "6px" }}
                >
                  <RefreshCw size={13} className={loadingModels[active] ? "spin" : ""} />
                  <span>{loadingModels[active] ? "Modeller çekiliyor..." : "Modelleri Yenile"}</span>
                </button>
              </div>
              {(
                [
                  {
                    label: "Varsayılan prompt modeli",
                    value: textModels[active] || "",
                    emptyLabel: "Seçiniz (Zorunlu)",
                    onChange: (val: string) => setTextModels((current) => ({ ...current, [active]: val })),
                  },
                  {
                    label: "Varsayılan görsel modeli",
                    value: imageModels[active] || "",
                    emptyLabel: "Otomatik seç",
                    onChange: (val: string) => setImageModels((current) => ({ ...current, [active]: val })),
                  },
                  {
                    label: "Görsel kontrol modeli",
                    value: visionModels[active] || "",
                    emptyLabel: "Boşsa prompt modeli",
                    onChange: (val: string) => setVisionModels((current) => ({ ...current, [active]: val })),
                  },
                  {
                    label: "Görsel düzeltme modeli",
                    value: editModels[active] || "",
                    emptyLabel: "Boşsa görsel modeli",
                    onChange: (val: string) => setEditModels((current) => ({ ...current, [active]: val })),
                  },
                ] as const
              ).map((fieldItem) => {
                const modelsList = availableModels[active] || [];
                const hasUnknownSaved = Boolean(fieldItem.value && !modelsList.includes(fieldItem.value));
                return (
                  <label className="field-label" key={fieldItem.label}>
                    {fieldItem.label}
                    <select
                      value={fieldItem.value}
                      onChange={(e) => fieldItem.onChange(e.target.value)}
                      style={{
                        width: "100%",
                        padding: "10px 12px",
                        borderRadius: "10px",
                        border: "1px solid var(--border)",
                        background: "var(--card, #fff)",
                        color: "var(--foreground, inherit)",
                        fontSize: "13px",
                      }}
                    >
                      <option value="">{fieldItem.emptyLabel}</option>
                      {hasUnknownSaved && (
                        <option value={fieldItem.value}>
                          {fieldItem.value} (Kayıtlı — aktif listede yok)
                        </option>
                      )}
                      {modelsList.map((modelId) => (
                        <option key={modelId} value={modelId}>
                          {modelId}
                        </option>
                      ))}
                    </select>
                  </label>
                );
              })}
              {active === "cliproxy" && (
                <div className="capabilities full">
                  <span><Check size={14} />Prompt</span>
                  <span><Check size={14} />Görsel</span>
                  <span><Check size={14} />Video</span>
                </div>
              )}
            </>
          )}
        </div>

        {testResult && (
          <div className={`connection-result ${testResult.ok ? "success" : "error"}`}>
            {testResult.ok ? <Check size={16} /> : <CircleAlert size={16} />}
            <span>
              <strong>{testResult.ok ? "Bağlantı başarılı" : "Bağlantı kurulamadı"}</strong>
              <small>
                {testResult.message}
                {testResult.models?.length ? ` Örnekler: ${testResult.models.slice(0, 12).join(", ")}${testResult.models.length > 12 ? "…" : ""}` : ""}
              </small>
            </span>
          </div>
        )}

        <div className="provider-actions">
          <button className="button secondary" type="button" onClick={testConnection} disabled={testing}>
            {testing ? <LoaderCircle className="spin" size={16} /> : <Network size={16} />}
            {testing ? "Test ediliyor" : "Bağlantıyı test et"}
          </button>
          <button className="button primary" type="button" onClick={save} disabled={saving}>
            {saving ? <LoaderCircle className="spin" size={16} /> : saved ? <Check size={16} /> : <Save size={16} />}
            {saving ? "Kaydediliyor" : saved ? "Kaydedildi" : "Yapılandırmayı kaydet"}
          </button>
        </div>
      </section>
    </div>
  );
}
