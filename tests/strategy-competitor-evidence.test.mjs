import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { loader } from './growth-test-loader.mjs';

test('only manually supplied handles enter evidence; no unrelated fallback', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE scraped_media(platform TEXT,username TEXT,title TEXT,views INTEGER,likes INTEGER,comments INTEGER,url TEXT);
    INSERT INTO scraped_media VALUES
    ('instagram','elle_girilen','İlgili',100,10,2,'https://instagram.com/p/a'),
    ('youtube','ilgisiz','Çok popüler ama ilgisiz',9000000,50000,500,'https://youtube.com/watch?v=b');`);
  try {
    const { readCompetitorInsights } = loader()('src/lib/server/competitor-live-fetcher.ts');

    const empty = readCompetitorInsights(db, []);
    assert.deepEqual(empty.activeOutliers, []);
    assert.equal(empty.summaryNote, 'Karşılaştırılacak hesap girilmedi.');

    const missing = readCompetitorInsights(db, ['@bulunamayan']);
    assert.deepEqual(missing.activeOutliers, []);
    assert.equal(
      missing.summaryNote,
      'Girilen hesaplara ait doğrulanmış içerik verisi bulunamadı; rakip bulguları doğrulanamadı.',
    );

    const found = readCompetitorInsights(db, ['@elle_girilen']);
    assert.deepEqual(found.activeOutliers.map((row) => row.username), ['elle_girilen']);
    assert.doesNotMatch(found.summaryNote, /outlier.*analiz edildi/i);
    assert.match(found.summaryNote, /doğrulanmış outlier değildir/i);
  } finally {
    db.close();
  }
});
