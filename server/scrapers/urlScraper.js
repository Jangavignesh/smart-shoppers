const cheerio = require('cheerio');
const axios = require('axios');
const { fetchWithRetry } = require('../utils/httpClient');

async function unshortenUrl(url) {
  if (!url.includes('amzn.in')) return url;
  try {
    const res = await axios.get(url, {
      maxRedirects: 0,
      validateStatus: function (status) {
        return status >= 200 && status < 400;
      }
    });
    return res.headers.location || url;
  } catch (e) {
    if (e.response && e.response.headers && e.response.headers.location) {
      return e.response.headers.location;
    }
    if (e.request && e.request.res && e.request.res.responseUrl) {
      return e.request.res.responseUrl;
    }
    return url;
  }
}

function detectPlatform(url) {
  if (url.includes('amazon.in') || url.includes('amzn.in')) return 'amazon';
  if (url.includes('flipkart.com')) return 'flipkart';
  if (url.includes('myntra.com')) return 'myntra';
  if (url.includes('nykaa.com')) return 'nykaa';
  if (url.includes('meesho.com')) return 'meesho';
  return 'unknown';
}

function cleanBrand(brand) {
  return brand
    .replace(/\b(store|official|india|shop|brand|seller|by)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function cleanName(name) {
  // Preserve essential product type keywords in case they are after a separator
  const categoryKeywords = /\b(pants|trousers|shirt|t-shirt|tee|shoes|sneakers|watch|bag|backpack|perfume|beauty|laptop|mobile|phone)\b/i;

  // Split by common dividers like comma, bracket, or pipe
  // But be careful with dashes as they are often used in "Brand - Item Name"
  let clean = name.split(/[,\(\[]/)[0];
  
  // If the string contains a dash, only split if the part before it is long enough to be a product name
  // Otherwise, the dash is likely just a separator after the brand name
  if (clean.includes('-')) {
    const parts = clean.split('-');
    if (parts[0].trim().length < 15) {
      // Likely just Brand - Product, so keep more
      clean = clean.split('|')[0]; // Keep everything unless there's a pipe
    } else {
      clean = parts[0];
    }
  }

  // Strip promotional words
  clean = clean
    .replace(/\b(buy|shop|pack|combo|set|free|offer|online|india|price|best|get|deal|men's|women's|comfort|fit|regular|printed)\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();

  // Limit to first 8 words instead of 6 to allow for more descriptive items
  return clean.split(/\s+/).slice(0, 8).join(' ');
}

async function extractProductFromUrl(url) {
  url = await unshortenUrl(url);
  
  const platform = detectPlatform(url);
  if (platform === 'unknown') throw new Error('Unsupported platform URL');

  const options = { headers: { Referer: url } };
  if (platform === 'nykaa') {
    options.headers['x-location-code'] = 'MH';
    options.headers['sec-ch-ua'] = '"Google Chrome";v="124"';
  } else if (platform === 'myntra') {
    options.headers['sec-ch-ua'] = '"Google Chrome";v="124"';
  }

  const res = await fetchWithRetry(url, options);
  const $ = cheerio.load(res.data || '');

  let name = '', brand = '', variant = '', price = 0, image = null;

  try {
    if (platform === 'amazon') {
      name  = $('#productTitle').text().trim();
      price = parseInt($('.a-price-whole').first().text().replace(/[^0-9]/g, ''), 10);
      image = $('#landingImage, #imgTagWrapperId img').first().attr('src') || null;

      brand = cleanBrand($('#bylineInfo').text().replace(/^(brand:|by|visit the|store)/i, '').replace(/brand$/i, '').trim());

      $('tr').each((i, el) => {
        const label = $(el).find('td:first-child, th').text().trim().toLowerCase();
        const value = $(el).find('td:last-child').text().trim();
        if (/size|volume|capacity|weight|colou?r/.test(label) && !variant && value) variant = value;
      });
    } 
    else if (platform === 'flipkart') {
      // Try JSON first
      $('script#__NEXT_DATA__').each((i, el) => {
        try {
          const d = JSON.parse($(el).html());
          const info = d?.props?.pageProps?.initialState?.pageData?.pageContext || {};
          if (info.analyticsData) {
            name = info.analyticsData.title || info.titles?.title || '';
            price = parseFloat(info.analyticsData.sellingPrice || 0);
            brand = info.analyticsData.brand || '';
          }
        } catch (e) {}
      });
      // Try alternative JSON embedded by Flipkart
      $('script#jsonLD').each((i, el) => {
          try {
              const d = JSON.parse($(el).html());
              const pr = Array.isArray(d) ? d.find(x => x['@type'] === 'Product') : (d['@type']==='Product' ? d : null);
              if (pr) {
                  if (!name) name = pr.name || '';
                  if (!brand) brand = pr.brand?.name || '';
                  if (!price) price = pr.offers?.price || 0;
              }
          } catch(e) {}
      });
      
      // Fallback CSS selectors
      if (!name) name = $('.B_NuCI, .VU-ZEz, span.VU-ZEz, .yhB1nd span').first().text().trim();
      if (!name) name = $('title').first().text().split('- Buy')[0].split('|')[0].replace('Online at Best Prices in India', '').trim();
      
      if (!price) {
        const pText = $('._30jeq3, .Nx9bqj, div[class*="Nx9bqj"]').first().text();
        price = parseInt(pText.replace(/[^0-9]/g, ''), 10);
      }
      image = $('img._396cs4, img._2r_T1I, img.DByuf4').first().attr('src') || null;
    }
    else if (platform === 'myntra') {
      $('script').each((i, el) => {
        const content = $(el).html() || '';
        const match = content.match(/window\.__myntraweb__\s*=\s*(\{[\s\S]+?\});\s*<\/script>/);
        if (match) {
          try {
            const d = JSON.parse(match[1]);
            const p = d?.pdpData?.pdpData || {};
            name = p.name || '';
            brand = p.brand?.name || '';
            price = p.price?.discounted || p.price?.mrp || 0;
            image = p.media?.albums?.[0]?.images?.[0]?.imageURL || null;
          } catch(e) {}
        }
      });
      if (!name) name = $('h1.pdp-title, h1.pdp-name').first().text().trim();
      if (!price) price = parseInt($('.pdp-price, .pdp-discount').first().text().replace(/[^0-9]/g, ''), 10);
    }
    else if (platform === 'nykaa') {
      $('script#__NEXT_DATA__').each((i, el) => {
        try {
          const d = JSON.parse($(el).html());
          const p = d?.props?.pageProps?.initialState?.productReducer?.product || {};
          name = p.title || p.name || '';
          brand = p.brandName || '';
          price = p.price || p.offerPrice || 0;
          image = p.media?.[0]?.url || p.imageUrl || null;
        } catch (e) {}
      });
      if (!name) name = $('h1[class*="product-title"], h1').first().text().trim();
      if (!price) price = parseInt($('[class*="price-info"], span.css-1jczs19').first().text().replace(/[^0-9]/g, ''), 10);
    }
    else if (platform === 'meesho') {
      $('script#__NEXT_DATA__').each((i, el) => {
        try {
          const d = JSON.parse($(el).html());
          const p = d?.props?.pageProps?.product || d?.props?.pageProps?.initialState?.product?.details || {};
          name = p.name || '';
          price = parseFloat(p.price || p.discountedPrice || 0);
          image = p.images?.[0] || null;
        } catch (e) {}
      });
      if (!name) name = $('span[class*="Name"], h1').first().text().trim();
      if (!price) price = parseInt($('h4[class*="Price"], span[class*="Price"]').first().text().replace(/[^0-9]/g, ''), 10);
    }
  } catch (err) {
    console.warn(`[URL Scraper] Error extracting from ${platform}:`, err.message);
  }

  if (!variant && name) {
    const match = name.match(/\b(\d+\s*(?:ml|g\b|gm|kg|l\b|ltr|oz|lb))\b/i);
    if (match) variant = match[1].replace(/\s+/g, '');
  }

  const cleanedName = cleanName(name);
  const cleanedBrand = cleanBrand(brand);

  let searchQuery = cleanedName;
  if (cleanedBrand && !cleanedName.toLowerCase().startsWith(cleanedBrand.toLowerCase())) {
    searchQuery = `${cleanedBrand} ${cleanedName}`;
  }

  searchQuery = searchQuery.trim().slice(0, 60);

  console.log(`[URL] Clean brand: "${cleanedBrand}"`);
  console.log(`[URL] Clean name: "${cleanedName}"`);
  console.log(`[URL] Final query: "${searchQuery}"`);

  const resolvedUrl = res.request?.res?.responseUrl || url;
  return { platform, name: cleanedName, brand: cleanedBrand, variant, searchQuery, price, image, originalUrl: url, resolvedUrl };
}

module.exports = { extractProductFromUrl, detectPlatform };
