# ⚡ Flash AI — Price Comparator

Real-time price comparison across Amazon India, Flipkart, Myntra, Nykaa, and Meesho.

---

## 🚀 Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Start the server
```bash
npm start
```

### 3. Open in browser
```
http://localhost:3001
```

---

## 📁 Project Structure

```
flashai/
├── server/
│   ├── index.js              # Express server entry
│   ├── routes/
│   │   ├── search.js         # GET /api/search?q= and /api/search/url?u=
│   │   └── scrape.js         # POST /api/scrape/product
│   ├── scrapers/
│   │   ├── amazon.js         # Amazon India scraper (Cheerio)
│   │   ├── flipkart.js       # Flipkart scraper (Cheerio)
│   │   ├── myntra.js         # Myntra scraper (JSON + Cheerio fallback)
│   │   ├── nykaa.js          # Nykaa scraper (Next.js data + Cheerio fallback)
│   │   ├── meesho.js         # Meesho scraper (API + Cheerio fallback)
│   │   └── urlScraper.js     # Extracts product from a pasted URL
│   └── utils/
│       └── httpClient.js     # Axios client with rotating User-Agent + retry
├── frontend/
│   └── index.html            # Full frontend (no build step needed)
├── .env                      # Environment config
└── README.md
```

---

## 🔌 API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/search?q=face+wash` | Search all platforms by product name |
| GET | `/api/search?q=...&platforms=amazon,flipkart` | Search specific platforms |
| GET | `/api/search/url?u=https://amazon.in/...` | Extract from URL + compare |
| POST | `/api/scrape/product` | Scrape a single product page |
| GET | `/api/scrape/detect?url=...` | Detect which platform a URL is from |
| GET | `/health` | Server health check |

### Example Response (`/api/search?q=face+wash+for+men`)
```json
{
  "query": "face wash for men",
  "stats": {
    "lowest": 149,
    "highest": 399,
    "avgPrice": 249,
    "maxSavings": 250,
    "platformCount": 4,
    "totalResults": 11
  },
  "results": [
    {
      "platform": "Meesho",
      "name": "Himalaya Men Pimple Clear Neem Face Wash 100ml",
      "price": 149,
      "originalPrice": 199,
      "discount": 25,
      "rating": 4.2,
      "reviews": 1840,
      "url": "https://www.meesho.com/...",
      "inStock": true,
      "bestDeal": true,
      "currency": "₹"
    }
  ],
  "scrapedAt": "2025-04-06T10:30:00.000Z"
}
```

---

## ⚙️ Configuration (`.env`)

```env
PORT=3001
NODE_ENV=development

# Optional: restrict CORS to your frontend domain
# ALLOWED_ORIGIN=https://yourdomain.com

# Optional: use a scraping proxy to avoid IP blocks (e.g. ScraperAPI)
# SCRAPER_API_KEY=your_key_here
```

---

## ⚠️ Important Notes

### Anti-bot detection
Amazon and Flipkart actively detect scrapers. If you hit CAPTCHAs or empty results:
- Use a **rotating proxy service** like [ScraperAPI](https://scraperapi.com) or [BrightData](https://brightdata.com)
- Add a small delay between requests (already built in via `p-limit`)
- Run during off-peak hours for better success rates

### Rate limiting
The server limits each IP to **20 requests/minute** to be polite to the platforms.

### Legal note
Scraping is subject to each platform's Terms of Service. Use this for personal/educational purposes only.

---

## 🛣️ Roadmap

- [ ] Product image thumbnails
- [ ] Price history chart (store prices in SQLite)
- [ ] Filters by platform, rating, discount %
- [ ] Email/WhatsApp price drop alerts
- [ ] Chrome extension version
- [ ] Deploy to Railway / Render (one-click)
