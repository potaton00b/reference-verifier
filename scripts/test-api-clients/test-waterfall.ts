#!/usr/bin/env tsx

import { retrieveFromPMC } from '../../src/lib/api/pmc-oai-client';
import { retrieveFromUnpaywall } from '../../src/lib/api/unpaywall-client';
import { retrieveFromOpenAlexByDOI, retrieveFromOpenAlexByPMID } from '../../src/lib/api/openalex-client';
import { retrieveAbstractFromPubMed } from '../../src/lib/api/pubmed-client';
import {
  displayHeader,
  displaySuccess,
  displayError,
  displayInfo,
  displayWaterfallResults,
  displaySummary,
  type WaterfallResult,
} from '../utils/output-formatter';

interface WaterfallTestOptions {
  doi?: string;
  pmid?: string;
  pmcid?: string;
  testAll?: boolean;
}

async function testWaterfall(options: WaterfallTestOptions) {
  displayHeader('Testing Source Retrieval Waterfall');

  if (options.doi) displayInfo(`DOI: ${options.doi}`);
  if (options.pmid) displayInfo(`PMID: ${options.pmid}`);
  if (options.pmcid) displayInfo(`PMCID: ${options.pmcid}`);

  const testAll = options.testAll || false;
  if (testAll) {
    displayInfo('Mode: Test all sources (no early stop)');
  } else {
    displayInfo('Mode: Stop at first success (production waterfall)');
  }

  const results: WaterfallResult[] = [];
  let firstSuccess: string | null = null;
  const totalStartTime = Date.now();

  // Step 1: Try PMC OAI-PMH (full text)
  if (options.pmid || options.pmcid) {
    const pmcIdentifier = options.pmcid || options.pmid!;
    console.log('\n[1/4] Trying PMC OAI-PMH...');
    const startTime = Date.now();

    try {
      const text = await retrieveFromPMC(pmcIdentifier);
      const duration = Date.now() - startTime;

      if (text) {
        displaySuccess(`SUCCESS (${duration}ms, ${text.length} chars)`);
        results.push({
          source: 'PMC_OAI',
          success: true,
          duration,
          textLength: text.length,
        });
        firstSuccess = 'PMC_OAI';

        if (!testAll) {
          displayInfo('Waterfall stopped - full text found');
        }
      } else {
        displayError(`FAILED (${duration}ms)`);
        results.push({
          source: 'PMC_OAI',
          success: false,
          duration,
          textLength: null,
          error: 'No text returned',
        });
      }
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      displayError(`ERROR (${duration}ms): ${errorMsg}`);
      results.push({
        source: 'PMC_OAI',
        success: false,
        duration,
        textLength: null,
        error: errorMsg,
      });
    }

    if (firstSuccess && !testAll) {
      displayWaterfallResults(results);
      displayFinalSummary(results, totalStartTime, firstSuccess);
      return;
    }
  }

  // Step 2: Try Unpaywall (PDF full text)
  if (options.doi) {
    console.log('\n[2/4] Trying Unpaywall...');
    const startTime = Date.now();

    try {
      const text = await retrieveFromUnpaywall(options.doi);
      const duration = Date.now() - startTime;

      if (text) {
        displaySuccess(`SUCCESS (${duration}ms, ${text.length} chars)`);
        results.push({
          source: 'UNPAYWALL',
          success: true,
          duration,
          textLength: text.length,
        });
        if (!firstSuccess) firstSuccess = 'UNPAYWALL';

        if (!testAll && !firstSuccess) {
          displayInfo('Waterfall stopped - full text found');
        }
      } else {
        displayError(`FAILED (${duration}ms)`);
        results.push({
          source: 'UNPAYWALL',
          success: false,
          duration,
          textLength: null,
          error: 'No text returned',
        });
      }
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      displayError(`ERROR (${duration}ms): ${errorMsg}`);
      results.push({
        source: 'UNPAYWALL',
        success: false,
        duration,
        textLength: null,
        error: errorMsg,
      });
    }

    if (firstSuccess && !testAll) {
      displayWaterfallResults(results);
      displayFinalSummary(results, totalStartTime, firstSuccess);
      return;
    }
  }

  // Step 3: Try OpenAlex (abstract via inverted index)
  if (options.doi || options.pmid) {
    console.log('\n[3/4] Trying OpenAlex...');
    const startTime = Date.now();

    try {
      let text: string | null = null;

      if (options.doi) {
        text = await retrieveFromOpenAlexByDOI(options.doi);
      } else if (options.pmid) {
        text = await retrieveFromOpenAlexByPMID(options.pmid);
      }

      const duration = Date.now() - startTime;

      if (text) {
        displaySuccess(`SUCCESS (${duration}ms, ${text.length} chars)`);
        results.push({
          source: 'OPENALEX',
          success: true,
          duration,
          textLength: text.length,
        });
        if (!firstSuccess) firstSuccess = 'OPENALEX';

        if (!testAll && !firstSuccess) {
          displayInfo('Waterfall stopped - abstract found');
        }
      } else {
        displayError(`FAILED (${duration}ms)`);
        results.push({
          source: 'OPENALEX',
          success: false,
          duration,
          textLength: null,
          error: 'No text returned',
        });
      }
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      displayError(`ERROR (${duration}ms): ${errorMsg}`);
      results.push({
        source: 'OPENALEX',
        success: false,
        duration,
        textLength: null,
        error: errorMsg,
      });
    }

    if (firstSuccess && !testAll) {
      displayWaterfallResults(results);
      displayFinalSummary(results, totalStartTime, firstSuccess);
      return;
    }
  }

  // Step 4: Try PubMed (abstract only)
  if (options.pmid) {
    console.log('\n[4/4] Trying PubMed...');
    const startTime = Date.now();

    try {
      const text = await retrieveAbstractFromPubMed(options.pmid);
      const duration = Date.now() - startTime;

      if (text) {
        displaySuccess(`SUCCESS (${duration}ms, ${text.length} chars)`);
        results.push({
          source: 'PUBMED',
          success: true,
          duration,
          textLength: text.length,
        });
        if (!firstSuccess) firstSuccess = 'PUBMED';
      } else {
        displayError(`FAILED (${duration}ms)`);
        results.push({
          source: 'PUBMED',
          success: false,
          duration,
          textLength: null,
          error: 'No text returned',
        });
      }
    } catch (error) {
      const duration = Date.now() - startTime;
      const errorMsg = error instanceof Error ? error.message : 'Unknown error';
      displayError(`ERROR (${duration}ms): ${errorMsg}`);
      results.push({
        source: 'PUBMED',
        success: false,
        duration,
        textLength: null,
        error: errorMsg,
      });
    }
  }

  displayWaterfallResults(results);
  displayFinalSummary(results, totalStartTime, firstSuccess);
}

function displayFinalSummary(
  results: WaterfallResult[],
  totalStartTime: number,
  firstSuccess: string | null
) {
  const totalDuration = Date.now() - totalStartTime;
  const successCount = results.filter(r => r.success).length;
  const avgDuration = results.reduce((sum, r) => sum + r.duration, 0) / results.length;

  displaySummary({
    'First success': firstSuccess || 'None',
    'Success rate': `${successCount}/${results.length}`,
    'Total duration': `${totalDuration}ms`,
    'Average per API': `${Math.round(avgDuration)}ms`,
  });

  // Identify slow APIs
  const slowApis = results.filter(r => r.duration > 3000);
  if (slowApis.length > 0) {
    console.log('\n⚠ Slow APIs (>3s):');
    slowApis.forEach(api => {
      console.log(`  - ${api.source}: ${api.duration}ms`);
    });
  }
}

// Parse command line arguments
const args = process.argv.slice(2);

if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  console.log('Usage: npm run test:waterfall -- [--doi <DOI>] [--pmid <PMID>] [--pmcid <PMCID>] [--test-all]');
  console.log('');
  console.log('Examples:');
  console.log('  npm run test:waterfall -- --doi 10.1186/1471-2105-15-293 --pmid 25176396');
  console.log('  npm run test:waterfall -- --pmcid PMC4153948');
  console.log('  npm run test:waterfall -- --doi 10.1186/1471-2105-15-293 --test-all');
  process.exit(args.length === 0 ? 1 : 0);
}

const options: WaterfallTestOptions = {};

for (let i = 0; i < args.length; i++) {
  if (args[i] === '--doi') {
    options.doi = args[++i];
  } else if (args[i] === '--pmid') {
    options.pmid = args[++i];
  } else if (args[i] === '--pmcid') {
    options.pmcid = args[++i];
  } else if (args[i] === '--test-all') {
    options.testAll = true;
  }
}

if (!options.doi && !options.pmid && !options.pmcid) {
  console.error('Error: At least one of --doi, --pmid, or --pmcid is required');
  process.exit(1);
}

testWaterfall(options);
