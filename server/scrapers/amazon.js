const cheerio = require('cheerio');
const { fetchWithRetry } = require('../utils/httpClient');

const BASE = 'https://www.amazon.in';

async function scrapeAmazon(query, limit = 6) {
  const url = `${BASE}/s?k=${encodeURIComponent(query)}&ref=nb_sb_noss`;
  console.log(`[Amazon] Searching: ${url}`);

  let res;
  try {
    res = await fetchWithRetry(url, {
      headers: { Referer: 'https://www.amazon.in/' },
    });
  } catch (err) {
    console.warn(`[Amazon] ❌ Request failed: ${err.message}`);
    return [];
  }

  const html = res.data || '';

  // Detect CAPTCHA / block page
  if (html.includes('Type the characters you see') || html.includes('robot') || html.includes('api-services-support@amazon')) {
    console.warn('[Amazon] ⚠️  CAPTCHA or bot-block detected — 0 results returned');
    return [];
  }

  const $ = cheerio.load(html);
  const results = [];

  // Multiple card selector strategies
  const cardSelectors = [
    '[data-component-type="s-search-result"]',
    '.s-result-item[data-asin]',
    '[data-asin]:not([data-asin=""])',
    'div.sg-col-inner',
  ];

  let cards = $([]);
  for (const sel of cardSelectors) {
    const found = $(sel).filter((i, el) => $(el).attr('data-asin'));
    if (found.length > 1) {
      console.log(`[Amazon] Using selector "${sel}" → ${found.length} cards`);
      cards = found;
      break;
    }
  }

  if (cards.length === 0) {
    console.warn('[Amazon] ⚠️  No product cards found — page structure may have changed');
    return [];
  }

  cards.each((i, el) => {
    if (results.length >= limit) return false;
    try {
      const $el = $(el);
      const name = $el.find('h2 a span, h2 span.a-text-normal').first().text().trim();
      if (!name) return;

      // Price — try multiple selectors
      const priceWhole =
        $el.find('.a-price .a-price-whole').first().text().replace(/[^0-9]/g, '') ||
        $el.find('.a-price-whole').first().text().replace(/[^0-9]/g, '') ||
        $el.find('.a-color-price').first().text().replace(/[^0-9]/g, '');
      const price = parseInt(priceWhole, 10);
      if (!price) return;

      // MRP / original price
      const mrpText =
        $el.find('.a-text-price .a-offscreen').first().text().replace(/[^0-9]/g, '') ||
        $el.find('span[data-a-strike="true"]').first().text().replace(/[^0-9]/g, '');
      const originalPrice = parseInt(mrpText, 10) || Math.round(price * 1.15);
      const discount = originalPrice > price
        ? Math.round(((originalPrice - price) / originalPrice) * 100)
        : 0;

      // Rating — e.g. "4.3 out of 5 stars"
      const ratingText = $el.find('.a-icon-alt, [aria-label*="stars"]').first().text();
      const ratingMatch = ratingText.match(/[\d.]+/);
      const rating = ratingMatch ? parseFloat(ratingMatch[0]) : null;

      // Reviews count
      const reviewText =
        $el.find('span[aria-label*="ratings"], .a-size-base.s-underline-text').first().attr('aria-label') ||
        $el.find('.a-size-base.s-underline-text').first().text();
      const reviews = parseInt((reviewText || '').replace(/[^0-9]/g, ''), 10) || 0;

      const image = $el.find('img.s-image').attr('src') || null;
      const asin = $el.attr('data-asin');
      const productUrl = asin ? `${BASE}/dp/${asin}` : `${BASE}/s?k=${encodeURIComponent(query)}`;

      console.log(`[Amazon] ✅ ${name.slice(0, 50)} @ ₹${price}`);
      results.push({
        platform: 'Amazon', name, price, originalPrice,
        discount, rating, reviews, image,
        url: productUrl, inStock: true, currency: '₹',
      });
    } catch (e) {
      console.warn(`[Amazon] Card parse error: ${e.message}`);
    }
  });

  console.log(`[Amazon] Returning ${results.length} / ${cards.length} results`);
  return results;
}

module.exports = { scrapeAmazon };
