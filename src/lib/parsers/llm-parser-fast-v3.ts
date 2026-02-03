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

  const headingRegex = /(?:\r?\n|^)\s*(references?|bibliography|literature cited|works cited)\s*[:\-–—]?\s*(?:\r?\n)/i;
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
 * V3 FAST Parser - Word-based Boundary Detection with Missing Reference Recovery
 *
 * Improvements over V2:
 * 1. Uses "first/last N words" instead of character snippets (more reliable)
 * 2. Recovers missing references in parallel with Stage 1.5
 * 3. Preserves original reference numbers (shows gaps to user)
 */
export async function parseLLMFastV3(rawText: string): Promise<ParseResult> {
  if (rawText.length > MAX_CHARS) {
    throw new Error(
      `Manuscript too large (${rawText.length.toLocaleString()} chars). ` +
      `Maximum supported: ${MAX_CHARS.toLocaleString()} chars.`
    );
  }

  const startTime = Date.now();
  console.log('\n========================================');
  console.log('[Fast LLM Parser V3] Starting WORD-BASED BOUNDARY DETECTION with RECOVERY...');
  console.log('[Fast LLM Parser V3] Stage 1: Detect reference boundaries (word-based)');
  console.log('[Fast LLM Parser V3] Stage 1.5: Convert to JSON + Extract citations (PARALLEL)');
  console.log('[Fast LLM Parser V3] Recovery: Find missing references in parallel');
  console.log('========================================\n');

  try {
    const openai = getOpenAIClient();

    // ========================================
    // STAGE 1: Detect reference BOUNDARIES (word-based)
    // ========================================
    console.log('=== STAGE 1: DETECT REFERENCE BOUNDARIES (WORD-BASED) ===');

    const referencesSection = extractReferencesSection(rawText);
    console.log(`[Stage 1] References section extracted: ${referencesSection.length} chars`);

    const stage1Prompt = `TASK: Identify each numbered reference by its START and END words. PROCEED IMMEDIATELY.

This is an automated system. Extract ALL references now without asking questions.

For each reference, provide:
1. Reference number (exactly as shown in text)
2. First 10 words of the reference
3. Last 10 words of the reference

OUTPUT FORMAT (strict JSON):
{
  "references": [
    {
      "referenceNumber": 1,
      "startWords": "First ten words of reference one",
      "endWords": "Last ten words of reference one"
    },
    {
      "referenceNumber": 2,
      "startWords": "First ten words of reference two",
      "endWords": "Last ten words of reference two"
    }
  ]
}

CRITICAL INSTRUCTIONS:
1. EXTRACT IMMEDIATELY - Do NOT ask for confirmation or offer options
2. Process ALL references in this ONE response
3. Extract ONLY references that appear in the text
4. Do NOT skip any references
5. If numbering has gaps (e.g., 1,2,5), include all numbers shown
6. startWords = first ~10 words (approximate is fine)
7. endWords = last ~10 words (approximate is fine)
8. Output ONLY valid JSON
9. START NOW

REFERENCES SECTION:
${referencesSection}`;

    console.log('[Stage 1] Calling OpenAI API for reference boundaries...');
    const stage1Start = Date.now();

    const stage1Response = await callOpenAIWithRetry(() =>
      openai.chat.completions.create({
        model: 'gpt-5-mini',
        messages: [
          {
            role: 'system',
            content: 'You are an automated reference extractor. Extract word-based boundaries for ALL references. Do NOT ask questions. Output only valid JSON immediately.',
          },
          {
            role: 'user',
            content: stage1Prompt,
          },
        ],
        response_format: { type: 'json_object' },
        reasoning_effort: 'low',
        max_completion_tokens: 16000,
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
    // Extract actual reference text using word-based boundaries
    // ========================================
    console.log('=== EXTRACTING REFERENCE TEXT FROM WORD BOUNDARIES ===');

    const plainTextRefs = [];
    const failedExtractions: number[] = [];

    for (const boundary of stage1Parsed.references) {
      const { referenceNumber, startWords, endWords } = boundary;

      // Find the reference using start words (more fuzzy matching)
      // Normalize and create search pattern
      const startWordsNorm = String(startWords).toLowerCase().replace(/\s+/g, ' ').trim();
      const endWordsNorm = String(endWords).toLowerCase().replace(/\s+/g, ' ').trim();
      const refSectionNorm = referencesSection.toLowerCase();

      const startIndex = refSectionNorm.indexOf(startWordsNorm);
      if (startIndex === -1) {
        console.log(`[Extract] ⚠️  Ref #${referenceNumber}: Start words not found, will retry later`);
        failedExtractions.push(referenceNumber);
        continue;
      }

      // Find end words after the start
      const endIndex = refSectionNorm.indexOf(endWordsNorm, startIndex);
      if (endIndex === -1) {
        console.log(`[Extract] ⚠️  Ref #${referenceNumber}: End words not found, will retry later`);
        failedExtractions.push(referenceNumber);
        continue;
      }

      // Extract the full reference text (use original case from referencesSection)
      const rawText = referencesSection.slice(startIndex, endIndex + endWords.length).trim();

      plainTextRefs.push({
        referenceNumber,
        rawText,
      });

      console.log(`[Extract] ✓ Ref #${referenceNumber}: Extracted ${rawText.length} chars`);
    }

    console.log(`[Extract] ✓ Extracted ${plainTextRefs.length} references from boundaries`);
    if (failedExtractions.length > 0) {
      console.log(`[Extract] ⚠️  ${failedExtractions.length} references failed extraction: ${failedExtractions.join(', ')}`);
      console.log(`[Extract] Will attempt recovery in parallel with Stage 1.5...\n`);
    } else {
      console.log(`[Extract] ✓ All references extracted successfully!\n`);
    }

    const validatedRefs = plainTextRefs;

    // ========================================
    // PARALLEL: Start Stage 1.5 AND Missing Reference Recovery
    // ========================================
    console.log('=== STARTING PARALLEL PROCESSING ===');
    console.log(`[Parallel] Track 1: Stage 1.5 processing ${validatedRefs.length} references`);
    console.log(`[Parallel] Track 2: Recovering ${failedExtractions.length} missing references\n`);

    // Start both in parallel
    const stage15Promise = processStage15(validatedRefs, rawText, openai);
    const recoveryPromise = recoverMissingReferences(
      failedExtractions,
      referencesSection,
      rawText,
      openai
    );

    // Wait for both to complete
    const [stage15Result, recoveredRefs] = await Promise.all([
      stage15Promise,
      recoveryPromise,
    ]);

    // Merge recovered references into the results
    if (recoveredRefs.references.length > 0) {
      console.log(`\n[Merge] Merging ${recoveredRefs.references.length} recovered references...`);
      stage15Result.references.push(...recoveredRefs.references);
      stage15Result.allCitations.push(...recoveredRefs.citations);
      console.log(`[Merge] ✓ Total references: ${stage15Result.references.length}`);
      console.log(`[Merge] ✓ Total citations: ${stage15Result.allCitations.length}\n`);
    }

    const references = stage15Result.references;
    const citations = stage15Result.allCitations;

    // ========================================
    // FINAL RESULTS
    // ========================================
    const totalDuration = Date.now() - startTime;
    console.log('========================================');
    console.log('=== PARSING COMPLETE (V3 - WORD-BASED WITH RECOVERY) ===');
    console.log(`[Results] ✓ References extracted: ${references.length}`);
    console.log(`[Results] ✓ Citations extracted: ${citations.length}`);
    console.log(`[Results] Total time: ${totalDuration}ms (${(totalDuration/1000).toFixed(1)}s)`);
    console.log(`[Results]   Stage 1: ${stage1Duration}ms (word-based boundary detection)`);
    console.log(`[Results]   Stage 1.5 + Recovery: ${stage15Result.duration}ms (parallel)`);

    // Show reference number distribution
    const refNumbers = references.map(r => r.referenceNumber).sort((a, b) => a - b);
    if (refNumbers.length > 0) {
      const minRef = Math.min(...refNumbers);
      const maxRef = Math.max(...refNumbers);
      const expectedCount = maxRef - minRef + 1;
      const missingCount = expectedCount - refNumbers.length;

      console.log(`\n[Results] Reference numbering:`);
      console.log(`[Results]   Range: #${minRef} - #${maxRef}`);
      console.log(`[Results]   Found: ${refNumbers.length}`);
      console.log(`[Results]   Expected: ${expectedCount}`);
      if (missingCount > 0) {
        console.log(`[Results]   Missing: ${missingCount} references`);
        // Find which numbers are missing
        const missingRefs = [];
        for (let i = minRef; i <= maxRef; i++) {
          if (!refNumbers.includes(i)) {
            missingRefs.push(i);
          }
        }
        console.log(`[Results]   Missing numbers: ${missingRefs.join(', ')}`);
      }
    }

    if (references.length > 0) {
      console.log(`\n[Results] Sample references (preserving original numbers):`);
      for (let i = 0; i < Math.min(3, references.length); i++) {
        const ref = references[i];
        const citCount = citations.filter(c => c.linkedReferenceNumber === ref.referenceNumber).length;
        console.log(`  Ref #${ref.referenceNumber}: ${ref.authors} (${ref.year}) - ${citCount} citations`);
      }
    }

    console.log('========================================\n');

    // Convert to ParseResult format
    return convertTwoStageToParseResult(references, citations);

  } catch (error) {
    console.error('\n========================================');
    console.error('[Fast LLM Parser V3] ❌ ERROR:', error);
    console.error('========================================\n');
    throw error;
  }
}

/**
 * Stage 1.5: Convert references to JSON + Extract citations (in parallel batches)
 */
async function processStage15(
  validatedRefs: any[],
  rawText: string,
  openai: any
): Promise<{ references: any[]; allCitations: any[]; duration: number }> {
  console.log('=== STAGE 1.5: CONVERT REFERENCES & EXTRACT CITATIONS (PARALLEL) ===');
  console.log(`[Stage 1.5] Processing ${validatedRefs.length} references...\n`);

  const stage15Start = Date.now();
  const BATCH_SIZE = 20;
  const references = [];
  const allCitations: any[] = [];

  for (let batchStart = 0; batchStart < validatedRefs.length; batchStart += BATCH_SIZE) {
    const batchEnd = Math.min(batchStart + BATCH_SIZE, validatedRefs.length);
    const batch = validatedRefs.slice(batchStart, batchEnd);

    console.log(`[Stage 1.5] Processing batch ${Math.floor(batchStart / BATCH_SIZE) + 1}/${Math.ceil(validatedRefs.length / BATCH_SIZE)} (refs ${batchStart + 1}-${batchEnd})...`);

    const batchStartTime = Date.now();

    const batchPromises = batch.map(async (plainRef) => {
      return await processReferenceWithCitations(plainRef, rawText, openai);
    });

    const batchResults = await Promise.all(batchPromises);

    for (const result of batchResults) {
      if (result.reference !== null) {
        references.push(result.reference);
      }
      if (result.citations.length > 0) {
        allCitations.push(...result.citations);
      }
    }

    const batchDuration = Date.now() - batchStartTime;
    console.log(`[Stage 1.5] Batch ${Math.floor(batchStart / BATCH_SIZE) + 1} completed in ${batchDuration}ms (${(batchDuration/1000).toFixed(1)}s)`);
    console.log(`[Stage 1.5]   Refs processed: ${references.length}, Citations found: ${allCitations.length}\n`);
  }

  const duration = Date.now() - stage15Start;
  console.log(`[Stage 1.5] ✓ All batches completed in ${duration}ms (${(duration/1000).toFixed(1)}s)\n`);

  return { references, allCitations, duration };
}

/**
 * Process a single reference: convert to JSON + extract citations
 */
async function processReferenceWithCitations(
  plainRef: any,
  rawText: string,
  openai: any
): Promise<{ reference: any; citations: any[] }> {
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

  const citationsPrompt = `TASK: Find ALL in-text citations in this manuscript that reference #${plainRef.referenceNumber}. JUST DO IT - DO NOT ASK FOR CONFIRMATION.

REFERENCE #${plainRef.referenceNumber}:
${plainRef.rawText}

Look for citations like:
- [${plainRef.referenceNumber}] (numbered style)
- (Author, year) (APA style)
- Superscript ${plainRef.referenceNumber}

For EACH citation found, extract the 1 sentence claim associated with that in text citation. This is usually the sentence that is directly before where the in-text citation is. 

OUTPUT FORMAT (strict JSON):
{
  "citations": [
    {
      "citationText": "[${plainRef.referenceNumber}]",
      "claimSnippet": "The 1 sentence surrounding this citation that describe the claim being made.",
      "charPosition": 0,
      "paragraph": 0,
      "citationType": "numbered"
    }
  ]
}

CRITICAL RULES:
1. PROCEED IMMEDIATELY - Do NOT ask for confirmation or clarification
2. Find EVERY occurrence of citations to reference #${plainRef.referenceNumber}
3. claimSnippet MUST include 1 complete sentence around the citation that the citation is referring to. 
4. Estimate charPosition and paragraph (approximate is fine)
5. If no citations found, return empty array: {"citations": []}
6. Output ONLY valid JSON - no explanations, no questions
7. EXTRACT ALL CITATIONS NOW

MANUSCRIPT:
${rawText}`;

  try {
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
}

/**
 * Recover missing references in parallel with Stage 1.5
 */
async function recoverMissingReferences(
  missingNumbers: number[],
  referencesSection: string,
  rawText: string,
  openai: any
): Promise<{ references: any[]; citations: any[] }> {
  if (missingNumbers.length === 0) {
    console.log('[Recovery] No missing references to recover\n');
    return { references: [], citations: [] };
  }

  console.log('=== RECOVERY: FINDING MISSING REFERENCES ===');
  console.log(`[Recovery] Attempting to recover ${missingNumbers.length} missing references: ${missingNumbers.join(', ')}\n`);

  const recoveryStart = Date.now();
  const recoveredRefs = [];

  // Process missing references in parallel
  const recoveryPromises = missingNumbers.map(async (refNum) => {
    const recoveryPrompt = `TASK: Find and extract reference #${refNum} from this References section. PROCEED IMMEDIATELY.

Look for reference #${refNum} and return its complete text.

OUTPUT FORMAT (strict JSON):
{
  "referenceNumber": ${refNum},
  "rawText": "The complete text of reference ${refNum} exactly as it appears"
}

CRITICAL RULES:
1. EXTRACT IMMEDIATELY - Do NOT ask questions
2. Find reference #${refNum} only
3. Return the COMPLETE reference text
4. If not found, return: {"referenceNumber": ${refNum}, "rawText": null}
5. Output ONLY valid JSON

REFERENCES SECTION:
${referencesSection}`;

    try {
      console.log(`[Recovery] Searching for Ref #${refNum}...`);
      const response = await callOpenAIWithRetry(() =>
        openai.chat.completions.create({
          model: 'gpt-5-mini',
          messages: [
            {
              role: 'system',
              content: 'Extract a specific reference by number. Output only valid JSON.',
            },
            {
              role: 'user',
              content: recoveryPrompt,
            },
          ],
          response_format: { type: 'json_object' },
          reasoning_effort: 'low',
          max_completion_tokens: 2000,
        })
      );

      const content = response.choices[0].message.content;
      if (!content) {
        console.log(`[Recovery] ⚠️  Ref #${refNum}: Empty response`);
        return null;
      }

      const parsed = JSON.parse(content);
      if (parsed.rawText && parsed.rawText !== null) {
        console.log(`[Recovery] ✓ Ref #${refNum}: Found! (${parsed.rawText.length} chars)`);
        return {
          referenceNumber: refNum,
          rawText: parsed.rawText,
        };
      } else {
        console.log(`[Recovery] ⚠️  Ref #${refNum}: Not found in section`);
        return null;
      }
    } catch (error) {
      console.error(`[Recovery] ❌ Ref #${refNum}: Recovery failed:`, error);
      return null;
    }
  });

  const recoveryResults = await Promise.all(recoveryPromises);
  const validRecoveries = recoveryResults.filter(r => r !== null);

  const recoveryDuration = Date.now() - recoveryStart;
  console.log(`\n[Recovery] ✓ Completed in ${recoveryDuration}ms (${(recoveryDuration/1000).toFixed(1)}s)`);
  console.log(`[Recovery] Successfully recovered ${validRecoveries.length}/${missingNumbers.length} references\n`);

  // Process recovered references through Stage 1.5
  if (validRecoveries.length > 0) {
    console.log('[Recovery] Processing recovered references through Stage 1.5...');
    const processedResults = await Promise.all(
      validRecoveries.map(ref => processReferenceWithCitations(ref, rawText, openai))
    );

    for (const result of processedResults) {
      if (result.reference !== null) {
        recoveredRefs.push(result.reference);
      }
    }

    const allCitations = processedResults.flatMap(r => r.citations);
    console.log(`[Recovery] ✓ Processed ${recoveredRefs.length} recovered references\n`);

    return { references: recoveredRefs, citations: allCitations };
  }

  return { references: [], citations: [] };
}

/**
 * Convert two-stage extraction results to ParseResult format
 */
function convertTwoStageToParseResult(references: any[], citations: any[]): ParseResult {
  console.log('[convertTwoStageToParseResult] Converting to ParseResult format...');

  // Sort references by reference number for display
  references.sort((a, b) => a.referenceNumber - b.referenceNumber);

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
        parser: 'llm-fast-v3-word-based-with-recovery',
        originalIndex: index,
        referenceNumber: ref.referenceNumber, // PRESERVE ORIGINAL NUMBER
      },
    })
  );

  const convertedCits: Partial<InTextCitation>[] = citations.map((cit: any) => ({
    citationText: cit.citationText,
    claimSnippet: cit.claimSnippet,
    location: {
      charPosition: cit.charPosition || 0,
      paragraph: cit.paragraph || 0,
    },
    metadata: {
      parser: 'llm-fast-v3-word-based-with-recovery',
      patternMatched: cit.citationType || 'numbered',
      linkedReferenceNumber: cit.linkedReferenceNumber,
    },
  }));

  const links = citations
    .map((cit: any, citIndex: number) => {
      if (cit.linkedReferenceNumber) {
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
