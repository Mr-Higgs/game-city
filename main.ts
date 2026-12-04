import * as THREE from 'three';
import { City } from './city';
import { CITY_EDGE, COAST, districtAt, districts, streetAt } from './districts';
import { Heat } from './heat';
import { Lighting } from './lighting';
import { MissionBook, distanceTo, missions } from './missions';
import { Physics } from './physics';
import { Player } from './player';
import { Police } from './police';
import { StreetLife } from './street-life';
import { ChaseCamera, Vehicle, parked, type DriveInput } from './vehicle';
import { Wayfinding } from './wayfinding';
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
  <div class="vehicle-info" hidden></div>
  <section class="heat" aria-label="Wanted level">
    <div class="stars"></div><div class="heat-status"></div>
  </section>
  <div class="busted" hidden><strong>Busted</strong><span>Returning to Glassreef Strand</span></div>
  <canvas class="minimap" aria-label="North-up local map with mission waypoint"></canvas>
  <section class="job" aria-label="Mission objective">
    <div class="job-status"></div><h2 class="job-name"></h2><p class="job-objective"></p>
  </section>
  <section class="jobs-board" aria-labelledby="jobs-title" hidden>
    <div class="jobs-card"><div class="zone">Sunwake Coast / Dispatch</div><h2 id="jobs-title">Jobs board</h2>
      ${missions.map((mission, index) => `<button type="button" data-mission="${mission.id}"><span>0${index + 1} / ${mission.type}</span><strong>${mission.name}</strong><small>${mission.summary}</small></button>`).join('')}
      <button type="button" class="close-jobs">Back to the city</button>
    </div>
  </section>
  <div class="help">
    <span><kbd>WASD</kbd> Move</span>
    <span class="on-foot"><kbd>Shift</kbd> Run</span>
    <span class="on-foot"><kbd>Space</kbd> Jump</span>
    <span class="on-foot"><kbd>Drag / Q E</kbd> Look</span>
    <span class="in-car" hidden><kbd>Space</kbd> Handbrake</span>
    <span class="vehicle-key"><kbd>F</kbd> Vehicle</span>
    <span><kbd>M</kbd> Jobs</span>
    <span class="job-key" hidden><kbd>J</kbd> Accept</span>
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
  const cars = [
    new Vehicle('coupe', physics.world, scene, 419, -124, -Math.PI / 2),
    new Vehicle('wagon', physics.world, scene, 394.8, -96, Math.PI),
    new Vehicle('compact', physics.world, scene, 385.1, -154, 0),
  ];
  const chase = new ChaseCamera();
  const drive: DriveInput = { steer: 0, throttle: 0, handbrake: false };
  const streetLife = new StreetLife(scene, physics.world);
  const heat = new Heat();
  const police = new Police(scene, physics.world, streetLife.graph);
  const book = new MissionBook();
  const wayfinding = new Wayfinding(scene, app.querySelector<HTMLElement>('.job')!, app.querySelector<HTMLCanvasElement>('.minimap')!);
  const previousVelocity = new THREE.Vector2();
  let activeCar: Vehicle | null = null;
  let heatCar: Vehicle | null = null;
  const stepCars = () => {
    const focus = activeCar?.position ?? player.position;
    for (const car of cars) car.step(car === activeCar ? drive : parked, physics.world.timestep);
    streetLife.step(physics.world.timestep, focus, cars);
    police.step(physics.world.timestep, focus, heat.respawn ? 0 : heat.stars, activeCar);
  };
  app.prepend(renderer.domElement);

  const clock = app.querySelector<HTMLTimeElement>('.clock')!;
  const zone = app.querySelector<HTMLElement>('.zone')!;
  const district = app.querySelector<HTMLElement>('.district')!;
  const street = app.querySelector<HTMLElement>('.street')!;
  const mode = app.querySelector<HTMLElement>('.mode')!;
  const footHints = app.querySelectorAll<HTMLElement>('.on-foot');
  const driveHints = app.querySelectorAll<HTMLElement>('.in-car');
  const vehicleKey = app.querySelector<HTMLElement>('.vehicle-key')!;
  const vehicleInfo = app.querySelector<HTMLElement>('.vehicle-info')!;
  const stars = app.querySelector<HTMLElement>('.stars')!;
  const heatStatus = app.querySelector<HTMLElement>('.heat-status')!;
  const busted = app.querySelector<HTMLElement>('.busted')!;
  const jobsBoard = app.querySelector<HTMLElement>('.jobs-board')!;
  const jobKey = app.querySelector<HTMLElement>('.job-key')!;
  const jobButtons = Array.from(jobsBoard.querySelectorAll<HTMLButtonElement>('[data-mission]'));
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
  let nearby: Vehicle | null = null;
  let hour = 15.6;
  let previous = performance.now();
  const started = previous;
  city.update(player.position.x, player.position.z, 0, 1);
  let pointer = -1;
  let pointerX = 0;
  let pointerY = 0;
  const canvas = renderer.domElement;
  const setJobs = (open: boolean) => {
    jobsBoard.hidden = !open;
    keys.clear();
    if (open) for (const button of jobButtons) button.disabled = book.phase === 'active';
  };
  for (const button of jobButtons) button.addEventListener('click', () => {
    if (book.select(button.dataset.mission!)) setJobs(false);
  });
  jobsBoard.querySelector('.close-jobs')!.addEventListener('click', () => setJobs(false));
  canvas.addEventListener('pointerdown', event => {
    if (survey || activeCar || !jobsBoard.hidden || event.button !== 0 || pointer !== -1) return;
    pointer = event.pointerId;
    pointerX = event.clientX;
    pointerY = event.clientY;
    canvas.setPointerCapture(pointer);
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer) return;
    if (!survey && !activeCar) player.look((event.clientX - pointerX) * .005, (event.clientY - pointerY) * .005);
    pointerX = event.clientX;
    pointerY = event.clientY;
  });
  canvas.addEventListener('lostpointercapture', () => { pointer = -1; });
  function updateMode() {
    mode.textContent = survey ? 'City Survey' : activeCar ? 'Driving' : 'Free Roam';
    footHints.forEach(hint => { hint.hidden = survey || activeCar !== null; });
    driveHints.forEach(hint => { hint.hidden = survey || activeCar === null; });
    vehicleKey.hidden = survey;
  }

  function updateHeat(dt: number) {
    const focus = activeCar?.position ?? player.position;
    const detection = police.detection(focus);
    const car = activeCar;
    const speed = car?.speed ?? player.movementSpeed;
    let impact = 0;
    if (car) {
      const v = car.body.linvel();
      const change = Math.hypot(v.x - previousVelocity.x, v.z - previousVelocity.y);
      if (heatCar === car && change > 3.3 && car.hasContact(physics.world)) impact = change;
      previousVelocity.set(v.x, v.z);
    }
    heatCar = car;
    const reckless = !!car && (speed > 17 || (speed > 10 && drive.handbrake && drive.steer !== 0));
    if (heat.step(dt, speed, impact, reckless, detection.seen, detection.close, car !== null)) {
      activeCar = nearby = heatCar = null;
      player.setOnFoot(new THREE.Vector3(424.9, .17, -119), .11);
      police.reset();
      for (const car of cars) car.reset();
      updateMode();
    }
    const rating = '★'.repeat(heat.stars) + '☆'.repeat(5 - heat.stars);
    if (stars.textContent !== rating) stars.textContent = rating;
    if (heatStatus.textContent !== heat.status) heatStatus.textContent = heat.status;
    busted.hidden = !heat.respawn;
  }

  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey || heat.respawn) return;
    if (!event.repeat && event.code === 'KeyM') {
      setJobs(jobsBoard.hidden);
      return;
    }
    if (!jobsBoard.hidden) return;
    if (!event.repeat && event.code === 'KeyJ' && !survey) {
      if (book.start(activeCar?.position ?? player.position) && book.selected.type === 'getaway') heat.raise(32, 'Harbor patrol alerted');
    }
    if (event.code === 'Space') {
      event.preventDefault();
      if (!survey && !activeCar && !event.repeat) player.jump();
    }
    if (!event.repeat && event.code === 'KeyT') hour = (hour + 4) % 24;
    if (!event.repeat && event.code === 'KeyV') {
      survey = !survey;
      const focus = activeCar?.position ?? player.position;
      if (survey) anchor.copy(focus);
      else city.update(focus.x, focus.z, 0, 1);
      chase.reset();
      updateMode();
    }
    if (event.code === 'KeyF' && !event.repeat && !survey) {
      if (activeCar) {
        const exit = activeCar.speed < 4 ? activeCar.exit(physics) : null;
        if (exit) {
          player.setOnFoot(exit, activeCar.yaw + Math.PI);
          activeCar = null;
        }
      } else if (nearby) {
        activeCar = nearby;
        player.setOnFoot(null);
        chase.reset();
      }
      updateMode();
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
      drive.steer = heat.respawn ? 0 : right;
      drive.throttle = heat.respawn ? 0 : forward;
      drive.handbrake = !!heat.respawn || keys.has('Space');
      if (!activeCar) player.look((Number(keys.has('KeyE')) - Number(keys.has('KeyQ'))) * delta * 1.9, 0);
      player.update(delta, activeCar || heat.respawn ? 0 : right, activeCar || heat.respawn ? 0 : forward, keys.has('ShiftLeft') || keys.has('ShiftRight'), stepCars);
      for (const car of cars) car.sync();
      streetLife.draw(delta);
      police.draw(delta);
      if (activeCar) chase.update(camera, activeCar, physics, delta);
      else {
        player.camera(camera);
        nearby = null;
        let distance = 8.3 * 8.3;
        for (const car of cars) {
          const next = car.position.distanceToSquared(player.position);
          if (next < distance) {
            nearby = car;
            distance = next;
          }
        }
      }
      updateHeat(delta);
      if (heat.respawn) keys.clear();
    }
    const sun = lighting.update(hour, camera);
    const focus = survey ? anchor : activeCar?.position ?? player.position;
    if (!survey) book.step(delta, focus, !!activeCar, heat.stars, !!heat.respawn);
    const canStart = !survey && book.phase === 'offer' && distanceTo(focus, book.selected.start) <= 9;
    jobKey.hidden = !canStart;
    wayfinding.update(book, focus, activeCar ? Math.PI + activeCar.yaw : player.yaw, (now - started) / 1000, canStart);
    city.update(focus.x, focus.z, (now - started) / 1000, sun);
    const carLabel = activeCar
      ? `${activeCar.label}  /  ${Math.round(activeCar.speed * 3.6)} km/h  /  ${activeCar.speed < 4 ? 'F Exit' : 'Slow to exit'}`
      : nearby ? `F Enter  /  ${nearby.label}` : '';
    vehicleInfo.hidden = survey || !carLabel;
    if (vehicleInfo.textContent !== carLabel) vehicleInfo.textContent = carLabel;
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
