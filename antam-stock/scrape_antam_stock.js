const axios = require('axios');
const cheerio = require('cheerio');

// stock-emas-harian carries stock qty; harga-emas-antam-harian carries prices.
// Both keyed by the same region order, with different container prefixes.
const REGIONS = [
    { name: 'Graha Dipta', stockId: 'stok-pulogadung', priceId: 'nav-pulogadung' },
    { name: 'Jabodetabek', stockId: 'stok-jabodetabek', priceId: 'nav-jabodetabek' },
    { name: 'Jawa & Bali', stockId: 'stok-jawabali', priceId: 'nav-jawabali' },
    { name: 'Luar Pulau Jawa', stockId: 'stok-luarjawa', priceId: 'nav-luarjawa' }
];

const HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'
};

const STOCK_URL = 'https://emasantam.id/stock-emas-harian';
const PRICE_URL = 'https://emasantam.id/harga-emas-antam-harian/';

const extractPrice = (text) => {
    const match = text.match(/Rp\s*([\d.]+)/);
    return match ? parseFloat(match[1].replace(/\./g, '')) : 0;
};

const extractStock = (text) => text.trim() || 'Sold Out';

// Returns { weight: price } for one region. Prices are uniform across boutiques.
async function fetchPrices($, region) {
    const pane = $(`#${region.priceId}`);
    if (!pane.length) {
        console.log(`[Antam Stock] Warning: Price pane ${region.priceId} not found.`);
        return {};
    }
    const table = pane.find('table').first();
    const prices = {};
    table.find('tbody tr').each((_i, row) => {
        const cols = $(row).find('td');
        if (cols.length < 2) return;
        const weight = $(cols[0]).text().trim();
        if (!/^[\d.]+$/.test(weight)) return;
        prices[weight] = extractPrice($(cols[1]).text());
    });
    return prices;
}

async function scrapeAntamStock() {
    try {
        console.log('[Antam Stock] Fetching data...');
        const [stockRes, priceRes] = await Promise.all([
            axios.get(STOCK_URL, { headers: HEADERS }),
            axios.get(PRICE_URL, { headers: HEADERS })
        ]);

        const $stock = cheerio.load(stockRes.data);
        const $price = cheerio.load(priceRes.data);
        const payload = [];

        for (const region of REGIONS) {
            const prices = await fetchPrices($price, region);

            const pane = $stock(`#${region.stockId}`);
            if (!pane.length) {
                console.log(`[Antam Stock] Warning: Stock pane ${region.stockId} not found.`);
                continue;
            }

            const table = pane.find('table').first();
            if (!table.length) continue;

            // Last thead row holds boutique names (first row has rowspan'd "Gramasi").
            const boutiques = [];
            table.find('thead tr').last().find('th, td').each((_i, el) => {
                boutiques.push($stock(el).text().trim());
            });

            table.find('tbody tr').each((_i, row) => {
                const cols = $stock(row).find('td');
                if (cols.length <= 1) return;

                const weightText = $stock(cols[0]).text().trim();
                if (!/^[\d.]+$/.test(weightText)) return;

                const price = prices[weightText] || 0;

                for (let j = 1; j < cols.length; j++) {
                    const boutiqueName = boutiques[j - 1];
                    if (!boutiqueName) continue;

                    payload.push({
                        region: region.name,
                        boutique: boutiqueName,
                        weight: weightText,
                        price,
                        stock_text: extractStock($stock(cols[j]).text())
                    });
                }
            });
        }

        console.log(`[Antam Stock] Parsed ${payload.length} stock items across all regions.`);

        const apiUrl = 'https://api.nabungmas.my.id/api';
        console.log(`[Antam Stock] Pushing to ${apiUrl}...`);
        const res = await axios.post(`${apiUrl}/antam-stocks/sync`, payload);
        console.log('[Antam Stock] Sync complete:', res.data.message);
    } catch (error) {
        console.error('[Antam Stock] Error:', error.message);
        if (error.response && error.response.data) {
            console.error('[Antam Stock] API Error Response:', error.response.data);
        }
    }
}

scrapeAntamStock();
