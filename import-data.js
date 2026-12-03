import { subscribeAuth, signIn, logOut, isStaff, importLegacyActivities } from './firebase-client.js';

const loginForm = document.getElementById('loginForm');
const emailInput = document.getElementById('email');
const passwordInput = document.getElementById('password');
const staffState = document.getElementById('staffState');
const importPanel = document.getElementById('importPanel');
const fileInput = document.getElementById('csvFile');
const confirmInput = document.getElementById('confirmImport');
const importButton = document.getElementById('importButton');
const logoutButton = document.getElementById('logoutButton');
const preview = document.getElementById('preview');
const statusBox = document.getElementById('status');

let currentStaff = false;
let parsedRecords = [];

function showStatus(message, type = 'info') {
  statusBox.textContent = message;
  statusBox.className = `show ${type}`;
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const input = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(value => value.trim() !== '')) rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  if (row.some(value => value.trim() !== '')) rows.push(row);
  return rows;
}

function findColumn(headers, label) {
  const key = label.toLowerCase();
  return headers.findIndex(value => value.trim().toLowerCase() === key);
}

function readRecords(csvText) {
  const rows = parseCsv(csvText);
  if (rows.length < 2) throw new Error('CSV tiada rekod untuk diimport.');
  const headers = rows.shift().map(value => value.trim());
  const column = {
    id: findColumn(headers, 'ID'),
    timestamp: findColumn(headers, 'Timestamp'),
    title: findColumn(headers, 'Tajuk Program/Aktiviti'),
    sector: findColumn(headers, 'Sektor/Unit'),
    start: findColumn(headers, 'Tarikh Mula'),
    end: findColumn(headers, 'Tarikh Tamat'),
    place: findColumn(headers, 'Tempat'),
    description: findColumn(headers, 'Justifikasi & Penerangan'),
    images: findColumn(headers, 'Gambar (URLs)'),
    likes: headers.findIndex(value => /^(likes|suka)$/i.test(value.trim()))
  };
  if (column.likes < 0) column.likes = headers.findIndex(value => !value.trim());
  const required = ['id', 'title', 'sector', 'start', 'place', 'description'];
  if (required.some(key => column[key] < 0)) throw new Error('Nama lajur CSV tidak sepadan dengan eksport SPaDe.');

  const ids = new Set();
  const records = rows.map((cells, index) => {
    const value = key => column[key] < 0 ? '' : (cells[column[key]] || '').trim();
    const id = value('id');
    const mula = value('start');
    const tamat = value('end') || mula;
    const tajuk = value('title');
    const sektor = value('sector');
    const tempat = value('place');
    const penerangan = value('description');
    if (!id || id.includes('/') || !mula || !tajuk || !sektor || !tempat) throw new Error(`Rekod CSV baris ${index + 2} tiada ID, tajuk, sektor, tarikh atau tempat.`);
    if (ids.has(id)) throw new Error(`ID pendua ditemui dalam CSV: ${id}`);
    if (tajuk.length > 200 || tempat.length > 200 || penerangan.length > 5000) throw new Error(`Nilai melebihi had Firestore Rules pada baris ${index + 2}.`);
    ids.add(id);
    const pic = value('images').split(/\s*,\s*/).filter(Boolean).join(',');
    const likesValue = Number.parseInt(value('likes'), 10);
    return { id, tajuk, sektor, mula, tamat, tarikh: mula, tempat, penerangan, pic, likes: Number.isFinite(likesValue) ? likesValue : 0, timestampAsal: value('timestamp') };
  });
  return records;
}

function renderPreview(records) {
  const sample = records.slice(0, 5);
  preview.innerHTML = `<p class="hint">${records.length} rekod sah. Pratonton lima rekod pertama:</p><table><thead><tr><th>Tarikh</th><th>Tajuk</th><th>Sektor</th><th>Gambar</th></tr></thead><tbody>${sample.map(record => `<tr><td>${escapeHtml(record.mula)}</td><td>${escapeHtml(record.tajuk)}</td><td>${escapeHtml(record.sektor)}</td><td>${record.pic ? record.pic.split(',').length : 0}</td></tr>`).join('')}</tbody></table>`;
  refreshImportButton();
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
}

function refreshImportButton() {
  importButton.disabled = !currentStaff || !parsedRecords.length || !confirmInput.checked;
}

subscribeAuth(async user => {
  currentStaff = false;
  if (!user) {
    staffState.textContent = 'Log masuk menggunakan akaun staf SPaDe untuk mengesahkan kebenaran import.';
    importPanel.classList.add('hidden');
    logoutButton.classList.add('hidden');
    loginForm.classList.remove('hidden');
    refreshImportButton();
    return;
  }
  try {
    currentStaff = await isStaff(user);
  } catch (error) {
    staffState.textContent = `Tidak dapat mengesahkan akaun staf: ${error.message}`;
  }
  if (currentStaff) {
    staffState.textContent = `Disahkan sebagai staf: ${user.email || user.uid}`;
    importPanel.classList.remove('hidden');
    logoutButton.classList.remove('hidden');
    loginForm.classList.add('hidden');
  } else {
    staffState.textContent = 'Akaun ini belum mempunyai akses staf SPaDe. Import tidak dibenarkan.';
    importPanel.classList.add('hidden');
    loginForm.classList.add('hidden');
    logoutButton.classList.remove('hidden');
  }
  refreshImportButton();
});

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  try {
    await signIn(emailInput.value, passwordInput.value);
    passwordInput.value = '';
    showStatus('Log masuk berjaya. Sistem sedang mengesahkan kebenaran staf.', 'info');
  } catch (error) {
    showStatus(`Log masuk gagal: ${error.message}`, 'error');
  }
});

logoutButton.addEventListener('click', async () => {
  await logOut();
  parsedRecords = [];
  fileInput.value = '';
  confirmInput.checked = false;
  preview.replaceChildren();
  showStatus('Anda telah log keluar.', 'info');
});

fileInput.addEventListener('change', async () => {
  parsedRecords = [];
  confirmInput.checked = false;
  preview.replaceChildren();
  const file = fileInput.files?.[0];
  if (!file) { refreshImportButton(); return; }
  try {
    parsedRecords = readRecords(await file.text());
    renderPreview(parsedRecords);
    showStatus(`${parsedRecords.length} rekod sedia untuk disemak.`, 'info');
  } catch (error) {
    showStatus(`CSV tidak dapat diproses: ${error.message}`, 'error');
  }
});

confirmInput.addEventListener('change', refreshImportButton);

importButton.addEventListener('click', async () => {
  if (!currentStaff || !confirmInput.checked || !parsedRecords.length) return;
  importButton.disabled = true;
  importButton.textContent = 'Sedang import…';
  try {
    const result = await importLegacyActivities(parsedRecords);
    showStatus(`Import selesai: ${result.imported} rekod dimasukkan, ${result.skipped} rekod dengan ID sedia ada dilangkau.`, 'success');
  } catch (error) {
    showStatus(`Import gagal: ${error.message}`, 'error');
  } finally {
    importButton.textContent = 'Import ke Firestore';
    refreshImportButton();
  }
});
