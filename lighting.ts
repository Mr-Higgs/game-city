import * as THREE from 'three';
import { timeOfDay } from './districts';

const SHADOW_SIZE = 2048;
const SHADOW_EXTENT = 95;
const SHADOW_TEXEL = (SHADOW_EXTENT * 2) / SHADOW_SIZE;

function buildEnvironment(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(50, 32, 20),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 skyTop = vec3(0.24, 0.56, 0.86);
          vec3 skyHorizon = vec3(0.76, 0.88, 0.96);
          vec3 ground = vec3(0.46, 0.42, 0.36);
          vec3 col = d.y >= 0.0
            ? mix(skyHorizon, skyTop, pow(d.y, 0.58))
            : mix(skyHorizon * 0.78, ground, pow(-d.y, 0.45));
          vec3 sunDir = normalize(vec3(0.48, 0.62, 0.56));
          float sun = max(dot(d, sunDir), 0.0);
          col += vec3(1.0, 0.94, 0.82) * (pow(sun, 42.0) * 1.4 + pow(sun, 6.0) * 0.25);
          gl_FragColor = vec4(col, 1.0);
        }`,
    }),
  );
  envScene.add(dome);
  const rt = pmrem.fromScene(envScene, 0.035);
  dome.geometry.dispose();
  (dome.material as THREE.Material).dispose();
  pmrem.dispose();
  return rt.texture;
}

export class Lighting {
  readonly sunDirection = new THREE.Vector3(0.4, 0.7, 0.5).normalize();
  readonly sunColor = new THREE.Color(0xfff1dc);
  readonly horizon = new THREE.Color(0x9bcce0);
  readonly zenith = new THREE.Color(0x276ea8);

  private readonly light = new THREE.DirectionalLight(0xfff1dc, 2.2);
  private readonly fill = new THREE.HemisphereLight(0xcbe6ff, 0x7c7060, 1.0);
  private readonly bounce = new THREE.DirectionalLight(0x8bb8d8, 0.35);
  private readonly day = new THREE.Color(0x9ecde0);
  private readonly dayFill = new THREE.Color(0xcce7ff);
  private readonly dayGround = new THREE.Color(0x887966);
  private readonly dayZenith = new THREE.Color(0x1e66a6);
  private readonly night = new THREE.Color(0x16243a);
  private readonly nightGround = new THREE.Color(0x161d29);
  private readonly nightZenith = new THREE.Color(0x050b18);
  private readonly dusk = new THREE.Color(0xf08c5c);
  private readonly duskZenith = new THREE.Color(0x3a4a78);
  private readonly fog = new THREE.Fog(0x9ecde0, 128, 490);
  private readonly scene: THREE.Scene;
  private readonly sky = new THREE.Mesh(
    new THREE.SphereGeometry(960, 40, 24),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        horizon: { value: new THREE.Color(0x9ecde0) },
        zenith: { value: new THREE.Color(0x1e66a6) },
        sunDir: { value: new THREE.Vector3(0.4, 0.7, 0.5).normalize() },
        sunColor: { value: new THREE.Color(0xfff1dc) },
        sunlight: { value: 1 },
        twilight: { value: 0 },
        uTime: { value: 0 },
      },
      vertexShader: `
        varying vec3 vDirection;
        void main() {
          vDirection = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: `
        varying vec3 vDirection;
        uniform vec3 horizon;
        uniform vec3 zenith;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        uniform float sunlight;
        uniform float twilight;
        uniform float uTime;

        float hash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash(i);
          float b = hash(i + vec2(1.0, 0.0));
          float c = hash(i + vec2(0.0, 1.0));
          float d = hash(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float fbm(vec2 p) {
          float v = 0.0;
          float a = 0.5;
          mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
          for (int i = 0; i < 4; i++) {
            v += a * noise(p);
            p = rot * p * 2.05;
            a *= 0.5;
          }
          return v;
        }

        void main() {
          vec3 ray = normalize(vDirection);
          float h = max(0.0, ray.y);
          // Atmospheric Rayleigh gradient
          vec3 color = mix(horizon, zenith, pow(smoothstep(0.0, 0.82, h), 0.72));

          // Mie solar scattering & horizon warm band
          float sunDot = max(dot(ray, normalize(sunDir)), 0.0);
          float horizonBand = exp(-h * 7.5);
          vec3 scatterCol = mix(sunColor, vec3(1.0, 0.55, 0.28), twilight);
          color += scatterCol * pow(sunDot, 5.0) * (0.18 + 0.34 * twilight) * (0.35 + 0.65 * horizonBand) * (0.15 + 0.85 * sunlight);

          // Crisp solar disc + aureole
          float sunMask = smoothstep(0.0, 0.08, sunDir.y + 0.05);
          float aureole = pow(sunDot, 80.0) * 0.85;
          float disc = smoothstep(0.9992, 0.99975, sunDot) * 2.4;
          color += sunColor * (aureole + disc) * sunMask;

          // Moon + subtle stars at night
          float nightFactor = smoothstep(0.32, 0.0, sunlight);
          if (nightFactor > 0.01 && ray.y > 0.02) {
            vec3 moonDir = normalize(vec3(-sunDir.x, max(0.28, -sunDir.y), -sunDir.z));
            float moonDot = max(dot(ray, moonDir), 0.0);
            color += vec3(0.75, 0.84, 0.98) * (pow(moonDot, 120.0) * 0.45 + smoothstep(0.9992, 0.9996, moonDot) * 1.1) * nightFactor;
            vec2 starCell = floor(ray.xz / (ray.y + 0.18) * 140.0);
            float starRand = hash(starCell);
            float twinkle = 0.65 + 0.35 * sin(uTime * 2.4 + starRand * 40.0);
            float star = step(0.994, starRand) * smoothstep(0.08, 0.35, h) * twinkle * nightFactor;
            color += vec3(0.85, 0.91, 1.0) * star * 0.85;
          }

          // Volumetric-look layered coastal cumulus clouds
          if (ray.y > 0.015) {
            vec2 cloudUV = ray.xz / (ray.y + 0.14) * 1.15 + vec2(uTime * 0.006, -uTime * 0.003);
            float n1 = fbm(cloudUV);
            float n2 = fbm(cloudUV * 2.1 + vec2(4.2, -1.7));
            float density = smoothstep(0.46, 0.78, n1 * 0.72 + n2 * 0.28);
            float fade = smoothstep(0.015, 0.16, ray.y) * (1.0 - smoothstep(0.58, 0.96, ray.y));
            float cloudMask = density * fade;
            // Light clouds from sun direction
            float silver = pow(sunDot, 6.0) * 0.45 + 0.55;
            vec3 cloudLit = mix(vec3(0.98, 0.98, 0.99), vec3(1.0, 0.74, 0.54), twilight * 0.85);
            vec3 cloudDark = mix(vec3(0.62, 0.72, 0.82), vec3(0.44, 0.36, 0.48), twilight * 0.85);
            vec3 cloudNight = vec3(0.08, 0.12, 0.20);
            vec3 cloudCol = mix(cloudDark, cloudLit, clamp(n2 * 0.6 + silver * 0.5, 0.0, 1.0));
            cloudCol = mix(cloudNight, cloudCol, max(sunlight, twilight * 0.65));
            color = mix(color, cloudCol, cloudMask * 0.68);
          }

          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );

  constructor(scene: THREE.Scene, renderer?: THREE.WebGLRenderer) {
    this.scene = scene;
    scene.fog = this.fog;
    this.sky.renderOrder = -1;

    this.light.castShadow = true;
    this.light.shadow.mapSize.set(SHADOW_SIZE, SHADOW_SIZE);
    this.light.shadow.camera.near = 10;
    this.light.shadow.camera.far = 360;
    this.light.shadow.camera.left = -SHADOW_EXTENT;
    this.light.shadow.camera.right = SHADOW_EXTENT;
    this.light.shadow.camera.top = SHADOW_EXTENT;
    this.light.shadow.camera.bottom = -SHADOW_EXTENT;
    this.light.shadow.bias = -0.0004;
    this.light.shadow.normalBias = 0.04;

    this.bounce.position.set(60, 35, -80);

    if (renderer) {
      scene.environment = buildEnvironment(renderer);
      scene.environmentIntensity = 0.75;
    }

    scene.add(this.sky, this.fill, this.light, this.light.target, this.bounce);
  }

  setShadows(enabled: boolean) {
    this.light.castShadow = enabled;
  }

  update(hour: number, camera: THREE.Camera, focus?: THREE.Vector3, seconds = 0) {
    const { phase, sunlight, twilight } = timeOfDay(hour);
    const brightness = Math.sqrt(sunlight);

    this.horizon.copy(this.night).lerp(this.day, brightness).lerp(this.dusk, twilight * 0.72);
    this.zenith.copy(this.nightZenith).lerp(this.dayZenith, brightness).lerp(this.duskZenith, twilight * 0.5);
    this.fog.color.copy(this.horizon);

    this.sky.position.copy(camera.position);
    const uniforms = this.sky.material.uniforms;
    uniforms.horizon.value.copy(this.horizon);
    uniforms.zenith.value.copy(this.zenith);
    uniforms.sunlight.value = sunlight;
    uniforms.twilight.value = twilight;
    uniforms.uTime.value = seconds;

    const angle = ((phase - 6) * Math.PI) / 12;
    const rawY = Math.sin(angle);
    this.sunDirection.set(-Math.cos(angle) * 0.88, Math.max(0.11, rawY), 0.52).normalize();
    uniforms.sunDir.value.set(-Math.cos(angle) * 0.88, rawY, 0.52).normalize();

    this.sunColor.setHex(0xfff5e4).lerp(this.dusk, twilight * 0.75);
    uniforms.sunColor.value.copy(this.sunColor);

    // Keep shadow frustum anchored on focus, snapped to texel grid to prevent shadow swimming
    const fx = focus ? Math.round(focus.x / SHADOW_TEXEL) * SHADOW_TEXEL : 0;
    const fz = focus ? Math.round(focus.z / SHADOW_TEXEL) * SHADOW_TEXEL : 0;
    this.light.target.position.set(fx, 0, fz);
    this.light.target.updateMatrixWorld();
    this.light.position.set(
      fx + this.sunDirection.x * 160,
      this.sunDirection.y * 160,
      fz + this.sunDirection.z * 160,
    );

    // Light intensities calibrated for ACES Filmic tone mapping
    this.light.intensity = 0.22 + brightness * 2.55;
    this.light.color.copy(this.sunColor);
    if (sunlight < 0.05) this.light.color.setHex(0x7fa2d8); // cool moonlight at night

    this.fill.intensity = 0.42 + brightness * 0.78;
    this.fill.color.setHex(0x5274ad).lerp(this.dayFill, brightness);
    this.fill.groundColor.copy(this.nightGround).lerp(this.dayGround, brightness);

    this.bounce.intensity = 0.1 + brightness * 0.32;
    this.scene.environmentIntensity = 0.2 + brightness * 0.65 + twilight * 0.12;

    return sunlight;
  }

  get fogColor() {
    return this.fog.color;
  }
}
