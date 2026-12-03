import { createRemoteJWKSet, jwtVerify } from 'jose';
import { Pool } from 'pg';
import { S3Client, DeleteObjectsCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { PutObjectCommand } from '@aws-sdk/client-s3';

const BUCKET = 'spade-media';
const ORIGIN = 'https://ppdlimbang.github.io';
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 3 });
const jwks = createRemoteJWKSet(new URL(process.env.NEON_AUTH_JWKS_URL));
const issuer = new URL(process.env.NEON_AUTH_BASE_URL).origin;
const s3 = new S3Client({
  region: process.env.AWS_REGION,
  endpoint: process.env.AWS_ENDPOINT_URL_S3,
  forcePathStyle: true,
  credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY }
});

function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': ORIGIN, 'vary': 'Origin' } });
}

async function identity(request) {
  const match = /^Bearer\s+(.+)$/i.exec(request.headers.get('authorization') || '');
  if (!match) return null;
  try {
    const { payload } = await jwtVerify(match[1], jwks, { algorithms: ['EdDSA'], issuer });
    if (!payload.sub || payload.role !== 'authenticated') return null;
    const { rows } = await pool.query('SELECT 1 FROM public.staff WHERE user_id = $1', [payload.sub]);
    return rows.length ? String(payload.sub) : null;
  } catch { return null; }
}

function safeKeyFromUrl(value) {
  try {
    const url = new URL(value);
    const endpoint = new URL(process.env.AWS_ENDPOINT_URL_S3);
    if (url.origin !== endpoint.origin) return null;
    const prefix = `/${BUCKET}/`;
    if (!url.pathname.startsWith(prefix)) return null;
    const key = decodeURIComponent(url.pathname.slice(prefix.length));
    return /^activities\/\d{4}\/[0-9a-f-]+\.(?:jpg|png|webp|pdf)$/i.test(key) ? key : null;
  } catch { return null; }
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: {
      'access-control-allow-origin': ORIGIN, 'access-control-allow-methods': 'POST, OPTIONS',
      'access-control-allow-headers': 'authorization, content-type', 'access-control-max-age': '86400'
    } });
    if (request.headers.get('origin') && request.headers.get('origin') !== ORIGIN) return json({ error: 'Origin tidak dibenarkan.' }, 403);
    if (request.method !== 'POST') return json({ error: 'Kaedah tidak dibenarkan.' }, 405);
    const userId = await identity(request);
    if (!userId) return json({ error: 'Log masuk staf diperlukan.' }, 403);

    let body;
    try { body = await request.json(); } catch { return json({ error: 'JSON tidak sah.' }, 400); }
    if (url.pathname.endsWith('/sign-upload')) {
      const { activityId, kind, contentType, slot, fileSize } = body || {};
      const imageTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
      if (!activityId || !Number.isInteger(Number(slot)) || !['image', 'pdf'].includes(kind)) return json({ error: 'Maklumat fail tidak sah.' }, 400);
      if (kind === 'image' && (!imageTypes.has(contentType) || Number(slot) < 1 || Number(slot) > 4)) return json({ error: 'Maksimum empat gambar JPEG, PNG atau WebP.' }, 400);
      if (kind === 'pdf' && (contentType !== 'application/pdf' || Number(slot) !== 1)) return json({ error: 'Hanya satu fail PDF dibenarkan.' }, 400);
      const maximum = kind === 'pdf' ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
      if (!Number.isInteger(Number(fileSize)) || Number(fileSize) < 1 || Number(fileSize) > maximum) return json({ error: `Saiz ${kind === 'pdf' ? 'PDF' : 'gambar'} melebihi had.` }, 413);
      const exists = await pool.query('SELECT 1 FROM public.activities WHERE id = $1', [activityId]);
      if (!exists.rowCount) return json({ error: 'Rekod tidak ditemui.' }, 404);
      const extension = kind === 'pdf' ? 'pdf' : ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' })[contentType];
      const key = `activities/${new Date().getUTCFullYear()}/${crypto.randomUUID()}.${extension}`;
      const uploadUrl = await getSignedUrl(s3, new PutObjectCommand({ Bucket: BUCKET, Key: key, ContentType: contentType, ContentLength: Number(fileSize), CacheControl: 'public, max-age=31536000, immutable' }), { expiresIn: 300 });
      await pool.query(`INSERT INTO public.activity_media_uploads (activity_id, kind, slot, object_key)
        VALUES ($1, $2, $3, $4)
        ON CONFLICT (activity_id, kind, slot) DO UPDATE SET object_key = EXCLUDED.object_key, created_at = now()`, [activityId, kind, Number(slot), key]);
      return json({ uploadUrl, key });
    }

    if (url.pathname.endsWith('/delete-assets')) {
      if (!body?.id) return json({ error: 'ID rekod diperlukan.' }, 400);
      const { rows } = await pool.query('SELECT pic, media, documents FROM public.activities WHERE id = $1', [body.id]);
      if (!rows.length) return json({ deleted: 0 });
      const reservations = await pool.query('SELECT object_key FROM public.activity_media_uploads WHERE activity_id = $1', [body.id]);
      const candidates = [
        ...(String(rows[0].pic || '').split(/\n|,(?=\s*https?:\/\/)/).map(value => value.trim())),
        ...((Array.isArray(rows[0].media) ? rows[0].media : []).map(item => item.url)),
        ...((Array.isArray(rows[0].documents) ? rows[0].documents : []).map(item => item.url)),
        ...reservations.rows.map(item => `${process.env.AWS_ENDPOINT_URL_S3.replace(/\/$/, '')}/${BUCKET}/${item.object_key}`)
      ].map(safeKeyFromUrl).filter(Boolean);
      const keys = [...new Set(candidates)];
      if (!keys.length) return json({ deleted: 0 });
      await s3.send(new DeleteObjectsCommand({ Bucket: BUCKET, Delete: { Objects: keys.map(Key => ({ Key })), Quiet: true } }));
      return json({ deleted: keys.length });
    }
    return json({ error: 'Laluan tidak ditemui.' }, 404);
  }
};
