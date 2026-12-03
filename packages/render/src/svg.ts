import { escapeXml } from './encoding';
import { seededRandom } from './random';
import {
  dataUri,
  FONT_STACK,
  num,
  THEME_COLORS,
  THEME_SWITCH_CSS,
  type EmbeddedImage,
  type ThemeName,
} from './style';

export type { EmbeddedImage, ThemeName } from './style';

/** The current stage seen from several angles, for the slow sway. */
export interface SwayFrames {
  /** One image per angle, in ascending order of angle. */
  readonly images: readonly EmbeddedImage[];
  /** Which of `images` is the front view (the same picture as `current`). */
  readonly frontIndex: number;
}

export interface ThemedFrames {
  readonly theme: ThemeName;
  /** Last month's frame, crossfaded out. Omitted when it is identical to `current`. */
  readonly previous: EmbeddedImage | null;
  readonly current: EmbeddedImage;
  /** If present, the statue sways through these views after the reveal. */
  readonly sway?: SwayFrames | null;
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
  /** 0–1: from a few chips and one strike (a quiet month) to a shower of them. */
  readonly overlayIntensity: number;
}

const CAPTION_HEIGHT = 36;
const CAPTION_FONT_SIZE = 14;
const REVEAL_DELAY_S = 0.6;
const REVEAL_DURATION_S = 1.4;
/** Sway timing: hold on the front view, then step through the angles and back. */
const SWAY_HOLD_S = 3;
const SWAY_STEP_S = 1.4;
const SWAY_FADE_S = 1;
const PERCENT = 100;
const CHIPS = { min: 4, max: 28 };
const STRIKES = { min: 1, max: 8 };
/** Chips spawn in the middle of the frame, where the statue is. */
const SPAWN_AREA = { left: 0.3, right: 0.7, top: 0.2, bottom: 0.75 };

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
      : buildOverlay(width, height, options.overlaySeed, options.overlayIntensity);

  const swaySlots = frames.reduce((longest, themed) => {
    const slots = themed.sway
      ? swaySequence(themed.sway.images.length, themed.sway.frontIndex)
      : [];
    return slots.length > longest.length ? slots : longest;
  }, [] as number[]);

  const layers = frames.map((themed) => {
    const colors = THEME_COLORS[themed.theme];
    const image = (frame: EmbeddedImage, className: string) =>
      `<image class="${className}" width="${width}" height="${height}" href="${dataUri(frame)}"/>`;
    const currentClass = themed.previous ? 'current reveal' : 'current';
    const { sway } = themed;
    // With a sway, each view is embedded once and drawn through <use>, so the front
    // view can be both the revealed frame and the last step of each sway cycle.
    const viewId = (index: number) => `view-${themed.theme}-${index}`;
    const current = sway
      ? [
          `<defs>${sway.images.map((view, index) => `<image id="${viewId(index)}" width="${width}" height="${height}" href="${dataUri(view)}"/>`).join('')}</defs>`,
          `<use class="${currentClass}" href="#${viewId(sway.frontIndex)}"/>`,
          swaySequence(sway.images.length, sway.frontIndex)
            .map((index, slot) => `<use class="sway w${slot}" href="#${viewId(index)}"/>`)
            .join(''),
        ].join('')
      : image(themed.current, currentClass);
    const parts = [
      `<rect width="${width}" height="${totalHeight}" fill="${colors.background}"/>`,
      themed.previous ? image(themed.previous, 'previous') : '',
      current,
      caption === null
        ? ''
        : `<text x="${num(width / 2)}" y="${num(height + CAPTION_HEIGHT / 2)}" fill="${colors.text}">${escapeXml(caption)}</text>`,
    ];
    return `<g class="theme theme-${themed.theme}">${parts.join('')}</g>`;
  });

  const themeCss = switching ? THEME_SWITCH_CSS : '';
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
    swayCss(swaySlots.length),
    '@media (prefers-reduced-motion:reduce){.reveal{animation:none;opacity:1}.chip,.strike,.sway{display:none}}',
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

/**
 * The order the views are shown in, from the front: out to one side and back, then
 * out to the other side and back, ending on the front view again.
 */
export function swaySequence(count: number, front: number): number[] {
  const slots: number[] = [];
  for (let index = front + 1; index < count; index++) slots.push(index);
  for (let index = count - 2; index >= front; index--) slots.push(index);
  for (let index = front - 1; index >= 0; index--) slots.push(index);
  for (let index = 1; index <= front; index++) slots.push(index);
  return slots;
}

/**
 * Each sway step fades in on top of the one before and stays until the cycle ends,
 * so no two views are ever half-transparent at once. At the end of the cycle every
 * step drops away at once, uncovering the front view underneath, which is also
 * the last step, so the loop is seamless.
 */
function swayCss(slots: number): string {
  if (slots === 0) return '';
  const cycle = SWAY_HOLD_S + slots * SWAY_STEP_S;
  const delay = REVEAL_DELAY_S + REVEAL_DURATION_S;
  const rules = ['.sway{opacity:0}'];
  for (let slot = 0; slot < slots; slot++) {
    const start = ((SWAY_HOLD_S + slot * SWAY_STEP_S) / cycle) * PERCENT;
    const end = ((SWAY_HOLD_S + slot * SWAY_STEP_S + SWAY_FADE_S) / cycle) * PERCENT;
    rules.push(
      `.w${slot}{animation:carved-sway-${slot} ${num(cycle)}s ease-in-out ${num(delay)}s infinite}`,
      `@keyframes carved-sway-${slot}{0%,${num(start)}%{opacity:0}${num(end)}%,99.9%{opacity:1}100%{opacity:0}}`,
    );
  }
  return rules.join('');
}

/** Chisel strikes flash in sequence while stone chips fall away, timed around the crossfade. */
function buildOverlay(
  width: number,
  height: number,
  overlaySeed: string,
  intensity: number,
): {
  css: string;
  elements: string;
} {
  const random = seededRandom(overlaySeed);
  const between = (min: number, max: number) => min + random() * (max - min);
  const css: string[] = [];
  const elements: string[] = [];

  const level = Math.min(1, Math.max(0, intensity));
  const strikes = Math.round(STRIKES.min + (STRIKES.max - STRIKES.min) * level);
  const chips = Math.round(CHIPS.min + (CHIPS.max - CHIPS.min) * level);
  for (let index = 0; index < strikes; index++) {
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

  for (let index = 0; index < chips; index++) {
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
