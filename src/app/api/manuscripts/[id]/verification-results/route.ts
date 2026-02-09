/**
 * API Route: GET /api/manuscripts/[id]/verification-results
 *
 * Returns verification results for all citations in a manuscript
 * Used to display results in the citation table after verification completes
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
        metadata: true,
      },
    });

    if (!verificationRun) {
      return NextResponse.json({
        hasResults: false,
        results: [],
        statistics: null,
      });
    }

    // Get all verification results for this run
    const results = await db.verificationResult.findMany({
      where: {
        verificationRunId: verificationRun.id,
      },
      include: {
        inTextCitation: {
          select: {
            id: true,
            citationText: true,
            claimSnippet: true,
          },
        },
      },
      orderBy: {
        createdAt: 'asc',
      },
    });

    // Calculate statistics
    const statistics = {
      total: results.length,
      supported: results.filter((r) => r.label === 'SUPPORTED').length,
      contradicted: results.filter((r) => r.label === 'CONTRADICTED').length,
      notFound: results.filter((r) => r.label === 'NOT_FOUND').length,
      unclear: results.filter((r) => r.label === 'UNCLEAR').length,
    };

    // Get metadata statistics from verification run
    const metadata = verificationRun.metadata as any;
    const runStatistics = metadata?.statistics;

    return NextResponse.json({
      hasResults: true,
      status: verificationRun.status,
      results: results.map((result) => ({
        id: result.id,
        citationId: result.inTextCitationId,
        citationText: result.inTextCitation.citationText,
        claimSnippet: result.inTextCitation.claimSnippet,
        label: result.label,
        confidence: result.confidence,
        evidenceSnippets: result.evidenceSnippets,
        reasoning: result.reasoning,
        metadata: result.metadata,
        createdAt: result.createdAt.toISOString(),
      })),
      statistics: runStatistics || statistics,
    });
  } catch (error) {
    console.error('Error fetching verification results:', error);
    return NextResponse.json(
      { error: 'Failed to fetch verification results' },
      { status: 500 }
    );
  }
}
