const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const xlsx = require('xlsx');
const cheerio = require('cheerio');
const axios = require('axios');

puppeteer.use(StealthPlugin());

const brandName = 'Public Gold';
const excelFile = 'public_gold.xlsx';
const url = 'https://publicgold.co.id/';

function parseWeight(name) {
    // "1/4 Dinar" → 0.25
    const fracMatch = name.match(/(\d+)\/(\d+)/);
    if (fracMatch) return parseFloat(fracMatch[1]) / parseFloat(fracMatch[2]);
    // "0.5 gram" or "5 gram" or "1000 gram"
    const gramMatch = name.match(/([\d,.]+)\s*gram/);
    if (gramMatch) return parseFloat(gramMatch[1].replace(',', '.'));
    // "1 Dinar", "5 Dinar", "10 Dinar"
    const dinarMatch = name.match(/([\d,.]+)\s*Dinar/);
    if (dinarMatch) return parseFloat(dinarMatch[1].replace(',', '.'));
    return 0;
}

function isDinar(name) {
    return name.toLowerCase().includes('dinar');
}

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

        console.log(`[${brandName}] Mengakses halaman...`);
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
        const html = await page.content();
        await browser.close();

        console.log(`[${brandName}] Mem-parsing data...`);
        const $ = cheerio.load(html);

        const scraped = [];
        const seen = new Set();

        $('table').each((ti, tbl) => {
            // Skip table 1 (tabungan)
            if (ti === 0) return;

            $(tbl).find('tbody tr').each((ri, tr) => {
                const cells = $(tr).find('td');
                if (cells.length < 2) return;

                const nameText = $(cells[0]).text().trim();
                const priceText = $(cells[1]).text().trim();
                const priceNum = parseInt(priceText.replace(/\./g, '').trim());

                if (isNaN(priceNum) || priceNum <= 0) return;

                const weight = parseWeight(nameText);
                if (weight <= 0) return;

                const cat = isDinar(nameText) ? 'Emas Dinar' : 'Emas Batangan';
                const key = cat + '_' + weight;
                if (seen.has(key)) return;
                seen.add(key);

                scraped.push({
                    Brand: brandName,
                    Category: cat,
                    Berat: weight,
                    Harga: priceNum,
                    Buyback: priceNum
                });
                console.log(`  ${cat} - ${weight}: Rp ${priceNum.toLocaleString('id-ID')}`);
            });
        });

        if (scraped.length === 0) {
            throw new Error('Gagal mengambil data produk.');
        }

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
            price_buy_back: p.Buyback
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