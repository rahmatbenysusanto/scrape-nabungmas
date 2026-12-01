const axios = require('axios');
const cheerio = require('cheerio');
const xlsx = require('xlsx');

// Halaman statis (server-rendered), tidak perlu puppeteer.
// Tabel: kolom 1 berat, kolom 2 harga BELI, kolom 3 BUYBACK (label dari gambar header tabel).
const brandName = 'Mr Gold';
const categoryName = 'Logam Mulia';
const excelFile = 'mr_gold.xlsx';
const url = 'https://mrgold.id/';

(async () => {
    try {
        console.log(`[${brandName}] Mengakses ${url}...`);
        const response = await axios.get(url, {
            headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
            }
        });

        console.log(`[${brandName}] Mem-parsing data...`);
        const $ = cheerio.load(response.data);

        const scraped = [];

        $('.mrg-table tr').each((i, row) => {
            const cells = $(row).find('td');
            if (cells.length < 3) return;

            const weightText = $(cells[0]).text().trim();
            const buyText = $(cells[1]).text().trim();
            const buybackText = $(cells[2]).text().trim();

            const weight = parseFloat(weightText.replace(',', '.'));
            const priceBuy = parseInt(buyText.replace(/\./g, '').trim(), 10);
            const priceBuyBack = parseInt(buybackText.replace(/\./g, '').trim(), 10);

            if (isNaN(weight) || isNaN(priceBuy) || isNaN(priceBuyBack)) {
                console.warn(`[${brandName}] Harga beli/buyback untuk ${weightText} tidak ditemukan`);
                return;
            }

            scraped.push({
                Brand: brandName,
                Category: categoryName,
                Berat: weight,
                Harga: priceBuy,
                Buyback: priceBuyBack
            });
            console.log(`  [${categoryName}] ${weight} gram: Rp ${priceBuy.toLocaleString('id-ID')} / ${priceBuyBack.toLocaleString('id-ID')}`);
        });

        if (scraped.length === 0) {
            throw new Error('Gagal mengambil data harga. Website mungkin berubah struktur.');
        }

        // Price list hanya sampai 0,5 gram. Baris 1 gram = harga 0,5 gram x 2,
        // dipakai sebagai patokan harga (parent) untuk price alert & dashboard.
        const halfGram = scraped.find(p => p.Berat === 0.5);
        if (halfGram) {
            scraped.push({
                Brand: brandName,
                Category: categoryName,
                Berat: 1,
                Harga: halfGram.Harga * 2,
                Buyback: halfGram.Buyback * 2
            });
            console.log(`  [${categoryName}] 1 gram (estimasi 0,5g x2): Rp ${(halfGram.Harga * 2).toLocaleString('id-ID')} / ${(halfGram.Buyback * 2).toLocaleString('id-ID')}`);
        } else {
            console.warn(`[${brandName}] Harga beli/buyback untuk 1 gram tidak ditemukan (0,5 gram tidak ada)`);
        }

        scraped.sort((a, b) => a.Berat - b.Berat);

        console.log(`[${brandName}] Menyimpan ${scraped.length} data ke Excel...`);
        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(scraped);
        xlsx.utils.book_append_sheet(wb, ws, 'Harga');
        xlsx.writeFile(wb, excelFile);

        const apiPayload = scraped.map(p => ({
            brand_name: brandName,
            category_name: categoryName,
            weight: p.Berat,
            price_buy: p.Harga,
            price_buy_back: p.Buyback,
            type: 'gold',
            parent: p.Berat === 1 // 1 gram = patokan harga (hasil estimasi 0,5g x2)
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
