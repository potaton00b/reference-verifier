import { NextResponse } from 'next/server';
import { testParser } from '@/lib/parsers/test-parser';

/**
 * Test endpoint for LLM parser
 * Access at: http://localhost:3000/api/test-parser
 */
export async function GET() {
  try {
    const result = await testParser();

    return NextResponse.json({
      success: true,
      parseStatus: result.parseStatus,
      stats: {
        references: result.references.length,
        citations: result.citations.length,
        links: result.links.length,
      },
      sample: {
        reference: result.references[0] ? {
          authors: result.references[0].authors,
          title: result.references[0].title,
          year: result.references[0].year,
          doi: result.references[0].doi,
        } : null,
        citation: result.citations[0] ? {
          text: result.citations[0].citationText,
          claim: result.citations[0].claimSnippet?.substring(0, 100),
          linkingStatus: (result.citations[0].metadata as any)?.linkingStatus,
        } : null,
      },
    });
  } catch (error) {
    console.error('Parser test error:', error);

    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      },
      { status: 500 }
    );
  }
}
