import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MANIFEST_FILE, parseManifest } from '@carved/style-packs';

export interface StatueCredit {
  /** What `statue` / `?statue=` take to pick this statue. */
  readonly id: string;
  readonly name: string;
  readonly family: string;
  readonly source: string;
  readonly license: string;
  readonly url: string;
}

export interface PackCredits {
  readonly id: string;
  readonly version: string;
  readonly statues: readonly StatueCredit[];
}

export const PACKS_DIR = join(process.cwd(), '..', '..', 'packs');

/** Reads every pack manifest at build time; the credits page is static. */
export function loadPackCredits(packsDir: string = PACKS_DIR): PackCredits[] {
  return readdirSync(packsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(packsDir, entry.name, MANIFEST_FILE)))
    .map((entry) =>
      parseManifest(JSON.parse(readFileSync(join(packsDir, entry.name, MANIFEST_FILE), 'utf8'))),
    )
    .sort((a, b) => (a.id < b.id ? -1 : 1))
    .map((manifest) => ({
      id: manifest.id,
      version: manifest.version,
      statues: manifest.families.flatMap((family) =>
        family.statues.map((statue) => ({
          id: statue.id,
          name: statue.name,
          family: family.id,
          ...statue.credit,
        })),
      ),
    }));
}
