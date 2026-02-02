import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getCurrentUser } from '@/lib/user-sync';

/**
 * Get manuscript parsing status
 * Used for polling while parsing is in progress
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
        parseStatus: true,
        parsedAt: true,
        metadata: true,
      },
    });

    if (!manuscript) {
      return NextResponse.json(
        { error: 'Manuscript not found' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      manuscriptId: manuscript.id,
      parseStatus: manuscript.parseStatus,
      parsedAt: manuscript.parsedAt?.toISOString() || null,
      metadata: manuscript.metadata,
      isComplete: manuscript.parseStatus !== 'PARSING',
    });

  } catch (error) {
    console.error('Error fetching manuscript status:', error);
    return NextResponse.json(
      { error: 'Failed to fetch status' },
      { status: 500 }
    );
  }
}
