const basicAuth = require('express-basic-auth');
const logger = require('../utils/logger');

/**
 * Creates authentication middleware
 * @param {string} username - Auth username
 * @param {string} password - Auth password
 * @returns {Function} Express middleware function
 */
function createAuthMiddleware(username, password) {
  // If no credentials provided, return no-op middleware
  if (!username || !password) {
    logger.log('ℹ️ Auth disabled (missing AUTH_USER/AUTH_PASS). /helper and /api are OPEN.');
    return (req, res, next) => next();
  }
  
  // Create basic auth middleware
  const users = { [username]: password };
  return basicAuth({
    users,
    challenge: true,
    unauthorizedResponse: 'Unauthorized',
  });
}

module.exports = createAuthMiddleware;