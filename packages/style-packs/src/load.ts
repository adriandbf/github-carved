import { ManifestError, parseManifest, type StyleManifest } from './manifest';
import type { PackFileLoader } from './frames';

export const MANIFEST_FILE = 'manifest.json';

/** Loads and validates a pack's manifest through the given loader. */
export async function loadManifest(load: PackFileLoader): Promise<StyleManifest> {
  const bytes = await load(MANIFEST_FILE);
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder().decode(bytes));
  } catch (error) {
    throw new ManifestError(`${MANIFEST_FILE} is not valid JSON.`, { cause: error });
  }
  return parseManifest(json);
}
