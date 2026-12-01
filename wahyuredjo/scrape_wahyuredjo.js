'use strict';

const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const xlsx = require('xlsx');
const cheerio = require('cheerio');
const axios = require('axios');

puppeteer.use(StealthPlugin());

const brandName = 'Wahyu Redjo';
const excelFile = 'wahyuredjo.xlsx';

const KARAT_MAP = {
    // Situs juga punya "8KP" & "9KP" (P = pas / versi lain, harga beda) — wajib ikut, kalau tidak
    // bodynya tidak muncul di app dan pembacaannya ambigu ('8kp' cocok dengan '8k').
    '6k': '6K', '8k': '8K', '8kp': '8KP', '9k': '9K', '9kp': '9KP', '16k': '16K', '17k': '17K',
    '6K': '6K', '8K': '8K', '9K': '9K', '16K': '16K', '17K': '17K',
};

function parsePrice(text) {
    const clean = text.replace(/[^0-9]/g, '').trim();
    const n = parseInt(clean, 10);
    return isNaN(n) ? 0 : n;
}

function parseWeightGram(text) {
    const m = text.match(/([\d,.]+)\s*gram/i);
    if (m) return parseFloat(m[1].replace(',', '.'));
    return 0;
}

(async () => {
    try {
        console.log(`[${brandName}] Membuka browser...`);
        const browser = await puppeteer.launch({
            executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            headless: 'new',
            args: ['--no-sandbox']
        });

        const scraped = [];

        // ────────────────────────────────────────────────────────────────
        // 1. PERHIASAN — homepage wahyuredjo.com
        // ────────────────────────────────────────────────────────────────
        {
            const page = await browser.newPage();
            await page.setViewport({ width: 1280, height: 900 });
            console.log(`[${brandName}] Mengakses halaman harga perhiasan...`);
            await page.goto('https://wahyuredjo.com/', { waitUntil: 'networkidle2', timeout: 60000 });
            const html = await page.content();
            await page.close();

            const $ = cheerio.load(html);

            // Coba strategi 1: <table> dengan baris berisi teks karat (6K, 8K, dll)
            let found = false;
            $('table').each((_, tbl) => {
                $(tbl).find('tr').each((_, tr) => {
                    const cells = $(tr).find('td, th');
                    if (cells.length < 2) return;

                    const col0 = $(cells[0]).text().trim();
                    const karatKey = Object.keys(KARAT_MAP).find(k =>
                        col0.toLowerCase().replace(/\s/g, '') === k.toLowerCase()
                    );
                    if (!karatKey) return;

                    const cat = `Perhiasan ${KARAT_MAP[karatKey]}`;
                    // Ambil harga beli (col index 1) dan buyback (col index 2 jika ada)
                    const priceBuy = parsePrice($(cells[1]).text());
                    const priceBuyBack = cells.length >= 3 ? parsePrice($(cells[2]).text()) : priceBuy;

                    if (priceBuy <= 0) {
                        console.warn(`[${brandName}] Harga beli untuk ${cat} tidak ditemukan`);
                        return;
                    }

                    scraped.push({ Brand: brandName, Category: cat, Berat: 1, Harga: priceBuy, Buyback: priceBuyBack });
                    console.log(`  ${cat}: beli Rp ${priceBuy.toLocaleString('id-ID')} | buyback Rp ${priceBuyBack.toLocaleString('id-ID')}`);
                    found = true;
                });
            });

            // Strategi 2: div/p berisi teks "6K" diikuti harga (fallback)
            if (!found) {
                console.log(`[${brandName}] Tabel tidak ditemukan, coba fallback div/p...`);
                $('*').each((_, el) => {
                    const text = $(el).text().trim();
                    const karatKey = Object.keys(KARAT_MAP).find(k => {
                        const re = new RegExp(`^${k}\\b`, 'i');
                        return re.test(text.replace(/\s/g, ''));
                    });
                    if (!karatKey) return;
                    // Cari angka harga di teks yang sama
                    const prices = text.match(/[\d.]{6,}/g);
                    if (!prices || prices.length < 1) return;
                    const priceBuy = parsePrice(prices[0]);
                    const priceBuyBack = prices.length >= 2 ? parsePrice(prices[1]) : priceBuy;
                    if (priceBuy <= 0) return;

                    const cat = `Perhiasan ${KARAT_MAP[karatKey]}`;
                    // Hindari duplikasi
                    if (scraped.find(s => s.Category === cat)) return;
                    scraped.push({ Brand: brandName, Category: cat, Berat: 1, Harga: priceBuy, Buyback: priceBuyBack });
                    console.log(`  [fallback] ${cat}: beli Rp ${priceBuy.toLocaleString('id-ID')}`);
                });
            }
        }

        // ────────────────────────────────────────────────────────────────
        // 2. LOGAM MULIA — /shop/product-category/logam-mulia/
        // ────────────────────────────────────────────────────────────────
        {
            const page = await browser.newPage();
            await page.setViewport({ width: 1280, height: 900 });
            console.log(`[${brandName}] Mengakses halaman logam mulia...`);
            await page.goto('https://wahyuredjo.com/shop/product-category/logam-mulia/', { waitUntil: 'networkidle2', timeout: 60000 });
            const html = await page.content();
            await page.close();

            const $ = cheerio.load(html);

            // WooCommerce product cards: li.product atau .product
            $('li.product, article.product, .product').each((_, el) => {
                const title = $(el).find('h2, h3, .woocommerce-loop-product__title, .product-title').first().text().trim();
                // Kartu harga WooCommerce: <del> = harga coret (lama, abaikan), <ins> = harga berlaku.
                const priceText = $(el).find('.price ins .amount').first().text().trim()
                    || $(el).find('.price .amount').not('.price del .amount').first().text().trim();

                if (!title || !priceText) return;

                const weight = parseWeightGram(title);
                if (weight <= 0) return;

                const priceBuy = parsePrice(priceText);
                // Situs tidak menampilkan buyback logam mulia — samakan dengan harga beli.
                const priceBuyBack = priceBuy;
                if (priceBuy <= 0) {
                    console.warn(`[${brandName}] Harga beli/buyback untuk ${title} tidak ditemukan`);
                    return;
                }

                // Hindari duplikasi berat
                if (scraped.find(s => s.Category === 'Logam Mulia' && s.Berat === weight)) return;

                scraped.push({ Brand: brandName, Category: 'Logam Mulia', Berat: weight, Harga: priceBuy, Buyback: priceBuyBack });
                console.log(`  Logam Mulia ${weight}g: Rp ${priceBuy.toLocaleString('id-ID')}`);
            });
        }

        await browser.close();

        if (scraped.length === 0) {
            throw new Error('Gagal mengambil data produk. Website mungkin berubah struktur.');
        }

        // Urutkan: category → berat
        scraped.sort((a, b) => a.Category.localeCompare(b.Category) || a.Berat - b.Berat);

        console.log(`[${brandName}] Menyimpan ${scraped.length} data ke Excel...`);
        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(scraped);
        xlsx.utils.book_append_sheet(wb, ws, 'Sheet1');
        xlsx.writeFile(wb, excelFile);

        const apiPayload = scraped.map(p => ({
            brand_name: brandName,
            category_name: p.Category,
            weight: p.Berat,
            price_buy: p.Harga,
            price_buy_back: p.Buyback,
            type: 'gold'
        }));

        console.log(`[${brandName}] Sinkronisasi ke Backend API...`);
        try {
            const syncRes = await axios.post('https://api.nabungmas.my.id/api/gold-prices/sync', { prices: apiPayload });
            console.log(`[${brandName}] Sync Sukses:`, syncRes.data.message);
        } catch (apiErr) {
            console.error(`[${brandName}] API Sync Error:`, apiErr.message);
        }

        console.log(`[${brandName}] Selesai!`);

    } catch (err) {
        console.error(`[${brandName}] ERROR:`, err.message);
        process.exit(1);
    }
})();
