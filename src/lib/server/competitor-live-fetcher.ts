import "server-only";
import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";

export type OutlierPost = {
  platform: string;
  username: string;
  title: string;
  views: number;
  likes: number;
  comments: number;
  url: string;
};

export type CompetitorInsights = {
  activeOutliers: OutlierPost[];
  summaryNote: string;
};

export function readCompetitorInsights(db: DatabaseSync, competitors: string[]): CompetitorInsights {
  const cleanHandles = competitors
    .map((c) => c.trim().replace(/^@+/, "").toLowerCase())
    .filter(Boolean);

  if (cleanHandles.length === 0) {
    return {
      activeOutliers: [],
      summaryNote: "Karşılaştırılacak hesap girilmedi.",
    };
  }

  const placeholders = cleanHandles.map(() => "?").join(",");
  const query = `
    SELECT platform, username, title, views, likes, comments, url
    FROM scraped_media
    WHERE (views > 0 OR likes > 0)
      AND lower(username) IN (${placeholders})
    ORDER BY views DESC, likes DESC
    LIMIT 10
  `;

  const rows = db.prepare(query).all(...cleanHandles) as unknown as OutlierPost[];

  if (rows.length === 0) {
    return {
      activeOutliers: [],
      summaryNote: "Girilen hesaplara ait doğrulanmış içerik verisi bulunamadı; rakip bulguları doğrulanamadı.",
    };
  }

  return {
    activeOutliers: rows,
    summaryNote: `Girilen hesaplara ait ${rows.length} içerik kaydı bulundu; bu kayıtlar hesap medyanına göre doğrulanmış outlier değildir.`,
  };
}

export function getCompetitorOutlierInsights(competitors: string[]): CompetitorInsights {
  const cleanHandles = competitors
    .map((c) => c.trim().replace(/^@+/, "").toLowerCase())
    .filter(Boolean);

  if (cleanHandles.length === 0) {
    return {
      activeOutliers: [],
      summaryNote: "Karşılaştırılacak hesap girilmedi.",
    };
  }

  const scraperDbPath = "/opt/data/social_media_scraper/scraper.db";
  if (!fs.existsSync(scraperDbPath)) {
    return {
      activeOutliers: [],
      summaryNote: "Yerel kazıyıcı veritabanı bulunamadı; rakip bulguları doğrulanamadı.",
    };
  }

  let db: DatabaseSync | null = null;
  try {
    db = new DatabaseSync(scraperDbPath, { readOnly: true });
    return readCompetitorInsights(db, cleanHandles);
  } catch (err) {
    console.warn("[Competitor Live Insights Error]", err);
    return {
      activeOutliers: [],
      summaryNote: "Rakip veritabanı okuma hatası; rakip bulguları doğrulanamadı.",
    };
  } finally {
    try {
      db?.close();
    } catch {}
  }
}
