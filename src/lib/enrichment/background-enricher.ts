import { db } from '@/lib/db';
import { enrichManuscriptReferences } from './reference-enricher';

/**
 * Enrich manuscript references in the background
 * This function does not block - it updates the database when complete
 */
export async function enrichManuscriptInBackground(manuscriptId: string): Promise<void> {
  console.log(`\n========================================`);
  console.log(`[Background Enricher] Starting enrichment for manuscript ${manuscriptId}`);
  console.log(`[Background Enricher] Timestamp: ${new Date().toISOString()}`);
  console.log(`========================================\n`);

  try {
    // Get the manuscript
    console.log(`[Background Enricher] Fetching manuscript from database...`);
    const manuscript = await db.manuscript.findUnique({
      where: { id: manuscriptId },
      select: {
        id: true,
        parseStatus: true,
        metadata: true,
        _count: {
          select: { references: true }
        }
      },
    });

    if (!manuscript) {
      console.error(`[Background Enricher] ❌ Manuscript ${manuscriptId} not found in database`);
      return;
    }

    console.log(`[Background Enricher] ✓ Manuscript found`);
    console.log(`[Background Enricher] Parse status: ${manuscript.parseStatus}`);
    console.log(`[Background Enricher] Total references: ${manuscript._count.references}`);

    const metadata = manuscript.metadata as any;
    const enrichmentRun = metadata?.enrichmentRun;

    if (enrichmentRun?.status === 'RUNNING') {
      console.log(`[Background Enricher] ⚠️  Enrichment already running for manuscript ${manuscriptId}`);
      return;
    }

    console.log(`[Background Enricher] Starting enrichment process...`);
    const enrichStartTime = Date.now();

    // Run the enrichment with timeout (30 minutes for large manuscripts)
    await Promise.race([
      enrichManuscriptReferences(manuscriptId),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Enrichment timeout after 30 minutes')), 1800000)
      ),
    ]);

    const enrichDuration = Date.now() - enrichStartTime;
    console.log(`\n[Background Enricher] ✓ Enrichment completed for ${manuscriptId}`);
    console.log(`[Background Enricher] Duration: ${enrichDuration}ms (${(enrichDuration/1000).toFixed(1)}s)`);

    // Get final statistics
    const updatedManuscript = await db.manuscript.findUnique({
      where: { id: manuscriptId },
      select: { metadata: true },
    });

    const finalMetadata = updatedManuscript?.metadata as any;
    const finalRun = finalMetadata?.enrichmentRun;

    if (finalRun) {
      console.log(`[Background Enricher] Final statistics:`);
      console.log(`[Background Enricher]   - Total references: ${finalRun.totalReferences}`);
      console.log(`[Background Enricher]   - DOIs found: ${finalRun.successfulDOI}`);
      console.log(`[Background Enricher]   - PMCIDs found: ${finalRun.successfulPMCID}`);
      console.log(`[Background Enricher]   - DOIs not found: ${finalRun.failedDOI}`);
      console.log(`[Background Enricher]   - PMCIDs not found: ${finalRun.failedPMCID}`);
    }

    console.log(`========================================\n`);

  } catch (error) {
    console.error(`[Background Enricher] Error enriching ${manuscriptId}:`, error);

    // Update manuscript enrichment status to FAILED
    try {
      const manuscript = await db.manuscript.findUnique({
        where: { id: manuscriptId },
        select: { metadata: true },
      });

      const metadata = manuscript?.metadata as any || {};
      const enrichmentRun = metadata.enrichmentRun || {};

      await db.manuscript.update({
        where: { id: manuscriptId },
        data: {
          metadata: {
            ...metadata,
            enrichmentRun: {
              ...enrichmentRun,
              status: 'FAILED',
              completedAt: new Date().toISOString(),
              errorMessage: error instanceof Error ? error.message : String(error),
            },
          },
        },
      });

      console.log(`[Background Enricher] ✓ Updated manuscript status to FAILED`);
    } catch (updateError) {
      console.error(`[Background Enricher] Failed to update manuscript status:`, updateError);
    }
  }
}

/**
 * Start background enrichment without blocking
 * Returns immediately - enrichment happens asynchronously
 */
export function startBackgroundEnrichment(manuscriptId: string): void {
  console.log(`[Start Background Enrichment] Initiating background enrichment for ${manuscriptId}`);

  // Fire and forget - don't await
  enrichManuscriptInBackground(manuscriptId).catch((error) => {
    console.error(`\n[Background Enricher] ❌ UNCAUGHT ERROR for ${manuscriptId}:`);
    console.error(error);
    console.error(`========================================\n`);
  });

  console.log(`[Start Background Enrichment] Background enrichment initiated (non-blocking)`);
}
