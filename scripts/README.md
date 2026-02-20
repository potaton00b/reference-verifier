# CLI Testing Scripts

This directory contains command-line testing utilities for the Reference Verifier source retrieval pipeline.

## Quick Reference

### Test Individual APIs

```bash
# PMC OAI-PMH
npm run test:pmc -- PMC4153948

# Unpaywall
npm run test:unpaywall -- 10.1186/1471-2105-15-293

# OpenAlex
npm run test:openalex -- --doi 10.1186/1471-2105-15-293
npm run test:openalex -- --pmid 25176396

# PubMed
npm run test:pubmed -- 25176396
```

### Test Waterfall Strategy

```bash
# Stop at first success (production behavior)
npm run test:waterfall -- --doi 10.1186/1471-2105-15-293 --pmid 25176396

# Test all sources
npm run test:waterfall -- --doi 10.1186/1471-2105-15-293 --pmid 25176396 --test-all
```

### Profile Performance

```bash
# All fixtures
npm run profile:retrieval

# Specific fixtures
npm run profile:retrieval -- --fixtures full-text-pmc,abstract-only-openalex
```

## Scripts Overview

### test-api-clients/

Individual API testing scripts:

- **test-pmc.ts** - Test PMC OAI-PMH full text retrieval
- **test-unpaywall.ts** - Test Unpaywall PDF retrieval
- **test-openalex.ts** - Test OpenAlex inverted index abstract
- **test-pubmed.ts** - Test PubMed abstract retrieval
- **test-waterfall.ts** - Test complete waterfall strategy

### performance/

- **profile-retrieval.ts** - Performance profiling across multiple fixtures

### utils/

- **fixtures-loader.ts** - Load test fixtures from JSON
- **output-formatter.ts** - Colored CLI output formatting

## Output

All scripts save retrieved text to `./output/` directory for manual inspection:

```
output/
├── pmc-PMC4153948.txt
├── unpaywall-10_1186_1471-2105-15-293.txt
├── openalex-doi-10_1186_1471-2105-15-293.txt
└── pubmed-25176396.txt
```

## Test Fixtures

Test fixtures are defined in `tests/fixtures/test-fixtures.json`. Each fixture includes:

- DOI, PMID, and/or PMCID
- Expected source (which API should succeed)
- Expected minimum text length
- Whether full text is expected

Use fixtures to:
- Test specific scenarios (full text, abstract only, not found)
- Profile performance across multiple articles
- Validate waterfall behavior

See `../TESTING.md` for complete documentation.
