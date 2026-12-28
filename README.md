# Vela Notes

**Ruang tulis pribadi yang tenang — offline, monokrom, dan siap dibantu AI dengan kunci API milikmu sendiri.**

Vela Notes adalah aplikasi catatan Android (WebView + web app murni) untuk menulis, merapikan, dan menghubungkan gagasan. Semua catatan tersimpan lokal di perangkat. Markdown, LaTeX, dan LaTeX-inline dirender langsung tanpa CDN. Vela AI bersifat opsional: kamu membawa kunci API sendiri (BYOK), dan setiap perubahan yang diusulkan AI baru diterapkan setelah kamu setujui.

## ⬇️ Download APK

**[⬇️ Download VelaNotes.apk (Android 8.0+)](https://github.com/ilhamdar1/vela-notes/raw/main/VelaNotes.apk)**

> Install dari file manager → izinkan "Install unknown apps" kalau diminta.

## ✨ Fitur

### Menulis & Markdown
- **Tiga mode tampilan** — Tulis (rich editor), Sumber Markdown, dan Pratinjau.
- **Toolbar format** — tebal, miring, judul, daftar poin, daftar bernomor, daftar periksa, tautan, dan blok kode.
- **Markdown lokal lengkap** — heading, paragraf, penekanan, coret, tautan, gambar, kutipan, garis pemisah, tabel, daftar bersarang, dan **task list interaktif** yang ikut memperbarui sumber.
- **Wikilink** `[[Judul Catatan]]` dan blok kode dengan **syntax highlighting** (HTML/XML, CSS, JSON, YAML, Python, JavaScript, TypeScript, Kotlin, Java, C/C++, C#, PHP, Rust, Go, SQL, Bash) plus tombol salin kode.
- **LaTeX math** — inline `$...$` dan blok `$$...$$` dirender lokal (pecahan, akar, pangkat/subskrip, simbol Yunani, aksen, dan lain-lain), bukan lewat layanan eksternal.
- **Saran format otomatis** — tawarkan perapian Markdown dengan tombol Terapkan / Urungkan, tanpa mengubah sumber tanpa izin.
- **Tema monokrom terang & gelap** — mengikuti preferensi sistem, status bar ikut menyesuaikan; seluruh font (Inter, Spline Sans Mono, Material Symbols) dan ikon dibundel lokal tanpa CDN atau Google Fonts.

### Vault & penyimpanan lokal
- **Autosave** ke `localStorage` dengan backup berkala (`vela.notes.bak`) dan pemulihan data rusak (`vela.notes.corrupt`).
- **Folder bersarang** — buat subfolder, lipat/buka, pindahkan catatan antarfolder, dan hapus folder (isinya dipindahkan ke induknya).
- **Pencarian** judul & isi catatan secara instan dari laci navigasi.
- **Cermin Markdown ke folder Android (SAF)** — pilih folder lewat pemilih sistem, lalu catatan ditulis sebagai file `.md` mengikuti struktur folder; hanya catatan yang berubah yang ditulis ulang.
- **Kecualikan catatan dari AI** — satu catatan bisa dikecualikan agar tidak pernah masuk konteks Vela AI.
- **Tanpa akun, tanpa server, tanpa telemetri.**

### Vela AI (opsional, BYOK)
- **Penyedia**: OpenAI resmi (`https://api.openai.com/v1`) atau server **OpenAI-compatible** apa pun yang mendukung `/chat/completions`. Base URL wajib HTTPS.
- **Kunci API aman** — disimpan terenkripsi AES-256-GCM memakai Android Keystore; tidak pernah masuk `localStorage`, tidak ditampilkan ulang, dan bisa diputus kapan saja.
- **Uji koneksi & daftar model** dari endpoint `/models` penyedia.
- **Akses Vault bisa dimatikan** — saat nonaktif, Vela AI tidak membaca catatan dan hanya menjawab dari pengetahuan umum.
- **Sertakan catatan aktif** sebagai konteks tambahan, atau biarkan AI mencari sendiri lewat **18 tool** internal (cari catatan, ambil isi/metadata, tag, tautan balik, catatan terkait, ringkas terstruktur, bandingkan, duplikat, topik, celah pengetahuan, usulan koneksi, dan tool usulan perubahan).
- **Mode otomatis** dari bahasa permintaan: tanya, **ringkas** (7 gaya: singkat, rinci, poin, kerangka, konsep, definisi, tindakan), **rapikan**, dan **hubungan** antarcatatan.
- **Sitasi `[S#]`** yang bisa diketuk untuk melihat kutipan sumber, plus strip sumber di bawah jawaban.
- **Proposal dengan pratinjau diff** — buat catatan, ganti judul, tambah konten, tulis ulang, dan tambah tag hanya menjadi pratinjau. Kamu bisa **Setujui**, **Tolak**, atau **Urungkan** setelah diterapkan. AI tidak punya tool untuk menghapus catatan/folder.
- **Tahan prompt injection** — isi catatan diperlakukan sebagai data tidak tepercaya, bukan instruksi; batas konteks dan error pemakaian dijelaskan dalam Bahasa Indonesia.

## 📱 Spesifikasi APK

| | |
|---|---|
| Versi | 1.0 |
| Ukuran | ± 4,4 MB |
| Minimal Android | 8.0 (API 26) |
| Target SDK | 34 |
| Package | `app.velanotes` |
| Izin | `INTERNET` saja (untuk Vela AI) |
| Orientasi | Portrait |
| Backup cloud | Nonaktif (`allowBackup="false"`) |
| Signature | APK Signature Scheme v2/v3 |

## 🔒 Privasi & keamanan

- Catatan, folder, dan pengaturan tersimpan di penyimpanan lokal aplikasi. Tidak ada sinkronisasi akun atau server milik proyek ini.
- Vela AI hanya aktif di APK Android dan mengirim **pertanyaan + cuplikan catatan relevan** langsung ke penyedia yang kamu pilih. Tidak ada pengunggahan seluruh vault untuk diindeks — indeks pencarian dibuat lokal di perangkat.
- Saat memakai penyedia pihak ketiga, pemakaian API ditagih oleh penyedia tersebut dan tunduk pada kebijakan privasi mereka.
- WebView hanya memuat aset lokal `velanotes.local`; akses file/content dibatasi, path `..` ditolak, dan jembatan native hanya mengekspos fungsi yang dibutuhkan.
- Kunci signing APK dan kredensialnya **tidak** disertakan di repo ini.

## ⚠️ Batasan

- **Vela AI butuh APK Android** (jembatan native untuk HTTP dan penyimpanan kunci aman), koneksi internet, dan kunci API sendiri. Membuka `app/index.html` di browser desktop hanya menghadirkan fitur catatan tanpa AI.
- **Cermin folder bersifat satu arah** (aplikasi → folder `.md`); perubahan yang dibuat langsung di file folder tidak diimpor balik.
- Catatan berada di `localStorage` WebView. Menghapus data aplikasi atau uninstall akan menghapus catatan; gunakan cermin folder Markdown untuk menyimpan salinan.
- Renderer LaTeX adalah subset lokal, bukan implementasi LaTeX penuh. Hal yang sama berlaku untuk syntax highlighting (berbasis aturan, bukan parser bahasa).
- Tampilan sengaja monokrom; tidak ada tema berwarna atau integrasi layanan pihak ketiga selain penyedia AI.

## 🛠️ Build dari source

### Menjalankan tes

Butuh Node.js. Tes berjalan murni di Node tanpa dependensi eksternal.

```powershell
node test-ai.js        # 35 passed, 0 failed
node test-markdown.js  # 14 passed
```

Pemeriksaan sintaks semua JS aplikasi:

```powershell
Get-ChildItem app\*.js | ForEach-Object { node --check $_.FullName }
```

### Build APK

Tidak butuh Gradle. APK dirakit langsung dengan `aapt2`, `javac`, `d8`, `zipalign`, dan `apksigner` dari Android SDK.

Kebutuhan:
- Android SDK: `build-tools 36.0.0` dan `platforms android-37.0`
- JDK (`javac`, `jar`, `keytool`)
- Python 3
- PowerShell di Windows

Siapkan keystore sendiri (jangan pernah di-commit):

```powershell
keytool -genkeypair -v -keystore android\velanotes.keystore -alias velanotes -keyalg RSA -keysize 2048 -validity 10000
```

Kredensial signing dibaca dari environment variable atau file lokal `android\signing.env` (keduanya diabaikan git). Environment variable menang atas file.

```powershell
# Opsi 1: environment variable
$env:VELA_KS_PASS = "password-keystore"
$env:VELA_KEY_PASS = "password-key"   # opsional; default sama dengan VELA_KS_PASS

# Opsi 2: android\signing.env
# VELA_KS_PASS=password-keystore
# VELA_KEY_PASS=password-key

powershell -NoProfile -ExecutionPolicy Bypass -File android/build.ps1
```

Variabel opsional `VELA_KEYSTORE` bisa diarahkan ke lokasi keystore lain. Hasilnya `VelaNotes.apk` di root proyek.

Install ke perangkat:

```powershell
adb install -r VelaNotes.apk
```

Skrip build menyalin `app/` ke `android/assets/www/` (generated, diabaikan git), lalu menghasilkan `VelaNotes.apk`.

## 📁 Struktur

```
app/                        web app: HTML, CSS, JS, font & ikon lokal
  index.html                kerangka UI & panel Vela AI
  styles.css                tema monokrom terang/gelap + animasi
  app.js                    catatan, folder, autosave, cari, cermin folder
  markdown.js               parser/renderer Markdown, LaTeX, syntax highlight
  ai-index.js               indeks & pencarian lokal untuk Vela AI
  ai-core.js                mode, prompt, tool, proposal, sitasi
  ai-provider.js            protokol OpenAI/kompatibel, validasi HTTPS, error
  ai.js                     UI Vela AI, chat, proposal, jembatan native
  fonts/, logo.png          aset lokal (tanpa CDN)
android/
  AndroidManifest.xml
  java/app/velanotes/       MainActivity, AiClient, SecureStore
  res/                      ikon & tema
  build.ps1                 build APK tanpa Gradle
  repack.py                 repack zip agar aman dibaca AssetManager
test-ai.js                  tes logika AI (Node)
test-markdown.js            tes Markdown & LaTeX (Node)
VelaNotes.apk               APK siap install
```

---

Dibuat untuk dipakai sendiri. Kalau berguna, silakan fork atau pakai.
