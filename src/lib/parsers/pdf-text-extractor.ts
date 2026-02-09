/**
 * PDF Text Extraction Wrapper
 *
 * Wrapper around pdf-parse library with error handling,
 * text cleanup, and timeout protection.
 */

import { PDFParse } from 'pdf-parse';

const PDF_PARSE_TIMEOUT = 30000; // 30 seconds

interface PDFExtractionResult {
  text: string;
  numpages: number;
  info?: any;
  metadata?: any;
}

/**
 * Extract text from PDF buffer with timeout protection
 */
async function extractWithTimeout(
  buffer: Buffer,
  timeoutMs: number
): Promise<PDFExtractionResult> {
  return new Promise((resolve, reject) => {
    const timeoutId = setTimeout(() => {
      reject(new Error(`PDF extraction timeout after ${timeoutMs}ms`));
    }, timeoutMs);

    const parser = new PDFParse({ data: buffer });

    parser
      .getText()
      .then(result => {
        clearTimeout(timeoutId);
        resolve({
          text: result.text,
          numpages: result.total,
          info: undefined,
          metadata: undefined,
        });
      })
      .catch(error => {
        clearTimeout(timeoutId);
        reject(error);
      });
  });
}

/**
 * Clean up extracted text
 * - Remove excessive whitespace
 * - Fix encoding issues
 * - Remove page headers/footers patterns
 */
function cleanupText(text: string): string {
  if (!text) return '';

  let cleaned = text;

  // Replace multiple spaces with single space
  cleaned = cleaned.replace(/ {2,}/g, ' ');

  // Replace multiple newlines with double newline (paragraph break)
  cleaned = cleaned.replace(/\n{3,}/g, '\n\n');

  // Remove common header/footer patterns (page numbers, etc.)
  cleaned = cleaned.replace(/^\d+\s*$/gm, ''); // Lines with just numbers
  cleaned = cleaned.replace(/^Page \d+ of \d+$/gim, ''); // "Page X of Y"

  // Fix common encoding issues
  cleaned = cleaned.replace(/�/g, ''); // Remove replacement characters

  // Normalize quotes
  cleaned = cleaned.replace(/['']/g, "'");
  cleaned = cleaned.replace(/[""]/g, '"');

  // Trim each line and remove empty lines at start/end
  cleaned = cleaned
    .split('\n')
    .map(line => line.trim())
    .join('\n');

  // Remove leading/trailing whitespace
  cleaned = cleaned.trim();

  return cleaned;
}

/**
 * Extract text from PDF buffer
 *
 * @param buffer - PDF file as Buffer
 * @returns Extracted and cleaned text, or null if extraction fails
 */
export async function extractTextFromPDF(buffer: Buffer): Promise<string | null> {
  try {
    if (!buffer || buffer.length === 0) {
      console.error('Empty PDF buffer provided');
      return null;
    }

    // Check if buffer looks like a PDF (should start with %PDF)
    const header = buffer.slice(0, 5).toString();
    if (!header.startsWith('%PDF')) {
      console.error('Buffer does not appear to be a PDF file');
      return null;
    }

    console.log(`Extracting text from PDF (${buffer.length} bytes)...`);

    // Extract text with timeout protection
    const data = await extractWithTimeout(buffer, PDF_PARSE_TIMEOUT);

    if (!data.text) {
      console.log('PDF extraction returned no text');
      return null;
    }

    // Clean up the text
    const cleanedText = cleanupText(data.text);

    if (!cleanedText) {
      console.log('PDF text is empty after cleanup');
      return null;
    }

    console.log(
      `Successfully extracted ${cleanedText.length} characters from ${data.numpages} pages`
    );

    return cleanedText;
  } catch (error) {
    if (error instanceof Error) {
      if (error.message.includes('timeout')) {
        console.error('PDF extraction timeout - file may be too large or complex');
      } else if (error.message.includes('Invalid PDF')) {
        console.error('Invalid or corrupted PDF file');
      } else {
        console.error('Error extracting text from PDF:', error.message);
      }
    } else {
      console.error('Unknown error extracting text from PDF:', error);
    }
    return null;
  }
}

/**
 * Extract text with additional metadata
 *
 * @param buffer - PDF file as Buffer
 * @returns Extraction result with text and metadata
 */
export async function extractTextWithMetadata(buffer: Buffer): Promise<{
  text: string;
  pages: number;
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string;
} | null> {
  try {
    if (!buffer || buffer.length === 0) {
      return null;
    }

    const data = await extractWithTimeout(buffer, PDF_PARSE_TIMEOUT);

    if (!data.text) {
      return null;
    }

    const cleanedText = cleanupText(data.text);

    if (!cleanedText) {
      return null;
    }

    return {
      text: cleanedText,
      pages: data.numpages,
      title: data.info?.Title,
      author: data.info?.Author,
      subject: data.info?.Subject,
      keywords: data.info?.Keywords,
    };
  } catch (error) {
    console.error('Error extracting PDF with metadata:', error);
    return null;
  }
}

/**
 * Check if a buffer is a valid PDF without extracting text
 *
 * @param buffer - Buffer to check
 * @returns true if buffer appears to be a valid PDF
 */
export function isValidPDF(buffer: Buffer): boolean {
  try {
    if (!buffer || buffer.length < 5) {
      return false;
    }

    const header = buffer.slice(0, 5).toString();
    return header.startsWith('%PDF');
  } catch {
    return false;
  }
}
