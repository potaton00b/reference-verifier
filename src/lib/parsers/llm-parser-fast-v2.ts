import { getOpenAIClient, callOpenAIWithRetry } from './openai-client';
import type { ParseResult } from './index';
import type { ReferenceEntry, InTextCitation } from '@prisma/client';

const MAX_CHARS = 400_000; // Input limit: 400K characters (~120K tokens)

/**
 * Extract the references section from the manuscript
 * Falls back to last 80K chars if section not found
 */
function extractReferencesSection(rawText: string): string {
  console.log('[extractReferencesSection] Starting reference section extraction...');

  const headingRegex = /(?:\r?\n|^)\s*(references?|bibliography|literature cited|works cited)\s*[:\-–—]?\s*(?:\r?\n)/i;;
  const m = rawText.match(headingRegex);

  if (!m || m.index == null) {
    console.log('[extractReferencesSection] ⚠️  No references heading found, using fallback (last 80K chars)');
    const fallback = rawText.slice(Math.max(0, rawText.length - 80_000));
    console.log(`[extractReferencesSection] Fallback section length: ${fallback.length} chars`);
    return fallback;
  }

  const start = m.index + m[0].length;
  const section = rawText.slice(start).trim();
  console.log(`[extractReferencesSection] ✓ Found references section at position ${m.index}`);
  console.log(`[extractReferencesSection] Section length: ${section.length} chars`);
  return section;
}

/**
 * V2 FAST Parser - Boundary Detection Approach
 * Stage 1: GPT returns reference boundaries (positions/snippets) instead of full text
 * Our code: Extract actual text using boundaries
 * Stage 1.5: Same as V1 (convert to JSON + extract citations in parallel)
 */
export async function parseLLMFastV2(rawText: string): Promise<ParseResult> {
  if (rawText.length > MAX_CHARS) {
    throw new Error(
      `Manuscript too large (${rawText.length.toLocaleString()} chars). ` +
      `Maximum supported: ${MAX_CHARS.toLocaleString()} chars.`
    );
  }

  const startTime = Date.now();
  console.log('\n========================================');
  console.log('[Fast LLM Parser V2] Starting BOUNDARY DETECTION parse...');
  console.log('[Fast LLM Parser V2] Stage 1: Detect reference boundaries (FASTER - only positions, not full text)');
  console.log('[Fast LLM Parser V2] Stage 1.5: Convert each reference to JSON + Extract citations (PARALLEL)');
  console.log('========================================\n');

  try {
    const openai = getOpenAIClient();

    // ========================================
    // STAGE 1: Detect reference BOUNDARIES (not full text)
    // ========================================
    console.log('=== STAGE 1: DETECT REFERENCE BOUNDARIES ===');

    const referencesSection = extractReferencesSection(rawText);
    console.log(`[Stage 1] References section extracted: ${referencesSection.length} chars`);

    const stage1Prompt = `TASK: Identify the START and END of each numbered reference. JUST DO IT - DO NOT ASK FOR CONFIRMATION.

      This is an automated system. You MUST proceed immediately without asking questions.

      For each reference, output:
      1. The reference number
      2. The first 40-60 characters of the reference (start snippet)
      3. The last 40-60 characters of the reference (end snippet)

      The snippet lengths don't need to be exactly 50 - anywhere from 40-60 chars is fine. Just extract enough to uniquely identify each reference.

      OUTPUT FORMAT (strict JSON):
      {
        "references": [
          {
            "referenceNumber": 1,
            "startSnippet": "First 40-60 characters of reference 1...",
            "endSnippet": "...last 40-60 characters of reference 1"
          },
          {
            "referenceNumber": 2,
            "startSnippet": "First 40-60 characters of reference 2...",
            "endSnippet": "...last 40-60 characters of reference 2"
          }
        ]
      }

      CRITICAL RULES:
      1. PROCEED IMMEDIATELY - Do NOT ask for confirmation, clarification, or offer options
      2. This is an automated system - it cannot respond to questions
      3. Extract ONLY numbered references that appear in the text below
      4. Do NOT create or invent new references
      5. Extract EVERY numbered reference - do not skip any
      6. If numbering skips (e.g., 1, 2, 5), keep the skip - do NOT fill missing numbers
      7. referenceNumber must match the number shown in the text
      8. Snippets should be 40-60 chars (exact length doesn't matter)
      9. Output ONLY valid JSON - no explanations, no questions
      10. EXTRACT ALL REFERENCES NOW

      REFERENCES SECTION: ${referencesSection}`;

    console.log('[Stage 1] Calling OpenAI API for reference boundaries...');
    const stage1Start = Date.now();

    const stage1Response = await callOpenAIWithRetry(() =>
      openai.chat.completions.create({
        model: 'gpt-5-mini',
        messages: [
          {
            role: 'system',
            content: 'You are an automated reference boundary detector. Extract start/end snippets for ALL references. Do NOT ask questions. Output only valid JSON immediately.',
          },
          {
            role: 'user',
            content: stage1Prompt,
          },
        ],
        response_format: { type: 'json_object' },
        reasoning_effort: 'low',
        max_completion_tokens: 16000, // Much smaller than V1 since we're only returning boundaries
      })
    );

    const stage1Duration = Date.now() - stage1Start;
    console.log(`[Stage 1] ✓ API call completed in ${stage1Duration}ms (${(stage1Duration/1000).toFixed(1)}s)`);
    console.log(`[Stage 1] Tokens used: ${stage1Response.usage?.total_tokens || 'unknown'}`);

    const stage1Content = stage1Response.choices[0].message.content;
    if (!stage1Content) {
      throw new Error('Stage 1: OpenAI returned empty response');
    }

    console.log(`[Stage 1] Response length: ${stage1Content.length} chars`);
    console.log(`[Stage 1] ===== FULL GPT RESPONSE (Stage 1) =====`);
    console.log(stage1Content);
    console.log(`[Stage 1] ===== END GPT RESPONSE =====\n`);

    // Parse boundaries
    let stage1Parsed;
    try {
      stage1Parsed = JSON.parse(stage1Content);
    } catch (jsonError: any) {
      console.error('[Stage 1] ❌ JSON PARSE ERROR:', jsonError.message);
      throw new Error(`Stage 1 JSON parse error: ${jsonError.message}`);
    }

    if (!stage1Parsed.references || !Array.isArray(stage1Parsed.references)) {
      throw new Error('Stage 1: No references array in response');
    }

    console.log(`[Stage 1] ✓ Extracted boundaries for ${stage1Parsed.references.length} references\n`);

    // ========================================
    // Extract actual reference text using boundaries
    // ========================================
    console.log('=== EXTRACTING REFERENCE TEXT FROM BOUNDARIES ===');

    const plainTextRefs = [];
    for (const boundary of stage1Parsed.references) {
      const { referenceNumber, startSnippet, endSnippet } = boundary;

      // Find the reference in the text using start and end snippets
      const startIndex = referencesSection.indexOf(startSnippet);
      if (startIndex === -1) {
        console.log(`[Extract] ⚠️  Ref #${referenceNumber}: Start snippet not found, skipping`);
        continue;
      }

      // Find end snippet after the start
      const endIndex = referencesSection.indexOf(endSnippet, startIndex);
      if (endIndex === -1) {
        console.log(`[Extract] ⚠️  Ref #${referenceNumber}: End snippet not found, skipping`);
        continue;
      }

      // Extract the full reference text
      const rawText = referencesSection.slice(startIndex, endIndex + endSnippet.length).trim();

      plainTextRefs.push({
        referenceNumber,
        rawText,
      });

      console.log(`[Extract] ✓ Ref #${referenceNumber}: Extracted ${rawText.length} chars`);
    }

    console.log(`[Extract] ✓ Extracted ${plainTextRefs.length} references from boundaries\n`);

    // Post-validation: Already validated by successful extraction
    const validatedRefs = plainTextRefs;

    // ========================================
    // STAGE 1.5: Convert each reference to JSON + Extract citations (IN PARALLEL)
    // THIS IS IDENTICAL TO V1 - NO CHANGES
    // ========================================
    console.log('=== STAGE 1.5: CONVERT REFERENCES & EXTRACT CITATIONS (PARALLEL) ===');
    console.log(`[Stage 1.5] Processing ${validatedRefs.length} references...\n`);
    console.log(`[Stage 1.5] For each reference, making 2 parallel API calls:`);
    console.log(`[Stage 1.5]   1. Convert reference to JSON`);
    console.log(`[Stage 1.5]   2. Extract citations for this reference\n`);

    const stage15Start = Date.now();
    const BATCH_SIZE = 20; // Process 20 references at a time
    const references = [];
    const allCitations: any[] = [];

    // Process references in batches for parallel execution
    for (let batchStart = 0; batchStart < validatedRefs.length; batchStart += BATCH_SIZE) {
      const batchEnd = Math.min(batchStart + BATCH_SIZE, validatedRefs.length);
      const batch = validatedRefs.slice(batchStart, batchEnd);

      console.log(`[Stage 1.5] Processing batch ${Math.floor(batchStart / BATCH_SIZE) + 1}/${Math.ceil(validatedRefs.length / BATCH_SIZE)} (refs ${batchStart + 1}-${batchEnd})...`);

      const batchStart_time = Date.now();

      // Process all references in this batch in parallel
      // Each reference gets TWO parallel API calls
      const batchPromises = batch.map(async (plainRef) => {
        // API Call 1: Convert reference to JSON
        const convertPrompt = `Convert this single reference to structured JSON format.

REFERENCE TEXT:
${plainRef.rawText}

OUTPUT FORMAT (strict JSON):
{
  "authors": "Author names or null",
  "title": "Title or null",
  "journal": "Journal or null",
  "year": 2020,
  "volume": "1",
  "issue": "2",
  "pages": "1-10",
  "doi": "10.xxx/xxx",
  "pmid": "12345",
  "url": "https://..."
}

RULES:
1. Extract all available fields from the reference text
2. Use null for missing fields
3. Year must be a number or null
4. Output ONLY valid JSON
5. Do NOT add information not present in the reference text`;

        // API Call 2: Extract citations for this reference
        const citationsPrompt = `TASK: Find ALL in-text citations in this manuscript that reference #${plainRef.referenceNumber}. JUST DO IT - DO NOT ASK FOR CONFIRMATION.

REFERENCE #${plainRef.referenceNumber}:
${plainRef.rawText}

Look for citations like:
- [${plainRef.referenceNumber}] (numbered style)
- (Author, year) (APA style)
- Author (year) (author-year style)
- Superscript ${plainRef.referenceNumber}

For EACH citation found, extract the 1-2 sentence claim around it.

OUTPUT FORMAT (strict JSON):
{
  "citations": [
    {
      "citationText": "[${plainRef.referenceNumber}]",
      "claimSnippet": "The 1-2 sentences surrounding this citation that describe the claim being made.",
      "charPosition": 0,
      "paragraph": 0,
      "citationType": "numbered"
    }
  ]
}

CRITICAL RULES:
1. PROCEED IMMEDIATELY - Do NOT ask for confirmation or clarification
2. Find EVERY occurrence of citations to reference #${plainRef.referenceNumber}
3. claimSnippet MUST include 1-2 complete sentences around the citation
4. Estimate charPosition and paragraph (approximate is fine)
5. If no citations found, return empty array: {"citations": []}
6. Output ONLY valid JSON - no explanations, no questions
7. EXTRACT ALL CITATIONS NOW

MANUSCRIPT:
${rawText}`;

        try {
          // Make both API calls in parallel
          const [convertResponse, citationsResponse] = await Promise.all([
            callOpenAIWithRetry(() =>
              openai.chat.completions.create({
                model: 'gpt-5-mini',
                messages: [
                  {
                    role: 'system',
                    content: 'Convert a single reference to structured JSON. Output only valid JSON.',
                  },
                  {
                    role: 'user',
                    content: convertPrompt,
                  },
                ],
                response_format: { type: 'json_object' },
                reasoning_effort: 'low',
                max_completion_tokens: 1000,
              })
            ),
            callOpenAIWithRetry(() =>
              openai.chat.completions.create({
                model: 'gpt-5-mini',
                messages: [
                  {
                    role: 'system',
                    content: 'Extract in-text citations for a specific reference. Output only valid JSON.',
                  },
                  {
                    role: 'user',
                    content: citationsPrompt,
                  },
                ],
                response_format: { type: 'json_object' },
                reasoning_effort: 'low',
                max_completion_tokens: 8000,
              })
            ),
          ]);

          // Parse reference JSON
          const refContent = convertResponse.choices[0].message.content;
          if (!refContent) {
            console.log(`[Stage 1.5] ⚠️  Ref #${plainRef.referenceNumber}: Empty reference response, skipping`);
            return { reference: null, citations: [] };
          }

          const parsedRef = JSON.parse(refContent);
          const structuredRef = {
            referenceNumber: plainRef.referenceNumber,
            authors: parsedRef.authors || null,
            title: parsedRef.title || null,
            journal: parsedRef.journal || null,
            year: parsedRef.year || null,
            volume: parsedRef.volume || null,
            issue: parsedRef.issue || null,
            pages: parsedRef.pages || null,
            doi: parsedRef.doi || null,
            pmid: parsedRef.pmid || null,
            url: parsedRef.url || null,
            rawText: plainRef.rawText,
          };

          // Parse citations JSON
          const citContent = citationsResponse.choices[0].message.content;
          let refCitations: any[] = [];
          if (citContent) {
            try {
              const parsedCit = JSON.parse(citContent);
              if (parsedCit.citations && Array.isArray(parsedCit.citations)) {
                refCitations = parsedCit.citations.map((cit: any) => ({
                  ...cit,
                  linkedReferenceNumber: plainRef.referenceNumber,
                }));
              }
            } catch (citError) {
              console.log(`[Stage 1.5] ⚠️  Ref #${plainRef.referenceNumber}: Failed to parse citations JSON`);
            }
          }

          console.log(`[Stage 1.5] ✓ Ref #${plainRef.referenceNumber}: Converted + found ${refCitations.length} citations`);

          return { reference: structuredRef, citations: refCitations };

        } catch (error) {
          console.error(`[Stage 1.5] ❌ Failed to process Ref #${plainRef.referenceNumber}:`, error);
          return { reference: null, citations: [] };
        }
      });

      // Wait for all references in this batch to complete
      const batchResults = await Promise.all(batchPromises);

      // Add successful conversions to arrays
      for (const result of batchResults) {
        if (result.reference !== null) {
          references.push(result.reference);
        }
        if (result.citations.length > 0) {
          allCitations.push(...result.citations);
        }
      }

      const batchDuration = Date.now() - batchStart_time;
      console.log(`[Stage 1.5] Batch ${Math.floor(batchStart / BATCH_SIZE) + 1} completed in ${batchDuration}ms (${(batchDuration/1000).toFixed(1)}s)`);
      console.log(`[Stage 1.5]   Refs processed: ${references.length}, Citations found: ${allCitations.length}\n`);
    }

    const stage15Duration = Date.now() - stage15Start;
    console.log(`[Stage 1.5] ✓ All batches completed in ${stage15Duration}ms (${(stage15Duration/1000).toFixed(1)}s)`);
    console.log(`[Stage 1.5] Successfully processed:`);
    console.log(`[Stage 1.5]   References: ${references.length}/${validatedRefs.length}`);
    console.log(`[Stage 1.5]   Citations: ${allCitations.length}\n`);

    // Print sample references
    if (references.length > 0) {
      console.log(`[Stage 1.5] Sample converted references:`);
      for (let i = 0; i < Math.min(3, references.length); i++) {
        const ref = references[i];
        const citCount = allCitations.filter(c => c.linkedReferenceNumber === ref.referenceNumber).length;
        console.log(`  Ref #${ref.referenceNumber}: ${ref.authors} (${ref.year}) - ${citCount} citations`);
        console.log(`    Title: ${ref.title?.substring(0, 60)}...`);
      }
      console.log('');
    }

    const citations = allCitations;

    // ========================================
    // FINAL RESULTS
    // ========================================
    const totalDuration = Date.now() - startTime;
    console.log('========================================');
    console.log('=== PARSING COMPLETE (V2 - BOUNDARY DETECTION) ===');
    console.log(`[Results] ✓ References extracted: ${references.length}`);
    console.log(`[Results] ✓ Citations extracted: ${citations.length}`);
    console.log(`[Results] Total time: ${totalDuration}ms (${(totalDuration/1000).toFixed(1)}s)`);
    console.log(`[Results]   Stage 1: ${stage1Duration}ms (boundary detection - FASTER)`);
    console.log(`[Results]   Stage 1.5: ${stage15Duration}ms (JSON + citations in parallel)`);

    if (references.length > 0) {
      console.log(`\n[Results] Sample reference:`);
      const firstRef = references[0];
      console.log(`  #${firstRef.referenceNumber}: ${firstRef.authors}`);
      console.log(`  Title: ${firstRef.title}`);
      console.log(`  Year: ${firstRef.year}`);
      console.log(`  Journal: ${firstRef.journal}`);
    }

    if (citations.length > 0) {
      console.log(`\n[Results] Sample citation:`);
      const firstCit = citations[0];
      console.log(`  Citation: ${firstCit.citationText}`);
      console.log(`  Links to ref #${firstCit.linkedReferenceNumber}`);
      console.log(`  Claim: ${firstCit.claimSnippet?.substring(0, 80)}...`);
    }

    console.log('========================================\n');

    // Convert to ParseResult format (reuse same function from V1)
    return convertTwoStageToParseResult(references, citations);

  } catch (error) {
    console.error('\n========================================');
    console.error('[Fast LLM Parser V2] ❌ ERROR:', error);
    console.error('========================================\n');
    throw error;
  }
}

/**
 * Convert two-stage extraction results to ParseResult format
 */
function convertTwoStageToParseResult(references: any[], citations: any[]): ParseResult {
  console.log('[convertTwoStageToParseResult] Converting to ParseResult format...');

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
        parser: 'llm-fast-v2-boundary-detection',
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
      parser: 'llm-fast-v2-boundary-detection',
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

  console.log(`[convertTwoStageToParseResult] ✓ Conversion complete`);
  console.log(`[convertTwoStageToParseResult] Parse status: ${parseStatus}`);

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
