const express = require('express');
const router = express.Router();
const { getDB } = require('../database');
const { fetchAmazonProHistory } = require('../scrapers/apifyScraper');
const { predictPriceTrend, predictPrice, generateInsight } = require('../utils/predictor');

const { verifyUser } = require('../middleware/auth');

/**
 * GET /api/tracker/predict?p=name&c=price
 * Uses Gemini AI to predict future price trends
 */
router.get('/predict', async (req, res, next) => {
  try {
    const name = req.query.p;
    const price = req.query.c;

    if (!name || !price) {
      return res.status(400).json({ error: 'Product name (p) and current price (c) are required' });
    }

    const forecast = await predictPriceTrend(name, price);
    res.json(forecast);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/tracker/predict/:productId
 * Uses linear regression to predict future prices based on history
 */
router.get('/predict/:productId', async (req, res, next) => {
  try {
    const { productId } = req.params;
    const db = await getDB();
    
    // Fetch price history accumulated by the background worker
    const history = await db.all(
      `SELECT price FROM price_history WHERE product_id = ? ORDER BY timestamp ASC`, 
      [productId]
    );

    if (!history || history.length === 0) {
      return res.status(404).json({ error: 'No price history found for this product.' });
    }

    const prices = history.map(row => row.price);
    const currentPrice = prices[prices.length - 1];

    // Safety rule: Do NOT apply prediction if less than 3 data points
    if (prices.length < 3) {
      return res.json({
        currentPrice,
        predictedPrices: [],
        insight: "Not enough historical data (need at least 3 points) to predict future prices."
      });
    }

    const predictedPrices = predictPrice(prices);
    const insight = generateInsight(prices, predictedPrices);

    res.json({
      currentPrice,
      predictedPrices,
      insight
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/tracker/apify-pro?u=<amazon_url>
 * Fetches deep professional history from Apify Pro Actor
 */
router.get('/apify-pro', async (req, res, next) => {
  try {
    const url = req.query.u;
    if (!url) return res.status(400).json({ error: 'URL "u" is required' });

    const data = await fetchAmazonProHistory(url);
    res.json(data);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/tracker/history?u=<url>
 * Returns price history points and logs view if authenticated
 */
router.get('/history', verifyUser, async (req, res, next) => {
  try {
    const url = req.query.u;
    if (!url) return res.status(400).json({ error: 'URL "u" is required' });

    const db = await getDB();
    
    // Find product
    const product = await db.get('SELECT id, name FROM products WHERE external_id = ?', [url]);
    
    if (product) {
       // Log activity if user is authenticated
       if (req.user) {
         const user = await db.get('SELECT id FROM users WHERE firebase_uid = ?', [req.user.uid]);
         if (user) {
           await db.run(
             'INSERT INTO user_activity (user_id, product_id) VALUES (?, ?)',
             [user.id, product.id]
           );
         }
       }

       // Get history points
       const history = await db.all(`
         SELECT price, platform, timestamp 
         FROM price_history 
         WHERE product_id = ? 
         ORDER BY timestamp ASC
       `, [product.id]);

       return res.json({
         productName: product.name,
         history
       });
    }

    res.json({ history: [], message: 'No history found' });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/tracker/user-history
 * Returns the last 10 products viewed by the user
 */
router.get('/user-history', verifyUser, async (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });
  
  try {
    const db = await getDB();
    const user = await db.get('SELECT id FROM users WHERE firebase_uid = ?', [req.user.uid]);
    if (!user) return res.json({ history: [] });

    const history = await db.all(`
      SELECT DISTINCT p.id, p.name, p.external_id, p.image,
             a.target_price as targetPrice,
             (SELECT price FROM price_history WHERE product_id = p.id ORDER BY timestamp DESC LIMIT 1) as lastPrice
      FROM products p
      JOIN alerts a ON p.id = a.product_id
      WHERE a.user_id = ?
      ORDER BY a.timestamp DESC
    `, [user.id]);

    res.json({ history });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/tracker/alerts
 * Subscribes user to a price alert
 */
router.post('/alerts', verifyUser, async (req, res, next) => {
  try {
    const { url, targetPrice, email, name, image, currentPrice, platform } = req.body;
    if (!url || !targetPrice) {
      return res.status(400).json({ error: 'url and targetPrice are required' });
    }

    const db = await getDB();
    let userId = null;

    // 1. If user is authenticated, sync/get their local DB id
    if (req.user) {
      const { uid, email: userEmail, name: userName, picture } = req.user;
      await db.run(
        `INSERT INTO users (firebase_uid, email, name, avatar) 
         VALUES (?, ?, ?, ?) 
         ON CONFLICT(firebase_uid) DO UPDATE SET 
         email=excluded.email, name=excluded.name, avatar=excluded.avatar`,
        [uid, userEmail, userName, picture]
      );
      const user = await db.get('SELECT id FROM users WHERE firebase_uid = ?', [uid]);
      userId = user.id;
    }

    // 2. Ensure product exists in DB — also save image and name if provided
    let product = await db.get('SELECT id FROM products WHERE external_id = ?', [url]);
    if (!product) {
      await db.run(
        'INSERT INTO products (external_id, name, image, url) VALUES (?, ?, ?, ?)',
        [url, name || 'Tracked Product', image || null, url]
      );
      product = await db.get('SELECT id FROM products WHERE external_id = ?', [url]);
    } else {
      // Update name and image if we now have better data
      if (name || image) {
        await db.run(
          `UPDATE products SET 
            name = CASE WHEN ? != '' THEN ? ELSE name END,
            image = CASE WHEN ? != '' THEN ? ELSE image END
          WHERE id = ?`,
          [name || '', name || '', image || '', image || '', product.id]
        );
      }
    }

    // 3. Insert an initial price_history row so the vault shows the current price immediately
    if (currentPrice && Number(currentPrice) > 0) {
      await db.run(
        'INSERT INTO price_history (product_id, price, platform) VALUES (?, ?, ?)',
        [product.id, Number(currentPrice), platform || 'unknown']
      );
    }

    // 4. Insert alert
    await db.run(
      'INSERT INTO alerts (product_id, user_id, target_price, email) VALUES (?, ?, ?, ?)',
      [product.id, userId, targetPrice, email || (req.user ? req.user.email : null)]
    );

    res.json({ status: 'success', message: `Alert set for ₹${targetPrice}` });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/tracker/alerts?url=<product_url>
 * Removes the current user's alert for a specific product
 */
router.delete('/alerts', verifyUser, async (req, res, next) => {
  if (!req.user) return res.status(401).json({ error: 'Unauthorized' });

  try {
    const url = req.query.url;
    if (!url) return res.status(400).json({ error: 'url query param is required' });

    const db = await getDB();
    const user = await db.get('SELECT id FROM users WHERE firebase_uid = ?', [req.user.uid]);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const product = await db.get('SELECT id FROM products WHERE external_id = ?', [url]);
    if (!product) return res.status(404).json({ error: 'Product not found' });

    await db.run(
      'DELETE FROM alerts WHERE product_id = ? AND user_id = ?',
      [product.id, user.id]
    );

    res.json({ status: 'success', message: 'Alert removed from vault' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;

