# Scrape — NabungMas Gold Scraper

Scraper harga emas/perak dari banyak brand toko. Node.js CommonJS, satu folder per brand.

## Stack
- **puppeteer-extra** + **puppeteer-extra-plugin-stealth** (bypass anti-bot)
- **cheerio** (parsing HTML), **xlsx** (baca/tulis file harga), **axios** (POST ke backend)
- **node-cron** untuk mode terjadwal

## Struktur
```
run_all.js                  # orchestrator: jalankan semua scraper, + mode --cron
<brand>/scrape_<brand>.js   # satu scraper per folder brand
<brand>/<brand>.xlsx        # sumber harga (input + output)
```
Brand terdaftar: antam, antam-brankas, emaskita, emasku, gallery24, kinghalim, lotusarchi,
sampoerna, semar, stargold, dinar, tring, cukim, perak-cukim, emas-perhiasan, perak-perhiasan,
ubs, simba, antam-stock, gadjah, minigold, **public-gold**, **eoa-gold**, **wahyuredjo**,
**mr-gold**, **raja-emas**, **IloveGold**.

> Sumber data Antam (Nov 2026, situs baru logammulia.com Nuxt SPA):
> - `antam`: tabel harga beli di `https://logammulia.com/harga-emas` (section di-klik dulu),
>   buyback dasar dari kartu "Harga Jual Emas" di homepage (`logammulia.com/`).
> - `antam-brankas`: kartu harga homepage `logammulia.com/` → kategori `Emas Digital` (BRANKAS)
>   dan `BRANKAS Korporat`.

> Sumber data Mr Gold (statis, tanpa puppeteer): tabel `.mrg-table` di `https://mrgold.id/` —
> kolom 1 berat, kolom 2 BELI, kolom 3 BUYBACK (label ada di gambar header tabel).
> Kategori `Logam Mulia`, pecahan 0,025–0,5 gram. Baris **1 gram = harga 0,5 gram x 2**
> (estimasi, tidak ada di price list) → ditandai `parent: true` sebagai patokan harga.

> Sumber data EOA Gold: daftar produk + gramasi dari `eoagold.id/product?page=1..3` (3 halaman),
> tapi **harga listing di sana statis/tidak update**. Harga harian diambil dari kartu "Harga Emas"
> di homepage `eoagold.id/` (`Rp X.XXX.XXX,00/gram`), lalu harga produk = harga/gram × gramasi.

> Sumber data Raja Emas Indonesia (`raja-emas/`): tabel `.rei-table` di
> `https://rajaemasindonesia.co.id/#hargaemas` (diisi XHR dari Google Sheets, tunggu
> `#tbody-tab-0 tr.rei-row`). 22 baris kadar K5–K24, harga per gram, **hanya 1 harga**
> (harga mereka membeli emas = buyback) → `price_buy = price_buy_back`. Kategori `Kadar <n>K`;
> dua versi 24K dibedakan: `Kadar 24K` (baris `K24*`, baru/bersertifikat) dan
> `Kadar 24K (99.5%)` — kalau category sama, sync backend (unik brand+category+weight) saling menimpa.

> Sumber data I Love Emas (`IloveGold/`, axios + cheerio, tanpa puppeteer): tabel `.table-parent`
> di `https://offer.iloveemas.co.id/home-page-3263395861` (landing GHL, harga hardcode di HTML).
> Joint venture dengan Raja Emas Indonesia. Diambil: tabel `Produk` (logam mulia batangan:
> LM CERTI 2026/2024-2025/2021-2023/2018-2020, LM RETRO, UBS, GOLDBAR 99,9%/99% → nama produk
> jadi category) + tabel `Kadar Karat` (K2–K24, `Kadar <n>K`, `Kadar 24K (99,9%)` & `(99%)`)
> + tabel `Harga Perak` (`Perak High Quality` / `Perak Low Quality`, `type: 'silver'`).
> Semua harga per gram, satu harga → `price_buy = price_buy_back`.

> Sumber data **Emasku & EmasKita**: halaman `https://hrtagold.id/en/gold-price` (HRTA Gold /
> Hartadinata Abadi) → pakai API JSON publik `GET /api/v1/brandings/price/daily`
> (`data[].series` = `Gold`/`Prime`, `prices[]` = `{gramasi, price, buyback_price}`).
> Tanpa puppeteer/cheerio — cukup axios. Web emaskita lama sudah tidak update.
> `emasku`: kategori `GOLD`/`PRIME` per seri. `emaskita`: pecahan ≤0.25g = `MICRO`, sisanya `SMALL BAR`.

> Sumber data Wahyu Redjo: toko WooCommerce `wahyuredjo.com/shop`. Perhiasan dari tabel
> `Kadar | Harga Beli | Harga Jual` di homepage (6K, 8K, 8KP, 9K, 9KP, 16K, 17K). Logam Mulia dari
> `/shop/product-category/logam-mulia/` — `<del>` = harga beli, `<ins>` = buyback.

> **WAJIB:** brand scraper baru → tambah ke daftar di atas + entri `scripts[]` di `run_all.js`, di perubahan yang sama.

## Pola satu scraper (`<brand>/scrape_<brand>.js`)
1. `puppeteer.launch` headless, `executablePath` dari **`CHROME_PATH`** env (fallback ke Chrome Mac).
2. Scrape harga beli & buyback (sering 2 halaman), parse `page.content()` pakai cheerio.
3. Baca `<brand>.xlsx`, update kolom `Harga`/`Buyback`.
4. Tulis ulang xlsx.
5. `axios.post('https://api.nabungmas.my.id/api/gold-prices/sync', {prices:[...]})`.
   Payload per baris: `{brand_name, category_name, weight, price_buy, price_buy_back, type}` (`type`: `gold`|`silver`).
6. Log warning `Harga beli/buyback untuk <x> tidak ditemukan` → ditangkap `run_all.js` sebagai warning.
7. `process.exit(1)` saat CRITICAL ERROR.

## run_all.js
- Array `scripts[]` = daftar brand. **Nambah brand → tambah entri di sini** + buat folder & file.
- Jalan serial, delay 3 dtk antar scraper, timeout 8 menit/scraper, ada retry.
- Bersihkan chromium zombie (`killZombieChrome`) sebelum mulai.
- Setelah selesai POST ringkasan ke `/api/gold-prices/notify-sync`.
- `node run_all.js` (sekali) atau `node run_all.js --cron` (terjadwal 07:00–21:00 Asia/Jakarta + heartbeat 30 menit).

## Perintah
```bash
npm install
node run_all.js                 # jalankan semua
node run_all.js --cron          # mode terjadwal
node <brand>/scrape_<brand>.js  # jalankan satu brand
```
`CHROME_PATH=/path/to/chrome` override lokasi Chrome.

## Konvensi & aturan
- CommonJS (`require`/`module.exports`), bukan ESM.
- Log pakai Bahasa Indonesia, prefix `[NamaBrand]`.
- Backend endpoint sync bersifat **open** (tanpa auth token).
- Saat bikin brand baru: tiru scraper brand yang struktur webnya paling mirip, jangan bikin helper abstraksi baru kecuali benar-benar dipakai ≥2 brand.
- File `test_*.js`, `*_debug.html`, `scratch/` = eksperimen; jangan dijadikan acuan produksi.
