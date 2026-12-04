import { peakStreetCrowd } from './weather.ts';

export const bodyCount = 12;
export const variantCount = 4;

function random(seed: number, salt: number) {
  let bits = Math.imul(seed ^ salt, 0x9e3779b1);
  bits = Math.imul(bits ^ (bits >>> 16), 0x7feb352d);
  return ((bits ^ (bits >>> 15)) >>> 0) / 0x100000000;
}

export function crowdAppearance(seed: number) {
  return {
    body: Math.floor(random(seed, 51) * bodyCount),
    style: Math.floor(random(seed, 198) * variantCount),
    height: .95 + random(seed, 924) * .10,
    cadence: .86 + random(seed, 77) * .28,
    phase: random(seed, 914) * Math.PI * 2,
  };
}

export function crowdTier(distanceSquared: number, previous: number) {
  if (distanceSquared < (previous === 0 ? 21 : 18) ** 2) return 0;
  if (distanceSquared < (previous === 1 ? 51 : 46) ** 2) return 1;
  return 2;
}

export function nearCrowd<T>(
  walkers: readonly T[], distanceSquared: (walker: T) => number, tierOf: (walker: T) => number,
) {
  return new Set(walkers.flatMap(walker => {
    const distance = distanceSquared(walker);
    const tier = tierOf(walker);
    return crowdTier(distance, tier) === 0
      ? [{ walker, distance: Math.sqrt(distance) - (tier === 0 ? 2 : 0) }] : [];
  }).sort((a, b) => a.distance - b.distance).slice(0, 4).map(({ walker }) => walker));
}

export function sidewalkTrack(center: number, occupied: (coordinate: number) => boolean) {
  return [0, -.6, .6, -1, 1].map(offset => center + offset).find(coordinate => !occupied(coordinate));
}

export function crowdLimit(preset: number, timeOfDay: number, mpfbReady: boolean) {
  return mpfbReady ? Math.round(preset * timeOfDay / peakStreetCrowd) : Math.min(preset, timeOfDay);
}
