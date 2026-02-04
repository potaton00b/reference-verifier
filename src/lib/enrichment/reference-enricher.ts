/**
 * Reference Enrichment Service
 *
 * Enriches manuscript references with DOI and PMCID identifiers
 */

import { db } from '@/lib/db';
import { searchCrossrefForDOI } from '@/lib/api/crossref-client';
import { convertDOIsToPMCIDs } from '@/lib/api/pmc-client';

const BATCH_SIZE = 10; // Process 10 references at a time

interface EnrichmentMetadata {
  doiSearched: boolean;
  doiFound: boolean;
  doiSearchedAt: string;
  pmcidSearched?: boolean;
  pmcidFound?: boolean;
  pmcidSearchedAt?: string;
  crossrefScore?: number;
  errorMessage?: string;
}

interface EnrichmentRunMetadata {
  status: 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED';
  startedAt: string;
  completedAt?: string;
  totalReferences: number;
  processedCount: number;
  successfulDOI: number;
  successfulPMCID: number;
  failedDOI: number;
  failedPMCID: number;
}

/**
 * Enrich a single reference with DOI from Crossref
 */
export async function enrichReferenceWithDOI(
  referenceId: string,
  reference: {
    title?: string | null;
    authors?: string | null;
    doi?: string | null;
  }
): Promise<{ doi: string | null; score: number | null; error: string | null }> {
  // Skip if already has DOI
  if (reference.doi) {
    console.log(`[Enrichment] Reference ${referenceId} already has DOI: ${reference.doi}`);
    return { doi: reference.doi, score: null, error: null };
  }

  // Skip if no title
  if (!reference.title) {
    console.log(`[Enrichment] Reference ${referenceId} has no title, skipping DOI search`);
    return { doi: null, score: null, error: 'No title available' };
  }

  try {
    // Parse authors into array
    const authors = reference.authors
      ? reference.authors.split(/[,;]/).map(a => a.trim()).filter(Boolean)
      : undefined;

    // Search Crossref
    const result = await searchCrossrefForDOI(reference.title, authors);

    if (result) {
      console.log(`[Enrichment] Found DOI for reference ${referenceId}: ${result.doi}`);
      return { doi: result.doi, score: result.score, error: null };
    } else {
      console.log(`[Enrichment] No DOI found for reference ${referenceId}`);
      return { doi: null, score: null, error: null };
    }
  } catch (error) {
    console.error(`[Enrichment] Error searching for DOI for reference ${referenceId}:`, error);
    return {
      doi: null,
      score: null,
      error: error instanceof Error ? error.message : 'Unknown error'
    };
  }
}

/**
 * Enrich references with PMCIDs from PMC ID Converter API
 */
export async function enrichReferencesWithPMCID(
  references: Array<{
    id: string;
    doi: string;
  }>
): Promise<Map<string, { pmcid: string | null; pmid: string | null; error: string | null }>> {
  const results = new Map<string, { pmcid: string | null; pmid: string | null; error: string | null }>();

  if (references.length === 0) {
    return results;
  }

  try {
    const dois = references.map(r => r.doi);
    const conversionResults = await convertDOIsToPMCIDs(dois);

    // Map results by DOI
    for (let i = 0; i < references.length; i++) {
      const ref = references[i];
      const conversionResult = conversionResults[i];

      results.set(ref.id, {
        pmcid: conversionResult.pmcid,
        pmid: conversionResult.pmid,
        error: conversionResult.error || null
      });
    }
  } catch (error) {
    console.error('[Enrichment] Error converting DOIs to PMCIDs:', error);
    // Mark all as failed
    for (const ref of references) {
      results.set(ref.id, {
        pmcid: null,
        pmid: null,
        error: error instanceof Error ? error.message : 'Unknown error'
      });
    }
  }

  return results;
}

/**
 * Update reference with enrichment data
 */
async function updateReferenceEnrichment(
  referenceId: string,
  data: {
    doi?: string | null;
    pmid?: string | null;
    metadata: EnrichmentMetadata;
  }
): Promise<void> {
  await db.referenceEntry.update({
    where: { id: referenceId },
    data: {
      ...(data.doi && { doi: data.doi }),
      ...(data.pmid && { pmid: data.pmid }),
      metadata: { enrichment: data.metadata } as any,
      updatedAt: new Date(),
    },
  });
}

/**
 * Update manuscript enrichment run metadata
 */
async function updateManuscriptEnrichmentMetadata(
  manuscriptId: string,
  metadata: EnrichmentRunMetadata
): Promise<void> {
  await db.manuscript.update({
    where: { id: manuscriptId },
    data: {
      metadata: {
        enrichmentRun: metadata
      } as any,
      updatedAt: new Date(),
    },
  });
}

/**
 * Main enrichment orchestrator
 */
export async function enrichManuscriptReferences(manuscriptId: string): Promise<void> {
  console.log(`[Enrichment] Starting enrichment for manuscript ${manuscriptId}`);

  // Get all references for this manuscript
  const references = await db.referenceEntry.findMany({
    where: { manuscriptId },
    select: {
      id: true,
      title: true,
      authors: true,
      doi: true,
      pmid: true,
      metadata: true,
    },
    orderBy: { createdAt: 'asc' },
  });

  const totalReferences = references.length;
  console.log(`[Enrichment] Found ${totalReferences} references to enrich`);

  if (totalReferences === 0) {
    await updateManuscriptEnrichmentMetadata(manuscriptId, {
      status: 'COMPLETED',
      startedAt: new Date().toISOString(),
      completedAt: new Date().toISOString(),
      totalReferences: 0,
      processedCount: 0,
      successfulDOI: 0,
      successfulPMCID: 0,
      failedDOI: 0,
      failedPMCID: 0,
    });
    return;
  }

  // Initialize metadata
  const startedAt = new Date().toISOString();
  let processedCount = 0;
  let successfulDOI = 0;
  let successfulPMCID = 0;
  let failedDOI = 0;
  let failedPMCID = 0;

  await updateManuscriptEnrichmentMetadata(manuscriptId, {
    status: 'RUNNING',
    startedAt,
    totalReferences,
    processedCount,
    successfulDOI,
    successfulPMCID,
    failedDOI,
    failedPMCID,
  });

  // Process in batches
  for (let i = 0; i < references.length; i += BATCH_SIZE) {
    const batch = references.slice(i, i + BATCH_SIZE);
    console.log(`[Enrichment] Processing batch ${Math.floor(i / BATCH_SIZE) + 1} (${batch.length} references)`);

    // Step 1: Enrich with DOIs (sequential due to rate limiting)
    const doiResults: Array<{
      referenceId: string;
      doi: string | null;
      score: number | null;
      error: string | null;
    }> = [];

    for (const ref of batch) {
      const result = await enrichReferenceWithDOI(ref.id, {
        title: ref.title,
        authors: ref.authors,
        doi: ref.doi,
      });

      doiResults.push({
        referenceId: ref.id,
        doi: result.doi,
        score: result.score,
        error: result.error,
      });

      // Update reference with DOI enrichment metadata
      const enrichmentMetadata: EnrichmentMetadata = {
        doiSearched: true,
        doiFound: result.doi !== null,
        doiSearchedAt: new Date().toISOString(),
        crossrefScore: result.score || undefined,
        errorMessage: result.error || undefined,
      };

      await updateReferenceEnrichment(ref.id, {
        doi: result.doi,
        metadata: enrichmentMetadata,
      });

      if (result.doi) {
        successfulDOI++;
      } else {
        failedDOI++;
      }
    }

    // Step 2: Enrich with PMCIDs (batch API call)
    const referencesWithDOI = doiResults
      .filter(r => r.doi !== null)
      .map(r => ({
        id: r.referenceId,
        doi: r.doi!,
      }));

    if (referencesWithDOI.length > 0) {
      const pmcResults = await enrichReferencesWithPMCID(referencesWithDOI);

      // Update references with PMCID data
      for (const [refId, pmcData] of Array.from(pmcResults.entries())) {
        const ref = references.find((r: { id: string }) => r.id === refId);
        if (!ref) continue;

        const existingMetadata = (ref.metadata as { enrichment?: EnrichmentMetadata })?.enrichment || {
          doiSearched: false,
          doiFound: false,
          doiSearchedAt: new Date().toISOString(),
        };
        const enrichmentMetadata: EnrichmentMetadata = {
          ...existingMetadata,
          pmcidSearched: true,
          pmcidFound: pmcData.pmcid !== null,
          pmcidSearchedAt: new Date().toISOString(),
          errorMessage: pmcData.error || existingMetadata.errorMessage,
        };

        await updateReferenceEnrichment(refId, {
          pmid: pmcData.pmid,
          metadata: enrichmentMetadata,
        });

        if (pmcData.pmcid) {
          successfulPMCID++;
        } else {
          failedPMCID++;
        }
      }
    }

    // Update progress
    processedCount += batch.length;
    await updateManuscriptEnrichmentMetadata(manuscriptId, {
      status: 'RUNNING',
      startedAt,
      totalReferences,
      processedCount,
      successfulDOI,
      successfulPMCID,
      failedDOI,
      failedPMCID,
    });

    console.log(`[Enrichment] Progress: ${processedCount}/${totalReferences} (${Math.round(processedCount / totalReferences * 100)}%)`);
  }

  // Mark as completed
  await updateManuscriptEnrichmentMetadata(manuscriptId, {
    status: 'COMPLETED',
    startedAt,
    completedAt: new Date().toISOString(),
    totalReferences,
    processedCount,
    successfulDOI,
    successfulPMCID,
    failedDOI,
    failedPMCID,
  });

  console.log(`[Enrichment] Completed enrichment for manuscript ${manuscriptId}`);
  console.log(`[Enrichment] Results: ${successfulDOI} DOIs found, ${successfulPMCID} PMCIDs found`);
}
