# GitHub Carved

Your GitHub contributions, carved into a marble bust. The block is carved a little more each month and fully revealed in December, with a year-in-review "Wrapped".

> **Status:** early development (phase 5 of 6). The GitHub Action works end to end with a geometric placeholder art pack, and the hosted endpoint is built and load-tested but not deployed yet. The photoreal marble pack is rendered, and the Action downloads its frames from the pack's GitHub Release. December's Wrapped works too: README image, page, share image and video. See [docs/SPEC.md](docs/SPEC.md) for the full design and build plan.

## Use it in your profile README

Add `.github/workflows/carved.yml` to your profile repository (`<you>/<you>`):

```yaml
name: GitHub Carved
on:
  schedule:
    - cron: '17 6 * * *'
  workflow_dispatch:
permissions:
  contents: write
jobs:
  carve:
    runs-on: ubuntu-latest
    steps:
      # Keeps the downloaded marble frames between runs; safe to drop if you use geo-placeholder.
      - uses: actions/cache@v4
        with:
          path: ${{ runner.temp }}/carved-packs
          key: carved-photoreal-marble@1.0.0-${{ github.run_id }}
          restore-keys: carved-photoreal-marble@1.0.0-
      - uses: adriandbf/github-carved@main
        with:
          github_user_name: ${{ github.repository_owner }}
          style_pack: photoreal-marble
          outputs: |
            dist/carved-light.svg
            dist/carved-dark.svg?theme=dark
      - uses: crazy-max/ghaction-github-pages@v4
        with:
          target_branch: output
          build_dir: dist
        env:
          GITHUB_TOKEN: ${{ secrets.GITHUB_TOKEN }}
```

In December the image becomes your Wrapped: from Dec 15 it steps through the year's carving with your stats (contributions, longest streak, busiest month, top language). To also get a share image and a video of the whole carve, add more outputs and install ffmpeg first:

```yaml
- run: sudo apt-get update && sudo apt-get install -y ffmpeg
- uses: adriandbf/github-carved@main
  with:
    github_user_name: ${{ github.repository_owner }}
    outputs: |
      dist/carved-light.svg
      dist/carved-dark.svg?theme=dark
      dist/wrapped-share.png
      dist/wrapped.gif
      dist/wrapped.mp4
```

The hosted endpoint also has a full Wrapped page at `/wrapped/<you>/<year>`.

Then embed it:

```html
<picture>
  <source
    media="(prefers-color-scheme: dark)"
    srcset="https://raw.githubusercontent.com/<you>/<you>/output/carved-dark.svg"
  />
  <img
    alt="GitHub Carved statue"
    src="https://raw.githubusercontent.com/<you>/<you>/output/carved-light.svg"
  />
</picture>
```

| Input              | Default                                                    | Purpose                                                                                                                                                                                                           |
| ------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `github_user_name` | required                                                   | Whose contributions to read                                                                                                                                                                                       |
| `github_token`     | `${{ github.token }}`                                      | A personal access token here enables private contribution counts                                                                                                                                                  |
| `outputs`          | `dist/carved-light.svg`, `dist/carved-dark.svg?theme=dark` | One path per line. `.svg` takes `?theme=light\|dark\|auto` and `?mode=monthly\|wrapped\|auto`; `.png` (share image), `.gif` and `.mp4` (reveal) are Wrapped extras that take `?theme=light\|dark` and need ffmpeg |
| `mode`             | `auto`                                                     | `auto` switches to the year-end reveal from December 15                                                                                                                                                           |
| `year`             | current year                                               | Render a past year                                                                                                                                                                                                |
| `style_pack`       | `geo-placeholder`                                          | `geo-placeholder` (bundled) or `photoreal-marble` (frames downloaded from a release)                                                                                                                              |
| `caption`          | `true`                                                     | Show the year, progress and statue name under the image                                                                                                                                                           |

## How carving works

Progress through the year is `P = min(T, C / G)`:

- `T` is the fraction of the calendar year elapsed, so nobody gets ahead of the calendar.
- `C` is this year's contributions (each day capped at 20 to blunt commit spam).
- `G` is a yearly goal based on your own median month last year (at least 8 per month).

Quiet months can be caught up later. In December the statue is always fully revealed; how active you were decides whether its finish is rough, worked or polished.

## Repository layout

| Path                    | What it is                                                                                        |
| ----------------------- | ------------------------------------------------------------------------------------------------- |
| `packages/core`         | Fetches contributions from GitHub GraphQL; computes progress, statue assignment and Wrapped stats |
| `packages/style-packs`  | Style pack manifest schema (Zod) and frame path resolution                                        |
| `packages/render`       | Builds the self-contained animated SVG                                                            |
| `packages/action`       | GitHub Action wrapper, bundled into `dist/index.js` (committed)                                   |
| `packs/geo-placeholder` | Generated placeholder art pack (PNG frames + manifest)                                            |
| `tools/geo-placeholder` | Generator for the placeholder pack                                                                |
| `apps/endpoint`         | Cloudflare Worker for the hosted `/carved/<username>.svg` URL                                     |
| `tools/sculpt`          | Blender pipeline that carves and renders the photoreal marble pack                                |
| `tools/fixtures`        | Contribution fixtures in raw GraphQL response form, plus their generator                          |
| `tools/parity`          | Runs `core` on Node and in workerd and checks the results are identical                           |

`core`, `render` and `style-packs` must run on both Node and Cloudflare Workers, and `apps/endpoint` on Workers, so none of them use Node-only APIs; ESLint enforces this.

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

```bash
pnpm pack:generate
```

```bash
pnpm build:action
```

Fixtures and the placeholder pack are generated from fixed seeds, so regenerating them produces the same output. After changing anything the Action uses, run `pnpm build:action` and commit `dist/`; CI fails if it is stale.

## Deploying the hosted endpoint

The Worker in `apps/endpoint` serves `GET /carved/<username>.svg?theme=light|dark|auto&year=YYYY&mode=monthly|wrapped|auto&caption=true|false` and `GET /health`. It needs a Cloudflare account and a GitHub App (no permissions required; public contribution data only).

1. Create the KV namespace and R2 bucket, then put the namespace id in `apps/endpoint/wrangler.toml`:

   ```bash
   pnpm --filter @carved/endpoint exec wrangler kv namespace create HISTORY
   ```

   ```bash
   pnpm --filter @carved/endpoint exec wrangler r2 bucket create github-carved-packs
   ```

2. Fill in `GITHUB_APP_ID` and `GITHUB_APP_INSTALLATION_ID` in `wrangler.toml`, and store the App's private key as a secret:

   ```bash
   pnpm --filter @carved/endpoint exec wrangler secret put GITHUB_APP_PRIVATE_KEY
   ```

3. Upload the art pack and deploy:

   ```bash
   pnpm --filter @carved/endpoint upload-pack geo-placeholder
   ```

   ```bash
   pnpm --filter @carved/endpoint deploy
   ```

For local development, copy `apps/endpoint/.dev.vars.example` to `.dev.vars`, upload the pack with `--local`, and run `pnpm --filter @carved/endpoint dev`. To look at pages and images locally (fixture data, no Cloudflare account), run `pnpm --filter @carved/endpoint preview [pack] [port]` and open `/wrapped/adrian-heavy/2026`. The load test runs the bundled Worker in workerd the same way:

```bash
pnpm --filter @carved/endpoint load-test
```

## Rendering the photoreal pack

Needs [Blender](https://www.blender.org/) 5.3+ on your PATH. Fetch the source scans (checksummed; see the family config for sources and licenses), then render every stage and theme:

```bash
python3 -I tools/sculpt/fetch_sources.py bust-forward
```

```bash
blender -b --python-exit-code 1 -P tools/sculpt/sculpt.py -- --family bust-forward
```

Frames land in `packs/photoreal-marble/` (not committed). For a quick look, add `--stages 0,10,20,35 --themes light --samples 24 --voxel 0.01`. Run the pipeline's tests and refresh the credits with:

```bash
blender -b --python-exit-code 1 -P tools/sculpt/run_tests.py
```

```bash
pnpm credits
```

### Releasing the pack

The Action downloads the frames it needs from the GitHub Release `pack-<id>-v<version>`, and the hosted endpoint reads them from R2. After rendering (and bumping the manifest version if any frame changed), upload both. The release script uses the [GitHub CLI](https://cli.github.com/) and needs write access to the repository; add `--dry-run` to see how each path maps to an asset name (`/` becomes `__`).

```bash
pnpm release-pack photoreal-marble
```

```bash
pnpm --filter @carved/endpoint upload-pack photoreal-marble
```
