'use strict';

const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const xlsx = require('xlsx');
const cheerio = require('cheerio');
const axios = require('axios');

puppeteer.use(StealthPlugin());

const brandName = 'EOA Gold';
const excelFile = 'eoa_gold.xlsx';
const HOME_URL = 'https://eoagold.id/';
const BASE_URL = 'https://eoagold.id/product?page=';
const TOTAL_PAGES = 3;

function resolveCategory(title, categoryAttr) {
    const t = title.toLowerCase();
    if (t.includes('beyond luxury')) return 'Beyond Luxury';
    if (t.includes('dinar') || categoryAttr === 'dinar') return 'Dinar';
    return 'Black Variant'; // default (termasuk "Black Variant" eksplisit)
}

function parseWeight(title) {
    // Coba match angka + g/gr, atau Dinar (dalam dinar bukan gram)
    const gramMatch = title.match(/(\d+(?:[,.]\d+)?)\s*g(?:r)?(?:\b|$)/i);
    if (gramMatch) return parseFloat(gramMatch[1].replace(',', '.'));

    const DINAR_TO_GRAM = 4.25;

    // Dinar: "1/4 Dinar" → 0.25 * 4.25 = 1.0625g, "1 DINAR" → 4.25g, "5 DINAR" → 21.25g
    const fractionMatch = title.match(/(\d+)\/(\d+)\s*dinar/i);
    if (fractionMatch) return (parseFloat(fractionMatch[1]) / parseFloat(fractionMatch[2])) * DINAR_TO_GRAM;

    const dinarMatch = title.match(/([\d]+)\s*dinar/i);
    if (dinarMatch) return parseFloat(dinarMatch[1]) * DINAR_TO_GRAM;

    return 0;
}

// Harga listing di halaman produk statis (tidak ikut update). Harga harian ada di homepage:
// kartu "Harga Emas" — "Rp 2.495.000,00/gram". Harga produk = harga/gram × gramasi.
async function scrapeGramPrice(browser) {
    console.log(`[${brandName}] Mengambil harga emas/gram: ${HOME_URL}`);
    const tab = await browser.newPage();
    await tab.goto(HOME_URL, { waitUntil: 'networkidle2', timeout: 60000 });
    const html = await tab.content();
    await tab.close();

    const $ = cheerio.load(html);
    // Kartu "Harga Emas" muncul sebelum kartu "Harga Perak" — ambil match pertama.
    const match = $('body').text().match(/Rp\s*([\d.]+),\d{2}\/gram/);
    if (!match) throw new Error('Harga emas per gram tidak ditemukan di homepage');

    return parseInt(match[1].replace(/\./g, ''), 10);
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
        const gramPrice = await scrapeGramPrice(browser);
        console.log(`[${brandName}] Harga emas per gram: Rp ${gramPrice.toLocaleString('id-ID')}`);

        for (let page = 1; page <= TOTAL_PAGES; page++) {
            const url = BASE_URL + page;
            console.log(`[${brandName}] Mengakses halaman ${page}: ${url}`);
            const tab = await browser.newPage();
            await tab.setViewport({ width: 1280, height: 900 });
            await tab.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
            const html = await tab.content();
            await tab.close();

            const $ = cheerio.load(html);

            $('li.product-item').each((_, el) => {
                const categoryAttr = $(el).find('b.categories').text().trim().toLowerCase();
                const title = $(el).find('h4.product-title a.pr-name').text().trim();

                const category = resolveCategory(title, categoryAttr);
                if (!category) return; // skip produk di luar 3 kategori

                const weight = parseWeight(title);
                // Harga produk = harga/gram homepage × gramasi (harga listing situs statis).
                const price = Math.round(gramPrice * weight);

                if (weight <= 0 || isNaN(price) || price <= 0) {
                    console.warn(`[${brandName}] Harga beli/buyback untuk ${title} tidak ditemukan`);
                    return;
                }

                scraped.push({
                    Brand: brandName,
                    Category: category,
                    Berat: weight,
                    Harga: price,
                    Buyback: price
                });
                console.log(`  [${category}] ${title} - ${weight}g: Rp ${price.toLocaleString('id-ID')}`);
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
            // Bulatkan ke 3 desimal — kolom DB decimal(10,3) membulatkan 1.0625→1.063,
            // dan backend cari exact match, jadi kirim nilai yang sama dengan yang tersimpan.
            weight: Math.round(p.Berat * 1000) / 1000,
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
