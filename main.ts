import * as THREE from 'three';
import { City } from './city';
import { CITY_EDGE, COAST, districtAt, districts, streetAt } from './districts';
import { Lighting } from './lighting';
import { Physics } from './physics';
import { Player } from './player';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `
  <header class="masthead">
    <div class="eyebrow">The Sunwake Coast &nbsp;/&nbsp; <span class="mode">Free Roam</span></div>
    <h1 class="brand">Dade <em>City</em></h1>
  </header>
  <time class="clock" aria-label="Local time"></time>
  <section class="location" aria-label="Current location">
    <div class="zone"></div><div class="district"></div><div class="street"></div>
  </section>
  <div class="help">
    <span><kbd>WASD</kbd> Move</span>
    <span class="on-foot"><kbd>Shift</kbd> Run</span>
    <span class="on-foot"><kbd>Space</kbd> Jump</span>
    <span class="on-foot"><kbd>Drag / Q E</kbd> Look</span>
    <span><kbd>V</kbd> View</span>
    <span><kbd>T</kbd> Time</span>
  </div>
  <p class="error" role="alert" hidden></p>
`;

async function start() {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(54, 1, .2, 1300);
  const city = new City();
  scene.add(city.group);
  const lighting = new Lighting(scene);
  const physics = await Physics.create(424.9, -119, -CITY_EDGE, COAST + 5, CITY_EDGE);
  const player = new Player(physics, scene);
  app.prepend(renderer.domElement);

  const clock = app.querySelector<HTMLTimeElement>('.clock')!;
  const zone = app.querySelector<HTMLElement>('.zone')!;
  const district = app.querySelector<HTMLElement>('.district')!;
  const street = app.querySelector<HTMLElement>('.street')!;
  const mode = app.querySelector<HTMLElement>('.mode')!;
  const footHints = app.querySelectorAll<HTMLElement>('.on-foot');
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
  let survey = false;
  let hour = 15.6;
  let previous = performance.now();
  const started = previous;
  city.update(player.position.x, player.position.z, 0, 1);
  let pointer = -1;
  let pointerX = 0;
  let pointerY = 0;
  const canvas = renderer.domElement;
  canvas.addEventListener('pointerdown', event => {
    if (survey || event.button !== 0 || pointer !== -1) return;
    pointer = event.pointerId;
    pointerX = event.clientX;
    pointerY = event.clientY;
    canvas.setPointerCapture(pointer);
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer) return;
    if (!survey) player.look((event.clientX - pointerX) * .005, (event.clientY - pointerY) * .005);
    pointerX = event.clientX;
    pointerY = event.clientY;
  });
  canvas.addEventListener('lostpointercapture', () => { pointer = -1; });
  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Space') {
      event.preventDefault();
      if (!survey && !event.repeat) player.jump();
    }
    if (!event.repeat && event.code === 'KeyT') hour = (hour + 4) % 24;
    if (!event.repeat && event.code === 'KeyV') {
      survey = !survey;
      if (survey) anchor.copy(player.position);
      else city.update(player.position.x, player.position.z, 0, 1);
      mode.textContent = survey ? 'City Survey' : 'Free Roam';
      footHints.forEach(hint => { hint.hidden = survey; });
    }
    keys.add(event.code);
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  renderer.setAnimationLoop(now => {
    const delta = Math.min(.1, (now - previous) / 1000);
    previous = now;
    hour = (hour + delta / 21) % 24;
    const right = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    const forward = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
    if (survey) {
      direction.set(right, -forward).normalize();
      anchor.x = THREE.MathUtils.clamp(anchor.x + (direction.x * .46 + direction.y * .89) * delta * 73, -CITY_EDGE + 1, 448);
      anchor.z = THREE.MathUtils.clamp(anchor.z + (-direction.x * .89 + direction.y * .46) * delta * 73, -CITY_EDGE + 1, CITY_EDGE - 1);
      camera.position.set(anchor.x + 135, 93, anchor.z + 70);
      camera.lookAt(anchor.x - 22, 15, anchor.z - 11);
    } else {
      physics.syncChunks(city.collisionChunks());
      const turn = Number(keys.has('KeyE')) - Number(keys.has('KeyQ'));
      player.look(turn * delta * 1.9, 0);
      player.update(delta, right, forward, keys.has('ShiftLeft') || keys.has('ShiftRight'));
      player.camera(camera);
    }
    const sun = lighting.update(hour, camera);
    const focus = survey ? anchor : player.position;
    city.update(focus.x, focus.z, (now - started) / 1000, sun);
    const entry = districts[districtAt(focus.x, focus.z)];
    const address = streetAt(focus.x, focus.z);
    const localTime = `Local  ${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor(hour % 1 * 60)).padStart(2, '0')}`;
    if (district.textContent !== entry.name) {
      zone.textContent = entry.kind;
      district.textContent = entry.name;
    }
    if (street.textContent !== address) street.textContent = address;
    if (clock.textContent !== localTime) clock.textContent = localTime;
    renderer.render(scene, camera);
  });
}

start().catch(cause => {
  console.error(cause);
  const error = app.querySelector<HTMLElement>('.error')!;
  error.textContent = 'Dade City could not start. Check that WebGL 2 graphics acceleration is available, then reload.';
  error.hidden = false;
});
