const sqlite3 = require('sqlite3').verbose();
const { open } = require('sqlite');
const path = require('path');

let db;

async function initDB() {
  db = await open({
    filename: path.join(__dirname, '../flashai.sqlite'),
    driver: sqlite3.Database
  });

  // Table for products being tracked
  await db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      external_id TEXT UNIQUE,
      name TEXT NOT NULL,
      image TEXT,
      url TEXT NOT NULL,
      last_checked DATETIME,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Table for price history logs
  await db.exec(`
    CREATE TABLE IF NOT EXISTS price_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER,
      price REAL NOT NULL,
      platform TEXT NOT NULL,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(product_id) REFERENCES products(id)
    )
  `);

  // Table for user profiles (linked to Firebase)
  await db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      firebase_uid TEXT UNIQUE,
      email TEXT,
      name TEXT,
      avatar TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  // Table for user alerts
  await db.exec(`
    CREATE TABLE IF NOT EXISTS alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id INTEGER,
      user_id INTEGER,
      target_price REAL NOT NULL,
      email TEXT,
      status TEXT DEFAULT 'active',
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(product_id) REFERENCES products(id),
      FOREIGN KEY(user_id) REFERENCES users(id)
    )
  `);

  // Table for user activity (browsing history)
  await db.exec(`
    CREATE TABLE IF NOT EXISTS user_activity (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER,
      product_id INTEGER,
      timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY(user_id) REFERENCES users(id),
      FOREIGN KEY(product_id) REFERENCES products(id)
    )
  `);

  // MIGRATIONS: Add user_id to alerts if it's missing from an old DB
  try {
    const tableInfo = await db.all("PRAGMA table_info(alerts)");
    const hasUserId = tableInfo.some(col => col.name === 'user_id');
    if (!hasUserId) {
      console.log('📦 Migrating database: Adding user_id to alerts table...');
      await db.exec("ALTER TABLE alerts ADD COLUMN user_id INTEGER REFERENCES users(id)");
    }
  } catch (err) {
    console.warn("Migration warning (alerts):", err.message);
  }

  console.log('✅ SQLite Database initialized');
  return db;
}

async function getDB() {
  if (!db) await initDB();
  return db;
}

module.exports = { initDB, getDB };
