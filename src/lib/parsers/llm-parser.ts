import { getOpenAIClient, callOpenAIWithRetry } from './openai-client';
import {
  ExtractionResultSchema,
  LinkingResultSchema,
  type ExtractionResult,
  type LinkingResult,
} from './schemas';
import type { ParseResult } from './index';
import type { ReferenceEntry, InTextCitation } from '@prisma/client';

const MAX_CHARS = 400_000; // ~120K tokens for GPT-4o models

/**
 * Parse manuscript using LLM (two-stage: extract, then link)
 * @param rawText - The manuscript text to parse
 * @returns ParseResult with references, citations, and links
 * @throws Error if manuscript is too large or API fails
 */
export async function parseLLM(rawText: string): Promise<ParseResult> {
  // Validate input size
  if (rawText.length > MAX_CHARS) {
    throw new Error(
      `Manuscript too large (${rawText.length.toLocaleString()} chars). ` +
      `Maximum supported: ${MAX_CHARS.toLocaleString()} chars. ` +
      `Please shorten your manuscript.`
    );
  }

  const startTime = Date.now();

  try {
    // Stage 1: Extract references and citations
    console.log('[LLM Parser] Stage 1: Extracting references and citations...');
    const stage1Start = Date.now();
    const extractionResult = await extractWithLLM(rawText);
    const stage1Duration = Date.now() - stage1Start;
    console.log(`[LLM Parser] Stage 1 completed in ${stage1Duration}ms`);

    // Stage 2: Link citations to references
    console.log('[LLM Parser] Stage 2: Linking citations to references...');
    const stage2Start = Date.now();
    const linkingResult = await linkWithLLM(
      extractionResult.citations,
      extractionResult.references
    );
    const stage2Duration = Date.now() - stage2Start;
    console.log(`[LLM Parser] Stage 2 completed in ${stage2Duration}ms`);

    // Convert to ParseResult format
    const parseResult = convertToParseResult(extractionResult, linkingResult);

    const duration = Date.now() - startTime;
    console.log(`[LLM Parser] Total time: ${duration}ms (Stage 1: ${stage1Duration}ms, Stage 2: ${stage2Duration}ms)`);

    return parseResult;

  } catch (error) {
    console.error('[LLM Parser] Error:', error);
    throw error;
  }
}

/**
 * Stage 1: Extract references and citations using LLM
 */
async function extractWithLLM(text: string): Promise<ExtractionResult> {
  const openai = getOpenAIClient();

  const prompt = `You are an expert academic manuscript parser. Extract ALL reference entries and in-text citations from the provided manuscript text.

## Task 1: Reference Extraction

Find the References/Bibliography section and extract each reference entry with these fields:
- authors: Author names as they appear (string or null)
- title: Article/book title (string or null)
- journal: Journal or publication name (string or null)
- year: Publication year (integer or null)
- volume: Volume number (string or null)
- issue: Issue number (string or null)
- pages: Page range like "123-145" (string or null)
- doi: DOI identifier without https://doi.org/ prefix (string or null)
- pmid: PubMed ID (string or null)
- url: Full URL if present (string or null)
- rawText: The complete original reference text exactly as it appears (required string)

## Task 2: Citation Extraction

Find ALL in-text citations in the main text (exclude the References section). For each:
- citationText: The exact citation as it appears (e.g., "[1]", "(Smith 2020)", "¹")
- claimSnippet: The surrounding sentence(s) making the claim (1-3 sentences of context)
- charPosition: Character position in the text where citation appears (integer)
- paragraph: Paragraph number, 0-indexed (integer)
- citationType: One of "numbered", "author-year", or "superscript"

## Output Format (strict JSON):

{
  "references": [
    {
      "authors": "Smith J, Jones M",
      "title": "Sample Article Title",
      "journal": "Nature",
      "year": 2020,
      "volume": "583",
      "issue": "7818",
      "pages": "123-145",
      "doi": "10.1038/example",
      "pmid": "12345678",
      "url": "https://example.com/paper",
      "rawText": "Smith J, Jones M (2020). Sample Article Title. Nature 583(7818):123-145. doi:10.1038/example"
    }
  ],
  "citations": [
    {
      "citationText": "[1]",
      "claimSnippet": "Recent studies have shown significant results in this area [1].",
      "charPosition": 542,
      "paragraph": 2,
      "citationType": "numbered"
    }
  ]
}

## Important Instructions:
- Extract EVERY reference and citation, do not skip any
- Preserve exact formatting of citation text
- For missing fields, use null (not empty strings)
- Extract year as integer, not string
- Include full context for claims (1-3 sentences)
- For numbered citations like [1,2,3] or [1-5], create separate entries for each number
- Do not hallucinate or infer information not present in the text
- Ensure all JSON is valid and matches the schema exactly

MANUSCRIPT TEXT:
${text}`;

  const response = await callOpenAIWithRetry(() =>
    openai.chat.completions.create({
      model: 'gpt-4o-mini', // Using GPT-4o-mini as GPT-5 is not yet released
      messages: [
        {
          role: 'system',
          content: 'You are an expert manuscript parser. Output only valid JSON.',
        },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0, // Deterministic output
    })
  );

  const content = response.choices[0].message.content;
  if (!content) {
    throw new Error('OpenAI returned empty response');
  }

  // Parse and validate JSON
  const parsed = JSON.parse(content);
  const validated = ExtractionResultSchema.parse(parsed);

  console.log(
    `[LLM Parser] Extracted ${validated.references.length} references, ` +
    `${validated.citations.length} citations`
  );

  return validated;
}

/**
 * Stage 2: Link citations to references using LLM
 */
async function linkWithLLM(
  citations: ExtractionResult['citations'],
  references: ExtractionResult['references']
): Promise<LinkingResult> {
  if (citations.length === 0 || references.length === 0) {
    return { links: [] };
  }

  const openai = getOpenAIClient();

  const prompt = `You are linking in-text citations to their corresponding reference entries.

CITATIONS:
${JSON.stringify(citations, null, 2)}

REFERENCES:
${JSON.stringify(references, null, 2)}

For each citation, find the matching reference and return links in this exact JSON format:

{
  "links": [
    {
      "citationIndex": 0,
      "referenceIndex": 0,
      "confidence": 1.0,
      "matchReason": "Direct numbered citation [1] matches reference position 1"
    }
  ]
}

Matching rules:
- For numbered citations (e.g., "[1]"): Match to reference at position (number - 1)
  - Confidence: 1.0 if number is within reference array bounds, 0.5 if out of bounds
- For author-year citations (e.g., "(Smith 2020)"): Match author last name + year
  - Confidence: 1.0 (exact author+year), 0.9 (et al. match), 0.7 (partial author), 0.5 (year only)
- For superscript (e.g., "¹"): Same as numbered
- If no match found, omit that citation from the links array
- Return links in order by citationIndex

Output only the JSON object with a "links" array. Do not add any other text.`;

  const response = await callOpenAIWithRetry(() =>
    openai.chat.completions.create({
      model: 'gpt-4o-mini',
      messages: [
        {
          role: 'system',
          content: 'You are a citation linking expert. Output only valid JSON.',
        },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
      temperature: 0,
    })
  );

  const content = response.choices[0].message.content;
  if (!content) {
    throw new Error('OpenAI returned empty response for linking');
  }

  const parsed = JSON.parse(content);
  const validated = LinkingResultSchema.parse(parsed);

  console.log(`[LLM Parser] Created ${validated.links.length} citation links`);

  return validated;
}

/**
 * Convert LLM extraction results to ParseResult format
 */
function convertToParseResult(
  extraction: ExtractionResult,
  linking: LinkingResult
): ParseResult {
  const references: Partial<ReferenceEntry>[] = extraction.references.map(
    (ref, index) => ({
      authors: ref.authors,
      title: ref.title,
      journal: ref.journal,
      year: ref.year,
      volume: ref.volume,
      issue: ref.issue,
      pages: ref.pages,
      doi: ref.doi,
      pmid: ref.pmid,
      url: ref.url,
      rawText: ref.rawText,
      metadata: {
        parser: 'llm',
        originalIndex: index,
        fieldsMissing: Object.entries(ref)
          .filter(([key, val]) => val === null && key !== 'rawText')
          .map(([key]) => key),
      },
    })
  );

  const citations: Partial<InTextCitation>[] = extraction.citations.map((cit) => ({
    citationText: cit.citationText,
    claimSnippet: cit.claimSnippet,
    location: {
      charPosition: cit.charPosition,
      paragraph: cit.paragraph,
    },
    metadata: {
      parser: 'llm',
      patternMatched: cit.citationType,
      claimExtraction: 'llm',
    },
  }));

  const links = linking.links.map((link) => ({
    citationIndex: link.citationIndex,
    referenceIndex: link.referenceIndex,
    confidence: link.confidence,
  }));

  // Mark linked/unlinked citations
  const linkedIndices = new Set(links.map((l) => l.citationIndex));
  citations.forEach((cit, index) => {
    if (cit.metadata) {
      (cit.metadata as any).linkingStatus = linkedIndices.has(index)
        ? 'linked'
        : 'unlinked';
    }
  });

  // Determine parse status
  const parseStatus = determineParseStatus(references.length, citations.length);

  return {
    references,
    citations,
    links,
    parseStatus,
  };
}

/**
 * Determine parse status based on extraction results
 */
function determineParseStatus(
  refCount: number,
  citCount: number
): 'COMPLETED' | 'PARTIAL' | 'FAILED' {
  if (refCount > 0 && citCount > 0) return 'COMPLETED';
  if (refCount > 0 || citCount > 0) return 'PARTIAL';
  return 'FAILED';
}
