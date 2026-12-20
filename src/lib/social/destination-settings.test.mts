import test from "node:test";
import assert from "node:assert/strict";
import { buildDestinationSettings, keepDeclaredSettings } from "./destination-settings.ts";

test("YouTube: privacy, çocuk beyanı, YZ beyanı ve temizlenmiş etiketler", () => {
  const s = buildDestinationSettings({
    platform: "youtube",
    postType: "reel",
    youtubeSettings: { title: "T", type: "unlisted", selfDeclaredMadeForKids: "no", tags: ["#Beton", "beton", "Mikro Beton"] },
    isAiGenerated: true,
  });
  assert.deepEqual(s, {
    privacy: "unlisted",
    self_declared_made_for_kids: false,
    contains_synthetic_media: true,
    tags: ["Beton", "Mikro Beton"],
  });
});

test("YouTube: YZ kapalıysa contains_synthetic_media false", () => {
  const s = buildDestinationSettings({ platform: "youtube", youtubeSettings: { title: "T", type: "public" }, isAiGenerated: false });
  assert.equal(s.contains_synthetic_media, false);
  assert.equal(s.privacy, "public");
});

test("YouTube: ayar verilmezse hiçbir alan uydurulmaz", () => {
  assert.deepEqual(buildDestinationSettings({ platform: "youtube" }), {});
});

test("YouTube: en fazla 15 etiket", () => {
  const tags = Array.from({ length: 20 }, (_, i) => `etiket${i}`);
  const s = buildDestinationSettings({ platform: "youtube", youtubeSettings: { title: "T", type: "public", tags } });
  assert.equal((s.tags as string[]).length, 15);
});

test("Facebook Reel: share_to_feed varsayılan true, kapatılabilir", () => {
  assert.deepEqual(buildDestinationSettings({ platform: "facebook", postType: "reel" }), { share_to_feed: true });
  assert.deepEqual(buildDestinationSettings({ platform: "facebook", postType: "short_video" }), { share_to_feed: true });
  assert.deepEqual(buildDestinationSettings({ platform: "facebook", postType: "reel", facebookShareToFeed: false }), { share_to_feed: false });
});

test("Facebook görsel gönderisi: ayar yok", () => {
  assert.deepEqual(buildDestinationSettings({ platform: "facebook", postType: "post" }), {});
});

test("Instagram ve TikTok: ayar üretilmez (istekleri değişmez)", () => {
  assert.deepEqual(buildDestinationSettings({ platform: "instagram", postType: "reel", isAiGenerated: true }), {});
  assert.deepEqual(buildDestinationSettings({ platform: "tiktok", postType: "reel", isAiGenerated: true }), {});
});

test("keepDeclaredSettings: profil için ilan edilen anahtar korunur", () => {
  const declared = [{ key: "share_to_feed", output_profiles: ["facebook.reel"] }];
  assert.deepEqual(keepDeclaredSettings({ share_to_feed: true, foo: 1 }, declared, "facebook.reel"), { share_to_feed: true });
});

test("keepDeclaredSettings: başka profilde anahtar düşer; ilan listesi yoksa hepsi düşer", () => {
  const declared = [{ key: "share_to_feed", output_profiles: ["facebook.reel"] }];
  assert.deepEqual(keepDeclaredSettings({ share_to_feed: true }, declared, "facebook.video"), {});
  assert.deepEqual(keepDeclaredSettings({ share_to_feed: true }, null, "facebook.reel"), {});
});
