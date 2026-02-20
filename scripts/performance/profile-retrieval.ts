#!/usr/bin/env tsx

import { loadFixtures, getFixture, type TestFixture } from '../utils/fixtures-loader';
import { retrieveFromPMC } from '../../src/lib/api/pmc-oai-client';
import { retrieveFromUnpaywall } from '../../src/lib/api/unpaywall-client';
import { retrieveFromOpenAlexByDOI, retrieveFromOpenAlexByPMID } from '../../src/lib/api/openalex-client';
import { retrieveAbstractFromPubMed } from '../../src/lib/api/pubmed-client';
import { displayHeader, displayInfo, displaySummary, displayWarning } from '../utils/output-formatter';

interface ApiTiming {
  source: string;
  durations: number[];
  successes: number;
  failures: number;
}

async function profileRetrieval(fixtureIds?: string[]) {
  displayHeader('Performance Profiling: Source Retrieval');

  let fixtures: TestFixture[];

  if (fixtureIds && fixtureIds.length > 0) {
    fixtures = fixtureIds.map(id => getFixture(id)).filter(f => f !== null) as TestFixture[];
    if (fixtures.length === 0) {
      console.error('Error: No valid fixtures found');
      process.exit(1);
    }
  } else {
    fixtures = loadFixtures();
  }

  displayInfo(`Testing ${fixtures.length} fixtures`);

  const apiTimings: Record<string, ApiTiming> = {
    PMC_OAI: { source: 'PMC OAI-PMH', durations: [], successes: 0, failures: 0 },
    UNPAYWALL: { source: 'Unpaywall', durations: [], successes: 0, failures: 0 },
    OPENALEX: { source: 'OpenAlex', durations: [], successes: 0, failures: 0 },
    PUBMED: { source: 'PubMed', durations: [], successes: 0, failures: 0 },
  };

  for (const fixture of fixtures) {
    console.log(`\nTesting fixture: ${fixture.id} (${fixture.title})`);

    // Test PMC OAI-PMH
    if (fixture.pmcid || fixture.pmid) {
      const identifier = fixture.pmcid || fixture.pmid!;
      try {
        const start = Date.now();
        const text = await retrieveFromPMC(identifier);
        const duration = Date.now() - start;

        apiTimings.PMC_OAI.durations.push(duration);
        if (text) {
          apiTimings.PMC_OAI.successes++;
          console.log(`  PMC: ✓ ${duration}ms (${text.length} chars)`);
        } else {
          apiTimings.PMC_OAI.failures++;
          console.log(`  PMC: ✗ ${duration}ms (no text)`);
        }
      } catch (error) {
        apiTimings.PMC_OAI.failures++;
        console.log(`  PMC: ✗ ERROR`);
      }
    }

    // Test Unpaywall
    if (fixture.doi) {
      try {
        const start = Date.now();
        const text = await retrieveFromUnpaywall(fixture.doi);
        const duration = Date.now() - start;

        apiTimings.UNPAYWALL.durations.push(duration);
        if (text) {
          apiTimings.UNPAYWALL.successes++;
          console.log(`  Unpaywall: ✓ ${duration}ms (${text.length} chars)`);
        } else {
          apiTimings.UNPAYWALL.failures++;
          console.log(`  Unpaywall: ✗ ${duration}ms (no text)`);
        }
      } catch (error) {
        apiTimings.UNPAYWALL.failures++;
        console.log(`  Unpaywall: ✗ ERROR`);
      }
    }

    // Test OpenAlex
    if (fixture.doi || fixture.pmid) {
      try {
        const start = Date.now();
        let text: string | null = null;

        if (fixture.doi) {
          text = await retrieveFromOpenAlexByDOI(fixture.doi);
        } else if (fixture.pmid) {
          text = await retrieveFromOpenAlexByPMID(fixture.pmid);
        }

        const duration = Date.now() - start;

        apiTimings.OPENALEX.durations.push(duration);
        if (text) {
          apiTimings.OPENALEX.successes++;
          console.log(`  OpenAlex: ✓ ${duration}ms (${text.length} chars)`);
        } else {
          apiTimings.OPENALEX.failures++;
          console.log(`  OpenAlex: ✗ ${duration}ms (no text)`);
        }
      } catch (error) {
        apiTimings.OPENALEX.failures++;
        console.log(`  OpenAlex: ✗ ERROR`);
      }
    }

    // Test PubMed
    if (fixture.pmid) {
      try {
        const start = Date.now();
        const text = await retrieveAbstractFromPubMed(fixture.pmid);
        const duration = Date.now() - start;

        apiTimings.PUBMED.durations.push(duration);
        if (text) {
          apiTimings.PUBMED.successes++;
          console.log(`  PubMed: ✓ ${duration}ms (${text.length} chars)`);
        } else {
          apiTimings.PUBMED.failures++;
          console.log(`  PubMed: ✗ ${duration}ms (no text)`);
        }
      } catch (error) {
        apiTimings.PUBMED.failures++;
        console.log(`  PubMed: ✗ ERROR`);
      }
    }
  }

  // Display performance summary
  displayHeader('Performance Summary');

  Object.entries(apiTimings).forEach(([key, timing]) => {
    if (timing.durations.length === 0) return;

    const avg = Math.round(
      timing.durations.reduce((sum, d) => sum + d, 0) / timing.durations.length
    );
    const min = Math.min(...timing.durations);
    const max = Math.max(...timing.durations);
    const successRate = Math.round((timing.successes / (timing.successes + timing.failures)) * 100);

    console.log(`\n${timing.source}:`);
    displaySummary({
      'Average': `${avg}ms`,
      'Min': `${min}ms`,
      'Max': `${max}ms`,
      'Success Rate': `${successRate}% (${timing.successes}/${timing.successes + timing.failures})`,
      'Tests': timing.durations.length,
    });
  });

  // Recommendations
  displayHeader('Recommendations');

  Object.entries(apiTimings).forEach(([key, timing]) => {
    if (timing.durations.length === 0) return;

    const avg = timing.durations.reduce((sum, d) => sum + d, 0) / timing.durations.length;

    if (avg > 3000) {
      displayWarning(`${timing.source} is slow (avg ${Math.round(avg)}ms). Consider timeout tuning.`);
    }

    if (timing.failures > timing.successes) {
      displayWarning(`${timing.source} has low success rate (${Math.round((timing.successes / (timing.successes + timing.failures)) * 100)}%).`);
    }
  });
}

// Parse command line arguments
const args = process.argv.slice(2);

if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: npm run profile:retrieval -- [--fixtures <id1,id2,...>]');
  console.log('');
  console.log('Examples:');
  console.log('  npm run profile:retrieval');
  console.log('  npm run profile:retrieval -- --fixtures full-text-pmc,abstract-only-openalex');
  process.exit(0);
}

let fixtureIds: string[] | undefined;

const fixturesIndex = args.indexOf('--fixtures');
if (fixturesIndex !== -1 && args[fixturesIndex + 1]) {
  fixtureIds = args[fixturesIndex + 1].split(',');
}

profileRetrieval(fixtureIds);
