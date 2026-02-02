import { ReferenceEntry } from '@prisma/client';

/**
 * Find the references section in the manuscript text
 */
export function findReferencesSection(text: string): string | null {
  // Case-insensitive regex for common reference section headers
  const headerRegex = /\n\s*(references|bibliography|works cited|literature cited|references cited)\s*\n/i;
  const match = text.match(headerRegex);

  if (!match || match.index === undefined) {
    return null;
  }

  // Extract from header to end (or next major section like Appendix)
  const startPos = match.index + match[0].length;
  const appendixRegex = /\n\s*(appendix|supplementary|acknowledgment)/i;
  const appendixMatch = text.slice(startPos).match(appendixRegex);

  const endPos = appendixMatch && appendixMatch.index !== undefined
    ? startPos + appendixMatch.index
    : text.length;

  return text.slice(startPos, endPos).trim();
}

/**
 * Extract individual reference entries from the references section
 */
export function extractReferences(referencesText: string): Partial<ReferenceEntry>[] {
  if (!referencesText || referencesText.trim().length === 0) {
    return [];
  }

  // Try numbered format first: [1], 1., etc.
  const numberedRegex = /(?:^|\n)(?:\[?\d+\]?\.?)\s+/;
  if (numberedRegex.test(referencesText)) {
    return splitNumberedReferences(referencesText);
  }

  // Try paragraph breaks (hanging indent format)
  const paragraphs = referencesText.split(/\n\n+/);
  if (paragraphs.length > 1) {
    return paragraphs
      .map(p => p.trim())
      .filter(p => p.length > 20) // Filter out very short entries
      .map((rawText, index) => parseReferenceEntry(rawText, index));
  }

  // Fallback: treat entire text as single reference
  return [parseReferenceEntry(referencesText, 0)];
}

/**
 * Split numbered references
 */
function splitNumberedReferences(text: string): Partial<ReferenceEntry>[] {
  const entries: string[] = [];

  // Split on newlines starting with numbers
  const lines = text.split('\n');
  let currentEntry = '';

  for (const line of lines) {
    if (/^\[?\d+\]?\.?\s+/.test(line)) {
      if (currentEntry) {
        entries.push(currentEntry.replace(/^(?:\[?\d+\]?\.?)\s+/, '').trim());
      }
      currentEntry = line;
    } else if (currentEntry) {
      currentEntry += ' ' + line.trim();
    }
  }

  if (currentEntry) {
    entries.push(currentEntry.replace(/^(?:\[?\d+\]?\.?)\s+/, '').trim());
  }

  return entries.map((rawText, index) => parseReferenceEntry(rawText, index));
}

/**
 * Parse individual reference entry into structured fields
 */
export function parseReferenceEntry(rawText: string, index: number): Partial<ReferenceEntry> {
  const result: Partial<ReferenceEntry> = {
    rawText: rawText.trim(),
    metadata: {
      originalIndex: index,
      fieldsMissing: [],
    },
  };

  try {
    // Extract year
    const yearMatch = rawText.match(/\((\d{4})\)|\b(\d{4})\b/);
    if (yearMatch) {
      result.year = parseInt(yearMatch[1] || yearMatch[2]);
    } else {
      (result.metadata as any).fieldsMissing.push('year');
    }

    // Extract DOI
    const doiMatch = rawText.match(/https?:\/\/doi\.org\/([^\s]+)|doi:\s*([^\s]+)/i);
    if (doiMatch) {
      result.doi = doiMatch[1] || doiMatch[2];
    }

    // Extract PMID
    const pmidMatch = rawText.match(/PMID:\s*(\d+)|PubMed:\s*(\d+)/i);
    if (pmidMatch) {
      result.pmid = pmidMatch[1] || pmidMatch[2];
    }

    // Extract URL (non-DOI)
    const urlMatch = rawText.match(/https?:\/\/(?!doi\.org)[^\s]+/);
    if (urlMatch) {
      result.url = urlMatch[0];
    }

    // Extract authors (text before year)
    if (result.year) {
      const yearPattern = `\\(?${result.year}\\)?`;
      const beforeYear = rawText.split(new RegExp(yearPattern))[0];
      if (beforeYear) {
        // Clean up authors
        let authors = beforeYear.trim();
        // Remove leading numbers/brackets
        authors = authors.replace(/^(?:\[?\d+\]?\.?)\s+/, '');
        result.authors = authors;
      }
    } else {
      // Try to extract first segment before any punctuation as authors
      const firstSegment = rawText.split(/[.;]/)[0];
      if (firstSegment && firstSegment.length < 200) {
        result.authors = firstSegment.trim();
      }
    }

    // Extract title (between authors/year and journal)
    // This is heuristic and may need refinement
    if (result.year && result.authors) {
      const afterAuthors = rawText.slice(rawText.indexOf(result.authors) + result.authors.length);
      const yearPattern = `\\(?${result.year}\\)?`;
      const afterYearMatch = afterAuthors.match(new RegExp(yearPattern + '\\s*\\.?\\s*(.+?)(?:\\.|;|,\\s*\\d+)'));
      if (afterYearMatch && afterYearMatch[1]) {
        let title = afterYearMatch[1].trim();
        // Remove quotes
        title = title.replace(/^["']|["']$/g, '');
        result.title = title;
      }
    }

    // Extract volume/issue/pages
    const volumeIssueMatch = rawText.match(/\b(\d+)\((\d+)\)/);
    if (volumeIssueMatch) {
      result.volume = volumeIssueMatch[1];
      result.issue = volumeIssueMatch[2];
    } else {
      const volumeMatch = rawText.match(/vol\.?\s*(\d+)/i);
      if (volumeMatch) {
        result.volume = volumeMatch[1];
      }
    }

    const pagesMatch = rawText.match(/pp?\.\s*(\d+[-–]\d+)|\b(\d+[-–]\d+)\b/);
    if (pagesMatch) {
      result.pages = pagesMatch[1] || pagesMatch[2];
    }

    // Extract journal (heuristic: capitalized words between title and volume)
    // This is the trickiest part and may have low accuracy
    if (result.title && result.volume) {
      const afterTitle = rawText.slice(rawText.indexOf(result.title) + result.title.length);
      const beforeVolume = afterTitle.split(result.volume)[0];
      const journalMatch = beforeVolume.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)/);
      if (journalMatch) {
        result.journal = journalMatch[1].trim();
      }
    }

    // Determine parsing confidence
    const requiredFields = ['authors', 'year', 'title'];
    const hasRequired = requiredFields.every(field => result[field as keyof typeof result]);
    const hasIdentifier = result.doi || result.pmid || result.url;

    if (hasRequired && hasIdentifier) {
      (result.metadata as any).parsingConfidence = 'high';
    } else if (hasRequired || hasIdentifier) {
      (result.metadata as any).parsingConfidence = 'medium';
    } else {
      (result.metadata as any).parsingConfidence = 'low';
    }

    // Track missing fields
    if (!result.authors) (result.metadata as any).fieldsMissing.push('authors');
    if (!result.title) (result.metadata as any).fieldsMissing.push('title');
    if (!result.journal) (result.metadata as any).fieldsMissing.push('journal');
    if (!result.doi && !result.pmid) (result.metadata as any).fieldsMissing.push('doi', 'pmid');

  } catch (error) {
    console.error('Error parsing reference entry:', error);
    (result.metadata as any).parsingConfidence = 'low';
    (result.metadata as any).error = String(error);
  }

  return result;
}
