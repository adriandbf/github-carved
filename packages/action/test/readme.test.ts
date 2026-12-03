import { describe, expect, it } from 'vitest';

import {
  README_END,
  README_START,
  readmeSection,
  updateReadme,
  upsertReadmeSection,
} from '../src/readme';
import { fakeRepo } from './fake-repo';

const images = {
  light: 'https://x/light.svg',
  dark: 'https://x/dark.svg',
  any: 'https://x/light.svg',
};

describe('readmeSection', () => {
  it('uses a picture element for a light/dark pair', () => {
    const section = readmeSection(images);
    expect(section.startsWith(README_START)).toBe(true);
    expect(section.endsWith(README_END)).toBe(true);
    expect(section).toContain(
      '<source media="(prefers-color-scheme: dark)" srcset="https://x/dark.svg" />',
    );
    expect(section).toContain('src="https://x/light.svg"');
  });

  it('falls back to a single image', () => {
    const section = readmeSection({ light: null, dark: null, any: 'https://x/auto.svg' });
    expect(section).not.toContain('<picture>');
    expect(section).toContain('src="https://x/auto.svg"');
  });

  it('needs an SVG', () => {
    expect(() => readmeSection({ light: null, dark: null, any: null })).toThrow(
      /at least one \.svg output/,
    );
  });
});

describe('upsertReadmeSection', () => {
  const section = readmeSection(images);

  it('appends the section once, then replaces it in place', () => {
    const first = upsertReadmeSection('# Hi Adrian\n\nIntro\n', section);
    expect(first).toBe(`# Hi Adrian\n\nIntro\n\n${section}\n`);
    expect(upsertReadmeSection(first, section)).toBe(first);
    const moved = upsertReadmeSection(`${README_START}\nold\n${README_END}\n\n# Footer\n`, section);
    expect(moved).toBe(`${section}\n\n# Footer\n`);
  });

  it('starts an empty README with the section', () => {
    expect(upsertReadmeSection('', section)).toBe(`${section}\n`);
  });
});

describe('updateReadme', () => {
  it('commits the section, and does nothing when it is already there', async () => {
    const repo = fakeRepo({ readme: '# Hi Adrian\n' });
    expect(await updateReadme(repo.api, readmeSection(images))).toBe(true);
    expect(repo.readme()).toContain(README_START);
    expect(await updateReadme(repo.api, readmeSection(images))).toBe(false);
  });

  it('creates a README when the repository has none', async () => {
    const repo = fakeRepo({ readme: null });
    expect(await updateReadme(repo.api, readmeSection(images))).toBe(true);
    expect(repo.readme()).toBe(`${readmeSection(images)}\n`);
  });
});
