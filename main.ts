import * as THREE from 'three';
import { City } from './city';
import { CITY_EDGE, districtAt, districts, streetAt } from './districts';
import { Lighting } from './lighting';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `
  <header class="masthead">
    <div class="eyebrow">The Sunwake Coast &nbsp;/&nbsp; City Survey</div>
    <h1 class="brand">Dade <em>City</em></h1>
  </header>
  <time class="clock" aria-label="Local time"></time>
  <section class="location" aria-label="Current location">
    <div class="zone"></div><div class="district"></div><div class="street"></div>
  </section>
  <div class="help"><span><kbd>WASD</kbd> Explore</span><span><kbd>T</kbd> Shift time</span></div>
  <p class="error" role="alert" hidden></p>
`;

function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(54, 1, .2, 1300);
  const city = new City();
  scene.add(city.group);
  const lighting = new Lighting(scene);
  app.prepend(renderer.domElement);

  const clock = app.querySelector<HTMLTimeElement>('.clock')!;
  const zone = app.querySelector<HTMLElement>('.zone')!;
  const district = app.querySelector<HTMLElement>('.district')!;
  const street = app.querySelector<HTMLElement>('.street')!;
  const resize = () => {
    renderer.setSize(app.clientWidth, app.clientHeight);
    camera.aspect = app.clientWidth / app.clientHeight;
    camera.updateProjectionMatrix();
  };
  window.addEventListener('resize', resize);
  resize();

  const anchor = new THREE.Vector3(367, 0, -125);
  const keys = new Set<string>();
  const direction = new THREE.Vector2();
  let hour = 15.6;
  let previous = performance.now();
  const started = previous;
  window.addEventListener('keydown', event => {
    if (event.code === 'KeyT' && !event.repeat) hour = ((hour + 4) % 24);
    keys.add(event.code);
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  renderer.setAnimationLoop(now => {
    const delta = Math.min(.1, (now - previous) / 1000);
    previous = now;
    hour = (hour + delta / 21) % 24;
    direction.set(Number(keys.has('KeyD')) - Number(keys.has('KeyA')), Number(keys.has('KeyS')) - Number(keys.has('KeyW'))).normalize();
    anchor.x = THREE.MathUtils.clamp(anchor.x + (direction.x * .46 + direction.y * .89) * delta * 73, -CITY_EDGE + 1, 448);
    anchor.z = THREE.MathUtils.clamp(anchor.z + (-direction.x * .89 + direction.y * .46) * delta * 73, -CITY_EDGE + 1, CITY_EDGE - 1);
    camera.position.set(anchor.x + 135, 93, anchor.z + 70);
    camera.lookAt(anchor.x - 22, 15, anchor.z - 11);
    const sun = lighting.update(hour, camera);
    city.update(anchor.x, anchor.z, (now - started) / 1000, sun);
    const entry = districts[districtAt(anchor.x, anchor.z)];
    zone.textContent = entry.kind;
    district.textContent = entry.name;
    street.textContent = streetAt(anchor.x, anchor.z);
    clock.textContent = `Local  ${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor(hour % 1 * 60)).padStart(2, '0')}`;
    renderer.render(scene, camera);
  });
}

try {
  start();
} catch (cause) {
  console.error(cause);
  const error = app.querySelector<HTMLElement>('.error')!;
  error.textContent = 'Dade City needs WebGL 2. Check that graphics acceleration is available, then reload.';
  error.hidden = false;
}
