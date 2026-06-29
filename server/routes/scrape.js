const express = require('express');
const router = express.Router();
const { extractProductFromUrl, detectPlatform } = require('../scrapers/urlScraper');

/**
 * POST /api/scrape/product
 * Body: { url: "https://..." }
 * Returns full product details from a single product page.
 */
router.post('/product', async (req, res, next) => {
  try {
    const { url } = req.body;
    if (!url) return res.status(400).json({ error: 'url is required in request body' });

    const platform = detectPlatform(url);
    if (platform === 'unknown') {
      return res.status(400).json({
        error: 'Unsupported URL. Supported platforms: Amazon, Flipkart, Myntra, Nykaa, Meesho'
      });
    }

    const product = await extractProductFromUrl(url);
    res.json({ product, scrapedAt: new Date().toISOString() });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/scrape/detect?url=...
 * Quickly detects platform from a URL without fetching it.
 */
router.get('/detect', (req, res) => {
  const url = (req.query.url || '').trim();
  const platform = detectPlatform(url);
  res.json({ url, platform });
});

module.exports = router;
