import * as THREE from 'three';
import { NodeMaterial, QuadMesh, RenderPipeline, type Node, type WebGPURenderer } from 'three/webgpu';
import { ao } from 'three/addons/tsl/display/GTAONode.js';
import { smaa } from 'three/addons/tsl/display/SMAANode.js';
import {
  Break, Fn, If, Loop, abs, agxToneMapping, clamp, dot, exp, float, fract, getScreenPosition, getViewPosition,
  max, min, mix, pow, reflect, screenCoordinate, smoothstep, sRGBTransferOETF, texture, texture3D, uniform, uv, vec2, vec3, vec4,
} from 'three/tsl';
import { NodeGlossyMask } from './node-reflections.ts';
import { createGradingLut, gradeAt, LUT_SIZE } from './render-look.ts';
import type { FrameLook } from './render-pipeline.ts';
import { qualityLevels, type EffectLevel, type Settings } from './settings.ts';

const buffer = (hdr = true) => new THREE.RenderTarget(1, 1, {
  type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType, depthBuffer: false,
});
const levelValue = (level: EffectLevel, low: number, high: number) => level === 'high' ? high : level === 'low' ? low : 0;
function stage(fragmentNode: Node) {
  const material = new NodeMaterial();
  material.fragmentNode = fragmentNode;
  material.depthTest = material.depthWrite = false;
  return material;
}

export class NodeRenderPipeline {
  private readonly depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  private readonly beauty = new THREE.RenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: this.depth });
  private readonly effects = buffer();
  private readonly bloomA = buffer();
  private readonly bloomB = buffer();
  private readonly grade = buffer(false);
  private readonly glossy = new NodeGlossyMask(this.depth);
  private readonly quad = new QuadMesh();
  private readonly display: RenderPipeline;
  private readonly aoPass: ReturnType<typeof ao>;
  private readonly aaPass = smaa(texture(this.grade.texture));
  private readonly lut = createGradingLut();
  private readonly size = new THREE.Vector2();
  private readonly bloomSize = uniform(new THREE.Vector2());
  private readonly horizon = uniform(new THREE.Color());
  private readonly sunColor = uniform(new THREE.Color());
  private readonly sunDirection = uniform(new THREE.Vector3());
  private readonly gradeProfile = uniform(new THREE.Vector3());
  private readonly sunlight = uniform(0);
  private readonly haze = uniform(0);
  private readonly aoMix = uniform(0);
  private readonly bloomMix = uniform(0);
  private readonly tone = uniform(1);
  private readonly gradeMix = uniform(1);
  private readonly blur = uniform(0);
  private readonly grain = uniform(0);
  private readonly vignette = uniform(0);
  private readonly frame = uniform(0);
  private readonly reflectionsOn = uniform(false);
  private readonly hdrInput = texture(this.effects.texture);
  private geometry?: NodeMaterial;
  private geometryKey = '';
  private readonly bloomHorizontal: NodeMaterial;
  private readonly bloomVertical: NodeMaterial;
  private readonly grading: NodeMaterial;
  private aa = false;
  private aaScale = 1;
  private configured = false;
  private reflectionSteps = 0;
  private wetOnly = false;
  private hazeStrength = 0;
  private speedBlur = 0;

  constructor(
    private readonly renderer: WebGPURenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    renderer.info.autoReset = false;
    this.display = new RenderPipeline(renderer);
    this.display.outputColorTransform = false;
    const setAASize = this.aaPass.setSize.bind(this.aaPass);
    this.aaPass.setSize = (w, h) => setAASize(Math.max(1, Math.floor(w * this.aaScale)), Math.max(1, Math.floor(h * this.aaScale)));
    // Three reconstructs view-space normals from the depth buffer when no normal texture is supplied.
    this.aoPass = ao(texture(this.depth), null!, camera);
    this.aoPass.radius.value = 1.2;
    this.aoPass.thickness.value = .65;
    this.aoPass.distanceFallOff.value = .7;
    this.bloomHorizontal = this.bloomMaterial(this.hdrInput, vec2(this.bloomSize.x, 0), true);
    this.bloomVertical = this.bloomMaterial(texture(this.bloomA.texture), vec2(0, this.bloomSize.y), false);
    const bloom = texture(this.bloomB.texture);
    const lutColor = (color: ReturnType<typeof vec3>, profile: ReturnType<typeof float>) => {
      const cell = clamp(color, 0, 1).mul(LUT_SIZE - 1).add(.5);
      return texture3D(this.lut, vec3(cell.xy, cell.z.add(profile.mul(LUT_SIZE)).mul(.25)).div(LUT_SIZE)).rgb;
    };
    this.grading = stage(Fn(() => {
      const color = this.hdrInput.sample(uv()).rgb.toVar();
      If(this.bloomMix.greaterThan(0), () => { color.addAssign(bloom.sample(uv()).rgb.mul(this.bloomMix)); });
      If(this.tone.greaterThan(0), () => {
        color.assign(mix(clamp(color, 0, 1), vec3(agxToneMapping(color, float(1.06))), this.tone));
      });
      If(this.gradeMix.greaterThan(0), () => {
        const from = lutColor(color, this.gradeProfile.x);
        const to = lutColor(color, this.gradeProfile.y);
        color.assign(mix(color, mix(from, to, this.gradeProfile.z), this.gradeMix));
      });
      return vec4(color, 1);
    })());
  }

  configure(width: number, height: number, settings: Settings) {
    const preset = qualityLevels[settings.quality];
    const level = (effect: Parameters<Settings['effect']>[0]) => settings.effect(effect);
    this.renderer.setSize(width, height);
    const { x: w, y: h } = this.renderer.getDrawingBufferSize(this.size);
    this.wetOnly = preset.reflections === 'wet';
    this.reflectionSteps = preset.reflections === 'glossy' ? levelValue(level('reflections'), 12, 24)
      : this.wetOnly ? levelValue(level('reflections'), 8, 12) : 0;
    this.aoMix.value = levelValue(level('ao'), .48, .67);
    this.aoPass.resolutionScale = level('ao') === 'high' ? preset.aoScale || .5 : .5;
    this.aoPass.samples.value = level('ao') === 'high' ? Math.max(12, preset.aoSamples) : preset.aoSamples || 6;
    this.hazeStrength = levelValue(level('fog'), .00135, .0035);
    this.bloomMix.value = levelValue(level('bloom'), .17, .28);
    this.tone.value = levelValue(level('tone'), .6, 1);
    this.gradeMix.value = levelValue(level('grade'), .5, 1);
    this.speedBlur = levelValue(level('blur'), .04, .065);
    this.grain.value = levelValue(level('grain'), .013, .024);
    this.vignette.value = levelValue(level('vignette'), .13, .24);
    for (const target of [this.beauty, this.effects, this.grade, this.glossy.target]) target.setSize(w, h);
    const bloomScale = level('bloom') === 'high' ? .25 : .125;
    this.bloomA.setSize(Math.max(1, Math.floor(w * bloomScale)), Math.max(1, Math.floor(h * bloomScale)));
    this.bloomB.setSize(this.bloomA.width, this.bloomA.height);
    this.bloomSize.value.set(1.5 / this.bloomA.width, 1.5 / this.bloomA.height);
    const key = `${Boolean(this.aoMix.value)}:${this.reflectionSteps}`;
    if (key !== this.geometryKey) {
      this.geometry?.dispose();
      this.geometry = this.geometryMaterial(Boolean(this.aoMix.value), this.reflectionSteps);
      this.geometryKey = key;
    }
    const aa = level('aa') !== 'off';
    this.aaScale = level('aa') === 'high' ? 1 : .75;
    if (!this.configured || aa !== this.aa) {
      this.display.outputNode = this.filmMaterial(aa ? this.aaPass.getTextureNode() : texture(this.grade.texture));
      this.display.needsUpdate = true;
      this.aa = aa;
    }
    this.configured = true;
  }

  render(look: FrameLook) {
    const renderer = this.renderer;
    renderer.info.reset();
    renderer.setRenderTarget(this.beauty);
    renderer.render(this.scene, this.camera);
    this.horizon.value.copy(look.horizon);
    this.sunColor.value.copy(look.sunColor);
    this.sunDirection.value.copy(look.sunDirection);
    this.sunlight.value = look.sunlight;
    this.haze.value = this.hazeStrength * (1 + look.weatherHaze);
    const reflections = this.reflectionSteps > 0 && (!this.wetOnly || look.roadWetness > .08);
    this.reflectionsOn.value = reflections;
    const effects = this.aoMix.value || this.haze.value || reflections;
    if (reflections) this.glossy.render(renderer, this.scene, this.camera, look.roadWetness, this.wetOnly);
    if (effects) this.draw(this.geometry!, this.effects);
    this.hdrInput.value = effects ? this.effects.texture : this.beauty.texture;
    if (this.bloomMix.value) {
      this.draw(this.bloomHorizontal, this.bloomA);
      this.draw(this.bloomVertical, this.bloomB);
    }
    const { from, to, mix: blend } = gradeAt(look.hour);
    this.gradeProfile.value.set(from, to, blend);
    this.draw(this.grading, this.grade);
    this.blur.value = THREE.MathUtils.smoothstep(look.speed, 10, 44) * this.speedBlur;
    this.frame.value = (this.frame.value + 1) % 4096;
    renderer.setRenderTarget(null);
    this.display.render();
  }

  private draw(material: NodeMaterial, target: THREE.RenderTarget) {
    this.renderer.setRenderTarget(target);
    this.quad.material = material;
    this.quad.render(this.renderer);
  }

  private geometryMaterial(useAO: boolean, steps: number) {
    const beauty = texture(this.beauty.texture);
    const depth = texture(this.depth);
    const glossy = texture(this.glossy.target.texture);
    const aoTexture = this.aoPass.getTextureNode();
    const projection = uniform(this.camera.projectionMatrix);
    const inverse = uniform(this.camera.projectionMatrixInverse);
    const worldMatrix = uniform(this.camera.matrixWorld);
    const eye = uniform(this.camera.position);
    const positionAt = (point: ReturnType<typeof vec2>) => getViewPosition(point, depth.sample(point).r, inverse);
    return stage(Fn(() => {
      const point = uv();
      const color = beauty.sample(point).rgb.toVar();
      If(depth.sample(point).r.lessThan(.999999), () => {
        const origin = positionAt(point).toVar();
        if (useAO) {
          const sum = float(0).toVar(), weight = float(0).toVar();
          const pixel = this.aoPass.resolution;
          for (const [x, y] of [[1,1],[-1,1],[-1,-1],[1,-1]]) {
            const at = point.add(vec2(x, y).mul(.55).div(pixel)).toVar();
            const w = abs(positionAt(at).z.sub(origin.z)).mul(12).add(1).reciprocal();
            sum.addAssign(aoTexture.sample(at).r.mul(w));
            weight.addAssign(w);
          }
          color.mulAssign(mix(1, sum.div(max(weight, .001)), this.aoMix));
        }
        if (steps) If(this.reflectionsOn, () => {
          const mask = glossy.sample(point).toVar();
          If(mask.a.greaterThan(.01).and(origin.z.greaterThanEqual(-110)), () => {
            const normal = mask.xyz.mul(2).sub(1).normalize().toVar();
            const ray = reflect(origin.normalize(), normal).toVar();
            const fresnel = pow(max(0, dot(normal, origin.negate().normalize())).oneMinus(), 4).mul(.44).add(.16);
            const pos = origin.add(normal.mul(.16)).toVar();
            const stride = clamp(origin.z.mul(-.017), .22, 1.4).toVar();
            const previousGap = float(-1).toVar();
            Loop(steps, ({ i }) => {
              pos.addAssign(ray.mul(stride));
              stride.mulAssign(1.075);
              const clip = projection.mul(vec4(pos, 1));
              If(clip.w.lessThan(.2), () => { Break(); });
              const at = getScreenPosition(pos, projection).toVar();
              const edge = min(at, at.oneMinus());
              const border = min(edge.x, edge.y).toVar();
              If(border.lessThanEqual(0), () => { Break(); });
              const d = depth.sample(at).r.toVar();
              const gap = getViewPosition(at, d, inverse).z.sub(pos.z).toVar();
              If(i.greaterThan(0).and(d.lessThan(1)).and(previousGap.lessThanEqual(0))
                .and(gap.greaterThanEqual(0)).and(gap.lessThan(stride.mul(1.6))), () => {
                color.assign(mix(color, beauty.sample(at).rgb, fresnel.mul(smoothstep(0, .085, border)).mul(mask.a)));
                Break();
              });
              previousGap.assign(gap);
            });
          });
        });
        If(this.haze.greaterThan(0), () => {
          const world = worldMatrix.mul(vec4(origin, 1)).xyz.toVar();
          const ray = world.sub(eye).normalize();
          const ground = exp(max(0, world.y.add(eye.y).mul(.5)).mul(-.033));
          const haze = exp(max(0, origin.length().sub(19)).mul(this.haze).mul(ground.mul(.75).add(.25)).negate()).oneMinus();
          const aureole = pow(max(0, dot(ray, this.sunDirection)), 11).mul(this.sunlight);
          color.assign(mix(color, this.horizon.mul(this.sunlight.mul(.45).add(.8)).add(this.sunColor.mul(aureole).mul(.24)), min(haze, .67)));
        });
      });
      return vec4(color, 1);
    })());
  }

  private bloomMaterial(input: ReturnType<typeof texture>, offset: ReturnType<typeof vec2>, threshold: boolean) {
    const sample = (at: ReturnType<typeof vec2>) => {
      const color = input.sample(at).rgb;
      return threshold ? color.mul(smoothstep(1.3, 2.5, dot(color, vec3(.2126, .7152, .0722)))) : color;
    };
    return stage(Fn(() => {
      const color = sample(uv()).mul(.258).toVar();
      [.222, .115, .034].forEach((weight, i) => {
        const step = offset.mul(i + 1);
        color.addAssign(sample(uv().add(step)).add(sample(uv().sub(step))).mul(weight));
      });
      return vec4(color, 1);
    })());
  }

  private filmMaterial(input: ReturnType<typeof texture>) {
    return Fn(() => {
      const center = uv().sub(.5);
      const radius = center.length();
      const color = input.sample(uv()).rgb.toVar();
      If(this.blur.greaterThan(0), () => {
        const direction = center.mul(this.blur).mul(smoothstep(.12, .56, radius));
        color.assign(color.mul(.58).add(input.sample(uv().sub(direction)).rgb.mul(.27))
          .add(input.sample(uv().sub(direction.mul(2))).rgb.mul(.15)));
      });
      color.assign(vec3(sRGBTransferOETF(color)));
      const noise = fract(fract(dot(screenCoordinate.add(this.frame.mul(vec2(7.11, 13.71))), vec2(.06711056, .00583715)))
        .mul(52.9829189)).sub(.5);
      return vec4(color.mul(smoothstep(.37, .71, radius).mul(this.vignette).oneMinus()).add(noise.mul(this.grain)), 1);
    })();
  }
}
