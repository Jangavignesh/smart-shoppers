const cheerio = require('cheerio');
const { fetchWithRetry } = require('../utils/httpClient');

const BASE = 'https://www.myntra.com';

/**
 * Myntra has a public search API that returns JSON directly.
 * We use that as the primary approach, then fall back to HTML scraping.
 */
async function scrapeMyntra(query, limit = 6) {
  const results = [];

  // ── Strategy 1: Myntra internal search API (JSON — very reliable) ──────
  try {
    const apiUrl = `${BASE}/gateway/v2/search/${encodeURIComponent(query)}?sort=popularity&p=1&rows=${limit}&o=0&plaEnabled=false`;
    console.log(`[Myntra] API: ${apiUrl}`);

    const apiRes = await fetchWithRetry(apiUrl, {
      headers: {
        Referer: 'https://www.myntra.com/',
        'x-myntraweb-request': '1',
        Accept: 'application/json',
      },
    });

    const data = typeof apiRes.data === 'string' ? JSON.parse(apiRes.data) : apiRes.data;
    const products = data?.response?.products || data?.products || [];

    console.log(`[Myntra] API returned ${products.length} products`);

    products.slice(0, limit).forEach(p => {
      try {
        const price  = p.price || p.discountedPrice || 0;
        const mrp    = p.mrp   || p.mrpMax || Math.round(price * 1.2);
        const discount = p.discount || (mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0);
        const name   = p.productName || p.name || '';
        if (!name || !price) return;

        console.log(`[Myntra] ✅ (API) ${name.slice(0, 50)} @ ₹${price}`);
        results.push({
          platform: 'Myntra', name, price, originalPrice: mrp,
          discount: discount > 0 ? discount : 0,
          rating: p.rating || null,
          reviews: p.ratingCount || 0,
          image: p.searchImage || p.images?.[0] || null,
          url: p.landingPageUrl ? `${BASE}/${p.landingPageUrl}` : `${BASE}/search?q=${encodeURIComponent(query)}`,
          inStock: p.available !== false,
          currency: '₹',
        });
      } catch (e) {}
    });

    if (results.length > 0) return results;
  } catch (e) {
    console.log(`[Myntra] API failed: ${e.message} — trying HTML fallback`);
  }

  // ── Strategy 2: HTML page with embedded JSON ────────────────────────────
  // URL: myntra.com/face-wash?rawQuery=face+wash  (fixed regex — was missing global flag)
  const url = `${BASE}/${encodeURIComponent(query.replace(/\s+/g, '-'))}?rawQuery=${encodeURIComponent(query)}`;
  console.log(`[Myntra] HTML: ${url}`);

  let res;
  try {
    res = await fetchWithRetry(url, {
      headers: {
        Referer: 'https://www.myntra.com/',
        'sec-ch-ua': '"Google Chrome";v="124"',
      },
    });
  } catch (err) {
    console.warn(`[Myntra] ❌ HTML request failed: ${err.message}`);
    return [];
  }

  const $ = cheerio.load(res.data || '');

  // Try extracting embedded JSON from script tags
  let productData = null;
  $('script').each((i, el) => {
    const content = $(el).html() || '';
    if (productData) return false;
    if (content.includes('"products"') && content.includes('"styleId"')) {
      try {
        // Look for window.__myntraweb__ = {...}
        const m1 = content.match(/window\.__myntraweb__\s*=\s*(\{[\s\S]+?\});\s*<\/script>/);
        if (m1) { productData = JSON.parse(m1[1]); return false; }
        // Fallback: raw JSON object containing "products"
        const m2 = content.match(/\{"products"\s*:\s*\[[\s\S]+?\][\s\S]*?\}/);
        if (m2) { productData = JSON.parse(m2[0]); return false; }
      } catch (e) {}
    }
  });

  if (productData) {
    const products =
      productData?.searchData?.results?.products ||
      productData?.products || [];

    products.slice(0, limit).forEach(p => {
      try {
        const price  = p.price || p.discountedPrice || 0;
        const mrp    = p.mrp   || p.mrpMax || Math.round(price * 1.2);
        const discount = p.discount || (mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0);
        const name   = p.productName || p.name || '';
        if (!name || !price) return;
        console.log(`[Myntra] ✅ (JSON) ${name.slice(0, 50)} @ ₹${price}`);
        results.push({
          platform: 'Myntra', name, price, originalPrice: mrp,
          discount: discount > 0 ? discount : 0,
          rating: p.rating || null, reviews: p.ratingCount || 0,
          image: p.searchImage || p.images?.[0] || null,
          url: p.landingPageUrl ? `${BASE}/${p.landingPageUrl}` : `${BASE}/search?q=${encodeURIComponent(query)}`,
          inStock: p.available !== false, currency: '₹',
        });
      } catch (e) {}
    });
    if (results.length > 0) return results;
  }

  // ── Strategy 3: Raw HTML element scraping ───────────────────────────────
  const htmlCards = $('.product-base, .results-base li, [class*="product-card"]');
  console.log(`[Myntra] HTML elements: ${htmlCards.length} cards`);

  htmlCards.each((i, el) => {
    if (results.length >= limit) return false;
    try {
      const $el = $(el);
      const name =
        $el.find('.product-product, .product-title, h3.product-base, h4').first().text().trim();
      if (!name) return;
      const priceText = $el.find('.product-discountedPrice, [class*="discountedPrice"]').first().text().replace(/[^0-9]/g, '');
      const price = parseInt(priceText, 10);
      if (!price) return;
      const mrpText = $el.find('.product-strike, [class*="strike"]').first().text().replace(/[^0-9]/g, '');
      const originalPrice = parseInt(mrpText, 10) || Math.round(price * 1.2);
      const discount = originalPrice > price ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0;
      const image = $el.find('img').attr('src') || null;
      const href  = $el.find('a').attr('href') || '';
      console.log(`[Myntra] ✅ (HTML) ${name.slice(0, 50)} @ ₹${price}`);
      results.push({
        platform: 'Myntra', name, price, originalPrice,
        discount, rating: null, reviews: 0, image,
        url: href.startsWith('http') ? href : `${BASE}${href}`,
        inStock: true, currency: '₹',
      });
    } catch (e) {}
  });

  console.log(`[Myntra] Returning ${results.length} results`);
  return results;
}

module.exports = { scrapeMyntra };
