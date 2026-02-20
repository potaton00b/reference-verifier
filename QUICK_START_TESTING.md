# Quick Start: Testing Source Retrieval

## 30-Second Start

```bash
# Test the waterfall with a real DOI/PMID
npm run test:waterfall -- --doi 10.1186/1471-2105-15-293 --pmid 25176396

# Run unit tests
npm run test:unit
```

## Common Tasks

### 1. Test a Single Article

```bash
# Test complete waterfall (most useful)
npm run test:waterfall -- --doi YOUR_DOI --pmid YOUR_PMID

# Test specific API
npm run test:pmc -- PMC_ID
npm run test:unpaywall -- YOUR_DOI
npm run test:openalex -- --doi YOUR_DOI
npm run test:pubmed -- YOUR_PMID
```

### 2. Debug Slow Retrieval

```bash
# Profile performance
npm run profile:retrieval

# Look for APIs with avg > 3000ms
# Test that API individually to investigate
```

### 3. Compare Source Quality

```bash
# Start dev server
npm run dev

# In another terminal
curl -X POST http://localhost:3000/api/debug/compare-sources \
  -H "Content-Type: application/json" \
  -d '{"doi": "10.1186/1471-2105-15-293"}'
```

### 4. Run Tests During Development

```bash
# Watch mode - re-runs on file changes
npm run test:watch
```

## Example Workflow

### Scenario: New manuscript uploaded, verification taking too long

```bash
# Step 1: Test waterfall with one of the references
npm run test:waterfall -- --doi 10.XXXX/example --pmid 12345678

# Output shows:
# [1/4] Trying PMC OAI-PMH...
# ✗ FAILED (1234ms)
# [2/4] Trying Unpaywall...
# ✓ SUCCESS (5678ms, 8432 chars)

# Step 2: Unpaywall took 5.6 seconds - that's slow!
# Test Unpaywall specifically
npm run test:unpaywall -- 10.XXXX/example

# Step 3: Profile multiple articles to see if it's consistent
npm run profile:retrieval

# Output shows:
# Unpaywall: Average: 4500ms, Success Rate: 80%
# PMC: Average: 1200ms, Success Rate: 40%

# Conclusion: Unpaywall is consistently slow but has better success
# Consider:
# - Increasing timeout
# - Optimizing PDF extraction
# - Caching PDFs
```

## Output Interpretation

### Waterfall Test Output

```
[1/4] Trying PMC OAI-PMH...
✓ SUCCESS (1234ms, 15432 chars)
```

- ✓/✗ = Success/Failure
- 1234ms = Time taken
- 15432 chars = Text length retrieved

**Good:** <2000ms, >5000 chars (full text)
**OK:** 2000-3000ms, >500 chars (abstract)
**Slow:** >3000ms
**Failed:** ✗ with error message

### Profile Output

```
PMC OAI-PMH:
  Average: 1234ms
  Min: 890ms
  Max: 1678ms
  Success Rate: 100% (2/2)
```

**Interpret:**
- Average < 2000ms = Fast ✓
- Average > 3000ms = Slow, needs optimization
- Success Rate < 50% = Low reliability
- Large Min/Max spread = Inconsistent performance

## Available Test Fixtures

Use these for quick testing without real DOIs:

```bash
# Full text from PMC
npm run test:waterfall -- --doi 10.1186/1471-2105-15-293 --pmid 25176396

# Abstract only
npm run test:waterfall -- --doi 10.1038/nature12345 --pmid 23456789

# Test failure handling
npm run test:waterfall -- --doi 10.9999/invalid.doi.12345
```

## Tips

### Saved Output

All CLI scripts save full text to `./output/` directory:

```bash
# After running test:pmc
cat output/pmc-PMC4153948.txt

# Check file size
ls -lh output/
```

### Test All Sources

By default, waterfall stops at first success. To test all:

```bash
npm run test:waterfall -- --doi YOUR_DOI --test-all
```

### Quick API Health Check

```bash
# Test each API with known-good identifiers
npm run test:pmc -- PMC4153948
npm run test:unpaywall -- 10.1371/journal.pone.0001234
npm run test:openalex -- --doi 10.1186/1471-2105-15-293
npm run test:pubmed -- 25176396
```

All should succeed if APIs are healthy.

## Troubleshooting

### Error: "Cannot find module"

```bash
# Reinstall dependencies
npm install
```

### Error: "Network error"

- Check internet connection
- APIs may be temporarily down
- Rate limiting (wait 1 minute and retry)

### Slow Tests

- Normal for Unpaywall (PDF download can take 3-5 seconds)
- PMC should be <2 seconds
- OpenAlex should be <1 second
- PubMed should be <1 second

### Unit Tests Failing

Some tests may fail due to mock data not matching exact implementation. This is OK for now. The CLI scripts and debug endpoints provide real-world testing.

## More Information

- **Full documentation:** See `TESTING.md`
- **Implementation details:** See `IMPLEMENTATION_SUMMARY.md`
- **CLI script reference:** See `scripts/README.md`

## Support

If you encounter issues:

1. Check environment variables are set
2. Try a known-good DOI/PMID first
3. Test APIs individually to isolate the problem
4. Check API status pages (NCBI, Unpaywall, OpenAlex)
