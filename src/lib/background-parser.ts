import { db } from './db';
import { parseManuscript } from './parsers';

/**
 * Parse manuscript in the background
 * This function does not block - it updates the database when complete
 */
export async function parseManuscriptInBackground(manuscriptId: string): Promise<void> {
  console.log(`\n========================================`);
  console.log(`[Background Parser] Starting parse for manuscript ${manuscriptId}`);
  console.log(`[Background Parser] Timestamp: ${new Date().toISOString()}`);
  console.log(`========================================\n`);

  try {
    // Get the manuscript
    console.log(`[Background Parser] Fetching manuscript from database...`);
    const manuscript = await db.manuscript.findUnique({
      where: { id: manuscriptId },
      select: { rawText: true, parseStatus: true },
    });

    if (!manuscript) {
      console.error(`[Background Parser] ❌ Manuscript ${manuscriptId} not found in database`);
      return;
    }

    console.log(`[Background Parser] ✓ Manuscript found`);
    console.log(`[Background Parser] Current status: ${manuscript.parseStatus}`);
    console.log(`[Background Parser] Text length: ${manuscript.rawText.length} characters`);

    if (manuscript.parseStatus !== 'PARSING') {
      console.log(`[Background Parser] ⚠️  Manuscript ${manuscriptId} already parsed (status: ${manuscript.parseStatus})`);
      return;
    }

    console.log(`[Background Parser] Starting actual parsing now...`);
    const parseStartTime = Date.now();

    // Parse the manuscript with timeout
    const parseResult = await Promise.race([
      parseManuscript(manuscript.rawText),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('Parse timeout after 10 minutes')), 600000)
      ),
    ]);

    const parseDuration = Date.now() - parseStartTime;
    console.log(`\n[Background Parser] ✓ Parse completed for ${manuscriptId}`);
    console.log(`[Background Parser] Status: ${parseResult.parseStatus}`);
    console.log(`[Background Parser] Duration: ${parseDuration}ms (${(parseDuration/1000).toFixed(1)}s)`);
    console.log(`[Background Parser] References: ${parseResult.references.length}`);
    console.log(`[Background Parser] Citations: ${parseResult.citations.length}`);
    console.log(`[Background Parser] Links: ${parseResult.links.length}`);

    // Save results to database in a transaction
    // Increased timeout to 30s to handle large manuscripts (default is 5s)
    await db.$transaction(async (tx) => {
      console.log(`[Background Parser] Saving to database: ${parseResult.references.length} refs, ${parseResult.citations.length} citations...`);

      // Create ReferenceEntry records
      const createdRefs = await Promise.all(
        parseResult.references.map((ref) =>
          tx.referenceEntry.create({
            data: {
              manuscriptId,
              authors: ref.authors || null,
              title: ref.title || null,
              journal: ref.journal || null,
              year: ref.year || null,
              volume: ref.volume || null,
              issue: ref.issue || null,
              pages: ref.pages || null,
              doi: ref.doi || null,
              pmid: ref.pmid || null,
              url: ref.url || null,
              rawText: ref.rawText || '',
              metadata: ref.metadata || {},
            },
          })
        )
      );

      // Create InTextCitation records
      const createdCitations = await Promise.all(
        parseResult.citations.map((cit) =>
          tx.inTextCitation.create({
            data: {
              manuscriptId,
              citationText: cit.citationText || '',
              claimSnippet: cit.claimSnippet || '',
              location: cit.location || {},
              metadata: cit.metadata || {},
            },
          })
        )
      );

      // Create CitationLink records
      if (parseResult.links.length > 0) {
        await tx.citationLink.createMany({
          data: parseResult.links.map((link) => ({
            inTextCitationId: createdCitations[link.citationIndex].id,
            referenceEntryId: createdRefs[link.referenceIndex].id,
            confidence: link.confidence,
          })),
        });
      }

      // Update manuscript with final parse status and metadata
      await tx.manuscript.update({
        where: { id: manuscriptId },
        data: {
          parseStatus: parseResult.parseStatus,
          parsedAt: new Date(),
          metadata: {
            referencesCount: createdRefs.length,
            citationsCount: createdCitations.length,
            linksCount: parseResult.links.length,
            unlinkedCount: createdCitations.length - parseResult.links.length,
            errorMessage: parseResult.errorMessage,
          },
        },
      });
    }, {
      maxWait: 30000, // Wait up to 30s to start transaction
      timeout: 30000, // Transaction can run for up to 30s (default is 5s)
    });

    console.log(`[Background Parser] ✓ Successfully saved results to database`);
    console.log(`========================================\n`);

  } catch (error) {
    console.error(`[Background Parser] Error parsing ${manuscriptId}:`, error);

    // Update manuscript to FAILED status
    try {
      await db.manuscript.update({
        where: { id: manuscriptId },
        data: {
          parseStatus: 'FAILED',
          parsedAt: new Date(),
          metadata: {
            errorMessage: error instanceof Error ? error.message : String(error),
          },
        },
      });
    } catch (updateError) {
      console.error(`[Background Parser] Failed to update manuscript status:`, updateError);
    }
  }
}

/**
 * Start background parsing without blocking
 * Returns immediately - parsing happens asynchronously
 */
export function startBackgroundParsing(manuscriptId: string): void {
  console.log(`[Start Background Parsing] Initiating background parse for ${manuscriptId}`);

  // Fire and forget - don't await
  parseManuscriptInBackground(manuscriptId).catch((error) => {
    console.error(`\n[Background Parser] ❌ UNCAUGHT ERROR for ${manuscriptId}:`);
    console.error(error);
    console.error(`========================================\n`);
  });

  console.log(`[Start Background Parsing] Background parse initiated (non-blocking)`);
}
