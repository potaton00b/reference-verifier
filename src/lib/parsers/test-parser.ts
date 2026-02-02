/**
 * Simple test for the LLM parser
 * This file can be imported and called from a route handler or API endpoint
 */

import { parseManuscript } from './index';

const sampleManuscript = `
Introduction

Recent studies have shown significant results in cancer treatment [1]. Multiple studies agree on this approach [2,3]. The methodology was validated through rigorous testing [4].

Methods

We followed established protocols for data collection [1]. Statistical analysis was performed using standard methods [5].

Results

The results demonstrated significant improvements compared to control groups [2]. These findings align with previous research [3,4].

References

1. Smith J, Jones M (2020). Novel Approaches to Cancer Treatment. Nature 583(7818):123-145. doi:10.1038/nature12345
2. Doe J (2019). Statistical Methods in Clinical Research. Science 365(6450):234-240. PMID: 31234567
3. Brown A, Wilson K (2021). Treatment Efficacy in Oncology. Cell 184(5):567-580. doi:10.1016/j.cell.2021.01.001
4. Lee C, Park S (2018). Clinical Trial Protocols. JAMA 320(15):1234-1245. https://jamanetwork.com/example
5. Taylor R (2022). Advanced Statistical Analysis. Statistics in Medicine 41(10):1800-1820.
`;

export async function testParser() {
  console.log('Testing LLM Parser...\n');
  console.log('Sample manuscript length:', sampleManuscript.length, 'characters\n');

  try {
    console.log('Parsing manuscript...\n');
    const result = await parseManuscript(sampleManuscript);

    console.log('Parse Status:', result.parseStatus);
    console.log('References found:', result.references.length);
    console.log('Citations found:', result.citations.length);
    console.log('Links created:', result.links.length);

    console.log('\n--- Sample Reference ---');
    if (result.references[0]) {
      const ref = result.references[0];
      console.log('Authors:', ref.authors);
      console.log('Title:', ref.title);
      console.log('Journal:', ref.journal);
      console.log('Year:', ref.year);
      console.log('DOI:', ref.doi);
    }

    console.log('\n--- Sample Citation ---');
    if (result.citations[0]) {
      const cit = result.citations[0];
      console.log('Text:', cit.citationText);
      console.log('Claim:', cit.claimSnippet?.substring(0, 100) + '...');
      console.log('Linking status:', (cit.metadata as any)?.linkingStatus);
    }

    console.log('\n✅ Test completed successfully!');
    return result;

  } catch (error) {
    console.error('\n❌ Test failed:', error);
    if (error instanceof Error) {
      console.error('Message:', error.message);
    }
    throw error;
  }
}
