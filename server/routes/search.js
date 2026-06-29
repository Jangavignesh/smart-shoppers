const express = require('express');
const router = express.Router();
const { getDB } = require('../database');

const { scrapeSerpApi }  = require('../scrapers/serpapi');
const { extractProductFromUrl } = require('../scrapers/urlScraper');
const { getCache, setCache } = require('../utils/cache');

async function recordPriceHistory(productData, platformsResults) {
  try {
    const db = await getDB();
    // Use a hash or normalized URL as external_id to track the same product
    const externalId = productData.originalUrl || productData.url;
    if (!externalId) return;

    // 1. Ensure product exists
    await db.run(
      `INSERT INTO products (external_id, name, image, url) 
       VALUES (?, ?, ?, ?) 
       ON CONFLICT(external_id) DO UPDATE SET name=excluded.name, image=excluded.image`,
      [externalId, productData.name, productData.image, externalId]
    );

    const product = await db.get('SELECT id FROM products WHERE external_id = ?', [externalId]);
    
    // 2. Record the price for each platform found
    for (const r of platformsResults) {
      await db.run(
        `INSERT INTO price_history (product_id, price, platform) VALUES (?, ?, ?)`,
        [product.id, r.price, r.platform]
      );
    }
  } catch (err) {
    console.error('[DB ERROR] Failed to record history:', err.message);
  }
}

async function runWithConcurrency(tasks, concurrency) {
  const results = new Array(tasks.length);
  let index = 0;
  async function worker() {
    while (index < tasks.length) {
      const i = index++;
      try { results[i] = await tasks[i](); }
      catch (e) { results[i] = []; }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, tasks.length) }, worker));
  return results;
}

const STOP = new Set(['for','and','or','the','a','an','of','in','with','by','to','on','at','from','is','are','new','best','buy','ml','gm','g','kg','l','pack','free','india','online','digital','lcd','display','home','black','white','silver','gold','red','blue']);

function tokenise(str) {
  return str.toLowerCase().replace(/[^a-z0-9]/g, ' ').split(/\s+/).filter(t => t.length > 2 && !STOP.has(t));
}

function overlapScore(queryTokens, productName) {
  if (!queryTokens.length) return 1;
  const nameSet = new Set(tokenise(productName));
  return queryTokens.filter(t => nameSet.has(t)).length / queryTokens.length;
}

function filterRelevant(results, queryTokens) {
  if (queryTokens.length < 2) return results;
  // Use 40% threshold for better precision (previously 30%)
  return results.filter(r => overlapScore(queryTokens, r.name) >= 0.40);
}

router.get('/', async (req, res, next) => {
  try {
    const query = (req.query.q || '').trim();
    if (!query) return res.status(400).json({ error: 'Query "q" is required' });

    const cacheKey = `search:${query}`;
    const cachedData = getCache(cacheKey);
    if (cachedData) {
      console.log(`CACHE HIT for key: ${cacheKey}`);
      return res.json(cachedData);
    }
    console.log(`CACHE MISS for key: ${cacheKey}`);

    const requestedPlatforms = ['serpapi'];

    const scraperMap = {
      serpapi:  () => scrapeSerpApi(query, 12),
    };

    const platforms = requestedPlatforms.filter(p => scraperMap[p]);
    const tasks = platforms.map(p => async () => {
      try {
        const r = await scraperMap[p]();
        console.log(`[Search] ${p} returned ${r.length} results`);
        return r;
      } catch (err) {
        console.warn(`[WARN] ${p}:`, err.message);
        return [];
      }
    });

    const raw = await runWithConcurrency(tasks, 3);
    let flat = raw.flat().filter(r => r.price > 0 && r.name);

    const qTokens = tokenise(query);
    console.log(`[Search] Query tokens: ${JSON.stringify(qTokens)}`);
    console.log(`[Search] Total before filter: ${flat.length}`);
    flat = filterRelevant(flat, qTokens);
    console.log(`[Search] Total after filter: ${flat.length}`);

    flat.sort((a, b) => {
      const sd = overlapScore(qTokens, b.name) - overlapScore(qTokens, a.name);
      return Math.abs(sd) > 0.15 ? sd : a.price - b.price;
    });

    if (flat.length > 0) flat[0].bestDeal = true;
    const prices = flat.map(r => r.price);
    const stats = flat.length > 0 ? {
      lowest: Math.min(...prices), highest: Math.max(...prices),
      avgPrice: Math.round(prices.reduce((a,b) => a+b,0) / prices.length),
      maxSavings: Math.max(...prices) - Math.min(...prices),
      platformCount: new Set(flat.map(r => r.platform)).size,
      totalResults: flat.length,
    } : null;

    const responseData = { query, stats, results: flat, scrapedAt: new Date().toISOString() };
    setCache(cacheKey, responseData);
    
    res.json(responseData);
  } catch (err) { next(err); }
});

router.get('/url', async (req, res, next) => {
  try {
    const url = (req.query.u || '').trim();
    if (!url) return res.status(400).json({ error: 'URL "u" is required' });

    const cacheKey = `url:${url}`;
    const cachedData = getCache(cacheKey);
    if (cachedData) {
      console.log(`CACHE HIT for key: ${cacheKey}`);
      return res.json(cachedData);
    }
    console.log(`CACHE MISS for key: ${cacheKey}`);

    const extracted = await extractProductFromUrl(url);
    if (!extracted.name) return res.status(422).json({ error: 'Could not extract product from URL' });

    const query = extracted.searchQuery;
    const sourcePlatform = extracted.platform;

    const requestedPlatforms = ['serpapi'];

    const scraperMap = {
      serpapi:  () => scrapeSerpApi(query, 12),
    };

    // Always ensure source platform is removed from scraping tasks
    // (since we already have the exact data for the source)
    let platformsToSearch = requestedPlatforms.filter(p => scraperMap[p] && p !== sourcePlatform);
    
    // Add the source platform visually into our list for the UI
    platformsToSearch = [sourcePlatform, ...platformsToSearch];

    console.log(`[URL] Searching platforms: ${platformsToSearch.join(', ')}`);

    const tasks = platformsToSearch.filter(p => scraperMap[p]).map(p => async () => {
      try {
        const r = await scraperMap[p]();
        console.log(`[URL] ${p} returned ${r.length} results`);
        return r;
      } catch (err) {
        console.warn(`[WARN] ${p}:`, err.message);
        return [];
      }
    });

    const raw = await runWithConcurrency(tasks, 3);
    let flat = raw.flat().filter(r => r.price > 0 && r.name);

    const qTokens = tokenise(query);
    console.log(`[URL] Query tokens: ${JSON.stringify(qTokens)}`);
    console.log(`[URL] Total before filter: ${flat.length}`);
    flat = filterRelevant(flat, qTokens);
    console.log(`[URL] Total after filter: ${flat.length}`);

    // Add source product if not already in results
    if (extracted.price > 0 && !flat.some(r => r.platform.toLowerCase() === sourcePlatform && r.price === extracted.price)) {
      flat.push({
        platform: sourcePlatform.charAt(0).toUpperCase() + sourcePlatform.slice(1),
        name: extracted.name, price: extracted.price,
        originalPrice: extracted.price, discount: 0,
        rating: null, reviews: 0, image: extracted.image,
        url: extracted.originalUrl, inStock: true, currency: '₹', isSource: true,
      });
    }

    flat.sort((a, b) => a.price - b.price);
    if (flat.length > 0) flat[0].bestDeal = true;

    // Persist to history
    recordPriceHistory(extracted, flat);

    const prices = flat.map(r => r.price);
    const stats = flat.length > 0 ? {
      lowest: Math.min(...prices), highest: Math.max(...prices),
      avgPrice: Math.round(prices.reduce((a,b) => a+b,0) / prices.length),
      maxSavings: Math.max(...prices) - Math.min(...prices),
      platformCount: new Set(flat.map(r => r.platform)).size,
      totalResults: flat.length,
      sourcePlatform, sourcePrice: extracted.price,
    } : null;

    const responseData = {
      query, extractedProduct: {
        name: extracted.name, brand: extracted.brand,
        variant: extracted.variant, sourcePlatform, sourcePrice: extracted.price,
        originalUrl: extracted.originalUrl
      },
      stats, results: flat, scrapedAt: new Date().toISOString(),
    };
    
    setCache(cacheKey, responseData);
    
    res.json(responseData);
  } catch (err) { next(err); }
});

module.exports = router;
