import * as core from '@actions/core';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { CarvedError } from '@carved/core';
import { ManifestError } from '@carved/style-packs';

import { InputError, parseInputs } from './inputs';
import { MediaError, runCommand } from './media';
import { PackDownloadError } from './release-frames';
import { PublishError, repoApi } from './repo-api';
import { run } from './run';

/** The bundle lives at <repo>/dist/index.js; packs ship alongside it in <repo>/packs. */
const PACKS_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'packs');
/** Hosts the `pack-<id>-v<version>` releases with the frames of packs too large to bundle. */
const RELEASE_REPOSITORY = 'adriandbf/github-carved';
/** Workflows persist this with actions/cache (path `${{ runner.temp }}/carved-packs`). */
const TEMP_DIR = process.env.RUNNER_TEMP || tmpdir();
const CACHE_DIR = join(TEMP_DIR, 'carved-packs');
const DOWNLOAD_TIMEOUT_MS = 30_000;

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
      pushToBranch: core.getInput('push_to_branch'),
      updateReadme: core.getBooleanInput('update_readme'),
      statue: core.getInput('statue'),
    },
    Number(today.slice(0, 4)),
  );
  core.setSecret(config.token);
  const pushToken = core.getInput('push_token') || config.token;
  core.setSecret(pushToken);
  const repository = process.env.GITHUB_REPOSITORY;
  await run(config, {
    fetch: (url, init) => fetch(url, init),
    packsDir: PACKS_DIR,
    workingDir: process.cwd(),
    today,
    log: (message) => core.info(message),
    releases: {
      repository: RELEASE_REPOSITORY,
      cacheDir: CACHE_DIR,
      fetch: (url, init) => fetch(url, init),
      timeoutMs: DOWNLOAD_TIMEOUT_MS,
    },
    runCommand,
    tempDir: TEMP_DIR,
    repo: repository
      ? repoApi({
          apiUrl: process.env.GITHUB_API_URL || 'https://api.github.com',
          repository,
          token: pushToken,
          fetch: (url, init) => fetch(url, init),
        })
      : null,
  });
}

main().catch((error: unknown) => {
  if (
    error instanceof CarvedError ||
    error instanceof ManifestError ||
    error instanceof InputError ||
    error instanceof PackDownloadError ||
    error instanceof PublishError ||
    error instanceof MediaError
  ) {
    core.setFailed(error.message);
    return;
  }
  core.setFailed(
    `Unexpected error: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}`,
  );
});
