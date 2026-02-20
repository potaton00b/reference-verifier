import fs from 'fs';
import path from 'path';

export interface TestFixture {
  id: string;
  category: 'FULL_TEXT_AVAILABLE' | 'ABSTRACT_ONLY' | 'PDF_AVAILABLE' | 'NOT_FOUND' | 'PAYWALLED';
  doi: string | null;
  pmid: string | null;
  pmcid?: string | null;
  title: string;
  expectedSource: string | null;
  expectedMinLength: number;
  hasFullText: boolean;
}

interface FixturesData {
  fixtures: TestFixture[];
}

let cachedFixtures: TestFixture[] | null = null;

/**
 * Load test fixtures from JSON file
 * @param category Optional category filter
 * @returns Array of test fixtures
 */
export function loadFixtures(category?: TestFixture['category']): TestFixture[] {
  if (!cachedFixtures) {
    const fixturesPath = path.join(process.cwd(), 'tests', 'fixtures', 'test-fixtures.json');
    const data = fs.readFileSync(fixturesPath, 'utf-8');
    const parsed: FixturesData = JSON.parse(data);
    cachedFixtures = parsed.fixtures;
  }

  if (category) {
    return cachedFixtures.filter(f => f.category === category);
  }

  return cachedFixtures;
}

/**
 * Get a specific fixture by ID
 * @param id Fixture ID
 * @returns Test fixture or null if not found
 */
export function getFixture(id: string): TestFixture | null {
  const fixtures = loadFixtures();
  return fixtures.find(f => f.id === id) || null;
}

/**
 * Validate fixture structure
 * @param fixture Fixture to validate
 * @returns True if valid
 */
export function validateFixture(fixture: TestFixture): boolean {
  if (!fixture.id || !fixture.category || !fixture.title) {
    return false;
  }

  if (!fixture.doi && !fixture.pmid) {
    return false;
  }

  return true;
}

/**
 * Get all fixture IDs
 * @returns Array of fixture IDs
 */
export function getFixtureIds(): string[] {
  const fixtures = loadFixtures();
  return fixtures.map(f => f.id);
}
