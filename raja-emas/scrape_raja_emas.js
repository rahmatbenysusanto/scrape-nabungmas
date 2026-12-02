'use strict';

const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const xlsx = require('xlsx');
const cheerio = require('cheerio');
const axios = require('axios');

puppeteer.use(StealthPlugin());

const brandName = 'Raja Emas Indonesia';
const excelFile = 'raja_emas.xlsx';
const pageUrl = 'https://rajaemasindonesia.co.id/#hargaemas';

function parsePrice(text) {
    const clean = String(text).replace(/[^0-9]/g, '').trim();
    const n = parseInt(clean, 10);
    return isNaN(n) ? 0 : n;
}

// "K5" -> "Kadar 5K"; "K24*" -> "Kadar 24K" (24K murni/bersertifikat);
// "K24 (99.5%)" -> "Kadar 24K (99.5%)". Dua versi 24K harus beda category,
// kalau tidak sync backend (unik per brand+category+weight) saling menimpa.
function toCategory(label) {
    const m = label.match(/^K(\d+)\s*(\(.*\))?/i);
    if (!m) return null;
    const suffix = m[2] ? ` ${m[2]}` : '';
    return `Kadar ${parseInt(m[1], 10)}K${suffix}`;
}

(async () => {
    let browser;
    try {
        console.log(`[${brandName}] Membuka browser...`);
        browser = await puppeteer.launch({
            executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            headless: 'new',
            args: ['--no-sandbox']
        });

        const page = await browser.newPage();
        await page.setViewport({ width: 1280, height: 900 });
        console.log(`[${brandName}] Membuka ${pageUrl}...`);
        await page.goto(pageUrl, { waitUntil: 'networkidle2', timeout: 60000 });

        // Tabel harga per kadar diisi via XHR dari Google Sheets; tunggu sampai terisi.
        await page.waitForFunction(
            () => document.querySelectorAll('#tbody-tab-0 tr.rei-row').length > 5,
            { timeout: 30000 }
        );

        const html = await page.content();
        await browser.close();
        browser = null;

        const $ = cheerio.load(html);
        const scraped = [];

        $('#tbody-tab-0 tr.rei-row').each((_, tr) => {
            const label = $(tr).find('.rei-product-name').text().trim();
            const priceText = $(tr).find('.rei-price-value').text().trim();
            if (!label || !priceText) return;

            const cat = toCategory(label);
            if (!cat) return;

            const priceBuy = parsePrice(priceText);
            if (priceBuy <= 0) {
                console.warn(`[${brandName}] Harga beli/buyback untuk ${cat} tidak ditemukan`);
                return;
            }

            // Situs hanya menampilkan satu harga (harga mereka membeli emas Anda = buyback).
            // Harga beli disamakan dengan buyback seperti scraper lain yang single price.
            scraped.push({ Brand: brandName, Category: cat, Berat: 1, Harga: priceBuy, Buyback: priceBuy });
            console.log(`  ${cat}: Rp ${priceBuy.toLocaleString('id-ID')}`);
        });

        if (scraped.length === 0) {
            throw new Error('Gagal mengambil data harga. Website mungkin berubah struktur.');
        }

        scraped.sort((a, b) => parseInt(b.Category.match(/(\d+)K/)[1]) - parseInt(a.Category.match(/(\d+)K/)[1]));

        console.log(`[${brandName}] Menyimpan ${scraped.length} data ke Excel...`);
        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(scraped);
        xlsx.utils.book_append_sheet(wb, ws, 'Harga');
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
        if (browser) await browser.close();
        console.error(`[${brandName}] ERROR:`, err.message);
        process.exit(1);
    }
})();
