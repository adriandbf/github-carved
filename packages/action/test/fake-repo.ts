import { PublishError, type RepoApi } from '../src/repo-api';

/**
 * An in-memory stand-in for the parts of the GitHub API the Action writes with: branch
 * refs, blobs, trees and commits (as content hashes), and the README via the contents API.
 */
export function fakeRepo(
  options: { readme?: string | null; branches?: Record<string, Record<string, string>> } = {},
) {
  let next = 0;
  const id = (prefix: string) => `${prefix}${String(++next).padStart(4, '0')}`;
  const blobs = new Map<string, string>();
  const trees = new Map<string, Record<string, string>>();
  const commits = new Map<string, { tree: string; parents: string[]; message: string }>();
  const refs = new Map<string, string>();
  const calls: string[] = [];
  let readme = options.readme === undefined ? '# Hi\n' : options.readme;
  let readmeSha = 'readme-0';

  const treeFor = (files: Record<string, string>) => {
    const key = JSON.stringify(Object.entries(files).sort());
    for (const [sha, existing] of trees)
      if (JSON.stringify(Object.entries(existing).sort()) === key) return sha;
    const sha = id('tree');
    trees.set(sha, files);
    return sha;
  };
  for (const [branch, files] of Object.entries(options.branches ?? {})) {
    const contentFiles = Object.fromEntries(
      Object.entries(files).map(([path, text]) => {
        const sha = id('blob');
        blobs.set(sha, text);
        return [path, sha];
      }),
    );
    const commit = id('commit');
    commits.set(commit, { tree: treeFor(contentFiles), parents: [], message: 'seed' });
    refs.set(branch, commit);
  }

  const api: RepoApi = {
    repository: 'adrian/adrian',
    request<T>(method: string, path: string, body?: unknown): Promise<T | null> {
      calls.push(`${method} ${path}`);
      const input = body as Record<string, unknown>;
      let ref: RegExpExecArray | null;
      let result: unknown;
      if (method === 'GET' && (ref = /^\/git\/ref\/heads\/(.+)$/.exec(path))) {
        const sha = refs.get(ref[1]!);
        result = sha ? { object: { sha } } : null;
      } else if (method === 'GET' && (ref = /^\/git\/commits\/(.+)$/.exec(path))) {
        const commit = commits.get(ref[1]!);
        result = commit ? { tree: { sha: commit.tree } } : null;
      } else if (method === 'POST' && path === '/git/blobs') {
        const text = Buffer.from(input.content as string, 'base64').toString('utf8');
        const existing = [...blobs].find(([, value]) => value === text)?.[0];
        const sha = existing ?? id('blob');
        blobs.set(sha, text);
        result = { sha };
      } else if (method === 'POST' && path === '/git/trees') {
        const entries = input.tree as { path: string; sha: string }[];
        result = {
          sha: treeFor(Object.fromEntries(entries.map((entry) => [entry.path, entry.sha]))),
        };
      } else if (method === 'POST' && path === '/git/commits') {
        const sha = id('commit');
        commits.set(sha, {
          tree: input.tree as string,
          parents: input.parents as string[],
          message: input.message as string,
        });
        result = { sha };
      } else if (method === 'POST' && path === '/git/refs') {
        refs.set((input.ref as string).replace('refs/heads/', ''), input.sha as string);
        result = {};
      } else if (method === 'PATCH' && (ref = /^\/git\/refs\/heads\/(.+)$/.exec(path))) {
        refs.set(ref[1]!, input.sha as string);
        result = {};
      } else if (method === 'GET' && path === '/readme') {
        result =
          readme === null
            ? null
            : {
                path: 'README.md',
                sha: readmeSha,
                content: Buffer.from(readme).toString('base64'),
              };
      } else if (method === 'PUT' && path === '/contents/README.md') {
        if (readme !== null && input.sha !== readmeSha)
          return Promise.reject(new PublishError('stale README sha'));
        readme = Buffer.from(input.content as string, 'base64').toString('utf8');
        readmeSha = id('readme');
        result = {};
      } else {
        return Promise.reject(new Error(`fake repo: unexpected ${method} ${path}`));
      }
      return Promise.resolve(result as T | null);
    },
  };

  return {
    api,
    calls,
    readme: () => readme,
    /** The files on a branch as path → text, or null if the branch doesn't exist. */
    branch(name: string): Record<string, string> | null {
      const commit = refs.get(name);
      if (!commit) return null;
      const files = trees.get(commits.get(commit)!.tree)!;
      return Object.fromEntries(
        Object.entries(files).map(([path, sha]) => [path, blobs.get(sha)!]),
      );
    },
    commitCount: (name: string) => {
      let count = 0;
      for (let sha = refs.get(name); sha; sha = commits.get(sha)?.parents[0]) count++;
      return count;
    },
  };
}
