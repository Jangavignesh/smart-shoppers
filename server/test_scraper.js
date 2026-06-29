require('dotenv').config({ path: '../.env' });
const axios = require('axios');

async function test() {
  const url = "https://www.amazon.in/dp/B0CHX1W1XY";
  console.log("Testing ScraperAPI...");
  console.log("Key exists:", !!process.env.SCRAPER_API_KEY);
  
  try {
    console.log("\\n--- Test 1: premium=true, render=true ---");
    const res1 = await axios.get("http://api.scraperapi.com", {
      params: { api_key: process.env.SCRAPER_API_KEY, url: url, country_code: 'in', render: 'true', premium: 'true' }
    });
    console.log("Success! Status:", res1.status);
  } catch (err) {
    console.log("Failed! Status:", err.response?.status, "Data:", err.response?.data);
  }

  try {
    console.log("\\n--- Test 2: premium=false, render=true ---");
    const res2 = await axios.get("http://api.scraperapi.com", {
      params: { api_key: process.env.SCRAPER_API_KEY, url: url, country_code: 'in', render: 'true', premium: 'false' }
    });
    console.log("Success! Status:", res2.status);
  } catch (err) {
    console.log("Failed! Status:", err.response?.status, "Data:", err.response?.data);
  }
}

test();
