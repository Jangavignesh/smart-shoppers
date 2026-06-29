require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');

const searchRouter = require('./routes/search');
const scrapeRouter = require('./routes/scrape');
const trackerRouter = require('./routes/tracker');

const { initDB, getDB } = require('./database');
const { startWorker } = require('./workers/priceWorker');
const admin = require('firebase-admin');

// ────────────── FIREBASE ADMIN SETUP ──────────────
const serviceAccount = require('./serviceAccountKey.json');
admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});

const { verifyUser } = require('./middleware/auth');

const app = express();

initDB().then(() => {
  startWorker(); 
}).catch(err => console.error('Database failed to init:', err));

const PORT = process.env.PORT || 3010;

app.use(helmet({ 
  contentSecurityPolicy: false,
  crossOriginOpenerPolicy: false,
  crossOriginEmbedderPolicy: false
}));
app.use(cors({ origin: process.env.ALLOWED_ORIGIN || '*' }));
app.use(express.json());

// ────────────── IDENTITY ROUTES ──────────────
app.post('/api/user/sync', verifyUser, async (req, res) => {
  const { uid, email, name, picture } = req.user;
  const db = await getDB();
  try {
    await db.run(
      `INSERT INTO users (firebase_uid, email, name, avatar) 
       VALUES (?, ?, ?, ?) 
       ON CONFLICT(firebase_uid) DO UPDATE SET 
       email=excluded.email, name=excluded.name, avatar=excluded.avatar`,
      [uid, email, name, picture]
    );
    const user = await db.get('SELECT * FROM users WHERE firebase_uid = ?', [uid]);
    res.json({ success: true, user });
  } catch (err) {
    res.status(500).json({ error: 'Sync failed' });
  }
});

const { sendPriceAlert } = require('./utils/notifier');

// Diagnostic route to test email setup
app.get('/api/user/test-alert', verifyUser, async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'Log in first' });
  
  console.log(`[Diagnostic] 📧 Sending test alert to: ${req.user.email}`);
  
  const alertData = {
    name: req.query.name || "TEST PRODUCT (FlashAI Diagnostic)",
    price: Number(req.query.price) || 999,
    oldPrice: Number(req.query.oldPrice) || 1200,
    url: req.query.url || "https://example.com"
  };

  const result = await sendPriceAlert(req.user.email, alertData);

  if (result.success) {
    res.json({ message: 'Test email sent! Check your inbox (and spam folder).', data: result.data });
  } else {
    res.status(500).json({ error: 'Failed to send email', details: result.error });
  }
});

app.use('/api/search', searchRouter);
app.use('/api/scrape', scrapeRouter);
app.use('/api/tracker', trackerRouter);

app.get('/health', (req, res) => res.json({ status: 'ok', uptime: process.uptime() }));

// Direct static serving of the frontend folder
app.use(express.static(path.join(__dirname, '../frontend')));

// SPA Catch-all: Always serve index.html for any GET request that isn't a file or API
app.get('/*path', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'), (err) => {
    if (err) {
      console.error('[SERVER] Failed to send index.html:', err.message);
      res.status(500).send('<h1>Server Initialization Error</h1><p>Please check if the frontend folder exists.</p>');
    }
  });
});

app.use((err, req, res, next) => {
  console.error('[ERROR]', err.message);
  res.status(500).json({ error: err.message || 'Internal server error' });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`\n================================================`);
  console.log(`🚀 FLASH AI IS RUNNING!`);
  console.log(`👉 Visit: http://localhost:${PORT}`);
  console.log(`================================================\n`);
});

module.exports = app;
