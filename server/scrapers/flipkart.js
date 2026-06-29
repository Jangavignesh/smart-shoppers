const cheerio = require('cheerio');
const { fetchWithRetry } = require('../utils/httpClient');

const BASE = 'https://www.flipkart.com';

async function scrapeFlipkart(query, limit = 6) {
  const url = `${BASE}/search?q=${encodeURIComponent(query)}&otracker=search&marketplace=FLIPKART`;
  console.log(`[Flipkart] Searching: ${url}`);

  let res;
  try {
    res = await fetchWithRetry(url, {
      headers: { Referer: 'https://www.flipkart.com/' },
    });
  } catch (err) {
    console.warn(`[Flipkart] ❌ Request failed: ${err.message}`);
    return [];
  }

  const html = res.data || '';

  // Detect block / login wall
  if (html.includes('captcha') || html.toLowerCase().includes('access denied')) {
    console.warn('[Flipkart] ⚠️  Bot-block/CAPTCHA detected — 0 results returned');
    return [];
  }

  const $ = cheerio.load(html);
  const results = [];

  // ── Strategy 1: __NEXT_DATA__ embedded JSON (most stable) ──────────────
  let fromJson = false;
  $('script#__NEXT_DATA__').each((_, el) => {
    try {
      const data = JSON.parse($(el).html());
      const slots =
        data?.props?.pageProps?.initialState?.searchResult?.SEARCH?.products ||
        data?.props?.pageProps?.searchData?.products ||
        [];
      if (slots.length > 0) {
        console.log(`[Flipkart] __NEXT_DATA__ found ${slots.length} products`);
        slots.slice(0, limit).forEach(p => {
          try {
            const info = p?.productInfo?.value || p;
            const name   = info.name || info.title || '';
            const price  = parseInt((info.pricing?.finalPrice?.value || info.price || '0').toString().replace(/[^0-9]/g, ''), 10);
            if (!name || !price) return;
            const mrp    = parseInt((info.pricing?.mrp?.value || info.mrp || price).toString().replace(/[^0-9]/g, ''), 10) || Math.round(price * 1.1);
            const discount = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
            const rating = parseFloat(info.rating?.average) || null;
            const reviews = parseInt(info.rating?.count || 0, 10);
            const image  = info.images?.[0]?.url || info.image || null;
            const href   = info.url || '';
            results.push({
              platform: 'Flipkart', name, price, originalPrice: mrp,
              discount, rating, reviews, image,
              url: href.startsWith('http') ? href : `${BASE}${href}`,
              inStock: true, currency: '₹',
            });
            console.log(`[Flipkart] ✅ (JSON) ${name.slice(0, 50)} @ ₹${price}`);
          } catch (e) {}
        });
        fromJson = results.length > 0;
      }
    } catch (e) {
      console.log(`[Flipkart] __NEXT_DATA__ parse failed: ${e.message}`);
    }
  });

  if (fromJson) return results;

  // ── Strategy 2: HTML selectors (updated for 2024-2025 Flipkart classes) ─
  // Flipkart's class names change, so we try several known patterns
  const nameSelectors   = ['.KzDlHZ', '.WKTcLC', '.IRpwTa', '._4rR01T', '.s1Q9rs', 'a[title]'];
  const priceSelectors  = ['._30jeq3', '.Nx9bqj', '._1_WHN1', '.hl05eU .Nx9bqj'];
  const mrpSelectors    = ['._3I9_wc', '.yRaY8j', '._2p6lqe'];
  const discSelectors   = ['._3Ay6Sb span', '.UkUFwK span', '._1mkR34'];
  const ratingSelectors = ['._3LWZlK', '.XQDdHH', '.gUuXy-'];
  const reviewSelectors = ['span._2_R_DZ', 'span.Wphh3N', 'span._13vcmD'];

  // Find product links and get their common parent container
  const candidates = [];
  $('a[href*="/p/"]').each((i, el) => {
    const parentContainer = $(el).closest('div[style], div[data-id], ._1AtVbE, .c3e8zn, .slp-card, ._75_9f3, ._1sdM6S');
    const hasPrice = priceSelectors.some(s => parentContainer.find(s).length > 0);
    if (parentContainer.length && hasPrice) {
      // Ensure we don't add the same container twice
      if (!candidates.includes(parentContainer[0])) {
        candidates.push(parentContainer[0]);
      }
    }
  });

  console.log(`[Flipkart] HTML: ${candidates.length} candidate cards`);

  $(candidates).each((i, el) => {
    if (results.length >= limit) return false;
    try {
      const $el = $(el);

      const name = nameSelectors.reduce((acc, s) => acc || $el.find(s).first().text().trim() || $el.find('a[title]').attr('title') || '', '');
      if (!name) return;

      const priceText = priceSelectors.reduce((acc, s) => acc || $el.find(s).first().text(), '');
      const price = parseInt(priceText.replace(/[^0-9]/g, ''), 10);
      if (!price) return;

      const mrpText = mrpSelectors.reduce((acc, s) => acc || $el.find(s).first().text(), '');
      const originalPrice = parseInt(mrpText.replace(/[^0-9]/g, ''), 10) || Math.round(price * 1.1);

      const discText = discSelectors.reduce((acc, s) => acc || $el.find(s).first().text(), '');
      const discount = parseInt(discText.replace(/[^0-9]/g, ''), 10) ||
        (originalPrice > price ? Math.round(((originalPrice - price) / originalPrice) * 100) : 0);

      const ratingText = ratingSelectors.reduce((acc, s) => acc || $el.find(s).first().text(), '');
      const rating = parseFloat(ratingText) || null;

      const reviewText = reviewSelectors.reduce((acc, s) => acc || $el.find(s).first().text(), '');
      const reviews = parseInt(reviewText.replace(/[^0-9]/g, ''), 10) || 0;

      const image = $el.find('img._396cs4, img.DByuf4, img._2r_T1I, img').first().attr('src') || null;
      const href  = ($el.find('a[href*="/p/"]').first().attr('href') || '').split('?')[0];
      const productUrl = href ? `${BASE}${href}` : `${BASE}/search?q=${encodeURIComponent(query)}`;

      console.log(`[Flipkart] ✅ (HTML) ${name.slice(0, 50)} @ ₹${price}`);
      results.push({
        platform: 'Flipkart', name, price, originalPrice,
        discount, rating, reviews, image,
        url: productUrl, inStock: true, currency: '₹',
      });
    } catch (e) {
      console.warn(`[Flipkart] Card parse error: ${e.message}`);
    }
  });

  console.log(`[Flipkart] Returning ${results.length} results`);
  return results;
}

module.exports = { scrapeFlipkart };
