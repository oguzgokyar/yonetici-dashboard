import test from "node:test";
import assert from "node:assert/strict";
import {
  truncatePreservingWords,
  cleanYouTubeShortsTitle,
  cleanYouTubeLongTitle,
  sanitizeAndDeduplicateHashtags,
} from "../src/lib/social/publishing-sanitizer.ts";

test("truncatePreservingWords never cuts words in half and cleans trailing punctuation", () => {
  const text = "Çocuklar İçin Ahşap Robotik Kodlama ve STEM Eğitimi";
  const truncated = truncatePreservingWords(text, 25);
  // 25 chars would cut inside "Robotik", so it should end at "Ahşap"
  assert.equal(truncated, "Çocuklar İçin Ahşap");
  assert.ok(truncated.length <= 25);

  const punctuated = "Hemen dene, sakın kaçırma! - Çok önemli";
  assert.equal(truncatePreservingWords(punctuated, 18), "Hemen dene, sakın");
});

test("cleanYouTubeShortsTitle keeps title compact, canonical #Shorts, no word cut", () => {
  const longTitle = "Sakın Robotun Fişini Çekmeyin! Yapay Zeka ve Robotik Kodlama Sırları #Shorts";
  const cleaned = cleanYouTubeShortsTitle(longTitle, 65);
  assert.ok(cleaned.endsWith("#Shorts"), "Title must end with #Shorts");
  assert.ok(cleaned.length <= 65, `Title length (${cleaned.length}) must be <= 65`);
  assert.equal(cleaned.match(/#Shorts/gi)?.length, 1, "Must contain exactly one #Shorts");
  assert.ok(!cleaned.includes("Sırla #Shorts"), "Must not cut words in half");
});

test("cleanYouTubeShortsTitle handles title without #Shorts and normalizes whitespace", () => {
  const title = "Çocuklar İçin   Kolay   Ahşap Oyuncak   Yapımı  ";
  const cleaned = cleanYouTubeShortsTitle(title, 65);
  assert.ok(cleaned.endsWith("#Shorts"));
  assert.ok(!cleaned.includes("   "));
  assert.ok(cleaned.length <= 65);
});

test("cleanYouTubeLongTitle strips #Shorts and truncates safely", () => {
  const title = "Çocuklar İçin Kapsamlı Robotik Rehberi #Shorts";
  const cleaned = cleanYouTubeLongTitle(title, 80);
  assert.ok(!cleaned.includes("#Shorts"));
  assert.equal(cleaned, "Çocuklar İçin Kapsamlı Robotik Rehberi");
});

test("sanitizeAndDeduplicateHashtags prevents duplicates across caption body and hashtags", () => {
  const caption = "Çocuğunuza robotik öğretin! #RobotikKodlama harika bir fırsat.";
  const incomingHashtags = "#RobotikKodlama #robotikkodlama #AtölyeHanem #StemEgitimi #atölyehanem";

  const result = sanitizeAndDeduplicateHashtags({
    caption,
    hashtags: incomingHashtags,
    platform: "instagram",
  });

  // #RobotikKodlama is already in caption body, so it must NOT be in cleanHashtags
  assert.ok(!result.cleanHashtags.includes("RobotikKodlama"));
  // #AtölyeHanem and #StemEgitimi should appear only once each
  const tags = result.cleanHashtags.split(" ");
  assert.equal(tags.filter((t) => t.toLowerCase() === "#atölyehanem").length, 1);
  assert.equal(tags.filter((t) => t.toLowerCase() === "#stemegitimi").length, 1);
});

test("sanitizeAndDeduplicateHashtags avoids duplicate #Shorts when title already has it", () => {
  const result = sanitizeAndDeduplicateHashtags({
    title: "Robotik Eğlencesi #Shorts",
    caption: "Kanalımıza abone olun!",
    hashtags: "#Shorts #Robotik #Atölye",
    platform: "youtube",
    isShorts: true,
  });

  // #Shorts already in title, so cleanHashtags must not contain #Shorts
  assert.ok(!result.cleanHashtags.toLowerCase().includes("#shorts"));
  assert.ok(result.cleanHashtags.includes("#Robotik"));
});

test("sanitizeAndDeduplicateHashtags enforces YouTube limits (max 3) and produces clean backend search tags", () => {
  const result = sanitizeAndDeduplicateHashtags({
    title: "Ahşap STEM Oyuncakları #Shorts",
    caption: "Bu videoda ahşap araç yapımını inceliyoruz.",
    hashtags: "#StemEgitimi #AhsapTasarim #KendinYap #Makerspace #Robotik #Montessori",
    platform: "youtube",
    isShorts: true,
  });

  const visibleTags = result.cleanHashtags.split(" ");
  assert.ok(visibleTags.length <= 3, `YouTube visible hashtags (${visibleTags.length}) must be <= 3`);
  assert.ok(result.tags.length > 0, "Must produce YouTube search tags");
  assert.ok(result.tags.every((t) => !t.startsWith("#")), "Tags must not have # prefix");
  assert.ok(result.tags.length <= 15, "Tags must be <= 15");
});

test("sanitizeAndDeduplicateHashtags enforces TikTok limits (max 5)", () => {
  const result = sanitizeAndDeduplicateHashtags({
    title: "TikTok Dikey Video",
    caption: "Sence bu robot nasıl? Yorumlarda buluşalım 👇",
    hashtags: "#KendinYap #StemKids #Robotik #YapayZeka #Egitim #AtolyeHanem #Viral",
    platform: "tiktok",
  });

  const visibleTags = result.cleanHashtags.split(" ");
  assert.ok(visibleTags.length <= 5, `TikTok visible hashtags (${visibleTags.length}) must be <= 5`);
});
