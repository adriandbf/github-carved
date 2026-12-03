# GitHub Carved

<p align="center">
  <img src="apps/web/public/hero.gif" alt="A marble block carved, stage by stage, into a bust of Laocoön" width="300" />
</p>

Your GitHub contributions, carved into a marble bust. The block is carved a little more each month, and in December the finished statue is revealed with your year in review: your Wrapped.

> **Status:** live. The Action is released as `v1`, and the hosted URL and demo site run at [github-carved.jamie-798.workers.dev](https://github-carved.jamie-798.workers.dev). See [docs/SPEC.md](docs/SPEC.md) for the design.

## Two ways to use it

|                       | Hosted URL                         | GitHub Action                                     |
| --------------------- | ---------------------------------- | ------------------------------------------------- |
| Setup                 | Paste one snippet into your README | Add a workflow to your profile repo               |
| Contributions counted | Public only                        | Public, plus private with a personal access token |
| Updates               | Daily, cached at the edge          | On your schedule (daily by default)               |
| December extras       | Wrapped image and page             | Wrapped image, share image, GIF and MP4           |
| Art                   | The deployed pack                  | `geo-placeholder` or `photoreal-marble`           |

### Hosted URL

Paste this into your profile README with `<you>` replaced by your username, or preview yours first at [github-carved.jamie-798.workers.dev](https://github-carved.jamie-798.workers.dev):

```html
<picture>
  <source
    media="(prefers-color-scheme: dark)"
    srcset="https://github-carved.jamie-798.workers.dev/carved/<you>.svg?theme=dark"
  />
  <img
    alt="GitHub Carved statue"
    src="https://github-carved.jamie-798.workers.dev/carved/<you>.svg"
  />
</picture>
```

Your full Wrapped page lives at `https://github-carved.jamie-798.workers.dev/wrapped/<you>/<year>`.

### GitHub Action

The fastest way: preview your statue on the [demo site](https://github-carved.jamie-798.workers.dev) and click **Add the workflow**, which opens GitHub with everything filled in. Or add `.github/workflows/carved.yml` to your profile repository (`<you>/<you>`) yourself:

```yaml
name: GitHub Carved
on:
  schedule:
    - cron: '17 6 * * *' # daily
  workflow_dispatch:
  push:
    paths: [.github/workflows/carved.yml] # also runs once, right after you add this file
permissions:
  contents: write
jobs:
  carve:
    runs-on: ubuntu-latest
    steps:
      - uses: adriandbf/github-carved@v1
        with:
          update_readme: true
```

That's all: the first run starts as soon as the file is committed, publishes your statue (light and dark) to an `output` branch, and adds a "My year, carved" section to your README. Later runs replace that section in place, and only commit when the image changes.

To place the image yourself, drop `update_readme` and embed:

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

In December the image becomes your Wrapped: from Dec 15 it steps through the year's carving with your stats (contributions, longest streak, busiest month, top language). For a share image and a video of the whole carve too, add outputs and install ffmpeg first (GitHub's runners don't include it):

```yaml
- run: sudo apt-get update && sudo apt-get install -y ffmpeg
- uses: adriandbf/github-carved@v1
  with:
    update_readme: true
    outputs: |
      dist/carved-light.svg
      dist/carved-dark.svg?theme=dark
      dist/wrapped-share.png
      dist/wrapped.gif
      dist/wrapped.mp4
```

| Input              | Default                                                    | Purpose                                                                                                                                                                                                           |
| ------------------ | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `github_user_name` | the repository owner                                       | Whose contributions to read                                                                                                                                                                                       |
| `github_token`     | `${{ github.token }}`                                      | Reads contributions; a personal access token here enables private contribution counts                                                                                                                             |
| `outputs`          | `dist/carved-light.svg`, `dist/carved-dark.svg?theme=dark` | One path per line. `.svg` takes `?theme=light\|dark\|auto` and `?mode=monthly\|wrapped\|auto`; `.png` (share image), `.gif` and `.mp4` (reveal) are Wrapped extras that take `?theme=light\|dark` and need ffmpeg |
| `push_to_branch`   | `output`                                                   | Branch the outputs are published to (paths relative to their common folder, so `dist/x.svg` becomes `x.svg`); empty to only write files                                                                           |
| `update_readme`    | `false`                                                    | Keep a "My year, carved" section in the README up to date, between `<!-- github-carved:start -->` and `<!-- github-carved:end -->`                                                                                |
| `push_token`       | `${{ github.token }}`                                      | Token for publishing and README updates; needs contents write access                                                                                                                                              |
| `mode`             | `auto`                                                     | `auto` switches to the year-end reveal from December 15                                                                                                                                                           |
| `year`             | current year                                               | Render a past year                                                                                                                                                                                                |
| `style_pack`       | `photoreal-marble`                                         | `photoreal-marble` (frames downloaded from a release) or `geo-placeholder` (bundled)                                                                                                                              |
| `statue`           | picked from your style                                     | A statue id from the style pack to always use                                                                                                                                                                     |
| `caption`          | `true`                                                     | Show the year, progress and statue name under the image                                                                                                                                                           |

## How carving works

Progress through the year is `P = min(T, C / G)`:

- `T` is the fraction of the calendar year elapsed, so nobody gets ahead of the calendar.
- `C` is this year's contributions (each day capped at 20 to blunt commit spam).
- `G` is a yearly goal based on your own median month last year (at least 8 per month).

Quiet months can be caught up later. From about October the bust's surface also shows your pace: on pace for your goal it looks polished, a little behind it looks worked. In December the statue is always fully revealed; how active you were over the year decides whether its finish is rough, worked or polished.

Each month's image reveals the new stage over last month's, chips fly according to how busy your last 30 days were, and then the bust turns slowly on its plinth (it stays still for people who prefer reduced motion).

## FAQ

**How is my statue chosen?** From how you contribute between January and March: steady (most days), sprinter (in bursts), weekender (mostly weekends) or quiet. Each statue in a pack suits some of those styles, and among the ones that suit you the pick is fixed by your username and the year, so it never changes mid-year. Until about April every statue in a family shows the same rough-out, so the reveal stays a surprise. New statues join the automatic choice from the following year, so your statue never changes before its reveal. To pick one yourself, set the Action's `statue` input or add `?statue=<id>` to the hosted URL (ids are on the [credits page](https://github-carved.jamie-798.workers.dev/credits/)).

**My image hasn't updated.** GitHub serves README images through its camo proxy, which caches them for a while. The statue itself only changes once a day, so give it time.

**The Action stopped running.** GitHub disables scheduled workflows in public repositories after 60 days without repository activity. Re-enable it in your repository's **Actions** tab. The daily run usually counts as activity, but if your repo goes quiet, check back.

**Are private contributions counted?** Not by the hosted URL. With the Action, pass a personal access token (with read access to your contributions) as `github_token`.

**Do I need ffmpeg?** Only for the `.png`, `.gif` and `.mp4` Wrapped extras. GitHub's Ubuntu runners don't include it, so add `sudo apt-get update && sudo apt-get install -y ffmpeg` before the Action (it also installs the fonts the share image uses). SVG outputs don't need it; if it's missing the Action tells you the one line to add.

**Can I render a past year?** Yes: set `year` on the Action, or add `?year=` to the hosted URL. Past years always show the finished statue.

**Where do the statues come from?** Open-access 3D scans of classical busts, each with a recorded license; see [CREDITS.md](CREDITS.md).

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
| `apps/web`              | Next.js demo site (static export): live preview, install snippets, statue credits                 |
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

The Worker in `apps/endpoint` serves `GET /carved/<username>.svg?theme=light|dark|auto&year=YYYY&mode=monthly|wrapped|auto&caption=true|false`, `GET /wrapped/<username>/<year>`, versioned pack files under `/packs/`, and `GET /health`. The demo site and the style pack's frames ship with it as static assets, so one `*.workers.dev` (or custom) domain serves everything, with no R2 needed. It needs a Cloudflare account and a GitHub App with no permissions (it reads public contribution data only).

1. Create the KV namespace and put its id in `apps/endpoint/wrangler.toml`:

   ```bash
   pnpm --filter @carved/endpoint exec wrangler kv namespace create HISTORY
   ```

2. Put the App's `GITHUB_APP_ID` and `GITHUB_APP_INSTALLATION_ID` in `wrangler.toml`, and pick the pack with `STYLE_PACK`.

3. Deploy (`run` matters: plain `pnpm deploy` is a built-in pnpm command). This builds the site, assembles the static assets (pack frames come from `packs/<pack>` or, if not rendered locally, the pack's GitHub Release) and uploads the Worker:

   ```bash
   pnpm --filter @carved/endpoint run deploy
   ```

4. Store the App's private key as a secret (once; it survives redeploys):

   ```bash
   pnpm --filter @carved/endpoint exec wrangler secret put GITHUB_APP_PRIVATE_KEY < path/to/key.pem
   ```

To read pack files from R2 instead of the static assets, create a bucket, bind it as `PACKS` in `wrangler.toml` and run `pnpm --filter @carved/endpoint upload-pack <pack>`.

For local development, copy `apps/endpoint/.dev.vars.example` to `.dev.vars`, run `pnpm --filter @carved/endpoint build:assets`, then `pnpm --filter @carved/endpoint dev`. To look at pages and images locally (fixture data, no Cloudflare account), run `pnpm --filter @carved/endpoint preview [pack] [port]` and open `/wrapped/adrian-heavy/2026`. The load test runs the bundled Worker in workerd the same way:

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

## Demo site

`apps/web` is a Next.js site exported as static files. It is meant to share a domain with the hosted endpoint, which serves `/carved/*`, `/wrapped/*` and `/packs/*`; everything else is the site. Set `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` at build time to turn on privacy-friendly analytics (previews, copied snippets, Wrapped opens).

```bash
pnpm --filter @carved/web dev
```

```bash
pnpm --filter @carved/web build
```

## Releasing the Action

Releases use [Changesets](https://github.com/changesets/changesets). Add a changeset describing a user-facing change to the Action:

```bash
pnpm changeset
```

On `main`, the Release workflow keeps a "chore: release" PR up to date with version bumps and changelogs. Merging it tags `vX.Y.Z`, creates the GitHub release from the changelog, and moves the `vX` tag that workflows pin to (`adriandbf/github-carved@v1`). Nothing is published to npm.
