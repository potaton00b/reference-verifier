#!/usr/bin/env tsx

import { retrieveFromUnpaywall } from '../../src/lib/api/unpaywall-client';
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

async function testUnpaywall(doi: string) {
  displayHeader('Testing Unpaywall Client');
  displayInfo(`DOI: ${doi}`);

  const startTime = Date.now();
  let text: string | null = null;

  try {
    displayInfo('Fetching full text from Unpaywall (may include PDF download)...');
    text = await retrieveFromUnpaywall(doi);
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

      const safeFilename = doi.replace(/[^a-zA-Z0-9]/g, '_');
      const outputPath = path.join(outputDir, `unpaywall-${safeFilename}.txt`);
      fs.writeFileSync(outputPath, text, 'utf-8');
      displayInfo(`Full text saved to: ${outputPath}`);
    } else {
      const duration = Date.now() - startTime;
      displayError('No text retrieved (null response)');
      console.log('\n' + displayTiming(duration));
      displayInfo('This may indicate no open access version is available');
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
  console.error('Usage: npm run test:unpaywall -- <DOI>');
  console.error('Example: npm run test:unpaywall -- 10.1186/1471-2105-15-293');
  process.exit(1);
}

const doi = args[0];
testUnpaywall(doi);
