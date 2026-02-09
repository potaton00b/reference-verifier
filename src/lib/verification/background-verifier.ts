/**
 * Background Verification Processor
 *
 * Orchestrates the entire claim verification process:
 * 1. Retrieve full-text sources for all citations
 * 2. Verify claims against sources using ChatGPT
 * 3. Track progress and handle errors
 *
 * Processes 15 citations in parallel for maximum speed
 */

import { db } from '@/lib/db';
import { retrieveSourceForReference } from './source-retriever';
import { verifyClaim } from './claim-verifier';

const BATCH_SIZE = 15; // Process 15 citations in parallel
const VERIFICATION_TIMEOUT = 3600000; // 1 hour timeout

/**
 * Verify all claims in a manuscript
 *
 * Main orchestrator function that:
 * - Fetches all citations with their linked references
 * - Retrieves source texts for references (waterfall)
 * - Verifies each claim against all available sources
 * - Updates progress in VerificationRun
 */
export async function verifyManuscriptClaims(manuscriptId: string): Promise<void> {
  console.log(`\n========================================`);
  console.log(`[Background Verifier] Starting verification for manuscript ${manuscriptId}`);
  console.log(`[Background Verifier] Timestamp: ${new Date().toISOString()}`);
  console.log(`========================================\n`);

  let verificationRun: any = null;

  try {
    // Get manuscript
    console.log(`[Background Verifier] Fetching manuscript from database...`);
    const manuscript = await db.manuscript.findUnique({
      where: { id: manuscriptId },
      select: {
        id: true,
        projectId: true,
        title: true,
      },
    });

    if (!manuscript) {
      throw new Error(`Manuscript ${manuscriptId} not found`);
    }

    console.log(`[Background Verifier] ✓ Manuscript found: ${manuscript.title || 'Untitled'}`);

    // Get all citations with their linked references
    console.log(`[Background Verifier] Fetching in-text citations...`);
    const citations = await db.inTextCitation.findMany({
      where: { manuscriptId },
      include: {
        citationLinks: {
          include: {
            referenceEntry: true,
          },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    console.log(`[Background Verifier] ✓ Found ${citations.length} citations`);

    if (citations.length === 0) {
      throw new Error('No citations found in manuscript');
    }

    // Create verification run
    console.log(`[Background Verifier] Creating verification run record...`);
    verificationRun = await db.verificationRun.create({
      data: {
        manuscriptId,
        projectId: manuscript.projectId,
        status: 'RUNNING',
        totalCitations: citations.length,
        processedCount: 0,
        progress: 0,
        startedAt: new Date(),
        metadata: {
          batchSize: BATCH_SIZE,
          startTime: new Date().toISOString(),
        },
      },
    });

    console.log(`[Background Verifier] ✓ Verification run created: ${verificationRun.id}`);
    console.log(`[Background Verifier] Processing ${citations.length} citations in batches of ${BATCH_SIZE}`);

    const startTime = Date.now();
    let totalSourcesRetrieved = 0;
    let totalSourcesFailed = 0;

    // Process in batches
    for (let i = 0; i < citations.length; i += BATCH_SIZE) {
      const batch = citations.slice(i, i + BATCH_SIZE);
      const batchNumber = Math.floor(i / BATCH_SIZE) + 1;
      const totalBatches = Math.ceil(citations.length / BATCH_SIZE);

      console.log(`\n[Background Verifier] Processing batch ${batchNumber}/${totalBatches} (${batch.length} citations)`);

      // Process batch in parallel
      await Promise.all(
        batch.map(async (citation) => {
          try {
            console.log(`\n[Citation ${citation.id}] Starting verification`);
            console.log(`[Citation ${citation.id}] Text: ${citation.citationText}`);
            console.log(`[Citation ${citation.id}] Linked to ${citation.citationLinks.length} reference(s)`);

            // Check if citation has linked references
            if (citation.citationLinks.length === 0) {
              console.log(`[Citation ${citation.id}] ⚠️  No linked references - marking as NOT_FOUND`);

              await db.verificationResult.create({
                data: {
                  verificationRunId: verificationRun.id,
                  inTextCitationId: citation.id,
                  label: 'NOT_FOUND',
                  confidence: 1.0,
                  reasoning: 'Citation has no linked references',
                  evidenceSnippets: null,
                  metadata: { noLinkedReferences: true },
                },
              });

              return;
            }

            // Retrieve sources for all linked references
            console.log(`[Citation ${citation.id}] Retrieving sources...`);
            const sourcePromises = citation.citationLinks.map((link) =>
              retrieveSourceForReference(link.referenceEntry, verificationRun.id)
            );

            const sources = await Promise.all(sourcePromises);

            // Filter successful retrievals
            const validSources = sources.filter(
              (s) => s && s.retrievalStatus === 'SUCCEEDED' && s.cachedText
            );

            totalSourcesRetrieved += validSources.length;
            totalSourcesFailed += sources.length - validSources.length;

            console.log(`[Citation ${citation.id}] Retrieved ${validSources.length}/${sources.length} sources`);

            if (validSources.length === 0) {
              console.log(`[Citation ${citation.id}] ⚠️  No sources available - marking as NOT_FOUND`);

              await db.verificationResult.create({
                data: {
                  verificationRunId: verificationRun.id,
                  inTextCitationId: citation.id,
                  label: 'NOT_FOUND',
                  confidence: 1.0,
                  reasoning: 'No source texts available for verification',
                  evidenceSnippets: null,
                  metadata: { sourcesAttempted: sources.length },
                },
              });

              return;
            }

            // Verify claim against all sources
            console.log(`[Citation ${citation.id}] Verifying claim with ChatGPT...`);
            await verifyClaim(
              citation.claimSnippet,
              validSources.map((s) => ({
                text: s.cachedText!,
                sourceId: s.id,
                metadata: s.metadata as any,
              })),
              citation.id,
              verificationRun.id
            );

            console.log(`[Citation ${citation.id}] ✓ Verification complete`);
          } catch (error) {
            console.error(`[Citation ${citation.id}] ❌ Error:`, error);

            // Create UNCLEAR result on error
            try {
              await db.verificationResult.create({
                data: {
                  verificationRunId: verificationRun.id,
                  inTextCitationId: citation.id,
                  label: 'UNCLEAR',
                  confidence: 0,
                  reasoning: `Verification error: ${error instanceof Error ? error.message : 'Unknown error'}`,
                  evidenceSnippets: null,
                  metadata: { error: String(error) },
                },
              });
            } catch (dbError) {
              console.error(`[Citation ${citation.id}] Failed to save error result:`, dbError);
            }
          }
        })
      );

      // Update progress
      const processedCount = Math.min(i + BATCH_SIZE, citations.length);
      const progress = (processedCount / citations.length) * 100;

      await db.verificationRun.update({
        where: { id: verificationRun.id },
        data: {
          processedCount,
          progress,
        },
      });

      console.log(`[Background Verifier] Batch ${batchNumber} complete - Progress: ${progress.toFixed(1)}%`);
    }

    const duration = Date.now() - startTime;

    // Get final statistics
    const results = await db.verificationResult.findMany({
      where: { verificationRunId: verificationRun.id },
    });

    const stats = {
      total: results.length,
      supported: results.filter((r) => r.label === 'SUPPORTED').length,
      contradicted: results.filter((r) => r.label === 'CONTRADICTED').length,
      notFound: results.filter((r) => r.label === 'NOT_FOUND').length,
      unclear: results.filter((r) => r.label === 'UNCLEAR').length,
    };

    // Mark as complete
    await db.verificationRun.update({
      where: { id: verificationRun.id },
      data: {
        status: 'SUCCEEDED',
        completedAt: new Date(),
        progress: 100,
        metadata: {
          ...((verificationRun.metadata as any) || {}),
          endTime: new Date().toISOString(),
          durationMs: duration,
          sourcesRetrieved: totalSourcesRetrieved,
          sourcesFailed: totalSourcesFailed,
          statistics: stats,
        },
      },
    });

    console.log(`\n[Background Verifier] ✓ Verification completed for ${manuscriptId}`);
    console.log(`[Background Verifier] Duration: ${duration}ms (${(duration / 1000).toFixed(1)}s)`);
    console.log(`[Background Verifier] Statistics:`);
    console.log(`[Background Verifier]   - Total claims: ${stats.total}`);
    console.log(`[Background Verifier]   - Supported: ${stats.supported}`);
    console.log(`[Background Verifier]   - Contradicted: ${stats.contradicted}`);
    console.log(`[Background Verifier]   - Not found: ${stats.notFound}`);
    console.log(`[Background Verifier]   - Unclear: ${stats.unclear}`);
    console.log(`[Background Verifier]   - Sources retrieved: ${totalSourcesRetrieved}`);
    console.log(`[Background Verifier]   - Sources failed: ${totalSourcesFailed}`);
    console.log(`========================================\n`);
  } catch (error) {
    console.error(`[Background Verifier] ❌ Error verifying ${manuscriptId}:`, error);

    // Update verification run to FAILED
    if (verificationRun) {
      try {
        await db.verificationRun.update({
          where: { id: verificationRun.id },
          data: {
            status: 'FAILED',
            completedAt: new Date(),
            errorMessage: error instanceof Error ? error.message : String(error),
            metadata: {
              ...((verificationRun.metadata as any) || {}),
              error: error instanceof Error ? error.message : String(error),
              errorStack: error instanceof Error ? error.stack : undefined,
            },
          },
        });

        console.log(`[Background Verifier] ✓ Updated verification run status to FAILED`);
      } catch (updateError) {
        console.error(`[Background Verifier] Failed to update verification run status:`, updateError);
      }
    }

    throw error;
  }
}

/**
 * Verify manuscript claims in the background (with timeout protection)
 * This function does not block - it updates the database when complete
 */
export async function verifyManuscriptInBackground(manuscriptId: string): Promise<void> {
  try {
    // Run verification with timeout protection
    await Promise.race([
      verifyManuscriptClaims(manuscriptId),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Verification timeout after 1 hour')), VERIFICATION_TIMEOUT)
      ),
    ]);
  } catch (error) {
    console.error(`[Background Verifier] ❌ UNCAUGHT ERROR for ${manuscriptId}:`, error);
    console.error(`========================================\n`);
    throw error;
  }
}

/**
 * Start background verification without blocking
 * Returns immediately - verification happens asynchronously
 */
export function startBackgroundVerification(manuscriptId: string): void {
  console.log(`[Start Background Verification] Initiating background verification for ${manuscriptId}`);

  // Fire and forget - don't await
  verifyManuscriptInBackground(manuscriptId).catch((error) => {
    console.error(`\n[Background Verifier] ❌ FATAL ERROR for ${manuscriptId}:`);
    console.error(error);
    console.error(`========================================\n`);
  });

  console.log(`[Start Background Verification] Background verification initiated (non-blocking)`);
}
