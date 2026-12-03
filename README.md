# SPaDe

SPaDe menggunakan laman berasingan mengikut enam tab asal. Navigasi halaman
berkongsi gaya, log masuk dan logik data.

## Halaman

- `index.html`: Feed eBuletin
- `pengisian.html`: Pengisian
- `tetapan.html`: Tetapan dan pengurusan rekod
- `analitik.html`: Analitik
- `muat-turun.html`: Muat Turun, Buletin Book dan OPR
- `kenali.html`: Kenali SPaDe dan maklum balas

`spade.css` dan `spade.js` ialah aset bersama. `firebase-client.js` menyediakan
akses Firestore, Firebase Authentication dan Firebase Storage. `SPaDe.html` dikekalkan sebagai
sumber asal sebelum pemisahan. Jalankan `node split-spade.mjs` untuk menjana
semula enam halaman serta aset bersama daripada sumber tersebut.

## Pratonton

Hidangkan folder ini melalui HTTP/HTTPS dan buka `index.html` (jangan gunakan
`file://`). Contoh URL setempat: `http://localhost:4173/`.

## Firebase

Aktiviti disimpan dalam koleksi `activities`; maklum balas disimpan dalam
`feedback`. Semua orang boleh membaca. Penambahan, suntingan dan pemadaman
aktiviti memerlukan pengguna yang mempunyai dokumen `staff/{uid}`.

1. Dalam Firebase Console, aktifkan **Authentication > Email/Password** dan
   tambah akaun staf melalui **Authentication > Users**.
2. Dalam Firestore, cipta dokumen `staff/{uid}` dengan UID akaun itu. Tambah
   medan `role` jenis String bernilai `admin`.
3. Terbitkan kandungan [firestore.rules](firestore.rules) di tab Firestore **Rules**.
4. Aktifkan Firebase Storage dan terbitkan [storage.rules](storage.rules) di tab Storage **Rules**.
   Rules membenarkan orang awam melihat gambar program; muat naik dan pemadaman hanya
   dibenarkan kepada staf yang mempunyai dokumen `staff/{uid}`.
5. Log masuk melalui butang **Log masuk staf**.

Rekod teks boleh disimpan pada pelan Spark. Simpanan gambar awan menggunakan
Firebase Storage dan memerlukan pelan Blaze serta bucket Storage yang aktif.
Blaze ialah pelan bayar mengikut penggunaan; tetapkan amaran bajet dan semak
harga lokasi bucket sebelum mengaktifkannya. Muat naik gambar dikecilkan kepada
JPEG sebelum dihantar. Muat naik PDF tidak disediakan. Maklum balas awam boleh
dihantar dengan sekatan medan dalam Firestore Rules.

## Import data lama

1. Jalankan laman setempat melalui HTTP/HTTPS dan buka `import-data.html`.
2. Log masuk menggunakan akaun staf SPaDe yang mempunyai dokumen `staff/{uid}`.
3. Pilih fail CSV eksport lama, semak pratonton dan tandakan pengesahan sebelum import.
4. Rekod menggunakan ID asal CSV; ID yang telah wujud akan dilangkau. Pautan gambar
   Google Drive daripada lajur `Gambar (URLs)` disimpan pada medan `pic`.

Import ini menggunakan Firestore Web SDK dan Security Rules projek. Ia tidak
memuat naik ZIP gambar ke Firebase Storage.

`app.js`, `styles.css`, `split-pages.mjs` dan `preview-check.mjs` ialah fail lama
untuk versi multi-halaman terdahulu dan tidak digunakan oleh halaman baharu.
