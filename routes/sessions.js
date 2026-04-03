const express = require('express');
const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const logger = require('../utils/logger');

const router = express.Router();
const SESSIONS_DIR = path.join(__dirname, '..', 'sessions');

// Helper functions
function getSessionPath(sessionId) {
  return path.join(SESSIONS_DIR, `${sessionId}.json`);
}

function generateSessionId() {
  return uuidv4();
}

function generateTitleFromMessage(message) {
  const truncated = message.substring(0, 40);
  const lastSpace = truncated.lastIndexOf(' ');
  if (lastSpace > 20) {
    return truncated.substring(0, lastSpace) + '...';
  }
  return truncated + (message.length > 40 ? '...' : '');
}

// Get all sessions
router.get('/sessions', (req, res) => {
  try {
    const sessionFiles = fs.readdirSync(SESSIONS_DIR).filter(file => file.endsWith('.json'));
    const sessions = [];
    
    for (const file of sessionFiles) {
      const sessionId = file.replace('.json', '');
      const sessionPath = path.join(SESSIONS_DIR, file);
      
      try {
        const sessionData = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
        const stats = fs.statSync(sessionPath);
        
        sessions.push({
          id: sessionId,
          title: sessionData.title || 'Untitled Chat',
          lastModified: stats.mtime,
          messageCount: sessionData.messages ? sessionData.messages.length : 0,
          created: sessionData.created || stats.birthtime
        });
      } catch (error) {
        logger.log(`⚠ Error reading session ${sessionId}: ${error.message}`);
      }
    }
    
    // Sort by last modified, newest first
    sessions.sort((a, b) => new Date(b.lastModified) - new Date(a.lastModified));
    
    res.json(sessions);
  } catch (error) {
    logger.log(`❌ Error listing sessions: ${error.message}`);
    res.status(500).json({ error: 'Failed to list sessions' });
  }
});

// Create new session
router.post('/sessions', (req, res) => {
  const { title } = req.body;
  const sessionId = generateSessionId();
  const sessionPath = getSessionPath(sessionId);
  
  const sessionData = {
    id: sessionId,
    title: title || 'New Chat',
    messages: [],
    created: new Date().toISOString(),
    lastModified: new Date().toISOString()
  };
  
  try {
    fs.writeFileSync(sessionPath, JSON.stringify(sessionData, null, 2));
    logger.log(`✅ Created new session: ${sessionId}`);
    res.json({ id: sessionId, title: sessionData.title });
  } catch (error) {
    logger.log(`❌ Error creating session: ${error.message}`);
    res.status(500).json({ error: 'Failed to create session' });
  }
});

// Get specific session
router.get('/sessions/:id', (req, res) => {
  const { id } = req.params;
  const sessionPath = getSessionPath(id);
  
  try {
    if (!fs.existsSync(sessionPath)) {
      return res.status(404).json({ error: 'Session not found' });
    }
    
    const sessionData = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
    res.json(sessionData);
  } catch (error) {
    logger.log(`❌ Error loading session ${id}: ${error.message}`);
    res.status(500).json({ error: 'Failed to load session' });
  }
});

// Update session
router.put('/sessions/:id', (req, res) => {
  const { id } = req.params;
  const { messages, title } = req.body;
  const sessionPath = getSessionPath(id);
  
  try {
    let sessionData = {};
    if (fs.existsSync(sessionPath)) {
      sessionData = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
    }
    
    sessionData.id = id;
    sessionData.messages = messages || sessionData.messages || [];
    sessionData.title = title || sessionData.title || 'Untitled Chat';
    sessionData.lastModified = new Date().toISOString();
    
    // Auto-generate title from first message if still default
    if (sessionData.title === 'New Chat' && sessionData.messages.length > 0) {
      const firstUserMessage = sessionData.messages.find(msg => msg.role === 'user');
      if (firstUserMessage) {
        sessionData.title = generateTitleFromMessage(firstUserMessage.content);
      }
    }
    
    fs.writeFileSync(sessionPath, JSON.stringify(sessionData, null, 2));
    logger.log(`💾 Saved session ${id}`);
    res.json({ success: true });
  } catch (error) {
    logger.log(`❌ Error saving session ${id}: ${error.message}`);
    res.status(500).json({ error: 'Failed to save session' });
  }
});

// Delete session
router.delete('/sessions/:id', (req, res) => {
  const { id } = req.params;
  const sessionPath = getSessionPath(id);
  
  try {
    if (fs.existsSync(sessionPath)) {
      fs.unlinkSync(sessionPath);
      logger.log(`🗑️ Deleted session ${id}`);
      res.json({ success: true });
    } else {
      res.status(404).json({ error: 'Session not found' });
    }
  } catch (error) {
    logger.log(`❌ Error deleting session ${id}: ${error.message}`);
    res.status(500).json({ error: 'Failed to delete session' });
  }
});

module.exports = router;