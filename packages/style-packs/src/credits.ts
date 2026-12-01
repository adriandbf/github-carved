import type { StyleManifest } from './manifest';

const escapeCell = (text: string) => text.replace(/\|/g, '\\|').replace(/\n/g, ' ');

/**
 * Renders CREDITS.md: every statue in every pack with its source and license, so no
 * scan ships without its credit.
 */
export function renderCredits(manifests: readonly StyleManifest[]): string {
  const lines = [
    '# Credits',
    '',
    'Every statue rendered by GitHub Carved comes from one of the sources below. This file is',
    'generated from the style pack manifests by `pnpm credits`; do not edit it by hand.',
  ];
  const sorted = [...manifests].sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const manifest of sorted) {
    lines.push('', `## ${manifest.id} ${manifest.version}`, '');
    lines.push('| Statue | Family | Source | License |', '| --- | --- | --- | --- |');
    for (const family of manifest.families) {
      for (const statue of family.statues) {
        const { source, license, url } = statue.credit;
        lines.push(
          `| ${escapeCell(statue.name)} | ${family.id} | [${escapeCell(source)}](${url}) | ${escapeCell(license)} |`,
        );
      }
    }
  }
  return `${lines.join('\n')}\n`;
}
