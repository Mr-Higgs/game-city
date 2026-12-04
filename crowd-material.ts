import { MeshLambertMaterial, WebGPUCoordinateSystem, type Material, type MeshStandardMaterial, type CoordinateSystem } from 'three';

export function crowdBatchMaterial(coordinateSystem: CoordinateSystem) {
  const variants = new Map<Material, Material>();
  return (material: Material) => {
    const source = material as MeshStandardMaterial;
    if (coordinateSystem !== WebGPUCoordinateSystem || !source.isMeshStandardMaterial) return material;
    let variant = variants.get(source);
    if (!variant) {
      variant = new MeshLambertMaterial({
        color: source.color, map: source.map, side: source.side, alphaTest: source.alphaTest,
        alphaToCoverage: source.alphaToCoverage,
      });
      variants.set(source, variant);
    }
    return variant;
  };
}
