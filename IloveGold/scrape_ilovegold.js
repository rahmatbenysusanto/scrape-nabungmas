'use strict';

const axios = require('axios');
const cheerio = require('cheerio');
const xlsx = require('xlsx');

const brandName = 'I Love Emas';
const excelFile = 'ilove_gold.xlsx';
const pageUrl = 'https://offer.iloveemas.co.id/home-page-3263395861';

function parsePrice(text) {
    const clean = String(text).replace(/[^0-9]/g, '').trim();
    const n = parseInt(clean, 10);
    return isNaN(n) ? 0 : n;
}

// "K5" -> "Kadar 5K"; "K24 99,9%" -> "Kadar 24K (99,9%)";
// "K24 99%" -> "Kadar 24K (99%)". Satu harga per gram, harga kami beli = buyback.
function toKadarCategory(label) {
    const m = label.match(/^K(\d+)\s*(.+)?$/i);
    if (!m) return null;
    return `Kadar ${parseInt(m[1], 10)}K${m[2] ? ` (${m[2].trim()})` : ''}`;
}

(async () => {
    try {
        console.log(`[${brandName}] Mengambil ${pageUrl}...`);
        const { data: html } = await axios.get(pageUrl, {
            timeout: 45000,
            headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126 Safari/537.36' }
        });

        const $ = cheerio.load(html);
        const scraped = [];

        const add = (Category, Harga, type = 'gold') => {
            if (Harga <= 0) {
                console.warn(`[${brandName}] Harga untuk ${Category} tidak ditemukan`);
                return;
            }
            scraped.push({ Brand: brandName, Category, Berat: 1, Harga, Buyback: Harga, Type: type });
            console.log(`  ${Category}: Rp ${Harga.toLocaleString('id-ID')}`);
        };

        $('.table-parent').each((_, el) => {
            const title = $(el).find('h3').first().text().trim();
            const rows = $(el).find('.table-content');

            if (title === 'Produk') {
                // Logam mulia batangan: LM CERTI (2026/2024-2025/2021-2023/2018-2020), LM RETRO, UBS, GOLDBAR.
                rows.each((_, r) => {
                    const cells = $(r).find('p').map((_, p) => $(p).text().trim()).get();
                    if (cells.length < 2) return;
                    add(cells[0], parsePrice(cells[1]));
                });
            } else if (title === 'Kadar Karat') {
                rows.each((_, r) => {
                    const cells = $(r).find('p').map((_, p) => $(p).text().trim()).get();
                    if (cells.length < 2) return;
                    const cat = toKadarCategory(cells[0]);
                    if (cat) add(cat, parsePrice(cells[1]));
                });
            } else if (title === 'Harga Perak') {
                // Kolom: Produk | High Quality | Low Quality.
                rows.each((_, r) => {
                    const cells = $(r).find('p').map((_, p) => $(p).text().trim()).get();
                    if (cells.length < 3) return;
                    add('Perak High Quality', parsePrice(cells[1]), 'silver');
                    add('Perak Low Quality', parsePrice(cells[2]), 'silver');
                });
            }
        });

        if (scraped.length === 0) {
            throw new Error('Gagal mengambil data harga. Website mungkin berubah struktur.');
        }

        console.log(`[${brandName}] Menyimpan ${scraped.length} data ke Excel...`);
        const wb = xlsx.utils.book_new();
        const ws = xlsx.utils.json_to_sheet(scraped.map(({ Brand, Category, Berat, Harga, Buyback }) => ({ Brand, Category, Berat, Harga, Buyback })));
        xlsx.utils.book_append_sheet(wb, ws, 'Harga');
        xlsx.writeFile(wb, excelFile);

        const apiPayload = scraped.map(p => ({
            brand_name: brandName,
            category_name: p.Category,
            weight: p.Berat,
            price_buy: p.Harga,
            price_buy_back: p.Buyback,
            type: p.Type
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
