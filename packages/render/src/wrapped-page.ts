import { escapeXml as escapeHtml } from './encoding';
import { THEME_COLORS, FONT_STACK } from './style';
import type { StatCard } from './wrapped-svg';

export interface WrappedPageOptions {
  readonly login: string;
  readonly year: number;
  readonly statueName: string;
  readonly caption: string;
  readonly cards: readonly StatCard[];
  /** Frame URLs for every stage in carving order, per theme. */
  readonly stages: readonly { readonly light: string; readonly dark: string }[];
  /** Absolute URL of this page, for sharing. */
  readonly pageUrl: string;
  /** Absolute URL of an image for social previews. */
  readonly shareImageUrl: string;
  /** The README image URL people copy into their profile. */
  readonly readmeImageUrl: string;
  readonly credit: { readonly source: string; readonly license: string; readonly url: string };
}

/** Seconds each stage stays on screen while the reveal plays. */
const STAGE_SECONDS = 0.18;

/**
 * The full Wrapped page: every carving stage with a scrubber and play button, the stat
 * cards, a README snippet and the statue's credit. Works without JavaScript (it then
 * shows the finished statue).
 */
export function renderWrappedPage(options: WrappedPageOptions): string {
  const { login, year, stages } = options;
  const title = `${login}'s ${year}, carved`;
  const description = `${options.caption}. ${options.cards.map((card) => `${card.label}: ${card.value}`).join(' · ')}.`;
  const finalIndex = stages.length - 1;
  const light = THEME_COLORS.light;
  const dark = THEME_COLORS.dark;
  const snippet = `<img alt="GitHub Carved Wrapped" src="${options.readmeImageUrl}" />`;

  const pictures = stages
    .map(
      (stage, index) =>
        `<picture class="stage${index === finalIndex ? ' shown' : ''}" data-stage="${index}">` +
        `<source media="(prefers-color-scheme: dark)" srcset="${escapeHtml(stage.dark)}">` +
        `<img src="${escapeHtml(stage.light)}" alt="${index === finalIndex ? escapeHtml(`${options.statueName}, finished`) : ''}" width="600" height="600"></picture>`,
    )
    .join('\n        ');
  const cards = options.cards
    .map(
      (card) =>
        `<div class="card"><p class="label">${escapeHtml(card.label)}</p><p class="value">${escapeHtml(card.value)}</p><p class="detail">${escapeHtml(card.detail)}</p></div>`,
    )
    .join('\n        ');

  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${escapeHtml(title)} · GitHub Carved</title>
    <meta name="description" content="${escapeHtml(description)}">
    <meta property="og:type" content="website">
    <meta property="og:title" content="${escapeHtml(title)}">
    <meta property="og:description" content="${escapeHtml(description)}">
    <meta property="og:url" content="${escapeHtml(options.pageUrl)}">
    <meta property="og:image" content="${escapeHtml(options.shareImageUrl)}">
    <meta name="twitter:card" content="summary_large_image">
    <style>
      :root { --bg: ${light.background}; --text: ${light.text}; --card: ${light.card}; --label: ${light.cardLabel}; --value: ${light.cardValue}; color-scheme: light dark; }
      @media (prefers-color-scheme: dark) { :root { --bg: ${dark.background}; --text: ${dark.text}; --card: ${dark.card}; --label: ${dark.cardLabel}; --value: ${dark.cardValue}; } }
      * { box-sizing: border-box; }
      body { margin: 0; background: var(--bg); color: var(--text); font-family: ${FONT_STACK}; }
      main { max-width: 1040px; margin: 0 auto; padding: 32px 16px 48px; }
      h1 { color: var(--value); font-size: clamp(28px, 5vw, 44px); margin: 0 0 4px; }
      .caption { margin: 0 0 24px; }
      .layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 24px; align-items: start; }
      @media (max-width: 760px) { .layout { grid-template-columns: 1fr; } }
      .viewer { position: relative; aspect-ratio: 1; }
      .stage { position: absolute; inset: 0; opacity: 0; }
      .stage.shown { opacity: 1; }
      .stage img { width: 100%; height: 100%; display: block; border-radius: 12px; }
      .controls { display: flex; gap: 12px; align-items: center; margin-top: 12px; }
      .controls[hidden] { display: none; }
      button { font: inherit; border: 0; border-radius: 8px; padding: 8px 14px; background: var(--card); color: var(--value); cursor: pointer; }
      input[type=range] { flex: 1; accent-color: var(--label); }
      .cards { display: grid; gap: 10px; }
      .card { background: var(--card); border-radius: 10px; padding: 14px 18px; }
      .card p { margin: 0; }
      .label { color: var(--label); font-size: 12px; font-weight: 600; letter-spacing: .08em; text-transform: uppercase; }
      .value { color: var(--value); font-size: 26px; font-weight: 700; margin: 4px 0 !important; }
      .detail { color: var(--label); font-size: 14px; }
      h2 { color: var(--value); font-size: 18px; margin: 32px 0 8px; }
      pre { background: var(--card); border-radius: 8px; padding: 12px; overflow-x: auto; white-space: pre-wrap; word-break: break-all; }
      footer { margin-top: 32px; font-size: 13px; }
      a { color: inherit; }
    </style>
  </head>
  <body>
    <main>
      <h1>${escapeHtml(title)}</h1>
      <p class="caption">${escapeHtml(options.caption)}</p>
      <div class="layout">
        <div>
          <div class="viewer">
        ${pictures}
          </div>
          <div class="controls" hidden>
            <button type="button" id="play">Replay the carving</button>
            <input type="range" id="scrub" min="0" max="${finalIndex}" value="${finalIndex}" aria-label="Carving stage">
          </div>
        </div>
        <div class="cards">
        ${cards}
        </div>
      </div>
      <h2>Put it in your profile README</h2>
      <pre id="snippet">${escapeHtml(snippet)}</pre>
      <button type="button" id="copy">Copy</button>
      <footer>
        Statue: ${escapeHtml(options.statueName)}, from <a href="${escapeHtml(options.credit.url)}">${escapeHtml(options.credit.source)}</a> (${escapeHtml(options.credit.license)}).
        Made with GitHub Carved.
      </footer>
    </main>
    <script>
      (() => {
        const stages = [...document.querySelectorAll('.stage')];
        const scrub = document.getElementById('scrub');
        const show = (index) => {
          stages.forEach((stage, i) => stage.classList.toggle('shown', i === index));
          scrub.value = String(index);
        };
        let timer = null;
        const play = () => {
          clearInterval(timer);
          let index = 0;
          show(index);
          timer = setInterval(() => {
            index += 1;
            show(index);
            if (index >= stages.length - 1) clearInterval(timer);
          }, ${STAGE_SECONDS * 1000});
        };
        document.querySelector('.controls').hidden = false;
        document.getElementById('play').addEventListener('click', play);
        scrub.addEventListener('input', () => { clearInterval(timer); show(Number(scrub.value)); });
        document.getElementById('copy').addEventListener('click', () => {
          navigator.clipboard.writeText(document.getElementById('snippet').textContent);
        });
        if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play();
      })();
    </script>
  </body>
</html>
`;
}
