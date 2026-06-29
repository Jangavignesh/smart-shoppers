const admin = require('firebase-admin');

/**
 * Authentication Middleware
 * Verifies Firebase ID Token and attaches user to request
 */
async function verifyUser(req, res, next) {
  const token = req.headers.authorization?.split('Bearer ')[1];
  
  if (!token) {
    // If no token, we allow the request to pass but req.user remains undefined
    // This allows guest alerts still, but identifies users if logged in.
    return next();
  }

  try {
    const decodedToken = await admin.auth().verifyIdToken(token);
    req.user = decodedToken;
    next();
  } catch (err) {
    console.error("Auth Middleware Error:", err.message);
    // If token is present but invalid, we reject for security
    res.status(401).json({ error: 'Invalid Auth Token' });
  }
}

module.exports = { verifyUser };
