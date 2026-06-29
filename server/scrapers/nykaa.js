const cheerio = require('cheerio');
const { fetchWithRetry } = require('../utils/httpClient');

const BASE = 'https://www.nykaa.com';

async function scrapeNykaa(query, limit = 6) {
  const results = [];

  // ── Strategy 1: Nykaa public search API (most reliable) ────────────────
  try {
    const apiUrl = `https://www.nykaa.com/api/2.0/product_aggregation/?q=${encodeURIComponent(query)}&currentPage=1&pageSize=${limit}&sortBy=popularity&interlinking=1`;
    console.log(`[Nykaa] API: ${apiUrl}`);

    const apiRes = await fetchWithRetry(apiUrl, {
      headers: {
        Referer: BASE,
        Accept: 'application/json',
        'x-location-code': 'MH',
      },
    });

    const data = typeof apiRes.data === 'string' ? JSON.parse(apiRes.data) : apiRes.data;
    const products = data?.response?.products || data?.products || [];
    console.log(`[Nykaa] API returned ${products.length} products`);

    products.slice(0, limit).forEach(p => {
      try {
        const price = parseInt((p.offer_price || p.price || 0).toString().replace(/[^0-9]/g, ''), 10);
        if (!price) return;
        const mrp = parseInt((p.mrp || p.original_price || price).toString().replace(/[^0-9]/g, ''), 10) || Math.round(price * 1.15);
        const discount = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
        const name = p.name || p.title || '';
        if (!name) return;
        console.log(`[Nykaa] ✅ (API) ${name.slice(0, 50)} @ ₹${price}`);
        results.push({
          platform: 'Nykaa', name, price, originalPrice: mrp,
          discount, rating: p.rating || null,
          reviews: p.ratings_count || p.reviewCount || 0,
          image: p.imgUrl || p.image_url || null,
          url: p.slug ? `${BASE}/${p.slug}` :
               p.url ? (p.url.startsWith('http') ? p.url : `${BASE}${p.url}`) :
               `${BASE}/search/result/?q=${encodeURIComponent(query)}`,
          inStock: p.in_stock !== false,
          currency: '₹',
        });
      } catch (e) {}
    });

    if (results.length > 0) return results;
  } catch (e) {
    console.log(`[Nykaa] API failed: ${e.message} — trying __NEXT_DATA__`);
  }

  // ── Strategy 2: __NEXT_DATA__ page JSON ────────────────────────────────
  const url = `${BASE}/search/result/?q=${encodeURIComponent(query)}&root=search&searchType=Manual`;
  console.log(`[Nykaa] Page: ${url}`);

  let res;
  try {
    res = await fetchWithRetry(url, {
      headers: { Referer: BASE, 'x-location-code': 'MH' },
    });
  } catch (err) {
    console.warn(`[Nykaa] ❌ Request failed: ${err.message}`);
    return [];
  }

  const $ = cheerio.load(res.data || '');

  $('script#__NEXT_DATA__').each((i, el) => {
    try {
      const data = JSON.parse($(el).html());
      const products =
        data?.props?.pageProps?.searchResults?.products ||
        data?.props?.pageProps?.products ||
        data?.props?.pageProps?.data?.products || [];
      console.log(`[Nykaa] __NEXT_DATA__ found ${products.length} products`);

      products.slice(0, limit).forEach(p => {
        try {
          const price = parseInt((p.offer_price || p.price || 0).toString().replace(/[^0-9]/g, ''), 10);
          if (!price) return;
          const mrp = parseInt((p.mrp || p.original_price || price).toString().replace(/[^0-9]/g, ''), 10) || Math.round(price * 1.15);
          const discount = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          const name = p.name || p.title || '';
          if (!name) return;
          console.log(`[Nykaa] ✅ (NEXT) ${name.slice(0, 50)} @ ₹${price}`);
          results.push({
            platform: 'Nykaa', name, price, originalPrice: mrp,
            discount, rating: p.rating || null,
            reviews: p.ratings_count || p.reviewCount || 0,
            image: p.imgUrl || p.image_url || null,
            url: p.slug ? `${BASE}/${p.slug}` : `${BASE}/search/result/?q=${encodeURIComponent(query)}`,
            inStock: p.in_stock !== false, currency: '₹',
          });
        } catch (e) {}
      });
    } catch (e) {
      console.log(`[Nykaa] __NEXT_DATA__ parse failed: ${e.message}`);
    }
  });

  if (results.length > 0) return results;

  // ── Strategy 3: HTML element fallback ──────────────────────────────────
  const cards = $('.product-list-item, [class*="product-card"], [class*="ProductCard"]');
  console.log(`[Nykaa] HTML fallback: ${cards.length} cards`);

  cards.each((i, el) => {
    if (results.length >= limit) return false;
    try {
      const $el = $(el);
      const name = $el.find('[class*="product-name"], [class*="ProductName"], h3').first().text().trim();
      if (!name) return;
      const priceText = $el.find('[class*="offer-price"], [class*="OfferPrice"]').first().text().replace(/[^0-9]/g, '');
      const price = parseInt(priceText, 10);
      if (!price) return;
      const mrpText = $el.find('[class*="mrp"], [class*="MRP"], [class*="strike"]').first().text().replace(/[^0-9]/g, '');
      const originalPrice = parseInt(mrpText, 10) || Math.round(price * 1.15);
      const discount = originalPrice > price ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0;
      const image = $el.find('img').attr('src') || null;
      const href  = $el.find('a').attr('href') || '';
      console.log(`[Nykaa] ✅ (HTML) ${name.slice(0, 50)} @ ₹${price}`);
      results.push({
        platform: 'Nykaa', name, price, originalPrice,
        discount, rating: null, reviews: 0, image,
        url: href.startsWith('http') ? href : `${BASE}${href}`,
        inStock: true, currency: '₹',
      });
    } catch (e) {}
  });

  console.log(`[Nykaa] Returning ${results.length} results`);
  return results;
}

module.exports = { scrapeNykaa };
