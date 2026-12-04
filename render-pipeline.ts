import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { SMAAPass } from 'three/addons/postprocessing/SMAAPass.js';
import { generateMagicSquareNoise, GTAOShader } from 'three/addons/shaders/GTAOShader.js';
import { createGradingLut, gradeAt, LUT_SIZE } from './render-look';
import { bloomFilter, displayGrade, filmFinish, fullscreenVertex, geometryEffects } from './render-shaders';
import { qualityLevels, type EffectLevel, type Settings } from './settings';
import { GlossyMask } from './render-reflections';

export interface FrameLook {
  hour: number;
  sunlight: number;
  speed: number;
  horizon: THREE.Color;
  sunColor: THREE.Color;
  sunDirection: THREE.Vector3;
  weatherHaze: number;
  roadWetness: number;
}

type Uniforms = Record<string, { value: unknown }>;
const uniforms = (values: Record<string, unknown>): Uniforms => Object.fromEntries(
  Object.entries(values).map(([name, value]) => [name, { value }]),
);
const target = (hdr = true) => new THREE.WebGLRenderTarget(1, 1, {
  type: hdr ? THREE.HalfFloatType : THREE.UnsignedByteType,
  depthBuffer: false,
});
const strength = (level: EffectLevel, low: number, high: number) => level === 'high' ? high : level === 'low' ? low : 0;

export function canRenderHdr(renderer: THREE.WebGLRenderer) {
  if (!renderer.extensions.has('EXT_color_buffer_float') && !renderer.extensions.has('EXT_color_buffer_half_float')) return false;
  const previous = renderer.getRenderTarget();
  const probe = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType, depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType),
  });
  try {
    renderer.setRenderTarget(probe);
    const gl = renderer.getContext();
    return gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  } finally {
    renderer.setRenderTarget(previous);
    probe.dispose();
  }
}

export class DirectWebGLPipeline {
  readonly backend = 'WebGL 2 (direct)';

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {
    renderer.toneMapping = THREE.AgXToneMapping;
    renderer.toneMappingExposure = 1.06;
  }

  configure(width: number, height: number, _settings: Settings) {
    this.renderer.setSize(width, height);
  }

  render(_look: FrameLook) {
    this.renderer.setRenderTarget(null);
    this.renderer.render(this.scene, this.camera);
  }
}

export class WebGLPipeline {
  readonly backend = 'WebGL 2';
  private readonly size = new THREE.Vector2();
  private readonly quad = new FullScreenQuad();
  private readonly depth = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
  private readonly beauty = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthTexture: this.depth });
  private readonly aoTarget = target(false);
  private readonly effectsTarget = target();
  private readonly bloomA = target();
  private readonly bloomB = target();
  private readonly gradeTarget = target(false);
  private readonly antialiased = target(false);
  private readonly smaa = new SMAAPass();
  private readonly glossyMask = new GlossyMask(this.depth);
  private readonly ao = new THREE.ShaderMaterial({
    ...GTAOShader, uniforms: THREE.UniformsUtils.clone(GTAOShader.uniforms),
    defines: { ...GTAOShader.defines, NORMAL_VECTOR_TYPE: 0 },
    depthTest: false, depthWrite: false,
  });
  private readonly geometry = this.pass(geometryEffects, {
    beauty: this.beauty.texture, sceneDepth: this.depth, aoMap: this.aoTarget.texture, glossyMask: this.glossyMask.texture,
    projection: null, inverseProjection: null, cameraWorld: null,
    aoPixel: new THREE.Vector2(), sunDirection: null, sunColor: null, horizon: null, fog: 0, sunlight: 0, aoStrength: 0,
    reflectionsActive: false,
  }, { REFLECTION_STEPS: 0 });
  private readonly bloom = this.pass(bloomFilter, { inputMap: null, offset: new THREE.Vector2(), prefilter: false });
  private readonly grade = this.pass(displayGrade, {
    inputMap: this.beauty.texture, bloomMap: this.bloomB.texture, colorLut: createGradingLut(), grade: new THREE.Vector3(),
    bloom: 0, tone: 1, gradeStrength: 1, toneMappingExposure: 1.06,
  }, { LUT_SIZE: LUT_SIZE.toFixed(1) });
  private readonly film = this.pass(filmFinish, { inputMap: null, blur: 0, grain: 0, vignette: 0, frame: 0 });
  private aa: EffectLevel = 'off';
  private reflectionSteps = 0;
  private wetOnly = false;
  private hazeStrength = 0;
  private speedBlur = 0;
  private frame = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
  ) {
    renderer.info.autoReset = false;
    this.geometry.uniforms.projection.value = camera.projectionMatrix;
    this.geometry.uniforms.inverseProjection.value = camera.projectionMatrixInverse;
    this.geometry.uniforms.cameraWorld.value = camera.matrixWorld;
    this.ao.uniforms.tDepth.value = this.depth;
    this.ao.uniforms.tNoise.value = generateMagicSquareNoise();
    this.ao.uniforms.radius.value = 1.2;
    this.ao.uniforms.thickness.value = .65;
    this.ao.uniforms.distanceFallOff.value = .7;
    this.ao.uniforms.cameraNear.value = camera.near;
    this.ao.uniforms.cameraFar.value = camera.far;
    this.ao.uniforms.cameraProjectionMatrix.value = camera.projectionMatrix;
    this.ao.uniforms.cameraProjectionMatrixInverse.value = camera.projectionMatrixInverse;
    this.ao.uniforms.cameraWorldMatrix.value = camera.matrixWorld;
  }

  configure(width: number, height: number, settings: Settings) {
    const preset = qualityLevels[settings.quality];
    this.renderer.setSize(width, height);
    const { x: w, y: h } = this.renderer.getDrawingBufferSize(this.size);
    const level = (name: Parameters<Settings['effect']>[0]) => settings.effect(name);
    const aoScale = level('ao') === 'off' ? 0 : level('ao') === 'high' ? preset.aoScale || .5 : .5;
    const aoSamples = level('ao') === 'high' ? Math.max(12, preset.aoSamples) : preset.aoSamples || 6;
    this.wetOnly = preset.reflections === 'wet';
    const reflectionSteps = preset.reflections === 'glossy' ? strength(level('reflections'), 12, 24)
      : this.wetOnly ? strength(level('reflections'), 8, 12) : 0;
    this.aa = level('aa');
    this.speedBlur = strength(level('blur'), .04, .065);
    const scene = this.geometry.uniforms;
    scene.aoStrength.value = strength(level('ao'), .48, .67);
    this.hazeStrength = strength(level('fog'), .00135, .0035);
    this.grade.uniforms.bloom.value = strength(level('bloom'), .17, .28);
    this.grade.uniforms.tone.value = strength(level('tone'), .6, 1);
    this.grade.uniforms.gradeStrength.value = strength(level('grade'), .5, 1);
    this.film.uniforms.grain.value = strength(level('grain'), .013, .024);
    this.film.uniforms.vignette.value = strength(level('vignette'), .13, .24);
    this.beauty.setSize(w, h);
    this.effectsTarget.setSize(w, h);
    this.gradeTarget.setSize(w, h);
    this.antialiased.setSize(w, h);
    if (aoScale) {
      const aw = Math.max(1, Math.floor(w * aoScale));
      const ah = Math.max(1, Math.floor(h * aoScale));
      this.aoTarget.setSize(aw, ah);
      this.ao.uniforms.resolution.value.set(aw, ah);
      (scene.aoPixel.value as THREE.Vector2).set(1 / aw, 1 / ah);
    }
    if (this.ao.defines.SAMPLES !== aoSamples) {
      this.ao.defines.SAMPLES = aoSamples;
      this.ao.needsUpdate = true;
    }
    if (this.geometry.defines.REFLECTION_STEPS !== reflectionSteps) {
      this.geometry.defines.REFLECTION_STEPS = reflectionSteps;
      this.geometry.needsUpdate = true;
    }
    this.reflectionSteps = reflectionSteps;
    if (reflectionSteps) this.glossyMask.setSize(w, h);
    const bloomScale = level('bloom') === 'high' ? .25 : .125;
    this.bloomA.setSize(Math.max(1, Math.floor(w * bloomScale)), Math.max(1, Math.floor(h * bloomScale)));
    this.bloomB.setSize(this.bloomA.width, this.bloomA.height);
    const aaScale = this.aa === 'high' ? 1 : .75;
    this.smaa.setSize(Math.max(1, Math.floor(w * aaScale)), Math.max(1, Math.floor(h * aaScale)));
  }

  render(look: FrameLook) {
    const renderer = this.renderer;
    renderer.info.reset();
    renderer.setRenderTarget(this.beauty);
    renderer.render(this.scene, this.camera);
    const scene = this.geometry.uniforms;
    scene.horizon.value = look.horizon;
    scene.sunColor.value = look.sunColor;
    scene.sunDirection.value = look.sunDirection;
    scene.sunlight.value = look.sunlight;
    scene.fog.value = this.hazeStrength * (1 + look.weatherHaze);
    let hdr = this.beauty.texture;
    const reflections = this.reflectionSteps > 0 && (!this.wetOnly || look.roadWetness > .08);
    scene.reflectionsActive.value = reflections;
    if (scene.aoStrength.value || scene.fog.value || reflections) {
      if (scene.aoStrength.value) {
        const old = renderer.getClearColor(new THREE.Color());
        const alpha = renderer.getClearAlpha();
        renderer.setClearColor(0xffffff, 1);
        this.draw(this.ao, this.aoTarget);
        renderer.setClearColor(old, alpha);
      }
      if (reflections) this.glossyMask.render(renderer, this.scene, this.camera, look.roadWetness, this.wetOnly);
      this.draw(this.geometry, this.effectsTarget);
      hdr = this.effectsTarget.texture;
    }
    if (this.grade.uniforms.bloom.value) {
      const bloom = this.bloom.uniforms;
      bloom.inputMap.value = hdr;
      bloom.prefilter.value = true;
      bloom.offset.value.set(1.5 / this.bloomA.width, 0);
      this.draw(this.bloom, this.bloomA);
      bloom.inputMap.value = this.bloomA.texture;
      bloom.prefilter.value = false;
      bloom.offset.value.set(0, 1.5 / this.bloomB.height);
      this.draw(this.bloom, this.bloomB);
    }
    const { from, to, mix } = gradeAt(look.hour);
    this.grade.uniforms.grade.value.set(from, to, mix);
    this.grade.uniforms.inputMap.value = hdr;
    this.draw(this.grade, this.gradeTarget);
    if (this.aa !== 'off') this.smaa.render(renderer, this.antialiased, this.gradeTarget, 0, false);
    this.film.uniforms.inputMap.value = this.aa === 'off' ? this.gradeTarget.texture : this.antialiased.texture;
    this.film.uniforms.blur.value = THREE.MathUtils.smoothstep(look.speed, 10, 44) * this.speedBlur;
    this.film.uniforms.frame.value = this.frame = (this.frame + 1) % 4096;
    this.draw(this.film, null);
  }

  private pass(fragmentShader: string, values: Record<string, unknown>, defines = {}) {
    return new THREE.ShaderMaterial({
      vertexShader: fullscreenVertex, fragmentShader, uniforms: uniforms(values), defines,
      depthTest: false, depthWrite: false, toneMapped: false,
    });
  }

  private draw(material: THREE.ShaderMaterial, output: THREE.WebGLRenderTarget | null) {
    this.renderer.setRenderTarget(output);
    this.quad.material = material;
    this.quad.render(this.renderer);
  }
}
