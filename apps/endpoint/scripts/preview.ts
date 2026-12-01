/**
 * Serves the Worker locally with fixture contribution data, for looking at pages and
 * images in a browser. Try /wrapped/adrian-heavy/2026 or /carved/adrian-sparse.svg.
 *
 * Usage: pnpm --filter @carved/endpoint preview [pack] [port]
 */
import { startLocalWorker } from './local-worker';

const pack = process.argv[2] ?? 'geo-placeholder';
const port = Number(process.argv[3] ?? 8788);
const { miniflare, packFiles } = await startLocalWorker({ pack, port });
const url = await miniflare.ready;
console.log(`Serving ${pack} (${packFiles} files) at ${url.href}`);
console.log(`Try ${url.href}wrapped/adrian-heavy/2026`);
