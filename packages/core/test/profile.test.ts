import { describe, expect, it } from 'vitest';

import {
  addDays,
  assignmentRuleFor,
  assignStatue,
  chooseStatue,
  contributorProfile,
  recentEffort,
  RULES_V1,
  type IsoDate,
} from '../src';
import { daysWith, firstOfEachMonth, makeHistory } from './helpers';

/** Every day from `start` for `count` days. */
const range = (start: IsoDate, count: number) =>
  Array.from({ length: count }, (_, index) => addDays(start, index));

describe('contributorProfile', () => {
  it('reads a contributor who shows up most days as steady', () => {
    const history = makeHistory({ days: daysWith(2, range('2026-01-01', 70)) });
    const profile = contributorProfile(history, 2026, '2026-06-01', RULES_V1);
    expect(profile.style).toBe('steady');
    expect(profile.activeShare).toBeCloseTo(70 / 90);
  });

  it('reads a few big days as a sprinter', () => {
    const history = makeHistory({ days: daysWith(15, ['2026-01-06', '2026-02-10', '2026-03-17']) });
    expect(contributorProfile(history, 2026, '2026-06-01', RULES_V1).style).toBe('sprinter');
  });

  it('reads mostly-weekend work as a weekender', () => {
    // 2026-01-03 and 2026-01-04 are a Saturday and Sunday.
    const weekends = range('2026-01-03', 84).filter((date) =>
      [0, 6].includes(new Date(`${date}T00:00:00Z`).getUTCDay()),
    );
    const history = makeHistory({ days: { ...daysWith(3, weekends), '2026-01-07': 2 } });
    expect(contributorProfile(history, 2026, '2026-06-01', RULES_V1).style).toBe('weekender');
  });

  it('reads almost no activity as quiet', () => {
    const history = makeHistory({ days: { '2026-02-02': 2 } });
    expect(contributorProfile(history, 2026, '2026-06-01', RULES_V1)).toEqual({
      style: 'quiet',
      total: 2,
      activeShare: 1 / 90,
      weekendShare: 0,
    });
  });

  it('only counts January to March, so the style is settled before the reveal', () => {
    const history = makeHistory({
      days: {
        ...daysWith(1, range('2026-01-01', 90)),
        ...daysWith(20, ['2026-04-04', '2026-04-05']),
      },
    });
    const march = contributorProfile(history, 2026, '2026-03-31', RULES_V1);
    expect(contributorProfile(history, 2026, '2026-12-31', RULES_V1)).toEqual(march);
    expect(march.style).toBe('steady');
  });

  it('starts the window when the account was created', () => {
    const history = makeHistory({
      createdAt: '2026-03-02',
      days: daysWith(1, range('2026-03-02', 30)),
    });
    expect(contributorProfile(history, 2026, '2026-12-31', RULES_V1).activeShare).toBe(1);
  });

  it('handles an account created after the window', () => {
    const history = makeHistory({ createdAt: '2026-08-20' });
    expect(contributorProfile(history, 2026, '2026-12-31', RULES_V1).style).toBe('quiet');
  });
});

describe('chooseStatue', () => {
  const statues = [
    { id: 'stoic-01', styles: ['steady'] as const },
    { id: 'poet-02', styles: ['sprinter', 'weekender'] as const },
    { id: 'orator-03' },
  ];

  it('uses commits-v1 from 2026 and keeps random-v1 for earlier years', () => {
    expect(assignmentRuleFor(2025)).toBe('random-v1');
    expect(assignmentRuleFor(2026)).toBe('commits-v1');
  });

  it('picks a statue tagged with the contributor style', async () => {
    expect(
      (await chooseStatue({ username: 'adrian', year: 2026, statues, style: 'steady' })).id,
    ).toBe('stoic-01');
    expect(
      (await chooseStatue({ username: 'adrian', year: 2026, statues, style: 'weekender' })).id,
    ).toBe('poet-02');
  });

  it('falls back to the whole family when no statue suits the style', async () => {
    const chosen = await chooseStatue({ username: 'adrian', year: 2026, statues, style: 'quiet' });
    expect(chosen).toBe(await assignStatue('adrian', 2026, statues));
  });

  it('keeps past years exactly as random-v1 assigned them', async () => {
    const chosen = await chooseStatue({ username: 'adrian', year: 2025, statues, style: 'steady' });
    expect(chosen).toBe(await assignStatue('adrian', 2025, statues));
  });

  it('lets the user choose', async () => {
    expect(
      (
        await chooseStatue({
          username: 'adrian',
          year: 2026,
          statues,
          style: 'steady',
          requested: 'orator-03',
        })
      ).id,
    ).toBe('orator-03');
  });

  describe('statues added for a later year', () => {
    const grown = [
      { id: 'stoic-01' },
      { id: 'poet-02', styles: ['steady'] as const, fromYear: 2027 },
      { id: 'orator-03', fromYear: 2027 },
    ];
    const usernames = Array.from({ length: 40 }, (_, index) => `user-${index}`);

    it("don't change anyone's statue before that year", async () => {
      for (const username of usernames) {
        const chosen = await chooseStatue({
          username,
          year: 2026,
          statues: grown,
          style: 'steady',
        });
        expect(chosen.id).toBe('stoic-01');
      }
    });

    it('join the choice from that year', async () => {
      const chosen = await chooseStatue({
        username: 'adrian',
        year: 2027,
        statues: grown,
        style: 'steady',
      });
      expect(chosen.id).toBe('poet-02');
    });

    it('can still be chosen by id before that year', async () => {
      const chosen = await chooseStatue({
        username: 'adrian',
        year: 2026,
        statues: grown,
        style: 'steady',
        requested: 'orator-03',
      });
      expect(chosen.id).toBe('orator-03');
    });
  });

  it('rejects an unknown statue with the ones available', async () => {
    await expect(
      chooseStatue({
        username: 'adrian',
        year: 2026,
        statues,
        style: 'steady',
        requested: 'zeus-09',
      }),
    ).rejects.toThrow(
      'Unknown statue "zeus-09". This style pack has: stoic-01, poet-02, orator-03.',
    );
  });
});

describe('recentEffort', () => {
  const baseline = daysWith(8, firstOfEachMonth(2025)); // a usual month is 8 contributions

  it('compares the last 30 days with a usual month', () => {
    const history = makeHistory({
      days: { ...baseline, ...daysWith(4, ['2026-11-10', '2026-11-20']) },
    });
    expect(recentEffort(history, 2026, '2026-11-30', RULES_V1)).toBe(1);
  });

  it('is 0 after a quiet month and caps spam days', () => {
    expect(recentEffort(makeHistory({ days: baseline }), 2026, '2026-11-30', RULES_V1)).toBe(0);
    const spam = makeHistory({ days: { ...baseline, '2026-11-15': 500 } });
    expect(recentEffort(spam, 2026, '2026-11-30', RULES_V1)).toBe(20 / 8);
  });

  it('measures past years at year end', () => {
    const history = makeHistory({ days: { ...baseline, '2026-12-20': 8 } });
    expect(recentEffort(history, 2026, '2027-03-01', RULES_V1)).toBe(1);
  });
});
