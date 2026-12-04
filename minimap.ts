import type { Point } from './lanes';

export function minimapWaypoint(offset: Point, size: number, footer: number, margin: number) {
  const center = size / 2;
  const xLimit = center - margin;
  const zLimit = xLimit - (offset.z > 0 ? footer : 0);
  const scale = Math.max(1, Math.abs(offset.x) / xLimit, Math.abs(offset.z) / zLimit);
  return { x: center + offset.x / scale, y: center + offset.z / scale };
}
