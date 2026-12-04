const [url = 'http://127.0.0.1:4173/', cdp = 'http://127.0.0.1:9222'] = process.argv.slice(2);
const page = await fetch(cdp + '/json/new?about:blank', { method: 'PUT' }).then(response => response.json());
const socket = new WebSocket(page.webSocketDebuggerUrl);
let serial = 0;
const pending = new Map();
let loaded;
const pageLoaded = new Promise(resolve => { loaded = resolve; });
socket.addEventListener('message', ({ data }) => {
  const message = JSON.parse(data);
  if (message.method === 'Page.loadEventFired') loaded();
  const waiter = pending.get(message.id);
  if (!waiter) return;
  pending.delete(message.id);
  if (message.error) waiter.reject(new Error(message.error.message));
  else waiter.resolve(message.result);
});
const send = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++serial;
  pending.set(id, { resolve, reject });
  socket.send(JSON.stringify({ id, method, params }));
});
const evaluate = async expression => {
  const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
  return result.value;
};
await new Promise((resolve, reject) => {
  socket.addEventListener('open', resolve, { once: true });
  socket.addEventListener('error', reject, { once: true });
});

try {
  await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
  await send('Page.addScriptToEvaluateOnNewDocument', { source: `
    localStorage.setItem('dade-city-settings', JSON.stringify({ quality: 'balanced', audio: false }));
  ` });
  await send('Page.navigate', { url });
  await pageLoaded;
  await send('Page.bringToFront');
  const gpu = await evaluate(`(async () => {
    const timeout = performance.now() + 20000;
    for (let play; !(play = document.querySelector('.play:not([disabled])'));) {
      if (performance.now() > timeout) throw new Error('Game did not become ready');
      await new Promise(resolve => setTimeout(resolve, 40));
    }
    const canvas = document.querySelector('#app > canvas');
    const gl = canvas?.getContext('webgl2');
    const extension = gl?.getExtension('WEBGL_debug_renderer_info');
    return { renderer: extension && gl.getParameter(extension.UNMASKED_RENDERER_WEBGL),
      width: gl?.drawingBufferWidth, height: gl?.drawingBufferHeight };
  })()`);
  if (!/Tesla T4/i.test(gpu.renderer) || /SwiftShader/i.test(gpu.renderer)) {
    throw new Error('WebGL is not using the Tesla T4: ' + JSON.stringify(gpu));
  }
  if (gpu.width !== 1920 || gpu.height !== 1080) throw new Error('Unexpected drawing buffer: ' + JSON.stringify(gpu));
  console.error(JSON.stringify(gpu));
  const drive = await evaluate(`(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, bubbles: true }));
    const tap = code => { key('keydown', code); key('keyup', code); };
    const mode = document.querySelector('.mode');
    const location = document.querySelector('.street');
    const speed = document.querySelector('.speedometer b');
    const prompt = document.querySelector('.vehicle-info');
    const busted = document.querySelector('.busted');
    const isDriving = () => mode.textContent === 'Driving';
    document.querySelector('.play').click();
    await wait(1100);
    tap('KeyF');
    await wait(1600);
    if (!isDriving()) throw new Error('Could not enter the starting car: ' + prompt.textContent);
    const input = new Set();
    const events = [];
    let stuck = 0, reverse = 0, sampleAt = 0, lastElapsed = 0, steering = 'KeyA';
    const locations = new Set(), intervals = [];
    let drivingSeconds = 0, movingSeconds = 0, topSpeed = 0;
    const set = (...next) => {
      for (const code of input) if (!next.includes(code)) { key('keyup', code); input.delete(code); }
      for (const code of next) if (!input.has(code)) { key('keydown', code); input.add(code); }
    };
    const started = await new Promise(requestAnimationFrame);
    await new Promise(resolve => {
      const frame = now => {
        const elapsed = now - started;
        if (elapsed > 30000) { set(); resolve(); return; }
        const dt = elapsed - lastElapsed;
        lastElapsed = elapsed;
        if (dt > 0) intervals.push(dt);
        if (isDriving()) {
          const kmh = Number(speed.textContent);
          drivingSeconds += dt / 1000;
          if (kmh > 5) movingSeconds += dt / 1000;
          topSpeed = Math.max(kmh, topSpeed);
          locations.add(location.textContent);
          if (elapsed < reverse) set('KeyS', steering);
          else {
            stuck = kmh < 5 ? stuck + dt : 0;
            const phase = elapsed % 7400;
            if (stuck > 1300) {
              stuck = 0; reverse = elapsed + 1050;
              steering = steering === 'KeyA' ? 'KeyD' : 'KeyA';
            }
            set('KeyW', ...(phase > 4600 && phase < 5010 ? ['KeyD'] : []));
          }
        } else {
          set();
          if (busted.hidden && !prompt.hidden && elapsed >= sampleAt) {
            sampleAt = elapsed + 300; tap('KeyF');
          }
        }
        if (!events.length || elapsed >= events.length * 2000) {
          events.push({ seconds: Math.round(elapsed / 1000), mode: mode.textContent,
            speedKmh: isDriving() ? Number(speed.textContent) : 0, location: location.textContent });
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
    return { intervals, drivingSeconds, movingSeconds, topSpeed, locations: [...locations], events };
  })()`);
  if (drive.drivingSeconds < 20 || drive.movingSeconds < 12 || drive.topSpeed < 20) {
    throw new Error('Insufficient driving coverage: ' + JSON.stringify({ ...drive, intervals: undefined }));
  }
  const frames = drive.intervals;
  const slowest = [...frames].sort((a, b) => b - a).slice(0, Math.ceil(frames.length / 100));
  const sum = values => values.reduce((total, value) => total + value, 0);
  console.log(JSON.stringify({ url, ...gpu, frames: frames.length,
    averageFPS: +(1000 * frames.length / sum(frames)).toFixed(2),
    onePercentLowFPS: +(1000 * slowest.length / sum(slowest)).toFixed(2),
    ...drive,
  }, null, 2));
} finally {
  socket.close();
  await fetch(cdp + '/json/close/' + page.id);
}
