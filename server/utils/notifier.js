const { Resend } = require('resend');
require('dotenv').config();

const resend = new Resend(process.env.RESEND_API_KEY || 're_ReG1gAuW_PyzXKPCgtgjvesUEM8FHGFyT');

/**
 * Send a price alert email
 * @param {string} email - Recipient email
 * @param {object} product - Product details {name, price, oldPrice, url}
 */
async function sendPriceAlert(email, product) {
  try {
    // RESEND SANDBOX RULE: If a test email is set in .env, send everything there
    const recipient = process.env.RESEND_TEST_EMAIL || email;
    const fromAddress = process.env.RESEND_FROM_EMAIL || 'SmartShopper Alerts <onboarding@resend.dev>';

    const { data, error } = await resend.emails.send({
      from: fromAddress,
      to: [recipient],
      subject: `🚨 SmartShopper Alert: ${product.name} is now ₹${product.price.toLocaleString('en-IN')}!`,
      html: `
        <div style="font-family: 'DM Sans', sans-serif; background: #fafafa; padding: 40px; color: #111;">
          <div style="max-width: 600px; margin: 0 auto; background: white; border-radius: 20px; overflow: hidden; border: 1px solid #eee;">
            <div style="background: #6c5ce7; padding: 30px; text-align: center; color: white;">
              <h1 style="margin: 0; font-family: 'Syne', sans-serif; font-size: 24px;">SmartShopper</h1>
            </div>
            <div style="padding: 40px;">
              <h2 style="margin-top: 0; font-size: 20px;">We found a deal for you!</h2>
              <p style="color: #666; line-height: 1.6;">The product you were tracking just hit your target price or lower. Time to save some money!</p>
              
              <div style="margin: 30px 0; padding: 25px; background: #f8f8f8; border-radius: 12px; border: 1px solid #eee;">
                <div style="font-weight: bold; margin-bottom: 5px; font-size: 16px;">${product.name}</div>
                <div style="font-size: 11px; color: #0066ff; font-weight: 800; text-transform: uppercase; margin-bottom: 10px; letter-spacing: 1px;">Found on: ${product.platform || 'Verified Store'}</div>
                <div style="display:flex; align-items: center; gap: 15px;">
                  <span style="font-size: 24px; font-weight: 800; color: #111;">₹${product.price.toLocaleString('en-IN')}</span>
                  ${product.oldPrice ? `<span style="text-decoration: line-through; color: #999; margin-left: 10px;">₹${product.oldPrice.toLocaleString('en-IN')}</span>` : ''}
                </div>
              </div>

              <div style="margin-bottom: 25px;">
                <p style="font-size: 12px; color: var(--muted); margin-bottom: 5px;">Direct Link:</p>
                <div style="font-size: 12px; word-break: break-all; color: #0066ff; font-family: monospace; background: #f0f0f0; padding: 10px; border-radius: 8px;">
                  ${product.url}
                </div>
              </div>
              
              <a href="${product.url}" style="display: block; width: 100%; padding: 15px; background: #0066ff; color: white; text-align: center; text-decoration: none; border-radius: 12px; font-weight: bold; font-size: 16px;">
                Claim Deal Now 🚀
              </a>
            </div>
            <div style="background: #fcfcfc; padding: 20px; text-align: center; font-size: 12px; color: #999; border-top: 1px solid #eee;">
              This is an automated alert from SmartShopper Predictive Intelligence.
            </div>
          </div>
        </div>
      `,
    });

    if (error) {
       console.error("Resend Error:", error);
       return { success: false, error };
    }

    console.log(`\n[RESEND DEBUG] 🕒 ${new Date().toLocaleTimeString()}`);
    console.log(`[RESEND DEBUG] 🛡️ Final Destination: ${recipient}`);
    console.log(`[RESEND DEBUG] 👤 Requested For: ${email}`);
    
    return { success: true, data };
  } catch (err) {
    console.error("[RESEND ERROR]", err.message);
    return { success: false, error: err };
  }
}

module.exports = { sendPriceAlert };
