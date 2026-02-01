# Claude Code Instructions

## Product
This is a SaaS web app that helps researchers validate manuscripts by checking whether in-text claims are supported by the cited references.

Primary feature (Citation Verifier):
- User uploads a manuscript (DOCX/PDF/TXT) or pastes text.
- System extracts:
  1) Reference list entries (bibliography)
  2) In-text citations and their locations
  3) Claim snippets surrounding each in-text citation
- System links each in-text citation to the corresponding reference entry.
- System retrieves the cited source online (prefer DOI/PMID/URL; otherwise search).
- System extracts relevant passages from the source text.
- System evaluates claim-citation alignment:
  - Supported / Contradicted / Not found / Unclear
- If it is supported or contradicted, the system would show in the full text where the in text claim is supported or contradicted. If it is not found or unclear, give reasoning.
- System stores evidence snippets, source metadata, and run status for user review.

Future features may expand research assistance beyond citation verification.

## Stack (do not change)
- Next.js App Router + TypeScript
- Tailwind CSS + shadcn/ui
- Auth: Clerk
- Payments: Stripe subscriptions
- DB: Supabase Postgres
- ORM: Prisma

## Core UX / Routes
- Public: `/` (landing), `/pricing`
- App (auth required):
  - `/dashboard` (overview)
  - `/projects` and `/projects/[id]`
  - `/manuscripts/new` (upload/paste)
  - `/manuscripts/[id]` (parsed view: references + in-text citations)
  - `/runs/[id]` (verification run status + results)
  - `/settings`, `/billing`

## Data model intent (minimal but supports the pipeline)
Key concepts that should exist in DB (names can vary):
- User: maps Clerk `userId` to internal record.
- Project: belongs to User.
- Manuscript: uploaded file metadata + extracted plain text + parse status.
- ReferenceEntry: parsed bibliography items (authors/title/journal/year/doi/url).
- InTextCitation: each citation mention (e.g., [12], (Smith 2020)); stores location info and the surrounding claim snippet.
- CitationLink: maps InTextCitation -> ReferenceEntry (many-to-one).
- VerificationRun: belongs to Manuscript/Project; status (queued/running/succeeded/failed/partial), timestamps.
- RetrievedSource: the fetched cited paper metadata + retrieval status; stores canonical URL/DOI/PMID and cached text if available.
- VerificationResult: per InTextCitation (or per CitationLink) result label, confidence, evidence snippets, and notes.
- Subscription: maps userId to Stripe customer/subscription and plan.

## Architecture rules
- UI components remain presentation-only; no retrieval/agent logic in React components.
- Put server logic in `src/lib/*` and pipeline/agent logic in `src/lib/pipeline/*` or `src/lib/agents/*`.
- Route handlers/server actions should be thin wrappers around `src/lib/*`.
- The verification pipeline can be long-running; design for:
  - queued/running status
  - partial completion
  - resumability/retry
- Keep changes incremental; avoid broad refactors unless asked.

## Rules / Guardrails
- Small, reviewable diffs only.
- Do not add new libraries without asking first.
- Do not change Prisma schema without explaining migrations.
- Never hardcode secrets. Use `.env.local` and update `.env.example`.
- No API keys or private tokens in client-side code.
- Prefer deterministic parsing where possible; clearly separate:
  - parsing
  - linking
  - retrieval
  - verification

## Definition of done
- `npm run dev` starts successfully
- No TypeScript errors
- Auth-gated routes redirect correctly
- Prisma migrations run cleanly (when added)
- Upload -> Parse -> Run -> Results flow works end-to-end for at least TXT input initially
