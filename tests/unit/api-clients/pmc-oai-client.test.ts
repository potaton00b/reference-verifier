import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { retrieveFromPMC } from '@/lib/api/pmc-oai-client';

// Mock global fetch
global.fetch = vi.fn();

describe('PMC OAI-PMH Client', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should retrieve full text for valid PMCID', async () => {
    const mockXML = `<?xml version="1.0" encoding="UTF-8"?>
<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/">
  <GetRecord>
    <record>
      <metadata>
        <article>
          <front>
            <article-meta>
              <title-group>
                <article-title>Sample Article</article-title>
              </title-group>
              <abstract>This is a sample abstract for testing purposes.</abstract>
            </article-meta>
          </front>
          <body>
            <sec>
              <title>Introduction</title>
              <p>This is the introduction section with substantial text content.</p>
            </sec>
            <sec>
              <title>Methods</title>
              <p>This section describes the methods used in the study.</p>
            </sec>
            <sec>
              <title>Results</title>
              <p>The results of the study are presented here with detailed findings.</p>
            </sec>
          </body>
        </article>
      </metadata>
    </record>
  </GetRecord>
</OAI-PMH>`;

    (global.fetch as any).mockResolvedValueOnce({
      ok: true,
      text: async () => mockXML,
    });

    const result = await retrieveFromPMC('PMC4153948');

    expect(result).toBeTruthy();
    expect(result!.length).toBeGreaterThan(100);
    expect(result).toContain('Sample Article');
    expect(result).toContain('abstract');
    expect(result).toContain('Introduction');
  });

  it('should return null for non-existent PMCID', async () => {
    const mockErrorXML = `<?xml version="1.0" encoding="UTF-8"?>
<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/">
  <error code="idDoesNotExist">No matching identifier</error>
</OAI-PMH>`;

    (global.fetch as any).mockResolvedValueOnce({
      ok: true,
      text: async () => mockErrorXML,
    });

    const result = await retrieveFromPMC('PMC9999999999');
    expect(result).toBeNull();
  });

  it('should handle network errors gracefully', async () => {
    (global.fetch as any).mockRejectedValueOnce(new Error('Network error'));

    const result = await retrieveFromPMC('PMC4153948');
    expect(result).toBeNull();
  });

  it('should handle malformed XML', async () => {
    const malformedXML = 'This is not valid XML <unclosed>';

    (global.fetch as any).mockResolvedValueOnce({
      ok: true,
      text: async () => malformedXML,
    });

    const result = await retrieveFromPMC('PMC4153948');
    expect(result).toBeNull();
  });

  it('should accept PMCID with or without PMC prefix', async () => {
    const mockXML = `<?xml version="1.0" encoding="UTF-8"?>
<OAI-PMH xmlns="http://www.openarchives.org/OAI/2.0/">
  <GetRecord>
    <record>
      <metadata>
        <article>
          <front>
            <article-meta>
              <title-group>
                <article-title>Test</article-title>
              </title-group>
            </article-meta>
          </front>
        </article>
      </metadata>
    </record>
  </GetRecord>
</OAI-PMH>`;

    (global.fetch as any).mockResolvedValue({
      ok: true,
      text: async () => mockXML,
    });

    // Test with PMC prefix
    const result1 = await retrieveFromPMC('PMC4153948');
    expect(result1).toBeTruthy();

    // Test without PMC prefix (should be added automatically)
    const result2 = await retrieveFromPMC('4153948');
    expect(result2).toBeTruthy();
  });
});
