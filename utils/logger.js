const fs = require('fs');

/**
 * Simple logger utility
 * @param {string} msg - Message to log
 */
const log = (msg) => {
  const timestamp = new Date().toISOString();
  const logEntry = `[${timestamp}] ${msg}\n`;
  fs.appendFileSync('server.log', logEntry);
  console.log(`[${timestamp}] ${msg}`); // Also log to console for development
};

module.exports = {
  log
};