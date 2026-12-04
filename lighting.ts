import * as THREE from 'three';
import { CascadeShadows } from './cascade-shadows.ts';
import { timeOfDay } from './districts.ts';
import type { SceneLighting, SceneShadows } from './scene-materials.ts';
import type { Weather } from './weather.ts';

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

  private readonly shadows: SceneShadows;
  private readonly lightDirection = new THREE.Vector3();
  private readonly lightColor = new THREE.Color();
  private lightIntensity = 1;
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
  private readonly stormHorizon = new THREE.Color(0x657889);
  private readonly stormZenith = new THREE.Color(0x283645);
  private readonly fogBank = new THREE.Color(0x66778a);
  private readonly fog = new THREE.Fog(0x9ecde0, 128, 490);
  private readonly scene: THREE.Scene;
  private readonly sky: THREE.Mesh<THREE.SphereGeometry, THREE.Material> = new THREE.Mesh(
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
        storm: { value: 0 },
        flash: { value: 0 },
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
        uniform float storm;
        uniform float flash;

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
          color += sunColor * (aureole + disc) * sunMask * (1.0 - storm * .97);

          // Moon + subtle stars at night
          float nightFactor = (1.0 - smoothstep(0.0, .32, sunlight)) * (1.0 - storm * .97);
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
            float density = smoothstep(0.46 - storm * .24, 0.78 - storm * .18, n1 * 0.72 + n2 * 0.28);
            float fade = smoothstep(0.015, 0.16, ray.y) * (1.0 - smoothstep(0.58, 0.96, ray.y));
            float cloudMask = density * fade;
            // Light clouds from sun direction
            float silver = pow(sunDot, 6.0) * 0.45 + 0.55;
            vec3 cloudLit = mix(vec3(0.98, 0.98, 0.99), vec3(1.0, 0.74, 0.54), twilight * 0.85);
            vec3 cloudDark = mix(vec3(0.62, 0.72, 0.82), vec3(0.44, 0.36, 0.48), twilight * 0.85);
            vec3 cloudNight = vec3(0.08, 0.12, 0.20);
            vec3 cloudCol = mix(cloudDark, cloudLit, clamp(n2 * 0.6 + silver * 0.5, 0.0, 1.0));
            cloudCol = mix(cloudNight, cloudCol, max(sunlight, twilight * 0.65));
            cloudCol = mix(cloudCol, horizon * (.34 + n2 * .55), storm);
            color = mix(color, cloudCol, cloudMask * mix(.68, .96, storm));
          }
          color += vec3(.65, .78, 1.0) * flash * (.42 + h * .65);

          gl_FragColor = vec4(color, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  private readonly skyUniforms = (this.sky.material as THREE.ShaderMaterial).uniforms;

  constructor(scene: THREE.Scene, camera: THREE.PerspectiveCamera, renderer?: THREE.WebGLRenderer, nodes?: SceneLighting) {
    this.scene = scene;
    this.shadows = nodes?.shadows ?? new CascadeShadows(scene, camera);
    if (nodes) {
      const legacy = this.sky.material as THREE.ShaderMaterial;
      this.sky.material = nodes.materials.sky(legacy);
      legacy.dispose();
    }
    scene.fog = this.fog;
    this.sky.renderOrder = -1;

    this.bounce.position.set(60, 35, -80);

    const environment = nodes ? nodes.environment() : renderer && buildEnvironment(renderer);
    if (environment) {
      scene.environment = environment;
      scene.environmentIntensity = 0.75;
    }

    scene.add(this.sky, this.fill, this.bounce);
  }

  setShadows(cascades: number, shadowSize: number) {
    this.shadows.configure(cascades, shadowSize);
  }

  update(hour: number, camera: THREE.Camera, seconds: number, weather: Weather, flashes: boolean) {
    const { phase, sunlight, twilight } = timeOfDay(hour);
    const brightness = Math.sqrt(sunlight);
    const cloud = weather.storm;
    const flash = flashes ? weather.flash : 0;

    this.horizon.copy(this.night).lerp(this.day, brightness).lerp(this.dusk, twilight * 0.72);
    this.zenith.copy(this.nightZenith).lerp(this.dayZenith, brightness).lerp(this.duskZenith, twilight * 0.5);
    this.horizon.lerp(this.day, weather.haze * .27).lerp(this.stormHorizon, cloud * .8)
      .lerp(this.fogBank, weather.fog * .45);
    this.zenith.lerp(this.stormZenith, cloud * .89);
    this.fog.color.copy(this.horizon);
    this.fog.near = 128 - 65 * weather.haze - 86 * cloud - 98 * weather.fog;
    this.fog.far = 490 - 120 * weather.haze - 195 * cloud - 300 * weather.fog;
    this.fog.near = Math.max(12, this.fog.near);
    this.fog.far = Math.max(120, this.fog.far);

    this.sky.position.copy(camera.position);
    const uniforms = this.skyUniforms;
    uniforms.horizon.value.copy(this.horizon);
    uniforms.zenith.value.copy(this.zenith);
    uniforms.sunlight.value = sunlight * (1 - cloud * .8);
    uniforms.twilight.value = twilight * (1 - cloud * .78);
    uniforms.uTime.value = seconds;
    uniforms.storm.value = cloud;
    uniforms.flash.value = flash;

    const angle = ((phase - 6) * Math.PI) / 12;
    const rawY = Math.sin(angle);
    this.sunDirection.set(-Math.cos(angle) * 0.88, Math.max(0.11, rawY), 0.52).normalize();
    uniforms.sunDir.value.set(-Math.cos(angle) * 0.88, rawY, 0.52).normalize();

    this.sunColor.setHex(0xfff6ec).lerp(this.dusk, 0.78 * (1 - THREE.MathUtils.smoothstep(rawY, 0, .58)));
    uniforms.sunColor.value.copy(this.sunColor);

    this.lightDirection.copy(this.sunDirection);
    this.lightColor.copy(this.sunColor);
    if (rawY < 0) {
      this.lightDirection.set(Math.cos(angle) * .88, Math.max(.28, -rawY), -.52).normalize();
      this.lightColor.setHex(0x7fa2d8);
    }
    this.lightIntensity = (0.22 + brightness * 2.55) * (1 - cloud * .82);

    this.fill.intensity = (0.42 + brightness * 0.78) * (1 - cloud * .38) + flash * 1.7;
    this.fill.color.setHex(0x5274ad).lerp(this.dayFill, brightness);
    this.fill.groundColor.copy(this.nightGround).lerp(this.dayGround, brightness);

    this.bounce.intensity = (0.1 + brightness * 0.32) * (1 - cloud * .48);
    this.scene.environmentIntensity = (0.2 + brightness * 0.65 + twilight * 0.12) * (1 - cloud * .25);

    return sunlight;
  }

  drawShadows(prepareMaterial: (material: THREE.Material) => void) {
    this.shadows.update(this.lightDirection, this.lightColor, this.lightIntensity, prepareMaterial);
  }

  get fogColor() {
    return this.fog.color;
  }

  get fogNear() { return this.fog.near; }
  get fogFar() { return this.fog.far; }
}
