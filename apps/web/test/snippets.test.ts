import { describe, expect, it } from 'vitest';

import {
  actionReadmeSnippet,
  actionWorkflowYaml,
  carvedImageUrl,
  hostedReadmeSnippet,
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

  it('pins the workflow to the v1 Action and keeps GitHub expressions intact', () => {
    const yaml = actionWorkflowYaml();
    expect(yaml).toContain('- uses: adriandbf/github-carved@v1');
    expect(yaml).toContain('github_user_name: ${{ github.repository_owner }}');
    expect(yaml).toContain('GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}');
    expect(yaml).toContain('target_branch: output');
  });

  it('links the Wrapped page', () => {
    expect(wrappedPageUrl(ORIGIN, 'adrian', 2026)).toBe(
      'https://carved.example/wrapped/adrian/2026',
    );
  });
});
