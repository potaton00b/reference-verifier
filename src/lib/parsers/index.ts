import { ReferenceEntry, InTextCitation, ParseStatus } from '@prisma/client';
import { findReferencesSection, extractReferences } from './reference-parser';
import { extractInTextCitations } from './citation-parser';
import { linkCitationsToReferences, CitationLink } from './citation-linker';
import { parseLLMFast } from './llm-parser-fast';
import { parseLLMFastV2 } from './llm-parser-fast-v2';
import { parseLLMFastV3 } from './llm-parser-fast-v3';

export interface ParseResult {
  references: Partial<ReferenceEntry>[];
  citations: Partial<InTextCitation>[];
  links: CitationLink[];
  parseStatus: ParseStatus;
  errorMessage?: string;
}

/**
 * Main parsing orchestrator
 * Tries LLM-based parsing first, falls back to regex on failure
 *
 * Environment variables to select parser version:
 * - USE_PARSER_V3=true: V3 (word-based boundaries + missing ref recovery) [RECOMMENDED]
 * - USE_PARSER_V2=true: V2 (character-based boundaries)
 * - Default: V1 (full text extraction)
 */
export async function parseManuscript(rawText: string): Promise<ParseResult> {
  // Validate input
  if (!rawText || rawText.trim().length === 0) {
    return {
      references: [],
      citations: [],
      links: [],
      parseStatus: 'FAILED',
      errorMessage: 'Empty text provided',
    };
  }

  // Check which parser version to use
  const useV3 = process.env.USE_PARSER_V3 === 'true';
  const useV2 = process.env.USE_PARSER_V2 === 'true';

  let parserVersion: string;
  let parseFunction: (text: string) => Promise<ParseResult>;

  if (useV3) {
    parserVersion = 'V3 (Word-Based + Recovery)';
    parseFunction = parseLLMFastV3;
  } else if (useV2) {
    parserVersion = 'V2 (Boundary Detection)';
    parseFunction = parseLLMFastV2;
  } else {
    parserVersion = 'V1 (Full Text)';
    parseFunction = parseLLMFast;
  }

  // Try FAST LLM parser
  try {
    console.log(`[Parser] Attempting FAST LLM-based parsing (${parserVersion})...`);
    const result = await parseFunction(rawText);
    console.log(`[Parser] Fast LLM parsing succeeded (${parserVersion})`);
    return result;
  } catch (llmError) {
    console.error(`[Parser] Fast LLM parsing failed (${parserVersion}):`, llmError);
    console.log('[Parser] Falling back to regex parser...');

    // Fall back to existing regex parser
    try {
      const result = await parseRegex(rawText);
      console.log('[Parser] Regex parsing succeeded');
      return result;
    } catch (regexError) {
      console.error('[Parser] Regex parsing also failed:', regexError);

      // Both failed - return FAILED status with error
      return {
        references: [],
        citations: [],
        links: [],
        parseStatus: 'FAILED',
        errorMessage: `Parsing failed: ${
          llmError instanceof Error ? llmError.message : 'Unknown error'
        }`,
      };
    }
  }
}

/**
 * Regex-based parser (fallback)
 * This is the original parsing implementation
 */
async function parseRegex(rawText: string): Promise<ParseResult> {
  const result: ParseResult = {
    references: [],
    citations: [],
    links: [],
    parseStatus: 'COMPLETED',
  };

  try {
    // Step 1: Find and extract references section
    const referencesSection = findReferencesSection(rawText);

    if (referencesSection) {
      // Step 2: Extract individual reference entries
      result.references = extractReferences(referencesSection);

      if (result.references.length === 0) {
        console.warn('[Regex Parser] References section found but no entries extracted');
      }
    } else {
      console.warn('[Regex Parser] No references section found in manuscript');
    }

    // Step 3: Extract in-text citations from main text
    result.citations = extractInTextCitations(rawText);

    if (result.citations.length === 0) {
      console.warn('[Regex Parser] No in-text citations found in manuscript');
    }

    // Step 4: Link citations to references
    if (result.references.length > 0 && result.citations.length > 0) {
      result.links = linkCitationsToReferences(result.citations, result.references);
    }

    // Step 5: Determine parse status based on results
    result.parseStatus = determineParseStatus(result);

    // Add metadata about unlinked citations
    const linkedCitationIndices = new Set(result.links.map((link) => link.citationIndex));
    result.citations.forEach((citation, index) => {
      if (!citation.metadata) {
        citation.metadata = {};
      }
      (citation.metadata as any).linkingStatus = linkedCitationIndices.has(index)
        ? 'linked'
        : 'unlinked';
    });

  } catch (error) {
    console.error('[Regex Parser] Error parsing manuscript:', error);
    return {
      references: [],
      citations: [],
      links: [],
      parseStatus: 'FAILED',
      errorMessage: error instanceof Error ? error.message : String(error),
    };
  }

  return result;
}

/**
 * Determine overall parse status based on extraction results
 */
function determineParseStatus(result: ParseResult): ParseStatus {
  const hasReferences = result.references.length > 0;
  const hasCitations = result.citations.length > 0;

  // COMPLETED: Both references and citations extracted successfully
  if (hasReferences && hasCitations) {
    return 'COMPLETED';
  }

  // PARTIAL: Only one of references or citations extracted
  if (hasReferences || hasCitations) {
    return 'PARTIAL';
  }

  // FAILED: Nothing extracted
  return 'FAILED';
}

/**
 * Export types and functions from sub-modules
 */
export type { CitationLink } from './citation-linker';
export {
  findReferencesSection,
  extractReferences,
  parseReferenceEntry,
} from './reference-parser';
export { extractInTextCitations } from './citation-parser';
export { linkCitationsToReferences } from './citation-linker';
