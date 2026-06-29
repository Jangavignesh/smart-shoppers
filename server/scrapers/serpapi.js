const SerpApi = require('google-search-results-nodejs');

/**
 * Searches Google Shopping via SerpApi to find results from a broad range of stores.
 */
async function scrapeSerpApi(query, limit = 10) {
  const apiKey = process.env.SERP_API_KEY;
  if (!apiKey) {
    console.warn('[SerpApi] ⚠️ Skipping: SERP_API_KEY not found in .env');
    return [];
  }

  const search = new SerpApi.GoogleSearch(apiKey);

  const params = {
    engine: "google_shopping",
    q: query,
    gl: "in",      // Search in India
    hl: "en",      // Results in English
    location: "India",
    google_domain: "google.co.in"
  };

  return new Promise((resolve) => {
    try {
      search.json(params, (data) => {
        const shoppingResults = data.shopping_results || [];
        const results = [];

        shoppingResults.slice(0, limit).forEach(item => {
          // Parse current price: extract the first valid numeric group including decimals
          // e.g., "₹1,215.00" -> "1215"
          const cleanPrice = (str) => {
            if (!str) return 0;
            const match = str.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
            return match ? Math.floor(parseFloat(match[1])) : 0;
          };

          const price = cleanPrice(item.price);
          if (!price) return;

          // Try to calculate discount if old_price exists
          let originalPrice = price;
          let discount = 0;
          if (item.old_price) {
            const oldPrice = cleanPrice(item.old_price);
            // Sanity Check: If oldPrice is unreasonably high (e.g., > 10x current), ignore it
            if (oldPrice > price && oldPrice < price * 10) {
              originalPrice = oldPrice;
              discount = Math.round(((oldPrice - price) / oldPrice) * 100);
            }
          }

          results.push({
            platform: item.source || 'Shopping',
            name: item.title,
            price: price,
            originalPrice: originalPrice,
            discount: discount,
            rating: item.rating || null,
            reviews: item.reviews || 0,
            image: item.thumbnail,
            url: item.link || item.product_link, // Try link (merchant) first, then product page
            inStock: true,
            currency: '₹',
            isGlobal: true
          });
        });

        console.log(`[SerpApi] ✅ Found ${results.length} products via Google Shopping`);
        resolve(results);
      });
    } catch (err) {
      console.error('[SerpApi] ❌ Error:', err.message);
      resolve([]);
    }
  });
}

module.exports = { scrapeSerpApi };
