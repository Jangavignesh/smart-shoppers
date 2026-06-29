const cheerio = require('cheerio');
const { fetchWithRetry } = require('../utils/httpClient');

const BASE = 'https://www.meesho.com';

async function scrapeMeesho(query, limit = 6) {
  const results = [];

  // ── Strategy 1: Meesho internal search API (GraphQL) ───────────────────
  try {
    const apiUrl = 'https://www.meesho.com/api/v1/products/search';
    console.log(`[Meesho] Trying API: ${apiUrl}`);

    const apiRes = await fetchWithRetry(apiUrl, {
      params: {
        query,
        page: 1,
        page_size: limit,
        sort: 'popularity',
      },
      headers: {
        Referer: BASE,
        Accept: 'application/json',
        'x-meesho-client': 'meesho-web',
        'x-meesho-traffic-type': 'organic',
      },
    });

    const data = typeof apiRes.data === 'string' ? JSON.parse(apiRes.data) : apiRes.data;
    const products = data?.data?.products || data?.products || [];
    console.log(`[Meesho] API returned ${products.length} products`);

    products.slice(0, limit).forEach(p => {
      try {
        const price = parseFloat(p.min_price || p.price || p.discountedPrice || 0);
        if (!price) return;
        const mrp = parseFloat(p.max_price || p.mrp || price * 1.2);
        const discount = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
        const name = p.name || p.product_name || p.label || '';
        if (!name) return;
        console.log(`[Meesho] ✅ (API) ${name.slice(0, 50)} @ ₹${price}`);
        results.push({
          platform: 'Meesho', name, price, originalPrice: mrp,
          discount, rating: p.rating || null,
          reviews: p.rating_count || p.ratingCount || 0,
          image: p.images?.[0]?.url || p.image_url || p.coverImage || null,
          url: p.catalog_id ? `${BASE}/product/${p.catalog_id}` :
               p.id ? `${BASE}/product/${p.id}` : `${BASE}/search?q=${encodeURIComponent(query)}`,
          inStock: true, currency: '₹',
        });
      } catch (e) {}
    });

    if (results.length > 0) return results;
  } catch (e) {
    console.log(`[Meesho] API failed: ${e.message} — trying __NEXT_DATA__`);
  }

  // ── Strategy 2: __NEXT_DATA__ page JSON ────────────────────────────────
  const url = `${BASE}/search?q=${encodeURIComponent(query)}`;
  console.log(`[Meesho] Page: ${url}`);

  let res;
  try {
    res = await fetchWithRetry(url, {
      headers: { Referer: BASE, 'x-meesho-client': 'meesho-web' },
    });
  } catch (err) {
    console.warn(`[Meesho] ❌ Request failed: ${err.message}`);
    return [];
  }

  const $ = cheerio.load(res.data || '');

  $('script#__NEXT_DATA__').each((i, el) => {
    try {
      const data = JSON.parse($(el).html());
      const products =
        data?.props?.pageProps?.searchPageProps?.catalogs ||
        data?.props?.pageProps?.catalogList ||
        data?.props?.pageProps?.products ||
        data?.props?.pageProps?.data?.products || [];
      console.log(`[Meesho] __NEXT_DATA__ found ${products.length} products`);

      products.slice(0, limit).forEach(p => {
        try {
          const price = parseFloat(p.minPrice || p.price || p.discountedPrice || 0);
          if (!price) return;
          const mrp = parseFloat(p.maxPrice || p.mrp || price * 1.2);
          const discount = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
          const name = p.name || p.product_name || '';
          if (!name) return;
          console.log(`[Meesho] ✅ (NEXT_DATA) ${name.slice(0, 50)} @ ₹${price}`);
          results.push({
            platform: 'Meesho', name, price, originalPrice: mrp,
            discount, rating: p.rating || null,
            reviews: p.ratingCount || 0,
            image: p.images?.[0]?.url || p.coverImage || null,
            url: `${BASE}/product/${p.catalogId || p.id || ''}`,
            inStock: true, currency: '₹',
          });
        } catch (e) {}
      });
    } catch (e) {
      console.log(`[Meesho] __NEXT_DATA__ parse failed: ${e.message}`);
    }
  });

  if (results.length > 0) return results;

  // ── Strategy 3: HTML element fallback ──────────────────────────────────
  const cards = $('[class*="ProductCard"], [class*="product-card"], div[data-testid*="product"]');
  console.log(`[Meesho] HTML fallback: ${cards.length} cards`);

  cards.each((i, el) => {
    if (results.length >= limit) return false;
    try {
      const $el = $(el);
      const name = $el.find('p[class*="ProductTitle"], span[class*="title"], h4').first().text().trim();
      const priceText = $el.find('h5[class*="price"], span[class*="price"], [class*="discountedPrice"]').first().text().replace(/[^0-9]/g, '');
      const price = parseInt(priceText, 10);
      if (!name || !price) return;
      const image = $el.find('img').attr('src') || null;
      const href  = $el.find('a').attr('href') || '';
      console.log(`[Meesho] ✅ (HTML) ${name.slice(0, 50)} @ ₹${price}`);
      results.push({
        platform: 'Meesho', name, price, originalPrice: Math.round(price * 1.2),
        discount: 0, rating: null, reviews: 0, image,
        url: href.startsWith('http') ? href : `${BASE}${href}`,
        inStock: true, currency: '₹',
      });
    } catch (e) {}
  });

  console.log(`[Meesho] Returning ${results.length} results`);
  return results;
}

module.exports = { scrapeMeesho };
