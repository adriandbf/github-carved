/** A minimal GitHub REST client for the repository the workflow runs in. */

export type RepoFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
) => Promise<Response>;

export interface RepoApi {
  /** `owner/name` of the repository. */
  readonly repository: string;
  /** Sends a request; 404 resolves to null, any other failure throws a PublishError. */
  request<T>(method: string, path: string, body?: unknown): Promise<T | null>;
}

/** Publishing to the repository failed; the message says how to fix it. */
export class PublishError extends Error {
  override readonly name = 'PublishError';
}

const HTTP_NOT_FOUND = 404;
const HTTP_FORBIDDEN = 403;

export function repoApi(options: {
  apiUrl: string;
  repository: string;
  token: string;
  fetch: RepoFetch;
}): RepoApi {
  const base = `${options.apiUrl.replace(/\/$/, '')}/repos/${options.repository}`;
  return {
    repository: options.repository,
    async request<T>(method: string, path: string, body?: unknown): Promise<T | null> {
      const response = await options.fetch(`${base}${path}`, {
        method,
        headers: {
          accept: 'application/vnd.github+json',
          authorization: `Bearer ${options.token}`,
          'user-agent': 'github-carved',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      if (response.status === HTTP_NOT_FOUND) return null;
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        if (response.status === HTTP_FORBIDDEN) {
          throw new PublishError(
            `GitHub refused to write to ${options.repository} (HTTP 403). Give the workflow ` +
              '`permissions: contents: write`, or set push_to_branch to an empty string.',
          );
        }
        throw new PublishError(
          `GitHub API ${method} ${path} failed (HTTP ${response.status}): ${detail.slice(0, 300)}`,
        );
      }
      return (await response.json()) as T;
    },
  };
}
