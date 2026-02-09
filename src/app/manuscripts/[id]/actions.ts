'use server';

import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/user-sync';
import { revalidatePath } from 'next/cache';
import { startBackgroundEnrichment } from '@/lib/enrichment/background-enricher';
import { startBackgroundVerification } from '@/lib/verification/background-verifier';

/**
 * Get manuscript with all related data
 */
export async function getManuscript(manuscriptId: string) {
  try {
    const user = await getCurrentUser();

    const manuscript = await db.manuscript.findFirst({
      where: {
        id: manuscriptId,
        project: {
          userId: user.id,
        },
      },
      include: {
        project: {
          select: {
            id: true,
            name: true,
          },
        },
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
      },
    });

    if (!manuscript) {
      return {
        success: false,
        error: 'Manuscript not found',
      };
    }

    return {
      success: true,
      manuscript,
    };
  } catch (error) {
    console.error('Error fetching manuscript:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to fetch manuscript',
    };
  }
}

/**
 * Update reference entry
 */
export async function updateReference(
  referenceId: string,
  data: {
    authors?: string | null;
    title?: string | null;
    journal?: string | null;
    year?: number | null;
    volume?: string | null;
    issue?: string | null;
    pages?: string | null;
    doi?: string | null;
    pmid?: string | null;
    url?: string | null;
  }
) {
  try {
    const user = await getCurrentUser();

    // Verify ownership
    const reference = await db.referenceEntry.findFirst({
      where: {
        id: referenceId,
        manuscript: {
          project: {
            userId: user.id,
          },
        },
      },
      include: {
        manuscript: true,
      },
    });

    if (!reference) {
      return {
        success: false,
        error: 'Reference not found',
      };
    }

    // Update reference
    await db.referenceEntry.update({
      where: { id: referenceId },
      data: {
        ...data,
        // Convert empty strings to null
        authors: data.authors?.trim() || null,
        title: data.title?.trim() || null,
        journal: data.journal?.trim() || null,
        volume: data.volume?.trim() || null,
        issue: data.issue?.trim() || null,
        pages: data.pages?.trim() || null,
        doi: data.doi?.trim() || null,
        pmid: data.pmid?.trim() || null,
        url: data.url?.trim() || null,
      },
    });

    revalidatePath(`/manuscripts/${reference.manuscriptId}`);

    return {
      success: true,
    };
  } catch (error) {
    console.error('Error updating reference:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to update reference',
    };
  }
}

/**
 * Update citation
 */
export async function updateCitation(
  citationId: string,
  data: {
    citationText?: string;
    claimSnippet?: string;
  }
) {
  try {
    const user = await getCurrentUser();

    // Verify ownership
    const citation = await db.inTextCitation.findFirst({
      where: {
        id: citationId,
        manuscript: {
          project: {
            userId: user.id,
          },
        },
      },
      include: {
        manuscript: true,
      },
    });

    if (!citation) {
      return {
        success: false,
        error: 'Citation not found',
      };
    }

    // Update citation
    await db.inTextCitation.update({
      where: { id: citationId },
      data: {
        citationText: data.citationText?.trim() || citation.citationText,
        claimSnippet: data.claimSnippet?.trim() || citation.claimSnippet,
      },
    });

    revalidatePath(`/manuscripts/${citation.manuscriptId}`);

    return {
      success: true,
    };
  } catch (error) {
    console.error('Error updating citation:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to update citation',
    };
  }
}

/**
 * Delete reference
 */
export async function deleteReference(referenceId: string) {
  try {
    const user = await getCurrentUser();

    // Verify ownership
    const reference = await db.referenceEntry.findFirst({
      where: {
        id: referenceId,
        manuscript: {
          project: {
            userId: user.id,
          },
        },
      },
      include: {
        manuscript: true,
      },
    });

    if (!reference) {
      return {
        success: false,
        error: 'Reference not found',
      };
    }

    const manuscriptId = reference.manuscriptId;

    // Delete reference and related citation links
    await db.$transaction(async (tx) => {
      await tx.citationLink.deleteMany({
        where: { referenceEntryId: referenceId },
      });

      await tx.referenceEntry.delete({
        where: { id: referenceId },
      });
    });

    revalidatePath(`/manuscripts/${manuscriptId}`);

    return {
      success: true,
    };
  } catch (error) {
    console.error('Error deleting reference:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to delete reference',
    };
  }
}

/**
 * Delete citation
 */
export async function deleteCitation(citationId: string) {
  try {
    const user = await getCurrentUser();

    // Verify ownership
    const citation = await db.inTextCitation.findFirst({
      where: {
        id: citationId,
        manuscript: {
          project: {
            userId: user.id,
          },
        },
      },
      include: {
        manuscript: true,
      },
    });

    if (!citation) {
      return {
        success: false,
        error: 'Citation not found',
      };
    }

    const manuscriptId = citation.manuscriptId;

    // Delete citation and related links
    await db.$transaction(async (tx) => {
      await tx.citationLink.deleteMany({
        where: { inTextCitationId: citationId },
      });

      await tx.inTextCitation.delete({
        where: { id: citationId },
      });
    });

    revalidatePath(`/manuscripts/${manuscriptId}`);

    return {
      success: true,
    };
  } catch (error) {
    console.error('Error deleting citation:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to delete citation',
    };
  }
}

/**
 * Start reference enrichment for a manuscript
 */
export async function startReferenceEnrichment(manuscriptId: string) {
  try {
    const user = await getCurrentUser();

    // Verify ownership
    const manuscript = await db.manuscript.findFirst({
      where: {
        id: manuscriptId,
        project: {
          userId: user.id,
        },
      },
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
      return {
        success: false,
        error: 'Manuscript not found',
      };
    }

    // Check parse status - must be COMPLETED or PARTIAL
    if (manuscript.parseStatus !== 'COMPLETED' && manuscript.parseStatus !== 'PARTIAL') {
      return {
        success: false,
        error: 'Manuscript must be parsed before enrichment',
      };
    }

    // Check if enrichment is already running
    const metadata = manuscript.metadata as any;
    const enrichmentRun = metadata?.enrichmentRun;

    if (enrichmentRun?.status === 'RUNNING') {
      return {
        success: false,
        error: 'Enrichment is already running for this manuscript',
      };
    }

    // Check if there are any references
    if (manuscript._count.references === 0) {
      return {
        success: false,
        error: 'No references found to enrich',
      };
    }

    // Initialize enrichment metadata
    await db.manuscript.update({
      where: { id: manuscriptId },
      data: {
        metadata: {
          ...metadata,
          enrichmentRun: {
            status: 'PENDING',
            startedAt: new Date().toISOString(),
            totalReferences: manuscript._count.references,
            processedCount: 0,
            successfulDOI: 0,
            successfulPMCID: 0,
            failedDOI: 0,
            failedPMCID: 0,
          },
        },
      },
    });

    // Start background enrichment (non-blocking)
    startBackgroundEnrichment(manuscriptId);

    revalidatePath(`/manuscripts/${manuscriptId}`);

    return {
      success: true,
    };
  } catch (error) {
    console.error('Error starting reference enrichment:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to start enrichment',
    };
  }
}

/**
 * Start claim verification for a manuscript
 */
export async function startClaimVerification(manuscriptId: string) {
  try {
    const user = await getCurrentUser();

    // Verify ownership
    const manuscript = await db.manuscript.findFirst({
      where: {
        id: manuscriptId,
        project: {
          userId: user.id,
        },
      },
      select: {
        id: true,
        projectId: true,
        parseStatus: true,
        metadata: true,
        _count: {
          select: {
            inTextCitations: true,
            references: true,
          },
        },
      },
    });

    if (!manuscript) {
      return {
        success: false,
        error: 'Manuscript not found',
      };
    }

    // Check parse status - must be COMPLETED or PARTIAL
    if (manuscript.parseStatus !== 'COMPLETED' && manuscript.parseStatus !== 'PARTIAL') {
      return {
        success: false,
        error: 'Manuscript must be parsed before verification',
      };
    }

    // Check if enrichment is complete
    const metadata = manuscript.metadata as any;
    const enrichmentRun = metadata?.enrichmentRun;

    if (!enrichmentRun || enrichmentRun.status !== 'COMPLETED') {
      return {
        success: false,
        error: 'Reference enrichment must be completed before verification',
      };
    }

    // Check if verification is already running
    const existingRun = await db.verificationRun.findFirst({
      where: {
        manuscriptId,
        status: {
          in: ['QUEUED', 'RUNNING'],
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    if (existingRun) {
      return {
        success: false,
        error: 'Verification is already running for this manuscript',
      };
    }

    // Check if there are any citations
    if (manuscript._count.inTextCitations === 0) {
      return {
        success: false,
        error: 'No citations found to verify',
      };
    }

    // Create initial verification run record
    const verificationRun = await db.verificationRun.create({
      data: {
        manuscriptId,
        projectId: manuscript.projectId,
        status: 'QUEUED',
        totalCitations: manuscript._count.inTextCitations,
        processedCount: 0,
        progress: 0,
        metadata: {
          queuedAt: new Date().toISOString(),
        },
      },
    });

    console.log(`[startClaimVerification] Created verification run: ${verificationRun.id}`);

    // Start background verification (non-blocking)
    startBackgroundVerification(manuscriptId);

    revalidatePath(`/manuscripts/${manuscriptId}`);

    return {
      success: true,
      verificationRunId: verificationRun.id,
    };
  } catch (error) {
    console.error('Error starting claim verification:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to start verification',
    };
  }
}
