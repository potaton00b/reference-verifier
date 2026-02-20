#!/usr/bin/env tsx

import { retrieveFromPMC } from '../../src/lib/api/pmc-oai-client';
import {
  displayHeader,
  displaySuccess,
  displayError,
  displayInfo,
  displayTiming,
  displayCharCount,
  displayTextPreview,
  displaySummary,
} from '../utils/output-formatter';
import fs from 'fs';
import path from 'path';

async function testPMC(pmcid: string) {
  displayHeader('Testing PMC OAI-PMH Client');
  displayInfo(`PMCID: ${pmcid}`);

  const startTime = Date.now();
  let text: string | null = null;

  try {
    displayInfo('Fetching full text from PMC OAI-PMH...');
    text = await retrieveFromPMC(pmcid);
    const duration = Date.now() - startTime;

    if (text) {
      displaySuccess('Full text retrieved successfully');

      console.log('\n' + displayTiming(duration));
      console.log(displayCharCount(text.length));

      displaySummary({
        'Duration': `${duration}ms`,
        'Character count': text.length.toLocaleString(),
        'Word count (approx)': Math.round(text.split(/\s+/).length).toLocaleString(),
      });

      console.log('\n--- Preview (first 500 characters) ---');
      console.log(displayTextPreview(text, 500));

      // Save to output directory
      const outputDir = path.join(process.cwd(), 'output');
      if (!fs.existsSync(outputDir)) {
        fs.mkdirSync(outputDir, { recursive: true });
      }

      const outputPath = path.join(outputDir, `pmc-${pmcid}.txt`);
      fs.writeFileSync(outputPath, text, 'utf-8');
      displayInfo(`Full text saved to: ${outputPath}`);
    } else {
      const duration = Date.now() - startTime;
      displayError('No text retrieved (null response)');
      console.log('\n' + displayTiming(duration));
      displayInfo('This may indicate the article is not available via PMC OAI-PMH');
    }
  } catch (error) {
    const duration = Date.now() - startTime;
    displayError('Error occurred during retrieval');
    console.log('\n' + displayTiming(duration));
    console.error(error);
  }
}

// Parse command line arguments
const args = process.argv.slice(2);

if (args.length === 0) {
  console.error('Usage: npm run test:pmc -- <PMCID>');
  console.error('Example: npm run test:pmc -- PMC4153948');
  process.exit(1);
}

const pmcid = args[0].startsWith('PMC') ? args[0] : `PMC${args[0]}`;
testPMC(pmcid);
