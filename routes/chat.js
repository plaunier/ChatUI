const express = require('express');
const fs = require('fs');
const path = require('path');
const logger = require('../utils/logger');
const { searchWeb } = require('../utils/webSearch');
const { 
  getTokenParameter, 
  supportsTemperature, 
  supportsStreaming, 
  supportsFunctions,
  getWebSearchFunction 
} = require('../utils/openai');

const router = express.Router();
const SESSIONS_DIR = path.join(__dirname, '..', 'sessions');

// Environment variables
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-4';
const DEFAULT_PROMPT = process.env.DEFAULT_PROMPT || 'You are a helpful assistant.';

// Helper functions
function getSessionPath(sessionId) {
  return path.join(SESSIONS_DIR, `${sessionId}.json`);
}

function generateTitleFromMessage(message) {
  const truncated = message.substring(0, 40);
  const lastSpace = truncated.lastIndexOf(' ');
  if (lastSpace > 20) {
    return truncated.substring(0, lastSpace) + '...';
  }
  return truncated + (message.length > 40 ? '...' : '');
}

async function saveSessionHistory(sessionId, conversationHistory, message, assistantMessage) {
  if (!sessionId) return;
  
  try {
    const updatedHistory = [
      ...conversationHistory,
      { role: 'user', content: message },
      { role: 'assistant', content: assistantMessage }
    ];
    
    const MAX_STORED_HISTORY = 100;
    const limitedHistory = updatedHistory.slice(-MAX_STORED_HISTORY);
    
    const sessionPath = getSessionPath(sessionId);
    let sessionData = {};
    if (fs.existsSync(sessionPath)) {
      sessionData = JSON.parse(fs.readFileSync(sessionPath, 'utf8'));
    }
    
    sessionData.id = sessionId;
    sessionData.messages = limitedHistory;
    sessionData.lastModified = new Date().toISOString();
    
    if (sessionData.title === 'New Chat' && limitedHistory.length > 0) {
      const firstUserMessage = limitedHistory.find(msg => msg.role === 'user');
      if (firstUserMessage) {
        sessionData.title = generateTitleFromMessage(firstUserMessage.content);
      }
    }
    
    if (updatedHistory.length > limitedHistory.length) {
      logger.log(`📄 Truncated stored history from ${updatedHistory.length} to ${limitedHistory.length} messages`);
    }
    
    fs.writeFileSync(sessionPath, JSON.stringify(sessionData, null, 2));
    logger.log(`💾 Auto-saved to session ${sessionId} (${limitedHistory.length} messages stored)`);
  } catch (error) {
    logger.log(`❌ Error auto-saving session: ${error.message}`);
  }
}

// API Config endpoint
router.get('/config', (req, res) => {
  const config = {
    apiKey: OPENAI_API_KEY ? 'configured' : '',
    model: OPENAI_MODEL,
    preamble: DEFAULT_PROMPT,
    streaming: true,
    webSearch: true
  };
  
  logger.log(`📤 Config requested - API key ${OPENAI_API_KEY ? 'provided' : 'missing'}, Web search enabled`);
  res.json(config);
});

// Main chat endpoint with streaming and web search
router.post('/chat', async (req, res) => {
  try {
    const { message, conversationHistory = [], sessionId, image } = req.body;
    
    if (!message) {
      return res.status(400).json({ error: 'Message is required' });
    }
    
    if (!OPENAI_API_KEY) {
      logger.log('❌ Chat request failed - missing OpenAI API key');
      return res.status(500).json({ error: 'OpenAI API key not configured' });
    }
    
    logger.log(`💬 Chat request with web search: "${message.substring(0, 50)}${message.length > 50 ? '...' : ''}"`);
    
    // Prepare messages
    const MAX_HISTORY_FOR_API = 30;
    const truncatedHistory = conversationHistory.slice(-MAX_HISTORY_FOR_API);
    
    // Add current date and improved search instructions
    const currentDate = new Date().toLocaleDateString('en-US', { 
      weekday: 'long', 
      year: 'numeric', 
      month: 'long', 
      day: 'numeric' 
    });
    
    const enhancedPrompt = DEFAULT_PROMPT + ` Today's date is ${currentDate}. You can search for current information when needed using the search_web function. Use it for weather, prices, news, stock prices, cryptocurrency values, current events, or any time-sensitive information that changes frequently. Do NOT search for basic information like the current date, day of the week, or general knowledge that doesn't require real-time data.`;
    
    const userContent = image
    ? [
        { type: 'text', text: message || 'What is in this image?' },
        { type: 'image_url', image_url: { url: image.data } }
      ]
    : message;

    const messages = [
        { role: 'system', content: enhancedPrompt },
        ...truncatedHistory,
        { role: 'user', content: userContent }
    ];
    
    logger.log(`📝 Sending ${truncatedHistory.length} previous messages to OpenAI (${conversationHistory.length} total in history)`);
    
    // Check if streaming is supported
    if (!supportsStreaming(OPENAI_MODEL)) {
      return handleNonStreamingChat(req, res, messages, conversationHistory, message, sessionId);
    }
    
    // Set up streaming response
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'Cache-Control'
    });
    
    // Build request body
    const requestBody = {
      model: OPENAI_MODEL,
      messages: messages,
      stream: true
    };
    
    if (supportsTemperature(OPENAI_MODEL)) {
      requestBody.temperature = 0.7;
    }
    
    if (supportsFunctions(OPENAI_MODEL)) {
      requestBody.functions = [getWebSearchFunction()];
      requestBody.function_call = 'auto';
    }
    
    requestBody[getTokenParameter(OPENAI_MODEL)] = 2000;
    
    // Make request to OpenAI
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${OPENAI_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(requestBody)
    });
    
    if (!response.ok) {
      const errorText = await response.text();
      logger.log(`❌ OpenAI API error: ${response.status} ${response.statusText} - ${errorText}`);
      res.write(`data: {"error": "OpenAI API error: ${response.status}"}\n\n`);
      res.end();
      return;
    }
    
    await handleStreamingResponse(response, res, messages, conversationHistory, message, sessionId);
    
  } catch (error) {
    logger.log(`❌ Chat error: ${error.message}`);
    res.write(`data: {"error": "Internal server error"}\n\n`);
    res.end();
  }
});

// Handle streaming response
async function handleStreamingResponse(response, res, messages, conversationHistory, originalMessage, sessionId) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let fullResponse = '';
  let functionCall = null;
  let buffer = '';
  
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        if (line.startsWith('data: ')) {
          const data = line.slice(6);
          if (data === '[DONE]') {
            
            if (functionCall && functionCall.name === 'search_web' && functionCall.arguments) {
              try {
                logger.log(`🔧 Executing function: ${functionCall.name} with args: ${functionCall.arguments}`);
                const args = JSON.parse(functionCall.arguments);
                const searchResult = await searchWeb(args.query);
                
                res.write(`data: ${JSON.stringify({ content: `\n\n🔍 *Searching for: ${args.query}*\n\n` })}\n\n`);
                
                const followUpResponse = await continueWithSearchResults(messages, functionCall, searchResult);
                fullResponse += await processFollowUpResponse(followUpResponse, res);
                
              } catch (error) {
                logger.log(`❌ Function call error: ${error.message}`);
                res.write(`data: ${JSON.stringify({ content: `\n\nError searching: ${error.message}` })}\n\n`);
              }
            }
            
            res.write('data: {"done": true}\n\n');
            break;
          }
          
          try {
            const parsed = JSON.parse(data);
            if (parsed.choices && parsed.choices[0] && parsed.choices[0].delta) {
              const delta = parsed.choices[0].delta;
              
              if (delta.content) {
                fullResponse += delta.content;
                res.write(`data: ${JSON.stringify({ content: delta.content })}\n\n`);
                res.flush();
              }
              
              if (delta.function_call) {
                if (!functionCall) {
                  functionCall = { name: '', arguments: '' };
                }
                if (delta.function_call.name) {
                  functionCall.name += delta.function_call.name;
                }
                if (delta.function_call.arguments) {
                  functionCall.arguments += delta.function_call.arguments;
                }
              }
            }
          } catch (e) {
            // Skip malformed JSON
          }
        }
      }
    }
    
    if (fullResponse && sessionId) {
      await saveSessionHistory(sessionId, conversationHistory, originalMessage, fullResponse);
    }
    
    res.end();
    logger.log('✅ Chat streaming completed with web search capability');
    
  } catch (error) {
    logger.log(`❌ Streaming error: ${error.message}`);
    res.write(`data: {"error": "Streaming error"}\n\n`);
    res.end();
  }
}

// Continue conversation with search results
async function continueWithSearchResults(messages, functionCall, searchResult) {
  const followUpMessages = [
    ...messages,
    { role: 'assistant', content: null, function_call: functionCall },
    { role: 'function', name: 'search_web', content: searchResult }
  ];
  
  const followUpRequest = {
    model: OPENAI_MODEL,
    messages: followUpMessages,
    stream: true
  };
  
  if (supportsTemperature(OPENAI_MODEL)) {
    followUpRequest.temperature = 0.7;
  }
  
  followUpRequest[getTokenParameter(OPENAI_MODEL)] = 2000;
  
  return await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(followUpRequest)
  });
}

// Process follow-up response
async function processFollowUpResponse(response, res) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let followUpContent = '';
  let buffer = '';
  
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop();

    for (const line of lines) {
      if (line.startsWith('data: ')) {
        const data = line.slice(6);
        if (data === '[DONE]') break;
        
        try {
          const parsed = JSON.parse(data);
          if (parsed.choices && parsed.choices[0] && parsed.choices[0].delta && parsed.choices[0].delta.content) {
            const content = parsed.choices[0].delta.content;
            followUpContent += content;
            res.write(`data: ${JSON.stringify({ content })}\n\n`);
          }
        } catch (e) {
          // Skip malformed JSON
        }
      }
    }
  }
  
  return followUpContent;
}

// Handle non-streaming chat
async function handleNonStreamingChat(req, res, messages, conversationHistory, originalMessage, sessionId) {
  logger.log(`⚠️ Model ${OPENAI_MODEL} requires verified org for streaming, using non-streaming mode`);
  
  // Add current date for non-streaming too
  const currentDate = new Date().toLocaleDateString('en-US', { 
    weekday: 'long', 
    year: 'numeric', 
    month: 'long', 
    day: 'numeric' 
  });
  
  const enhancedPrompt = DEFAULT_PROMPT + ` Today's date is ${currentDate}. You can search for current information when needed using the search_web function. Use it for weather, prices, news, stock prices, cryptocurrency values, current events, or any time-sensitive information that changes frequently. Do NOT search for basic information like the current date, day of the week, or general knowledge that doesn't require real-time data.`;
  
  // Update the system message
  const updatedMessages = [
    { role: 'system', content: enhancedPrompt },
    ...messages.slice(1) // Remove old system message, keep the rest
  ];
  
  const requestBody = {
    model: OPENAI_MODEL,
    messages: updatedMessages
  };
  
  if (supportsTemperature(OPENAI_MODEL)) {
    requestBody.temperature = 0.7;
  }
  
  if (supportsFunctions(OPENAI_MODEL)) {
    requestBody.functions = [getWebSearchFunction()];
    requestBody.function_call = 'auto';
  }
  
  requestBody[getTokenParameter(OPENAI_MODEL)] = 2000;
  
  const response = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(requestBody)
  });
  
  if (!response.ok) {
    const errorText = await response.text();
    logger.log(`❌ OpenAI API error: ${response.status} ${response.statusText} - ${errorText}`);
    return res.status(500).json({ error: `OpenAI API error: ${response.status}` });
  }
  
  const data = await response.json();
  const choice = data.choices[0];
  let assistantMessage = '';
  
  if (choice.message.function_call) {
    const functionCall = choice.message.function_call;
    logger.log(`🔧 Function called: ${functionCall.name} with args: ${functionCall.arguments}`);
    
    if (functionCall.name === 'search_web') {
      const args = JSON.parse(functionCall.arguments);
      const searchResult = await searchWeb(args.query);
      
      // Make follow-up request with search results
      assistantMessage = await handleNonStreamingFollowUp(messages, functionCall, searchResult);
    }
  } else {
    assistantMessage = choice.message.content;
  }
  
  // Return in streaming format for UI compatibility
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    'Connection': 'keep-alive',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Cache-Control'
  });
  
  res.write(`data: ${JSON.stringify({ content: assistantMessage })}\n\n`);
  res.write('data: {"done": true}\n\n');
  res.end();
  
  if (assistantMessage && sessionId) {
    await saveSessionHistory(sessionId, conversationHistory, originalMessage, assistantMessage);
  }
  
  logger.log('✅ Non-streaming chat completed with web search capability');
}

// Handle non-streaming follow-up
async function handleNonStreamingFollowUp(messages, functionCall, searchResult) {
  const followUpMessages = [
    ...messages,
    { role: 'assistant', content: null, function_call: functionCall },
    { role: 'function', name: 'search_web', content: searchResult }
  ];
  
  const followUpRequest = {
    model: OPENAI_MODEL,
    messages: followUpMessages
  };
  
  if (supportsTemperature(OPENAI_MODEL)) {
    followUpRequest.temperature = 0.7;
  }
  
  followUpRequest[getTokenParameter(OPENAI_MODEL)] = 2000;
  
  const followUpResponse = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${OPENAI_API_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(followUpRequest)
  });
  
  if (followUpResponse.ok) {
    const followUpData = await followUpResponse.json();
    return followUpData.choices[0].message.content;
  } else {
    return `I searched and found: ${searchResult}`;
  }
}

// Simple chat endpoint (fallback)
router.post('/chat/simple', async (req, res) => {
  // Implementation similar to main chat but always non-streaming
  // This is a simplified version for compatibility
  res.json({ message: "Simple endpoint - use /api/chat for full functionality" });
});

module.exports = router;