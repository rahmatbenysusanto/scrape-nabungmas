'use strict';
const xlsx = require('xlsx');
const axios = require('axios');

const brandName = 'EmasKita';
const excelFile = 'emaskita.xlsx';
// Web emaskita lama sudah tidak update. Sumber harga: halaman HRTA Gold
// https://hrtagold.id/en/gold-price → API JSON publik (tanpa browser).
const PRICE_URL = 'https://hrtagold.id/api/v1/brandings/price/daily';

// Kategori mengikuti data lama di backend: pecahan kecil = MICRO, sisanya SMALL BAR.
// ponytail: batas 100g sesuai daftar lama; naikkan kalau EmasKita jual pecahan besar.
function resolveCategory(gramasi) {
    if (gramasi <= 0.25) return 'MICRO';
    if (gramasi <= 100) return 'SMALL BAR';
    return null;
}

(async () => {
    try {
        console.log(`[${brandName}] Mengambil harga harian: ${PRICE_URL}`);
        const { data: res } = await axios.get(PRICE_URL, {
            headers: { 'User-Agent': 'Mozilla/5.0 Chrome/120' },
            timeout: 60000
        });

        const gold = (res.data || []).find(s => s.series === 'Gold');
        if (!gold) throw new Error('Seri Gold tidak ditemukan di API HRTA');

        const scraped = [];
        for (const p of gold.prices) {
            const category = resolveCategory(p.gramasi);
            if (!category || !(p.price > 0)) continue;

            scraped.push({
                Brand: brandName,
                Category: category,
                Berat: p.gramasi,
                Harga: p.price,
                Buyback: p.buyback_price || p.price
            });
            console.log(`  [${category}] ${p.gramasi}g: beli Rp ${p.price.toLocaleString('id-ID')} | buyback Rp ${(p.buyback_price || p.price).toLocaleString('id-ID')}`);
        }

        console.log(`[${brandName}] Menyimpan ${scraped.length} data ke Excel...`);
        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(scraped);
        xlsx.utils.book_append_sheet(wb, ws, 'Sheet1');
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
