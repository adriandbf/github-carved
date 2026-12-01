import { escapeXml } from './encoding';
import {
  dataUri,
  FONT_STACK,
  num,
  THEME_COLORS,
  THEME_SWITCH_CSS,
  type EmbeddedImage,
  type ThemeName,
} from './style';

export interface StatCard {
  readonly label: string;
  readonly value: string;
  readonly detail: string;
}

export interface WrappedSvgOptions {
  /** Per theme, the key stages in carving order: the last one is the finished statue. */
  readonly frames: readonly {
    readonly theme: ThemeName;
    readonly stages: readonly EmbeddedImage[];
  }[];
  /** One card per reveal; card i (from the second) carves stage i. */
  readonly cards: readonly StatCard[];
  readonly caption: string;
  readonly title: string;
}

const IMAGE_SIZE = 400;
const PADDING = 20;
const CARD_WIDTH = 380;
const CARD_HEIGHT = 92;
const CARD_GAP = 10;
const CARD_RADIUS = 10;
const CAPTION_HEIGHT = 40;
const WIDTH = PADDING * 3 + IMAGE_SIZE + CARD_WIDTH;
const HEIGHT = PADDING * 2 + IMAGE_SIZE + CAPTION_HEIGHT;
const FIRST_REVEAL_S = 0.6;
const REVEAL_INTERVAL_S = 1.5;
const FADE_S = 0.8;

/**
 * The README version of Wrapped: four key stages beside four stat cards. Each card
 * that appears carves the statue one key stage further, ending on the finished bust.
 */
export function renderWrappedSvg(options: WrappedSvgOptions): string {
  const { frames, cards } = options;
  if (frames.length === 0) throw new Error('At least one themed frame set is required.');
  const reveal = (index: number) => num(FIRST_REVEAL_S + index * REVEAL_INTERVAL_S);
  const cardX = PADDING * 2 + IMAGE_SIZE;

  const layers = frames.map(({ theme, stages }) => {
    const colors = THEME_COLORS[theme];
    const images = stages.map((stage, index) => {
      // The first stage is visible from the start; each later one fades in with its card.
      const timing =
        index === 0 ? '' : ` class="step" style="animation-delay:${reveal(index - 1)}s"`;
      return `<image${timing} x="${PADDING}" y="${PADDING}" width="${IMAGE_SIZE}" height="${IMAGE_SIZE}" href="${dataUri(stage)}"/>`;
    });
    const cardShapes = cards.map((card, index) => {
      const y = PADDING + index * (CARD_HEIGHT + CARD_GAP);
      return [
        `<g class="step" style="animation-delay:${reveal(index)}s">`,
        `<rect x="${cardX}" y="${y}" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" rx="${CARD_RADIUS}" fill="${colors.card}"/>`,
        `<text class="label" x="${cardX + 18}" y="${y + 24}" fill="${colors.cardLabel}">${escapeXml(card.label.toUpperCase())}</text>`,
        `<text class="value" x="${cardX + 18}" y="${y + 56}" fill="${colors.cardValue}">${escapeXml(card.value)}</text>`,
        `<text class="detail" x="${cardX + 18}" y="${y + 78}" fill="${colors.cardLabel}">${escapeXml(card.detail)}</text>`,
        '</g>',
      ].join('');
    });
    return [
      `<g class="theme theme-${theme}">`,
      `<rect width="${WIDTH}" height="${HEIGHT}" fill="${colors.background}"/>`,
      ...images,
      ...cardShapes,
      `<text class="caption step" style="animation-delay:${reveal(cards.length - 1)}s" x="${num(WIDTH / 2)}" y="${num(HEIGHT - CAPTION_HEIGHT / 2 - 4)}" fill="${colors.text}">${escapeXml(options.caption)}</text>`,
      '</g>',
    ].join('');
  });

  const css = [
    `text{font-family:${FONT_STACK}}`,
    '.label{font-size:12px;font-weight:600;letter-spacing:.08em}',
    '.value{font-size:26px;font-weight:700}',
    '.detail{font-size:13px}',
    '.caption{font-size:14px;text-anchor:middle;dominant-baseline:central}',
    `.step{opacity:0;animation:carved-step ${num(FADE_S)}s ease-in-out forwards}`,
    '@keyframes carved-step{to{opacity:1}}',
    frames.length > 1 ? THEME_SWITCH_CSS : '',
    '@media (prefers-reduced-motion:reduce){.step{animation:none;opacity:1}}',
  ].join('');

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${HEIGHT}" viewBox="0 0 ${WIDTH} ${HEIGHT}" role="img" aria-labelledby="carved-title">`,
    `<title id="carved-title">${escapeXml(options.title)}</title>`,
    `<style>${css}</style>`,
    ...layers,
    '</svg>',
    '',
  ].join('\n');
}
