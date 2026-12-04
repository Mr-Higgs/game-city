import * as THREE from 'three';

export const LUT_SIZE = 16;
const profiles = [
  { lift: [.008, .006, .016], gain: [.89, .95, 1.07], saturation: .83 },
  { lift: [.018, .01, .014], gain: [1.03, .98, .97], saturation: .98 },
  { lift: [.003, .005, .007], gain: [1.01, 1.01, .99], saturation: 1.09 },
  { lift: [.016, .008, .003], gain: [1.10, 1.01, .91], saturation: 1.04 },
];
const times = [[0, 0], [4, 0], [6, 1], [12, 2], [18, 3], [22, 0], [24, 0]] as const;

export function gradeAt(hour: number) {
  const time = ((hour % 24) + 24) % 24;
  for (let i = 1; i < times.length; i++) {
    const [end, to] = times[i];
    if (time <= end) {
      const [start, from] = times[i - 1];
      return { from, to, mix: THREE.MathUtils.smoothstep(time, start, end) };
    }
  }
  return { from: 0, to: 0, mix: 0 };
}

export function createGradingLut() {
  const size = LUT_SIZE;
  const data = new Uint8Array(size ** 3 * profiles.length * 4);
  for (const [index, profile] of profiles.entries()) {
    for (let b = 0; b < size; b++) for (let g = 0; g < size; g++) for (let r = 0; r < size; r++) {
      const input = [r / (size - 1), g / (size - 1), b / (size - 1)];
      const luminance = .2126 * input[0] + .7152 * input[1] + .0722 * input[2];
      const offset = ((index * size + b) * size ** 2 + g * size + r) * 4;
      for (let channel = 0; channel < 3; channel++) {
        const color = THREE.MathUtils.lerp(luminance, input[channel], profile.saturation);
        data[offset + channel] = Math.round(255 * THREE.MathUtils.clamp(
          color * profile.gain[channel] + (1 - luminance) * profile.lift[channel], 0, 1));
      }
      data[offset + 3] = 255;
    }
  }
  const lut = new THREE.Data3DTexture(data, size, size, size * profiles.length);
  lut.minFilter = lut.magFilter = THREE.LinearFilter;
  lut.needsUpdate = true;
  return lut;
}
