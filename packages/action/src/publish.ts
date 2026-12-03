import { PublishError, type RepoApi } from './repo-api';

export interface PublishedFile {
  /** Path inside the published branch. */
  readonly path: string;
  readonly content: Uint8Array;
}

export interface PublishResult {
  /** The new commit, or null if the branch already had exactly these files. */
  readonly commit: string | null;
}

/**
 * Where each output goes in the published branch: its path relative to the outputs'
 * common directory, so `dist/carved-light.svg` is published as `carved-light.svg`.
 */
export function branchPaths(outputPaths: readonly string[]): Map<string, string> {
  const directories = outputPaths.map((path) => path.split('/').slice(0, -1));
  const common: string[] = [];
  for (let index = 0; ; index++) {
    const segment = directories[0]?.[index];
    if (segment === undefined || !directories.every((parts) => parts[index] === segment)) break;
    common.push(segment);
  }
  return new Map(outputPaths.map((path) => [path, path.split('/').slice(common.length).join('/')]));
}

/** A write that returned 404 means the repository itself is missing or not visible. */
function found<T>(value: T | null, api: RepoApi): T {
  if (value === null) {
    throw new PublishError(
      `Repository ${api.repository} was not found or isn't writable with this token.`,
    );
  }
  return value;
}

/**
 * Replaces the branch's files with `files` in one commit, through the Git Data API, so
 * no checkout is needed. Creates the branch on first use; makes no commit if nothing changed.
 */
export async function publishToBranch(options: {
  readonly api: RepoApi;
  readonly branch: string;
  readonly files: readonly PublishedFile[];
  readonly message: string;
}): Promise<PublishResult> {
  const { api, branch } = options;
  const ref = await api.request<{ object: { sha: string } }>('GET', `/git/ref/heads/${branch}`);
  const parent = ref?.object.sha ?? null;
  const parentTree = parent
    ? (await api.request<{ tree: { sha: string } }>('GET', `/git/commits/${parent}`))?.tree.sha
    : null;

  const tree = [];
  for (const file of options.files) {
    const blob = found(
      await api.request<{ sha: string }>('POST', '/git/blobs', {
        content: Buffer.from(file.content).toString('base64'),
        encoding: 'base64',
      }),
      api,
    );
    tree.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
  }
  const newTree = found(await api.request<{ sha: string }>('POST', '/git/trees', { tree }), api);
  if (newTree.sha === parentTree) return { commit: null };

  const commit = found(
    await api.request<{ sha: string }>('POST', '/git/commits', {
      message: options.message,
      tree: newTree.sha,
      parents: parent ? [parent] : [],
    }),
    api,
  );
  if (parent) {
    await api.request('PATCH', `/git/refs/heads/${branch}`, { sha: commit.sha, force: false });
  } else {
    await api.request('POST', '/git/refs', { ref: `refs/heads/${branch}`, sha: commit.sha });
  }
  return { commit: commit.sha };
}
