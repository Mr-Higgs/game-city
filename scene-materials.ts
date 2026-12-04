import type * as THREE from 'three';
import type { District } from './districts.ts';

export type StreetSurface = 'road' | 'pavers' | 'paint' | 'iron';
export type ScalarUniform = { value: number };
export type FacadeMaterial = THREE.Material & Pick<THREE.MeshStandardMaterial, 'emissiveIntensity'>;

export interface SceneMaterials {
  sky(legacy: THREE.ShaderMaterial): THREE.Material;
  ocean(legacy: THREE.ShaderMaterial): THREE.Material;
  rain(legacy: THREE.ShaderMaterial): THREE.Material;
  facade(legacy: THREE.MeshStandardMaterial, style: District | 'lobby',
    windows: ScalarUniform, nightSeed: ScalarUniform): FacadeMaterial;
  street(legacy: THREE.MeshStandardMaterial, period: number, wetness?: ScalarUniform): THREE.Material;
}

export interface SceneShadows {
  configure(cascades: number, shadowSize: number): void;
  update(direction: THREE.Vector3, color: THREE.Color, intensity: number,
    prepareMaterial: (material: THREE.Material) => void): void;
}

export interface SceneLighting {
  materials: SceneMaterials;
  shadows: SceneShadows;
  environment(): THREE.Texture | null;
}
