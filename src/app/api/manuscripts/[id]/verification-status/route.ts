/**
 * API Route: GET /api/manuscripts/[id]/verification-status
 *
 * Returns the current status of claim verification for a manuscript
 * Used for real-time progress polling during verification process
 */

import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/user-sync';
import { NextRequest, NextResponse } from 'next/server';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getCurrentUser();
    const { id: manuscriptId } = await params;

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
      },
    });

    if (!manuscript) {
      return NextResponse.json(
        { error: 'Manuscript not found' },
        { status: 404 }
      );
    }

    // Get latest verification run
    const verificationRun = await db.verificationRun.findFirst({
      where: {
        manuscriptId,
      },
      orderBy: {
        createdAt: 'desc',
      },
      select: {
        id: true,
        status: true,
        progress: true,
        totalCitations: true,
        processedCount: true,
        startedAt: true,
        completedAt: true,
        errorMessage: true,
        metadata: true,
      },
    });

    if (!verificationRun) {
      return NextResponse.json({
        hasRun: false,
        status: null,
        progress: 0,
        totalCitations: 0,
        processedCount: 0,
        isComplete: false,
        isRunning: false,
      });
    }

    const isRunning = verificationRun.status === 'RUNNING' || verificationRun.status === 'QUEUED';
    const isComplete = verificationRun.status === 'SUCCEEDED' || verificationRun.status === 'FAILED';

    // Calculate elapsed time if running
    let elapsedSeconds = 0;
    if (verificationRun.startedAt) {
      const endTime = verificationRun.completedAt || new Date();
      elapsedSeconds = Math.floor((endTime.getTime() - verificationRun.startedAt.getTime()) / 1000);
    }

    // Get source retrieval statistics from metadata
    const metadata = verificationRun.metadata as any;
    const sourcesRetrieved = metadata?.sourcesRetrieved || 0;
    const sourcesFailed = metadata?.sourcesFailed || 0;

    return NextResponse.json({
      hasRun: true,
      status: verificationRun.status,
      progress: verificationRun.progress,
      totalCitations: verificationRun.totalCitations,
      processedCount: verificationRun.processedCount,
      startedAt: verificationRun.startedAt?.toISOString(),
      completedAt: verificationRun.completedAt?.toISOString(),
      elapsedSeconds,
      isComplete,
      isRunning,
      errorMessage: verificationRun.errorMessage,
      sourcesRetrieved,
      sourcesFailed,
    });
  } catch (error) {
    console.error('Error fetching verification status:', error);
    return NextResponse.json(
      { error: 'Failed to fetch verification status' },
      { status: 500 }
    );
  }
}
