# GitHub Carved

Your GitHub contributions, carved into a marble bust. The block is carved a little more each month and fully revealed in December, with a year-in-review "Wrapped".

> **Status:** early development (phase 1 of 6). The core calculations are done; image rendering, the GitHub Action and the hosted URL are next. See [docs/SPEC.md](docs/SPEC.md) for the full design and build plan.

## How carving works

Progress through the year is `P = min(T, C / G)`:

- `T` is the fraction of the calendar year elapsed, so nobody gets ahead of the calendar.
- `C` is this year's contributions (each day capped at 20 to blunt commit spam).
- `G` is a yearly goal based on your own median month last year (at least 8 per month).

Quiet months can be caught up later. In December the statue is always fully revealed; how active you were decides whether its finish is rough, worked or polished.

## Repository layout

| Path                   | What it is                                                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------- |
| `packages/core`        | Fetches contributions from GitHub GraphQL; computes progress, statue assignment and Wrapped stats |
| `packages/style-packs` | Style pack manifest schema (Zod)                                                                  |
| `packages/render`      | SVG assembly (phase 2)                                                                            |
| `packages/action`      | GitHub Action wrapper (phase 2)                                                                   |
| `tools/fixtures`       | Contribution fixtures in raw GraphQL response form, plus their generator                          |
| `tools/parity`         | Runs `core` on Node and in workerd and checks the results are identical                           |

`core` and `render` must run on both Node and Cloudflare Workers, so they use no Node-only APIs; ESLint enforces this.

## Development

Requires Node 22+ and pnpm (via Corepack: `corepack enable`).

```bash
pnpm install
```

```bash
pnpm test
```

```bash
pnpm lint && pnpm typecheck && pnpm format:check
```

```bash
pnpm parity
```

```bash
pnpm fixtures:generate
```

Fixtures are synthetic and seeded, so regenerating them produces identical files.
