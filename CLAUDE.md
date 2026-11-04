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
ubs, simba, antam-stock, gadjah, minigold, **public-gold**, **eoa-gold**, **wahyuredjo**.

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
