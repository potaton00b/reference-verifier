/**
 * Source Retrieval Orchestration Service
 *
 * Implements waterfall retrieval logic: PMC → Unpaywall → E-utilities
 * Caches results in RetrievedSource database table
 */

import { db } from '@/lib/db';
import { retrieveFromPMC } from '../api/pmc-oai-client';
import { retrieveFromUnpaywall, getOpenAccessStatus } from '../api/unpaywall-client';
import { retrieveFromOpenAlexByDOI, retrieveFromOpenAlexByPMID } from '../api/openalex-client';
import { retrieveAbstractFromPubMed } from '../api/pubmed-client';
import type { ReferenceEntry, RetrievedSource } from '@prisma/client';

interface SourceRetrievalData {
  doi?: string | null;
  pmid?: string | null;
  title?: string | null;
  authors?: string | null;
  year?: number | null;
  cachedText?: string | null;
  retrievalStatus: 'SUCCEEDED' | 'FAILED' | 'NOT_FOUND';
  errorMessage?: string | null;
  metadata?: Record<string, any>;
}

/**
 * Create or update a RetrievedSource record
 */
async function createRetrievedSource(
  verificationRunId: string,
  data: SourceRetrievalData
): Promise<RetrievedSource> {
  return await db.retrievedSource.create({
    data: {
      verificationRunId,
      doi: data.doi,
      pmid: data.pmid,
      title: data.title,
      authors: data.authors,
      year: data.year,
      cachedText: data.cachedText,
      retrievalStatus: data.retrievalStatus,
      errorMessage: data.errorMessage,
      metadata: data.metadata,
    },
  });
}

/**
 * Check if source has already been retrieved in this verification run
 */
async function getExistingSource(
  verificationRunId: string,
  reference: ReferenceEntry
): Promise<RetrievedSource | null> {
  // Try to find by DOI first (most reliable)
  if (reference.doi) {
    const existing = await db.retrievedSource.findFirst({
      where: {
        verificationRunId,
        doi: reference.doi,
      },
    });
    if (existing) return existing;
  }

  // Try to find by PMID
  if (reference.pmid) {
    const existing = await db.retrievedSource.findFirst({
      where: {
        verificationRunId,
        pmid: reference.pmid,
      },
    });
    if (existing) return existing;
  }

  return null;
}

/**
 * Retrieve source text for a reference using waterfall strategy
 *
 * Waterfall order:
 * 1. PMC OAI-PMH (if PMID exists) - full text
 * 2. Unpaywall (if DOI exists) - PDF full text
 * 3. PubMed E-utilities (if PMID exists) - abstract only
 *
 * @param reference - Reference entry to retrieve
 * @param verificationRunId - ID of current verification run
 * @returns RetrievedSource record (may be cached or newly retrieved)
 */
export async function retrieveSourceForReference(
  reference: ReferenceEntry,
  verificationRunId: string
): Promise<RetrievedSource> {
  // Check cache first
  const existingSource = await getExistingSource(verificationRunId, reference);
  if (existingSource) {
    console.log(`Using cached source for reference ${reference.id}`);
    return existingSource;
  }

  console.log(`Starting retrieval for reference: ${reference.title || reference.id}`);
  console.log(`  DOI: ${reference.doi || 'none'}`);
  console.log(`  PMID: ${reference.pmid || 'none'}`);

  // Step 1: Try PMC OAI-PMH (full text)
  if (reference.pmid) {
    try {
      console.log(`Attempting PMC OAI-PMH retrieval for PMID: ${reference.pmid}`);
      const pmcText = await retrieveFromPMC(reference.pmid);

      if (pmcText) {
        console.log(`✓ Successfully retrieved from PMC (${pmcText.length} chars)`);
        return await createRetrievedSource(verificationRunId, {
          doi: reference.doi,
          pmid: reference.pmid,
          title: reference.title,
          authors: reference.authors,
          year: reference.year,
          cachedText: pmcText,
          retrievalStatus: 'SUCCEEDED',
          metadata: { source: 'PMC_OAI', fullText: true },
        });
      }

      console.log(`✗ PMC retrieval failed, trying next source`);
    } catch (error) {
      console.error(`Error during PMC retrieval:`, error);
    }
  }

  // Step 2: Try Unpaywall (PDF full text)
  if (reference.doi) {
    try {
      console.log(`Attempting Unpaywall retrieval for DOI: ${reference.doi}`);

      // Get OA status first
      const oaStatus = await getOpenAccessStatus(reference.doi);
      const pdfText = await retrieveFromUnpaywall(reference.doi);

      if (pdfText) {
        console.log(`✓ Successfully retrieved from Unpaywall (${pdfText.length} chars)`);
        return await createRetrievedSource(verificationRunId, {
          doi: reference.doi,
          pmid: reference.pmid,
          title: reference.title,
          authors: reference.authors,
          year: reference.year,
          cachedText: pdfText,
          retrievalStatus: 'SUCCEEDED',
          metadata: {
            source: 'UNPAYWALL',
            fullText: true,
            openAccess: {
              isOA: true,
              version: oaStatus?.version,
              location: oaStatus?.location,
            },
          },
        });
      }

      // Store OA status even if retrieval failed
      if (oaStatus && !oaStatus.isOA) {
        console.log(`Article is not open access: ${reference.doi}`);
        return await createRetrievedSource(verificationRunId, {
          doi: reference.doi,
          pmid: reference.pmid,
          title: reference.title,
          authors: reference.authors,
          year: reference.year,
          cachedText: null,
          retrievalStatus: 'NOT_FOUND',
          errorMessage: 'Article is not open access',
          metadata: {
            source: 'UNPAYWALL',
            openAccess: { isOA: false },
          },
        });
      }

      console.log(`✗ Unpaywall retrieval failed, trying next source`);
    } catch (error) {
      console.error(`Error during Unpaywall retrieval:`, error);
    }
  }

  // Step 3: Try OpenAlex (abstract via inverted index)
  let openAlexText: string | null = null;

  if (reference.doi) {
    try {
      console.log(`Attempting OpenAlex retrieval for DOI: ${reference.doi}`);
      openAlexText = await retrieveFromOpenAlexByDOI(reference.doi);
    } catch (error) {
      console.error(`Error during OpenAlex DOI retrieval:`, error);
    }
  }

  if (!openAlexText && reference.pmid) {
    try {
      console.log(`Attempting OpenAlex retrieval for PMID: ${reference.pmid}`);
      openAlexText = await retrieveFromOpenAlexByPMID(reference.pmid);
    } catch (error) {
      console.error(`Error during OpenAlex PMID retrieval:`, error);
    }
  }

  if (openAlexText) {
    console.log(`✓ Successfully retrieved from OpenAlex (${openAlexText.length} chars)`);
    return await createRetrievedSource(verificationRunId, {
      doi: reference.doi,
      pmid: reference.pmid,
      title: reference.title,
      authors: reference.authors,
      year: reference.year,
      cachedText: openAlexText,
      retrievalStatus: 'SUCCEEDED',
      metadata: { source: 'OPENALEX', fullText: false, abstractOnly: true },
    });
  }

  console.log(`✗ OpenAlex retrieval failed, trying next source`);

  // Step 4: Try PubMed E-utilities (abstract only)
  if (reference.pmid) {
    try {
      console.log(`Attempting PubMed abstract retrieval for PMID: ${reference.pmid}`);
      const abstract = await retrieveAbstractFromPubMed(reference.pmid);

      if (abstract) {
        console.log(`✓ Successfully retrieved abstract from PubMed (${abstract.length} chars)`);
        return await createRetrievedSource(verificationRunId, {
          doi: reference.doi,
          pmid: reference.pmid,
          title: reference.title,
          authors: reference.authors,
          year: reference.year,
          cachedText: abstract,
          retrievalStatus: 'SUCCEEDED',
          metadata: { source: 'PUBMED_ABSTRACT', fullText: false },
        });
      }

      console.log(`✗ PubMed abstract retrieval failed`);
    } catch (error) {
      console.error(`Error during PubMed retrieval:`, error);
    }
  }

  // All sources failed
  console.log(`✗ All retrieval sources failed for reference ${reference.id}`);

  return await createRetrievedSource(verificationRunId, {
    doi: reference.doi,
    pmid: reference.pmid,
    title: reference.title,
    authors: reference.authors,
    year: reference.year,
    cachedText: null,
    retrievalStatus: 'NOT_FOUND',
    errorMessage: 'Full text unavailable from all sources (PMC, Unpaywall, OpenAlex, PubMed)',
    metadata: { attemptedSources: ['PMC_OAI', 'UNPAYWALL', 'OPENALEX', 'PUBMED_ABSTRACT'] },
  });
}

/**
 * Retrieve sources for multiple references in batch
 *
 * @param references - Array of reference entries
 * @param verificationRunId - ID of current verification run
 * @returns Array of retrieved sources
 */
export async function retrieveSourcesForReferences(
  references: ReferenceEntry[],
  verificationRunId: string
): Promise<RetrievedSource[]> {
  const results: RetrievedSource[] = [];

  for (const reference of references) {
    try {
      const source = await retrieveSourceForReference(reference, verificationRunId);
      results.push(source);
    } catch (error) {
      console.error(`Error retrieving source for reference ${reference.id}:`, error);

      // Create failed source record
      const failedSource = await createRetrievedSource(verificationRunId, {
        doi: reference.doi,
        pmid: reference.pmid,
        title: reference.title,
        authors: reference.authors,
        year: reference.year,
        cachedText: null,
        retrievalStatus: 'FAILED',
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
        metadata: { error: String(error) },
      });

      results.push(failedSource);
    }
  }

  return results;
}

/**
 * Get statistics about retrieved sources
 */
export function getRetrievalStatistics(sources: RetrievedSource[]): {
  total: number;
  succeeded: number;
  failed: number;
  notFound: number;
  bySource: Record<string, number>;
} {
  const stats = {
    total: sources.length,
    succeeded: 0,
    failed: 0,
    notFound: 0,
    bySource: {} as Record<string, number>,
  };

  for (const source of sources) {
    if (source.retrievalStatus === 'SUCCEEDED') {
      stats.succeeded++;

      // Count by source type
      const sourceType = (source.metadata as any)?.source || 'UNKNOWN';
      stats.bySource[sourceType] = (stats.bySource[sourceType] || 0) + 1;
    } else if (source.retrievalStatus === 'FAILED') {
      stats.failed++;
    } else if (source.retrievalStatus === 'NOT_FOUND') {
      stats.notFound++;
    }
  }

  return stats;
}
