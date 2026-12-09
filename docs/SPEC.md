# GitHub Carved — Project Spec

Nov 30, 2026 · Adrian

## Overview

GitHub Carved turns a developer's contribution history into a photoreal marble bust that is carved a little more each month and fully revealed in December. It follows the pattern of [Platane/snk](https://github.com/Platane/snk): a GitHub Action generates an SVG that people embed in their profile README.

Three ways to use it:

- **Self-hosted GitHub Action** — runs on a schedule in the user's profile repo and pushes SVGs to an `output` branch. It can count private contributions.
- **Hosted URL** — no setup. `https://<domain>/carved/<username>.svg` goes straight into a README. Public contributions only.
- **Wrapped (December)** — a year-in-review where each stat reveal carves the next stage, with a short README version, a full web page, a video and a share image.

Goals: an original, shareable open-source project with real users, worth starring, and a strong resume piece. Design priorities, in order: it looks great, there's no setup friction, the same inputs always give the same output, and running it costs little.

## Key product decisions

These are settled. Build to them unless this doc is updated.

| Decision                  | Choice                                                                                 | Why                                                                      |
| ------------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Art style (v1)            | Photoreal marble, pre-rendered in Blender                                              | Highest visual impact; other styles come later as style packs            |
| Statue form (v1)          | Busts                                                                                  | Faces read well at README size; classic "carved from a block" shape      |
| Statue assignment (v1)    | Random but deterministic: hash of username + year                                      | No storage needed; the same user always gets the same statue             |
| Statue assignment (later) | Chosen from Jan–Mar commit data at a branch point                                      | Early stages are shared within a family, so the switch looks natural     |
| Carving timeline          | One block per calendar year, full reveal in December                                   | Ties into the Wrapped payoff                                             |
| What drives carving       | Hybrid: the month caps progress; activity relative to the user's own baseline fills it | Everyone gets a reveal; effort still shows in the finish                 |
| State                     | None. Everything is recomputed from the GitHub API each run                            | Nothing to corrupt; backfills and regeneration work automatically        |
| Gallery (later)           | One statue per past year, regenerated on demand                                        | Year-pinned manifests keep old statues unchanged                         |
| Delivery                  | Both the self-hosted Action and a hosted no-setup URL                                  | The hosted URL grows adoption; the Action adds private stats and control |

## Architecture and tech stack

A TypeScript pnpm monorepo. Shared pure logic runs both in the Action (Node) and in the hosted endpoint (Cloudflare Workers). The art is rendered offline and fetched at runtime.

```text
GitHub GraphQL API ──contributions──▶ ┌ Shared packages (Node + Workers) ┐ ◀── Style pack frames ◀── Blender pipeline
(contribution calendar + totals)      │  core · render · style-packs     │     (Release assets + R2)   (offline, tools/sculpt)
                                      └───────┬──────────────┬───────────┘
                                   bundled into│              │imported by
                                              ▼              ▼
                                    GitHub Action      Cloudflare Worker ◀── Demo site
                                    (node24, daily)    (hosted URL, KV)      (Next.js)
                                              │              │
                        pushes to output branch│              │serves the SVG
                                              ▼              ▼
                                            Profile README
```

The Action and the Worker are thin shells around the same three packages; only the art pipeline runs offline.

**Hard rule:** `core` and `render` use no Node-only APIs (`fs`, `path`, `Buffer`, `process`). All I/O goes through injected `fetch` / loader functions so the same code runs on Node 24 and on Workers.

| Package                | Role                                                                             | Key tech                                                                     |
| ---------------------- | -------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `packages/core`        | Fetch contributions, compute progress, assign statues, compute Wrapped stats     | TypeScript, GitHub GraphQL, pure functions                                   |
| `packages/render`      | Assemble the final SVG: frame image, overlays, CSS animation, stats text, themes | TypeScript, string templating (no DOM)                                       |
| `packages/style-packs` | Manifest schema, loader and asset resolution                                     | Zod for manifest validation                                                  |
| `packages/action`      | Thin wrapper: read inputs, call core + render, write files                       | `@actions/core`, bundled with esbuild into `dist/index.js`, `node24` runtime |
| `apps/endpoint`        | Hosted image URL                                                                 | Cloudflare Workers + R2 + KV cache                                           |
| `apps/web`             | Demo site: preview, Wrapped page, install instructions                           | Next.js                                                                      |
| `tools/sculpt`         | Offline Blender pipeline producing stage frames                                  | Blender Python (bpy), Cycles                                                 |
| `tools/fixtures`       | Recorded contribution calendars for tests                                        | JSON fixtures                                                                |

Tooling: pnpm workspaces, Vitest (unit + SVG snapshot tests), ESLint + Prettier, Changesets for versioning, GitHub Actions CI.

## Core logic

Everything in `packages/core` is a pure function of (username, year, contribution data, rules version). Nothing is stored.

### Data fetching

- GitHub GraphQL `user(login) { createdAt contributionsCollection(from, to) { … } }`. One query per calendar year, because the API limits each query to one year.
- Fields used: `contributionCalendar.weeks.contributionDays { date contributionCount }`, `totalCommitContributions`, `totalPullRequestContributions`, `totalPullRequestReviewContributions`, `totalIssueContributions`, `restrictedContributionsCount`, `commitContributionsByRepository { repository { nameWithOwner primaryLanguage { name } } contributions { totalCount } }`.
- Output: one normalized `ContributionHistory` object (daily counts keyed by ISO date, plus yearly totals). Every other function takes this, never raw API responses.
- Tokens: the Action uses `GITHUB_TOKEN` by default and accepts an optional personal access token for private contributions. The hosted endpoint uses a GitHub App token.

### Progress formula

Progress `P` (0 to 1) is the lower of a time cap and an activity score, so users can catch up after a slow month but can never get ahead of the calendar.

```text
P(t) = min( T(t), C_ytd(t) / G ),    G = 12 · max( b_min, median(c_1..12) )
```

- `T(t)`: the fraction of the calendar year elapsed at time t (continuous by day).
- `C_ytd(t)`: contributions so far this year, with each day capped at 20 to blunt commit spam.
- `G`: the yearly goal. `c_1..12` are the user's monthly totals (also day-capped) for the 12 full months before Jan 1 of the carved year, so the goal stays fixed all year and a statue never loses progress it has shown. `b_min` is a floor of 8 per month. Only months the account existed for in full count; accounts with under 3 such months use the floor.
- Stage shown: `floor(P × (S − 1))`, where S is the pack's stage count.
- **December reveal:** on the Wrapped run, P is forced to 1. The year-end activity score `min(1, C_ytd / G)` picks the **finish level** of the final frame (rough, worked or polished; v1 thresholds 0.5 and 0.9). Low activity still gets a statue, just a rougher one.
- All constants (20/day cap, 8/month floor, finish thresholds) live in a versioned `rules` object, not scattered through the code.

### Statue assignment

- v1 (`random-v1`): `statue = family.statues[hash(lowercase(username) + ":" + year) mod n]`. Use SHA-256 from Web Crypto, which is available on both Node and Workers.
- **Branch point:** while P < the family's `branchAt` (default 0.3, roughly April), every statue in the family shows the same shared rough-out frames. The specific statue only appears after the branch point.
- Later (`commits-v1`): pick the statue from Jan–Mar data (top language, activity pattern) at the branch point. Because the frames before the branch are shared, introducing this never contradicts what users already saw.
- **Implemented (2026-12-02):** `commits-v1` applies from 2026 (earlier years stay on `random-v1`, so past statues never change). `contributorProfile` reads Jan 1 – Mar 31 (or account creation) and classifies the contributor as `steady` (active on ≥ 50% of days), `sprinter` (fewer, bigger days), `weekender` (≥ 50% of contributions on weekends) or `quiet` (< 5 contributions). Statues can list the `styles` they suit in the manifest; the user gets a hash-picked statue among the suited ones, or among all if none is tagged. A `statue` Action input and `?statue=` on the endpoint override it. Only calendar data is used because yearly totals keep changing after the branch point; top language is left out for the same reason.
- **Personal touches (2026-12-02):** the monthly chisel overlay's chips (4–28) and strikes (1–8) scale with the last 30 days' capped contributions relative to the user's usual month, and the monthly caption adds the current streak once it reaches 7 days. A finish that evolves month by month needs every stage rendered per finish level, so it is planned for the next rendering pass.
- **Year pinning:** a `rules.json` in the pack registry maps each year to {rules version, assignment rule, pack version}. Past years never change.

### Wrapped stats

Computed from the same `ContributionHistory`: total contributions, commits / PRs / reviews / issues, longest streak, current streak, busiest month, busiest weekday, busiest single day, top 3 languages (by commit contributions per repo), number of repos contributed to, and the year-end finish level.

Edge cases to test: zero contributions, an account created mid-year, a leap year, renamed users (look up by login each run), and organizations (reject with a clear error).

## Style packs and the Blender pipeline

Everything visual lives in a **style pack**, so new art styles (low-poly, sketch, bronze) can be added without touching `core` or `render`. Photoreal marble is pack #1.

### Manifest (validated with Zod)

```json
{
  "id": "photoreal-marble",
  "version": "1.0.0",
  "stages": 36,
  "frameSize": [600, 600],
  "themes": ["light", "dark"],
  "families": [
    {
      "id": "bust-forward",
      "branchAt": 0.3,
      "sharedFrames": "families/bust-forward/shared/{theme}/{stage}.webp",
      "statues": [
        {
          "id": "stoic-01",
          "name": "The Stoic",
          "frames": "statues/stoic-01/{theme}/{stage}.webp",
          "finishes": ["rough", "worked", "polished"],
          "credit": { "source": "…", "license": "CC0", "url": "…" }
        }
      ]
    }
  ]
}
```

- Stages below `branchAt × stages` resolve to `sharedFrames`; the rest resolve to the statue's own `frames`. The final stage has one frame per finish level, named `<stage>-<finish>` (for example `35-polished.webp`); a missing finish falls back to the statue's last listed one. `branchAt × stages` must not exceed the final stage.
- The `geo-placeholder` pack is small (about 0.7 MB of PNGs), so it is committed under `packs/` and ships inside the Action checkout with no download. Large packs such as photoreal marble use release assets as described below.
- Every statue carries its credit and license. A build step generates `CREDITS.md` from the manifests.
- Assets are hosted outside the Action bundle: on GitHub Release assets for the Action and in R2 for the hosted endpoint. The Action downloads only the frame it needs.
- **Release assets:** each pack version has its own release, tagged `pack-<id>-v<version>` (for example `pack-photoreal-marble-v1.0.0`), created with `--latest=false` so it never shadows an Action release. Its assets are every file of the pack, including the manifest. (Packs from 2.0.0 have no JPEG fallbacks.) A release holds at most 1,000 assets, so a manifest can set `"releaseLayout": "per-statue"`: each statue's frames (under `statues/<id>/`) then go to their own release, `pack-<id>-v<version>-<statue id>`, and the manifest and shared frames stay in the main one. The Action works out the release from each frame's path; the release script refuses any release over the limit. Release assets are a flat list, so a pack-relative path becomes an asset name by joining its segments with `__`: `statues/laocoon-01/light/35-rough.webp` → `statues__laocoon-01__light__35-rough.webp`. Segments may use only letters, digits, `.`, `_` and `-`, may not contain `__`, and may not start or end with `_`, so every `__` is a separator and the mapping is reversible. `pnpm release-pack <pack>` (in `packages/style-packs`) checks the manifest's frames are all present and uploads them with the GitHub CLI; `--dry-run` prints the mapping. Pack versions are immutable: changed frames need a new manifest version, and so a new release.

### Blender pipeline (`tools/sculpt`)

1. **Source models:** classical busts from open-access 3D scans (Scan The World, Smithsonian Open Access, museum CC0 collections). Check each license and record it in the manifest.
   Scans that need a sign-in to download (Sketchfab, MyMiniFactory) are marked `"manual": true`: `fetch_sources.py` checks the saved file's checksum and says where to download it if it's missing. Archives are unpacked through `"extract"` (nested archives allowed). Full statues are cropped to busts with `"keepTop"` (the top fraction of the height) and `"keepHalfWidth"` (a square column around the head's axis, to trim outstretched arms); the cuts are capped so the mesh stays closed for the distance field.
2. **Normalize:** scale, centre and orient every bust in a family to the same block dimensions and camera framing.
3. **Shared rough-out:** build the family envelope (the union of all its busts, slightly inflated and smoothed). Shared stages carve from the block down to this envelope.
4. **Carve order:** voxelize or chunk the block. Give each chunk a removal time based on its distance from the target surface (outside first), with noise so the cuts look hand-chiseled. Reaching the surface last gives rough → detail.
5. **Render:** Cycles with a single marble material (subsurface scattering, veining), fixed studio lighting and camera, and a plinth/background baked in per theme. Render S stages + 3 finish variants.
6. **Export:** WebP (target ≤ 150 KB per frame at 600×600). Write paths matching the manifest. (The JPEG fallback was dropped in pack 2.0.0: nothing used it, and it doubled the release's asset count.)
7. **Reproducible:** one command (`blender -b -P sculpt.py -- --family bust-forward`) rebuilds everything from source models and a seed.

How it is built (`tools/sculpt`):

- Each family is a JSON config in `tools/sculpt/families/`: pack settings, `branchAt`, seed, how far the rough-out is inflated, and per statue its source URL + SHA-256, presentation angle and credit. A statue without a recorded license is rejected.
- Source scans are not committed. `python3 -I tools/sculpt/fetch_sources.py <family>` downloads them into `tools/sculpt/sources/` and verifies the checksums.
- Carving uses Blender's bundled OpenVDB: signed distance fields for the block, each bust and the family envelope (union of the busts, inflated). Every voxel gets a removal time from its distance rank (outside first, so each stage removes a similar amount of stone) plus seeded value noise for chisel-like irregularity. Shared stages carve the block to the envelope; statue stages carve the envelope to the statue, keeping the shared cuts. Each stage's leftover stone is polygonized; the statue itself is always the full-detail scan.
- Frames are 600×600 Cycles renders with a procedural veined marble (subsurface scattering, chisel-tooth bump that fades with the finish), fixed lights and camera, and a plinth and backdrop per theme. The backdrop matches the SVG caption colours. WebP quality steps down until a frame fits 150 KB.
- Rendered frames are not committed (they are hosted as release/R2 assets); `packs/photoreal-marble/manifest.json` is, and `CREDITS.md` is generated from all manifests by `pnpm credits` (CI checks it is current).

This phase needs human art review: the scripts produce the frames, and Adrian approves each statue's look.

## Rendering and README constraints

README images are served through GitHub's camo proxy as plain `<img>` tags. The output SVG has to be fully self-contained.

- **No scripts, no external resources.** Frames are embedded as base64 `data:` URIs inside `<image>`. Fonts are either system fonts or embedded as subset WOFF2.
- **Size budget:** each SVG is at most 1 MB. A monthly SVG holds two frames (last month and this month); target ≤ 400 KB.
- **Animation:** CSS `@keyframes` only. The monthly SVG crossfades from last month's frame to this month's, with a vector overlay of chisel strikes and falling dust/chips (seeded from username + month, so it's deterministic). It plays once on load and then holds.
- **Themes:** separate light and dark files (`carved-light.svg`, `carved-dark.svg`) for the README `<picture>` + `prefers-color-scheme` pattern. Also a `carved.svg` that switches with a CSS media query, for simple embeds.
- **Caption strip (optional, via the `caption` input):** year, progress %, and statue name once it's past the branch point.
- **Wrapped README version:** 4 key stages at 400×400 plus stat cards, kept under 1 MB. The full stage-by-stage reveal lives on the web page, an MP4/GIF, and a 1200×630 share image.
- **How Wrapped is built:** from Dec 15 (or with `mode=wrapped`), the README SVG steps through four key stages (block, end of the shared rough-out, ~70%, finished statue); each of four stat cards (contributions, longest streak, busiest month, top language) carves the next one. The Action also accepts `.png` (1200×630 share image), `.gif` and `.mp4` (all 36 stages, blended, holding on the finish) outputs; these are always Wrapped, light or dark, and are made with ffmpeg on the runner, which the Action checks for and explains how to install. The hosted endpoint serves the page at `/wrapped/:username/:year`, whose frames load from `/packs/<id>@<version>/<path>` with immutable caching; until the endpoint can rasterize a share card, its Open Graph image is the finished statue frame.
- **Same output every run:** identical inputs produce byte-identical SVGs. No timestamps or random IDs in the output.

### README snippet users copy

```html
<picture>
  <source
    media="(prefers-color-scheme: dark)"
    srcset="https://raw.githubusercontent.com/<user>/<user>/output/carved-dark.svg"
  />
  <img
    alt="GitHub Carved statue"
    src="https://raw.githubusercontent.com/<user>/<user>/output/carved-light.svg"
  />
</picture>
```

## GitHub Action

Published as `adriandbf/github-carved@v1` on the GitHub Marketplace. It's a JavaScript action (`runs.using: node24`) with a committed `dist/index.js`.

### Inputs

| Input              | Required | Default                                                    | Purpose                                                                                                                                             |
| ------------------ | -------- | ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `github_user_name` | yes      | —                                                          | Whose contributions to read                                                                                                                         |
| `github_token`     | no       | `${{ github.token }}`                                      | A personal access token here enables private contribution counts                                                                                    |
| `outputs`          | no       | `dist/carved-light.svg`, `dist/carved-dark.svg?theme=dark` | Newline-separated output paths, with `?theme=light\|dark\|auto` (default `light`; `auto` switches with `prefers-color-scheme`) and `?mode=` options |
| `mode`             | no       | `auto`                                                     | `monthly`, `wrapped` or `auto` (wrapped from Dec 15)                                                                                                |
| `year`             | no       | current                                                    | Render a past year (backfill / gallery)                                                                                                             |
| `style_pack`       | no       | `geo-placeholder`                                          | Which pack to use: `geo-placeholder` (bundled) or `photoreal-marble` (downloaded from its release)                                                  |
| `caption`          | no       | `true`                                                     | Show the caption strip                                                                                                                              |

### Sway and finishes through the year (photoreal-marble 2.0.0, 2026-12-03)

- **Sway:** packs may list `angles` (yaw degrees, ascending, including 0). Every stage is rendered at each angle by turning the bust and its leftover stone on a fixed plinth, under fixed lights. The monthly SVG embeds each view of the current stage once and, after the reveal, steps through them (front → +16° → front → −16° → front) on a ~14 s loop. Each step fades in fully over the previous one, so views never ghost; the steps drop away together at the end of the cycle, uncovering the front view underneath. It is hidden under `prefers-reduced-motion`. photoreal-marble 2.0.0 uses −16, −8, 0, 8, 16; about 86 KB per theme.
- **Finishes through the year:** `finishFrom` (default: the final stage) is the first stage rendered in every finish level. Before about stage 26 the statue is mostly under leftover stone and the finishes look alike, so photoreal-marble 2.0.0 uses 26. During the year the finish follows pace, `min(1, activityScore / T)`, against the same thresholds as the December finish, so a contributor on pace looks polished all year. Because reaching stage 26 already needs about 75% of the goal, mid-year frames are worked or polished; rough appears only in the December reveal.
- **Asset budget:** 560 frames for one bust. More busts will exceed GitHub's 1,000 assets per release, so frames will need archives or per-statue releases first.

### v1.1 setup (2026-12-02)

The Action now publishes its outputs itself (`push_to_branch`, default `output`, through the Git Data API, so no checkout or third-party publishing Action is needed and unchanged images make no commit) and can keep a marked README section up to date (`update_readme`). `github_user_name` defaults to the repository owner and `style_pack` to `photoreal-marble`. The separate cache step is dropped: a run downloads only the few frames it renders. The workflow below is superseded by the ~13-line version in the README, which also runs once when the file is first committed; the demo site opens GitHub's new-file page with it prefilled.

### Example workflow users copy

```yaml
name: GitHub Carved
on:
  schedule:
    - cron: '17 6 * * *' # daily; cheap and keeps the repo active
  workflow_dispatch:
permissions:
  contents: write
jobs:
  carve:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/cache@v4 # keeps downloaded pack frames between runs
        with:
          path: ${{ runner.temp }}/carved-packs
          key: carved-photoreal-marble@1.0.0-${{ github.run_id }}
          restore-keys: carved-photoreal-marble@1.0.0-
      - uses: adriandbf/github-carved@v1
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

- Outputs go to an `output` branch so the main branch history stays clean.
- Packs whose frames are in the Action checkout (`geo-placeholder`) are read from it with no network access. A pack whose first frame isn't in the checkout is hosted: the Action plans every output first (`planCarving`), then downloads only the frames those plans use (at most a current and a previous frame per theme) from `https://github.com/adriandbf/github-carved/releases/download/pack-<id>-v<version>/<asset>`, with a 30-second timeout per file.
- Downloads are cached in `$RUNNER_TEMP/carved-packs/<id>@<version>/<path>`, written to a temporary file and renamed so an interrupted download never leaves a truncated frame. Workflows persist that directory with `actions/cache`, keyed by pack id@version plus the run id, restoring from the id@version prefix, so each run saves any newly needed stage while starting from the last run's frames. Because the directory is split by version, a key that names an older version only costs a download, never a wrong frame.
- A failed download stops the run with what went wrong and what to do: a missing release (checked with the releases API after a 404) suggests `style_pack: geo-placeholder`; a missing asset, a timeout, a network failure or a server error suggest re-running and reporting it.
- Exit with a clear, actionable error message for: user not found, an organization login, an API rate limit, or a missing frame.

## Hosted endpoint and demo site

### Hosted endpoint (`apps/endpoint`)

Cloudflare Workers + R2 + KV. R2 has no egress fees, which matters because every response carries roughly 200–400 KB of embedded frames.

**Deployment note (2026-12-02):** the first deployment ships the style pack's frames, and the demo site, as Worker static assets instead of R2 (R2 needs a payment method on the account). The Worker reads frames through the assets binding from `/_packs/<pack id>/` and keeps the R2 path for later; changing pack version means a redeploy. One domain then serves both the site and the endpoint.

- **Routes:** `GET /carved/:username.svg?theme=light|dark&year=YYYY&mode=monthly|wrapped`, plus `GET /health`.
- **Data cache:** each user's `ContributionHistory` is stored in KV and refreshed after 24 hours (30 days for past years). Entries are kept for 60 days so a stale copy can stand in while GitHub is unavailable. Progress changes slowly, so a daily refresh is plenty.
- **Response cache:** `Cache-Control: public, s-maxage=86400, stale-while-revalidate=604800`, plus ETags derived from (user, stage, theme, pack version). In practice the ETag hashes the whole render plan (frames, caption, overlay seed, pack version, renderer version), which covers those fields, and is computed before any frame is read, so a 304 costs no R2 reads. The Worker also stores responses in the Cache API under a normalized key (lower-cased login, every option spelled out).
- **Auth:** a GitHub App installation token, refreshed by the worker. No personal access tokens in production.
- **Limits:** per-IP rate limiting on cache misses (Workers Rate Limiting binding, 20 per minute). If GitHub rate-limits us, serve the last cached image, or a neutral "block awaiting the chisel" placeholder for unknown users. Fallback images are cached for only 5 minutes.
- **Errors as images:** README `<img>` tags can't show error text, so failures are still SVGs: the untouched block with a message, sent with a matching status (400 bad request, 404 unknown user or organization, 429 our per-IP limit, 503 GitHub unavailable).
- **Scope:** public contributions only. The README for the hosted option points people to the Action for private counts.

### Demo site (`apps/web`)

Next.js. Its job is adoption: preview, then share, then install.

- **Home:** enter a username to see your statue live (calls the endpoint), with copy buttons for the hosted URL snippet and the Action workflow YAML.
- **Wrapped page:** `/wrapped/:username/:year` shows the full stage-by-stage reveal with stat cards, a download for the MP4/GIF, and an Open Graph share image.
- **Gallery (later):** `/gallery/:username` lists one statue per year.
- **Statue pages:** credits and license for each source sculpture.
- **Analytics:** privacy-friendly only (for example Plausible or Cloudflare Web Analytics). Track previews, installs copied and Wrapped shares.

## Build plan

Six phases, in order. Each one ends with a working, tested state. The placeholder art pack comes before Blender, so the slow art work never blocks the rest of the pipeline.

### Phase 1 — Monorepo and core

- [x] pnpm monorepo with `core`, `render`, `style-packs`, `action`; CI runs lint, typecheck and tests
- [x] GraphQL fetch → `ContributionHistory`, fixtures for heavy, sparse, new and zero-activity users (synthetic for now; replace with recorded calendars)
- [x] Progress formula, statue assignment and Wrapped stats implemented with unit tests for every edge case listed above
- [x] A CI job runs `core` under both Node and the Workers runtime (Miniflare/workerd) and checks the results match

### Phase 2 — Placeholder pack and Action end to end

- [x] `geo-placeholder` pack: procedurally generated stage frames (a block carving into a simple shape), with 2 statues and a shared rough-out
- [x] `render` builds monthly SVGs with crossfade + chip overlay and light/dark themes; snapshot tests; byte-identical across runs
- [x] Action bundled to `dist/`, with a CI check that fails if `dist/` is stale
- [x] Tested live on Adrian's own profile repo through the `output` branch (runs daily since 2026-12-02)

### Phase 3 — Hosted endpoint

- [x] Worker serves the placeholder pack from R2 with the KV data cache and HTTP caching (built and tested in workerd; not yet deployed)
- [x] GitHub App auth, rate-limit fallback, and a placeholder for unknown users
- [x] Load test: 1,000 cached requests served without any GitHub API calls (`pnpm --filter @carved/endpoint load-test`, run in CI)

### Phase 4 — Photoreal pack

- [x] `tools/sculpt` pipeline reproduces one family from source models with one command (photoreal-marble 3.0.0: six busts, see below)
- [x] Frames meet the size budget; manifest validates; `CREDITS.md` generated
- [x] Adrian signs off on the look of every stage and finish level (signed off 2026-12-01 for the Laocoön; pack released as photoreal-marble 1.0.0)
- [x] Action renders `photoreal-marble` from the pack's release assets (released per statue from 3.0.0); the hosted endpoint serves the frames as Worker static assets instead of R2, see the deployment note

### Pack 3.0.0 — more busts (2026-12-03)

- photoreal-marble 3.0.0 adds five busts to Laocoön: Head of David (SMK), George Washington (Smithsonian NPG), and three busts cropped from SMK's full Greek statues: Venus de Milo, Zeus of the Artemision and Apollo Belvedere. All are CC0 or public domain.
- Statues carry contributor styles (Laocoön and Zeus: sprinter; Washington: steady; Venus: steady and quiet; David and Apollo: weekender).
- The new busts have `fromYear: 2027`: a statue is assigned automatically only from that year, so adding statues in December doesn't change anyone's 2026 statue before the reveal. Anyone can still pick one by id.
- The pack is released per statue, so no release goes over the 1,000-asset limit.

### Pack 3.0.1 — organic carving (2026-12-09)

- The statue phase works from the top down: the head is finished while the shoulders and base are still rough, so the face shows a few stages before the end instead of the whole bust appearing at the final stage.
- The carve-order noise shrinks near the statue's surface, so it no longer holds a lumpy shell of stone until the last cut, and it eases smoothly between lattice cells, which removes the boxy facets.

### Phase 5 — Wrapped

- [x] Wrapped README SVG under 1 MB, plus the `/wrapped` web page, MP4/GIF export and 1200×630 share image
- [x] Dry run against a past year's data for test accounts at least two weeks before the first December launch (2026-12-01: 2025 data for Adrian's account plus the fixture accounts, both packs)

### Phase 6 — Demo site and launch

- [x] Next.js site: preview, copy snippets, Wrapped page, statue credits (static export in `apps/web`; the Wrapped page itself is served by the endpoint on the same domain)
- [x] `v1` tag and Changesets release flow (`.github/workflows/release.yml`, `scripts/release-action.sh`); `v1` points at the latest 1.x release
- [ ] Marketplace listing (the repository is public; publishing needs the owner to accept the Marketplace agreement on a release)
- [x] Project README with an animated GIF at the top, a hosted vs Action comparison, and an FAQ (including the 60-day schedule note)

## Gotchas, conventions and future work

### Gotchas

- **Scheduled workflows get disabled:** GitHub turns off scheduled workflows on public repos after 60 days without repo activity. Run daily, test whether the Action's pushes to `output` count as activity, and document the fix (re-enable it in the Actions tab).
- **Camo caching:** GitHub's image proxy may serve a stale image for a while. Document it; don't fight it.
- **API year limit:** `contributionsCollection` covers at most one year per query, so history needs one query per year.
- **Statue licensing:** classical sculptures are public domain, but 3D scans carry their own licenses. Never ship a model without a recorded license.
- **Bundle drift:** a stale `dist/` is the most common way Actions break. CI must catch it.
- **Timezones:** contribution dates come back as calendar days. Treat them as-is, and never do timezone math with the local-time getters.

### Conventions

- Commits: Conventional Commits (`type: description`), a clean working tree before each commit, and no `Co-Authored-By` or other trailer lines.
- Name any test records, accounts or fixtures "Adrian".
- Strict TypeScript, no `any` in `core`. Every public function in `core` has tests.
- Keep this spec as `docs/SPEC.md` in the repo and update it when a decision changes.

### Future work (not in v1)

- More style packs: low-poly, sketch, bronze
- More families: full figures, reliefs
- Year gallery page and gallery SVG
- Team/org statues (a shared block carved by the whole org)
