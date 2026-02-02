import { ReferenceEntry, InTextCitation } from '@prisma/client';

export interface CitationLink {
  citationIndex: number; // Index in citations array
  referenceIndex: number; // Index in references array
  confidence: number; // 0.0 - 1.0
}

/**
 * Link in-text citations to reference entries
 */
export function linkCitationsToReferences(
  citations: Partial<InTextCitation>[],
  references: Partial<ReferenceEntry>[]
): CitationLink[] {
  const links: CitationLink[] = [];

  for (let citIndex = 0; citIndex < citations.length; citIndex++) {
    const citation = citations[citIndex];
    const link = findMatchingReference(citation, references, citIndex);

    if (link) {
      links.push(link);
    }
  }

  return links;
}

/**
 * Find matching reference for a citation
 */
function findMatchingReference(
  citation: Partial<InTextCitation>,
  references: Partial<ReferenceEntry>[],
  citationIndex: number
): CitationLink | null {
  const patternType = (citation.metadata as any)?.patternMatched;

  if (patternType === 'numbered' || patternType === 'superscript') {
    return linkNumberedCitation(citation, references, citationIndex);
  } else if (patternType === 'author-year') {
    return linkAuthorYearCitation(citation, references, citationIndex);
  }

  return null;
}

/**
 * Link numbered/superscript citation to reference by index
 */
function linkNumberedCitation(
  citation: Partial<InTextCitation>,
  references: Partial<ReferenceEntry>[],
  citationIndex: number
): CitationLink | null {
  // Extract number from citation text [1] or (1)
  const numberMatch = citation.citationText?.match(/\d+/);
  if (!numberMatch) {
    return null;
  }

  const refNumber = parseInt(numberMatch[0]);
  const refIndex = refNumber - 1; // Convert 1-indexed to 0-indexed

  // Check if index is in range
  if (refIndex >= 0 && refIndex < references.length) {
    return {
      citationIndex,
      referenceIndex: refIndex,
      confidence: 1.0, // High confidence for direct number match
    };
  } else {
    // Out of range - still create link but with low confidence
    // This might happen if references are incomplete
    return {
      citationIndex,
      referenceIndex: Math.min(refIndex, references.length - 1),
      confidence: 0.5,
    };
  }
}

/**
 * Link author-year citation to reference by matching author and year
 */
function linkAuthorYearCitation(
  citation: Partial<InTextCitation>,
  references: Partial<ReferenceEntry>[],
  citationIndex: number
): CitationLink | null {
  if (!citation.citationText) {
    return null;
  }

  // Extract author and year from citation text: (Smith 2020) or (Smith et al., 2020)
  const parsed = parseAuthorYearCitation(citation.citationText);
  if (!parsed) {
    return null;
  }

  const { author, year, hasEtAl } = parsed;

  // Find matching reference
  let bestMatch: { index: number; confidence: number } | null = null;

  for (let refIndex = 0; refIndex < references.length; refIndex++) {
    const ref = references[refIndex];

    // Match year (required)
    if (!ref.year || ref.year !== year) {
      continue;
    }

    // Match author
    const authorMatch = matchAuthor(author, ref.authors, hasEtAl);
    if (authorMatch > 0) {
      const confidence = calculateAuthorYearConfidence(authorMatch, true);

      if (!bestMatch || confidence > bestMatch.confidence) {
        bestMatch = { index: refIndex, confidence };
      }
    }
  }

  if (bestMatch) {
    return {
      citationIndex,
      referenceIndex: bestMatch.index,
      confidence: bestMatch.confidence,
    };
  }

  return null;
}

/**
 * Parse author-year citation text
 */
function parseAuthorYearCitation(citationText: string): {
  author: string;
  year: number;
  hasEtAl: boolean;
} | null {
  // Remove parentheses
  const inner = citationText.replace(/[()]/g, '').trim();

  // Extract year
  const yearMatch = inner.match(/\b(\d{4})[a-z]?\b/);
  if (!yearMatch) {
    return null;
  }

  const year = parseInt(yearMatch[1]);

  // Extract author (everything before year, excluding "et al." and commas)
  const beforeYear = inner.split(yearMatch[0])[0].trim();
  const hasEtAl = /et al\.?/i.test(beforeYear);

  // Clean author name
  let author = beforeYear
    .replace(/et al\.?/i, '')
    .replace(/,/g, '')
    .trim();

  // Handle multiple authors separated by "and" or "&"
  if (/\sand\s|&/.test(author)) {
    author = author.split(/\sand\s|&/)[0].trim();
  }

  return { author, year, hasEtAl };
}

/**
 * Match author name against reference authors field
 * Returns match score: 0 (no match), 0.5 (partial), 1.0 (exact)
 */
function matchAuthor(
  citationAuthor: string,
  refAuthors: string | null | undefined,
  hasEtAl: boolean
): number {
  if (!refAuthors) {
    return 0;
  }

  const normalizedCitation = citationAuthor.toLowerCase().trim();
  const normalizedRef = refAuthors.toLowerCase();

  // Exact match (case-insensitive)
  if (normalizedRef.includes(normalizedCitation)) {
    return 1.0;
  }

  // For "et al." citations, only match first author
  if (hasEtAl) {
    // Extract first author from reference (before first comma or "and")
    const firstAuthor = normalizedRef.split(/,|\sand\s|&/)[0].trim();

    // Check if first author's last name matches
    const lastNameMatch = firstAuthor.includes(normalizedCitation) ||
                          normalizedCitation.includes(firstAuthor);

    if (lastNameMatch) {
      return 0.9; // High confidence for first author match with et al.
    }
  }

  // Partial match: citation author is substring of ref authors
  if (normalizedRef.includes(normalizedCitation)) {
    return 0.7;
  }

  // Check for last name only match
  const citationWords = normalizedCitation.split(/\s+/);
  const lastWord = citationWords[citationWords.length - 1];

  if (lastWord.length > 2 && normalizedRef.includes(lastWord)) {
    return 0.6;
  }

  return 0;
}

/**
 * Calculate confidence score for author-year match
 */
function calculateAuthorYearConfidence(authorMatchScore: number, yearMatches: boolean): number {
  if (!yearMatches) {
    return 0;
  }

  // Year match is required, author match determines final confidence
  if (authorMatchScore >= 1.0) {
    return 0.9; // Exact author + year match
  } else if (authorMatchScore >= 0.7) {
    return 0.7; // Partial author + year match
  } else if (authorMatchScore >= 0.5) {
    return 0.5; // Weak author + year match
  } else {
    return 0; // No match
  }
}
