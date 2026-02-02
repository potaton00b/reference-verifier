import { ReferenceEntry, InTextCitation, ParseStatus } from '@prisma/client';
import { findReferencesSection, extractReferences } from './reference-parser';
import { extractInTextCitations } from './citation-parser';
import { linkCitationsToReferences, CitationLink } from './citation-linker';

export interface ParseResult {
  references: Partial<ReferenceEntry>[];
  citations: Partial<InTextCitation>[];
  links: CitationLink[];
  parseStatus: ParseStatus;
  errorMessage?: string;
}

/**
 * Main parsing orchestrator
 * Extracts references, citations, and links from manuscript text
 */
export async function parseManuscript(rawText: string): Promise<ParseResult> {
  const result: ParseResult = {
    references: [],
    citations: [],
    links: [],
    parseStatus: 'COMPLETED',
  };

  try {
    // Validate input
    if (!rawText || rawText.trim().length === 0) {
      return {
        ...result,
        parseStatus: 'FAILED',
        errorMessage: 'Empty text provided',
      };
    }

    // Step 1: Find and extract references section
    const referencesSection = findReferencesSection(rawText);

    if (referencesSection) {
      // Step 2: Extract individual reference entries
      result.references = extractReferences(referencesSection);

      if (result.references.length === 0) {
        console.warn('References section found but no entries extracted');
      }
    } else {
      console.warn('No references section found in manuscript');
    }

    // Step 3: Extract in-text citations from main text
    result.citations = extractInTextCitations(rawText);

    if (result.citations.length === 0) {
      console.warn('No in-text citations found in manuscript');
    }

    // Step 4: Link citations to references
    if (result.references.length > 0 && result.citations.length > 0) {
      result.links = linkCitationsToReferences(result.citations, result.references);
    }

    // Step 5: Determine parse status based on results
    result.parseStatus = determineParseStatus(result);

    // Add metadata about unlinked citations
    const unlinkedCount = result.citations.length - result.links.length;
    if (unlinkedCount > 0) {
      // Mark unlinked citations in metadata
      const linkedCitationIndices = new Set(result.links.map(link => link.citationIndex));
      result.citations.forEach((citation, index) => {
        if (!linkedCitationIndices.has(index)) {
          if (!citation.metadata) {
            citation.metadata = {};
          }
          (citation.metadata as any).linkingStatus = 'unlinked';
        } else {
          if (!citation.metadata) {
            citation.metadata = {};
          }
          (citation.metadata as any).linkingStatus = 'linked';
        }
      });
    }

  } catch (error) {
    console.error('Error parsing manuscript:', error);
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
