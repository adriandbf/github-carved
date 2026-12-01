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

/** The workflow users add as `.github/workflows/carved.yml` in their profile repo. */
export function actionWorkflowYaml(): string {
  return `name: GitHub Carved
on:
  schedule:
    - cron: "17 6 * * *" # daily; cheap and keeps the repo active
  workflow_dispatch:
permissions:
  contents: write
jobs:
  carve:
    runs-on: ubuntu-latest
    steps:
      - uses: ${ACTION_REF}
        with:
          github_user_name: \${{ github.repository_owner }}
          outputs: |
            dist/carved-light.svg
            dist/carved-dark.svg?theme=dark
      - uses: crazy-max/ghaction-github-pages@v4
        with:
          target_branch: output
          build_dir: dist
        env:
          GITHUB_TOKEN: \${{ secrets.GITHUB_TOKEN }}
`;
}
