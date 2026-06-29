const cache = new Map();

/**
 * Retrieves an item from the cache.
 * @param {string} key 
 * @returns {any|null} The cached value or null if expired/not found
 */
function getCache(key) {
  const item = cache.get(key);
  if (!item) return null;

  if (Date.now() > item.expiry) {
    cache.delete(key);
    return null;
  }

  return item.value;
}

/**
 * Sets an item in the cache.
 * @param {string} key 
 * @param {any} value 
 * @param {number} ttl Time to live in milliseconds (default 5 minutes)
 */
function setCache(key, value, ttl = 5 * 60 * 1000) {
  cache.set(key, { 
    value, 
    expiry: Date.now() + ttl 
  });
}

module.exports = {
  getCache,
  setCache
};
