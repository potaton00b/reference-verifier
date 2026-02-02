import { InTextCitation } from '@prisma/client';

/**
 * Extract in-text citations from manuscript text
 */
export function extractInTextCitations(text: string): Partial<InTextCitation>[] {
  const citations: Partial<InTextCitation>[] = [];

  // Remove the references section to avoid false matches
  const referencesStart = text.search(/\n\s*(references|bibliography|works cited|literature cited|references cited)\s*\n/i);
  const mainText = referencesStart > 0 ? text.slice(0, referencesStart) : text;

  // Pattern 1: Numbered citations [1], [2], [1,2,3], [1-5]
  const numberedRegex = /\[(\d+(?:\s*,\s*\d+)*(?:\s*[-–]\s*\d+)?)\]/g;
  extractNumberedCitations(mainText, numberedRegex, citations);

  // Pattern 2: Superscript citations ¹²³
  const superscriptRegex = /[\u00B9\u00B2\u00B3\u2074-\u2079\u2070]+/g;
  extractSuperscriptCitations(mainText, superscriptRegex, citations);

  // Pattern 3: Author-year citations (Smith 2020), (Smith et al., 2020), (Smith 2020; Jones 2021)
  const authorYearRegex = /\(([A-Z][a-zA-Z']+(?:\s+et al\.)?(?:\s*,?\s*\d{4}[a-z]?)?(?:\s*;\s*[A-Z][a-zA-Z']+(?:\s+et al\.)?(?:\s*,?\s*\d{4}[a-z]?)?)*)\)/g;
  extractAuthorYearCitations(mainText, authorYearRegex, citations);

  return citations;
}

/**
 * Extract numbered citations [1], [2], [1,2,3], [1-5]
 */
function extractNumberedCitations(
  text: string,
  regex: RegExp,
  citations: Partial<InTextCitation>[]
): void {
  let match;

  while ((match = regex.exec(text)) !== null) {
    const citationText = match[0]; // Full match including brackets
    const charPosition = match.index;

    // Extract claim snippet
    const claimSnippet = extractClaimSnippet(text, charPosition, citationText.length);

    // Calculate paragraph number
    const paragraph = calculateParagraphNumber(text, charPosition);

    // Parse individual citation numbers (handle ranges and lists)
    const numbers = parseCitationNumbers(match[1]);

    for (const number of numbers) {
      citations.push({
        citationText: `[${number}]`,
        claimSnippet,
        location: {
          charPosition,
          paragraph,
        },
        metadata: {
          patternMatched: 'numbered',
          claimExtraction: claimSnippet.length > 300 ? 'context' : 'sentence',
          originalText: citationText,
        },
      });
    }
  }
}

/**
 * Extract superscript citations ¹²³
 */
function extractSuperscriptCitations(
  text: string,
  regex: RegExp,
  citations: Partial<InTextCitation>[]
): void {
  let match;

  while ((match = regex.exec(text)) !== null) {
    const citationText = match[0];
    const charPosition = match.index;

    // Convert superscript to numbers
    const numbers = convertSuperscriptToNumbers(citationText);

    const claimSnippet = extractClaimSnippet(text, charPosition, citationText.length);
    const paragraph = calculateParagraphNumber(text, charPosition);

    for (const number of numbers) {
      citations.push({
        citationText: `[${number}]`, // Normalize to bracket format
        claimSnippet,
        location: {
          charPosition,
          paragraph,
        },
        metadata: {
          patternMatched: 'superscript',
          claimExtraction: claimSnippet.length > 300 ? 'context' : 'sentence',
          originalText: citationText,
        },
      });
    }
  }
}

/**
 * Extract author-year citations (Smith 2020), (Smith et al., 2020)
 */
function extractAuthorYearCitations(
  text: string,
  regex: RegExp,
  citations: Partial<InTextCitation>[]
): void {
  let match;

  while ((match = regex.exec(text)) !== null) {
    const fullMatch = match[0]; // Full match with parentheses
    const innerText = match[1]; // Content inside parentheses
    const charPosition = match.index;

    // Split on semicolons for multiple citations
    const individualCitations = innerText.split(/\s*;\s*/);

    const claimSnippet = extractClaimSnippet(text, charPosition, fullMatch.length);
    const paragraph = calculateParagraphNumber(text, charPosition);

    for (const citText of individualCitations) {
      // Skip if it doesn't look like a citation (too long, no year pattern)
      if (citText.length > 50 || !/\d{4}/.test(citText)) {
        continue;
      }

      citations.push({
        citationText: `(${citText.trim()})`,
        claimSnippet,
        location: {
          charPosition,
          paragraph,
        },
        metadata: {
          patternMatched: 'author-year',
          claimExtraction: claimSnippet.length > 300 ? 'context' : 'sentence',
          originalText: fullMatch,
        },
      });
    }
  }
}

/**
 * Extract claim snippet around citation (±300 chars or surrounding sentence)
 */
function extractClaimSnippet(text: string, position: number, citationLength: number): string {
  // Try to extract the sentence containing the citation
  const beforeCitation = text.slice(0, position);
  const afterCitation = text.slice(position + citationLength);

  // Find sentence boundaries (. ! ? followed by space/newline)
  const sentenceEndRegex = /[.!?][\s\n]/g;

  // Find start of current sentence
  let sentenceStart = 0;
  let match;
  while ((match = sentenceEndRegex.exec(beforeCitation)) !== null) {
    sentenceStart = match.index + match[0].length;
  }

  // Find end of current sentence
  const endMatch = sentenceEndRegex.exec(afterCitation);
  const sentenceEnd = endMatch ? position + citationLength + endMatch.index + 1 : text.length;

  let snippet = text.slice(sentenceStart, sentenceEnd).trim();

  // If sentence is too short, include adjacent sentences
  if (snippet.length < 100) {
    // Go back one more sentence
    const beforeStart = text.slice(0, sentenceStart);
    const prevSentences = beforeStart.match(/[^.!?]*[.!?][\s\n][^.!?]*$/);
    if (prevSentences) {
      sentenceStart = beforeStart.length - prevSentences[0].length;
    }

    // Go forward one more sentence
    const afterEnd = text.slice(sentenceEnd);
    const nextSentenceMatch = afterEnd.match(/[^.!?]*[.!?][\s\n]/);
    if (nextSentenceMatch) {
      snippet = text.slice(sentenceStart, sentenceEnd + nextSentenceMatch[0].length).trim();
    } else {
      snippet = text.slice(sentenceStart, sentenceEnd).trim();
    }
  }

  // Fallback: Extract ±300 characters if sentence extraction failed
  if (snippet.length < 50) {
    const start = Math.max(0, position - 300);
    const end = Math.min(text.length, position + citationLength + 300);
    snippet = text.slice(start, end).trim();

    // Add ellipsis if truncated
    if (start > 0) snippet = '...' + snippet;
    if (end < text.length) snippet = snippet + '...';
  }

  return snippet;
}

/**
 * Calculate paragraph number for a given position
 */
function calculateParagraphNumber(text: string, position: number): number {
  const beforeText = text.slice(0, position);
  const paragraphs = beforeText.split(/\n\n+/);
  return paragraphs.length - 1; // 0-indexed
}

/**
 * Parse citation numbers from string like "1", "1,2,3", "1-5"
 */
function parseCitationNumbers(text: string): number[] {
  const numbers: number[] = [];

  // Split on commas
  const parts = text.split(/\s*,\s*/);

  for (const part of parts) {
    // Check for range (1-5)
    const rangeMatch = part.match(/(\d+)\s*[-–]\s*(\d+)/);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1]);
      const end = parseInt(rangeMatch[2]);
      for (let i = start; i <= end; i++) {
        numbers.push(i);
      }
    } else {
      // Single number
      const num = parseInt(part.trim());
      if (!isNaN(num)) {
        numbers.push(num);
      }
    }
  }

  return numbers;
}

/**
 * Convert superscript Unicode characters to numbers
 */
function convertSuperscriptToNumbers(text: string): number[] {
  const superscriptMap: { [key: string]: string } = {
    '\u00B9': '1',
    '\u00B2': '2',
    '\u00B3': '3',
    '\u2074': '4',
    '\u2075': '5',
    '\u2076': '6',
    '\u2077': '7',
    '\u2078': '8',
    '\u2079': '9',
    '\u2070': '0',
  };

  let normalText = '';
  for (const char of text) {
    normalText += superscriptMap[char] || char;
  }

  // Parse the resulting number(s)
  const numbers: number[] = [];
  let currentNum = '';

  for (const char of normalText) {
    if (/\d/.test(char)) {
      currentNum += char;
    } else if (currentNum) {
      numbers.push(parseInt(currentNum));
      currentNum = '';
    }
  }

  if (currentNum) {
    numbers.push(parseInt(currentNum));
  }

  return numbers;
}
