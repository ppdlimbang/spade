import pg from 'pg';

const required = ['DATABASE_URL'];
for (const key of required) if (!process.env[key]) throw new Error(`Tetapkan ${key} dalam environment setempat.`);

const source = [];
let nextPageToken = '';
do {
  const pageUrl = new URL('https://firestore.googleapis.com/v1/projects/ebuletin-63dac/databases/(default)/documents/activities');
  pageUrl.searchParams.set('pageSize', '300');
  if (nextPageToken) pageUrl.searchParams.set('pageToken', nextPageToken);
  if (process.env.FIREBASE_API_KEY) pageUrl.searchParams.set('key', process.env.FIREBASE_API_KEY);
  const response = await fetch(pageUrl);
  if (!response.ok) throw new Error(`Firestore REST gagal (${response.status}): ${await response.text()}`);
  const page = await response.json();
  source.push(...(page.documents || []));
  nextPageToken = page.nextPageToken || '';
} while (nextPageToken);
console.log(`Firestore: ${source.length} rekod dibaca.`);

function field(value) {
  if (!value) return null;
  if ('stringValue' in value) return value.stringValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('timestampValue' in value) return value.timestampValue;
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) return (value.arrayValue.values || []).map(field);
  if ('mapValue' in value) return Object.fromEntries(Object.entries(value.mapValue.fields || {}).map(([key, item]) => [key, field(item)]));
  return null;
}

const records = source.map(document => {
  const raw = Object.fromEntries(Object.entries(document.fields || {}).map(([key, value]) => [key, field(value)]));
  return {
    id: document.name.split('/').pop(),
    tajuk: String(raw.tajuk || ''), sektor: String(raw.sektor || ''), tempat: String(raw.tempat || ''),
    mula: String(raw.mula || ''), tamat: String(raw.tamat || raw.mula || ''), tarikh: String(raw.tarikh || raw.mula || ''),
    penerangan: String(raw.penerangan || ''), pic: String(raw.pic || ''), likes: Number(raw.likes || 0),
    timestamp_asal: raw.timestampAsal == null ? null : String(raw.timestampAsal)
  };
});

const { Client } = pg;
const client = new Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const sourceIds = records.map(row => row.id);
  const before = await client.query('SELECT count(*)::int AS count FROM public.activities WHERE id = ANY($1::text[])', [sourceIds]);
  console.log(`Neon sebelum migrasi: ${before.rows[0].count} daripada ${source.length} ID sumber sudah wujud.`);
  await client.query('BEGIN');
  let imported = 0;
  for (let offset = 0; offset < records.length; offset += 100) {
    const batch = records.slice(offset, offset + 100);
    const values = [];
    const tuples = batch.map((row, index) => {
      const start = index * 11;
      values.push(row.id, row.tajuk, row.sektor, row.tempat, row.mula, row.tamat, row.tarikh, row.penerangan, row.pic, row.likes, row.timestamp_asal);
      return `(${Array.from({ length: 11 }, (_, field) => `$${start + field + 1}`).join(', ')})`;
    });
    const result = await client.query(`INSERT INTO public.activities (id, tajuk, sektor, tempat, mula, tamat, tarikh, penerangan, pic, likes, timestamp_asal) VALUES ${tuples.join(', ')} ON CONFLICT (id) DO NOTHING`, values);
    imported += result.rowCount;
  }
  await client.query('COMMIT');
  const after = await client.query('SELECT count(*)::int AS count FROM public.activities WHERE id = ANY($1::text[])', [sourceIds]);
  console.log(`Neon selepas migrasi: ${after.rows[0].count} daripada ${source.length} ID sumber wujud; ${imported} ditambah, ${records.length - imported} dilangkau.`);
  if (after.rows[0].count !== new Set(sourceIds).size) throw new Error('Kiraan ID sumber dan Neon tidak sepadan. Semak rekod sebelum mengulang migrasi.');
  console.log('Semakan kiraan lulus. URL Google Drive dikekalkan; tiada foto disalin.');
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  throw error;
} finally {
  await client.end();
}
