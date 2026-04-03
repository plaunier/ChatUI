const axios = require('axios');
const logger = require('./logger');

/**
 * Search the web using Google Custom Search API
 * @param {string} query - Search query
 * @returns {Promise<string>} Search results
 */
async function searchWeb(query) {
  try {
    logger.log(`🔍 Searching web for: "${query}"`);
    
    const API_KEY = process.env.GOOGLE_SEARCH_API_KEY;
    const SEARCH_ENGINE_ID = process.env.GOOGLE_SEARCH_ENGINE_ID;
    
    if (!API_KEY || !SEARCH_ENGINE_ID) {
      logger.log(`❌ Google Search API credentials missing`);
      return 'Search unavailable: Missing Google Search API credentials';
    }
    
    // Using Google Custom Search API
    const response = await axios.get('https://www.googleapis.com/customsearch/v1', {
      params: {
        key: API_KEY,
        cx: SEARCH_ENGINE_ID,
        q: query,
        num: 5  // Return top 5 results
      },
      timeout: 10000,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; ChatBot/1.0)'
      }
    });
    
    const data = response.data;
    let results = [];
    
    // Process search results
    if (data.items && data.items.length > 0) {
      for (const item of data.items) {
        const title = item.title || 'No title';
        const snippet = item.snippet || 'No description';
        const link = item.link || '';
        
        results.push(`**${title}**\n${snippet}\nSource: ${link}`);
      }
    }
    
    // Add search info if available
    if (data.searchInformation) {
      const totalResults = data.searchInformation.totalResults;
      const searchTime = data.searchInformation.searchTime;
      logger.log(`📊 Found ${totalResults} total results in ${searchTime} seconds`);
    }
    
    const searchResult = results.length > 0 
      ? results.join('\n\n---\n\n') 
      : 'No search results found for this query.';
    
    logger.log(`✅ Web search completed, found ${results.length} results`);
    return searchResult;
    
  } catch (error) {
    logger.log(`❌ Web search failed: ${error.message}`);
    
    // If it's a quota exceeded error, provide helpful message
    if (error.response && error.response.status === 429) {
      return 'Search temporarily unavailable: Daily quota exceeded. Please try again tomorrow.';
    }
    
    return `Search unavailable: ${error.message}`;
  }
}

module.exports = {
  searchWeb
};