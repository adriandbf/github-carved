import heavy from '../data/adrian-heavy.json' with { type: 'json' };
import fresh from '../data/adrian-new.json' with { type: 'json' };
import sparse from '../data/adrian-sparse.json' with { type: 'json' };
import zero from '../data/adrian-zero.json' with { type: 'json' };

export { FIXTURE_RECORDED_ON } from './constants';

export interface ContributionFixture {
  readonly login: string;
  readonly description: string;
  /** Raw GraphQL response bodies keyed by the year queried. */
  readonly responses: Readonly<Record<string, unknown>>;
}

export const FIXTURES = {
  heavy,
  sparse,
  new: fresh,
  zero,
} as const satisfies Record<string, ContributionFixture>;

export type FixtureName = keyof typeof FIXTURES;

interface GraphqlRequestBody {
  variables: { from: string };
}

/**
 * A fetch stand-in that answers GraphQL contribution queries from a fixture,
 * picking the response by the year in the query's `from` variable.
 */
export function fixtureFetch(fixture: ContributionFixture) {
  return (
    _url: string,
    init: { method: string; headers: Record<string, string>; body: string },
  ): Promise<Response> => {
    const { variables } = JSON.parse(init.body) as GraphqlRequestBody;
    const body = fixture.responses[variables.from.slice(0, 4)];
    if (body === undefined) {
      return Promise.resolve(new Response('fixture has no data for that year', { status: 500 }));
    }
    return Promise.resolve(Response.json(body));
  };
}
