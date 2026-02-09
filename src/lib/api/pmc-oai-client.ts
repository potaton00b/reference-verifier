/**
 * PMC OAI-PMH API Client
 *
 * Retrieves full-text articles from PubMed Central using the OAI-PMH protocol.
 * Uses the JATS XML format for detailed article content.
 *
 * API Documentation: https://www.ncbi.nlm.nih.gov/pmc/tools/oai/
 */

import { XMLParser } from 'fast-xml-parser';

const PMC_OAI_BASE_URL = 'https://www.ncbi.nlm.nih.gov/pmc/oai/oai.cgi';

// Rate limiting: avoid concurrent requests, 1 second delay between requests
let lastRequestTime = 0;
const MIN_REQUEST_INTERVAL = 1000; // 1 second

interface PMCArticleContent {
  fullText: string;
  abstract?: string;
  title?: string;
}

/**
 * Convert PMCID to OAI identifier format
 * Example: PMC12345 -> oai:pubmedcentral.nih.gov:12345
 */
function pmcidToOaiIdentifier(pmcid: string): string {
  // Remove 'PMC' prefix if present
  const numericId = pmcid.replace(/^PMC/i, '');
  return `oai:pubmedcentral.nih.gov:${numericId}`;
}

/**
 * Rate limit requests to PMC OAI-PMH API
 */
async function rateLimitRequest(): Promise<void> {
  const now = Date.now();
  const timeSinceLastRequest = now - lastRequestTime;

  if (timeSinceLastRequest < MIN_REQUEST_INTERVAL) {
    const waitTime = MIN_REQUEST_INTERVAL - timeSinceLastRequest;
    await new Promise(resolve => setTimeout(resolve, waitTime));
  }

  lastRequestTime = Date.now();
}

/**
 * Extract text content from JATS XML body elements
 */
function extractTextFromJatsXml(xmlContent: string): PMCArticleContent | null {
  try {
    const parser = new XMLParser({
      ignoreAttributes: false,
      parseTagValue: false,
      trimValues: true,
      textNodeName: '_text',
    });

    const parsed = parser.parse(xmlContent);

    // Navigate to the article content
    const record = parsed['OAI-PMH']?.GetRecord?.record;
    if (!record) {
      console.log('No record found in OAI-PMH response');
      return null;
    }

    const article = record.metadata?.article;
    if (!article) {
      console.log('No article metadata found');
      return null;
    }

    const result: PMCArticleContent = {
      fullText: '',
      abstract: undefined,
      title: undefined,
    };

    // Extract title
    const frontMatter = article.front;
    if (frontMatter) {
      const articleMeta = frontMatter['article-meta'];
      if (articleMeta?.['title-group']?.['article-title']) {
        result.title = extractTextRecursively(articleMeta['title-group']['article-title']);
      }

      // Extract abstract
      if (articleMeta?.abstract) {
        result.abstract = extractTextRecursively(articleMeta.abstract);
      }
    }

    // Extract body text
    const body = article.body;
    if (body) {
      result.fullText = extractTextRecursively(body);
    }

    // If no body text but we have an abstract, use that
    if (!result.fullText && result.abstract) {
      result.fullText = result.abstract;
    }

    return result.fullText ? result : null;
  } catch (error) {
    console.error('Error parsing JATS XML:', error);
    return null;
  }
}

/**
 * Recursively extract text from XML nodes
 */
function extractTextRecursively(node: any): string {
  if (!node) return '';

  if (typeof node === 'string') {
    return node;
  }

  if (typeof node === 'number') {
    return String(node);
  }

  if (Array.isArray(node)) {
    return node.map(extractTextRecursively).join(' ');
  }

  if (typeof node === 'object') {
    // Handle text nodes
    if (node._text) {
      return String(node._text);
    }

    // Recursively process all properties
    const texts: string[] = [];
    for (const key in node) {
      if (key !== '_text' && key !== '@_' && !key.startsWith('@')) {
        texts.push(extractTextRecursively(node[key]));
      }
    }
    return texts.filter(t => t).join(' ');
  }

  return '';
}

/**
 * Retrieve full-text article from PMC using OAI-PMH
 *
 * @param pmcid - PubMed Central ID (with or without 'PMC' prefix)
 * @returns Full text content or null if unavailable
 */
export async function retrieveFromPMC(pmcid: string): Promise<string | null> {
  try {
    // Rate limit the request
    await rateLimitRequest();

    const oaiIdentifier = pmcidToOaiIdentifier(pmcid);

    const url = new URL(PMC_OAI_BASE_URL);
    url.searchParams.append('verb', 'GetRecord');
    url.searchParams.append('identifier', oaiIdentifier);
    url.searchParams.append('metadataPrefix', 'pmc');

    console.log(`Fetching from PMC OAI-PMH: ${pmcid}`);

    const response = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'ReferenceVerifier/1.0',
      },
    });

    if (!response.ok) {
      console.log(`PMC OAI-PMH request failed: ${response.status} ${response.statusText}`);
      return null;
    }

    const xmlContent = await response.text();

    // Check for OAI-PMH errors
    if (xmlContent.includes('<error')) {
      console.log(`PMC OAI-PMH returned error for ${pmcid}`);
      return null;
    }

    // Extract text from JATS XML
    const content = extractTextFromJatsXml(xmlContent);

    if (!content || !content.fullText) {
      console.log(`No full text found in PMC for ${pmcid}`);
      return null;
    }

    // Clean up the text
    const cleanedText = content.fullText
      .replace(/\s+/g, ' ')
      .trim();

    console.log(`Successfully retrieved ${cleanedText.length} characters from PMC for ${pmcid}`);

    return cleanedText;
  } catch (error) {
    console.error(`Error retrieving from PMC for ${pmcid}:`, error);
    return null;
  }
}

/**
 * Check if an article is available in PMC OAI-PMH
 * (Lighter weight check before full retrieval)
 */
export async function checkPMCAvailability(pmcid: string): Promise<boolean> {
  try {
    await rateLimitRequest();

    const oaiIdentifier = pmcidToOaiIdentifier(pmcid);

    const url = new URL(PMC_OAI_BASE_URL);
    url.searchParams.append('verb', 'GetRecord');
    url.searchParams.append('identifier', oaiIdentifier);
    url.searchParams.append('metadataPrefix', 'oai_dc'); // Lighter metadata format

    const response = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'ReferenceVerifier/1.0',
      },
    });

    if (!response.ok) {
      return false;
    }

    const xmlContent = await response.text();
    return !xmlContent.includes('<error');
  } catch (error) {
    console.error(`Error checking PMC availability for ${pmcid}:`, error);
    return false;
  }
}
