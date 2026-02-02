/**
 * Test different OpenAI models to find the fastest for manuscript parsing
 * Run this to compare performance of different models
 */

import { getOpenAIClient } from './openai-client';

const SAMPLE_MANUSCRIPT = `
Introduction

Recent advances in AI have revolutionized natural language processing [1]. Multiple studies confirm this trend [2,3]. The methodology was validated [4].

Methods

We followed established protocols [1]. Statistical analysis was performed [5].

References

1. Smith J (2023). AI Advances. Nature 600:123-145. doi:10.1038/nature12345
2. Jones M (2022). NLP Trends. Science 375:234-250. PMID: 31234567
3. Brown K (2024). Machine Learning. Cell 185:456-470.
4. Lee C (2021). Protocols. JAMA 320:1234-1245.
5. Taylor R (2022). Statistics. Stats Med 41:1800-1820.
`;

const MODELS_TO_TEST = [
  'gpt-4o',          // Latest GPT-4 Optimized
  'gpt-4o-mini',     // Smaller, faster GPT-4o
  'gpt-4-turbo',     // GPT-4 Turbo
  'gpt-3.5-turbo',   // Fastest, cheapest
];

export async function testModelPerformance() {
  console.log('\n=== OpenAI Model Performance Test ===\n');
  console.log('Testing manuscript parsing with different models...\n');

  const results: any[] = [];

  for (const model of MODELS_TO_TEST) {
    console.log(`Testing ${model}...`);

    try {
      const startTime = Date.now();

      const openai = getOpenAIClient();
      const response = await openai.chat.completions.create({
        model,
        messages: [
          {
            role: 'system',
            content: 'Extract references and citations from manuscripts. Output JSON.',
          },
          {
            role: 'user',
            content: `Extract references and citations from this manuscript:

${SAMPLE_MANUSCRIPT}

Output JSON with "references" and "citations" arrays.`,
          },
        ],
        response_format: { type: 'json_object' },
        temperature: 0,
        max_tokens: 4000,
      });

      const duration = Date.now() - startTime;
      const inputTokens = response.usage?.prompt_tokens || 0;
      const outputTokens = response.usage?.completion_tokens || 0;
      const totalTokens = response.usage?.total_tokens || 0;

      results.push({
        model,
        duration,
        inputTokens,
        outputTokens,
        totalTokens,
        success: true,
      });

      console.log(`✓ ${model}: ${duration}ms (${totalTokens} tokens)`);

    } catch (error: any) {
      console.log(`✗ ${model}: ${error.message}`);
      results.push({
        model,
        error: error.message,
        success: false,
      });
    }

    // Small delay between requests
    await new Promise(resolve => setTimeout(resolve, 1000));
  }

  console.log('\n=== Results Summary ===\n');

  const successful = results.filter(r => r.success);
  if (successful.length > 0) {
    successful.sort((a, b) => a.duration - b.duration);

    console.log('Models ranked by speed (fastest first):\n');
    successful.forEach((r, i) => {
      console.log(`${i + 1}. ${r.model.padEnd(20)} ${r.duration}ms (${r.totalTokens} tokens)`);
    });

    console.log(`\n✅ RECOMMENDED: ${successful[0].model} (${successful[0].duration}ms)`);
  }

  const failed = results.filter(r => !r.success);
  if (failed.length > 0) {
    console.log('\nFailed models:');
    failed.forEach(r => {
      console.log(`  ✗ ${r.model}: ${r.error}`);
    });
  }

  return results;
}

// Run test if called directly
if (require.main === module) {
  testModelPerformance().catch(console.error);
}
