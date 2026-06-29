const axios = require('axios');
const UserAgent = require('user-agents');

function createClient(extraHeaders = {}) {
  const ua = new UserAgent({ deviceCategory: 'desktop' });
  return axios.create({
    timeout: 60000, // 60 seconds (needed because ScraperAPI 'render=true' headless browsers take longer to solve CAPTCHAs)
    headers: {
      'User-Agent': ua.toString(),
      'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'Accept-Language': 'en-IN,en;q=0.9,hi;q=0.8',
      'Accept-Encoding': 'gzip, deflate, br',
      'Connection': 'keep-alive',
      'Cache-Control': 'no-cache',
      ...extraHeaders,
    },
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * If SCRAPER_API_KEY is set in .env, all requests route through ScraperAPI.
 * ScraperAPI handles proxy rotation, CAPTCHA solving, and bot detection automatically.
 * Without the key, falls back to direct scraping.
 */
async function fetchWithRetry(url, options = {}, retries = 2) {
  const apiKey = process.env.SCRAPER_API_KEY;

  let finalUrl = url;
  let finalOptions = { ...options };

  if (apiKey) {
    // Route through ScraperAPI
    finalUrl = `http://api.scraperapi.com`;
    finalOptions = {
      ...options,
      params: {
        api_key: apiKey,
        url: url,
        country_code: 'in',      // Indian IP for Indian prices
        render: /amazon|amzn|flipkart/i.test(url) ? 'true' : 'false', 
        premium: /amazon|amzn|flipkart/i.test(url) ? 'true' : 'false', // Use residential proxies because basic datacenter IPs get blocked
        ...options.params,
      },
      headers: {},               // ScraperAPI handles headers itself
    };
    console.log(`[ScraperAPI] Fetching: ${url}`);
  } else {
    console.log(`[Direct] Fetching: ${url}`);
  }

  const client = createClient(finalOptions.headers || {});

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await client.get(finalUrl, finalOptions);
      return res;
    } catch (err) {
      const status = err.response?.status;
      // ScraperAPI returns 403 when the target site blocks the specific proxy IP. We must retry to get a new IP!
      const isRetryable = !err.response || status === 403 || status >= 500 || status === 429;

      if (apiKey && status === 403) {
        console.warn(`[ScraperAPI] 403 on ${url} — try setting render=true for this platform`);
      }
      if (apiKey && status === 401) {
        console.error(`[ScraperAPI] 401 — check your SCRAPER_API_KEY in .env`);
        throw err; // No point retrying bad key
      }

      if (attempt < retries && isRetryable) {
        const delay = 1500 * (attempt + 1);
        console.log(`[Retry ${attempt + 1}] Waiting ${delay}ms...`);
        await sleep(delay);
        continue;
      }
      throw err;
    }
  }
}

module.exports = { createClient, fetchWithRetry, sleep };
