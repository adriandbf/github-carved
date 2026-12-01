import * as core from '@actions/core';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CarvedError } from '@carved/core';
import { ManifestError } from '@carved/style-packs';

import { InputError, parseInputs } from './inputs';
import { run } from './run';

/** The bundle lives at <repo>/dist/index.js; packs ship alongside it in <repo>/packs. */
const PACKS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'packs');

async function main(): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const config = parseInputs(
    {
      githubUserName: core.getInput('github_user_name', { required: true }),
      githubToken: core.getInput('github_token'),
      outputs: core.getInput('outputs'),
      mode: core.getInput('mode'),
      year: core.getInput('year'),
      stylePack: core.getInput('style_pack'),
      caption: core.getBooleanInput('caption'),
    },
    Number(today.slice(0, 4)),
  );
  core.setSecret(config.token);
  await run(config, {
    fetch: (url, init) => fetch(url, init),
    packsDir: PACKS_DIR,
    workingDir: process.cwd(),
    today,
    log: (message) => core.info(message),
  });
}

main().catch((error: unknown) => {
  if (
    error instanceof CarvedError ||
    error instanceof ManifestError ||
    error instanceof InputError
  ) {
    core.setFailed(error.message);
    return;
  }
  core.setFailed(
    `Unexpected error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
});
