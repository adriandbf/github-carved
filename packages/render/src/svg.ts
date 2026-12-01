import { encodeBase64, escapeXml } from './encoding';
import { seededRandom } from './random';

export type ThemeName = 'light' | 'dark';

export interface EmbeddedImage {
  readonly mimeType: string;
  readonly bytes: Uint8Array;
}

export interface ThemedFrames {
  readonly theme: ThemeName;
  /** Last month's frame, crossfaded out. Omitted when it is identical to `current`. */
  readonly previous: EmbeddedImage | null;
  readonly current: EmbeddedImage;
}

export interface CarvedSvgOptions {
  readonly width: number;
  readonly height: number;
  /** One entry for a fixed theme; two (light and dark) for a prefers-color-scheme switching SVG. */
  readonly frames: readonly ThemedFrames[];
  readonly caption: string | null;
  /** Accessible description of the image. */
  readonly title: string;
  /** Seeds the chip and chisel overlay, e.g. username + month. Null for no overlay. */
  readonly overlaySeed: string | null;
}

interface ThemeColors {
  readonly background: string;
  readonly text: string;
  readonly chip: string;
}

const THEME_COLORS: Readonly<Record<ThemeName, ThemeColors>> = {
  light: { background: '#efece6', text: '#5a544c', chip: '#b9b1a4' },
  dark: { background: '#15171b', text: '#cfc8bc', chip: '#8f887d' },
};

const CAPTION_HEIGHT = 36;
const CAPTION_FONT_SIZE = 14;
const FONT_STACK = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const REVEAL_DELAY_S = 0.6;
const REVEAL_DURATION_S = 1.4;
const CHIP_COUNT = 18;
const STRIKE_COUNT = 5;
/** Chips spawn in the middle of the frame, where the statue is. */
const SPAWN_AREA = { left: 0.3, right: 0.7, top: 0.2, bottom: 0.75 };

/** Fixed-precision number formatting, so output is byte-identical everywhere. */
const num = (value: number) => {
  const text = value.toFixed(1);
  return text.endsWith('.0') ? text.slice(0, -2) : text;
};

/**
 * Builds a self-contained SVG: no scripts, no external resources, CSS-only
 * animation that plays once on load and holds on the current frame.
 */
export function renderCarvedSvg(options: CarvedSvgOptions): string {
  const { width, height, frames, caption } = options;
  if (frames.length === 0) throw new Error('At least one themed frame set is required.');
  const totalHeight = height + (caption === null ? 0 : CAPTION_HEIGHT);
  const switching = frames.length > 1;
  const overlay =
    options.overlaySeed === null
      ? { css: '', elements: '' }
      : buildOverlay(width, height, options.overlaySeed);

  const layers = frames.map((themed) => {
    const colors = THEME_COLORS[themed.theme];
    const image = (frame: EmbeddedImage, className: string) =>
      `<image class="${className}" width="${width}" height="${height}" href="data:${frame.mimeType};base64,${encodeBase64(frame.bytes)}"/>`;
    const parts = [
      `<rect width="${width}" height="${totalHeight}" fill="${colors.background}"/>`,
      themed.previous ? image(themed.previous, 'previous') : '',
      image(themed.current, themed.previous ? 'current reveal' : 'current'),
      caption === null
        ? ''
        : `<text x="${num(width / 2)}" y="${num(height + CAPTION_HEIGHT / 2)}" fill="${colors.text}">${escapeXml(caption)}</text>`,
    ];
    return `<g class="theme theme-${themed.theme}">${parts.join('')}</g>`;
  });

  const themeCss = switching
    ? '.theme-dark{display:none}@media (prefers-color-scheme:dark){.theme-light{display:none}.theme-dark{display:inline}}'
    : '';
  const chipColor = THEME_COLORS[frames[0]!.theme].chip;
  const chipCss = switching
    ? `.chip,.strike{fill:${chipColor};stroke:${chipColor}}@media (prefers-color-scheme:dark){.chip,.strike{fill:${THEME_COLORS.dark.chip};stroke:${THEME_COLORS.dark.chip}}}`
    : `.chip,.strike{fill:${chipColor};stroke:${chipColor}}`;

  const css = [
    `text{font-family:${FONT_STACK};font-size:${CAPTION_FONT_SIZE}px;text-anchor:middle;dominant-baseline:central}`,
    `.reveal{opacity:0;animation:carved-reveal ${num(REVEAL_DURATION_S)}s ease-in-out ${num(REVEAL_DELAY_S)}s forwards}`,
    '@keyframes carved-reveal{to{opacity:1}}',
    '.chip,.strike{opacity:0;transform-box:fill-box;transform-origin:center}',
    '.strike{fill:none;stroke-width:2;stroke-linecap:round}',
    themeCss,
    chipCss,
    overlay.css,
    '@media (prefers-reduced-motion:reduce){.reveal{animation:none;opacity:1}.chip,.strike{display:none}}',
  ].join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${totalHeight}" viewBox="0 0 ${width} ${totalHeight}" role="img" aria-labelledby="carved-title">`,
    `<title id="carved-title">${escapeXml(options.title)}</title>`,
    `<style>${css}</style>`,
    ...layers,
    `<g aria-hidden="true">${overlay.elements}</g>`,
    '</svg>',
    '',
  ].join('\n');
}

/** Chisel strikes flash in sequence while stone chips fall away, timed around the crossfade. */
function buildOverlay(
  width: number,
  height: number,
  overlaySeed: string,
): {
  css: string;
  elements: string;
} {
  const random = seededRandom(overlaySeed);
  const between = (min: number, max: number) => min + random() * (max - min);
  const css: string[] = [];
  const elements: string[] = [];

  for (let index = 0; index < STRIKE_COUNT; index++) {
    const x = between(SPAWN_AREA.left, SPAWN_AREA.right) * width;
    const y = between(SPAWN_AREA.top, SPAWN_AREA.bottom) * height;
    const angle = between(0, Math.PI);
    const length = between(8, 16);
    const dx = Math.cos(angle) * length;
    const dy = Math.sin(angle) * length;
    const delay = 0.2 + index * 0.3;
    css.push(`.s${index}{animation:carved-strike .35s ease-out ${num(delay)}s}`);
    elements.push(
      `<path class="strike s${index}" d="M${num(x - dx / 2)} ${num(y - dy / 2)}l${num(dx)} ${num(dy)}"/>`,
    );
  }
  css.push('@keyframes carved-strike{0%{opacity:0}20%{opacity:.9}100%{opacity:0}}');

  for (let index = 0; index < CHIP_COUNT; index++) {
    const x = between(SPAWN_AREA.left, SPAWN_AREA.right) * width;
    const y = between(SPAWN_AREA.top, SPAWN_AREA.bottom) * height;
    const size = between(2, 5);
    const points = [0, 1, 2]
      .map((corner) => {
        const angle = (corner / 3) * Math.PI * 2 + between(-0.6, 0.6);
        return `${num(x + Math.cos(angle) * size)},${num(y + Math.sin(angle) * size)}`;
      })
      .join(' ');
    const fall = between(0.12, 0.3) * height;
    const drift = between(-0.08, 0.08) * width;
    const spin = Math.round(between(-240, 240));
    const delay = between(0.2, 1.8);
    const duration = between(0.9, 1.5);
    css.push(
      `.c${index}{animation:carved-chip-${index} ${num(duration)}s ease-in ${num(delay)}s}`,
      `@keyframes carved-chip-${index}{0%{opacity:0;transform:translate(0,0) rotate(0)}15%{opacity:1}100%{opacity:0;transform:translate(${num(drift)}px,${num(fall)}px) rotate(${spin}deg)}}`,
    );
    elements.push(`<polygon class="chip c${index}" points="${points}"/>`);
  }
  return { css: css.join(''), elements: elements.join('') };
}
