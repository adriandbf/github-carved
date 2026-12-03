/** Copy-paste snippets for the two ways to install, built from the site's own origin. */

export type Theme = 'light' | 'dark';

/** The Action release users pin to. */
export const ACTION_REF = 'adriandbf/github-carved@v1';

export interface ImageOptions {
  readonly theme?: Theme;
  readonly year?: number;
  readonly mode?: 'monthly' | 'wrapped';
}

export function carvedImageUrl(
  origin: string,
  username: string,
  options: ImageOptions = {},
): string {
  const query = new URLSearchParams();
  if (options.theme && options.theme !== 'light') query.set('theme', options.theme);
  if (options.year !== undefined) query.set('year', String(options.year));
  if (options.mode) query.set('mode', options.mode);
  const search = query.toString();
  return `${origin}/carved/${encodeURIComponent(username)}.svg${search ? `?${search}` : ''}`;
}

export function wrappedPageUrl(origin: string, username: string, year: number): string {
  return `${origin}/wrapped/${encodeURIComponent(username)}/${year}`;
}

function pictureSnippet(lightUrl: string, darkUrl: string): string {
  return [
    '<picture>',
    `  <source media="(prefers-color-scheme: dark)" srcset="${darkUrl}" />`,
    `  <img alt="GitHub Carved statue" src="${lightUrl}" />`,
    '</picture>',
  ].join('\n');
}

/** README snippet for the hosted, no-setup image (public contributions only). */
export function hostedReadmeSnippet(origin: string, username: string): string {
  return pictureSnippet(
    carvedImageUrl(origin, username),
    carvedImageUrl(origin, username, { theme: 'dark' }),
  );
}

/** README snippet for SVGs the Action pushes to the profile repo's `output` branch. */
export function actionReadmeSnippet(username: string): string {
  const base = `https://raw.githubusercontent.com/${username}/${username}/output`;
  return pictureSnippet(`${base}/carved-light.svg`, `${base}/carved-dark.svg`);
}

export const WORKFLOW_PATH = '.github/workflows/carved.yml';

/**
 * The workflow users add as `.github/workflows/carved.yml` in their profile repo. The
 * Action publishes to the `output` branch and keeps the README image up to date itself.
 */
export function actionWorkflowYaml(): string {
  return `name: GitHub Carved
on:
  schedule:
    - cron: "17 6 * * *" # daily
  workflow_dispatch:
  push:
    paths: [${WORKFLOW_PATH}] # also runs once, right after you add this file
permissions:
  contents: write
jobs:
  carve:
    runs-on: ubuntu-latest
    steps:
      - uses: ${ACTION_REF}
        with:
          update_readme: true
`;
}

/** Opens GitHub's new-file page in the profile repo with the workflow filled in. */
export function installWorkflowUrl(username: string): string {
  const query = new URLSearchParams({ filename: WORKFLOW_PATH, value: actionWorkflowYaml() });
  return `https://github.com/${encodeURIComponent(username)}/${encodeURIComponent(username)}/new/main?${query.toString()}`;
}

/** Creates the special `<username>/<username>` repository GitHub shows on the profile. */
export function createProfileRepoUrl(username: string): string {
  return `https://github.com/new?${new URLSearchParams({ name: username, visibility: 'public' }).toString()}`;
}
