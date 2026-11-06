const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const xlsx = require('xlsx');
const cheerio = require('cheerio');
const axios = require('axios');

puppeteer.use(StealthPlugin());

(async () => {
    try {
        console.log("Membuka browser...");
        const browser = await puppeteer.launch({
            executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
            headless: 'new',
            args: ['--no-sandbox']
        });
        const page = await browser.newPage();

        console.log("Mengakses web antam (Harga Beli)...");
        await page.goto('https://logammulia.com/harga-emas', { waitUntil: 'networkidle2', timeout: 60000 });
        await new Promise(r => setTimeout(r, 5000));

        // Buka semua section "Daftar Harga" (default collapsed)
        console.log("Membuka semua daftar harga...");
        for (let pass = 0; pass < 3; pass++) {
            const clicked = await page.evaluate(() => {
                let n = 0;
                document.querySelectorAll('.d-flex.justify-space-between.align-start.cursor-pointer').forEach(h => {
                    if (/Daftar Harga/i.test(h.innerText) && !h.querySelector('.img-rotate-180-active')) {
                        h.click();
                        n++;
                    }
                });
                return n;
            });
            if (clicked === 0) break;
            await new Promise(r => setTimeout(r, 2500));
        }

        const htmlBuy = await page.content();

        console.log("Mengakses homepage logammulia (Harga Jual Emas)...");
        await page.goto('https://logammulia.com/', { waitUntil: 'networkidle2', timeout: 60000 });
        await new Promise(r => setTimeout(r, 4000));

        const homeCards = await page.evaluate(() => {
            const out = [];
            document.querySelectorAll('.shortcut-card').forEach(card => {
                const lines = card.innerText.split('\n').map(s => s.trim()).filter(Boolean);
                if (lines.length > 0) out.push({ label: lines[0], text: lines.join(' ') });
            });
            return out;
        });

        await browser.close();

        // 1. Parse Harga Beli
        console.log("Mem-parsing data Harga Beli...");
        const $buy = cheerio.load(htmlBuy);
        let pricesBuy = {};

        const sectionMap = {
            'emas batangan': 'Emas Batangan',
            'perak batangan': 'Perak Murni',
            'gift series': 'Gift Series',
            'emas imlek': 'Imlek',
            'emas batangan idul fitri': 'Idul Fitri',
            'emas batangan batik': 'Batik Seri III'
        };

        $buy('.d-flex.justify-space-between.align-start.cursor-pointer').each((i, el) => {
            const title = $buy(el).find('.text-16.font-weight-bold').first().text().trim().toLowerCase();
            const category = sectionMap[title];
            if (!category) return;

            // Baris harga ada di container blok section
            $buy(el).parent().find('.d-flex.align-center.border-bottom-grey-2').each((j, row) => {
                const cells = $buy(row).children('div').map((k, c) => $buy(c).text().trim()).get();
                if (cells.length < 2) return;

                const beratNum = parseFloat(cells[0].replace('gr', '').replace(',', '.').trim());
                const hargaNum = parseInt(cells[1].replace(/[^\d]/g, ''), 10);

                if (!isNaN(beratNum) && !isNaN(hargaNum)) {
                    if (!pricesBuy[category]) pricesBuy[category] = {};
                    pricesBuy[category][beratNum] = hargaNum;
                }
            });
        });

        // Validasi: Pastikan ada data yang ter-parse
        const categoryCount = Object.keys(pricesBuy).length;
        console.log(`Berhasil mem-parsing ${categoryCount} kategori harga beli.`);
        if (categoryCount === 0) {
            throw new Error("Gagal mem-parsing data harga beli. Website mungkin berubah atau diblokir.");
        }

        // 2. Parse Harga Buyback Dasar dari kartu "Harga Jual Emas" di homepage
        console.log("Mem-parsing data Harga Buyback...");
        let baseBuybackPrice = 0;
        const sellCard = homeCards.find(c => c.label === 'Harga Jual Emas');
        if (sellCard) {
            const m = sellCard.text.match(/Rp\s*([\d.,]+)\/gr/);
            if (m) baseBuybackPrice = parseInt(m[1].replace(/\./g, '').replace(/,/g, ''), 10);
        }

        console.log("Harga Dasar Buyback:", baseBuybackPrice);
        if (!baseBuybackPrice) {
            console.log("Harga beli untuk buyback tidak ditemukan di web.");
        }

        // 3. Update Excel
        console.log("Membaca antam.xlsx...");
        const workbook = xlsx.readFile('antam.xlsx');
        const sheetName = workbook.SheetNames[0];
        let data = xlsx.utils.sheet_to_json(workbook.Sheets[sheetName]);

        let apiPayload = [];

        console.log("Memperbarui harga...");
        data.forEach(row => {
            const category = row['Category'];
            const brand = row['Brand'];
            let rowBerat = row['Berat'].toString().replace(',', '.');
            const beratNum = parseFloat(rowBerat);

            // Baris brand lain (mis. Brankas Antam) dikelola scraper-nya sendiri
            if (brand !== 'Antam') return;

            // Update Harga Beli dari Web
            if (pricesBuy[category] && pricesBuy[category][beratNum]) {
                row['Harga'] = pricesBuy[category][beratNum];
            } else {
                console.log(`Harga beli untuk ${category} - ${rowBerat}g tidak ditemukan di web.`);
            }

            // Update Harga Buyback (hanya jika harga dasar buyback tersedia)
            if (baseBuybackPrice > 0) {
                let priceBuyBackItem = Math.floor(baseBuybackPrice * beratNum);
                if (category.toLowerCase().includes('perak')) {
                    priceBuyBackItem = row['Harga']; // Untuk perak, harga buyback disamakan dengan harga beli
                }
                row['Buyback'] = priceBuyBackItem;
            } else {
                console.log(`Harga buyback untuk ${category} - ${rowBerat}g tidak ditemukan di web.`);
            }

            apiPayload.push({
                brand_name: row['Brand'],
                category_name: category,
                weight: beratNum,
                price_buy: row['Harga'],
                price_buy_back: row['Buyback'],
                type: category.toLowerCase().includes('perak') ? 'silver' : 'gold'
            });
        });

        const newSheet = xlsx.utils.json_to_sheet(data);
        workbook.Sheets[sheetName] = newSheet;

        console.log("Menyimpan ke antam_updated.xlsx...");
        xlsx.writeFile(workbook, 'antam_updated.xlsx');
        xlsx.writeFile(workbook, 'antam.xlsx'); // Overwrite original as well per request

        // 4. Send to Backend API
        console.log("Mengirim data ke Backend API...");
        try {
            // Kita belum ada bearer token yg spesifik, asumsi API route auth atau bisa ditembak.
            // Kita akan implement backend supaya sync route ini bisa / open dulu atau internal.
            // Untuk sementara kita send POST request ke http://localhost:3000/api/gold-prices/sync
            const response = await axios.post('https://api.nabungmas.my.id/api/gold-prices/sync', {
                prices: apiPayload
            }, {
                headers: {
                    'Content-Type': 'application/json'
                }
            });
            console.log("Response dari Backend:", response.data);
        } catch (apiErr) {
            console.error("Gagal mengirim ke backend:", apiErr.message);
            if (apiErr.response) {
                console.error("Response:", apiErr.response.data);
            }
        }

        console.log("Selesai!");

    } catch (e) {
        console.error("CRITICAL ERROR:", e.message);
        process.exit(1);
    }
})();
