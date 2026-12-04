import type * as THREE from 'three';

type ArtImage = HTMLCanvasElement | HTMLImageElement | ImageBitmap;

export class ArtTextureBudget {
  private readonly materials = new WeakMap<THREE.Material, number>();
  private readonly originals = new WeakMap<THREE.Texture, ArtImage>();
  private readonly limits = new WeakMap<THREE.Texture, number>();
  cap = 2048;

  prepare = (material: THREE.Material) => {
    if (this.materials.get(material) === this.cap) return;
    this.materials.set(material, this.cap);
    for (const value of Object.values(material)) {
      if (value?.isTexture) this.limit(value);
    }
  };

  private limit(texture: THREE.Texture) {
    if (this.limits.get(texture) === this.cap || !texture.image) return;
    const source = this.originals.get(texture) ?? texture.image;
    if (!(source instanceof HTMLCanvasElement || source instanceof HTMLImageElement
        || (typeof ImageBitmap !== 'undefined' && source instanceof ImageBitmap))) return;
    const width = source instanceof HTMLImageElement ? source.naturalWidth : source.width;
    const height = source instanceof HTMLImageElement ? source.naturalHeight : source.height;
    if (!width || !height) return;
    const scale = Math.min(1, this.cap / Math.max(width, height));
    if (scale < 1) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(width * scale));
      canvas.height = Math.max(1, Math.floor(height * scale));
      const context = canvas.getContext('2d');
      if (!context) return;
      context.drawImage(source, 0, 0, canvas.width, canvas.height);
      this.originals.set(texture, source);
      texture.image = canvas;
      texture.needsUpdate = true;
    } else if (texture.image !== source) {
      texture.image = source;
      texture.needsUpdate = true;
    }
    this.limits.set(texture, this.cap);
  }
}
