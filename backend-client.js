// Public Neon endpoints only. Never put database or Object Storage credentials here.
const NEON = {
  dataApiUrl: 'https://GANTIKAN_DATA_API_URL/rest/v1',
  authUrl: 'https://GANTIKAN_AUTH_URL',
  signUploadUrl: 'https://GANTIKAN_FUNCTION_URL',
  bucketBaseUrl: 'https://GANTIKAN_STORAGE_ENDPOINT/spade-media'
};

const { createClient } = await import('https://esm.sh/@neondatabase/neon-js@0.1.0?bundle');
const neon = createClient({
  auth: { url: NEON.authUrl, allowAnonymous: true },
  dataApi: { url: NEON.dataApiUrl }
});

const CACHE_MS = 5 * 60 * 1000;
const CACHE_KEY = 'spade-neon-snapshot-v1';
const listeners = new Set();
let currentUser = null;
let authStarted = false;
let authResolved = false;
let authPoll = null;
const inFlight = new Map();

function normalizeError(error) {
  const message = String(error?.message || error || 'Ralat Neon.');
  const normalized = new Error(message);
  const code = String(error?.code || error?.error?.code || '').toLowerCase();
  normalized.code = /unauthorized|origin|domain/.test(code) ? 'auth/unauthorized-domain' :
    /disabled|not.?allowed/.test(code) ? 'auth/operation-not-allowed' : 'auth/invalid-credential';
  return normalized;
}

function notifyAuth(user, force = false) {
  const next = user ? { uid: user.id || user.uid, email: user.email || '' } : null;
  if (!force && (currentUser?.uid || null) === (next?.uid || null) && (currentUser?.email || '') === (next?.email || '')) return;
  currentUser = next;
  listeners.forEach(callback => callback(currentUser));
}

async function refreshAuth() {
  try {
    const result = await neon.auth.getSession();
    notifyAuth(result?.data?.user || result?.data?.session?.user || null, !authResolved);
  } catch {
    notifyAuth(null, !authResolved);
  }
  authResolved = true;
}

export function subscribeAuth(callback) {
  listeners.add(callback);
  if (!authStarted) {
    authStarted = true;
    refreshAuth();
    authPoll = window.setInterval(refreshAuth, 5000);
  } else callback(currentUser);
  return () => {
    listeners.delete(callback);
    if (!listeners.size && authPoll) { window.clearInterval(authPoll); authPoll = null; authStarted = false; authResolved = false; }
  };
}

export async function signIn(email, password) {
  try {
    const result = await neon.auth.signIn.email({ email: String(email || '').trim(), password });
    if (result?.error) throw result.error;
    const user = result?.data?.user || (await neon.auth.getSession())?.data?.user;
    if (!user) throw new Error('Log masuk tidak memulangkan pengguna.');
    notifyAuth(user);
    return { uid: user.id, email: user.email };
  } catch (error) { throw normalizeError(error); }
}

export async function logOut() {
  await neon.auth.signOut();
  notifyAuth(null);
}

export async function isStaff(user) {
  if (!user?.uid) return false;
  const { data, error } = await neon.from('staff').select('user_id').eq('user_id', user.uid).maybeSingle();
  if (error) throw error;
  return !!data;
}

function readCache() {
  try {
    const value = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null');
    if (value && Date.now() - value.savedAt < CACHE_MS) return value.data;
  } catch { /* Ignore unavailable or malformed session storage. */ }
  return null;
}

function writeCache(data) {
  try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ savedAt: Date.now(), data })); } catch { /* Cache is optional. */ }
}

function clearCache() {
  try {
    sessionStorage.removeItem(CACHE_KEY);
  } catch { /* Cache is optional. */ }
  inFlight.clear();
}

async function getSnapshot() {
  const cached = readCache();
  if (cached) return cached;
  if (inFlight.has('snapshot')) return inFlight.get('snapshot');
  const request = neon.rpc('get_spade_public_data').then(({ data, error }) => {
    if (error) throw error;
    const snapshot = Array.isArray(data) ? data[0] : data;
    const value = {
      activities: (snapshot?.activities || []).map(row => ({ ...row, pic: row.pic || '', likes: Number(row.likes || 0) })),
      feedback: (snapshot?.feedback || []).map(row => ({ id: row.id, nama: row.name, penarafan: row.rating, ulasan: row.text, tarikh: row.tarikh }))
    };
    writeCache(value);
    return value;
  }).finally(() => inFlight.delete('snapshot'));
  inFlight.set('snapshot', request);
  return request;
}

export function getSpadeActivities() {
  return getSnapshot().then(snapshot => snapshot.activities);
}

function recordValues(values) {
  return {
    tajuk: String(values.tajuk || '').trim(), sektor: String(values.sektor || ''),
    tempat: String(values.tempat || '').trim(), mula: String(values.mula || ''),
    tamat: String(values.tamat || values.mula || ''), penerangan: String(values.penerangan || '').trim()
  };
}

async function requireStaff() {
  const user = currentUser || (await neon.auth.getSession())?.data?.user;
  const normalized = user ? { uid: user.id || user.uid, email: user.email || '' } : null;
  if (!normalized || !await isStaff(normalized)) throw new Error('Akaun ini belum diberikan akses staf.');
  return normalized;
}

export async function addSpadeActivity(values) {
  await requireStaff();
  const payload = { ...recordValues(values), tarikh: values.mula, pic: '', likes: 0, media: [], documents: [] };
  const { data, error } = await neon.from('activities').insert(payload).select('id').single();
  if (error) throw error;
  clearCache();
  const id = data.id;
  if (Array.isArray(values.images) && values.images.length) {
    const assets = [];
    for (let i = 0; i < Math.min(values.images.length, 4); i++) {
      const image = values.images[i];
      const blob = await (await fetch(image.data)).blob();
      assets.push(await uploadSpadeMedia(id, new File([blob], image.name || `gambar-${i + 1}.jpg`, { type: 'image/jpeg' }), 'image', i + 1));
    }
    await updateSpadeActivityMedia(id, assets);
  }
  return id;
}

export async function updateSpadeActivity(id, values) {
  await requireStaff();
  const { data, error } = await neon.from('activities').update({ ...recordValues(values), tarikh: values.mula, updated_at: new Date().toISOString() }).eq('id', id).select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Rekod tidak ditemui atau akses ditolak.');
  clearCache();
}

async function token() {
  const value = await neon.auth.getJWTToken();
  if (!value) throw new Error('Sila log masuk semula.');
  return value;
}

export async function uploadSpadeMedia(activityId, file, kind, slot) {
  await requireStaff();
  const type = kind === 'pdf' ? 'application/pdf' : (file.type || 'image/jpeg');
  const maxBytes = kind === 'pdf' ? 10 * 1024 * 1024 : 5 * 1024 * 1024;
  if (file.size > maxBytes) throw new Error(kind === 'pdf' ? 'Saiz PDF maksimum 10 MB.' : 'Saiz gambar maksimum 5 MB.');
  const response = await fetch(NEON.signUploadUrl.replace(/\/$/, '') + '/sign-upload', {
    method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ activityId, contentType: type, kind, slot, fileName: file.name || '', fileSize: file.size })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Neon gagal menyediakan pautan muat naik.');
  const uploaded = await fetch(result.uploadUrl, { method: 'PUT', headers: { 'Content-Type': type }, body: file });
  if (!uploaded.ok) throw new Error(`Muat naik fail ke Neon gagal (${uploaded.status}).`);
  return { kind, name: file.name || (kind === 'pdf' ? 'dokumen.pdf' : 'gambar.jpg'), url: `${NEON.bucketBaseUrl.replace(/\/$/, '')}/${result.key}`, key: result.key, bytes: file.size, contentType: type };
}

export async function updateSpadeActivityMedia(id, media) {
  await requireStaff();
  const images = media.filter(item => item.kind === 'image');
  const documents = media.filter(item => item.kind === 'pdf');
  const pic = images.map(item => item.url).join('\n');
  const { data, error } = await neon.from('activities').update({ pic, media, documents, updated_at: new Date().toISOString() }).eq('id', id).select('id').maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Rekod tidak ditemui atau akses ditolak.');
  clearCache();
}

async function deleteActivityMedia(id) {
  const response = await fetch(NEON.signUploadUrl.replace(/\/$/, '') + '/delete-assets', {
    method: 'POST', headers: { Authorization: `Bearer ${await token()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ id })
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || 'Pemadaman media gagal.');
  return result;
}

export async function deleteSpadeActivity(id) {
  await requireStaff();
  await deleteActivityMedia(id);
  const { error } = await neon.from('activities').delete().eq('id', id);
  if (error) throw error;
  clearCache();
}

export async function getSpadeFeedback() {
  return getSnapshot().then(snapshot => snapshot.feedback);
}

export async function addSpadeFeedback(payload) {
  const row = { name: String(payload.nama || '').trim(), rating: Number(payload.penarafan), text: String(payload.ulasan || '').trim(), tarikh: new Date().toLocaleDateString('ms-MY') };
  const { error } = await neon.from('feedback').insert(row);
  if (error) throw error;
  clearCache();
}

export async function importLegacyActivities(records) {
  await requireStaff();
  const { data: existing, error: readError } = await neon.from('activities').select('id');
  if (readError) throw readError;
  const ids = new Set((existing || []).map(row => row.id));
  const fresh = records.filter(row => !ids.has(row.id));
  let imported = 0;
  for (let offset = 0; offset < fresh.length; offset += 100) {
    const batch = fresh.slice(offset, offset + 100).map(row => ({
      id: row.id, tajuk: row.tajuk, sektor: row.sektor, tempat: row.tempat,
      mula: row.mula, tamat: row.tamat || row.mula, tarikh: row.tarikh || row.mula,
      penerangan: row.penerangan || '', pic: row.pic || '', likes: Number(row.likes || 0),
      timestamp_asal: row.timestamp_asal || row.timestampAsal || null
    }));
    const { error } = await neon.from('activities').insert(batch);
    if (error) throw error;
    imported += batch.length;
  }
  clearCache();
  return { imported, skipped: records.length - imported };
}
