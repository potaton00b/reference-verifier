import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { retrieveFromOpenAlexByDOI, retrieveFromOpenAlexByPMID } from '@/lib/api/openalex-client';

// Mock global fetch
global.fetch = vi.fn();

describe('OpenAlex Client', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('retrieveFromOpenAlexByDOI', () => {
    it('should decode inverted index abstract successfully', async () => {
      const mockResponse = {
        id: 'https://openalex.org/W123456789',
        title: 'Sample Research Article',
        abstract_inverted_index: {
          'This': [0],
          'is': [1, 5],
          'a': [2],
          'test': [3],
          'abstract.': [4],
          'It': [6],
          'contains': [7],
          'text.': [8],
        },
      };

      (global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await retrieveFromOpenAlexByDOI('10.1234/test');

      expect(result).toBeTruthy();
      expect(result).toContain('This is a test abstract');
      expect(result).toContain('It is contains text');
    });

    it('should return null when abstract is not available', async () => {
      const mockResponse = {
        id: 'https://openalex.org/W123456789',
        title: 'Article Without Abstract',
        abstract_inverted_index: null,
      };

      (global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await retrieveFromOpenAlexByDOI('10.1234/test');
      expect(result).toBeNull();
    });

    it('should return null for non-existent DOI', async () => {
      (global.fetch as any).mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

      const result = await retrieveFromOpenAlexByDOI('10.9999/invalid');
      expect(result).toBeNull();
    });

    it('should handle network errors gracefully', async () => {
      (global.fetch as any).mockRejectedValueOnce(new Error('Network error'));

      const result = await retrieveFromOpenAlexByDOI('10.1234/test');
      expect(result).toBeNull();
    });

    it('should handle malformed inverted index', async () => {
      const mockResponse = {
        id: 'https://openalex.org/W123456789',
        title: 'Malformed Data',
        abstract_inverted_index: 'This is not an object',
      };

      (global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await retrieveFromOpenAlexByDOI('10.1234/test');
      expect(result).toBeNull();
    });
  });

  describe('retrieveFromOpenAlexByPMID', () => {
    it('should retrieve by PMID successfully', async () => {
      const mockResponse = {
        id: 'https://openalex.org/W123456789',
        title: 'PubMed Article',
        abstract_inverted_index: {
          'Background:': [0],
          'This': [1],
          'study': [2],
          'examines': [3],
          'something.': [4],
        },
      };

      (global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await retrieveFromOpenAlexByPMID('12345678');

      expect(result).toBeTruthy();
      expect(result).toContain('Background');
      expect(result).toContain('study');
    });

    it('should return null for non-existent PMID', async () => {
      (global.fetch as any).mockResolvedValueOnce({
        ok: false,
        status: 404,
      });

      const result = await retrieveFromOpenAlexByPMID('99999999');
      expect(result).toBeNull();
    });

    it('should handle empty inverted index', async () => {
      const mockResponse = {
        id: 'https://openalex.org/W123456789',
        title: 'Empty Abstract',
        abstract_inverted_index: {},
      };

      (global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await retrieveFromOpenAlexByPMID('12345678');
      expect(result).toBeNull();
    });
  });

  describe('Inverted Index Decoding', () => {
    it('should correctly order words with multiple positions', async () => {
      const mockResponse = {
        id: 'https://openalex.org/W123456789',
        title: 'Test',
        abstract_inverted_index: {
          'The': [0, 10],
          'quick': [1],
          'brown': [2],
          'fox': [3],
          'jumps.': [4],
          'lazy': [9],
          'dog': [11],
          'sleeps.': [12],
        },
      };

      (global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await retrieveFromOpenAlexByDOI('10.1234/test');

      expect(result).toBeTruthy();
      expect(result).toContain('The quick brown fox jumps');
      expect(result).toContain('lazy The dog sleeps');
    });

    it('should handle gaps in position indices', async () => {
      const mockResponse = {
        id: 'https://openalex.org/W123456789',
        title: 'Test',
        abstract_inverted_index: {
          'Word': [0, 5, 10],
          'at': [2],
          'positions.': [3],
        },
      };

      (global.fetch as any).mockResolvedValueOnce({
        ok: true,
        json: async () => mockResponse,
      });

      const result = await retrieveFromOpenAlexByDOI('10.1234/test');

      expect(result).toBeTruthy();
      // Should handle gaps gracefully
      expect(result.split(/\s+/).length).toBeGreaterThan(0);
    });
  });
});
