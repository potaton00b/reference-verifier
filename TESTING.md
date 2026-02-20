# Testing Infrastructure Guide

This document describes the testing infrastructure for the Reference Verifier's source retrieval and verification pipeline.

## Overview

The testing infrastructure provides four layers of testing:

1. **CLI Scripts** - Fast command-line tools for testing individual APIs
2. **Test Fixtures** - Sample DOIs/PMIDs covering different scenarios
3. **Unit Tests** - Automated tests with mocked API responses
4. **Debug API Endpoints** - Interactive testing through the Next.js app

## Quick Start

### Run Unit Tests

```bash
# Run all tests once
npm run test:unit

# Watch mode (re-runs on file changes)
npm run test:watch

# Run all tests with coverage
npm test
```

### Test Individual APIs

```bash
# Test PMC OAI-PMH
npm run test:pmc -- PMC4153948

# Test Unpaywall
npm run test:unpaywall -- 10.1186/1471-2105-15-293

# Test OpenAlex (by DOI)
npm run test:openalex -- --doi 10.1186/1471-2105-15-293

# Test OpenAlex (by PMID)
npm run test:openalex -- --pmid 25176396

# Test PubMed
npm run test:pubmed -- 25176396
```

### Test Waterfall Strategy

```bash
# Test with DOI and PMID (stops at first success)
npm run test:waterfall -- --doi 10.1186/1471-2105-15-293 --pmid 25176396

# Test with PMCID
npm run test:waterfall -- --pmcid PMC4153948

# Test all APIs (don't stop at first success)
npm run test:waterfall -- --doi 10.1186/1471-2105-15-293 --pmid 25176396 --test-all
```

### Profile Performance

```bash
# Profile all fixtures
npm run profile:retrieval

# Profile specific fixtures
npm run profile:retrieval -- --fixtures full-text-pmc,abstract-only-openalex
```

## Test Fixtures

Test fixtures are stored in `tests/fixtures/test-fixtures.json`. Each fixture includes:

- **id**: Unique identifier for the fixture
- **category**: Type of content (FULL_TEXT_AVAILABLE, ABSTRACT_ONLY, etc.)
- **doi/pmid/pmcid**: Identifiers for the article
- **title**: Human-readable description
- **expectedSource**: Which API should succeed
- **expectedMinLength**: Minimum expected character count
- **hasFullText**: Whether full text is expected

### Available Fixtures

| ID | Category | DOI | PMID | Description |
|----|----------|-----|------|-------------|
| `full-text-pmc` | FULL_TEXT_AVAILABLE | 10.1186/1471-2105-15-293 | 25176396 | Bioinformatics article with PMC full text |
| `full-text-pmc-2` | FULL_TEXT_AVAILABLE | 10.1371/journal.pone.0001234 | 17987654 | PLOS ONE article with PMC access |
| `abstract-only-openalex` | ABSTRACT_ONLY | 10.1038/nature12345 | 23456789 | Nature article (likely abstract only) |
| `open-access-pdf` | PDF_AVAILABLE | 10.7554/eLife.12345 | - | eLife open access with PDF |
| `paywalled-abstract` | ABSTRACT_ONLY | 10.1016/j.cell.2020.01.001 | 32000000 | Cell journal (likely paywalled) |
| `recent-pubmed` | ABSTRACT_ONLY | - | 36000000 | Recent PubMed article (PMID only) |
| `not-found` | NOT_FOUND | 10.9999/invalid.doi.12345 | 99999999 | Invalid identifiers |

## CLI Scripts

### Individual API Testers

Each API has a dedicated test script that:
- Takes the appropriate identifier (PMCID, DOI, or PMID)
- Calls the API directly
- Shows timing, text length, and preview
- Saves full text to `./output/<api>-<id>.txt`

**Output format:**
```
=== Testing PMC OAI-PMH Client ===
ℹ PMCID: PMC4153948
ℹ Fetching full text from PMC OAI-PMH...
✓ Full text retrieved successfully

1234ms
15,432 chars

Summary:
  Duration: 1234ms
  Character count: 15,432
  Word count (approx): 2,800

--- Preview (first 500 characters) ---
[Preview text...]

ℹ Full text saved to: C:\...\output\pmc-PMC4153948.txt
```

### Waterfall Tester

The waterfall tester simulates the production waterfall logic:

**Default mode (stops at first success):**
```bash
npm run test:waterfall -- --doi 10.1186/1471-2105-15-293 --pmid 25176396
```

**Test all mode (tries all APIs):**
```bash
npm run test:waterfall -- --doi 10.1186/1471-2105-15-293 --pmid 25176396 --test-all
```

**Output:**
```
[1/4] Trying PMC OAI-PMH...
✓ SUCCESS (1234ms, 15432 chars)
Waterfall stopped - full text found

=== Waterfall Results ===
[1/4] PMC_OAI         ✓ SUCCESS  1234ms  15,432 chars

Summary:
  First success: PMC_OAI
  Success rate: 1/1
  Total duration: 1234ms
  Average per API: 1234ms
```

### Performance Profiler

The performance profiler tests multiple fixtures across all APIs and provides statistics:

```bash
npm run profile:retrieval -- --fixtures full-text-pmc,abstract-only-openalex
```

**Output:**
```
=== Performance Summary ===

PMC OAI-PMH:
  Average: 1234ms
  Min: 890ms
  Max: 1678ms
  Success Rate: 100% (2/2)
  Tests: 2

Unpaywall:
  Average: 3456ms
  Min: 2100ms
  Max: 5432ms
  Success Rate: 50% (1/2)
  Tests: 2

=== Recommendations ===
⚠ Unpaywall is slow (avg 3456ms). Consider timeout tuning.
```

## Debug API Endpoints

### Test Source Retrieval

**Endpoint:** `POST /api/debug/test-source-retrieval`

Tests source retrieval without database dependencies.

**Request:**
```json
{
  "doi": "10.1186/1471-2105-15-293",
  "pmid": "25176396",
  "testAll": true
}
```

**Response:**
```json
{
  "results": [
    {
      "source": "PMC_OAI",
      "success": true,
      "textLength": 15432,
      "duration": 1234,
      "preview": "First 500 chars..."
    },
    {
      "source": "UNPAYWALL",
      "success": false,
      "textLength": null,
      "duration": 2100,
      "error": "No open access version available"
    }
  ],
  "firstSuccess": "PMC_OAI",
  "totalDuration": 1234,
  "successCount": 1,
  "testCount": 2
}
```

**Usage with curl:**
```bash
curl -X POST http://localhost:3000/api/debug/test-source-retrieval \
  -H "Content-Type: application/json" \
  -d '{"doi": "10.1186/1471-2105-15-293", "pmid": "25176396", "testAll": true}'
```

### Compare Sources

**Endpoint:** `POST /api/debug/compare-sources`

Retrieves from all available sources in parallel and compares quality.

**Request:**
```json
{
  "doi": "10.1186/1471-2105-15-293",
  "pmid": "25176396"
}
```

**Response:**
```json
{
  "comparisons": [
    {
      "source": "PMC_OAI",
      "available": true,
      "characterCount": 15432,
      "wordCount": 2800,
      "hasAbstract": true,
      "hasMethods": true,
      "hasResults": true,
      "structureScore": 100,
      "preview": "...",
      "duration": 1234
    },
    {
      "source": "OPENALEX",
      "available": true,
      "characterCount": 450,
      "wordCount": 85,
      "hasAbstract": true,
      "hasMethods": false,
      "hasResults": false,
      "structureScore": 33,
      "preview": "...",
      "duration": 567
    }
  ],
  "recommendation": "Use PMC_OAI (2800 words, structure score: 100/100)",
  "availableCount": 2,
  "totalCount": 4
}
```

**Usage with curl:**
```bash
curl -X POST http://localhost:3000/api/debug/compare-sources \
  -H "Content-Type: application/json" \
  -d '{"doi": "10.1186/1471-2105-15-293", "pmid": "25176396"}'
```

## Unit Tests

Unit tests use Vitest with mocked API responses for consistent, fast testing.

### Test Structure

```
tests/
├── fixtures/
│   └── test-fixtures.json
└── unit/
    └── api-clients/
        ├── pmc-oai-client.test.ts
        ├── openalex-client.test.ts
        └── source-retriever.test.ts
```

### Running Tests

```bash
# Run once
npm run test:unit

# Watch mode
npm run test:watch

# Run all tests
npm test
```

### Test Coverage

**PMC OAI-PMH Client:**
- Valid PMCID retrieval
- Non-existent PMCID handling
- Network error handling
- Malformed XML handling
- PMCID with/without prefix

**OpenAlex Client:**
- Inverted index decoding
- Missing abstract handling
- Non-existent DOI/PMID
- Network errors
- Malformed data

**Source Retriever:**
- Waterfall logic (stops at first success)
- Fallback to each source
- Cache usage
- Error handling
- All sources fail

## Directory Structure

```
reference-verifier/
├── scripts/
│   ├── test-api-clients/
│   │   ├── test-pmc.ts
│   │   ├── test-unpaywall.ts
│   │   ├── test-openalex.ts
│   │   ├── test-pubmed.ts
│   │   └── test-waterfall.ts
│   ├── utils/
│   │   ├── fixtures-loader.ts
│   │   └── output-formatter.ts
│   └── performance/
│       └── profile-retrieval.ts
├── tests/
│   ├── fixtures/
│   │   └── test-fixtures.json
│   └── unit/
│       └── api-clients/
│           ├── pmc-oai-client.test.ts
│           ├── openalex-client.test.ts
│           └── source-retriever.test.ts
├── src/app/api/debug/
│   ├── test-source-retrieval/
│   │   └── route.ts
│   └── compare-sources/
│       └── route.ts
├── output/                  (created by CLI scripts)
├── vitest.config.ts
└── TESTING.md              (this file)
```

## Benefits

### Before Testing Infrastructure

- Testing via `npm run dev`: **2-3 minutes** per test
- No visibility into which API is slow or failing
- Cannot test APIs in isolation
- Cannot compare text quality between sources

### After Testing Infrastructure

- CLI waterfall test: **5-10 seconds** per test
- Unit tests: **<1 second** with mocks
- Debug endpoints: Real-time results in browser/API client
- Clear visibility into API performance
- Individual API testing without full pipeline
- Quality comparison between sources
- Performance bottleneck identification

## Troubleshooting

### Tests Failing

1. Check environment variables are set:
   - `UNPAYWALL_EMAIL`
   - `NCBI_EMAIL`
   - `NCBI_API_KEY` (optional)
   - `OPENALEX_EMAIL`

2. Verify network connectivity to APIs

3. Check rate limits (APIs may throttle requests)

### Slow Performance

1. Use the performance profiler to identify bottlenecks:
   ```bash
   npm run profile:retrieval
   ```

2. Check for slow APIs (>3 seconds)

3. Consider adjusting timeouts in API clients

### Invalid Test Fixtures

1. Update `tests/fixtures/test-fixtures.json` with valid DOIs/PMIDs

2. Test fixtures may become outdated if articles are removed from APIs

3. Use recent publications from open access journals for reliable fixtures

## Next Steps

### Adding New Fixtures

1. Edit `tests/fixtures/test-fixtures.json`
2. Add new fixture with valid DOI/PMID
3. Specify expected behavior
4. Test with waterfall script

### Adding New Tests

1. Create test file in `tests/unit/`
2. Import the function to test
3. Mock dependencies with `vi.mock()`
4. Write test cases with `describe()` and `it()`
5. Run `npm run test:watch` during development

### Extending CLI Scripts

1. Create new script in `scripts/`
2. Use utilities from `scripts/utils/`
3. Add npm script to `package.json`
4. Update this documentation

## Resources

- [Vitest Documentation](https://vitest.dev/)
- [PMC OAI-PMH Documentation](https://www.ncbi.nlm.nih.gov/pmc/tools/oai/)
- [Unpaywall API Documentation](https://unpaywall.org/products/api)
- [OpenAlex API Documentation](https://docs.openalex.org/)
- [PubMed E-utilities Documentation](https://www.ncbi.nlm.nih.gov/books/NBK25501/)
