/**
 * OpenAI model utility functions
 */

/**
 * Get the correct token parameter for different OpenAI models
 * @param {string} model - Model name
 * @returns {string} Token parameter name
 */
function getTokenParameter(model) {
  const newModels = ['gpt-5', 'o1', 'o3', 'o4'];
  return newModels.some(m => model.startsWith(m)) ? 'max_completion_tokens' : 'max_tokens';
}

/**
 * Check if model supports custom temperature
 * @param {string} model - Model name
 * @returns {boolean} Whether model supports temperature
 */
function supportsTemperature(model) {
  const temperatureRestrictedModels = ['gpt-5', 'o1', 'o3', 'o4'];
  return !temperatureRestrictedModels.some(m => model.startsWith(m));
}

/**
 * Check if model supports streaming
 * @param {string} model - Model name
 * @returns {boolean} Whether model supports streaming
 */
function supportsStreaming(model) {
  const streamingRestrictedModels = ['o1', 'o3'];
  return !streamingRestrictedModels.some(m => model.startsWith(m));
}

/**
 * Check if model supports function calling
 * @param {string} model - Model name
 * @returns {boolean} Whether model supports functions
 */
function supportsFunctions(model) {
  const functionRestrictedModels = ['o1', 'o3', 'o4'];
  return !functionRestrictedModels.some(m => model.startsWith(m));
}

/**
 * Get function definition for web search
 * @returns {Object} Function definition object
 */
function getWebSearchFunction() {
  return {
    name: 'search_web',
    description: 'Search the web for current information like weather, prices, news, stock prices, cryptocurrency values, current events, etc.',
    parameters: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'The search query to find current information'
        }
      },
      required: ['query']
    }
  };
}

module.exports = {
  getTokenParameter,
  supportsTemperature,
  supportsStreaming,
  supportsFunctions,
  getWebSearchFunction
};