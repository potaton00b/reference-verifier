import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/user-sync';

/**
 * Get manuscript enrichment status
 * Used for polling while enrichment is in progress
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { id: manuscriptId } = await params;

    // Get manuscript with ownership check
    const manuscript = await db.manuscript.findFirst({
      where: {
        id: manuscriptId,
        project: {
          userId: user.id,
        },
      },
      select: {
        id: true,
        metadata: true,
      },
    });

    if (!manuscript) {
      return NextResponse.json(
        { error: 'Manuscript not found' },
        { status: 404 }
      );
    }

    const metadata = manuscript.metadata as any;
    const enrichmentRun = metadata?.enrichmentRun;

    if (!enrichmentRun) {
      return NextResponse.json({
        manuscriptId: manuscript.id,
        status: 'NOT_STARTED',
        isComplete: true,
      });
    }

    return NextResponse.json({
      manuscriptId: manuscript.id,
      status: enrichmentRun.status,
      progress: enrichmentRun.processedCount / enrichmentRun.totalReferences,
      totalReferences: enrichmentRun.totalReferences,
      processedCount: enrichmentRun.processedCount,
      successfulDOI: enrichmentRun.successfulDOI,
      successfulPMCID: enrichmentRun.successfulPMCID,
      failedDOI: enrichmentRun.failedDOI,
      failedPMCID: enrichmentRun.failedPMCID,
      startedAt: enrichmentRun.startedAt,
      completedAt: enrichmentRun.completedAt,
      isComplete: enrichmentRun.status === 'COMPLETED' || enrichmentRun.status === 'FAILED',
    });

  } catch (error) {
    console.error('Error fetching enrichment status:', error);
    return NextResponse.json(
      { error: 'Failed to fetch status' },
      { status: 500 }
    );
  }
}
