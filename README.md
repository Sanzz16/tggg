# Wokwi Glass Manager

Dashboard bergaya Apple iOS 26 Liquid Glass untuk mengelola project Wokwi lokal, mengedit file, dan menjalankan simulasi melalui Wokwi CLI.

## Fitur
- Login dashboard dengan password dari `.env`
- Import project ZIP (maks. 20 MB)
- Daftar project, pencarian, dan file browser
- Edit dan simpan file teks seperti `.ino`, `.json`, dan `.toml`
- Simulasi melalui Wokwi CLI dengan output log
- Export project kembali menjadi ZIP
- Token Wokwi disimpan di memori backend selama proses server aktif (atau dari `.env`)

## Jalankan di Android / Termux atau komputer
Perlu Node.js 20 atau lebih baru.

```bash
npm install
cp .env.example .env
nano .env
npm start
```

Ubah `DASHBOARD_PASSWORD` di `.env` menjadi password pribadi. Buka `http://localhost:3000`.

## Wokwi CI Token
1. Buka https://wokwi.com/dashboard/ci
2. Buat token CI.
3. Masukkan token pada menu Settings di dashboard, atau isi `WOKWI_CLI_TOKEN` di `.env`.
4. Jangan bagikan token ke orang lain dan jangan commit file `.env` ke GitHub.

## Persyaratan simulasi
Wokwi CLI tidak meng-compile sketch Arduino secara otomatis. Project harus memiliki:
- `diagram.json`
- `wokwi.toml`
- Firmware yang sudah di-compile dan sesuai path di `wokwi.toml`.

Contoh `wokwi.toml` untuk Arduino Uno:

```toml
[wokwi]
version = 1
firmware = "build/sketch.ino.hex"
```

Compile firmware menggunakan Arduino CLI / toolchain yang sesuai sebelum menekan **Run simulation**. Wokwi CLI dijalankan dari backend dan harus sudah terpasang pada mesin server:

```bash
curl -L https://wokwi.com/ci/install.sh | sh
```

Lalu pastikan `wokwi-cli` tersedia di PATH. Dokumentasi: https://docs.wokwi.com/wokwi-ci/cli-usage dan https://docs.wokwi.com/vscode/project-config.

## Batasan penting
- Token Wokwi CLI adalah token untuk menjalankan simulasi CI/CLI. Token ini bukan API untuk menerbitkan project langsung ke akun Wokwi.
- Dashboard ini mengelola file project di folder `data/projects` pada server ini. Project tidak otomatis tersinkron ke akun Wokwi.
- Jangan deploy ke internet publik tanpa menambahkan autentikasi produksi, HTTPS, rate limiting, dan pembatasan akses. Password dashboard saat ini adalah proteksi sederhana untuk penggunaan pribadi.
- Server harus berjalan di mesin yang sama dengan Wokwi CLI. Jika di-host di VPS, install Wokwi CLI dan firmware build toolchain pada VPS tersebut.
