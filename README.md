# SPaDe

SPaDe ialah laman eBuletin statik GitHub Pages untuk Pejabat Pendidikan Daerah Limbang. Neon menyediakan pangkalan data, pengesahan staf, API REST dan simpanan gambar/PDF.

## Halaman

- `index.html`: Feed eBuletin
- `pengisian.html`: Pengisian
- `tetapan.html`: Tetapan dan pengurusan rekod
- `analitik.html`: Analitik
- `muat-turun.html`: Buletin, OPR dan CSV
- `kenali.html`: Maklumat dan maklum balas
- `import-data.html`: Import CSV untuk staf

## Backend: Neon

### Sediakan projek

1. Cipta projek Neon Free di rantau **AWS Asia Pacific (Singapore)**. Neon Object Storage dan Functions kini tersedia di rantau Singapura.
2. Pasang Neon CLI dan sambungkan folder ini kepada projek:

   ```powershell
   npm install
   npm install -g neon
   neon login
   neon link
   ```

3. `neon.ts` mengaktifkan Managed Better Auth, Data API, bucket awam `spade-media` dan Function `signupload`. Sambungkan CLI ke projek Singapore anda, kemudian jalankan `neon deploy`; CLI menyediakan URL servis dan kelayakan storan dalam `.env.local`.
4. Dalam Neon SQL Editor, jalankan kandungan `neon/schema.sql`.
5. Dalam `backend-client.js`, gantikan empat nilai `GANTIKAN_*` dengan Data API URL, Auth URL, Function URL dan endpoint storan daripada Neon. URL bucket awam mesti berakhir dengan `/spade-media`.
6. Dalam Neon Auth, benarkan origin `https://ppdlimbang.github.io` dan aktifkan log masuk e-mel/kata laluan. Buat akaun staf dan tambahkan ID pengguna serta e-mel ke jadual `public.staff` melalui SQL Editor.
7. Untuk pangkalan data sedia ada, jalankan `neon/migrations/20261208_public_activity_submissions.sql` dalam Neon SQL Editor. Penghantaran aktiviti dan lampiran kini dibenarkan tanpa log masuk; suntingan, pemadaman dan import masih memerlukan staf.

### CORS untuk upload terus dari pelayar

Presigned URL membolehkan pelayar memuat naik fail terus ke Object Storage tanpa mendedahkan kunci storan. Tetapkan CORS bucket kepada origin GitHub Pages sahaja menggunakan `neon/storage-cors.json`:

```powershell
aws s3api put-bucket-cors --bucket spade-media --cors-configuration file://neon/storage-cors.json --endpoint-url $env:AWS_ENDPOINT_URL_S3
```

Perintah ini menggunakan kelayakan `AWS_*` setempat daripada `neon env pull`. Ia hanya membenarkan PUT dari `https://ppdlimbang.github.io`.

### Had lampiran dan keselamatan

- Maksimum empat gambar JPEG/PNG/WebP, 5 MB setiap satu, dan satu PDF, 10 MB.
- Function mengesahkan had jenis, saiz dan slot sebelum mengeluarkan presigned URL sah lima minit. Penghantaran rekod dan lampiran tidak memerlukan log masuk; pemadaman lampiran masih mengesahkan JWT dan status staf.
- Kelayakan S3 dan sambungan pangkalan data hanya digunakan oleh Neon Function. Jangan salin nilai tersebut ke repo atau `backend-client.js`.
- `activities` dan `feedback` boleh dibaca umum. Aktiviti boleh dihantar tanpa log masuk; suntingan, pemadaman dan import memerlukan staf. Maklum balas awam disemak dengan kekangan SQL.
- `firebase-client.js` dan `firestore.rules` dikekalkan sebagai rollback sehingga pertukaran Neon disahkan.

### Had percuma dan anggaran trafik

Neon Free menyertakan 1 GB Postgres, 5 GB Object Storage, 100 CU-hours dan kuota Function mengikut pelan semasa. Anggaran berikut andaian setiap muatan rekod JSON 100 KB dan setiap pembaca memuat turun satu gambar 300 KB bagi setiap satu daripada 20 artikel terkini. Egress gambar sebenar bergantung pada berapa banyak kad digulung pengguna; 4 gambar dalam paparan penuh akan menggunakan empat kali anggaran media ini.

| Kunjungan sehari | Data rekod (30 hari) | 20 imej pratonton bagi setiap kunjungan | Anggaran jumlah |
|---:|---:|---:|---:|
| 100 | ~0.3 GB/bulan | ~7.2 GB/bulan | ~7.5 GB/bulan |
| 500 | ~1.5 GB/bulan | ~36 GB/bulan | ~37.5 GB/bulan |

Ini menunjukkan laman berita yang kerap dibaca boleh melepasi kuota egress percuma jika semua thumbnail disajikan terus dari Neon. Cache browser 5 minit dan lazy loading mengurangkan bacaan semula, tetapi anggaran trafik bergantung pada sesi dan skrol. Pantau Usage di Neon Console sebelum memindahkan semua trafik produksi. Gambar lama yang masih pautan Google Drive tidak menggunakan Object Storage Neon.

## Migrasi Firestore

Skrip `scripts/migrate-from-firestore.mjs` membaca koleksi awam `activities`, mengekalkan ID, likes, tarikh dan pautan Drive, melangkau rekod sedia ada, kemudian membandingkan jumlah rekod.

1. `neon env pull` menyimpan `DATABASE_URL` dalam `.env.local`. Jika Firestore REST meminta API key, set `FIREBASE_API_KEY` dalam `.env.local`. Jangan commit fail ini.
2. Pasang SDK Neon jika belum dipasang.
3. Jalankan:

   ```powershell
   npm run migrate:firestore
   ```

Skrip menggunakan sambungan admin `DATABASE_URL` hanya untuk migrasi setempat. Skrip tidak memindahkan foto Google Drive; foto kekal menggunakan URL asal dalam `pic`.

## Uji pertukaran backend

- Buka keenam-enam halaman utama dan `import-data.html`; semak bilangan 89 rekod, carian, penapis, analitik, buku suku tahun, OPR dan eksport CSV.
- Pastikan muatan rekod hanya diminta sekali dan navigasi antara halaman menggunakan cache sesi lima minit.
- Log masuk staf, kemudian cuba kata laluan salah; semak mesej ralat.
- Hantar aktiviti tanpa log masuk; sahkan teks, gambar dan PDF muncul. Pastikan suntingan dan pemadaman masih meminta akaun staf.
- Tambah aktiviti dengan empat gambar, kemudian satu lagi dengan PDF. Sahkan paparan feed, butiran, suntingan teks dan pemadaman rekod/lampiran.
- Hantar maklum balas tanpa log masuk dan sahkan ia muncul dalam senarai.
- Import CSV sebagai staf dan pastikan ID yang wujud dilangkau.
- Cuba permintaan kemas kini dan padam tanpa JWT kepada Data API dan sahkan respons 401/403.
- Semak repo untuk memastikan tiada rahsia Neon atau kelayakan Object Storage.

## Had kerja tambahan

Cadangan di luar pertukaran backend: likes kekal selepas refresh memerlukan jadual serta polisi anti-manipulasi; thumbnail feed sedia ada sudah dimuat secara lazy; pautan artikel unik memerlukan routing/URL halaman dan metadata perkongsian. Ketiga-tiganya bukan sebahagian daripada pertukaran storan ini.
