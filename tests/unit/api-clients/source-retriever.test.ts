import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

// Mock the database
vi.mock('@/lib/db', () => ({
  db: {
    retrievedSource: {
      create: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

// Mock the API clients
vi.mock('@/lib/api/pmc-oai-client', () => ({
  retrieveFromPMC: vi.fn(),
}));

vi.mock('@/lib/api/unpaywall-client', () => ({
  retrieveFromUnpaywall: vi.fn(),
  getOpenAccessStatus: vi.fn(),
}));

vi.mock('@/lib/api/openalex-client', () => ({
  retrieveFromOpenAlexByDOI: vi.fn(),
  retrieveFromOpenAlexByPMID: vi.fn(),
}));

vi.mock('@/lib/api/pubmed-client', () => ({
  retrieveAbstractFromPubMed: vi.fn(),
}));

import { retrieveSourceForReference } from '@/lib/verification/source-retriever';
import { db } from '@/lib/db';
import { retrieveFromPMC } from '@/lib/api/pmc-oai-client';
import { retrieveFromUnpaywall, getOpenAccessStatus } from '@/lib/api/unpaywall-client';
import { retrieveFromOpenAlexByDOI, retrieveFromOpenAlexByPMID } from '@/lib/api/openalex-client';
import { retrieveAbstractFromPubMed } from '@/lib/api/pubmed-client';

describe('Source Retriever - Waterfall Logic', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Default to no cached source
    (db.retrievedSource.findFirst as any).mockResolvedValue(null);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should stop at PMC if full text is found', async () => {
    const mockReference = {
      id: 'ref-1',
      doi: '10.1234/test',
      pmid: '12345678',
      title: 'Test Article',
      authors: 'Author A',
      year: 2023,
    };

    const pmcText = 'This is full text from PMC with substantial content about methods and results.';

    (retrieveFromPMC as any).mockResolvedValue(pmcText);
    (db.retrievedSource.create as any).mockResolvedValue({
      id: 'source-1',
      cachedText: pmcText,
      retrievalStatus: 'SUCCEEDED',
    });

    const result = await retrieveSourceForReference(mockReference as any, 'run-1');

    expect(retrieveFromPMC).toHaveBeenCalledWith('12345678');
    expect(retrieveFromUnpaywall).not.toHaveBeenCalled();
    expect(retrieveFromOpenAlexByDOI).not.toHaveBeenCalled();
    expect(retrieveAbstractFromPubMed).not.toHaveBeenCalled();
    expect(result.retrievalStatus).toBe('SUCCEEDED');
  });

  it('should fall through to Unpaywall if PMC fails', async () => {
    const mockReference = {
      id: 'ref-1',
      doi: '10.1234/test',
      pmid: '12345678',
      title: 'Test Article',
      authors: 'Author A',
      year: 2023,
    };

    const unpaywallText = 'Full text from Unpaywall PDF extraction.';

    (retrieveFromPMC as any).mockResolvedValue(null);
    (retrieveFromUnpaywall as any).mockResolvedValue(unpaywallText);
    (getOpenAccessStatus as any).mockResolvedValue({ isOA: true, version: 'publishedVersion' });
    (db.retrievedSource.create as any).mockResolvedValue({
      id: 'source-1',
      cachedText: unpaywallText,
      retrievalStatus: 'SUCCEEDED',
    });

    const result = await retrieveSourceForReference(mockReference as any, 'run-1');

    expect(retrieveFromPMC).toHaveBeenCalledWith('12345678');
    expect(retrieveFromUnpaywall).toHaveBeenCalledWith('10.1234/test');
    expect(retrieveFromOpenAlexByDOI).not.toHaveBeenCalled();
    expect(result.retrievalStatus).toBe('SUCCEEDED');
  });

  it('should fall through to OpenAlex if PMC and Unpaywall fail', async () => {
    const mockReference = {
      id: 'ref-1',
      doi: '10.1234/test',
      pmid: '12345678',
      title: 'Test Article',
      authors: 'Author A',
      year: 2023,
    };

    const openAlexText = 'Abstract from OpenAlex inverted index.';

    (retrieveFromPMC as any).mockResolvedValue(null);
    (retrieveFromUnpaywall as any).mockResolvedValue(null);
    (getOpenAccessStatus as any).mockResolvedValue({ isOA: false });
    (retrieveFromOpenAlexByDOI as any).mockResolvedValue(openAlexText);
    (db.retrievedSource.create as any).mockResolvedValue({
      id: 'source-1',
      cachedText: openAlexText,
      retrievalStatus: 'SUCCEEDED',
    });

    const result = await retrieveSourceForReference(mockReference as any, 'run-1');

    expect(retrieveFromPMC).toHaveBeenCalledWith('12345678');
    expect(retrieveFromUnpaywall).toHaveBeenCalledWith('10.1234/test');
    expect(retrieveFromOpenAlexByDOI).toHaveBeenCalledWith('10.1234/test');
    expect(result.retrievalStatus).toBe('SUCCEEDED');
  });

  it('should use PubMed as last resort', async () => {
    const mockReference = {
      id: 'ref-1',
      doi: '10.1234/test',
      pmid: '12345678',
      title: 'Test Article',
      authors: 'Author A',
      year: 2023,
    };

    const pubmedText = 'Abstract from PubMed.';

    (retrieveFromPMC as any).mockResolvedValue(null);
    (retrieveFromUnpaywall as any).mockResolvedValue(null);
    (getOpenAccessStatus as any).mockResolvedValue({ isOA: false });
    (retrieveFromOpenAlexByDOI as any).mockResolvedValue(null);
    (retrieveFromOpenAlexByPMID as any).mockResolvedValue(null);
    (retrieveAbstractFromPubMed as any).mockResolvedValue(pubmedText);
    (db.retrievedSource.create as any).mockResolvedValue({
      id: 'source-1',
      cachedText: pubmedText,
      retrievalStatus: 'SUCCEEDED',
    });

    const result = await retrieveSourceForReference(mockReference as any, 'run-1');

    expect(retrieveFromPMC).toHaveBeenCalled();
    expect(retrieveFromUnpaywall).toHaveBeenCalled();
    expect(retrieveFromOpenAlexByDOI).toHaveBeenCalled();
    expect(retrieveAbstractFromPubMed).toHaveBeenCalledWith('12345678');
    expect(result.retrievalStatus).toBe('SUCCEEDED');
  });

  it('should mark as NOT_FOUND if all sources fail', async () => {
    const mockReference = {
      id: 'ref-1',
      doi: '10.1234/test',
      pmid: '12345678',
      title: 'Test Article',
      authors: 'Author A',
      year: 2023,
    };

    (retrieveFromPMC as any).mockResolvedValue(null);
    (retrieveFromUnpaywall as any).mockResolvedValue(null);
    (getOpenAccessStatus as any).mockResolvedValue({ isOA: false });
    (retrieveFromOpenAlexByDOI as any).mockResolvedValue(null);
    (retrieveFromOpenAlexByPMID as any).mockResolvedValue(null);
    (retrieveAbstractFromPubMed as any).mockResolvedValue(null);
    (db.retrievedSource.create as any).mockResolvedValue({
      id: 'source-1',
      cachedText: null,
      retrievalStatus: 'NOT_FOUND',
    });

    const result = await retrieveSourceForReference(mockReference as any, 'run-1');

    expect(result.retrievalStatus).toBe('NOT_FOUND');
  });

  it('should use cached source if available', async () => {
    const mockReference = {
      id: 'ref-1',
      doi: '10.1234/test',
      pmid: '12345678',
      title: 'Test Article',
      authors: 'Author A',
      year: 2023,
    };

    const cachedSource = {
      id: 'cached-1',
      cachedText: 'Cached full text',
      retrievalStatus: 'SUCCEEDED',
    };

    (db.retrievedSource.findFirst as any).mockResolvedValue(cachedSource);

    const result = await retrieveSourceForReference(mockReference as any, 'run-1');

    expect(result).toEqual(cachedSource);
    expect(retrieveFromPMC).not.toHaveBeenCalled();
    expect(retrieveFromUnpaywall).not.toHaveBeenCalled();
  });

  it('should handle errors gracefully', async () => {
    const mockReference = {
      id: 'ref-1',
      doi: '10.1234/test',
      pmid: '12345678',
      title: 'Test Article',
      authors: 'Author A',
      year: 2023,
    };

    (retrieveFromPMC as any).mockRejectedValue(new Error('PMC API error'));
    (retrieveFromUnpaywall as any).mockRejectedValue(new Error('Unpaywall error'));
    (getOpenAccessStatus as any).mockResolvedValue({ isOA: false });
    (retrieveFromOpenAlexByDOI as any).mockRejectedValue(new Error('OpenAlex error'));
    (retrieveFromOpenAlexByPMID as any).mockResolvedValue(null);
    (retrieveAbstractFromPubMed as any).mockResolvedValue('Fallback abstract');
    (db.retrievedSource.create as any).mockResolvedValue({
      id: 'source-1',
      cachedText: 'Fallback abstract',
      retrievalStatus: 'SUCCEEDED',
    });

    const result = await retrieveSourceForReference(mockReference as any, 'run-1');

    // Should still succeed with PubMed despite errors in other sources
    expect(result.retrievalStatus).toBe('SUCCEEDED');
  });
});
