import { describe, expect, it } from 'vitest';

import {
  actionReadmeSnippet,
  actionWorkflowYaml,
  carvedImageUrl,
  createProfileRepoUrl,
  hostedReadmeSnippet,
  installWorkflowUrl,
  wrappedPageUrl,
} from '../lib/snippets';

const ORIGIN = 'https://carved.example';

describe('carvedImageUrl', () => {
  it('omits default options', () => {
    expect(carvedImageUrl(ORIGIN, 'adrian')).toBe('https://carved.example/carved/adrian.svg');
  });

  it('adds theme, year and mode', () => {
    expect(carvedImageUrl(ORIGIN, 'adrian', { theme: 'dark', year: 2025, mode: 'wrapped' })).toBe(
      'https://carved.example/carved/adrian.svg?theme=dark&year=2025&mode=wrapped',
    );
  });
});

describe('snippets', () => {
  it('builds the hosted picture snippet with both themes', () => {
    expect(hostedReadmeSnippet(ORIGIN, 'adrian')).toBe(
      [
        '<picture>',
        '  <source media="(prefers-color-scheme: dark)" srcset="https://carved.example/carved/adrian.svg?theme=dark" />',
        '  <img alt="GitHub Carved statue" src="https://carved.example/carved/adrian.svg" />',
        '</picture>',
      ].join('\n'),
    );
  });

  it('points the Action snippet at the output branch', () => {
    expect(actionReadmeSnippet('adrian')).toContain(
      'https://raw.githubusercontent.com/adrian/adrian/output/carved-dark.svg',
    );
  });

  it('is a short workflow that runs on add, daily and on demand, and keeps the README updated', () => {
    const yaml = actionWorkflowYaml();
    expect(yaml).toContain('- uses: adriandbf/github-carved@v1');
    expect(yaml).toContain('update_readme: true');
    expect(yaml).toContain('paths: [.github/workflows/carved.yml]');
    expect(yaml).toContain('workflow_dispatch:');
    expect(yaml).toContain('contents: write');
    expect(yaml).not.toContain('ghaction-github-pages');
    expect(yaml.trim().split('\n').length).toBeLessThanOrEqual(16);
  });

  it('opens GitHub with the workflow filled in for a one-click install', () => {
    const url = new URL(installWorkflowUrl('adrian'));
    expect(url.origin + url.pathname).toBe('https://github.com/adrian/adrian/new/main');
    expect(url.searchParams.get('filename')).toBe('.github/workflows/carved.yml');
    expect(url.searchParams.get('value')).toBe(actionWorkflowYaml());
  });

  it('links to creating the profile repository', () => {
    expect(createProfileRepoUrl('adrian')).toBe(
      'https://github.com/new?name=adrian&visibility=public',
    );
  });

  it('links the Wrapped page', () => {
    expect(wrappedPageUrl(ORIGIN, 'adrian', 2026)).toBe(
      'https://carved.example/wrapped/adrian/2026',
    );
  });
});
