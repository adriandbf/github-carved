/**
 * Generates synthetic contribution fixtures shaped exactly like GitHub GraphQL
 * responses. Output is seeded, so re-running it produces identical files.
 *
 * Usage: pnpm fixtures:generate
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { FIXTURE_RECORDED_ON } from '../src/constants';

const DATA_DIR = join(import.meta.dirname, '..', 'data');
const MS_PER_DAY = 86_400_000;

interface Profile {
  login: string;
  description: string;
  createdAt: string;
  years: number[];
  seed: number;
  /** Chance that a day has any contributions. */
  activeChance: (date: Date) => number;
  /** Contribution count for an active day. */
  dailyCount: (random: () => number) => number;
  repositories: { nameWithOwner: string; language: string | null; share: number }[];
}

/** mulberry32: a tiny seeded PRNG, good enough for fixtures. */
function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const isWeekend = (date: Date) => date.getUTCDay() === 0 || date.getUTCDay() === 6;

const PROFILES: Profile[] = [
  {
    login: 'adrian-heavy',
    description: 'Very active account with frequent commit-spam days above the daily cap.',
    createdAt: '2016-03-14T09:21:07Z',
    years: [2025, 2026],
    seed: 1,
    activeChance: (date) => (isWeekend(date) ? 0.55 : 0.95),
    dailyCount: (random) =>
      random() < 0.08 ? 40 + Math.floor(random() * 80) : 1 + Math.floor(random() * 14),
    repositories: [
      { nameWithOwner: 'adrian-heavy/compiler', language: 'Rust', share: 0.35 },
      { nameWithOwner: 'adrian-heavy/dashboard', language: 'TypeScript', share: 0.3 },
      { nameWithOwner: 'adrian-heavy/infra', language: 'Go', share: 0.15 },
      { nameWithOwner: 'adrian-heavy/notebooks', language: 'Python', share: 0.12 },
      { nameWithOwner: 'adrian-heavy/dotfiles', language: null, share: 0.08 },
    ],
  },
  {
    login: 'adrian-sparse',
    description: 'Occasional contributor: a few small contributions most weeks.',
    createdAt: '2019-07-02T17:45:00Z',
    years: [2025, 2026],
    seed: 2,
    activeChance: () => 0.12,
    dailyCount: (random) => 1 + Math.floor(random() * 3),
    repositories: [
      { nameWithOwner: 'adrian-sparse/blog', language: 'Ruby', share: 0.7 },
      { nameWithOwner: 'adrian-sparse/scripts', language: 'Shell', share: 0.3 },
    ],
  },
  {
    login: 'adrian-new',
    description: 'Account created mid-year; no baseline history.',
    createdAt: '2026-08-20T12:00:00Z',
    years: [2026],
    seed: 3,
    activeChance: (date) => (isWeekend(date) ? 0.3 : 0.7),
    dailyCount: (random) => 1 + Math.floor(random() * 6),
    repositories: [{ nameWithOwner: 'adrian-new/first-project', language: 'JavaScript', share: 1 }],
  },
  {
    login: 'adrian-zero',
    description: 'Existing account with no contributions at all.',
    createdAt: '2023-01-10T08:00:00Z',
    years: [2025, 2026],
    seed: 4,
    activeChance: () => 0,
    dailyCount: () => 0,
    repositories: [],
  },
];

function buildYear(profile: Profile, year: number, random: () => number) {
  const created = Date.parse(profile.createdAt.slice(0, 10));
  const first = Date.UTC(year, 0, 1);
  const last = Math.min(Date.UTC(year, 11, 31), Date.parse(FIXTURE_RECORDED_ON));
  const weeks: { contributionDays: { date: string; contributionCount: number }[] }[] = [];
  let total = 0;
  for (let time = first; time <= last; time += MS_PER_DAY) {
    const date = new Date(time);
    if (date.getUTCDay() === 0 || weeks.length === 0) weeks.push({ contributionDays: [] });
    const isActive = time >= created && random() < profile.activeChance(date);
    const contributionCount = isActive ? profile.dailyCount(random) : 0;
    total += contributionCount;
    weeks
      .at(-1)!
      .contributionDays.push({ date: date.toISOString().slice(0, 10), contributionCount });
  }
  const commits = Math.round(total * 0.8);
  const pullRequests = Math.round(total * 0.08);
  const reviews = Math.round(total * 0.07);
  const issues = total - commits - pullRequests - reviews;
  return {
    data: {
      repositoryOwner: { __typename: 'User' },
      user: {
        login: profile.login,
        createdAt: profile.createdAt,
        contributionsCollection: {
          totalCommitContributions: commits,
          totalPullRequestContributions: pullRequests,
          totalPullRequestReviewContributions: reviews,
          totalIssueContributions: issues,
          restrictedContributionsCount: 0,
          contributionCalendar: { weeks },
          commitContributionsByRepository: profile.repositories
            .map((repository) => ({
              repository: {
                nameWithOwner: repository.nameWithOwner,
                primaryLanguage: repository.language ? { name: repository.language } : null,
              },
              contributions: { totalCount: Math.round(commits * repository.share) },
            }))
            .filter((entry) => entry.contributions.totalCount > 0),
        },
      },
    },
  };
}

for (const profile of PROFILES) {
  const random = seededRandom(profile.seed);
  const responses = Object.fromEntries(
    profile.years.map((year) => [year, buildYear(profile, year, random)]),
  );
  const fixture = { login: profile.login, description: profile.description, responses };
  writeFileSync(join(DATA_DIR, `${profile.login}.json`), `${JSON.stringify(fixture)}\n`);
  console.log(`wrote ${profile.login}.json`);
}
