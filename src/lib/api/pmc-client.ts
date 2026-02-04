/**
 * PMC ID Converter API Client
 *
 * Converts DOIs to PMCIDs using the NCBI PMC ID Converter API.
 * See: https://pmc.ncbi.nlm.nih.gov/tools/id-converter-api/
 */

const PMC_API_BASE_URL = 'https://www.ncbi.nlm.nih.gov/pmc/utils/idconv/v1.0';
const MAX_BATCH_SIZE = 200; // API supports up to 200 IDs per request
const MAX_RETRIES = 3;
const RETRY_DELAY_MS = 2000;
const RATE_LIMIT_MS = 1000; // Be polite: 1 request per second

interface PMCRecord {
  doi?: string;
  pmid?: string;
  pmcid?: string;
  status?: string;
  errmsg?: string;
}

interface PMCResponse {
  status: string;
  responseDate: string;
  request: string;
  records: PMCRecord[];
}

export interface PMCIDConversionResult {
  doi: string;
  pmcid: string | null;
  pmid: string | null;
  error?: string;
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
 * Convert a batch of DOIs to PMCIDs
 *
 * @param dois Array of DOI strings (max 200)
 * @returns Array of conversion results
 */
export async function convertDOIsToPMCIDs(
  dois: string[]
): Promise<PMCIDConversionResult[]> {
  if (!dois || dois.length === 0) {
    return [];
  }

  if (dois.length > MAX_BATCH_SIZE) {
    throw new Error(`Batch size ${dois.length} exceeds maximum of ${MAX_BATCH_SIZE}`);
  }

  await rateLimiter.throttle();

  // Filter and normalize DOIs
  const validDois = dois
    .filter(doi => doi && doi.trim().length > 0)
    .map(doi => doi.trim());

  if (validDois.length === 0) {
    return [];
  }

  // Build URL with comma-separated DOIs
  const idsParam = validDois.join(',');
  const params = new URLSearchParams({
    ids: idsParam,
    format: 'json',
    tool: 'ReferenceVerifier',
    email: process.env.CROSSREF_CONTACT_EMAIL || 'noreply@example.com',
  });

  const url = `${PMC_API_BASE_URL}/?${params.toString()}`;

  console.log('[PMC] Converting DOIs to PMCIDs:', {
    count: validDois.length,
    sample: validDois.slice(0, 3)
  });

  let lastError: Error | null = null;

  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    try {
      const response = await fetch(url, {
        headers: {
          'Accept': 'application/json',
        },
      });

      if (!response.ok) {
        if (response.status === 429) {
          // Rate limited - wait longer
          console.warn(`[PMC] Rate limited (attempt ${attempt}/${MAX_RETRIES})`);
          await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * attempt));
          continue;
        }

        throw new Error(`PMC API error: ${response.status} ${response.statusText}`);
      }

      const data: PMCResponse = await response.json();

      if (!data.records || data.records.length === 0) {
        console.log('[PMC] No records returned');
        // Return null results for all DOIs
        return validDois.map(doi => ({
          doi,
          pmcid: null,
          pmid: null,
          error: 'No records found'
        }));
      }

      // Map records to results
      const results: PMCIDConversionResult[] = validDois.map(doi => {
        const record = data.records.find(r =>
          r.doi?.toLowerCase() === doi.toLowerCase()
        );

        if (!record) {
          return {
            doi,
            pmcid: null,
            pmid: null,
            error: 'Not found in response'
          };
        }

        if (record.errmsg) {
          return {
            doi,
            pmcid: null,
            pmid: null,
            error: record.errmsg
          };
        }

        // PMC API returns PMCIDs with "PMC" prefix
        // Convert PMID to string as the database expects string type
        const pmcid = record.pmcid || null;
        const pmid = record.pmid ? String(record.pmid) : null;

        return {
          doi,
          pmcid,
          pmid,
        };
      });

      const successCount = results.filter(r => r.pmcid).length;
      console.log('[PMC] Conversion complete:', {
        total: results.length,
        withPMCID: successCount,
        withPMID: results.filter(r => r.pmid).length
      });

      return results;

    } catch (error) {
      lastError = error as Error;
      console.error(`[PMC] Error (attempt ${attempt}/${MAX_RETRIES}):`, error);

      if (attempt < MAX_RETRIES) {
        await new Promise(resolve => setTimeout(resolve, RETRY_DELAY_MS * attempt));
      }
    }
  }

  console.error('[PMC] All retry attempts failed:', lastError);
  throw lastError || new Error('PMC ID conversion failed');
}

/**
 * Convert a single DOI to PMCID
 *
 * @param doi DOI string
 * @returns Conversion result
 */
export async function convertDOIToPMCID(
  doi: string
): Promise<PMCIDConversionResult> {
  const results = await convertDOIsToPMCIDs([doi]);
  return results[0] || {
    doi,
    pmcid: null,
    pmid: null,
    error: 'Conversion failed'
  };
}

/**
 * Validate PMCID format
 */
export function isValidPMCID(pmcid: string): boolean {
  if (!pmcid || typeof pmcid !== 'string') return false;

  // PMCID format: PMC followed by digits
  const pmcidPattern = /^PMC\d+$/;
  return pmcidPattern.test(pmcid.trim());
}

/**
 * Validate PMID format
 */
export function isValidPMID(pmid: string): boolean {
  if (!pmid || typeof pmid !== 'string') return false;

  // PMID is just digits
  const pmidPattern = /^\d+$/;
  return pmidPattern.test(pmid.trim());
}
