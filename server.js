const fs = require('fs');
const path = require('path');
const http = require('http');
const express = require('express');
const basicAuth = require('express-basic-auth');

// Load environment variables
const dotenvResult = require('dotenv').config({ path: path.join(__dirname, '.env') });
if (dotenvResult.error) {
  fs.appendFileSync('server.log', `[${new Date().toISOString()}] ⚠ Failed to load .env: ${dotenvResult.error}\n`);
}

// Import utilities and routes
const logger = require('./utils/logger');
const authMiddleware = require('./middleware/auth');
const chatRoutes = require('./routes/chat');
const sessionRoutes = require('./routes/sessions');

// Environment variables
const AUTH_USER = process.env.AUTH_USER || '';
const AUTH_PASS = process.env.AUTH_PASS || '';
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';

// Create sessions directory if it doesn't exist
const SESSIONS_DIR = path.join(__dirname, 'sessions');
if (!fs.existsSync(SESSIONS_DIR)) {
  fs.mkdirSync(SESSIONS_DIR);
  logger.log('📁 Created sessions directory');
}

// Log startup info
logger.log(`🔐 Auth ${AUTH_USER && AUTH_PASS ? 'ENABLED' : 'DISABLED'}${AUTH_USER ? ` for user "${AUTH_USER}"` : ''}`);
logger.log(`🤖 OpenAI API Key ${OPENAI_API_KEY ? 'configured' : 'MISSING'}`);

// Initialize Express app
const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');

// Parse JSON bodies
app.use(express.json({ limit: '10mb' }));

// Setup authentication middleware
const protect = authMiddleware(AUTH_USER, AUTH_PASS);

// Static routes
app.use('/', express.static(path.join(__dirname, 'public')));
app.use('/helper', protect, express.static(path.join(__dirname, 'helper')));

// API routes
app.use('/api', protect, chatRoutes);
app.use('/api', protect, sessionRoutes);

// Health check (open)
app.get('/health', (req, res) => res.status(200).send('OK'));

// Start server
const PORT = parseInt(process.env.PORT || '80', 10);
const HOST = process.env.HOST || '0.0.0.0';

const server = http.createServer(app);
server.timeout = 300000;
server.keepAliveTimeout = 310000;
server.listen(PORT, HOST, () => {
  logger.log(`🌐 HTTP server running on http://${HOST}:${PORT}`);
  logger.log(`🏠 Public site: http://${HOST}:${PORT}/`);
  logger.log(`🔒 Chat UI: http://${HOST}:${PORT}/helper ${AUTH_USER && AUTH_PASS ? '(protected)' : '(open)'}`);
  logger.log(`🚀 Chat API: http://${HOST}:${PORT}/api/chat ${AUTH_USER && AUTH_PASS ? '(protected)' : '(open)'}`);
  logger.log(`🔍 Web search capability: ENABLED`);
  
  // Check existing sessions
  try {
    const sessionFiles = fs.readdirSync(SESSIONS_DIR).filter(file => file.endsWith('.json'));
    logger.log(`💾 Found ${sessionFiles.length} existing sessions`);
  } catch (error) {
    logger.log(`❌ Error reading sessions directory: ${error.message}`);
  }
});