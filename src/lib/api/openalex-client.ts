/**
 * OpenAlex API Client
 *
 * OpenAlex is a free, open catalog of scholarly papers, authors, institutions, and more.
 * Provides abstracts via inverted index format, OA status, and metadata.
 *
 * API Documentation: https://docs.openalex.org/
 * Rate limit: 100K requests/day, 10 requests/second (polite pool with email)
 */

const OPENALEX_BASE_URL = 'https://api.openalex.org';
const RATE_LIMIT_MS = 100; // 10 requests/second

/**
 * Decode inverted index to full text
 *
 * OpenAlex stores abstracts as inverted indexes for compression:
 * Example: { "the": [0, 5], "quick": [1], "brown": [2] }
 * Becomes: "the quick brown ... the ..."
 *
 * @param invertedIndex - Object mapping words to position arrays
 * @returns Reconstructed full text
 */
function decodeInvertedIndex(invertedIndex: Record<string, number[]>): string {
  const positions: Map<number, string> = new Map();

  // Build position-to-word mapping
  for (const [word, indices] of Object.entries(invertedIndex)) {
    for (const index of indices) {
      positions.set(index, word);
    }
  }

  // Sort by position and join words
  const sortedPositions = Array.from(positions.entries()).sort((a, b) => a[0] - b[0]);

  return sortedPositions.map(([_, word]) => word).join(' ');
}

/**
 * Rate limiter for OpenAlex API
 * Ensures we don't exceed 10 requests/second
 */
class OpenAlexRateLimiter {
  private lastRequestTime = 0;

  async throttle(): Promise<void> {
    const now = Date.now();
    const timeSinceLastRequest = now - this.lastRequestTime;

    if (timeSinceLastRequest < RATE_LIMIT_MS) {
      const delay = RATE_LIMIT_MS - timeSinceLastRequest;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    this.lastRequestTime = Date.now();
  }
}

const rateLimiter = new OpenAlexRateLimiter();

/**
 * Get email for OpenAlex polite pool
 * Falls back to UNPAYWALL_EMAIL if OPENALEX_EMAIL not set
 */
function getOpenAlexEmail(): string {
  return (
    process.env.OPENALEX_EMAIL ||
    process.env.UNPAYWALL_EMAIL ||
    'noreply@example.com'
  );
}

/**
 * Retrieve abstract from OpenAlex by DOI
 *
 * @param doi - Digital Object Identifier
 * @returns Abstract text or null if unavailable
 */
export async function retrieveFromOpenAlexByDOI(doi: string): Promise<string | null> {
  try {
    await rateLimiter.throttle();

    const url = `${OPENALEX_BASE_URL}/works/https://doi.org/${encodeURIComponent(doi)}`;
    const email = getOpenAlexEmail();

    const response = await fetch(url, {
      headers: {
        'User-Agent': `ReferenceVerifier/1.0 (mailto:${email})`,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      if (response.status === 404) {
        console.log(`[OpenAlex] DOI not found: ${doi}`);
        return null;
      }
      throw new Error(`OpenAlex API error: ${response.status}`);
    }

    const work = await response.json();

    // Check for abstract in inverted index format
    if (
      work.abstract_inverted_index &&
      Object.keys(work.abstract_inverted_index).length > 0
    ) {
      const abstract = decodeInvertedIndex(work.abstract_inverted_index);
      console.log(`[OpenAlex] ✓ Retrieved abstract (${abstract.length} chars)`);
      return abstract;
    }

    console.log(`[OpenAlex] ✗ No abstract for ${doi}`);
    return null;
  } catch (error) {
    console.error(`[OpenAlex] Error for ${doi}:`, error);
    return null;
  }
}

/**
 * Retrieve abstract from OpenAlex by PMID
 *
 * @param pmid - PubMed ID
 * @returns Abstract text or null if unavailable
 */
export async function retrieveFromOpenAlexByPMID(pmid: string): Promise<string | null> {
  try {
    await rateLimiter.throttle();

    const url = `${OPENALEX_BASE_URL}/works/pmid:${encodeURIComponent(pmid)}`;
    const email = getOpenAlexEmail();

    const response = await fetch(url, {
      headers: {
        'User-Agent': `ReferenceVerifier/1.0 (mailto:${email})`,
        Accept: 'application/json',
      },
    });

    if (!response.ok) {
      if (response.status === 404) {
        console.log(`[OpenAlex] PMID not found: ${pmid}`);
        return null;
      }
      throw new Error(`OpenAlex API error: ${response.status}`);
    }

    const work = await response.json();

    // Check for abstract in inverted index format
    if (
      work.abstract_inverted_index &&
      Object.keys(work.abstract_inverted_index).length > 0
    ) {
      const abstract = decodeInvertedIndex(work.abstract_inverted_index);
      console.log(`[OpenAlex] ✓ Retrieved abstract (${abstract.length} chars)`);
      return abstract;
    }

    console.log(`[OpenAlex] ✗ No abstract for PMID ${pmid}`);
    return null;
  } catch (error) {
    console.error(`[OpenAlex] Error for PMID ${pmid}:`, error);
    return null;
  }
}
