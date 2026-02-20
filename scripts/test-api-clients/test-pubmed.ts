#!/usr/bin/env tsx

import { retrieveAbstractFromPubMed } from '../../src/lib/api/pubmed-client';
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

async function testPubMed(pmid: string) {
  displayHeader('Testing PubMed Client');
  displayInfo(`PMID: ${pmid}`);

  const startTime = Date.now();
  let text: string | null = null;

  try {
    displayInfo('Fetching abstract from PubMed...');
    text = await retrieveAbstractFromPubMed(pmid);
    const duration = Date.now() - startTime;

    if (text) {
      displaySuccess('Abstract retrieved successfully');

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

      const outputPath = path.join(outputDir, `pubmed-${pmid}.txt`);
      fs.writeFileSync(outputPath, text, 'utf-8');
      displayInfo(`Abstract saved to: ${outputPath}`);

      displayInfo('Note: PubMed typically returns only abstracts, not full text');
    } else {
      const duration = Date.now() - startTime;
      displayError('No text retrieved (null response)');
      console.log('\n' + displayTiming(duration));
      displayInfo('This may indicate the PMID is invalid or abstract is not available');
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
  console.error('Usage: npm run test:pubmed -- <PMID>');
  console.error('Example: npm run test:pubmed -- 25176396');
  process.exit(1);
}

const pmid = args[0];
testPubMed(pmid);
