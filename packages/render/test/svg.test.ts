import { describe, expect, it } from 'vitest';

import { encodeBase64, escapeXml, renderCarvedSvg, type CarvedSvgOptions } from '../src';

const frame = (byte: number) => ({ mimeType: 'image/png', bytes: Uint8Array.of(byte, byte, byte) });

const baseOptions: CarvedSvgOptions = {
  width: 40,
  height: 40,
  frames: [{ theme: 'light', previous: frame(1), current: frame(2) }],
  caption: '2026 · 42% carved · The <Sphere>',
  title: "Adrian's statue",
  overlaySeed: 'adrian:2026-11',
  overlayIntensity: 0.5,
};

describe('encodeBase64', () => {
  it('matches the standard encoding for every padding case', () => {
    for (let length = 0; length < 12; length++) {
      const bytes = Uint8Array.from({ length }, (_, index) => (index * 97 + 13) % 256);
      expect(encodeBase64(bytes)).toBe(Buffer.from(bytes).toString('base64'));
    }
  });
});

describe('escapeXml', () => {
  it('escapes markup characters', () => {
    expect(escapeXml(`<a href="x">&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&amp;&apos;&lt;/a&gt;',
    );
  });
});

describe('renderCarvedSvg', () => {
  it('matches the snapshot', () => {
    expect(renderCarvedSvg(baseOptions)).toMatchSnapshot();
  });

  it('is byte-identical across runs', () => {
    expect(renderCarvedSvg(baseOptions)).toBe(renderCarvedSvg(baseOptions));
  });

  it('changes the overlay with the seed', () => {
    expect(renderCarvedSvg({ ...baseOptions, overlaySeed: 'adrian:2026-12' })).not.toBe(
      renderCarvedSvg(baseOptions),
    );
  });

  it('is self-contained: no scripts or external references', () => {
    const svg = renderCarvedSvg(baseOptions);
    expect(svg).not.toMatch(/<script/i);
    expect(svg.match(/https?:\/\/[^"]+/g)).toEqual(['http://www.w3.org/2000/svg']);
    expect(svg).toContain('href="data:image/png;base64,AQEB"');
  });

  it('escapes the caption and title', () => {
    const svg = renderCarvedSvg(baseOptions);
    expect(svg).toContain('The &lt;Sphere&gt;');
    expect(svg).toContain('Adrian&apos;s statue');
  });

  it('skips the crossfade when there is no previous frame', () => {
    const svg = renderCarvedSvg({
      ...baseOptions,
      frames: [{ theme: 'light', previous: null, current: frame(2) }],
    });
    expect(svg.match(/<image/g)).toHaveLength(1);
    expect(svg).not.toContain('class="current reveal"');
  });

  it('omits the caption strip when disabled', () => {
    const svg = renderCarvedSvg({ ...baseOptions, caption: null });
    expect(svg).toContain('height="40" viewBox="0 0 40 40"');
    expect(svg).not.toContain('<text');
  });

  it('switches themes with prefers-color-scheme when given both', () => {
    const svg = renderCarvedSvg({
      ...baseOptions,
      frames: [
        { theme: 'light', previous: null, current: frame(2) },
        { theme: 'dark', previous: null, current: frame(3) },
      ],
    });
    expect(svg).toContain('@media (prefers-color-scheme:dark){.theme-light{display:none}');
    expect(svg).toContain('class="theme theme-dark"');
  });

  it('respects reduced motion', () => {
    expect(renderCarvedSvg(baseOptions)).toContain('@media (prefers-reduced-motion:reduce)');
  });
});

describe('renderCarvedSvg without an overlay', () => {
  it('draws no chips or strikes', () => {
    const svg = renderCarvedSvg({ ...baseOptions, overlaySeed: null });
    expect(svg).not.toContain('class="chip');
    expect(svg).not.toContain('class="strike');
  });
});

describe('chisel overlay intensity', () => {
  const count = (svg: string, kind: string) =>
    svg.match(new RegExp(`class="${kind} `, 'g'))?.length ?? 0;

  it('scales chips and strikes with recent effort', () => {
    const quiet = renderCarvedSvg({ ...baseOptions, overlayIntensity: 0 });
    const busy = renderCarvedSvg({ ...baseOptions, overlayIntensity: 1 });
    expect([count(quiet, 'chip'), count(quiet, 'strike')]).toEqual([4, 1]);
    expect([count(busy, 'chip'), count(busy, 'strike')]).toEqual([28, 8]);
  });

  it('clamps out-of-range intensity', () => {
    expect(renderCarvedSvg({ ...baseOptions, overlayIntensity: 7 })).toBe(
      renderCarvedSvg({ ...baseOptions, overlayIntensity: 1 }),
    );
  });
});
