/**
 * Verifier Service HTTP Client
 *
 * Calls the verifier-service microservice to verify a claim against a citation.
 * The microservice handles source retrieval and claim verification internally via
 * a multi-agent OpenAI pipeline.
 *
 * Environment variables required:
 *   VERIFIER_SERVICE_URL    - Base URL of the running verifier-service
 *   VERIFIER_SERVICE_SECRET - Shared secret matching SERVICE_SECRET in verifier-service
 */

import type { ReferenceEntry } from '@prisma/client';

// Timeout for a single microservice call (5 minutes — agent pipelines take time)
const CALL_TIMEOUT_MS = 5 * 60 * 1000;

// Map from microservice verdict strings to main-app VerificationLabel enum values
const VERDICT_MAP: Record<string, 'SUPPORTED' | 'CONTRADICTED' | 'NOT_FOUND' | 'UNCLEAR'> = {
  supports: 'SUPPORTED',
  contradicts: 'CONTRADICTED',
  cannot_verify: 'UNCLEAR',
};

// Map from microservice confidence strings to 0–1 float values
const CONFIDENCE_MAP: Record<string, number> = {
  high: 0.9,
  medium: 0.6,
  low: 0.3,
};

export interface VerifierServiceResult {
  label: 'SUPPORTED' | 'CONTRADICTED' | 'NOT_FOUND' | 'UNCLEAR';
  confidence: number;
  confidenceLevel: 'high' | 'medium' | 'low';
  reasoning: string;
  evidenceSnippets: {
    snippets: Array<{ text: string; confidence: number }>;
    citationData?: {
      title?: string;
      author?: string;
      year?: number;
      citationId?: string;
    };
  };
}

/**
 * Format a ReferenceEntry into a human-readable citation string.
 * Uses rawText if present (most complete), otherwise builds from structured fields.
 */
export function formatReferenceAsCitation(ref: ReferenceEntry): string {
  if (ref.rawText?.trim()) {
    return ref.rawText.trim();
  }

  const parts: string[] = [];
  if (ref.authors) parts.push(ref.authors);
  if (ref.year) parts.push(`(${ref.year})`);
  if (ref.title) parts.push(ref.title);
  if (ref.journal) parts.push(ref.journal);
  if (ref.doi) parts.push(`DOI: ${ref.doi}`);
  else if (ref.pmid) parts.push(`PMID: ${ref.pmid}`);
  else if (ref.url) parts.push(ref.url);

  return parts.join('. ') || 'Unknown reference';
}

/**
 * Call the verifier-service to verify a claim against a single reference.
 *
 * @param claim     - The claim text to verify (from InTextCitation.claimSnippet)
 * @param reference - The reference entry to verify against
 * @returns Mapped verification result in the main-app's schema format
 */
export async function callVerifierService(
  claim: string,
  reference: ReferenceEntry
): Promise<VerifierServiceResult> {
  const serviceUrl = process.env.VERIFIER_SERVICE_URL;
  const serviceSecret = process.env.VERIFIER_SERVICE_SECRET;

  if (!serviceUrl) throw new Error('VERIFIER_SERVICE_URL is not configured');
  if (!serviceSecret) throw new Error('VERIFIER_SERVICE_SECRET is not configured');

  const citation = formatReferenceAsCitation(reference);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CALL_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${serviceUrl}/api/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${serviceSecret}`,
      },
      body: JSON.stringify({ claim, citation }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const errorText = await response.text().catch(() => 'unknown error');
    throw new Error(`Verifier service responded ${response.status}: ${errorText}`);
  }

  const data = await response.json();

  const label = VERDICT_MAP[data.verdict] ?? 'UNCLEAR';
  const rawConfidence = data.confidence as string;
  const confidenceLevel: 'high' | 'medium' | 'low' =
    rawConfidence === 'high' || rawConfidence === 'medium' || rawConfidence === 'low'
      ? rawConfidence
      : 'low';
  const confidence = CONFIDENCE_MAP[rawConfidence] ?? 0.5;

  return {
    label,
    confidence,
    confidenceLevel,
    reasoning: data.notes ?? '',
    evidenceSnippets: {
      snippets: (data.evidence ?? []).map((text: string) => ({ text, confidence })),
      citationData: data.citationData
        ? {
            title: data.citationData.title,
            author: data.citationData.author,
            year: data.citationData.year,
            citationId: data.citationData.citationId,
          }
        : undefined,
    },
  };
}
