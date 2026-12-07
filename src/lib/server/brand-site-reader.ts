import 'server-only';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { lookup as dnsLookup } from 'node:dns/promises';
import type { LookupAddress } from 'node:dns';
import { isIP } from 'node:net';
import { cleanHtml, extractMetadata } from './brand-import-utils';

export const MAX_SITE_PAGES = 3;
export const MAX_SITE_REDIRECTS = 3;
export const MAX_PAGE_BYTES = 512 * 1024;
export const PAGE_TIMEOUT_MS = 8_000;
export const TOTAL_SITE_BUDGET_MS = 20_000;
export const MAX_SITE_TEXT_CHARS = 24_000;

export type SiteReadPage = {
  url: string;
  title: string;
  text: string;
  fetchedAt: string;
};

export type SiteReadResult = {
  pages: SiteReadPage[];
  warnings: string[];
};

export type SiteLookupFn = (
  hostname: string,
  options: { all: true; verbatim: true },
) => Promise<LookupAddress[]>;

export type SiteTransportRequest = {
  url: URL;
  addresses: LookupAddress[];
  signal: AbortSignal;
  headers: Record<string, string>;
};

export type SiteTransportResponse = {
  statusCode: number;
  headers: Record<string, string | string[] | undefined>;
  body: AsyncIterable<Uint8Array | string>;
};

export type SiteTransportFn = (
  req: SiteTransportRequest,
) => Promise<SiteTransportResponse>;

export type BrandSiteReaderDeps = {
  lookup?: SiteLookupFn;
  transport?: SiteTransportFn;
  pageTimeoutMs?: number;
  totalBudgetMs?: number;
  now?: () => number;
};

function isPublicIpv4(address: string): boolean {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return false;
  }
  const [a, b, c] = parts;
  if (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 0 && (c === 0 || c === 2)) ||
    (a === 192 && b === 88 && c === 99) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19 || (b === 51 && c === 100))) ||
    (a === 203 && b === 0 && c === 113)
  ) {
    return false;
  }
  return true;
}

function parseIpv6Hextets(address: string): number[] | null {
  if (!address || address.includes('%')) return null;
  let working = address.toLowerCase();

  // Handle embedded IPv4 dotted quad at the end (e.g. ::ffff:127.0.0.1)
  const lastColon = working.lastIndexOf(':');
  if (lastColon !== -1 && working.slice(lastColon + 1).includes('.')) {
    const ipv4Part = working.slice(lastColon + 1);
    if (isIP(ipv4Part) !== 4) return null;
    const octets = ipv4Part.split('.').map(Number);
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const doubleColonParts = working.split('::');
  if (doubleColonParts.length > 2) return null;

  const parseGroups = (segment: string): number[] | null => {
    if (!segment) return [];
    const groups = segment.split(':');
    const out: number[] = [];
    for (const g of groups) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };

  if (doubleColonParts.length === 2) {
    const left = parseGroups(doubleColonParts[0]);
    const right = parseGroups(doubleColonParts[1]);
    if (!left || !right) return null;
    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    return [...left, ...new Array<number>(missing).fill(0), ...right];
  }

  const groups = parseGroups(working);
  if (!groups || groups.length !== 8) return null;
  return groups;
}

export function isPublicIpAddress(address: string): boolean {
  const clean = address.trim();
  const family = isIP(clean);
  if (family === 4) {
    return isPublicIpv4(clean);
  }
  if (family === 6) {
    const h = parseIpv6Hextets(clean);
    if (!h) return false;
    // IPv4-mapped IPv6 (::ffff:0:0/96)
    if (
      h[0] === 0 &&
      h[1] === 0 &&
      h[2] === 0 &&
      h[3] === 0 &&
      h[4] === 0 &&
      h[5] === 0xffff
    ) {
      const ipv4 = `${h[6] >> 8}.${h[6] & 0xff}.${h[7] >> 8}.${h[7] & 0xff}`;
      return isPublicIpv4(ipv4);
    }
    // IPv4-compatible IPv6 (::/96)
    if (h[0] === 0 && h[1] === 0 && h[2] === 0 && h[3] === 0 && h[4] === 0 && h[5] === 0) {
      return false;
    }
    // Only allow IPv6 global unicast 2000::/3, excluding special-use 2001::/23, 2001:db8::/32, 2002::/16, 3fff::/20
    const first = h[0];
    const second = h[1];
    return (
      first >= 0x2000 &&
      first <= 0x3fff &&
      first !== 0x2002 &&
      !(first === 0x2001 && (second < 0x0200 || second === 0x0db8)) &&
      !(first === 0x3fff && second <= 0x0fff)
    );
  }
  return false;
}

function unbracketHost(hostname: string): string {
  const lower = hostname.toLowerCase().replace(/\.+$/, '');
  return lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower;
}

export function areEquivalentSiteHosts(hostA: string, hostB: string): boolean {
  const a = unbracketHost(hostA).replace(/^www\./, '');
  const b = unbracketHost(hostB).replace(/^www\./, '');
  return Boolean(a) && a === b;
}

export function validateBrandSiteUrl(website: string): URL {
  const trimmed = typeof website === 'string' ? website.trim() : '';
  if (!trimmed) {
    throw new Error('Geçerli bir web sitesi adresi gereklidir');
  }
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
  const normalized = hasScheme ? trimmed : `https://${trimmed}`;
  let url: URL;
  try {
    url = new URL(normalized);
  } catch {
    throw new Error('Geçerli bir web sitesi adresi gereklidir');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('Yalnızca http ve https adresleri okunabilir');
  }
  if (url.username || url.password) {
    throw new Error('Web sitesi adresi kimlik bilgisi içeremez');
  }
  if (url.port) {
    throw new Error('Standart dışı portlara erişilemez');
  }
  const host = unbracketHost(url.hostname);
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.includes('%')
  ) {
    throw new Error('Yerel veya özel adreslere erişilemez');
  }
  if (isIP(host) !== 0 && !isPublicIpAddress(host)) {
    throw new Error('Özel veya yerel IP adreslerine erişilemez');
  }
  url.hash = '';
  return url;
}

const defaultLookup: SiteLookupFn = (hostname, options) => dnsLookup(hostname, options);

const defaultTransport: SiteTransportFn = ({ url, addresses, signal, headers }) =>
  new Promise((resolve, reject) => {
    const fn = url.protocol === 'http:' ? httpRequest : httpsRequest;
    const req = fn(
      url,
      {
        method: 'GET',
        agent: false,
        signal,
        headers,
        lookup: (_hostname, options, callback) => {
          if (!addresses.length) {
            callback(new Error('Alan adı çözümlenemedi'), '', 4);
            return;
          }
          if ((options as { all?: boolean }).all) {
            (callback as (err: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void)(
              null,
              addresses,
            );
          } else {
            callback(null, addresses[0].address, addresses[0].family);
          }
        },
      },
      (res) => {
        resolve({
          statusCode: res.statusCode ?? 0,
          headers: res.headers,
          body: res,
        });
      },
    );
    req.on('error', reject);
    req.end();
  });

const ALLOWED_CONTENT_TYPES = new Set([
  'text/html',
  'application/xhtml+xml',
  'text/plain',
]);

function parseMediaType(headerValue: string | string[] | undefined): string {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  if (!raw || typeof raw !== 'string') return '';
  return raw.split(';')[0].trim().toLowerCase();
}

function headerString(headerValue: string | string[] | undefined): string {
  const raw = Array.isArray(headerValue) ? headerValue[0] : headerValue;
  return typeof raw === 'string' ? raw.trim() : '';
}

const ABOUT_SEGMENT_RE =
  /(?:^|\/)(?:hakkimizda|hakkımızda|about|about-us|biz-kimiz|hikayemiz|who-we-are|kurumsal|misyon|vizyon)(?:\/|$)/i;
const SERVICE_SEGMENT_RE =
  /(?:^|\/)(?:urun|urunler|ürün|ürünler|product|products|hizmet|hizmetler|service|services|program|programlar|programs|egitim|eğitim|egitimler|eğitimler|atolye|atölye|atolyeler|workshops|kurs|kurslar|courses|solutions|cozumler|çözümler|mufredat|curriculum)(?:\/|$)/i;
const CONTACT_SEGMENT_RE =
  /(?:^|\/)(?:iletisim|iletişim|contact|contact-us|bize-ulasin)(?:\/|$)/i;
const EXCLUDED_LINK_RE =
  /(?:^|\/)(?:login|logout|signin|signup|register|auth|giris|cikis|hesabim|account|cart|checkout|sepet|wp-admin|wp-login|admin|arama|search|feed|rss)(?:\/|$)/i;
const BINARY_EXT_RE =
  /\.(?:pdf|png|jpe?g|gif|webp|svg|ico|zip|rar|7z|mp4|mp3|wav|avi|mov|css|js|json|xml|woff2?|ttf|eot)$/i;

export function discoverBrandSiteLinks(
  html: string,
  baseUrl: URL,
): { primary: string[]; contact: string[] } {
  const tier1 = new Set<string>();
  const tier2 = new Set<string>();
  const tier3 = new Set<string>();

  const matches = html.matchAll(/<a\b[^>]*\bhref=(?:"([^"]+)"|'([^']+)')/gi);
  for (const m of matches) {
    const rawHref = (m[1] ?? m[2] ?? '').trim();
    if (
      !rawHref ||
      rawHref.startsWith('#') ||
      /^(?:mailto:|tel:|javascript:|data:)/i.test(rawHref)
    ) {
      continue;
    }
    let resolved: URL;
    try {
      resolved = new URL(rawHref, baseUrl);
    } catch {
      continue;
    }
    if (resolved.origin !== baseUrl.origin) continue;
    resolved.hash = '';
    const cleanUrl = resolved.toString();
    if (cleanUrl === baseUrl.toString()) continue;

    // Exclude paginated/query URLs and utility/auth/binary links
    if (resolved.search) continue;
    let decodedPath = resolved.pathname;
    try {
      decodedPath = decodeURIComponent(resolved.pathname);
    } catch {
      decodedPath = resolved.pathname;
    }
    if (BINARY_EXT_RE.test(decodedPath) || EXCLUDED_LINK_RE.test(decodedPath)) {
      continue;
    }

    if (ABOUT_SEGMENT_RE.test(decodedPath)) {
      tier1.add(cleanUrl);
    } else if (SERVICE_SEGMENT_RE.test(decodedPath)) {
      tier2.add(cleanUrl);
    } else if (CONTACT_SEGMENT_RE.test(decodedPath)) {
      tier3.add(cleanUrl);
    }
  }

  const primary = [
    ...Array.from(tier1).sort((a, b) => a.localeCompare(b)),
    ...Array.from(tier2).sort((a, b) => a.localeCompare(b)),
  ];
  const contact = Array.from(tier3).sort((a, b) => a.localeCompare(b));

  return { primary, contact };
}

async function resolvePublicAddresses(
  url: URL,
  lookupFn: SiteLookupFn,
): Promise<LookupAddress[]> {
  const host = unbracketHost(url.hostname);
  const ipFamily = isIP(host);
  if (ipFamily !== 0) {
    if (!isPublicIpAddress(host)) {
      throw new Error('Özel veya yerel IP adreslerine erişilemez');
    }
    return [{ address: host, family: ipFamily }];
  }
  const addresses = await lookupFn(host, { all: true, verbatim: true });
  if (!addresses || addresses.length === 0) {
    throw new Error('Alan adı çözümlenemedi');
  }
  if (addresses.some((entry) => !isPublicIpAddress(entry.address))) {
    throw new Error('Alan adı özel veya geçersiz bir IP adresine çözümlendi');
  }
  return addresses;
}

class BlockedRedirectError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedRedirectError';
  }
}

export function createBrandSiteReader(deps: BrandSiteReaderDeps = {}) {
  const lookupFn = deps.lookup ?? defaultLookup;
  const transport = deps.transport ?? defaultTransport;
  const pageTimeoutMs = deps.pageTimeoutMs ?? PAGE_TIMEOUT_MS;
  const totalBudgetMs = deps.totalBudgetMs ?? TOTAL_SITE_BUDGET_MS;
  const clock = deps.now ?? Date.now;

  return async function readBrandSite(
    website: string,
    options?: { signal?: AbortSignal },
  ): Promise<SiteReadResult> {
    const initialUrl = validateBrandSiteUrl(website);
    const startTime = clock();
    const warnings: string[] = [];

    const remainingBudgetMs = () => {
      const elapsed = Math.max(0, clock() - startTime);
      return totalBudgetMs - elapsed;
    };

    const fetchValidatedPage = async (
      targetUrl: URL,
    ): Promise<{
      finalUrl: URL;
      html: string;
      contentType: string;
      fetchedAt: string;
    }> => {
      let currentUrl = targetUrl;
      let redirects = 0;

      while (true) {
        if (options?.signal?.aborted) {
          throw new Error('Site okuma işlemi iptal edildi');
        }
        const budgetLeft = remainingBudgetMs();
        if (budgetLeft <= 0) {
          throw new Error('Toplam site okuma bütçesi doldu');
        }
        const addresses = await resolvePublicAddresses(currentUrl, lookupFn);
        const timeoutMs = Math.min(pageTimeoutMs, budgetLeft);
        const controller = new AbortController();
        const timeoutError = new Error('Site sayfası zaman aşımına uğradı');

        const onOuterAbort = () => {
          controller.abort(options?.signal?.reason ?? new Error('İptal edildi'));
        };
        if (options?.signal) {
          options.signal.addEventListener('abort', onOuterAbort, { once: true });
        }

        let timer: ReturnType<typeof setTimeout> | undefined;
        let timedOut = false;
        const deadline = new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            reject(timeoutError);
            controller.abort(timeoutError);
          }, timeoutMs);
        });
        function bounded<T>(p: Promise<T>): Promise<T> {
          return Promise.race([p, deadline]);
        }

        try {
          const response = await bounded(
            transport({
              url: currentUrl,
              addresses,
              signal: controller.signal,
              headers: {
                'user-agent': 'MarkaMotoruSiteReader/1.0',
                accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
              },
            }),
          );

          const status = response.statusCode;
          if (status >= 300 && status < 400) {
            redirects++;
            if (redirects > MAX_SITE_REDIRECTS) {
              throw new Error('Çok fazla yönlendirme (en fazla 3)');
            }
            const location = headerString(response.headers.location);
            if (!location) {
              throw new Error('Yönlendirme hedefi bulunamadı');
            }
            let nextUrl: URL;
            try {
              nextUrl = validateBrandSiteUrl(new URL(location, currentUrl).toString());
            } catch {
              throw new BlockedRedirectError(
                'Yönlendirme özel veya geçersiz bir adrese gidiyor; takip edilmedi.',
              );
            }
            if (!areEquivalentSiteHosts(initialUrl.hostname, nextUrl.hostname)) {
              throw new BlockedRedirectError(
                `Site farklı bir alan adına (${nextUrl.hostname}) yönlendirdi; takip edilmedi.`,
              );
            }
            try {
              await resolvePublicAddresses(nextUrl, lookupFn);
            } catch {
              throw new BlockedRedirectError(
                'Yönlendirme hedefi özel bir ağ adresine çözümlendi; takip edilmedi.',
              );
            }
            currentUrl = nextUrl;
            continue;
          }

          if (status < 200 || status >= 400) {
            throw new Error(`Site yanıtı başarısız oldu (HTTP ${status})`);
          }

          const contentType = parseMediaType(response.headers['content-type']);
          if (!ALLOWED_CONTENT_TYPES.has(contentType)) {
            throw new Error(`Desteklenmeyen içerik türü: ${contentType || 'bilinmiyor'}`);
          }

          const contentLength = headerString(response.headers['content-length']);
          if (
            contentLength &&
            (!/^\d+$/.test(contentLength) || Number(contentLength) > MAX_PAGE_BYTES)
          ) {
            throw new Error('Sayfa boyutu 512 KiB sınırını aşıyor');
          }

          const chunks: Buffer[] = [];
          let totalBytes = 0;
          const iterator = response.body[Symbol.asyncIterator]();
          try {
            while (true) {
              const step = await bounded(iterator.next());
              if (step.done) break;
              const rawChunk = step.value;
              const buf =
                typeof rawChunk === 'string'
                  ? Buffer.from(rawChunk, 'utf8')
                  : Buffer.from(rawChunk);
              totalBytes += buf.byteLength;
              if (totalBytes > MAX_PAGE_BYTES) {
                controller.abort(new Error('Sayfa boyutu 512 KiB sınırını aşıyor'));
                throw new Error('Sayfa boyutu 512 KiB sınırını aşıyor');
              }
              chunks.push(buf);
            }
          } catch (err) {
            await iterator.return?.().catch(() => undefined);
            if (timedOut) throw timeoutError;
            throw err;
          }

          return {
            finalUrl: currentUrl,
            html: Buffer.concat(chunks).toString('utf8'),
            contentType,
            fetchedAt: new Date(clock()).toISOString(),
          };
        } finally {
          if (timer !== undefined) clearTimeout(timer);
          if (options?.signal) {
            options.signal.removeEventListener('abort', onOuterAbort);
          }
          controller.abort();
        }
      }
    };

    let home: Awaited<ReturnType<typeof fetchValidatedPage>>;
    try {
      home = await fetchValidatedPage(initialUrl);
    } catch (err) {
      if (err instanceof BlockedRedirectError) {
        warnings.push(err.message);
        return { pages: [], warnings };
      }
      throw err;
    }

    const pages: SiteReadPage[] = [];
    let remainingChars = MAX_SITE_TEXT_CHARS;

    const pushPage = (
      finalUrl: URL,
      rawBody: string,
      contentType: string,
      fetchedAt: string,
    ): number => {
      if (remainingChars <= 0) return 0;
      const title =
        contentType === 'text/plain'
          ? ''
          : extractMetadata(rawBody, finalUrl).title.trim();
      const rawText =
        contentType === 'text/plain'
          ? rawBody.replace(/\s+/g, ' ').trim()
          : cleanHtml(rawBody, remainingChars);
      const text = rawText.slice(0, remainingChars);
      remainingChars -= text.length;
      if (text.length > 0 || pages.length === 0) {
        pages.push({
          url: finalUrl.toString(),
          title,
          text,
          fetchedAt,
        });
      }
      return text.length;
    };

    const homeLen = pushPage(home.finalUrl, home.html, home.contentType, home.fetchedAt);

    if (home.contentType !== 'text/plain' && remainingChars > 0 && remainingBudgetMs() > 0) {
      const { primary, contact } = discoverBrandSiteLinks(home.html, home.finalUrl);

      for (const link of primary) {
        if (pages.length >= MAX_SITE_PAGES || remainingChars <= 0 || remainingBudgetMs() <= 0) {
          break;
        }
        try {
          const sub = await fetchValidatedPage(new URL(link));
          pushPage(sub.finalUrl, sub.html, sub.contentType, sub.fetchedAt);
        } catch (err) {
          warnings.push(
            `${link}: ${err instanceof Error ? err.message : 'Alt sayfa okunamadı'}`,
          );
        }
      }

      const combinedSoFar = homeLen + pages.slice(1).reduce((s, p) => s + p.text.length, 0);
      if (
        pages.length < MAX_SITE_PAGES &&
        combinedSoFar < 1200 &&
        remainingChars > 0 &&
        remainingBudgetMs() > 0 &&
        contact.length > 0
      ) {
        try {
          const sub = await fetchValidatedPage(new URL(contact[0]));
          pushPage(sub.finalUrl, sub.html, sub.contentType, sub.fetchedAt);
        } catch (err) {
          warnings.push(
            `${contact[0]}: ${err instanceof Error ? err.message : 'İletişim sayfası okunamadı'}`,
          );
        }
      }
    }

    return { pages, warnings };
  };
}

export const readBrandSite = createBrandSiteReader();
