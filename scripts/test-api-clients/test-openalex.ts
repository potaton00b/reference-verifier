#!/usr/bin/env tsx

import { retrieveFromOpenAlexByDOI, retrieveFromOpenAlexByPMID } from '../../src/lib/api/openalex-client';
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

async function testOpenAlex(identifier: string, type: 'doi' | 'pmid') {
  displayHeader('Testing OpenAlex Client');
  displayInfo(`${type.toUpperCase()}: ${identifier}`);

  const startTime = Date.now();
  let text: string | null = null;

  try {
    displayInfo(`Fetching text from OpenAlex (using ${type})...`);

    if (type === 'doi') {
      text = await retrieveFromOpenAlexByDOI(identifier);
    } else {
      text = await retrieveFromOpenAlexByPMID(identifier);
    }

    const duration = Date.now() - startTime;

    if (text) {
      displaySuccess('Text retrieved successfully');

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

      const safeFilename = identifier.replace(/[^a-zA-Z0-9]/g, '_');
      const outputPath = path.join(outputDir, `openalex-${type}-${safeFilename}.txt`);
      fs.writeFileSync(outputPath, text, 'utf-8');
      displayInfo(`Text saved to: ${outputPath}`);

      displayInfo('Note: OpenAlex typically returns abstracts or inverted index text');
    } else {
      const duration = Date.now() - startTime;
      displayError('No text retrieved (null response)');
      console.log('\n' + displayTiming(duration));
      displayInfo('This may indicate the article is not in OpenAlex database');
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
  console.error('Usage: npm run test:openalex -- [--doi|--pmid] <identifier>');
  console.error('Example: npm run test:openalex -- --doi 10.1186/1471-2105-15-293');
  console.error('Example: npm run test:openalex -- --pmid 25176396');
  process.exit(1);
}

let type: 'doi' | 'pmid' = 'doi';
let identifier: string;

if (args[0] === '--doi' || args[0] === '--pmid') {
  type = args[0].substring(2) as 'doi' | 'pmid';
  identifier = args[1];
} else {
  // Default to DOI if no flag specified
  identifier = args[0];
}

if (!identifier) {
  console.error('Error: Identifier is required');
  process.exit(1);
}

testOpenAlex(identifier, type);
