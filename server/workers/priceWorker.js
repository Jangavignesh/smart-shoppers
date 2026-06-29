const { getDB } = require('../database');
const { extractProductFromUrl } = require('../scrapers/urlScraper');
const pLimit = require('p-limit');

// Limit concurrency to avoid getting banned from stores
const limit = pLimit(2); // Only 2 background checks at a time

/**
 * Background worker that automatically updates prices for all tracked products.
 */
async function runBackgroundTracking() {
  console.log('[Worker] 🕒 Starting background price check...');
  
  try {
    const db = await getDB();
    
    // 1. Fetch all products that haven't been checked in the last 12 hours
    // (Or products that have zero history)
    const products = await db.all(`
      SELECT * FROM products 
      WHERE last_checked IS NULL 
         OR last_checked < datetime('now', '-12 hours')
      LIMIT 50
    `);

    if (products.length === 0) {
      console.log('[Worker] 💤 All products are up to date. Sleeping.');
      return;
    }

    console.log(`[Worker] 🔄 Found ${products.length} products to update.`);

    const { sendPriceAlert } = require('../utils/notifier');

    const tasks = products.map(p => limit(async () => {
      try {
        console.log(`[Worker] Checking: ${p.name.substring(0, 30)}...`);
        
        // Scrape the latest price
        const data = await extractProductFromUrl(p.url);
        
        if (data.price > 0) {
          // Log the new price
          await db.run(
            `INSERT INTO price_history (product_id, price, platform) VALUES (?, ?, ?)`,
            [p.id, data.price, data.platform || 'Automatic']
          );
          
          // Check for alerts
          const alerts = await db.all('SELECT * FROM alerts WHERE product_id = ? AND status = "active"', [p.id]);
          for (const alert of alerts) {
            if (data.price <= alert.target_price) {
              console.log(`[ALERT] 🎯 DEAL FOUND! ${p.name} is now ₹${data.price} (Target: ₹${alert.target_price})`);
              
              // 1. Send Email Notification
              const emailToSend = alert.email;
              if (emailToSend) {
                console.log(`[Worker] 📧 Attempting to send alert to: ${emailToSend}`);
                const resendResult = await sendPriceAlert(emailToSend, {
                  name: p.name,
                  price: data.price,
                  url: p.url,
                  platform: data.platform
                });
                
                if (resendResult.success) {
                  console.log(`[Worker] ✅ Alert successfully SENT via Resend.`);
                  // 2. Mark as triggered so we don't spam
                  await db.run('UPDATE alerts SET status = "triggered" WHERE id = ?', [alert.id]);
                } else {
                  console.error(`[Worker] ❌ Resend FAILED:`, resendResult.error);
                }
              }
            } else {
              console.log(`[Worker] ⏳ Price ₹${data.price} is still above target ₹${alert.target_price} for ${p.name.substring(0, 20)}`);
            }
          }
        } else {
          console.warn(`[Worker] ⚠️ Scraper returned price 0 for: ${p.url}`);
        }

        // Update last_checked timestamp
        await db.run('UPDATE products SET last_checked = CURRENT_TIMESTAMP WHERE id = ?', [p.id]);
        
        // Wait a bit to be polite to the store
        await new Promise(r => setTimeout(r, 3000));

      } catch (err) {
        console.error(`[Worker] ⚠️ Skipped Unsupported URL (Google Redirect/Invalid):`, p.url.substring(0, 50) + "...");
        
        // Force update the timestamp so we don't infinitely retry broken URLs and flood the console
        await db.run('UPDATE products SET last_checked = CURRENT_TIMESTAMP WHERE id = ?', [p.id]);
      }
    }));

    await Promise.all(tasks);
    console.log('[Worker] ✅ Finished background update cycle.');

  } catch (err) {
    console.error('[Worker] 🛑 Global worker error:', err.message);
  }
}

/**
 * Starts the interval timer for the worker.
 */
function startWorker(intervalMs = 3600000) { // Default: Check every hour (if anything is due)
  runBackgroundTracking(); // Run immediately on start
  setInterval(runBackgroundTracking, intervalMs);
}

module.exports = { startWorker };
