/**
 * Crossref API Client
 *
 * Implements polite usage of the Crossref REST API with rate limiting and retry logic.
 * See: https://www.crossref.org/documentation/retrieve-metadata/rest-api/
 */

const CROSSREF_BASE_URL = 'https://api.crossref.org';
const RATE_LIMIT_MS = 1000; // 1 request per second for polite usage
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2000;
const SCORE_THRESHOLD = 0.8; // Only accept high-confidence matches

interface CrossrefWork {
  DOI: string;
  title?: string[];
  author?: Array<{
    given?: string;
    family?: string;
  }>;
  score?: number;
}

interface CrossrefResponse {
  status: string;
  'message-type': string;
  'message-version': string;
  message: {
    items: CrossrefWork[];
    'total-results': number;
  };
}

export interface CrossrefSearchResult {
  doi: string;
  score: number;
  title?: string;
  authors?: string[];
}

class RateLimiter {
  private lastRequestTime = 0;

  async throttle(): Promise<void> {
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;

    if (timeSinceLastRequest < RATE_LIMIT_MS) {
      const delay = RATE_LIMIT_MS - timeSinceLastRequest;
      await new Promise(resolve => setTimeout(resolve, delay));
    }

    this.lastRequestTime = Date.now();
  }
}

const rateLimiter = new RateLimiter();

/**
 * Build User-Agent header for polite usage
 */
function getUserAgent(): string {
  const email = process.env.CROSSREF_CONTACT_EMAIL || 'noreply@example.com';
  return `ReferenceVerifier/1.0 (mailto:${email})`;
}

/**
 * Search Crossref for a DOI matching the given bibliographic information
 *
 * @param title Article title
 * @param authors Array of author names
 * @returns CrossrefSearchResult if found with sufficient confidence, null otherwise
 */
export async function searchCrossrefForDOI(
  title: string,
  authors?: string[]
): Promise<CrossrefSearchResult | null> {
  if (!title || title.trim().length === 0) {
    console.log('[Crossref] Skipping search: empty title');
    return null;
  }

  await rateLimiter.throttle();

  // Build query parameters
  const params = new URLSearchParams();

  // Add bibliographic query with title
  params.append('query.bibliographic', title.trim());

  // Add author query if available
  if (authors && authors.length > 0) {
    const authorQuery = authors
      .filter(a => a && a.trim().length > 0)
      .join(' ');
    if (authorQuery) {
      params.append('query.author', authorQuery);
    }
  }

  // Limit to 1 result (we only want the best match)
  params.append('rows', '1');

  const url = `${CROSSREF_BASE_URL}/works?${params.toString()}`;

  console.log('[Crossref] Searching for DOI:', {
    title: title.substring(0, 50) + (title.length > 50 ? '...' : ''),
    authorCount: authors?.length || 0
  });

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          'User-Agent': getUserAgent(),
          'Accept': 'application/json',
        },
      });

      if (!response.ok) {
        if (response.status === 429) {
          // Rate limited - wait longer
          console.warn(`[Crossref] Rate limited (attempt ${attempt}/${MAX_RETRIES})`);
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * attempt));
          continue;
        }

        throw new Error(`Crossref API error: ${response.status} ${response.statusText}`);
      }

      const data: CrossrefResponse = await response.json();

      if (!data.message?.items || data.message.items.length === 0) {
        console.log('[Crossref] No results found');
        return null;
      }

      const topResult = data.message.items[0];
      const score = topResult.score || 0;

      if (score < SCORE_THRESHOLD) {
        console.log('[Crossref] Low confidence match', { score, threshold: SCORE_THRESHOLD });
        return null;
      }

      const result: CrossrefSearchResult = {
        doi: topResult.DOI,
        score,
        title: topResult.title?.[0],
        authors: topResult.author?.map(a =>
          [a.given, a.family].filter(Boolean).join(' ')
        ).filter(Boolean),
      };

      console.log('[Crossref] Found DOI:', { doi: result.doi, score: result.score });
      return result;

    } catch (error) {
      lastError = error as Error;
      console.error(`[Crossref] Error (attempt ${attempt}/${MAX_RETRIES}):`, error);

      if (attempt < MAX_RETRIES) {
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * attempt));
      }
    }
  }

  console.error('[Crossref] All retry attempts failed:', lastError);
  throw lastError || new Error('Crossref search failed');
}

/**
 * Validate that a string is a properly formatted DOI
 */
export function isValidDOI(doi: string): boolean {
  if (!doi || typeof doi !== 'string') return false;

  // DOI format: 10.xxxx/yyyy where xxxx is the registrant code and yyyy is the suffix
  const doiPattern = /^10\.\d{4,}\/\S+$/;
  return doiPattern.test(doi.trim());
}
