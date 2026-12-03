import { PublishError, type RepoApi } from './repo-api';

export const README_START = '<!-- github-carved:start -->';
export const README_END = '<!-- github-carved:end -->';
const PROJECT_URL = 'https://github.com/adriandbf/github-carved';
const IMAGE_ALT = 'A marble bust carved from my GitHub contributions this year';
const IMAGE_WIDTH = 400;

export interface ReadmeImages {
  readonly light: string | null;
  readonly dark: string | null;
  /** An SVG that switches theme by itself, used when there's no light/dark pair. */
  readonly any: string | null;
}

/** The README section, wrapped in markers so later runs can find and replace it. */
export function readmeSection(images: ReadmeImages): string {
  const main = images.light ?? images.any ?? images.dark;
  if (!main) throw new PublishError('update_readme needs at least one .svg output.');
  const picture =
    images.light && images.dark
      ? [
          '  <picture>',
          `    <source media="(prefers-color-scheme: dark)" srcset="${images.dark}" />`,
          `    <img alt="${IMAGE_ALT}" src="${images.light}" width="${IMAGE_WIDTH}" />`,
          '  </picture>',
        ]
      : [`  <img alt="${IMAGE_ALT}" src="${main}" width="${IMAGE_WIDTH}" />`];
  return [
    README_START,
    '### My year, carved',
    '',
    `<a href="${PROJECT_URL}">`,
    ...picture,
    '</a>',
    README_END,
  ].join('\n');
}

/** Replaces the marked section, or appends it if the README doesn't have one yet. */
export function upsertReadmeSection(readme: string, section: string): string {
  const start = readme.indexOf(README_START);
  const end = readme.indexOf(README_END, start);
  if (start !== -1 && end !== -1) {
    return readme.slice(0, start) + section + readme.slice(end + README_END.length);
  }
  const body = readme.trimEnd();
  return `${body}${body ? '\n\n' : ''}${section}\n`;
}

/** Writes the section into the default branch's README; returns whether it changed. */
export async function updateReadme(api: RepoApi, section: string): Promise<boolean> {
  const current = await api.request<{ path: string; sha: string; content: string }>(
    'GET',
    '/readme',
  );
  const path = current?.path ?? 'README.md';
  const before = current ? Buffer.from(current.content, 'base64').toString('utf8') : '';
  const after = upsertReadmeSection(before, section);
  if (after === before) return false;
  await api.request('PUT', `/contents/${path}`, {
    message: 'docs: update GitHub Carved image',
    content: Buffer.from(after, 'utf8').toString('base64'),
    ...(current ? { sha: current.sha } : {}),
  });
  return true;
}
