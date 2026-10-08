const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const xlsx = require('xlsx');
const cheerio = require('cheerio');
const axios = require('axios');

puppeteer.use(StealthPlugin());

const brandName = 'Gadjah';
const excelFile = 'gadjah.xlsx';
const url = 'https://tokoemasgadjah.com/product-category/logam-mulia/';

(async () => {
    try {
        console.log(`[${brandName}] Membuka browser...`);
        const browser = await puppeteer.launch({
            executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            headless: 'new',
            args: ['--no-sandbox']
        });
        const page = await browser.newPage();
        await page.setViewport({ width: 1200, height: 1000 });

        console.log(`[${brandName}] Mengakses halaman Logam Mulia...`);
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
        const html = await page.content();
        await browser.close();

        console.log(`[${brandName}] Mem-parsing data...`);
        const $ = cheerio.load(html);

        const scraped = [];

        $('li.product.tbsc-cat-card').each((i, el) => {
            const title = $(el).find('h2.woocommerce-loop-product__title').text().trim();
            const priceText = $(el).find('.tbsc-price .woocommerce-Price-amount').text().trim();
            const priceNum = parseInt(priceText.replace(/Rp/g, '').replace(/\./g, '').trim());

            const weightMatch = title.match(/([0-9,]+)/);
            let weight = 0;
            if (weightMatch) {
                weight = parseFloat(weightMatch[1].replace(',', '.'));
            }

            if (weight > 0 && !isNaN(priceNum) && priceNum > 0) {
                scraped.push({
                    Brand: brandName,
                    Category: 'Logam Mulia',
                    Berat: weight,
                    Harga: priceNum,
                    Buyback: priceNum
                });
                console.log(`  ${brandName} - ${weight}g: Rp ${priceNum.toLocaleString('id-ID')}`);
            }
        });

        if (scraped.length === 0) {
            throw new Error('Gagal mengambil data produk. Website mungkin berubah struktur.');
        }

        // Urutkan berdasarkan berat
        scraped.sort((a, b) => a.Berat - b.Berat);

        // Simpan ke xlsx
        console.log(`[${brandName}] Menyimpan ${scraped.length} data ke Excel...`);
        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(scraped);
        xlsx.utils.book_append_sheet(wb, ws, 'Sheet1');
        xlsx.writeFile(wb, excelFile);

        // Sinkronisasi Backend API
        const apiPayload = scraped.map(p => ({
            brand_name: brandName,
            category_name: 'Logam Mulia',
            weight: p.Berat,
            price_buy: p.Harga,
            price_buy_back: p.Harga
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
