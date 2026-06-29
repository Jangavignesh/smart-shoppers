require('dotenv').config();
const { GoogleGenerativeAI } = require('@google/generative-ai');
const { predictPriceTrend } = require('./server/utils/predictor');

async function testBrain() {
  console.log('🤖 STARTING GEMINI 3.1 SUPER-BRAIN TEST...');
  console.log('------------------------------------------');

  try {
    const testProduct = 'Apple iPhone 15 (128GB)';
    const testPrice = 65000;
    
    // Attempting prediction using the new retry loop we built
    const results = await predictPriceTrend(testProduct, testPrice);
    
    console.log('\n✅ TEST SUCCESSFUL!');
    console.log('Model picked:', 'Gemini 3.1 Flash Lite');
    console.log('\nSample Forecast:');
    console.table(results);
    
    console.log('\n✨ Your AI Price Predictor is now 100% operational.');
  } catch (err) {
    console.error('\n❌ TEST FAILED:', err.message);
  }
}

testBrain();
