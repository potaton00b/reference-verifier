'use server';

import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/user-sync';
import { createManuscriptWithBackgroundParsing } from '@/lib/manuscript-service';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { unstable_noStore as noStore } from 'next/cache';

/**
 * Get project with manuscripts
 */
export async function getProject(projectId: string) {
  noStore(); // Prevent caching of this server action

  try {
    const user = await getCurrentUser();

    console.log('[getProject] Fetching project:', { projectId, userId: user.id });

    const project = await db.project.findFirst({
      where: {
        id: projectId,
        userId: user.id,
      },
      include: {
        manuscripts: {
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            title: true,
            parseStatus: true,
            createdAt: true,
            parsedAt: true,
            metadata: true,
          },
        },
      },
    });

    console.log('[getProject] Found project:', project ? { id: project.id, name: project.name, manuscriptsCount: project.manuscripts.length } : 'null');

    if (!project) {
      return {
        success: false,
        error: 'Project not found',
      };
    }

    return {
      success: true,
      project: {
        ...project,
        createdAt: project.createdAt.toISOString(),
        updatedAt: project.updatedAt.toISOString(),
        manuscripts: project.manuscripts.map((m) => ({
          ...m,
          createdAt: m.createdAt.toISOString(),
          parsedAt: m.parsedAt?.toISOString() || null,
        })),
      },
    };
  } catch (error) {
    console.error('Error fetching project:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to fetch project',
    };
  }
}

/**
 * Get manuscripts for a project
 */
export async function getManuscripts(projectId: string) {
  noStore(); // Prevent caching

  try {
    const user = await getCurrentUser();

    // Verify project ownership
    const project = await db.project.findFirst({
      where: {
        id: projectId,
        userId: user.id,
      },
    });

    if (!project) {
      return {
        success: false,
        error: 'Project not found',
      };
    }

    const manuscripts = await db.manuscript.findMany({
      where: { projectId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        title: true,
        parseStatus: true,
        createdAt: true,
        parsedAt: true,
        metadata: true,
      },
    });

    return {
      success: true,
      manuscripts: manuscripts.map((m) => ({
        ...m,
        createdAt: m.createdAt.toISOString(),
        parsedAt: m.parsedAt?.toISOString() || null,
      })),
    };
  } catch (error) {
    console.error('Error fetching manuscripts:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to fetch manuscripts',
    };
  }
}

/**
 * Create manuscript and parse it
 */
export async function createManuscript(formData: FormData) {
  try {
    const user = await getCurrentUser();
    const projectId = formData.get('projectId') as string;
    const title = formData.get('title') as string;
    const rawText = formData.get('rawText') as string;

    // Validate inputs
    if (!title || title.trim().length === 0) {
      return {
        success: false,
        error: 'Title is required',
      };
    }

    if (!rawText || rawText.trim().length < 100) {
      return {
        success: false,
        error: 'Text must be at least 100 characters',
      };
    }

    // Verify project ownership
    const project = await db.project.findFirst({
      where: {
        id: projectId,
        userId: user.id,
      },
    });

    if (!project) {
      return {
        success: false,
        error: 'Project not found',
      };
    }

    // Check usage limits
    const subscription = await db.subscription.findFirst({
      where: { userId: user.id },
    });

    const plan = subscription?.planTier || 'FREE';

    if (plan === 'FREE') {
      const manuscriptCount = await db.manuscript.count({
        where: {
          project: {
            userId: user.id,
          },
        },
      });

      if (manuscriptCount >= 3) {
        return {
          success: false,
          error: 'Free plan limit reached (3 manuscripts). Upgrade to PRO for unlimited manuscripts.',
          limitReached: true,
        };
      }
    }

    // Create manuscript and start parsing in background
    const result = await createManuscriptWithBackgroundParsing({
      projectId,
      title: title.trim(),
      rawText: rawText.trim(),
      fileType: 'TXT',
    });

    if (result.success && result.manuscriptId) {
      revalidatePath(`/projects/${projectId}`);
      // Redirect immediately - parsing happens in background
      redirect(`/manuscripts/${result.manuscriptId}`);
    }

    return result;
  } catch (error) {
    // Check if it's a redirect error (Next.js throws this)
    if (error && typeof error === 'object' && 'digest' in error) {
      throw error;
    }

    console.error('Error creating manuscript:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to create manuscript',
    };
  }
}

/**
 * Delete manuscript
 */
export async function deleteManuscript(manuscriptId: string) {
  try {
    const user = await getCurrentUser();

    // Verify ownership through project
    const manuscript = await db.manuscript.findFirst({
      where: {
        id: manuscriptId,
        project: {
          userId: user.id,
        },
      },
      include: {
        project: true,
      },
    });

    if (!manuscript) {
      return {
        success: false,
        error: 'Manuscript not found',
      };
    }

    const projectId = manuscript.projectId;

    // Delete manuscript and all related data
    await db.$transaction(async (tx) => {
      // Delete citation links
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

    revalidatePath(`/projects/${projectId}`);

    return {
      success: true,
    };
  } catch (error) {
    console.error('Error deleting manuscript:', error);
    return {
      success: false,
      error: error instanceof Error ? error.message : 'Failed to delete manuscript',
    };
  }
}
