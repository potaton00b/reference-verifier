import { z } from 'zod';

/**
 * Schema for a single reference entry extracted by LLM
 */
export const ReferenceSchema = z.object({
  authors: z.string().nullable(),
  title: z.string().nullable(),
  journal: z.string().nullable(),
  year: z.number().int().nullable(),
  volume: z.string().nullable(),
  issue: z.string().nullable(),
  pages: z.string().nullable(),
  doi: z.string().nullable(),
  pmid: z.string().nullable(),
  url: z.string().nullable(),
  rawText: z.string(),
});

/**
 * Schema for a single in-text citation extracted by LLM
 */
export const CitationSchema = z.object({
  citationText: z.string(),
  claimSnippet: z.string(),
  charPosition: z.number().int(),
  paragraph: z.number().int(),
  citationType: z.enum(['numbered', 'author-year', 'superscript']),
});

/**
 * Schema for Stage 1: Reference and citation extraction
 */
export const ExtractionResultSchema = z.object({
  references: z.array(ReferenceSchema),
  citations: z.array(CitationSchema),
});

/**
 * Schema for a single citation-to-reference link
 */
export const LinkSchema = z.object({
  citationIndex: z.number().int(),
  referenceIndex: z.number().int(),
  confidence: z.number().min(0).max(1),
  matchReason: z.string().optional(),
});

/**
 * Schema for Stage 2: Citation linking
 */
export const LinkingResultSchema = z.object({
  links: z.array(LinkSchema),
});

/**
 * Type exports for TypeScript
 */
export type Reference = z.infer<typeof ReferenceSchema>;
export type Citation = z.infer<typeof CitationSchema>;
export type ExtractionResult = z.infer<typeof ExtractionResultSchema>;
export type Link = z.infer<typeof LinkSchema>;
export type LinkingResult = z.infer<typeof LinkingResultSchema>;
