const { ApifyClient } = require('apify-client');

/**
 * High-reliability cloud scraper using Apify Actors.
 * Used as a fallback when local scrapers are blocked.
 */
async function scrapeWithApify(platform, query, limit = 5) {
  const apiKey = process.env.APIFY_API_KEY;
  if (!apiKey) {
    console.warn('[Apify] ⚠️ Skipping: APIFY_API_KEY not found in .env');
    return [];
  }

  const client = new ApifyClient({ token: apiKey });
  
  try {
    let actorId = '';
    let input = {};

    if (platform === 'amazon') {
      console.log(`[Apify] 🚀 Launching Amazon Cloud Scraper for: "${query}"`);
      actorId = 'apify/amazon-crawler';
      input = {
        categoryOrProductUrls: [{ url: `https://www.amazon.in/s?k=${encodeURIComponent(query)}` }],
        maxItemsPerStartUrl: limit,
        proxyConfiguration: { useApifyProxy: true }
      };
    } else if (platform === 'flipkart') {
      console.log(`[Apify] 🚀 Launching Flipkart Cloud Scraper for: "${query}"`);
      // Using the reliable e-commerce scraper configured for Flipkart
      actorId = 'apify/e-commerce-scraper';
      input = {
        startUrls: [{ url: `https://www.flipkart.com/search?q=${encodeURIComponent(query)}` }],
        maxItems: limit,
        proxyConfiguration: { useApifyProxy: true }
      };
    } else {
      return [];
    }

    // This call starts the actor and waits for it to finish (up to 60s by default)
    const run = await client.actor(actorId).call(input);
    const { items } = await client.dataset(run.defaultDatasetId).listItems();

    const results = items.map(item => {
      // Map platform-specific fields to FlashAI standard Result
      const price = parseInt((item.price || item.currentPrice || "0").toString().replace(/[^0-9]/g, ''), 10);
      return {
        platform: platform.charAt(0).toUpperCase() + platform.slice(1),
        name: item.title || item.name || query,
        price: price,
        originalPrice: parseInt((item.mrp || item.originalPrice || price).toString().replace(/[^0-9]/g, ''), 10),
        discount: item.discountPercentage || 0,
        rating: item.rating || item.stars || null,
        reviews: item.reviewsCount || item.reviews || 0,
        image: item.thumbnailImage || item.mainImage || item.image || null,
        url: item.url || item.productUrl || `https://www.${platform}.in`,
        inStock: true,
        currency: '₹',
        isCloud: true // Marker for UI
      };
    }).filter(r => r.price > 0);

    console.log(`[Apify] ✅ Cloud Scraper returned ${results.length} results for ${platform}`);
    return results;

  } catch (err) {
    console.error(`[Apify] ❌ Error scraping ${platform}:`, err.message);
    return [];
  }
}

/**
 * Helper to extract ASIN from Amazon URLs
 */
function extractASIN(url) {
  const match = url.match(/\/(?:dp|gp\/product)\/([A-Z0-9]{10})/i);
  return match ? match[1] : null;
}

/**
 * Helper to expand Amazon short URLs (amzn.in) to full URLs
 */
async function expandAmazonUrl(url) {
  if (!url.includes('amzn.in')) return url;
  const axios = require('axios');
  try {
    // Perform a direct HEAD request to follow redirects without using the ScraperAPI proxy
    const res = await axios.get(url, { 
      maxRedirects: 5, 
      validateStatus: (status) => status >= 200 && status < 400,
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36' }
    });
    return res.request?.res?.responseUrl || url;
  } catch (err) {
    console.warn('[Apify] URL Expansion failed, using original:', err.message);
    return url;
  }
}

/**
 * Fetches deep historical pricing data using the Pro History Actor.
 */
async function fetchAmazonProHistory(asinOrUrl) {
  const apiKey = process.env.APIFY_API_KEY;
  if (!apiKey) throw new Error('APIFY_API_KEY missing');

  const client = new ApifyClient({ token: apiKey });
  
  // 1. Expand short URL if necessary
  const fullUrl = await expandAmazonUrl(asinOrUrl);

  // 2. Try to find ASIN from the full URL
  const asin = extractASIN(fullUrl);
  const identifier = asin || fullUrl;

  console.log(`[Apify] 📈 Fetching Pro History for ID: ${identifier}`);

  try {
    const run = await client.actor('radeance/amazon-price-history-api').call({
      identifiers: [identifier],
      country: fullUrl.includes('.in') ? 'in' : 'us',
      proxyConfiguration: { useApifyProxy: true }
    });

    const { items } = await client.dataset(run.defaultDatasetId).listItems();
    if (!items || items.length === 0) {
      console.warn('[Apify] ⚠️ Actor completed but dataset is empty.');
      return { history: [] };
    }

    const item = items[0];
    console.log('[Apify] 📦 Raw Data Received From Actor:', JSON.stringify(item).slice(0, 500) + '...');
    
    // Attempt multiple possible field names for history
    const rawHistory = item.buyBoxPriceHistory || item.priceHistory || item.price_history || item.historical_data || [];
    
    console.log(`[Apify] 📊 Found ${rawHistory.length} history points.`);

    const formattedHistory = rawHistory.map(h => ({
      price: h.price || h.value || h.current_price,
      timestamp: h.timestamp || h.date || h.check_time
    })).filter(h => h.price > 0 && h.timestamp);

    return {
      name: item.title || item.name,
      currentPrice: item.currentPrice || item.price,
      history: formattedHistory
    };

  } catch (err) {
    console.error('[Apify] Pro History Error:', err.message);
    throw err;
  }
}

module.exports = { scrapeWithApify, fetchAmazonProHistory };
