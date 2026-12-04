type Position = { x: number; y: number; z: number };

export function pedestrianContact(point: Position, car: Position, yaw: number, width: number, length: number, speed: number) {
  const height = car.y - point.y;
  if (speed < 4 || height < 0 || height > 1) return false;
  const x = point.x - car.x;
  const z = point.z - car.z;
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  const side = Math.max(0, Math.abs(x * cos - z * sin) - width / 2);
  const end = Math.max(0, Math.abs(x * sin + z * cos) - length / 2);
  return side ** 2 + end ** 2 <= .25 ** 2;
}
