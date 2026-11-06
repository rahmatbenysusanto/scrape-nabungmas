const puppeteer = require('puppeteer-extra');
const StealthPlugin = require('puppeteer-extra-plugin-stealth');
const xlsx = require('xlsx');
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

        // Ambil harga BRANKAS & BRANKAS Korporat dari kartu homepage logammulia.com
        console.log("Mengakses logammulia.com (kartu harga)...");
        await page.goto('https://logammulia.com/', { waitUntil: 'networkidle2', timeout: 60000 });
        await new Promise(r => setTimeout(r, 4000));

        const cards = await page.evaluate(() => {
            const out = [];
            document.querySelectorAll('.shortcut-card').forEach(card => {
                const lines = card.innerText.split('\n').map(s => s.trim()).filter(Boolean);
                if (lines.length > 0) out.push({ label: lines[0], text: lines.join(' ') });
            });
            return out;
        });

        const extractPrice = (label) => {
            const card = cards.find(c => c.label === label);
            if (!card) return null;
            const m = card.text.match(/Rp\s*([\d.,]+)\/gr/);
            if (!m) return null;
            return parseInt(m[1].replace(/\./g, '').replace(/,/g, ''), 10);
        };

        const priceBuy = extractPrice('BRANKAS');
        const priceBuyKorporat = extractPrice('BRANKAS Korporat');

        await browser.close();

        if (!priceBuy && !priceBuyKorporat) {
            throw new Error("Harga BRANKAS dan BRANKAS Korporat tidak ditemukan.");
        }
        if (priceBuy) {
            console.log(`Harga Beli BRANKAS: Rp ${priceBuy.toLocaleString('id-ID')}`);
        } else {
            console.log("Harga beli untuk BRANKAS tidak ditemukan di web.");
        }
        if (priceBuyKorporat) {
            console.log(`Harga Beli BRANKAS Korporat: Rp ${priceBuyKorporat.toLocaleString('id-ID')}`);
        } else {
            console.log("Harga beli untuk BRANKAS Korporat tidak ditemukan di web.");
        }

        // Produk BRANKAS online: harga buyback = harga beli
        const rows = [];
        const prices = [];
        if (priceBuy) {
            rows.push({
                Brand: 'Brankas Antam',
                Category: 'Emas Digital',
                Berat: 1,
                Harga: priceBuy,
                Buyback: priceBuy
            });
            prices.push({
                brand_name: 'Brankas Antam',
                category_name: 'Emas Digital',
                weight: 1,
                price_buy: priceBuy,
                price_buy_back: priceBuy,
                parent: true
            });
        }
        if (priceBuyKorporat) {
            rows.push({
                Brand: 'Brankas Antam',
                Category: 'BRANKAS Korporat',
                Berat: 1,
                Harga: priceBuyKorporat,
                Buyback: priceBuyKorporat
            });
            prices.push({
                brand_name: 'Brankas Antam',
                category_name: 'BRANKAS Korporat',
                weight: 1,
                price_buy: priceBuyKorporat,
                price_buy_back: priceBuyKorporat
            });
        }

        // 3. Simpan ke Excel
        console.log("Menyimpan ke antam_brankas.xlsx...");
        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(rows);
        xlsx.utils.book_append_sheet(wb, ws, 'Harga');
        xlsx.writeFile(wb, 'antam_brankas.xlsx');

        // 4. Push ke Backend API
        console.log("Mengirim data ke Backend API...");
        try {
            const response = await axios.post('https://api.nabungmas.my.id/api/gold-prices/sync', {
                prices
            }, {
                headers: { 'Content-Type': 'application/json' }
            });
            console.log("Response dari Backend:", response.data);
        } catch (apiErr) {
            console.error("Gagal mengirim ke backend:", apiErr.message);
            if (apiErr.response) console.error("Response:", apiErr.response.data);
        }

        console.log("Selesai!");

    } catch (e) {
        console.error("CRITICAL ERROR:", e.message);
        process.exit(1);
    }
})();
