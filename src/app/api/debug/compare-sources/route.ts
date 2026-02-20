import { NextRequest, NextResponse } from 'next/server';
import { retrieveFromPMC } from '@/lib/api/pmc-oai-client';
import { retrieveFromUnpaywall } from '@/lib/api/unpaywall-client';
import { retrieveFromOpenAlexByDOI, retrieveFromOpenAlexByPMID } from '@/lib/api/openalex-client';
import { retrieveAbstractFromPubMed } from '@/lib/api/pubmed-client';

interface SourceComparison {
  source: string;
  available: boolean;
  characterCount: number;
  wordCount: number;
  hasAbstract: boolean;
  hasMethods: boolean;
  hasResults: boolean;
  structureScore: number;
  preview: string;
  duration: number;
  error?: string;
}

interface RequestBody {
  doi?: string;
  pmid?: string;
  pmcid?: string;
}

/**
 * Analyze text quality and structure
 */
function analyzeText(text: string): {
  characterCount: number;
  wordCount: number;
  hasAbstract: boolean;
  hasMethods: boolean;
  hasResults: boolean;
  structureScore: number;
} {
  const lowerText = text.toLowerCase();
  const words = text.split(/\s+/);

  const hasAbstract =
    lowerText.includes('abstract') ||
    lowerText.includes('summary') ||
    lowerText.includes('background');

  const hasMethods =
    lowerText.includes('method') ||
    lowerText.includes('materials') ||
    lowerText.includes('experimental');

  const hasResults =
    lowerText.includes('result') ||
    lowerText.includes('finding') ||
    lowerText.includes('outcome');

  // Calculate structure score (0-100)
  let score = 0;
  if (hasAbstract) score += 33;
  if (hasMethods) score += 33;
  if (hasResults) score += 34;

  return {
    characterCount: text.length,
    wordCount: words.length,
    hasAbstract,
    hasMethods,
    hasResults,
    structureScore: score,
  };
}

/**
 * POST /api/debug/compare-sources
 *
 * Retrieve from all available sources in parallel and compare quality.
 * Useful for understanding which source provides the best content.
 *
 * Request body:
 * {
 *   "doi": "10.1186/1471-2105-15-293",
 *   "pmid": "25176396",
 *   "pmcid": "PMC4153948"  // optional
 * }
 */
export async function POST(request: NextRequest) {
  try {
    const body: RequestBody = await request.json();
    const { doi, pmid, pmcid } = body;

    if (!doi && !pmid && !pmcid) {
      return NextResponse.json(
        { error: 'At least one of doi, pmid, or pmcid is required' },
        { status: 400 }
      );
    }

    const comparisons: SourceComparison[] = [];

    // Fetch from all sources in parallel
    const promises: Promise<void>[] = [];

    // PMC OAI-PMH
    if (pmid || pmcid) {
      const identifier = pmcid || pmid!;
      promises.push(
        (async () => {
          const startTime = Date.now();
          try {
            const text = await retrieveFromPMC(identifier);
            const duration = Date.now() - startTime;

            if (text) {
              const analysis = analyzeText(text);
              comparisons.push({
                source: 'PMC_OAI',
                available: true,
                ...analysis,
                preview: text.substring(0, 500),
                duration,
              });
            } else {
              comparisons.push({
                source: 'PMC_OAI',
                available: false,
                characterCount: 0,
                wordCount: 0,
                hasAbstract: false,
                hasMethods: false,
                hasResults: false,
                structureScore: 0,
                preview: '',
                duration,
              });
            }
          } catch (error) {
            const duration = Date.now() - startTime;
            comparisons.push({
              source: 'PMC_OAI',
              available: false,
              characterCount: 0,
              wordCount: 0,
              hasAbstract: false,
              hasMethods: false,
              hasResults: false,
              structureScore: 0,
              preview: '',
              duration,
              error: error instanceof Error ? error.message : 'Unknown error',
            });
          }
        })()
      );
    }

    // Unpaywall
    if (doi) {
      promises.push(
        (async () => {
          const startTime = Date.now();
          try {
            const text = await retrieveFromUnpaywall(doi);
            const duration = Date.now() - startTime;

            if (text) {
              const analysis = analyzeText(text);
              comparisons.push({
                source: 'UNPAYWALL',
                available: true,
                ...analysis,
                preview: text.substring(0, 500),
                duration,
              });
            } else {
              comparisons.push({
                source: 'UNPAYWALL',
                available: false,
                characterCount: 0,
                wordCount: 0,
                hasAbstract: false,
                hasMethods: false,
                hasResults: false,
                structureScore: 0,
                preview: '',
                duration,
              });
            }
          } catch (error) {
            const duration = Date.now() - startTime;
            comparisons.push({
              source: 'UNPAYWALL',
              available: false,
              characterCount: 0,
              wordCount: 0,
              hasAbstract: false,
              hasMethods: false,
              hasResults: false,
              structureScore: 0,
              preview: '',
              duration,
              error: error instanceof Error ? error.message : 'Unknown error',
            });
          }
        })()
      );
    }

    // OpenAlex
    if (doi || pmid) {
      promises.push(
        (async () => {
          const startTime = Date.now();
          try {
            let text: string | null = null;

            if (doi) {
              text = await retrieveFromOpenAlexByDOI(doi);
            } else if (pmid) {
              text = await retrieveFromOpenAlexByPMID(pmid);
            }

            const duration = Date.now() - startTime;

            if (text) {
              const analysis = analyzeText(text);
              comparisons.push({
                source: 'OPENALEX',
                available: true,
                ...analysis,
                preview: text.substring(0, 500),
                duration,
              });
            } else {
              comparisons.push({
                source: 'OPENALEX',
                available: false,
                characterCount: 0,
                wordCount: 0,
                hasAbstract: false,
                hasMethods: false,
                hasResults: false,
                structureScore: 0,
                preview: '',
                duration,
              });
            }
          } catch (error) {
            const duration = Date.now() - startTime;
            comparisons.push({
              source: 'OPENALEX',
              available: false,
              characterCount: 0,
              wordCount: 0,
              hasAbstract: false,
              hasMethods: false,
              hasResults: false,
              structureScore: 0,
              preview: '',
              duration,
              error: error instanceof Error ? error.message : 'Unknown error',
            });
          }
        })()
      );
    }

    // PubMed
    if (pmid) {
      promises.push(
        (async () => {
          const startTime = Date.now();
          try {
            const text = await retrieveAbstractFromPubMed(pmid);
            const duration = Date.now() - startTime;

            if (text) {
              const analysis = analyzeText(text);
              comparisons.push({
                source: 'PUBMED',
                available: true,
                ...analysis,
                preview: text.substring(0, 500),
                duration,
              });
            } else {
              comparisons.push({
                source: 'PUBMED',
                available: false,
                characterCount: 0,
                wordCount: 0,
                hasAbstract: false,
                hasMethods: false,
                hasResults: false,
                structureScore: 0,
                preview: '',
                duration,
              });
            }
          } catch (error) {
            const duration = Date.now() - startTime;
            comparisons.push({
              source: 'PUBMED',
              available: false,
              characterCount: 0,
              wordCount: 0,
              hasAbstract: false,
              hasMethods: false,
              hasResults: false,
              structureScore: 0,
              preview: '',
              duration,
              error: error instanceof Error ? error.message : 'Unknown error',
            });
          }
        })()
      );
    }

    // Wait for all sources to complete
    await Promise.all(promises);

    // Sort by quality (structure score and word count)
    const available = comparisons.filter(c => c.available);
    available.sort((a, b) => {
      if (a.structureScore !== b.structureScore) {
        return b.structureScore - a.structureScore;
      }
      return b.wordCount - a.wordCount;
    });

    // Generate recommendation
    let recommendation = 'No sources available';
    if (available.length > 0) {
      const best = available[0];
      recommendation = `Use ${best.source} (${best.wordCount} words, structure score: ${best.structureScore}/100)`;
    }

    return NextResponse.json({
      comparisons,
      recommendation,
      availableCount: available.length,
      totalCount: comparisons.length,
    });
  } catch (error) {
    console.error('Error in compare-sources:', error);
    return NextResponse.json(
      { error: 'Internal server error', details: error instanceof Error ? error.message : 'Unknown error' },
      { status: 500 }
    );
  }
}
