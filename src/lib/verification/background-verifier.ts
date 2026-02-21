/**
 * Background Verification Processor
 *
 * Orchestrates the entire claim verification process by calling the
 * verifier-service microservice for each citation.
 *
 * Concurrency: MAX_CONCURRENT controls how many microservice HTTP calls are
 * in-flight at once. Each call triggers an AI agent pipeline inside the
 * microservice (OpenAI + academic APIs), so this also bounds the rate of
 * external API usage. Raise this value to go faster; lower it if you hit
 * rate limits. Default: 5.
 */

import { db } from '@/lib/db';
import { callVerifierService } from './verifier-service-client';
import type { VerifierServiceResult } from './verifier-service-client';

// Max simultaneous HTTP calls to the verifier-service.
// Each call internally uses OpenAI + academic APIs, so this indirectly
// throttles external API usage.
const MAX_CONCURRENT = 5;

/**
 * Simple semaphore to cap concurrent async operations.
 * Callers await acquire() before starting work, then call release() when done.
 */
class Semaphore {
  private running = 0;
  private readonly queue: Array<() => void> = [];

  constructor(private readonly maxConcurrent: number) {}

  acquire(): Promise<void> {
    if (this.running < this.maxConcurrent) {
      this.running++;
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.queue.push(() => {
        this.running++;
        resolve();
      });
    });
  }

  release(): void {
    this.running--;
    if (this.queue.length > 0) {
      this.queue.shift()!();
    }
  }
}

// Priority used when a citation links to multiple references and we must pick
// one result to store. Higher = better verdict to surface to the user.
const LABEL_PRIORITY: Record<string, number> = {
  SUPPORTED: 4,
  CONTRADICTED: 3,
  UNCLEAR: 2,
  NOT_FOUND: 1,
};

/**
 * Given results from verifying a claim against multiple references, return
 * the most informative one (SUPPORTED > CONTRADICTED > UNCLEAR > NOT_FOUND;
 * ties broken by confidence).
 */
function pickBestResult(results: VerifierServiceResult[]): VerifierServiceResult {
  return results.reduce((best, current) => {
    const bPriority = LABEL_PRIORITY[best.label] ?? 0;
    const cPriority = LABEL_PRIORITY[current.label] ?? 0;
    if (cPriority > bPriority) return current;
    if (cPriority === bPriority && current.confidence > best.confidence) return current;
    return best;
  });
}

/**
 * Verify all claims in a manuscript using the verifier-service microservice.
 *
 * Flow per citation:
 *   1. If no linked references → save NOT_FOUND immediately.
 *   2. For each linked reference, call verifier-service (semaphore-gated).
 *   3. Pick the best result across all references.
 *   4. Save VerificationResult to the database.
 *   5. Atomically increment progress counter.
 */
export async function verifyManuscriptClaims(manuscriptId: string, verificationRunId: string): Promise<void> {
  console.log(`\n========================================`);
  console.log(`[Background Verifier] Starting verification for manuscript ${manuscriptId}`);
  console.log(`[Background Verifier] Timestamp: ${new Date().toISOString()}`);
  console.log(`[Background Verifier] Concurrency limit: ${MAX_CONCURRENT}`);
  console.log(`========================================\n`);

  let verificationRun: { id: string; metadata: unknown } | null = null;

  try {
    const manuscript = await db.manuscript.findUnique({
      where: { id: manuscriptId },
      select: { id: true, projectId: true, title: true },
    });

    if (!manuscript) {
      throw new Error(`Manuscript ${manuscriptId} not found`);
    }

    console.log(`[Background Verifier] ✓ Manuscript found: ${manuscript.title || 'Untitled'}`);

    const citations = await db.inTextCitation.findMany({
      where: { manuscriptId },
      include: {
        citationLinks: {
          include: { referenceEntry: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });

    console.log(`[Background Verifier] ✓ Found ${citations.length} citations`);

    if (citations.length === 0) {
      throw new Error('No citations found in manuscript');
    }

    verificationRun = await db.verificationRun.update({
      where: { id: verificationRunId },
      data: {
        status: 'RUNNING',
        totalCitations: citations.length,
        startedAt: new Date(),
        metadata: {
          maxConcurrent: MAX_CONCURRENT,
          startTime: new Date().toISOString(),
        },
      },
    });

    console.log(`[Background Verifier] ✓ Verification run updated to RUNNING: ${verificationRun.id}`);

    const startTime = Date.now();
    const semaphore = new Semaphore(MAX_CONCURRENT);

    // completedCount is safe to read/write without locking because JS is
    // single-threaded: the increment and the subsequent progress write are
    // never interleaved with another microtask's increment.
    let completedCount = 0;

    await Promise.all(
      citations.map(async (citation) => {
        try {
          console.log(`\n[Citation ${citation.id}] Starting`);
          console.log(`[Citation ${citation.id}] Claim: ${citation.claimSnippet?.slice(0, 80)}...`);
          console.log(`[Citation ${citation.id}] Linked to ${citation.citationLinks.length} reference(s)`);

          if (citation.citationLinks.length === 0) {
            console.log(`[Citation ${citation.id}] ⚠️  No linked references — marking NOT_FOUND`);
            await db.verificationResult.create({
              data: {
                verificationRunId: verificationRun!.id,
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

          // Call the microservice for each linked reference, gated by the semaphore.
          const referenceResults = await Promise.all(
            citation.citationLinks.map(async (link) => {
              await semaphore.acquire();
              try {
                console.log(
                  `[Citation ${citation.id}] → Calling verifier-service for ref ${link.referenceEntry.id}`
                );
                const result = await callVerifierService(
                  citation.claimSnippet,
                  link.referenceEntry
                );
                console.log(
                  `[Citation ${citation.id}] ✓ ref ${link.referenceEntry.id}: ${result.label} (conf ${result.confidence})`
                );
                return result;
              } catch (err) {
                console.error(
                  `[Citation ${citation.id}] ❌ ref ${link.referenceEntry.id} failed:`,
                  err
                );
                // Return a fallback so Promise.all doesn't reject the whole batch
                return {
                  label: 'UNCLEAR' as const,
                  confidence: 0,
                  confidenceLevel: 'low' as const,
                  reasoning: `Verifier service error: ${err instanceof Error ? err.message : String(err)}`,
                  evidenceSnippets: { snippets: [] },
                };
              } finally {
                semaphore.release();
              }
            })
          );

          const best = pickBestResult(referenceResults);
          console.log(
            `[Citation ${citation.id}] Best result: ${best.label} (conf ${best.confidence})`
          );

          await db.verificationResult.create({
            data: {
              verificationRunId: verificationRun!.id,
              inTextCitationId: citation.id,
              label: best.label,
              confidence: best.confidence,
              reasoning: best.reasoning,
              evidenceSnippets: best.evidenceSnippets,
              metadata: {
                referencesChecked: citation.citationLinks.length,
                confidenceLevel: best.confidenceLevel,
              },
            },
          });
        } catch (error) {
          console.error(`[Citation ${citation.id}] ❌ Unhandled error:`, error);

          try {
            await db.verificationResult.create({
              data: {
                verificationRunId: verificationRun!.id,
                inTextCitationId: citation.id,
                label: 'UNCLEAR',
                confidence: 0,
                reasoning: `Verification error: ${error instanceof Error ? error.message : 'Unknown error'}`,
                evidenceSnippets: null,
                metadata: { error: String(error), isError: true },
              },
            });
          } catch (dbError) {
            console.error(`[Citation ${citation.id}] Failed to save error result:`, dbError);
          }
        } finally {
          // Atomic progress update — safe because JS doesn't interleave synchronous
          // operations across async tasks.
          completedCount++;
          const progress = (completedCount / citations.length) * 100;

          await db.verificationRun.update({
            where: { id: verificationRun!.id },
            data: { processedCount: completedCount, progress },
          });

          console.log(
            `[Background Verifier] Progress: ${completedCount}/${citations.length} (${progress.toFixed(1)}%)`
          );
        }
      })
    );

    const duration = Date.now() - startTime;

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

    await db.verificationRun.update({
      where: { id: verificationRun.id },
      data: {
        status: 'SUCCEEDED',
        completedAt: new Date(),
        progress: 100,
        metadata: {
          ...((verificationRun.metadata as Record<string, unknown>) ?? {}),
          endTime: new Date().toISOString(),
          durationMs: duration,
          statistics: stats,
        },
      },
    });

    console.log(`\n[Background Verifier] ✓ Verification completed for ${manuscriptId}`);
    console.log(`[Background Verifier] Duration: ${(duration / 1000).toFixed(1)}s`);
    console.log(`[Background Verifier] Results:`);
    console.log(`[Background Verifier]   Supported:    ${stats.supported}`);
    console.log(`[Background Verifier]   Contradicted: ${stats.contradicted}`);
    console.log(`[Background Verifier]   Not found:    ${stats.notFound}`);
    console.log(`[Background Verifier]   Unclear:      ${stats.unclear}`);
    console.log(`========================================\n`);
  } catch (error) {
    console.error(`[Background Verifier] ❌ Fatal error for ${manuscriptId}:`, error);

    if (verificationRun) {
      try {
        await db.verificationRun.update({
          where: { id: verificationRun.id },
          data: {
            status: 'FAILED',
            completedAt: new Date(),
            errorMessage: error instanceof Error ? error.message : String(error),
            metadata: {
              ...((verificationRun.metadata as Record<string, unknown>) ?? {}),
              error: error instanceof Error ? error.message : String(error),
              errorStack: error instanceof Error ? error.stack : undefined,
            },
          },
        });
      } catch (updateError) {
        console.error(`[Background Verifier] Failed to mark run as FAILED:`, updateError);
      }
    }

    throw error;
  }
}

/**
 * Run verification with a 1-hour hard timeout.
 */
export async function verifyManuscriptInBackground(manuscriptId: string, verificationRunId: string): Promise<void> {
  await Promise.race([
    verifyManuscriptClaims(manuscriptId, verificationRunId),
    new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error('Verification timeout after 1 hour')), 3_600_000)
    ),
  ]);
}

/**
 * Fire-and-forget wrapper. Returns immediately; verification runs asynchronously.
 */
export function startBackgroundVerification(manuscriptId: string, verificationRunId: string): void {
  console.log(`[Start Background Verification] Initiating for ${manuscriptId}`);

  verifyManuscriptInBackground(manuscriptId, verificationRunId).catch((error) => {
    console.error(`[Background Verifier] ❌ FATAL for ${manuscriptId}:`, error);
  });

  console.log(`[Start Background Verification] Non-blocking initiation complete`);
}
