import * as THREE from 'three';
import { airport, airportContains, helipads } from './aviation-sites';
import { GameAudio } from './audio';
import { addPierColliders, Boat, pier, pierModel } from './boat';
import { City } from './city';
import { CITY_EDGE, COAST, districtAt, districts, streetAt } from './districts';
import { GraphicsMeter } from './graphics-meter';
import { Heat, recklessSpeed } from './heat';
import { Helicopter, type FlightInput } from './helicopter';
import { Lighting } from './lighting';
import { MissionBook, missions } from './missions';
import { Physics } from './physics';
import { Player } from './player';
import { Police } from './police';
import { canRenderHdr, DirectWebGLPipeline, WebGLPipeline } from './render-pipeline';
import { canRenderHalfFloat, rendererChoice } from './renderer-choice';
import { ArtTextureBudget } from './render-texture-budget';
import { actions, actionNames, effectNames, graphicsEffects, keyLabel, qualityLevels, Settings, type Action, type EffectLevel, type GraphicsEffect } from './settings';
import { StreetLife } from './street-life';
import { ChaseCamera, Vehicle, parked, type DriveInput } from './vehicle';
import { Rain } from './rain';
import { Wayfinding } from './wayfinding';
import { duskLights, gameHoursPerSecond, streetDensity, Weather, weatherLabels } from './weather';
import './style.css';

const app = document.querySelector<HTMLElement>('#app')!;
app.innerHTML = `
  <header class="masthead">
    <div class="eyebrow">The Sunwake Coast &nbsp;/&nbsp; <span class="mode">Free Roam</span></div>
    <h1 class="brand">Dade <em>City</em></h1>
  </header>
  <time class="clock" aria-label="Local time"></time>
  <section class="heat" aria-label="Wanted level">
    <div class="stars"></div><div class="heat-status" aria-live="polite"></div>
    <progress class="arrest-progress" aria-label="Detention progress" max="1" value="0" hidden></progress>
  </section>
  <div class="busted" hidden><strong>Busted</strong><span>Returning to Glassreef Strand</span></div>
  <section class="job" aria-label="Mission objective">
    <div class="job-status"></div><h2 class="job-name"></h2><p class="job-objective"></p>
  </section>
  <section class="jobs-board" aria-labelledby="jobs-title" hidden>
    <div class="jobs-card"><div class="zone">Sunwake Coast / Dispatch</div><h2 id="jobs-title">Jobs board</h2>
      ${missions.map((mission, index) => `<button type="button" data-mission="${mission.id}"><span>0${index + 1} / ${mission.type}</span><strong>${mission.name}</strong><small>${mission.summary}</small></button>`).join('')}
      <button type="button" class="close-jobs">Back to the city</button>
    </div>
  </section>
  <div class="lower-hud">
    <div class="map-stack">
      <canvas class="minimap" aria-label="North-up local map with Sunwake Pier, Sunwake Airfield, helipads, mission waypoint, and patrol markers"></canvas>
      <section class="location" aria-label="Current location">
        <div class="zone"></div><div class="district"></div><div class="street"></div>
      </section>
    </div>
    <div class="vehicle-stack">
      <div class="speedometer" aria-label="Vehicle instruments" hidden><b>0</b><span>km/h</span><span class="altitude" hidden></span></div>
      <div class="vehicle-info" hidden></div>
    </div>
    <div class="help">
      <span class="ground-move"><kbd data-keys="forward left back right"></kbd> <span class="move-label">Move</span></span>
      <span class="on-foot"><kbd data-keys="run"></kbd> Run</span>
      <span class="on-foot"><kbd data-keys="jump"></kbd> Jump</span>
      <span><kbd data-keys="lookLeft lookRight"></kbd> Look / Drag</span>
      <span class="in-vehicle" hidden><kbd data-keys="jump"></kbd> <span class="brake-label">Handbrake</span></span>
      <span class="look-behind" hidden><kbd data-keys="lookBehind"></kbd> Look back</span>
      <span class="in-flight" hidden><kbd data-keys="forward back"></kbd> Pitch</span>
      <span class="in-flight" hidden><kbd data-keys="left right"></kbd> Bank / turn</span>
      <span class="in-flight" hidden><kbd data-keys="jump run"></kbd> Climb / descend</span>
      <span class="vehicle-key"><kbd data-keys="vehicle"></kbd> Vehicle</span>
      <span><kbd data-keys="jobs"></kbd> Jobs</span>
      <span class="job-key" hidden><kbd data-keys="accept"></kbd> Accept</span>
      <span><kbd data-keys="survey"></kbd> View</span>
      <span><kbd data-keys="time"></kbd> Time</span>
      <span><kbd>F3</kbd> Performance</span>
      <span><kbd>Esc</kbd> Pause</span>
    </div>
  </div>
  <section class="game-menu" aria-label="Game menu">
    <div class="menu-card">
      <div class="zone">The Sunwake Coast</div><h2 class="menu-title">Dade <em>City</em></h2>
      <div class="menu-home">
        <p class="menu-description">Four districts. One coastline. Explore by road, water, or air.</p>
        <ul class="quick-controls" aria-label="Quick controls">
          <li><kbd data-keys="forward left back right"></kbd> Move / drive</li>
          <li><kbd data-keys="lookLeft lookRight"></kbd> Look on foot (or drag)</li>
          <li><kbd data-keys="vehicle"></kbd> Enter / exit a nearby vehicle</li>
          <li><kbd>Esc</kbd> <span class="pause-hint">Pause</span></li>
        </ul>
        <button class="play" disabled>Play</button><button class="open-settings">Settings</button>
      </div>
      <div class="settings-panel" hidden>
        <label>Graphics quality <select class="quality" aria-describedby="quality-note">${Object.entries(qualityLevels).map(([id, preset]) => `<option value="${id}">${preset.label}</option>`).join('')}</select></label>
        <p class="settings-note" id="quality-note">High is recommended. Choosing a preset resets individual effects.</p>
        <details class="graphics-effects">
          <summary>Individual effects</summary>
          ${effectNames.map(effect => `<label>${graphicsEffects[effect]} <select data-effect="${effect}"><option value="off">Off</option><option value="low">Low</option><option value="high">High</option></select></label>`).join('')}
          <p class="settings-note effects-note">Screen-space reflections: wet roads on High, wet and glossy surfaces on Ultra.</p>
        </details>
        <label>Sound effects <input class="sound" type="checkbox" aria-describedby="sound-note"></label>
        <p class="settings-note" id="sound-note">Engine, tires, passing vehicles and job cues.</p>
        <label>City ambience <input class="ambience" type="checkbox"></label>
        <label>Rain particles and lightning flashes <input class="weather-effects" type="checkbox"></label>
        <h3 class="bindings-title">Keyboard controls</h3>
        <p class="settings-note">Select a key to change it. If the new key is in use, the two controls swap.</p>
        <div class="bindings">${actionNames.map(action => `<div class="binding-row"><span>${actions[action][0]}</span><button data-bind="${action}"></button></div>`).join('')}</div>
        <p class="bind-status" aria-live="polite"></p>
        <div class="settings-actions"><button class="settings-back">Back</button><button class="reset-bindings">Reset keys</button></div>
      </div>
    </div>
  </section>
  <p class="error" role="alert" hidden></p>
`;

app.insertAdjacentHTML('afterend', '<output class="graphics-meter" aria-label="Graphics performance" aria-live="off" hidden></output>');

async function start() {
  const settings = new Settings();
  settings.load();
  const audio = new GameAudio();
  audio.enabled = settings.audio;
  audio.ambienceEnabled = settings.ambience;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(54, 1, .2, 1300);
  const rendering = await (async () => {
    if (rendererChoice(location.search) === 'webgpu') {
      const [{ WebGPURenderer }, { nodeSceneLighting }, { NodeRenderPipeline }, { releaseDisposedInstances }, { nodeCityBatching }] = await Promise.all([
        import('three/webgpu'), import('./node-scene'), import('./node-render-pipeline'),
        import('./node-render-resources'), import('./node-instance-batches'),
      ]);
      const renderer = new WebGPURenderer({ powerPreference: 'high-performance' });
      await renderer.init();
      const webgpu = renderer.coordinateSystem === THREE.WebGPUCoordinateSystem;
      if (webgpu || canRenderHalfFloat(renderer.getContext() as WebGL2RenderingContext)) {
        releaseDisposedInstances(renderer);
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFShadowMap;
        return {
          renderer,
          backend: webgpu ? 'WebGPU' : 'WebGL 2 (node fallback)',
          nodes: nodeSceneLighting(renderer, scene),
          batching: webgpu ? nodeCityBatching(renderer) : undefined,
          graphics: new NodeRenderPipeline(renderer, scene, camera),
          legacy: undefined,
        };
      }
      renderer.dispose();
    }
    const renderer = new THREE.WebGLRenderer({ powerPreference: 'high-performance' });
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    const hdr = canRenderHdr(renderer);
    const graphics = hdr ? new WebGLPipeline(renderer, scene, camera) : new DirectWebGLPipeline(renderer, scene, camera);
    return { renderer, backend: graphics.backend, graphics, nodes: undefined, batching: undefined, legacy: hdr ? renderer : undefined };
  })();
  const { renderer, backend, nodes, batching, graphics, legacy } = rendering;
  const hdr = !(graphics instanceof DirectWebGLPipeline);
  const city = new City(nodes?.materials, batching);
  scene.add(city.group);
  const lighting = new Lighting(scene, camera, legacy, nodes);
  const weather = new Weather();
  const rain = new Rain(scene, nodes?.materials);
  const artTextures = new ArtTextureBudget();
  const meter = new GraphicsMeter(document.querySelector<HTMLOutputElement>('.graphics-meter')!, renderer, scene, backend);
  const coastWall = COAST + 5;
  const physics = await Physics.create(424.9, -119, -CITY_EDGE, coastWall, CITY_EDGE, pier);
  const player = new Player(physics, scene);
  addPierColliders(physics.world, coastWall);
  pierModel(scene, coastWall);
  const boat = new Boat(physics.world, scene);
  const cars = [
    new Vehicle('coupe', physics.world, scene, 419, -124, -Math.PI / 2),
    new Vehicle('wagon', physics.world, scene, 394.8, -96, Math.PI),
    new Vehicle('compact', physics.world, scene, 385.1, -154, 0),
  ];
  const chase = new ChaseCamera();
  const helicopters = helipads.map(pad => new Helicopter(physics.world, scene, pad));
  const flightCamera = new ChaseCamera({ height: 1.02, distance: 12.5, rise: 5.6, lead: 4.3 });
  const flight: FlightInput = { bank: 0, pitch: 0, collective: 0 };
  const drive: DriveInput = { steer: 0, throttle: 0, handbrake: false };
  const streetLife = new StreetLife(scene, physics.world, renderer);
  const heat = new Heat();
  const police = new Police(scene, physics.world, streetLife.graph);
  const book = new MissionBook();
  const wayfinding = new Wayfinding(scene, app.querySelector<HTMLElement>('.job')!, app.querySelector<HTMLCanvasElement>('.minimap')!);
  const previousVelocity = new THREE.Vector2();
  type Ride = Vehicle | Boat | Helicopter;
  let activeVehicle: Ride | null = null;
  let heatCar: Vehicle | null = null;
  const playerFocus = () => activeVehicle?.position ?? player.position;
  const vehicleCamera = (vehicle: Ride) => vehicle instanceof Helicopter ? flightCamera : chase;
  const canBoard = (vehicle: Ride) => vehicle.position.distanceToSquared(player.position) < 8.3 ** 2
    && (vehicle instanceof Helicopter ? vehicle.landed : vehicle instanceof Boat ? vehicle.canBoard(player.position) : true);
  const onPedestrianHit = (point: { x: number; z: number }) => heat.reportPedestrianHit(police.detection(point).seen);
  const stepVehicles = () => {
    const dt = physics.world.timestep;
    const focus = playerFocus();
    const activeCar = activeVehicle instanceof Vehicle ? activeVehicle : null;
    for (const car of cars) car.step(car === activeCar ? drive : parked, dt);
    boat.step(boat === activeVehicle ? drive : parked, dt);
    for (const helicopter of helicopters) helicopter.step(helicopter === activeVehicle ? flight : null, dt);
    police.step(dt, focus, heat.respawn ? 0 : heat.stars, activeCar);
    streetLife.step(dt, focus, cars, police.traffic, activeVehicle === null);
    if (activeCar && !heat.respawn) streetLife.hitPedestrians(activeCar, onPedestrianHit);
  };
  app.prepend(renderer.domElement);

  const clock = app.querySelector<HTMLTimeElement>('.clock')!;
  const zone = app.querySelector<HTMLElement>('.location .zone')!;
  const district = app.querySelector<HTMLElement>('.district')!;
  const street = app.querySelector<HTMLElement>('.street')!;
  const mode = app.querySelector<HTMLElement>('.mode')!;
  const moveLabel = app.querySelector<HTMLElement>('.move-label')!;
  const footHints = app.querySelectorAll<HTMLElement>('.on-foot');
  const brakeHint = app.querySelector<HTMLElement>('.in-vehicle')!;
  const brakeLabel = brakeHint.querySelector<HTMLElement>('.brake-label')!;
  const lookBehindHint = app.querySelector<HTMLElement>('.look-behind')!;
  const flightHints = app.querySelectorAll<HTMLElement>('.in-flight');
  const moveHint = app.querySelector<HTMLElement>('.ground-move')!;
  const vehicleKey = app.querySelector<HTMLElement>('.vehicle-key')!;
  const vehicleInfo = app.querySelector<HTMLElement>('.vehicle-info')!;
  const speedometer = app.querySelector<HTMLElement>('.speedometer')!;
  const speedValue = speedometer.querySelector('b')!;
  const altitude = speedometer.querySelector<HTMLElement>('.altitude')!;
  const stars = app.querySelector<HTMLElement>('.stars')!;
  const heatStatus = app.querySelector<HTMLElement>('.heat-status')!;
  const arrestProgress = app.querySelector<HTMLProgressElement>('.arrest-progress')!;
  const busted = app.querySelector<HTMLElement>('.busted')!;
  const jobsBoard = app.querySelector<HTMLElement>('.jobs-board')!;
  const jobKey = app.querySelector<HTMLElement>('.job-key')!;
  const jobButtons = Array.from(jobsBoard.querySelectorAll<HTMLButtonElement>('[data-mission]'));
  const resize = () => {
    const preset = qualityLevels[settings.quality];
    artTextures.cap = preset.textureCap;
    streetLife.pedestrianCap = preset.npcCap;
    camera.aspect = app.clientWidth / app.clientHeight;
    camera.updateProjectionMatrix();
    lighting.setShadows(preset.cascades, preset.shadowSize);
    graphics.configure(app.clientWidth, app.clientHeight, settings);
  };
  resize();
  new ResizeObserver(resize).observe(app);

  const anchor = new THREE.Vector3(367, 0, -125);
  const keys = new Set<string>();
  const held = (action: Action) => keys.has(settings.keys[action])
    || (action === 'run' && settings.keys.run === 'ShiftLeft' && !actionNames.some(name => settings.keys[name] === 'ShiftRight') && keys.has('ShiftRight'));
  const menu = app.querySelector<HTMLElement>('.game-menu')!;
  const menuTitle = menu.querySelector<HTMLElement>('.menu-title')!;
  const home = menu.querySelector<HTMLElement>('.menu-home')!;
  const description = menu.querySelector<HTMLElement>('.menu-description')!;
  const pauseHint = menu.querySelector<HTMLElement>('.pause-hint')!;
  const openSettings = menu.querySelector<HTMLButtonElement>('.open-settings')!;
  const settingsPanel = menu.querySelector<HTMLElement>('.settings-panel')!;
  const play = menu.querySelector<HTMLButtonElement>('.play')!;
  const quality = menu.querySelector<HTMLSelectElement>('.quality')!;
  const effects = menu.querySelectorAll<HTMLSelectElement>('[data-effect]');
  const sound = menu.querySelector<HTMLInputElement>('.sound')!;
  const bindStatus = menu.querySelector<HTMLElement>('.bind-status')!;
  const bindingButtons = menu.querySelectorAll<HTMLButtonElement>('[data-bind]');
  let binding: Action | null = null;
  let playing = false;
  const refreshBindings = () => {
    app.querySelectorAll<HTMLElement>('[data-keys]').forEach(hint => {
      hint.textContent = (hint.dataset.keys!.split(' ') as Action[]).map(action => keyLabel(settings.keys[action])).join(' ');
    });
    bindingButtons.forEach(button => {
      const action = button.dataset.bind as Action;
      button.textContent = keyLabel(settings.keys[action]);
      button.setAttribute('aria-label', `${actions[action][0]}: ${button.textContent}`);
      button.removeAttribute('data-listening');
    });
  };
  const setSettings = (open: boolean, focusTarget = openSettings) => {
    home.hidden = open;
    settingsPanel.hidden = !open;
    binding = null;
    bindStatus.textContent = '';
    menuTitle.innerHTML = open ? 'Settings' : playing ? 'Paused' : 'Dade <em>City</em>';
    if (open) quality.focus();
    else focusTarget.focus();
  };
  play.disabled = false;
  play.addEventListener('click', () => {
    playing = true;
    play.textContent = 'Resume';
    description.textContent = 'Pick up where you left off.';
    pauseHint.textContent = 'Resume';
    menu.hidden = true;
    window.document.activeElement instanceof HTMLElement && window.document.activeElement.blur();
    audio.unlock();
  });
  openSettings.addEventListener('click', () => setSettings(true));
  menu.querySelector('.settings-back')!.addEventListener('click', () => setSettings(false));
  quality.value = settings.quality;
  const refreshEffects = () => effects.forEach(select => {
    const effect = select.dataset.effect as GraphicsEffect;
    select.value = hdr ? settings.effect(effect) : 'off';
    select.disabled = !hdr || (effect === 'reflections' && qualityLevels[settings.quality].reflections === 'off');
  });
  if (!hdr) menu.querySelector('.effects-note')!.textContent = 'Post-processing needs HDR framebuffer support. Using direct rendering.';
  refreshEffects();
  effects.forEach(select => select.addEventListener('change', () => {
    settings.effects[select.dataset.effect as GraphicsEffect] = select.value as EffectLevel;
    settings.save();
    resize();
  }));
  quality.addEventListener('change', () => {
    settings.selectQuality(quality.value as Settings['quality']);
    refreshEffects();
    settings.save();
    resize();
  });
  sound.checked = settings.audio;
  sound.addEventListener('change', () => {
    audio.enabled = settings.audio = sound.checked;
    settings.save();
    audio.unlock();
  });
  const ambience = menu.querySelector<HTMLInputElement>('.ambience')!;
  ambience.checked = settings.ambience;
  ambience.addEventListener('change', () => {
    audio.ambienceEnabled = settings.ambience = ambience.checked;
    settings.save();
    audio.unlock();
  });
  const weatherEffects = menu.querySelector<HTMLInputElement>('.weather-effects')!;
  weatherEffects.checked = settings.weatherEffects;
  weatherEffects.addEventListener('change', () => {
    settings.weatherEffects = weatherEffects.checked;
    settings.save();
  });
  bindingButtons.forEach(button => button.addEventListener('click', () => {
    button.focus();
    binding = button.dataset.bind as Action;
    refreshBindings();
    button.dataset.listening = '';
    button.textContent = '…';
    bindStatus.textContent = `Press a key for ${actions[binding][0]} (Esc cancels)`;
  }));
  settingsPanel.addEventListener('focusout', event => {
    if (!(event.target instanceof HTMLButtonElement) || !event.target.hasAttribute('data-listening')) return;
    binding = null;
    bindStatus.textContent = 'Key change canceled.';
    refreshBindings();
  });
  menu.querySelector('.reset-bindings')!.addEventListener('click', () => {
    binding = null;
    settings.resetKeys();
    settings.save();
    refreshBindings();
    bindStatus.textContent = 'Default keys restored.';
  });
  refreshBindings();
  const direction = new THREE.Vector2();
  const mapForward = new THREE.Vector3();
  let survey = false;
  let nearby: Ride | null = null;
  const vehicles: readonly Ride[] = [...cars, boat, ...helicopters];
  let hour = 15.6;
  let day = 0;
  let densityHour = -1;
  const advanceClock = (hours: number) => {
    hour += hours;
    if (hour >= 24) { hour -= 24; day++; }
  };
  const listenerRight = new THREE.Vector3();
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
    if (open) {
      audio.update(false, 0, 0);
      for (const button of jobButtons) button.disabled = book.phase === 'active';
    }
  };
  for (const button of jobButtons) button.addEventListener('click', () => {
    if (book.select(button.dataset.mission!)) setJobs(false);
  });
  jobsBoard.querySelector('.close-jobs')!.addEventListener('click', () => setJobs(false));
  canvas.addEventListener('pointerdown', event => {
    if (survey || !menu.hidden || !jobsBoard.hidden || event.button !== 0 || pointer !== -1) return;
    pointer = event.pointerId;
    pointerX = event.clientX;
    pointerY = event.clientY;
    canvas.setPointerCapture(pointer);
  });
  canvas.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer) return;
    if (!survey && menu.hidden && jobsBoard.hidden) {
      const dx = (event.clientX - pointerX) * .005;
      const dy = (event.clientY - pointerY) * .005;
      if (activeVehicle) vehicleCamera(activeVehicle).look(dx, dy);
      else player.look(dx, dy);
    }
    pointerX = event.clientX;
    pointerY = event.clientY;
  });
  canvas.addEventListener('lostpointercapture', () => { pointer = -1; });
  function updateMode() {
    const flying = activeVehicle instanceof Helicopter;
    mode.textContent = survey ? 'City Survey' : flying ? 'Flying' : activeVehicle === boat ? 'Boating' : activeVehicle ? 'Driving' : 'Free Roam';
    moveLabel.textContent = survey || !activeVehicle ? 'Move' : activeVehicle === boat ? 'Pilot' : 'Drive';
    footHints.forEach(hint => { hint.hidden = survey || activeVehicle !== null; });
    brakeHint.hidden = survey || activeVehicle === null || flying;
    brakeLabel.textContent = activeVehicle === boat ? 'Brake' : 'Handbrake';
    lookBehindHint.hidden = brakeHint.hidden;
    flightHints.forEach(hint => { hint.hidden = survey || !flying; });
    moveHint.hidden = !survey && flying;
    vehicleKey.hidden = survey;
  }

  function updateHeat(dt: number) {
    const focus = playerFocus();
    const detection = activeVehicle instanceof Helicopter && activeVehicle.altitude > 4
      ? { seen: false, close: false } : police.detection(focus);
    const car = activeVehicle instanceof Vehicle ? activeVehicle : null;
    const speed = activeVehicle?.speed ?? player.movementSpeed;
    let impact = 0;
    if (car) {
      const v = car.body.linvel();
      const change = Math.hypot(v.x - previousVelocity.x, v.z - previousVelocity.y);
      if (heatCar === car && change > 3.3 && car.hasContact(physics.world)) impact = change;
      previousVelocity.set(v.x, v.z);
    }
    heatCar = car;
    if (impact > 0) streetLife.reportCrash(focus);
    const reckless = !!car && (speed > recklessSpeed || (speed > 10 && drive.handbrake && drive.steer !== 0));
    if (heat.step(dt, speed, impact, reckless, detection.seen, detection.close, car !== null)) {
      activeVehicle = nearby = heatCar = null;
      player.setOnFoot(new THREE.Vector3(424.9, .17, -119), .11);
      police.reset();
      for (const car of cars) car.reset();
      boat.reset();
      for (const helicopter of helicopters) helicopter.reset();
      updateMode();
    }
    const rating = '★'.repeat(heat.stars) + '☆'.repeat(5 - heat.stars);
    if (stars.textContent !== rating) stars.textContent = rating;
    const status = heat.status;
    if (heatStatus.textContent !== status) heatStatus.textContent = status;
    arrestProgress.hidden = status !== 'Being detained';
    if (!arrestProgress.hidden) arrestProgress.value = heat.arrestProgress;
    busted.hidden = !heat.respawn;
  }

  window.addEventListener('keydown', event => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'F3') {
      event.preventDefault();
      if (!event.repeat) meter.toggle();
      return;
    }
    if (!menu.hidden) {
      if (event.repeat) return;
      if (binding) {
        if (event.code === 'Tab') return;
        event.preventDefault();
        const action = binding;
        const other = settings.actionForKey(event.code);
        if (event.code === 'Escape') {
          bindStatus.textContent = 'Key change canceled.';
        } else if (!settings.bind(action, event.code)) {
          bindStatus.textContent = 'Use a letter, number, arrow, Shift, or Space.';
          return;
        } else {
          settings.save();
          bindStatus.textContent = other && other !== action
            ? `Swapped ${actions[action][0]} and ${actions[other][0]}.`
            : `${actions[action][0]}: ${keyLabel(settings.keys[action])}.`;
        }
        binding = null;
        refreshBindings();
      } else if (event.code === 'Escape') {
        if (!settingsPanel.hidden) setSettings(false);
        else if (playing) play.click();
      }
      return;
    }
    if (!event.repeat && event.code === 'Escape') {
      if (!jobsBoard.hidden) setJobs(false);
      else {
        keys.clear();
        menu.hidden = false;
        setSettings(false, play);
        audio.update(false, 0, 0);
      }
      return;
    }
    if (heat.respawn) return;
    if (!event.repeat && event.code === settings.keys.jobs) {
      setJobs(jobsBoard.hidden);
      return;
    }
    if (!jobsBoard.hidden) return;
    if (!event.repeat && event.code === settings.keys.accept && !survey && !(activeVehicle instanceof Helicopter) &&
      book.start(playerFocus(), activeVehicle instanceof Vehicle)) {
      audio.cue('start');
      if (book.selected.type === 'getaway') heat.raise(32, 'Harbor patrol alerted');
    }
    if (event.code === settings.keys.jump) {
      event.preventDefault();
      if (!survey && !activeVehicle && !event.repeat) player.jump();
    }
    if (!event.repeat && event.code === settings.keys.time) advanceClock(4);
    if (!event.repeat && event.code === settings.keys.weather) weather.cycle();
    if (!event.repeat && event.code === settings.keys.survey) {
      survey = !survey;
      const focus = playerFocus();
      if (survey) anchor.copy(focus);
      else city.update(focus.x, focus.z, 0, 1);
      chase.reset();
      flightCamera.reset();
      updateMode();
    }
    if (event.code === settings.keys.vehicle && !event.repeat && !survey) {
      if (activeVehicle) {
        const exit = activeVehicle instanceof Helicopter || activeVehicle.speed < 4 ? activeVehicle.exit(physics) : null;
        if (exit) {
          if (activeVehicle === boat) boat.moor();
          player.setOnFoot(exit, activeVehicle === boat ? Math.PI / 2 : activeVehicle.yaw + Math.PI);
          activeVehicle = null;
        }
      } else if (nearby && canBoard(nearby)) {
        activeVehicle = nearby;
        player.setOnFoot(null);
        vehicleCamera(activeVehicle).reset();
      }
      updateMode();
    }
    if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault();
    keys.add(event.code);
  });
  window.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', () => keys.clear());

  let drewFirstFrame = false;
  const draw = (now: number, sunlight: number) => {
    lighting.drawShadows(artTextures.prepare);
    graphics.render({
      hour, sunlight, speed: survey ? 0 : activeVehicle?.speed ?? 0,
      horizon: lighting.horizon, sunColor: lighting.sunColor, sunDirection: lighting.sunDirection,
      weatherHaze: weather.haze * .55 + weather.storm * .85 + weather.fog * 2.7,
      roadWetness: weather.wetness,
    });
    meter.sample(now);
  };
  let sunlight = 0;
  renderer.setAnimationLoop(now => {
    const paused = !menu.hidden || !jobsBoard.hidden;
    const delta = paused ? 0 : Math.min(.1, (now - previous) / 1000);
    previous = now;
    if (paused && drewFirstFrame) {
      draw(now, sunlight);
      return;
    }
    advanceClock(delta * gameHoursPerSecond);
    weather.update(hour, day, delta);
    const densitySlot = Math.floor(hour * 4);
    if (densitySlot !== densityHour) {
      const { traffic, crowd } = streetDensity(hour);
      streetLife.setDensity(traffic, crowd);
      densityHour = densitySlot;
    }
    const right = Number(held('right')) - Number(held('left'));
    const forward = Number(held('forward')) - Number(held('back'));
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
      drive.handbrake = !!heat.respawn || held('jump');
      flight.bank = drive.steer;
      flight.pitch = drive.throttle;
      flight.collective = heat.respawn ? 0 : Number(held('jump')) - Number(held('run'));
      const turn = Number(held('lookRight')) - Number(held('lookLeft'));
      if (!activeVehicle) player.look(turn * delta * 1.9, 0);
      player.update(delta, activeVehicle || heat.respawn ? 0 : right, activeVehicle || heat.respawn ? 0 : forward, held('run'), stepVehicles);
      for (const car of cars) car.sync();
      for (const helicopter of helicopters) helicopter.sync(delta, helicopter === activeVehicle);
      if (activeVehicle) vehicleCamera(activeVehicle).update(camera, activeVehicle, physics, delta, {
        turn, dragging: pointer !== -1, behind: !(activeVehicle instanceof Helicopter) && held('lookBehind'),
        bank: activeVehicle instanceof Helicopter ? activeVehicle.bank : 0,
      });
      else {
        player.camera(camera);
        nearby = null;
        let distance = 8.3 * 8.3;
        for (const vehicle of vehicles) {
          const next = vehicle.position.distanceToSquared(player.position);
          if (next < distance && canBoard(vehicle)) {
            nearby = vehicle;
            distance = next;
          }
        }
      }
      streetLife.draw(delta, camera.position);
      police.draw(delta, camera.position, playerFocus());
      updateHeat(delta);
      if (heat.respawn) keys.clear();
    }
    const seconds = (now - started) / 1000;
    const focus = survey ? anchor : playerFocus();
    sunlight = lighting.update(hour, camera, seconds, weather, settings.weatherEffects);
    rain.update(settings.weatherEffects ? weather.rain : 0, seconds, camera,
      settings.quality === 'low' ? 650 : settings.quality === 'medium' ? 1050 : settings.quality === 'high' ? 1550 : 2100);
    boat.sync(seconds);
    const helicopter = activeVehicle instanceof Helicopter ? activeVehicle : null;
    const phase = book.phase;
    if (!survey) book.step(delta, helicopter ? null : focus, activeVehicle instanceof Vehicle, heat.stars, !!heat.respawn);
    if (phase !== book.phase && (book.phase === 'passed' || book.phase === 'failed')) audio.cue(book.phase);
    const localDistrict = districtAt(focus.x, focus.z);
    if (!survey && !paused && (settings.audio || settings.ambience)) {
      const car = activeVehicle instanceof Vehicle ? activeVehicle : null;
      const velocity = car?.body.linvel();
      const vx = velocity?.x ?? 0, vz = velocity?.z ?? 0;
      if (settings.audio) {
        const listenerVelocity = car ? velocity : activeVehicle?.body.linvel();
        camera.updateMatrixWorld();
        listenerRight.setFromMatrixColumn(camera.matrixWorld, 0);
        streetLife.eachAudibleCar((x, y, z, speed, yaw) => audio.samplePassingCar(
          x - camera.position.x, y - camera.position.y, z - camera.position.z, speed, yaw,
          listenerVelocity?.x ?? 0, listenerVelocity?.y ?? 0, listenerVelocity?.z ?? 0,
          listenerRight.x, listenerRight.y, listenerRight.z,
        ));
      }
      const lateral = car ? Math.abs(vx * Math.cos(car.yaw) - vz * Math.sin(car.yaw)) : 0;
      const slip = car ? Math.min(1, Math.max(0, lateral - 1) * .27 + (drive.handbrake ? car.speed * .045 : 0)) : 0;
      const night = duskLights(hour);
      audio.update(!!activeVehicle && !helicopter, activeVehicle?.speed ?? 0, drive.throttle, slip, {
        coast: Math.max(0, 1 - Math.abs(COAST - focus.x) / 125),
        urban: (localDistrict === 'prism' ? 1 : localDistrict === 'ember' ? .73 : localDistrict === 'reef' ? .52 : .25) * (1 - night * .68),
        night: night * (1 - weather.rain) * (localDistrict === 'lago' ? 1 : .45),
        rain: weather.rain, thunder: weather.thunder, seconds,
      });
    } else audio.update(false, 0, 0);
    const startStatus = survey || helicopter ? 'unavailable' : book.startStatus(focus, activeVehicle instanceof Vehicle);
    jobKey.hidden = startStatus !== 'ready';
    const vehicleBinding = keyLabel(settings.keys.vehicle);
    const objective = startStatus === 'ready' ? `Press ${keyLabel(settings.keys.accept)} to accept this job.`
      : startStatus === 'needs-car' ? `Enter a car (${vehicleBinding}) to start the race.` : book.objective;
    if (survey) camera.getWorldDirection(mapForward);
    else if (activeVehicle) mapForward.copy(activeVehicle.forward());
    else mapForward.set(-Math.sin(player.yaw), 0, -Math.cos(player.yaw));
    wayfinding.update(book, focus, mapForward, seconds, objective, survey ? [] : police.positions);
    city.update(focus.x, focus.z, seconds, sunlight, lighting, { hour, day, wetness: weather.wetness });
    const vehicleLabel = activeVehicle
      ? `${activeVehicle.label}  /  ${helicopter && !helicopter.landed ? 'Land to exit'
        : !helicopter && activeVehicle.speed >= 4 ? 'Slow to exit'
        : activeVehicle.exit(physics) ? vehicleBinding + ' Exit'
        : activeVehicle === boat ? 'Return to Sunwake Pier' : 'Exit blocked'}`
      : nearby ? `${vehicleBinding} Enter  /  ${nearby.label}` : '';
    speedometer.hidden = survey || !activeVehicle;
    altitude.hidden = !helicopter;
    if (helicopter) {
      const height = `${Math.round(helicopter.altitude)} m ALT`;
      if (altitude.textContent !== height) altitude.textContent = height;
    }
    const kmh = String(Math.round((activeVehicle?.speed ?? 0) * 3.6));
    if (speedValue.textContent !== kmh) speedValue.textContent = kmh;
    vehicleInfo.hidden = survey || !vehicleLabel;
    if (vehicleInfo.textContent !== vehicleLabel) vehicleInfo.textContent = vehicleLabel;
    const entry = districts[localDistrict];
    const address = activeVehicle === boat ? 'Glassreef Waters'
      : focus.x >= pier.start && focus.x <= pier.end && Math.abs(focus.z - pier.z) < pier.halfWidth ? 'Sunwake Pier'
      : airportContains(focus.x, focus.z) ? airport.name
      : streetAt(focus.x, focus.z);
    const localTime = `Local  ${String(Math.floor(hour)).padStart(2, '0')}:${String(Math.floor(hour % 1 * 60)).padStart(2, '0')}`;
    if (district.textContent !== entry.name) {
      zone.textContent = entry.kind;
      district.textContent = entry.name;
    }
    if (street.textContent !== address) street.textContent = address;
    if (clock.textContent !== localTime) clock.textContent = localTime;
    const conditions = `${weatherLabels[weather.mode]}${weather.override ? ' (forced)' : ''}`;
    if (clock.dataset.weather !== conditions) {
      clock.dataset.weather = conditions;
      clock.title = conditions;
      clock.setAttribute('aria-label', `Local time; ${conditions}`);
    }
    draw(now, sunlight);
    drewFirstFrame = true;
  });
}

start().catch(cause => {
  console.error(cause);
  app.querySelector<HTMLElement>('.game-menu')!.hidden = true;
  const error = app.querySelector<HTMLElement>('.error')!;
  error.textContent = 'Dade City could not start. Check that WebGL 2 graphics acceleration is available, then reload.';
  error.hidden = false;
});
