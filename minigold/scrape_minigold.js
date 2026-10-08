const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const xlsx = require('xlsx');
const cheerio = require('cheerio');
const axios = require('axios');

puppeteer.use(StealthPlugin());

const brandName = 'MiniGold';
const excelFile = 'minigold.xlsx';
const url = 'https://minigold.info/table-harga-minigold/';
const categoryNames = ['Regular', 'New Regular', 'Gift Series', 'MaxiGold'];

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

        console.log(`[${brandName}] Mengakses harga...`);
        await page.goto(url, { waitUntil: 'networkidle2', timeout: 60000 });
        const html = await page.content();
        await browser.close();

        console.log(`[${brandName}] Mem-parsing data...`);
        const $ = cheerio.load(html);

        const scraped = [];

        $('table').each((ti, tbl) => {
            const cat = categoryNames[ti] || 'Unknown';
            $(tbl).find('tbody tr').each((ri, tr) => {
                const cells = $(tr).find('td');
                if (cells.length < 4) return;

                const nameText = $(cells[0]).text().trim();
                const priceText = $(cells[1]).text().trim();
                const priceNum = parseInt(priceText.replace(/\./g, '').trim());

                // extract weight from name: "Minigold Regular 0.05 Gr"
                const weightMatch = nameText.match(/([0-9]+(?:[,.][0-9]+)?)\s*Gr/i);
                let weight = 0;
                if (weightMatch) {
                    weight = parseFloat(weightMatch[1].replace(',', '.'));
                }

                if (weight > 0 && !isNaN(priceNum) && priceNum > 0) {
                    scraped.push({
                        Brand: brandName,
                        Category: cat,
                        Berat: weight,
                        Harga: priceNum,
                        Buyback: priceNum
                    });
                    console.log(`  ${cat} - ${weight}g: Rp ${priceNum.toLocaleString('id-ID')}`);
                }
            });
        });

        if (scraped.length === 0) {
            throw new Error('Gagal mengambil data produk. Website mungkin berubah struktur.');
        }

        scraped.sort((a, b) => a.Berat - b.Berat);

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
