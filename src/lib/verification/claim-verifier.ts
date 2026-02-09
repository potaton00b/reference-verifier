/**
 * ChatGPT Claim Verification Service
 *
 * Verifies manuscript claims against retrieved source texts using OpenAI GPT-4o-mini.
 * Uses structured outputs for reliable JSON responses.
 */

import { db } from '@/lib/db';
import { getOpenAIClient, callOpenAIWithRetry } from '../parsers/openai-client';
import type { RetrievedSource, VerificationResult } from '@prisma/client';

// GPT-4o-mini model for cost-efficient claim verification
const VERIFICATION_MODEL = 'gpt-4o-mini';

// Maximum tokens for source text (to stay within context limits)
const MAX_SOURCE_TEXT_LENGTH = 8000; // ~2000 tokens

interface SourceText {
  text: string;
  sourceId: string;
  metadata?: {
    source?: string;
    fullText?: boolean;
  };
}

interface VerificationResponse {
  label: 'SUPPORTED' | 'CONTRADICTED' | 'NOT_FOUND' | 'UNCLEAR';
  confidence: number;
  evidenceSnippet: string;
  sourceIndex: number;
  reasoning: string;
}

/**
 * Truncate source text to fit within token limits
 */
function truncateSourceText(text: string, maxLength: number = MAX_SOURCE_TEXT_LENGTH): string {
  if (text.length <= maxLength) {
    return text;
  }

  // Try to truncate at a sentence boundary
  const truncated = text.slice(0, maxLength);
  const lastPeriod = truncated.lastIndexOf('.');

  if (lastPeriod > maxLength * 0.8) {
    return truncated.slice(0, lastPeriod + 1);
  }

  return truncated + '...';
}

/**
 * Build verification prompt for ChatGPT
 */
function buildVerificationPrompt(
  claimSnippet: string,
  sourceTexts: SourceText[]
): string {
  const sourcesSection = sourceTexts
    .map((source, index) => {
      const truncatedText = truncateSourceText(source.text);
      const sourceType = source.metadata?.fullText ? 'full text' : 'abstract';
      return `[Source ${index + 1}] (${sourceType})\n${truncatedText}`;
    })
    .join('\n\n---\n\n');

  return `You are a scientific claim verifier. Analyze whether the following claim is supported by the provided source texts.

CLAIM:
"${claimSnippet}"

SOURCE TEXTS:
${sourcesSection}

Carefully analyze the source texts and determine if they support, contradict, or provide no information about the claim.

Provide your response as a JSON object with the following structure:
{
  "label": "SUPPORTED" | "CONTRADICTED" | "NOT_FOUND" | "UNCLEAR",
  "confidence": 0.0-1.0,
  "evidenceSnippet": "exact quote from the source that best supports/contradicts the claim",
  "sourceIndex": 1-based index of the source containing the evidence (1, 2, 3, etc.),
  "reasoning": "brief explanation of your verdict (2-3 sentences)"
}

Label definitions:
- SUPPORTED: The source text clearly supports the claim
- CONTRADICTED: The source text contradicts the claim
- NOT_FOUND: The source text does not mention or address the claim
- UNCLEAR: The source text mentions related information but is ambiguous or insufficient to verify the claim

Important:
- Only use "SUPPORTED" if the evidence is clear and direct
- Use "UNCLEAR" if the evidence is indirect or ambiguous
- The evidenceSnippet must be an exact quote from one of the sources
- The confidence score should reflect your certainty (0.0 = very uncertain, 1.0 = completely certain)`;
}

/**
 * Verify a claim against multiple source texts using ChatGPT
 *
 * @param claimSnippet - The claim text to verify
 * @param sourceTexts - Array of source texts to verify against
 * @param citationId - ID of the in-text citation
 * @param verificationRunId - ID of the current verification run
 * @returns VerificationResult record
 */
export async function verifyClaim(
  claimSnippet: string,
  sourceTexts: SourceText[],
  citationId: string,
  verificationRunId: string
): Promise<VerificationResult> {
  try {
    if (!claimSnippet || claimSnippet.trim().length === 0) {
      throw new Error('Claim snippet is empty');
    }

    if (!sourceTexts || sourceTexts.length === 0) {
      // No sources available - create NOT_FOUND result
      return await db.verificationResult.create({
        data: {
          verificationRunId,
          inTextCitationId: citationId,
          label: 'NOT_FOUND',
          confidence: 1.0,
          reasoning: 'No source texts available for verification',
          evidenceSnippets: null,
          metadata: { error: 'no_sources' },
        },
      });
    }

    console.log(`Verifying claim against ${sourceTexts.length} source(s)`);
    console.log(`Claim: ${claimSnippet.slice(0, 100)}...`);

    const openai = getOpenAIClient();
    const prompt = buildVerificationPrompt(claimSnippet, sourceTexts);

    // Call OpenAI API with retry logic
    const response = await callOpenAIWithRetry(async () => {
      return await openai.chat.completions.create({
        model: VERIFICATION_MODEL,
        messages: [
          {
            role: 'system',
            content:
              'You are a scientific claim verifier. Analyze whether claims are supported by source texts. Always respond with valid JSON only.',
          },
          {
            role: 'user',
            content: prompt,
          },
        ],
        response_format: { type: 'json_object' },
        temperature: 0.1, // Low temperature for consistent results
        max_tokens: 1000, // Enough for detailed response
      });
    });

    const content = response.choices[0]?.message?.content;
    if (!content) {
      throw new Error('Empty response from OpenAI');
    }

    // Parse the JSON response
    const result: VerificationResponse = JSON.parse(content);

    // Validate the response
    if (!result.label || !['SUPPORTED', 'CONTRADICTED', 'NOT_FOUND', 'UNCLEAR'].includes(result.label)) {
      throw new Error(`Invalid label in response: ${result.label}`);
    }

    // Ensure confidence is between 0 and 1
    const confidence = Math.max(0, Math.min(1, result.confidence || 0));

    // Get the source that provided the evidence
    const sourceIndex = result.sourceIndex || 1;
    const evidenceSource = sourceTexts[sourceIndex - 1];

    // Build evidence snippets structure
    const evidenceSnippets = {
      snippets: [
        {
          text: result.evidenceSnippet || 'No specific evidence snippet provided',
          sourceId: evidenceSource?.sourceId || null,
          confidence,
        },
      ],
      sourceMetadata: evidenceSource?.metadata || {},
    };

    console.log(`Verification result: ${result.label} (confidence: ${confidence})`);

    // Save to database
    return await db.verificationResult.create({
      data: {
        verificationRunId,
        inTextCitationId: citationId,
        label: result.label,
        confidence,
        evidenceSnippets,
        reasoning: result.reasoning,
        metadata: {
          model: VERIFICATION_MODEL,
          sourceCount: sourceTexts.length,
          claimLength: claimSnippet.length,
        },
      },
    });
  } catch (error) {
    console.error(`Error verifying claim for citation ${citationId}:`, error);

    // Create UNCLEAR result on error
    return await db.verificationResult.create({
      data: {
        verificationRunId,
        inTextCitationId: citationId,
        label: 'UNCLEAR',
        confidence: 0,
        reasoning: `Verification failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
        evidenceSnippets: null,
        metadata: {
          error: error instanceof Error ? error.message : String(error),
          sourceCount: sourceTexts.length,
        },
      },
    });
  }
}

/**
 * Verify multiple claims in sequence
 *
 * @param claims - Array of claims with their source texts
 * @param verificationRunId - ID of the current verification run
 * @returns Array of verification results
 */
export async function verifyClaimsBatch(
  claims: Array<{
    claimSnippet: string;
    sourceTexts: SourceText[];
    citationId: string;
  }>,
  verificationRunId: string
): Promise<VerificationResult[]> {
  const results: VerificationResult[] = [];

  for (const claim of claims) {
    try {
      const result = await verifyClaim(
        claim.claimSnippet,
        claim.sourceTexts,
        claim.citationId,
        verificationRunId
      );
      results.push(result);
    } catch (error) {
      console.error(`Error in batch verification for citation ${claim.citationId}:`, error);

      // Create error result
      const errorResult = await db.verificationResult.create({
        data: {
          verificationRunId,
          inTextCitationId: claim.citationId,
          label: 'UNCLEAR',
          reasoning: `Batch verification failed: ${error instanceof Error ? error.message : 'Unknown error'}`,
          evidenceSnippets: null,
          metadata: { error: String(error) },
        },
      });
      results.push(errorResult);
    }
  }

  return results;
}

/**
 * Get verification statistics
 */
export function getVerificationStatistics(results: VerificationResult[]): {
  total: number;
  supported: number;
  contradicted: number;
  notFound: number;
  unclear: number;
  averageConfidence: number;
} {
  const stats = {
    total: results.length,
    supported: 0,
    contradicted: 0,
    notFound: 0,
    unclear: 0,
    averageConfidence: 0,
  };

  let totalConfidence = 0;
  let confidenceCount = 0;

  for (const result of results) {
    switch (result.label) {
      case 'SUPPORTED':
        stats.supported++;
        break;
      case 'CONTRADICTED':
        stats.contradicted++;
        break;
      case 'NOT_FOUND':
        stats.notFound++;
        break;
      case 'UNCLEAR':
        stats.unclear++;
        break;
    }

    if (result.confidence !== null && result.confidence !== undefined) {
      totalConfidence += result.confidence;
      confidenceCount++;
    }
  }

  stats.averageConfidence = confidenceCount > 0 ? totalConfidence / confidenceCount : 0;

  return stats;
}
