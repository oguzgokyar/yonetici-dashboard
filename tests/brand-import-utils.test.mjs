import test from "node:test";
import assert from "node:assert/strict";
import {
  safeWebsite,
  cleanHtml,
  extractLogo,
  discoverContactUrls,
  parseBrandJson,
} from "../src/lib/server/brand-import-utils.ts";
import { mergeImportedBrand } from "../src/lib/brand-merge.ts";

test("safeWebsite normalizes domain and blocks private hosts", () => {
  assert.equal(safeWebsite("www.betonax.com").toString(), "https://www.betonax.com/");
  assert.throws(() => safeWebsite("http://127.0.0.1:3000"));
  assert.throws(() => safeWebsite("http://localhost:8080"));
  assert.throws(() => safeWebsite("http://192.168.1.1"));
});

test("cleanHtml strips scripts, styles, svgs and collapses whitespace", () => {
  const html = `<html><head><style>.a{color:red}</style><script>alert(1)</script></head><body><svg><path/></svg><p>Betonax&nbsp;Mikro&amp;Beton</p></body></html>`;
  assert.equal(cleanHtml(html), "Betonax Mikro&Beton");
});

test("extractLogo finds WordPress/Elementor site-logo container first", () => {
  const html = `<div class="theme-site-logo"><a href="/"><img src="/wp-content/uploads/2023/12/1.jpg" /></a></div>`;
  const logo = extractLogo(html, new URL("https://www.betonax.com/"));
  assert.equal(logo, "https://www.betonax.com/wp-content/uploads/2023/12/1.jpg");
});

test("discoverContactUrls extracts same-origin contact links only", () => {
  const html = `
    <a href="/iletisim">İletişim</a>
    <a href="https://www.betonax.com/contact-us">Contact</a>
    <a href="https://instagram.com/betonax">IG</a>
    <a href="mailto:info@betonax.com">Mail</a>
  `;
  const urls = discoverContactUrls(html, new URL("https://www.betonax.com/"));
  assert.deepEqual(urls, [
    "https://www.betonax.com/iletisim",
    "https://www.betonax.com/contact-us",
  ]);
});

test("parseBrandJson extracts JSON from markdown fence and rejects truncated JSON", () => {
  const parsed = parseBrandJson("```json\n{\"brandName\":\"Betonax\",\"phone\":\"+90 533 950 78 07\"}\n```");
  assert.equal(parsed.brandName, "Betonax");
  assert.equal(parsed.phone, "+90 533 950 78 07");
  assert.throws(() => parseBrandJson("{\"brandName\":\"Betonax\""));
});

test("mergeImportedBrand respects overwrite flag and counts filled vs updated", () => {
  const current = {
    brandName: "Betonax",
    website: "https://www.betonax.com/",
    logo: "",
    phone: "+90 500 000 00 00",
    email: "",
    address: "",
    industry: "",
    description: "",
    audience: "",
    tone: "",
    primaryColor: "#6d5dfc",
    secondaryColor: "#171826",
    defaultCta: "Detaylı bilgi alın",
  };
  const incoming = {
    brandName: "Betonax Mikro Beton",
    phone: "+90 533 950 78 07",
    email: "info@betonax.com",
    logo: "https://www.betonax.com/logo.jpg",
  };

  const keep = mergeImportedBrand(current, incoming, false);
  assert.equal(keep.filledCount, 2);
  assert.equal(keep.updatedCount, 0);
  assert.equal(keep.nextBrand.phone, "+90 500 000 00 00");
  assert.equal(keep.nextBrand.email, "info@betonax.com");

  const overwrite = mergeImportedBrand(current, incoming, true);
  assert.equal(overwrite.filledCount, 2);
  assert.equal(overwrite.updatedCount, 2);
  assert.equal(overwrite.nextBrand.phone, "+90 533 950 78 07");
  assert.equal(overwrite.nextBrand.brandName, "Betonax Mikro Beton");
});
