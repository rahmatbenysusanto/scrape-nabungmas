const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const xlsx = require('xlsx');
const cheerio = require('cheerio');
const axios = require('axios');
const fs = require('fs');

puppeteer.use(StealthPlugin());

(async () => {
    try {
        console.log('Membuka browser...');
        const browser = await puppeteer.launch({
            executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            headless: 'new',
            args: ['--no-sandbox']
        });
        const page = await browser.newPage();

        console.log('Mengakses web Emasku...');
        await page.goto('https://www.emasku.co.id/en/gold-price', { waitUntil: 'networkidle2' });
        const html = await page.content();
        await browser.close();

        console.log('Mem-parsing data Emasku...');
        const $ = cheerio.load(html);

        let webPrices = [];
        let currentCategory = '';

        $('table').each((i, tbl) => {
            $(tbl).find('tr').each((j, tr) => {
                // Emasku often puts the category name in a single full-width TD
                let th = $(tr).find('td').length === 1 ? $(tr).find('td').text().trim() : '';
                if (th && !th.includes('Berat')) {
                    currentCategory = th.toUpperCase();
                }

                let tds = $(tr).find('td');
                if (tds.length === 3) {
                    let beratStr = $(tds[0]).text().trim().replace('gr', '').replace(',', '.').replace(/\s+/g, '');
                    let hargaStr = $(tds[1]).text().trim().replace('Rp', '').replace(/\./g, '').trim();
                    let buybackStr = $(tds[2]).text().trim().replace('Rp', '').replace(/\./g, '').trim();

                    let beratNum = parseFloat(beratStr);
                    let hargaNum = parseInt(hargaStr, 10);
                    let buybackNum = parseInt(buybackStr, 10);

                    if (!isNaN(beratNum) && !isNaN(hargaNum)) {
                        webPrices.push({
                            Category: currentCategory || 'GOLD',
                            Berat: beratNum,
                            Harga: hargaNum,
                            Buyback: buybackNum
                        });
                    }
                }
            });
        });

        console.log(`Berhasil mem-parsing ${webPrices.length} baris harga dari Emasku.`);
        if (webPrices.length === 0) {
            throw new Error('Gagal mem-parsing data dari web Emasku.');
        }

        // Baca emaskita.xlsx — update harga dari emasku
        console.log('Membaca emaskita.xlsx...');
        const workbook = xlsx.readFile('emaskita.xlsx');
        const sheetName = workbook.SheetNames[0];
        const data = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

        let apiPayload = [];
        let matchedCount = 0;

        console.log('Memperbarui harga EmasKita dari data Emasku...');
        data.forEach(row => {
            let rowBerat = parseFloat(row['Berat'].toString().replace(',', '.'));

            // Cari harga dari Emasku yang cocok berdasarkan berat
            let match = webPrices.find(w => w.Berat === rowBerat);

            if (match) {
                row['Harga'] = match.Harga;
                row['Buyback'] = match.Buyback;
                matchedCount++;
                console.log(`  ${row['Category']} ${rowBerat}g → Harga: ${match.Harga}, Buyback: ${match.Buyback}`);
            } else {
                // Estimasi proporsional dari 1g jika berat tidak terdaftar di Emasku (contoh: 3g)
                const match1g = webPrices.find(w => w.Berat === 1);
                if (match1g) {
                    row['Harga'] = Math.round(match1g.Harga * rowBerat);
                    row['Buyback'] = Math.round(match1g.Buyback * rowBerat);
                    matchedCount++;
                    console.log(`  ${row['Category']} ${rowBerat}g (estimasi ${rowBerat}x 1g) → Harga: ${row['Harga']}, Buyback: ${row['Buyback']}`);
                } else {
                    console.log(`Peringatan: Harga untuk ${row['Category']} - ${rowBerat}g tidak ditemukan di Emasku.`);
                }
            }

            apiPayload.push({
                brand_name: 'EmasKita',
                category_name: row['Category'],
                weight: rowBerat,
                price_buy: row['Harga'] || 0,
                price_buy_back: row['Buyback'] || 0,
                parent: rowBerat === 1
            });
        });

        console.log(`Selesai memperbarui ${matchedCount} dari ${data.length} baris.`);

        const newSheet = xlsx.utils.json_to_sheet(data);
        workbook.Sheets[sheetName] = newSheet;

        console.log('Menyimpan update ke emaskita.xlsx...');
        xlsx.writeFile(workbook, 'emaskita_updated.xlsx');
        xlsx.writeFile(workbook, 'emaskita.xlsx');

        // Push to API
        console.log('Mengirim data ke Backend API...');
        try {
            const response = await axios.post('https://api.nabungmas.my.id/api/gold-prices/sync', {
                prices: apiPayload
            }, {
                headers: {
                    'Content-Type': 'application/json'
                }
            });
            console.log('Response dari Backend:', response.data);
        } catch (apiErr) {
            console.error('Gagal mengirim ke backend:', apiErr.message);
            if (apiErr.response) {
                console.error('Response:', apiErr.response.data);
            }
        }

        console.log('Selesai!');

    } catch (e) {
        console.error('CRITICAL ERROR:', e.message);
        process.exit(1);
    }
})();
