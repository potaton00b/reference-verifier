/**
 * NCBI E-utilities API Client
 *
 * Retrieves article abstracts from PubMed using the EFetch API.
 * Supports batch retrieval and rate limiting.
 *
 * API Documentation: https://www.ncbi.nlm.nih.gov/books/NBK25501/
 */

import { XMLParser } from 'fast-xml-parser';

const EUTILS_BASE_URL = 'https://eutils.ncbi.nlm.nih.gov/entrez/eutils';

// Rate limiting: 3 requests/second (or 10 with API key)
let lastRequestTime = 0;
let requestCount = 0;
let requestWindowStart = 0;

/**
 * Get NCBI configuration from environment
 */
function getNCBIConfig() {
  const email = process.env.NCBI_EMAIL;
  if (!email) {
    throw new Error('NCBI_EMAIL environment variable is not set');
  }

  const apiKey = process.env.NCBI_API_KEY;
  const maxRequestsPerSecond = apiKey ? 10 : 3;

  return {
    email,
    apiKey,
    maxRequestsPerSecond,
  };
}

/**
 * Rate limit requests to NCBI E-utilities
 * Implements token bucket algorithm
 */
async function rateLimitRequest(): Promise<void> {
  const config = getNCBIConfig();
  const now = Date.now();
  const windowDuration = 1000; // 1 second

  // Reset window if it's been more than 1 second
  if (now - requestWindowStart >= windowDuration) {
    requestWindowStart = now;
    requestCount = 0;
  }

  // If we've hit the limit, wait until the next window
  if (requestCount >= config.maxRequestsPerSecond) {
    const waitTime = windowDuration - (now - requestWindowStart);
    if (waitTime > 0) {
      await new Promise(resolve => setTimeout(resolve, waitTime));
    }
    requestWindowStart = Date.now();
    requestCount = 0;
  }

  requestCount++;
  lastRequestTime = Date.now();
}

/**
 * Extract abstract text from PubMed XML response
 */
function extractAbstractFromXml(xmlContent: string): string | null {
  try {
    const parser = new XMLParser({
      ignoreAttributes: false,
      parseTagValue: false,
      trimValues: true,
    });

    const parsed = parser.parse(xmlContent);

    // Navigate to the article
    const articleSet = parsed.PubmedArticleSet;
    if (!articleSet) {
      console.log('No PubmedArticleSet found in response');
      return null;
    }

    const articles = Array.isArray(articleSet.PubmedArticle)
      ? articleSet.PubmedArticle
      : [articleSet.PubmedArticle];

    if (!articles || articles.length === 0) {
      console.log('No articles found in response');
      return null;
    }

    const article = articles[0];
    const medlineCitation = article?.MedlineCitation;
    if (!medlineCitation) {
      console.log('No MedlineCitation found');
      return null;
    }

    const abstractData = medlineCitation.Article?.Abstract;
    if (!abstractData) {
      console.log('No abstract found in article');
      return null;
    }

    // Handle AbstractText (can be string or array of objects)
    const abstractText = abstractData.AbstractText;
    if (!abstractText) {
      return null;
    }

    // If it's a simple string
    if (typeof abstractText === 'string') {
      return abstractText.trim();
    }

    // If it's an array of structured abstract sections
    if (Array.isArray(abstractText)) {
      return abstractText
        .map(section => {
          if (typeof section === 'string') {
            return section;
          }
          if (section['#text']) {
            const label = section['@_Label'] ? `${section['@_Label']}: ` : '';
            return label + section['#text'];
          }
          return '';
        })
        .filter(text => text)
        .join('\n\n');
    }

    // If it's an object with #text
    if (abstractText['#text']) {
      return abstractText['#text'].trim();
    }

    return null;
  } catch (error) {
    console.error('Error parsing PubMed XML:', error);
    return null;
  }
}

/**
 * Retrieve abstract from PubMed using E-utilities
 *
 * @param pmid - PubMed ID (or comma-separated list for batch)
 * @returns Abstract text or null if unavailable
 */
export async function retrieveAbstractFromPubMed(pmid: string): Promise<string | null> {
  try {
    await rateLimitRequest();

    const config = getNCBIConfig();

    const url = new URL(`${EUTILS_BASE_URL}/efetch.fcgi`);
    url.searchParams.append('db', 'pubmed');
    url.searchParams.append('id', pmid);
    url.searchParams.append('retmode', 'xml');
    url.searchParams.append('rettype', 'abstract');
    url.searchParams.append('tool', 'ReferenceVerifier');
    url.searchParams.append('email', config.email);

    if (config.apiKey) {
      url.searchParams.append('api_key', config.apiKey);
    }

    console.log(`Fetching abstract from PubMed: ${pmid}`);

    const response = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'ReferenceVerifier/1.0',
      },
    });

    if (!response.ok) {
      console.log(`PubMed request failed: ${response.status} ${response.statusText}`);
      return null;
    }

    const xmlContent = await response.text();

    // Check for errors
    if (xmlContent.includes('<ERROR>')) {
      console.log(`PubMed returned error for PMID: ${pmid}`);
      return null;
    }

    const abstract = extractAbstractFromXml(xmlContent);

    if (!abstract) {
      console.log(`No abstract found for PMID: ${pmid}`);
      return null;
    }

    console.log(`Successfully retrieved abstract (${abstract.length} characters) for PMID: ${pmid}`);
    return abstract;
  } catch (error) {
    console.error(`Error retrieving abstract from PubMed for ${pmid}:`, error);
    return null;
  }
}

/**
 * Retrieve abstracts for multiple PMIDs in batch
 *
 * @param pmids - Array of PubMed IDs (max 200)
 * @returns Map of PMID to abstract text
 */
export async function retrieveAbstractsBatch(pmids: string[]): Promise<Map<string, string>> {
  const results = new Map<string, string>();

  if (pmids.length === 0) {
    return results;
  }

  // Batch in chunks of 200 (NCBI limit)
  const BATCH_SIZE = 200;

  for (let i = 0; i < pmids.length; i += BATCH_SIZE) {
    const batch = pmids.slice(i, i + BATCH_SIZE);

    try {
      await rateLimitRequest();

      const config = getNCBIConfig();
      const pmidList = batch.join(',');

      const url = new URL(`${EUTILS_BASE_URL}/efetch.fcgi`);
      url.searchParams.append('db', 'pubmed');
      url.searchParams.append('id', pmidList);
      url.searchParams.append('retmode', 'xml');
      url.searchParams.append('rettype', 'abstract');
      url.searchParams.append('tool', 'ReferenceVerifier');
      url.searchParams.append('email', config.email);

      if (config.apiKey) {
        url.searchParams.append('api_key', config.apiKey);
      }

      console.log(`Fetching batch of ${batch.length} abstracts from PubMed`);

      const response = await fetch(url.toString(), {
        headers: {
          'User-Agent': 'ReferenceVerifier/1.0',
        },
      });

      if (!response.ok) {
        console.log(`PubMed batch request failed: ${response.status}`);
        continue;
      }

      const xmlContent = await response.text();

      const parser = new XMLParser({
        ignoreAttributes: false,
        parseTagValue: false,
        trimValues: true,
      });

      const parsed = parser.parse(xmlContent);
      const articleSet = parsed.PubmedArticleSet;

      if (!articleSet) continue;

      const articles = Array.isArray(articleSet.PubmedArticle)
        ? articleSet.PubmedArticle
        : [articleSet.PubmedArticle];

      for (const article of articles) {
        const medlineCitation = article?.MedlineCitation;
        if (!medlineCitation) continue;

        const pmid = medlineCitation.PMID?.['#text'] || medlineCitation.PMID;
        if (!pmid) continue;

        const abstractData = medlineCitation.Article?.Abstract;
        if (!abstractData) continue;

        const abstractText = abstractData.AbstractText;
        if (!abstractText) continue;

        let abstract = '';

        if (typeof abstractText === 'string') {
          abstract = abstractText.trim();
        } else if (Array.isArray(abstractText)) {
          abstract = abstractText
            .map(section => {
              if (typeof section === 'string') return section;
              if (section['#text']) {
                const label = section['@_Label'] ? `${section['@_Label']}: ` : '';
                return label + section['#text'];
              }
              return '';
            })
            .filter(text => text)
            .join('\n\n');
        } else if (abstractText['#text']) {
          abstract = abstractText['#text'].trim();
        }

        if (abstract) {
          results.set(String(pmid), abstract);
        }
      }

      console.log(`Successfully retrieved ${results.size} abstracts from batch`);
    } catch (error) {
      console.error('Error in batch retrieval:', error);
      continue;
    }
  }

  return results;
}

/**
 * Check if an abstract is available for a PMID
 * (Uses ESummary for lighter weight check)
 */
export async function checkAbstractAvailability(pmid: string): Promise<boolean> {
  try {
    await rateLimitRequest();

    const config = getNCBIConfig();

    const url = new URL(`${EUTILS_BASE_URL}/esummary.fcgi`);
    url.searchParams.append('db', 'pubmed');
    url.searchParams.append('id', pmid);
    url.searchParams.append('retmode', 'json');
    url.searchParams.append('tool', 'ReferenceVerifier');
    url.searchParams.append('email', config.email);

    if (config.apiKey) {
      url.searchParams.append('api_key', config.apiKey);
    }

    const response = await fetch(url.toString());

    if (!response.ok) {
      return false;
    }

    const data = await response.json();
    const result = data.result?.[pmid];

    return result && !result.error && result.hasabstract === '1';
  } catch (error) {
    console.error(`Error checking abstract availability for ${pmid}:`, error);
    return false;
  }
}
