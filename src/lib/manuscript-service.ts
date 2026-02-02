import { db } from './db';
import { parseManuscript } from './parsers';
import { startBackgroundParsing } from './background-parser';
import { FileType } from '@prisma/client';

export interface CreateManuscriptInput {
  projectId: string;
  title: string;
  rawText: string;
  fileType: FileType;
}

export interface CreateManuscriptResult {
  success: boolean;
  manuscriptId?: string;
  error?: string;
  limitReached?: boolean;
}

/**
 * Create manuscript with parsing and database transaction
 */
export async function createManuscriptWithParsing(
  input: CreateManuscriptInput
): Promise<CreateManuscriptResult> {
  const { projectId, title, rawText, fileType } = input;

  try {
    // Step 1: Create initial manuscript record with PARSING status
    const manuscript = await db.manuscript.create({
      data: {
        projectId,
        title,
        rawText,
        fileType,
        parseStatus: 'PARSING',
      },
    });

    try {
      // Step 2: Parse the manuscript
      const parseResult = await parseManuscript(rawText);

      // Step 3: Save results to database in a transaction
      await db.$transaction(async (tx) => {
        // Create ReferenceEntry records
        const createdRefs = await Promise.all(
          parseResult.references.map((ref, index) =>
            tx.referenceEntry.create({
              data: {
                manuscriptId: manuscript.id,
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
                manuscriptId: manuscript.id,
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
          where: { id: manuscript.id },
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
      });

      return {
        success: true,
        manuscriptId: manuscript.id,
      };
    } catch (parseError) {
      // Update manuscript to FAILED status
      await db.manuscript.update({
        where: { id: manuscript.id },
        data: {
          parseStatus: 'FAILED',
          parsedAt: new Date(),
          metadata: {
            errorMessage: parseError instanceof Error ? parseError.message : String(parseError),
          },
        },
      });

      throw parseError;
    }
  } catch (error) {
    console.error('Error creating manuscript with parsing:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  }
}

/**
 * Get manuscript with all related data
 */
export async function getManuscriptWithData(manuscriptId: string) {
  return db.manuscript.findUnique({
    where: { id: manuscriptId },
    include: {
      references: {
        orderBy: { createdAt: 'asc' },
      },
      inTextCitations: {
        orderBy: { createdAt: 'asc' },
        include: {
          citationLinks: {
            include: {
              referenceEntry: true,
            },
          },
        },
      },
      project: {
        select: {
          id: true,
          name: true,
        },
      },
    },
  });
}

/**
 * Create manuscript and start parsing in background
 * Returns immediately - parsing happens asynchronously
 */
export async function createManuscriptWithBackgroundParsing(
  input: CreateManuscriptInput
): Promise<CreateManuscriptResult> {
  const { projectId, title, rawText, fileType } = input;

  try {
    // Create initial manuscript record with PARSING status
    const manuscript = await db.manuscript.create({
      data: {
        projectId,
        title,
        rawText,
        fileType,
        parseStatus: 'PARSING',
      },
    });

    console.log(`[Manuscript Service] Created manuscript ${manuscript.id}, starting background parsing...`);

    // Start parsing in background (non-blocking)
    startBackgroundParsing(manuscript.id);

    return {
      success: true,
      manuscriptId: manuscript.id,
    };
  } catch (error) {
    console.error('Error creating manuscript:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Unknown error occurred',
    };
  }
}

/**
 * Delete manuscript and all related data
 */
export async function deleteManuscript(manuscriptId: string): Promise<void> {
  await db.$transaction(async (tx) => {
    // Delete citation links first (foreign key constraint)
    await tx.citationLink.deleteMany({
      where: {
        OR: [
          {
            inTextCitation: {
              manuscriptId,
            },
          },
          {
            referenceEntry: {
              manuscriptId,
            },
          },
        ],
      },
    });

    // Delete citations
    await tx.inTextCitation.deleteMany({
      where: { manuscriptId },
    });

    // Delete references
    await tx.referenceEntry.deleteMany({
      where: { manuscriptId },
    });

    // Delete manuscript
    await tx.manuscript.delete({
      where: { id: manuscriptId },
    });
  });
}
