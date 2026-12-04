import * as THREE from 'three';
import { timeOfDay } from './districts';

export class Lighting {
  private readonly light = new THREE.DirectionalLight(0xffe3c8);
  private readonly fill = new THREE.HemisphereLight(0xd5edff, 0xc4a797);
  private readonly horizon = new THREE.Color();
  private readonly zenith = new THREE.Color();
  private readonly day = new THREE.Color(0x87c3d3);
  private readonly dayFill = new THREE.Color(0xd5edff);
  private readonly dayZenith = new THREE.Color(0x328fb7);
  private readonly night = new THREE.Color(0x344969);
  private readonly nightZenith = new THREE.Color(0x0c1836);
  private readonly dusk = new THREE.Color(0xf5a17d);
  private readonly fog = new THREE.Fog(0x87c3d3, 112, 425);
  private readonly sky = new THREE.Mesh(new THREE.SphereGeometry(930, 32, 18), new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { horizon: { value: this.horizon }, zenith: { value: this.zenith }, sunlight: { value: 1 } },
    vertexShader: `
      varying vec3 vDirection;
      void main() {
        vDirection = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      varying vec3 vDirection;
      uniform vec3 horizon;
      uniform vec3 zenith;
      uniform float sunlight;
      void main() {
        vec3 ray = normalize(vDirection);
        float height = max(0., ray.y);
        vec3 color = mix(horizon, zenith, smoothstep(0., .75, height));
        float ribbon = sin(ray.x * 18. + ray.z * 8.) + .58 * sin(ray.z * 26. - ray.x * 9.);
        float clouds = smoothstep(.61, 1.36, ribbon) * smoothstep(.03, .13, height) * (1. - smoothstep(.16, .31, height));
        color = mix(color, vec3(.8,.89,.89), clouds * .35 * sunlight);
        gl_FragColor = vec4(color, 1.);
        #include <colorspace_fragment>
      }`,
  }));

  constructor(scene: THREE.Scene) {
    scene.fog = this.fog;
    this.sky.renderOrder = -1;
    scene.add(this.sky, this.fill, this.light, this.light.target);
  }

  update(hour: number, camera: THREE.Camera) {
    const { phase, sunlight, twilight } = timeOfDay(hour);
    const brightness = Math.sqrt(sunlight);
    this.horizon.copy(this.night).lerp(this.day, brightness).lerp(this.dusk, twilight * .67);
    this.zenith.copy(this.nightZenith).lerp(this.dayZenith, brightness);
    this.fog.color.copy(this.horizon);
    this.sky.position.copy(camera.position);
    this.sky.material.uniforms.sunlight.value = sunlight;
    this.fill.intensity = .68 + brightness * 1.14;
    this.fill.color.setHex(0x8da9ee).lerp(this.dayFill, brightness);
    const angle = (phase - 6) * Math.PI / 12;
    this.light.position.set(-Math.cos(angle) * 100, Math.max(7, Math.sin(angle) * 100), 63);
    this.light.intensity = .13 + brightness * 1.75;
    this.light.color.setHex(0xffe5cb).lerp(this.dusk, twilight * .67);
    return sunlight;
  }
}
