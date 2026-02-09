/**
 * Unpaywall API Client
 *
 * Discovers and downloads open access PDFs from Unpaywall.
 * Integrates with pdf-parse for text extraction.
 *
 * API Documentation: https://unpaywall.org/products/api
 */

import { extractTextFromPDF } from '../parsers/pdf-text-extractor';

const UNPAYWALL_BASE_URL = 'https://api.unpaywall.org/v2';

interface UnpaywallResponse {
  doi: string;
  is_oa: boolean;
  best_oa_location?: {
    url: string;
    url_for_pdf?: string;
    url_for_landing_page?: string;
    version?: string;
  };
  oa_locations?: Array<{
    url: string;
    url_for_pdf?: string;
    version?: string;
  }>;
  title?: string;
  year?: number;
  journal_name?: string;
}

/**
 * Get Unpaywall email from environment
 */
function getUnpaywallEmail(): string {
  const email = process.env.UNPAYWALL_EMAIL;
  if (!email) {
    throw new Error('UNPAYWALL_EMAIL environment variable is not set');
  }
  return email;
}

/**
 * Download PDF from URL with retry logic
 */
async function downloadPDF(url: string, maxRetries = 3): Promise<Buffer | null> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      console.log(`Downloading PDF from ${url} (attempt ${attempt}/${maxRetries})`);

      const response = await fetch(url, {
        headers: {
          'User-Agent': 'ReferenceVerifier/1.0 (mailto:' + getUnpaywallEmail() + ')',
        },
        // 30 second timeout
        signal: AbortSignal.timeout(30000),
      });

      if (!response.ok) {
        console.log(`PDF download failed: ${response.status} ${response.statusText}`);
        if (attempt === maxRetries) return null;
        continue;
      }

      // Check content type
      const contentType = response.headers.get('content-type');
      if (contentType && !contentType.includes('pdf')) {
        console.log(`Invalid content type: ${contentType}`);
        return null;
      }

      const arrayBuffer = await response.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);

      console.log(`Successfully downloaded PDF: ${buffer.length} bytes`);
      return buffer;
    } catch (error) {
      console.error(`Error downloading PDF (attempt ${attempt}/${maxRetries}):`, error);

      if (attempt === maxRetries) {
        return null;
      }

      // Exponential backoff
      const delay = Math.min(1000 * Math.pow(2, attempt - 1), 10000);
      await new Promise(resolve => setTimeout(resolve, delay));
    }
  }

  return null;
}

/**
 * Find best PDF URL from Unpaywall response
 */
function findBestPdfUrl(response: UnpaywallResponse): string | null {
  // Try best_oa_location first
  if (response.best_oa_location) {
    if (response.best_oa_location.url_for_pdf) {
      return response.best_oa_location.url_for_pdf;
    }
    if (response.best_oa_location.url) {
      return response.best_oa_location.url;
    }
  }

  // Try other OA locations
  if (response.oa_locations && response.oa_locations.length > 0) {
    for (const location of response.oa_locations) {
      if (location.url_for_pdf) {
        return location.url_for_pdf;
      }
    }

    // Fall back to any URL
    for (const location of response.oa_locations) {
      if (location.url) {
        return location.url;
      }
    }
  }

  return null;
}

/**
 * Retrieve full-text from Unpaywall as PDF
 *
 * @param doi - Digital Object Identifier
 * @returns Extracted text from PDF or null if unavailable
 */
export async function retrieveFromUnpaywall(doi: string): Promise<string | null> {
  try {
    const email = getUnpaywallEmail();

    // Query Unpaywall API
    const url = `${UNPAYWALL_BASE_URL}/${encodeURIComponent(doi)}?email=${encodeURIComponent(email)}`;

    console.log(`Querying Unpaywall for DOI: ${doi}`);

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'ReferenceVerifier/1.0',
      },
    });

    if (!response.ok) {
      if (response.status === 404) {
        console.log(`DOI not found in Unpaywall: ${doi}`);
      } else {
        console.log(`Unpaywall request failed: ${response.status} ${response.statusText}`);
      }
      return null;
    }

    const data: UnpaywallResponse = await response.json();

    // Check if open access
    if (!data.is_oa) {
      console.log(`Article is not open access: ${doi}`);
      return null;
    }

    // Find PDF URL
    const pdfUrl = findBestPdfUrl(data);
    if (!pdfUrl) {
      console.log(`No PDF URL found for open access article: ${doi}`);
      return null;
    }

    // Download PDF
    const pdfBuffer = await downloadPDF(pdfUrl);
    if (!pdfBuffer) {
      console.log(`Failed to download PDF from: ${pdfUrl}`);
      return null;
    }

    // Extract text from PDF
    const text = await extractTextFromPDF(pdfBuffer);

    if (!text) {
      console.log(`Failed to extract text from PDF for DOI: ${doi}`);
      return null;
    }

    console.log(`Successfully extracted ${text.length} characters from Unpaywall PDF for ${doi}`);
    return text;
  } catch (error) {
    console.error(`Error retrieving from Unpaywall for ${doi}:`, error);
    return null;
  }
}

/**
 * Check if a DOI has an open access version available
 * (Lighter weight check without downloading PDF)
 */
export async function checkUnpaywallAvailability(doi: string): Promise<boolean> {
  try {
    const email = getUnpaywallEmail();
    const url = `${UNPAYWALL_BASE_URL}/${encodeURIComponent(doi)}?email=${encodeURIComponent(email)}`;

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'ReferenceVerifier/1.0',
      },
    });

    if (!response.ok) {
      return false;
    }

    const data: UnpaywallResponse = await response.json();
    return data.is_oa && !!findBestPdfUrl(data);
  } catch (error) {
    console.error(`Error checking Unpaywall availability for ${doi}:`, error);
    return false;
  }
}

/**
 * Get open access status for a DOI
 * Returns OA status, version, and location without downloading PDF
 */
export async function getOpenAccessStatus(doi: string): Promise<{
  isOA: boolean;
  version?: string;
  location?: string;
} | null> {
  try {
    const email = getUnpaywallEmail();
    const url = `${UNPAYWALL_BASE_URL}/${encodeURIComponent(doi)}?email=${encodeURIComponent(email)}`;

    const response = await fetch(url, {
      headers: {
        'User-Agent': 'ReferenceVerifier/1.0',
      },
    });

    if (!response.ok) {
      return null;
    }

    const data: UnpaywallResponse = await response.json();

    return {
      isOA: data.is_oa,
      version: data.best_oa_location?.version,
      location: data.best_oa_location?.url,
    };
  } catch (error) {
    console.error(`Error checking OA status for ${doi}:`, error);
    return null;
  }
}
