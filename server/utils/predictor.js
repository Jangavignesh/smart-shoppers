const { GoogleGenerativeAI } = require('@google/generative-ai');

/**
 * Predicts future price trends using Google Gemini
 */
async function predictPriceTrend(productName, currentPrice) {
  const apiKey = process.env.GOOGLE_API_KEY;
  if (!apiKey) throw new Error('GOOGLE_API_KEY missing in .env');

  const genAI = new GoogleGenerativeAI(apiKey);
  
  // Try multiple model names to find the one supported by this key/region
  // Including the new Gemini 3.1 models discovered for this key!
  const modelsToTry = [
    'gemini-1.5-flash',
    'gemini-1.5-pro',
    'gemini-pro'
  ];
  let lastErr = null;

  for (const modelName of modelsToTry) {
    try {
      console.log(`[AI Predictor] Attempting prediction with model: ${modelName}`);
      const model = genAI.getGenerativeModel({ model: modelName });
      
      // Pre-compute exact month labels so Gemini uses real names, not generic ones
      const now = new Date();
      const fmt = d => d.toLocaleString('en-US', { month: 'long', year: 'numeric' });

      const pastMonths = [];
      for (let i = 12; i >= 1; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        pastMonths.push(fmt(d));
      }
      const futureMonths = [];
      for (let i = 1; i <= 12; i++) {
        const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
        futureMonths.push(fmt(d));
      }

      const currentMonth = fmt(now);
      const prompt = `
        You are an expert e-commerce price analyst in India.
        Product: "${productName}"
        Current Price: ₹${currentPrice}
        Current Date: ${currentMonth}

        Task: Provide a COMPLETE price lifecycle for this specific product for a 24-MONTH window.

        IMPORTANT RULES:
        - You MUST use EXACTLY these month labels (do not make up or change them):
          Past 12 months (oldest to newest): ${pastMonths.join(', ')}
          Future 12 months (nearest to farthest): ${futureMonths.join(', ')}
        - Each "reason" must be a concise, specific explanation for the price change (e.g., "Festive season sale", "New model launch causes price drop", "Post-holiday demand dip", "Budget segment competition from rivals").
        - Do NOT use vague reasons like "Historical baseline" or "Estimated baseline".

        Return ONLY a valid JSON object (no markdown, no extra text) with these keys:
        - "confidence": A percentage string (e.g. "85%")
        - "estimated_past": An array of exactly 12 objects, each: { "month": "<exact label from list>", "price": <number>, "reason": "<specific reason>" }
        - "predicted_future": An array of exactly 12 objects, each: { "month": "<exact label from list>", "price": <number>, "advice": "<buy/wait/neutral>", "reason": "<specific reason>" }
      `;

      const result = await model.generateContent(prompt);
      const response = await result.response;
      let text = response.text().trim();
      
      console.log(`[AI Predictor] ✅ Success with ${modelName} (24-Month Dataset)`);
      
      // JSON Extraction Surgery
      const start = text.indexOf('{');
      const end = text.lastIndexOf('}');
      if (start === -1 || end === -1) throw new Error('Invalid JSON format');
      
      return JSON.parse(text.substring(start, end + 1));
    } catch (err) {
      console.warn(`[AI Predictor] ⚠️ Model ${modelName} failed: ${err.message}`);
      lastErr = err;
      continue; // Try next model
    }
  }

  // If all models failed, use a smart seasonal fallback
  console.error('[AI Predictor] ❌ All models failed. Smart seasonal fallback triggered.', lastErr.message);

  const price = Number(currentPrice);
  const now = new Date();
  const fmt = d => d.toLocaleString('en-US', { month: 'long', year: 'numeric' });

  // Indian e-commerce seasonal price multipliers by calendar month (0=Jan … 11=Dec)
  // Negative = price dip (sale), Positive = price rise (demand/shortage)
  const seasonalFactor = {
    0:  { delta: -0.06, reason: 'Republic Day sale — heavy discounts across platforms' },
    1:  { delta: +0.02, reason: 'Post-sale recovery — demand stabilises after January deals' },
    2:  { delta: +0.01, reason: 'Holi season — mild demand uptick for lifestyle products' },
    3:  { delta: -0.03, reason: 'Summer clearance — older stock discounted ahead of new launches' },
    4:  { delta: -0.04, reason: 'Mid-year sale (Amazon/Flipkart) — competitive pricing event' },
    5:  { delta: +0.02, reason: 'Pre-monsoon restocking — supply chain costs nudge prices up' },
    6:  { delta: -0.05, reason: 'Prime Day / Flipkart Big Savings — peak mid-year discount window' },
    7:  { delta: +0.01, reason: 'Post-Prime Day — prices normalise after flash sale period' },
    8:  { delta: -0.03, reason: 'Independence Day sale — patriotic shopping event discounts' },
    9:  { delta: -0.12, reason: 'Diwali / Navratri festive sale — biggest discount of the year' },
    10: { delta: -0.08, reason: 'Post-Diwali clearance — excess festive stock sold at reduced prices' },
    11: { delta: +0.03, reason: 'Year-end demand surge — gifting season pushes prices higher' }
  };

  // Advice mapping based on delta
  const getAdvice = (delta) => {
    if (delta <= -0.06) return 'buy';
    if (delta >= 0.02) return 'wait';
    return 'neutral';
  };

  const estimated_past = [];
  for (let i = 12; i >= 1; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const monthIndex = d.getMonth();
    const sf = seasonalFactor[monthIndex];
    const adjPrice = Math.round(price * (1 + sf.delta));
    estimated_past.push({
      month: fmt(d),
      price: adjPrice,
      reason: sf.reason
    });
  }

  const predicted_future = [];
  for (let i = 1; i <= 12; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const monthIndex = d.getMonth();
    const sf = seasonalFactor[monthIndex];
    const adjPrice = Math.round(price * (1 + sf.delta));
    predicted_future.push({
      month: fmt(d),
      price: adjPrice,
      advice: getAdvice(sf.delta),
      reason: sf.reason
    });
  }

  return { confidence: "60%", estimated_past, predicted_future };
}

/**
 * Predicts the next 5 prices using a simple linear regression
 * @param {number[]} prices Array of historical prices
 * @returns {number[]} Array of 5 predicted future prices
 */
function predictPrice(prices) {
  if (!prices || prices.length < 3) return prices;
  
  const n = prices.length;
  let sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
  
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += prices[i];
    sumXY += i * prices[i];
    sumX2 += i * i;
  }
  
  // Linear regression slope and intercept
  const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
  const intercept = (sumY - slope * sumX) / n;
  
  const predictions = [];
  for (let i = n; i < n + 5; i++) {
    let predictedPrice = slope * i + intercept;
    predictions.push(Math.round(predictedPrice * 100) / 100);
  }
  
  return predictions;
}

/**
 * Generates an insight message based on historical and predicted prices
 * @param {number[]} prices 
 * @param {number[]} predictions 
 * @returns {string} User-friendly insight message
 */
function generateInsight(prices, predictions) {
  if (!prices || prices.length < 3 || !predictions || predictions.length === 0) {
    return "Not enough data for accurate prediction.";
  }
  
  const currentPrice = prices[prices.length - 1];
  const lastPredicted = predictions[predictions.length - 1];
  const diff = lastPredicted - currentPrice;
  
  if (diff < -0.5) {
    return `Price may drop by ₹${Math.abs(Math.round(diff))} in the next few days. Consider waiting.`;
  } else if (diff > 0.5) {
    return `Price may increase by ₹${Math.abs(Math.round(diff))}. Consider buying now.`;
  } else {
    return "Price is expected to remain stable.";
  }
}

module.exports = { 
  predictPriceTrend,
  predictPrice,
  generateInsight
};
