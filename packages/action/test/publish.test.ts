import { describe, expect, it } from 'vitest';

import { branchPaths, publishToBranch } from '../src/publish';
import { PublishError, repoApi, type RepoFetch } from '../src/repo-api';
import { fakeRepo } from './fake-repo';

const file = (path: string, text: string) => ({ path, content: new TextEncoder().encode(text) });

describe('branchPaths', () => {
  it('drops the outputs common directory', () => {
    expect([...branchPaths(['dist/carved-light.svg', 'dist/carved-dark.svg'])]).toEqual([
      ['dist/carved-light.svg', 'carved-light.svg'],
      ['dist/carved-dark.svg', 'carved-dark.svg'],
    ]);
    expect([...branchPaths(['dist/a.svg', 'dist/wrapped/b.gif'])]).toEqual([
      ['dist/a.svg', 'a.svg'],
      ['dist/wrapped/b.gif', 'wrapped/b.gif'],
    ]);
    expect([...branchPaths(['a/x.svg', 'b/y.svg'])]).toEqual([
      ['a/x.svg', 'a/x.svg'],
      ['b/y.svg', 'b/y.svg'],
    ]);
    expect([...branchPaths(['carved.svg'])]).toEqual([['carved.svg', 'carved.svg']]);
  });
});

describe('publishToBranch', () => {
  it('creates the branch on first use', async () => {
    const repo = fakeRepo();
    const result = await publishToBranch({
      api: repo.api,
      branch: 'output',
      files: [file('a.svg', '<svg/>')],
      message: 'm',
    });
    expect(result.commit).not.toBeNull();
    expect(repo.branch('output')).toEqual({ 'a.svg': '<svg/>' });
    expect(repo.calls).toContain('POST /git/refs');
  });

  it('replaces the files on an existing branch, keeping its history', async () => {
    const repo = fakeRepo({ branches: { output: { 'old.svg': 'old', 'a.svg': 'v1' } } });
    await publishToBranch({
      api: repo.api,
      branch: 'output',
      files: [file('a.svg', 'v2')],
      message: 'm',
    });
    expect(repo.branch('output')).toEqual({ 'a.svg': 'v2' });
    expect(repo.commitCount('output')).toBe(2);
    expect(repo.calls).toContain('PATCH /git/refs/heads/output');
  });

  it('makes no commit when nothing changed', async () => {
    const repo = fakeRepo({ branches: { output: { 'a.svg': 'same' } } });
    const result = await publishToBranch({
      api: repo.api,
      branch: 'output',
      files: [file('a.svg', 'same')],
      message: 'm',
    });
    expect(result.commit).toBeNull();
    expect(repo.commitCount('output')).toBe(1);
  });
});

describe('repoApi', () => {
  const respond =
    (status: number, body = '{}'): RepoFetch =>
    () =>
      Promise.resolve(new Response(body, { status }));

  it('sends authenticated JSON requests to the repository', async () => {
    const seen: { url: string; init: Parameters<RepoFetch>[1] }[] = [];
    const api = repoApi({
      apiUrl: 'https://api.github.com/',
      repository: 'adrian/adrian',
      token: 'push-token',
      fetch: (url, init) => {
        seen.push({ url, init });
        return Promise.resolve(Response.json({ sha: 'abc' }));
      },
    });
    expect(await api.request('POST', '/git/blobs', { content: 'x' })).toEqual({ sha: 'abc' });
    expect(seen[0]?.url).toBe('https://api.github.com/repos/adrian/adrian/git/blobs');
    expect(seen[0]?.init.headers.authorization).toBe('Bearer push-token');
    expect(seen[0]?.init.body).toBe('{"content":"x"}');
  });

  it('turns 404 into null', async () => {
    const api = repoApi({
      apiUrl: 'https://api.github.com',
      repository: 'a/a',
      token: 't',
      fetch: respond(404),
    });
    expect(await api.request('GET', '/git/ref/heads/output')).toBeNull();
  });

  it('explains the missing write permission on 403', async () => {
    const api = repoApi({
      apiUrl: 'https://api.github.com',
      repository: 'a/a',
      token: 't',
      fetch: respond(403),
    });
    await expect(api.request('POST', '/git/blobs', {})).rejects.toThrow(
      /permissions: contents: write/,
    );
    await expect(api.request('POST', '/git/blobs', {})).rejects.toBeInstanceOf(PublishError);
  });

  it('reports other failures with the status', async () => {
    const api = repoApi({
      apiUrl: 'https://api.github.com',
      repository: 'a/a',
      token: 't',
      fetch: respond(422, 'Reference update failed'),
    });
    await expect(api.request('PATCH', '/git/refs/heads/output', {})).rejects.toThrow(
      /HTTP 422\): Reference update failed/,
    );
  });
});
