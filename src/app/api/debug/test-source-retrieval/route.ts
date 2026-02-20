import { NextRequest, NextResponse } from 'next/server';
import { retrieveFromPMC } from '@/lib/api/pmc-oai-client';
import { retrieveFromUnpaywall } from '@/lib/api/unpaywall-client';
import { retrieveFromOpenAlexByDOI, retrieveFromOpenAlexByPMID } from '@/lib/api/openalex-client';
import { retrieveAbstractFromPubMed } from '@/lib/api/pubmed-client';

interface SourceResult {
  source: string;
  success: boolean;
  textLength: number | null;
  duration: number;
  preview?: string;
  error?: string;
}

interface RequestBody {
  doi?: string;
  pmid?: string;
  pmcid?: string;
  testAll?: boolean;
}

/**
 * POST /api/debug/test-source-retrieval
 *
 * Test source retrieval without database dependencies.
 * Useful for debugging and comparing API performance.
 *
 * Request body:
 * {
 *   "doi": "10.1186/1471-2105-15-293",
 *   "pmid": "25176396",
 *   "pmcid": "PMC4153948",  // optional
 *   "testAll": true  // if true, tests all APIs; if false, stops at first success
 * }
 */
export async function POST(request: NextRequest) {
  try {
    const body: RequestBody = await request.json();
    const { doi, pmid, pmcid, testAll = false } = body;

    if (!doi && !pmid && !pmcid) {
      return NextResponse.json(
        { error: 'At least one of doi, pmid, or pmcid is required' },
        { status: 400 }
      );
    }

    const results: SourceResult[] = [];
    let firstSuccess: string | null = null;
    const totalStartTime = Date.now();

    // Step 1: Try PMC OAI-PMH (full text)
    if (pmid || pmcid) {
      const identifier = pmcid || pmid!;
      const startTime = Date.now();

      try {
        const text = await retrieveFromPMC(identifier);
        const duration = Date.now() - startTime;

        results.push({
          source: 'PMC_OAI',
          success: !!text,
          textLength: text ? text.length : null,
          duration,
          preview: text ? text.substring(0, 500) : undefined,
        });

        if (text && !firstSuccess) {
          firstSuccess = 'PMC_OAI';
          if (!testAll) {
            return buildResponse(results, firstSuccess, totalStartTime);
          }
        }
      } catch (error) {
        const duration = Date.now() - startTime;
        results.push({
          source: 'PMC_OAI',
          success: false,
          textLength: null,
          duration,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    // Step 2: Try Unpaywall (PDF full text)
    if (doi) {
      const startTime = Date.now();

      try {
        const text = await retrieveFromUnpaywall(doi);
        const duration = Date.now() - startTime;

        results.push({
          source: 'UNPAYWALL',
          success: !!text,
          textLength: text ? text.length : null,
          duration,
          preview: text ? text.substring(0, 500) : undefined,
        });

        if (text && !firstSuccess) {
          firstSuccess = 'UNPAYWALL';
          if (!testAll) {
            return buildResponse(results, firstSuccess, totalStartTime);
          }
        }
      } catch (error) {
        const duration = Date.now() - startTime;
        results.push({
          source: 'UNPAYWALL',
          success: false,
          textLength: null,
          duration,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    // Step 3: Try OpenAlex (abstract via inverted index)
    if (doi || pmid) {
      const startTime = Date.now();

      try {
        let text: string | null = null;

        if (doi) {
          text = await retrieveFromOpenAlexByDOI(doi);
        } else if (pmid) {
          text = await retrieveFromOpenAlexByPMID(pmid);
        }

        const duration = Date.now() - startTime;

        results.push({
          source: 'OPENALEX',
          success: !!text,
          textLength: text ? text.length : null,
          duration,
          preview: text ? text.substring(0, 500) : undefined,
        });

        if (text && !firstSuccess) {
          firstSuccess = 'OPENALEX';
          if (!testAll) {
            return buildResponse(results, firstSuccess, totalStartTime);
          }
        }
      } catch (error) {
        const duration = Date.now() - startTime;
        results.push({
          source: 'OPENALEX',
          success: false,
          textLength: null,
          duration,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    // Step 4: Try PubMed (abstract only)
    if (pmid) {
      const startTime = Date.now();

      try {
        const text = await retrieveAbstractFromPubMed(pmid);
        const duration = Date.now() - startTime;

        results.push({
          source: 'PUBMED',
          success: !!text,
          textLength: text ? text.length : null,
          duration,
          preview: text ? text.substring(0, 500) : undefined,
        });

        if (text && !firstSuccess) {
          firstSuccess = 'PUBMED';
        }
      } catch (error) {
        const duration = Date.now() - startTime;
        results.push({
          source: 'PUBMED',
          success: false,
          textLength: null,
          duration,
          error: error instanceof Error ? error.message : 'Unknown error',
        });
      }
    }

    return buildResponse(results, firstSuccess, totalStartTime);
  } catch (error) {
    console.error('Error in test-source-retrieval:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}

function buildResponse(
  results: SourceResult[],
  firstSuccess: string | null,
  totalStartTime: number
) {
  const totalDuration = Date.now() - totalStartTime;

  return NextResponse.json({
    results,
    firstSuccess,
    totalDuration,
    successCount: results.filter(r => r.success).length,
    testCount: results.length,
  });
}
