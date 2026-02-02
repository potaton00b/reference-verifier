import OpenAI from 'openai';

let openaiClient: OpenAI | null = null;

/**
 * Get or create singleton OpenAI client
 * @throws Error if OPENAI_API_KEY is not set
 */
export function getOpenAIClient(): OpenAI {
  if (!openaiClient) {
    const apiKey = process.env.OPENAI_API_KEY;

    if (!apiKey) {
      throw new Error(
        'OPENAI_API_KEY environment variable is not set. ' +
        'Please add it to your .env.local file.'
      );
    }

    openaiClient = new OpenAI({
      apiKey,
      timeout: 240000, // 4 minute timeout (240 seconds)
      maxRetries: 2, // SDK will retry 2 times automatically
    });
  }

  return openaiClient;
}

/**
 * Call OpenAI API with automatic retry on transient errors
 * @param fn - Function that makes the OpenAI API call
 * @param maxRetries - Maximum number of retry attempts (default: 3)
 * @returns Result of the API call
 */
export async function callOpenAIWithRetry<T>(
  fn: () => Promise<T>,
  maxRetries = 3
): Promise<T> {
  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await fn();
    } catch (error: any) {
      lastError = error;

      // Don't retry on non-retryable errors
      if (!isRetryableError(error)) {
        throw error;
      }

      // Don't retry if this was the last attempt
      if (attempt === maxRetries) {
        throw error;
      }

      // Exponential backoff: 1s, 2s, 4s
      const delayMs = Math.pow(2, attempt) * 1000;
      console.log(
        `[OpenAI] API call failed (attempt ${attempt}/${maxRetries}), ` +
        `retrying in ${delayMs}ms...`
      );
      await new Promise(resolve => setTimeout(resolve, delayMs));
    }
  }

  throw lastError;
}

/**
 * Determine if an error is retryable
 * @param error - Error from OpenAI API
 * @returns true if the error is transient and should be retried
 */
function isRetryableError(error: any): boolean {
  // Retry on rate limits and server errors
  return (
    error?.status === 429 || // Rate limit
    error?.status === 500 || // Internal server error
    error?.status === 503    // Service unavailable
  );
}
