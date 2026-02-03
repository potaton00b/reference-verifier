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

  const headingRegex = /(?:\n|^)\s*(references?|bibliography|literature cited|works cited)\s*\n/i;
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
 * FAST single-stage LLM parser
 * New approach: Get plain text references, then convert each to JSON individually
 */
export async function parseLLMFast(rawText: string): Promise<ParseResult> {
  if (rawText.length > MAX_CHARS) {
    throw new Error(
      `Manuscript too large (${rawText.length.toLocaleString()} chars). ` +
      `Maximum supported: ${MAX_CHARS.toLocaleString()} chars.`
    );
  }

  const startTime = Date.now();
  console.log('\n========================================');
  console.log('[Fast LLM Parser] Starting TWO-STAGE parse...');
  console.log('[Fast LLM Parser] Stage 1: Extract plain text references');
  console.log('[Fast LLM Parser] Stage 1.5: Convert each reference to JSON + Extract citations (PARALLEL)');
  console.log('[Fast LLM Parser] No Stage 2 needed - citations extracted per reference!');
  console.log('========================================\n');

  try {
    const openai = getOpenAIClient();

    // ========================================
    // STAGE 1: Extract references as PLAIN TEXT
    // ========================================
    console.log('=== STAGE 1: EXTRACT PLAIN TEXT REFERENCES ===');

    const referencesSection = extractReferencesSection(rawText);
    console.log(`[Stage 1] References section extracted: ${referencesSection.length} chars`);

    const stage1Prompt = `Extract ONLY the numbered references from this References/Bibliography section.

Return them as a PLAIN TEXT LIST, one per line, in this format:

REF_START
1
Complete original reference text here...
REF_END

REF_START
2
Complete original reference text here...
REF_END

CRITICAL RULES:
1. Extract ONLY numbered references that appear in the text below
2. Do NOT create or invent new references
3. Do NOT add references from your training data or knowledge
4. Only include references that appear verbatim in the text
5. Extract EVERY numbered reference - do not skip any
6. If numbering skips (e.g., 1, 2, 5), keep the skip - do NOT fill missing numbers
7. Each reference must start with REF_START and end with REF_END
8. Put the reference NUMBER on its own line after REF_START
9. Put the complete original reference text on the following lines
10. Do NOT format as JSON - just plain text with the markers

REFERENCES SECTION:
${referencesSection}`;

    console.log('[Stage 1] Calling OpenAI API for plain text references...');
    const stage1Start = Date.now();

    const stage1Response = await callOpenAIWithRetry(() =>
      openai.chat.completions.create({
        model: 'gpt-5-mini',
        messages: [
          {
            role: 'system',
            content: 'Extract numbered references from the References/Bibliography section as plain text. Use REF_START and REF_END markers.',
          },
          {
            role: 'user',
            content: stage1Prompt,
          },
        ],
        reasoning_effort: 'low', // GPT-5-mini: use low reasoning for faster, focused extraction
        max_completion_tokens: 32000,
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

    // Parse plain text references
    console.log('[Stage 1] Parsing plain text references...');
    const refMatches = stage1Content.matchAll(/REF_START\s*(\d+)\s*([\s\S]*?)REF_END/g);
    const plainTextRefs = Array.from(refMatches).map(match => ({
      referenceNumber: parseInt(match[1]),
      rawText: match[2].trim()
    }));

    console.log(`[Stage 1] ✓ Extracted ${plainTextRefs.length} plain text references`);

    if (plainTextRefs.length === 0) {
      console.log('[Stage 1] ⚠️  WARNING: No references extracted!');
      console.log('[Stage 1] Full response:');
      console.log(stage1Content);
    } else {
      console.log(`[Stage 1] First reference: #${plainTextRefs[0].referenceNumber}`);
      console.log(`[Stage 1] First reference text (first 100 chars): ${plainTextRefs[0].rawText.substring(0, 100)}...`);
    }

    // Post-validation: Filter out hallucinated references
    console.log('[Stage 1] Post-validation: Checking for hallucinations...');
    const referencesSectionNorm = referencesSection.replace(/\s+/g, ' ').toLowerCase();
    const unfilteredCount = plainTextRefs.length;

    const validatedRefs = plainTextRefs.filter((r) => {
      if (!r?.rawText) {
        console.log(`[Stage 1 Validation] ❌ Ref #${r.referenceNumber}: No rawText`);
        return false;
      }

      const norm = String(r.rawText).replace(/\s+/g, ' ').toLowerCase();
      const snippet = norm.slice(0, Math.min(norm.length, 80));
      const isValid = referencesSectionNorm.includes(snippet);

      if (!isValid) {
        console.log(`[Stage 1 Validation] ❌ Ref #${r.referenceNumber}: Not found in source (hallucination)`);
        console.log(`[Stage 1 Validation]    Snippet checked: ${snippet.substring(0, 60)}...`);
      }

      return isValid;
    });

    if (unfilteredCount !== validatedRefs.length) {
      console.log(`[Stage 1] ⚠️  Filtered out ${unfilteredCount - validatedRefs.length} hallucinated references`);
    }
    console.log(`[Stage 1] ✓ ${validatedRefs.length} references validated (${unfilteredCount} before filtering)\n`);

    // ========================================
    // STAGE 1.5: Convert each reference to JSON + Extract citations (IN PARALLEL)
    // ========================================
    console.log('=== STAGE 1.5: CONVERT REFERENCES & EXTRACT CITATIONS (PARALLEL) ===');
    console.log(`[Stage 1.5] Processing ${validatedRefs.length} references...\n`);
    console.log(`[Stage 1.5] For each reference, making 2 parallel API calls:`);
    console.log(`[Stage 1.5]   1. Convert reference to JSON`);
    console.log(`[Stage 1.5]   2. Extract citations for this reference\n`);

    const stage15Start = Date.now();
    const BATCH_SIZE = 20; // Process 20 references at a time (increased from 10)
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
- (Author, ${plainRef.year || 'year'}) (APA style)
- Author (${plainRef.year || 'year'}) (author-year style)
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
    console.log('=== PARSING COMPLETE ===');
    console.log(`[Results] ✓ References extracted: ${references.length}`);
    console.log(`[Results] ✓ Citations extracted: ${citations.length}`);
    console.log(`[Results] Total time: ${totalDuration}ms (${(totalDuration/1000).toFixed(1)}s)`);
    console.log(`[Results]   Stage 1: ${stage1Duration}ms (plain text extraction)`);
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

    // Convert to ParseResult format
    return convertTwoStageToParseResult(references, citations);

  } catch (error) {
    console.error('\n========================================');
    console.error('[Fast LLM Parser] ❌ ERROR:', error);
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
        parser: 'llm-fast-two-stage-plaintext',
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
      parser: 'llm-fast-two-stage-plaintext',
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
