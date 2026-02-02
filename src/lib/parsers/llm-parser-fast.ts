import { getOpenAIClient, callOpenAIWithRetry } from './openai-client';
import type { ParseResult } from './index';
import type { ReferenceEntry, InTextCitation } from '@prisma/client';
import { z } from 'zod';

const MAX_CHARS = 400_000; // Input limit: 400K characters (~120K tokens)

/**
 * Extract the references section from the manuscript
 * Falls back to last 80K chars if section not found
 */
function extractReferencesSection(rawText: string): string {
  const headingRegex = /(?:\n|^)\s*(references|bibliography|literature cited|works cited)\s*\n/i;
  const m = rawText.match(headingRegex);

  if (!m || m.index == null) {
    // Fallback: use last 80K chars (likely contains references)
    return rawText.slice(Math.max(0, rawText.length - 80_000));
  }

  const start = m.index + m[0].length;
  return rawText.slice(start).trim();
}

/**
 * FAST single-stage LLM parser
 * Does extraction AND linking in ONE API call (much faster than two-stage)
 */
export async function parseLLMFast(rawText: string): Promise<ParseResult> {
  if (rawText.length > MAX_CHARS) {
    throw new Error(
      `Manuscript too large (${rawText.length.toLocaleString()} chars). ` +
      `Maximum supported: ${MAX_CHARS.toLocaleString()} chars.`
    );
  }

  const startTime = Date.now();
  console.log('[Fast LLM Parser] Starting TWO-STAGE parse...');
  console.log('[Fast LLM Parser] Stage 1: Extract references');
  console.log('[Fast LLM Parser] Stage 2: Extract citations for each reference\n');

  try {
    const openai = getOpenAIClient();

    // ========================================
    // STAGE 1: Extract ONLY the references
    // ========================================
    console.log('\n=== STAGE 1: EXTRACT REFERENCES ===');

    // Extract only the references section to prevent hallucination
    const referencesSection = extractReferencesSection(rawText);
    console.log(`References section length: ${referencesSection.length} chars`);

    const stage1Prompt = `Extract ONLY the numbered references from this References/Bibliography section.

OUTPUT FORMAT (strict JSON):
{
  "references": [
    {
      "referenceNumber": 1,
      "authors": "Author names or null",
      "title": "Title or null",
      "journal": "Journal or null",
      "year": 2020,
      "volume": "1",
      "issue": "2",
      "pages": "1-10",
      "doi": "10.xxx/xxx",
      "pmid": "12345",
      "url": "https://...",
      "rawText": "Complete original reference text (required)"
    }
  ]
}

CRITICAL RULES:
1. Extract ONLY numbered references that appear in the text below
2. Do NOT create or invent new references
3. Do NOT add references from your training data or knowledge
4. Only include references that appear verbatim in the text
5. Extract EVERY numbered reference - do not skip any
6. Include the reference number (1, 2, 3, etc.)
7. Use null for missing fields
8. Output ONLY valid JSON
9. The rawText field MUST be an exact copy from the text below

REFERENCES SECTION:
${referencesSection}`;

    console.log(`Calling OpenAI API for references...`);
    const stage1Start = Date.now();

    const stage1Response = await callOpenAIWithRetry(() =>
      openai.chat.completions.create({
        model: 'gpt-5-mini',
        messages: [
          {
            role: 'system',
            content: 'Extract numbered references from the References/Bibliography section. Output only valid JSON.',
          },
          {
            role: 'user',
            content: stage1Prompt,
          },
        ],
        response_format: { type: 'json_object' },
        max_completion_tokens: 32000,
      })
    );

    const stage1Duration = Date.now() - stage1Start;
    console.log(`Stage 1 completed in ${stage1Duration}ms (${(stage1Duration/1000).toFixed(1)}s)`);
    console.log(`Tokens used: ${stage1Response.usage?.total_tokens || 'unknown'}`);

    const stage1Content = stage1Response.choices[0].message.content;
    if (!stage1Content) {
      throw new Error('Stage 1: OpenAI returned empty response');
    }

    console.log(`Response length: ${stage1Content.length} chars`);
    console.log(`Response preview: ${stage1Content.substring(0, 300)}...\n`);

    // Parse Stage 1 results
    let stage1Parsed;
    try {
      stage1Parsed = JSON.parse(stage1Content);
    } catch (jsonError: any) {
      console.error('\n❌ JSON PARSE ERROR:');
      console.error(`Error: ${jsonError.message}`);
      console.error(`\nInvalid JSON at position ${jsonError.message.match(/position (\d+)/)?.[1] || 'unknown'}`);
      console.error(`\nShowing context around error (if position known):`);

      const match = jsonError.message.match(/position (\d+)/);
      if (match) {
        const pos = parseInt(match[1]);
        const start = Math.max(0, pos - 200);
        const end = Math.min(stage1Content.length, pos + 200);
        console.error(`\n...${stage1Content.substring(start, end)}...`);
        console.error(`   ${' '.repeat(Math.min(200, pos - start))}^ ERROR HERE`);
      }

      throw new Error(`Stage 1 JSON parse error: ${jsonError.message}`);
    }

    if (!stage1Parsed.references || !Array.isArray(stage1Parsed.references)) {
      throw new Error('Stage 1: No references array in response');
    }

    // Post-validation: Filter out hallucinated references
    // Only keep references whose rawText actually appears in the references section
    const referencesSectionNorm = referencesSection.replace(/\s+/g, ' ').toLowerCase();
    const unfilteredCount = stage1Parsed.references.length;

    const references = stage1Parsed.references.filter((r: any) => {
      if (!r?.rawText) return false;

      // Normalize the rawText and check if it appears in the references section
      const norm = String(r.rawText).replace(/\s+/g, ' ').toLowerCase();
      const snippet = norm.slice(0, Math.min(norm.length, 80));

      return referencesSectionNorm.includes(snippet);
    });

    if (unfilteredCount !== references.length) {
      console.log(`⚠ Filtered out ${unfilteredCount - references.length} hallucinated references`);
    }
    console.log(`✓ Stage 1: Extracted ${references.length} references (${unfilteredCount} before filtering)\n`);

    // ========================================
    // STAGE 2: Extract citations for each reference
    // ========================================
    console.log('\n=== STAGE 2: EXTRACT CITATIONS ===');

    const stage2Prompt = `For this manuscript, find ALL in-text citations and their claims.

The manuscript has ${references.length} references total (numbered 1-${references.length}).

For EACH in-text citation you find:
1. Extract the citation text (e.g., "[1]", "(Smith 2020)", etc.)
2. Extract 1-2 sentences around it as the claim
3. Determine which reference number it links to

OUTPUT FORMAT (strict JSON):
{
  "citations": [
    {
      "citationText": "[1]",
      "claimSnippet": "1-2 sentences with the citation.",
      "charPosition": 100,
      "paragraph": 0,
      "citationType": "numbered",
      "linkedReferenceNumber": 1
    }
  ]
}

CRITICAL RULES:
1. Find EVERY in-text citation (e.g., [1], [2,3], (Smith 2020))
2. Keep claimSnippet to 1-2 sentences ONLY
3. linkedReferenceNumber should be the reference number (1-${references.length})
4. For multiple citations like [1,2,3], create separate entries
5. Output ONLY valid JSON

MANUSCRIPT:
${rawText}`;

    console.log(`Calling OpenAI API for citations...`);
    const stage2Start = Date.now();

    const stage2Response = await callOpenAIWithRetry(() =>
      openai.chat.completions.create({
        model: 'gpt-5-mini',
        messages: [
          {
            role: 'system',
            content: 'Extract in-text citations with 1-2 sentence claims. Output only valid JSON.',
          },
          {
            role: 'user',
            content: stage2Prompt,
          },
        ],
        response_format: { type: 'json_object' },
        max_completion_tokens: 32000,
      })
    );

    const stage2Duration = Date.now() - stage2Start;
    console.log(`Stage 2 completed in ${stage2Duration}ms (${(stage2Duration/1000).toFixed(1)}s)`);
    console.log(`Tokens used: ${stage2Response.usage?.total_tokens || 'unknown'}`);

    const stage2Content = stage2Response.choices[0].message.content;
    if (!stage2Content) {
      throw new Error('Stage 2: OpenAI returned empty response');
    }

    console.log(`Response length: ${stage2Content.length} chars\n`);

    // Parse Stage 2 results
    let stage2Parsed;
    try {
      stage2Parsed = JSON.parse(stage2Content);
    } catch (jsonError: any) {
      console.error('\n❌ Stage 2 JSON PARSE ERROR:', jsonError.message);
      throw new Error(`Stage 2 JSON parse error: ${jsonError.message}`);
    }

    if (!stage2Parsed.citations || !Array.isArray(stage2Parsed.citations)) {
      throw new Error('Stage 2: No citations array in response');
    }

    const citations = stage2Parsed.citations;
    console.log(`✓ Stage 2: Extracted ${citations.length} citations\n`);

    // ========================================
    // Combine results
    // ========================================
    console.log(`\n=== EXTRACTION RESULTS ===`);
    console.log(`✓ References extracted: ${references.length}`);
    console.log(`✓ Citations extracted: ${citations.length}`);

    if (references.length > 0) {
      console.log(`\nFirst reference:`);
      const firstRef = references[0];
      console.log(`  #${firstRef.referenceNumber}: ${firstRef.authors}`);
      console.log(`  Title: ${firstRef.title}`);
      console.log(`  Year: ${firstRef.year}`);
    }

    if (citations.length > 0) {
      console.log(`\nFirst citation:`);
      const firstCit = citations[0];
      console.log(`  Citation: ${firstCit.citationText}`);
      console.log(`  Links to ref #${firstCit.linkedReferenceNumber}`);
      console.log(`  Claim: ${firstCit.claimSnippet?.substring(0, 80)}...`);
    }

    const duration = Date.now() - startTime;
    console.log(`\n[Fast LLM Parser] ✓ Completed in ${duration}ms (${(duration/1000).toFixed(1)}s)`);
    console.log(`  Stage 1 (refs): ${stage1Duration}ms`);
    console.log(`  Stage 2 (cites): ${stage2Duration}ms`);
    console.log(`=========================\n`);

    // Convert to ParseResult format
    return convertTwoStageToParseResult(references, citations);

  } catch (error) {
    console.error('[Fast LLM Parser] Error:', error);
    throw error;
  }
}

/**
 * Convert fast parser output to ParseResult format
 */
function convertToParseResult(data: any): ParseResult {
  const references: Partial<ReferenceEntry>[] = data.references.map(
    (ref: any, index: number) => ({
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
        parser: 'llm-fast',
        originalIndex: index,
      },
    })
  );

  const citations: Partial<InTextCitation>[] = data.citations.map((cit: any) => ({
    citationText: cit.citationText,
    claimSnippet: cit.claimSnippet,
    location: {
      charPosition: cit.charPosition,
      paragraph: cit.paragraph,
    },
    metadata: {
      parser: 'llm-fast',
      patternMatched: cit.citationType,
      linkingStatus: cit.linkedReferenceIndex !== null ? 'linked' : 'unlinked',
    },
  }));

  // Create links from linkedReferenceIndex
  const links = data.citations
    .map((cit: any, citIndex: number) => {
      if (cit.linkedReferenceIndex !== null && cit.linkedReferenceIndex >= 0) {
        return {
          citationIndex: citIndex,
          referenceIndex: cit.linkedReferenceIndex,
          confidence: 1.0,
        };
      }
      return null;
    })
    .filter((link: any) => link !== null);

  const parseStatus = determineParseStatus(references.length, citations.length);

  return {
    references,
    citations,
    links,
    parseStatus,
  };
}

/**
 * Convert two-stage extraction results to ParseResult format
 */
function convertTwoStageToParseResult(references: any[], citations: any[]): ParseResult {
  // Convert references
  const convertedRefs: Partial<ReferenceEntry>[] = references.map(
    (ref: any, index: number) => ({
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
        parser: 'llm-fast-two-stage',
        originalIndex: index,
        referenceNumber: ref.referenceNumber,
      },
    })
  );

  // Convert citations
  const convertedCits: Partial<InTextCitation>[] = citations.map((cit: any) => ({
    citationText: cit.citationText,
    claimSnippet: cit.claimSnippet,
    location: {
      charPosition: cit.charPosition || 0,
      paragraph: cit.paragraph || 0,
    },
    metadata: {
      parser: 'llm-fast-two-stage',
      patternMatched: cit.citationType || 'numbered',
      linkedReferenceNumber: cit.linkedReferenceNumber,
    },
  }));

  // Create links: map linkedReferenceNumber to array index
  const links = citations
    .map((cit: any, citIndex: number) => {
      if (cit.linkedReferenceNumber) {
        // Find the reference with this number
        const refIndex = references.findIndex(
          (ref) => ref.referenceNumber === cit.linkedReferenceNumber
        );

        if (refIndex >= 0) {
          return {
            citationIndex: citIndex,
            referenceIndex: refIndex,
            confidence: 1.0,
          };
        }
      }
      return null;
    })
    .filter((link: any) => link !== null);

  // Mark citations as linked/unlinked
  const linkedCitIndices = new Set(links.map((l) => l.citationIndex));
  convertedCits.forEach((cit, index) => {
    if (cit.metadata) {
      (cit.metadata as any).linkingStatus = linkedCitIndices.has(index)
        ? 'linked'
        : 'unlinked';
    }
  });

  const parseStatus = determineParseStatus(convertedRefs.length, convertedCits.length);

  return {
    references: convertedRefs,
    citations: convertedCits,
    links,
    parseStatus,
  };
}

function determineParseStatus(
  refCount: number,
  citCount: number
): 'COMPLETED' | 'PARTIAL' | 'FAILED' {
  if (refCount > 0 && citCount > 0) return 'COMPLETED';
  if (refCount > 0 || citCount > 0) return 'PARTIAL';
  return 'FAILED';
}
