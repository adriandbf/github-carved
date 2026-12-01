/**
 * Procedural "carving" of a block into simple geometric busts. Every pixel of
 * the block gets a removal time from its distance to the target surface
 * (outside first, with chunky noise), so frames are thresholds of one field.
 */

export const FRAME_SIZE = 400;

export type FinishLevel = 'rough' | 'worked' | 'polished';
type Point = readonly [number, number];
type Rgb = readonly [number, number, number];

export interface Theme {
  readonly background: Rgb;
  readonly plinth: Rgb;
  readonly stone: Rgb;
  readonly edge: Rgb;
}

export const THEMES: Readonly<Record<'light' | 'dark', Theme>> = {
  light: {
    background: [239, 236, 230],
    plinth: [205, 199, 189],
    stone: [226, 221, 212],
    edge: [150, 143, 132],
  },
  dark: {
    background: [21, 23, 27],
    plinth: [52, 55, 61],
    stone: [206, 200, 190],
    edge: [110, 104, 96],
  },
};

const BLOCK = { left: 92, top: 56, right: 308, bottom: 344 };
const PLINTH = { left: 60, top: 344, right: 340, bottom: 376 };
/** How far the shared rough-out sits outside the union of the family's busts. */
const ENVELOPE_INFLATE = 8;
const NOISE_CELL = 10;
const TEXTURE_CELL = 6;
const NOISE_WEIGHT = 0.25;
const TONE_STEP = 7;
const RIM_WIDTH = 14;
const LIGHT: Point = [-0.6, -0.8];
const FINISH_ROUGHNESS: Readonly<Record<FinishLevel, number>> = {
  rough: 0.7,
  worked: 0.35,
  polished: 0,
};

export interface StatueShape {
  readonly id: string;
  /** Signed distance in pixels: negative inside the bust. */
  readonly distance: (point: Point) => number;
}

const circle =
  (center: Point, radius: number) =>
  ([x, y]: Point) =>
    Math.hypot(x - center[0], y - center[1]) - radius;

/** Exact signed distance to a simple polygon (after Inigo Quilez). */
const polygon = (vertices: readonly Point[]) => (point: Point) => {
  const [px, py] = point;
  let [lastX, lastY] = vertices.at(-1)!;
  let minSquared = Infinity;
  let sign = 1;
  for (const [x, y] of vertices) {
    const ex = lastX - x;
    const ey = lastY - y;
    const wx = px - x;
    const wy = py - y;
    const t = Math.min(1, Math.max(0, (wx * ex + wy * ey) / (ex * ex + ey * ey)));
    minSquared = Math.min(minSquared, (wx - ex * t) ** 2 + (wy - ey * t) ** 2);
    const crosses = [py >= y, py < lastY, ex * wy > ey * wx];
    if (crosses.every(Boolean) || crosses.every((value) => !value)) sign = -sign;
    lastX = x;
    lastY = y;
  }
  return sign * Math.sqrt(minSquared);
};

const union =
  (...shapes: ((point: Point) => number)[]) =>
  (point: Point) =>
    Math.min(...shapes.map((shape) => shape(point)));

export const STATUES: readonly StatueShape[] = [
  {
    id: 'sphere-01',
    distance: union(
      circle([200, 150], 70),
      polygon([
        [175, 200],
        [225, 200],
        [225, 240],
        [175, 240],
      ]),
      polygon([
        [150, 230],
        [250, 230],
        [300, 344],
        [100, 344],
      ]),
    ),
  },
  {
    id: 'spire-01',
    distance: union(
      polygon([
        [200, 70],
        [260, 160],
        [200, 250],
        [140, 160],
      ]),
      polygon([
        [160, 240],
        [240, 240],
        [290, 344],
        [110, 344],
      ]),
    ),
  },
];

/** Deterministic hash noise in [-1, 1] for a grid cell. */
function cellNoise(x: number, y: number, cell: number, seed: number): number {
  let h =
    Math.imul(Math.floor(x / cell), 374761393) ^ Math.imul(Math.floor(y / cell), 668265263) ^ seed;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return ((h >>> 0) / 0xffffffff) * 2 - 1;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const inside = (rect: typeof BLOCK, x: number, y: number) =>
  x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom;

/** Per-pixel fields for one statue, computed once and thresholded per stage. */
export interface CarvingField {
  readonly statueDistance: Float64Array;
  /** Carving progress (0–1) at which each pixel is removed; Infinity if never. */
  readonly removalTime: Float64Array;
}

/** `branch` is the carving progress where shared frames end and the statue phase begins. */
export function buildField(statue: StatueShape | null, branch: number): CarvingField {
  const pixels = FRAME_SIZE * FRAME_SIZE;
  const envelope = new Float64Array(pixels);
  const statueDistance = new Float64Array(pixels);
  let maxOutside = 0;
  let maxInsideEnvelope = 0;
  for (let index = 0; index < pixels; index++) {
    const point: Point = [(index % FRAME_SIZE) + 0.5, Math.floor(index / FRAME_SIZE) + 0.5];
    envelope[index] = Math.min(...STATUES.map((shape) => shape.distance(point))) - ENVELOPE_INFLATE;
    statueDistance[index] = statue ? statue.distance(point) : -1;
    if (!inside(BLOCK, point[0], point[1])) continue;
    if (envelope[index]! > 0) maxOutside = Math.max(maxOutside, envelope[index]!);
    else if (statueDistance[index]! > 0)
      maxInsideEnvelope = Math.max(maxInsideEnvelope, statueDistance[index]!);
  }

  const removalTime = new Float64Array(pixels).fill(Infinity);
  for (let index = 0; index < pixels; index++) {
    const x = index % FRAME_SIZE;
    const y = Math.floor(index / FRAME_SIZE);
    if (!inside(BLOCK, x, y)) {
      removalTime[index] = -1;
      continue;
    }
    const jitter = cellNoise(x, y, NOISE_CELL, 7) * NOISE_WEIGHT;
    if (envelope[index]! > 0) {
      // Shared phase: carve from the block down to the envelope, outside first.
      removalTime[index] = branch * clamp(1 - envelope[index]! / maxOutside + jitter, 0.02, 0.98);
    } else if (statueDistance[index]! > 0) {
      // Statue phase: carve from the envelope down to this statue's surface.
      removalTime[index] =
        branch +
        (1 - branch) * clamp(1 - statueDistance[index]! / maxInsideEnvelope + jitter, 0.02, 0.97);
    }
  }
  return { statueDistance, removalTime };
}

/** Rasterizes one frame as RGB bytes. `finish` is only set for the final stage. */
export function renderFrame(
  field: CarvingField,
  progress: number,
  theme: Theme,
  finish: FinishLevel | null,
  shadeStatue: boolean,
): Uint8Array {
  const present = (x: number, y: number) =>
    x >= 0 &&
    y >= 0 &&
    x < FRAME_SIZE &&
    y < FRAME_SIZE &&
    progress < field.removalTime[y * FRAME_SIZE + x]!;
  const roughness = finish ? FINISH_ROUGHNESS[finish] : 1 - progress * 0.5;
  const rgb = new Uint8Array(FRAME_SIZE * FRAME_SIZE * 3);

  for (let y = 0; y < FRAME_SIZE; y++) {
    for (let x = 0; x < FRAME_SIZE; x++) {
      let color: Rgb = inside(PLINTH, x, y) ? theme.plinth : theme.background;
      if (present(x, y)) {
        const isEdge =
          !present(x - 1, y) || !present(x + 1, y) || !present(x, y - 1) || !present(x, y + 1);
        if (isEdge) {
          color = theme.edge;
        } else {
          let tone = Math.round(cellNoise(x, y, TEXTURE_CELL, 11) * 2 * roughness);
          if (shadeStatue) tone += rimLight(field.statueDistance, x, y);
          color = theme.stone.map((channel) =>
            clamp(channel + tone * TONE_STEP, 0, 255),
          ) as unknown as Rgb;
        }
      }
      rgb.set(color, (y * FRAME_SIZE + x) * 3);
    }
  }
  return rgb;
}

/** Brightens surfaces facing the light near the statue's edge, for a sense of volume. */
function rimLight(distance: Float64Array, x: number, y: number): number {
  const at = (px: number, py: number) =>
    distance[clamp(py, 0, FRAME_SIZE - 1) * FRAME_SIZE + clamp(px, 0, FRAME_SIZE - 1)]!;
  const depth = -at(x, y);
  if (depth < 0 || depth > RIM_WIDTH) return 0;
  const nx = at(x + 1, y) - at(x - 1, y);
  const ny = at(x, y + 1) - at(x, y - 1);
  const length = Math.hypot(nx, ny) || 1;
  const facing = -(nx * LIGHT[0] + ny * LIGHT[1]) / length;
  return Math.round(facing * 2 * (1 - depth / RIM_WIDTH));
}
