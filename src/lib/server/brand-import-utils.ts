import net from "node:net";
import type { BrandConcept } from "../brand-concept";

export type BrandResult = {
  brandName?: string;
  phone?: string;
  email?: string;
  address?: string;
  industry?: string;
  description?: string;
  audience?: string;
  tone?: string;
  primaryColor?: string;
  secondaryColor?: string;
  defaultCta?: string;
  logo?: string;
  brandConcept?: Partial<BrandConcept>;
};

export function safeWebsite(value: string): URL {
  const normalized = /^https?:\/\//i.test(value) ? value : `https://${value}`;
  const url = new URL(normalized);
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Geçersiz protokol");
  const host = url.hostname.toLowerCase();
  const ipType = net.isIP(host);
  if (
    host === "localhost" ||
    host.endsWith(".local") ||
    (ipType && (/^(10\.|127\.|192\.168\.|169\.254\.)/.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host)))
  ) {
    throw new Error("Yerel adreslere erişilemez");
  }
  return url;
}

export function cleanHtml(html: string, maxLen = 24000): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

export function extractLogo(html: string, base: URL): string {
  const containerMatch = html.match(
    /(?:class|id)=["'][^"']*(?:theme-site-logo|site-logo|custom-logo-link|navbar-brand|header-logo)[^"']*["'][^>]*>[\s\S]{0,600}?<img[^>]+src=["']([^"']+)["']/i
  );
  if (containerMatch?.[1]) {
    try { return new URL(containerMatch[1], base).toString(); } catch {}
  }

  const jsonLdMatches = html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi);
  for (const m of jsonLdMatches) {
    try {
      const data = JSON.parse(m[1]);
      const findLogoInObj = (obj: unknown): string | null => {
        if (!obj || typeof obj !== "object") return null;
        const rec = obj as Record<string, unknown>;
        if (rec.logo) {
          if (typeof rec.logo === "string") return rec.logo;
          const logoObj = rec.logo as Record<string, unknown>;
          if (typeof logoObj.url === "string") return logoObj.url;
          if (typeof logoObj.contentUrl === "string") return logoObj.contentUrl;
        }
        if (Array.isArray(rec["@graph"])) {
          for (const item of rec["@graph"]) {
            const res = findLogoInObj(item);
            if (res) return res;
          }
        }
        return null;
      };
      const found = findLogoInObj(data);
      if (found) {
        try { return new URL(found, base).toString(); } catch {}
      }
    } catch {}
  }

  const directImgMatch =
    html.match(/<img[^>]+(?:class|id)=["'][^"']*logo[^"']*["'][^>]+src=["']([^"']+)["']/i) ||
    html.match(/<img[^>]+src=["']([^"']+)["'][^>]+(?:class|id)=["'][^"']*logo[^"']*["']/i);
  if (directImgMatch?.[1]) {
    try { return new URL(directImgMatch[1], base).toString(); } catch {}
  }

  const altImgMatch =
    html.match(/<img[^>]+alt=["'][^"']*logo[^"']*["'][^>]+src=["']([^"']+)["']/i) ||
    html.match(/<img[^>]+src=["']([^"']+)["'][^>]+alt=["'][^"']*logo[^"']*["']/i);
  if (altImgMatch?.[1]) {
    try { return new URL(altImgMatch[1], base).toString(); } catch {}
  }

  const ogMatch =
    html.match(/<meta[^>]+(?:property|name)=["']og:image["'][^>]+content=["']([^"']+)["']/i) ||
    html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']og:image["']/i);
  if (ogMatch?.[1]) {
    try { return new URL(ogMatch[1], base).toString(); } catch {}
  }

  const touchIconMatch =
    html.match(/<link[^>]+rel=["']apple-touch-icon(?:-precomposed)?["'][^>]+href=["']([^"']+)["']/i) ||
    html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["']apple-touch-icon(?:-precomposed)?["']/i);
  if (touchIconMatch?.[1]) {
    try { return new URL(touchIconMatch[1], base).toString(); } catch {}
  }

  return "";
}

export function extractMetadata(html: string, base: URL) {
  const pick = (pattern: RegExp) => html.match(pattern)?.[1]?.trim() || "";
  const title = pick(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const description =
    pick(/<meta[^>]+(?:name|property)=["'](?:description|og:description)["'][^>]+content=["']([^"']+)["']/i) ||
    pick(/<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["'](?:description|og:description)["']/i);
  const logo = extractLogo(html, base);
  return { title, description, logo };
}

export function discoverContactUrls(html: string, base: URL): string[] {
  const seen = new Set<string>();
  const matches = html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>/gi);
  for (const m of matches) {
    const rawHref = m[1]?.trim();
    if (!rawHref || rawHref.startsWith("#") || /^(mailto:|tel:|javascript:)/i.test(rawHref)) continue;
    try {
      const resolved = new URL(rawHref, base);
      if (resolved.origin !== base.origin) continue;
      if (/\/(iletisim|contact|contact-us|hakkimizda|about|about-us)\b/i.test(resolved.pathname)) {
        resolved.hash = "";
        const clean = resolved.toString();
        if (clean !== base.toString() && !seen.has(clean)) {
          seen.add(clean);
          if (seen.size >= 2) break;
        }
      }
    } catch {}
  }
  return Array.from(seen);
}

export function parseBrandJson(text: string): BrandResult {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1] || text;
  const start = fenced.indexOf("{");
  const end = fenced.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("AI geçerli JSON yanıtı üretmedi.");
  return JSON.parse(fenced.slice(start, end + 1)) as BrandResult;
}
