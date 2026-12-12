import "server-only";
import { getDatabase } from "@/lib/server/database";

/** Resolve only Canva's agent model; leave the gateway's global defaults untouched. */
export function getCanvaHermesModel(): string {
  const row = getDatabase().prepare(
    "SELECT text_model FROM ai_provider_configs WHERE provider = 'cliproxy' AND enabled = 1"
  ).get() as { text_model: string } | undefined;
  const model = row?.text_model?.trim();
  if (!model || model === "hermes-agent") {
    throw new Error("Canva için Sistem Ayarları → CliProxyAPI → Varsayılan prompt modelini seçin ve bağlantıyı etkinleştirin.");
  }
  return model;
}

export function buildCanvaHermesPayload(input: string) {
  return { model: getCanvaHermesModel(), input };
}
