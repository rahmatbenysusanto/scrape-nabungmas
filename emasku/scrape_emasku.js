'use strict';
const xlsx = require('xlsx');
const axios = require('axios');

const brandName = 'Emasku';
const excelFile = 'emasku.xlsx';
// HRTA Gold (Hartadinata Abadi) — pemilik brand EMASKU. API JSON publik, tanpa browser.
// Docs sumber: https://hrtagold.id/en/products?page=1&brand=1 (katalog) dan /en/gold-price.
const PRICE_URL = 'https://hrtagold.id/api/v1/brandings/price/daily';

(async () => {
    try {
        console.log(`[${brandName}] Mengambil harga harian: ${PRICE_URL}`);
        const { data: res } = await axios.get(PRICE_URL, {
            headers: { 'User-Agent': 'Mozilla/5.0 Chrome/120' },
            timeout: 60000
        });

        const seriesList = (res.data || []).filter(s => s.is_origin);
        const scraped = [];

        for (const s of seriesList) {
            const category = s.series.toUpperCase(); // GOLD, PRIME
            for (const p of s.prices) {
                if (!(p.price > 0)) continue;
                scraped.push({
                    Brand: brandName,
                    Category: category,
                    Berat: p.gramasi,
                    Harga: p.price,
                    Buyback: p.buyback_price || p.price
                });
                console.log(`  [${category}] ${p.gramasi}g: beli Rp ${p.price.toLocaleString('id-ID')} | buyback Rp ${(p.buyback_price || p.price).toLocaleString('id-ID')}`);
            }
        }

        console.log(`[${brandName}] Menyimpan ${scraped.length} data ke Excel...`);
        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(scraped);
        xlsx.utils.book_append_sheet(wb, ws, 'Harga');
        xlsx.writeFile(wb, excelFile);

        const apiPayload = scraped.map(p => ({
            brand_name: brandName,
            category_name: p.Category,
            weight: Math.round(p.Berat * 1000) / 1000,
            price_buy: p.Harga,
            price_buy_back: p.Buyback,
            parent: p.Berat === 1,
            type: 'gold'
        }));

        console.log(`[${brandName}] Sinkronisasi ke Backend API...`);
        const syncRes = await axios.post('https://api.nabungmas.my.id/api/gold-prices/sync', { prices: apiPayload });
        console.log(`[${brandName}] Sync Sukses:`, syncRes.data.message);
        console.log(`[${brandName}] Selesai!`);

    } catch (err) {
        console.error(`[${brandName}] ERROR:`, err.message);
        process.exit(1);
    }
})();
