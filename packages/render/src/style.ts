import { encodeBase64 } from './encoding';

export type ThemeName = 'light' | 'dark';

export interface EmbeddedImage {
  readonly mimeType: string;
  readonly bytes: Uint8Array;
}

export interface ThemeColors {
  readonly background: string;
  readonly text: string;
  readonly chip: string;
  /** Wrapped stat cards. */
  readonly card: string;
  readonly cardLabel: string;
  readonly cardValue: string;
}

/** Backgrounds match the style packs' baked-in backdrops. */
export const THEME_COLORS: Readonly<Record<ThemeName, ThemeColors>> = {
  light: {
    background: '#efece6',
    text: '#5a544c',
    chip: '#b9b1a4',
    card: '#f8f6f2',
    cardLabel: '#8a8378',
    cardValue: '#2f2b26',
  },
  dark: {
    background: '#15171b',
    text: '#cfc8bc',
    chip: '#8f887d',
    card: '#1f2228',
    cardLabel: '#9a9388',
    cardValue: '#f1ece3',
  },
};

export const FONT_STACK = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";

/** Shows the light layers by default and the dark ones under prefers-color-scheme: dark. */
export const THEME_SWITCH_CSS =
  '.theme-dark{display:none}@media (prefers-color-scheme:dark){.theme-light{display:none}.theme-dark{display:inline}}';

/** Fixed-precision number formatting, so output is byte-identical everywhere. */
export function num(value: number): string {
  const text = value.toFixed(1);
  return text.endsWith('.0') ? text.slice(0, -2) : text;
}

export function dataUri(image: EmbeddedImage): string {
  return `data:${image.mimeType};base64,${encodeBase64(image.bytes)}`;
}
