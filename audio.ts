type Tone = { sound: OscillatorNode; level: AudioParam };
type Noise = { filter: BiquadFilterNode; level: AudioParam };
type Ambience = { coast: number; urban: number; night: number; rain: number; thunder: boolean; seconds: number };
const clamp = (x: number) => Math.max(0, Math.min(1, x));

export function engineRpm(speed: number, throttle: number) {
  const travel = Math.max(0, speed);
  const gear = Math.min(4, Math.floor(travel / 9));
  return 850 + clamp((travel - gear * 9) / 9 * .74 + Math.abs(throttle) * .24 + gear * .1) * 4650;
}

export function dopplerPitch(approachSpeed: number) {
  return 343 / (343 - Math.max(-75, Math.min(75, approachSpeed)));
}

export class GameAudio {
  private context?: AudioContext;
  private engine: Tone[] = [];
  private pass?: Tone;
  private pan?: StereoPannerNode;
  private insects?: Tone;
  private tire?: Noise;
  private surf?: Noise;
  private traffic?: Noise;
  private rain?: Noise;
  private noise?: AudioBuffer;
  private closest = Infinity;
  private passSpeed = 0;
  private radial = 0;
  private stereo = 0;
  enabled = true;
  ambienceEnabled = true;

  private tone(type: OscillatorType, destination: AudioNode) {
    const ctx = this.context!;
    const sound = ctx.createOscillator();
    const gain = ctx.createGain();
    sound.type = type;
    gain.gain.value = 0;
    sound.connect(gain).connect(destination);
    sound.start();
    return { sound, level: gain.gain };
  }

  private noiseLayer(type: BiquadFilterType, frequency: number, q: number) {
    const ctx = this.context!;
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    source.buffer = this.noise!;
    source.loop = true;
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    gain.gain.value = 0;
    source.connect(filter).connect(gain).connect(ctx.destination);
    source.start();
    return { filter, level: gain.gain };
  }

  unlock() {
    if (!this.enabled && !this.ambienceEnabled) return;
    if (!this.context) {
      const ctx = this.context = new AudioContext();
      this.noise = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate);
      const samples = this.noise.getChannelData(0);
      for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
      this.engine = [this.tone('triangle', ctx.destination), this.tone('sine', ctx.destination), this.tone('triangle', ctx.destination)];
      this.pan = ctx.createStereoPanner();
      this.pan.connect(ctx.destination);
      this.pass = this.tone('triangle', this.pan);
      this.insects = this.tone('sine', ctx.destination);
      this.tire = this.noiseLayer('bandpass', 2100, 5);
      this.surf = this.noiseLayer('lowpass', 510, .7);
      this.traffic = this.noiseLayer('lowpass', 230, .8);
      this.rain = this.noiseLayer('highpass', 780, .7);
    }
    if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
  }

  samplePassingCar(dx: number, dy: number, dz: number, speed: number, yaw: number,
    vx: number, vy: number, vz: number, rightX: number, rightY: number, rightZ: number) {
    if (!this.context || !this.enabled) return;
    const distance = Math.hypot(dx, dy, dz);
    if (speed < 1 || distance < .1 || distance >= Math.min(this.closest, 52)) return;
    this.closest = distance;
    this.passSpeed = speed;
    this.radial = ((vx - Math.sin(yaw) * speed) * dx + vy * dy + (vz - Math.cos(yaw) * speed) * dz) / distance;
    this.stereo = (dx * rightX + dy * rightY + dz * rightZ) / distance;
  }

  update(driving: boolean, speed: number, throttle: number, slip = 0, ambience?: Ambience) {
    if (!this.context || !this.pass || !this.pan || !this.tire || !this.surf || !this.traffic || !this.rain || !this.insects) return;
    const time = this.context.currentTime;
    const set = (param: AudioParam, value: number, smoothing = .08) => param.setTargetAtTime(value, time, smoothing);
    const running = this.enabled && driving;
    const load = Math.abs(throttle);
    const pulse = engineRpm(speed, throttle) / 30;
    const engineGains = [.020 + .018 * load, .023 + .032 * load, .007 + .024 * load];
    this.engine.forEach(({ sound, level }, i) => {
      set(sound.frequency, pulse * [1, 2.015, 3.02][i]);
      set(level, running ? engineGains[i] : 0);
    });
    set(this.tire.filter.frequency, 1000 + clamp(speed / 31) * 2200);
    set(this.tire.level, running ? clamp(slip) * .16 : 0);
    set(this.pass.sound.frequency, (43 + this.passSpeed * 6.7) * dopplerPitch(this.radial), .045);
    set(this.pan.pan, clamp(this.stereo * .5 + .5) * 2 - 1);
    set(this.pass.level, ambience && this.enabled ? .095 / (1 + (this.closest / 9) ** 2) : 0);
    this.closest = Infinity;
    const outside = this.ambienceEnabled ? ambience : undefined;
    const seconds = outside?.seconds ?? 0;
    set(this.surf.level, (outside?.coast ?? 0) * (.075 + Math.sin(seconds * 1.35) * .040), .2);
    set(this.traffic.level, (outside?.urban ?? 0) * .049, .25);
    set(this.rain.level, (outside?.rain ?? 0) * .18, .15);
    set(this.insects.sound.frequency, 3200 + Math.sin(seconds * 5) * 160);
    set(this.insects.level, (outside?.night ?? 0) * Math.pow(.5 + .5 * Math.sin(seconds * 17), 5) * .012, .018);
    if (outside?.thunder) this.thunder();
  }

  private thunder() {
    const ctx = this.context!;
    const rumble = ctx.createBufferSource();
    const low = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const at = ctx.currentTime + .35 + Math.random() * .75;
    rumble.buffer = this.noise!;
    low.type = 'lowpass';
    low.frequency.setValueAtTime(270, at);
    low.frequency.exponentialRampToValueAtTime(49, at + 2.3);
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(.48, at + .13);
    gain.gain.exponentialRampToValueAtTime(.001, at + 2.5);
    rumble.connect(low).connect(gain).connect(ctx.destination);
    rumble.start(at, Math.random() * 1.1);
    rumble.stop(at + 2.6);
  }

  cue(kind: 'start' | 'passed' | 'failed') {
    if (!this.context || !this.enabled) return;
    const notes = kind === 'failed' ? [330, 220] : kind === 'passed' ? [440, 554, 659] : [330, 440];
    notes.forEach((note, index) => {
      const ctx = this.context!;
      const sound = ctx.createOscillator();
      const envelope = ctx.createGain();
      const at = ctx.currentTime + index * .115;
      sound.type = 'sine';
      sound.frequency.value = note;
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(.065, at + .018);
      envelope.gain.exponentialRampToValueAtTime(.001, at + .18);
      sound.connect(envelope).connect(ctx.destination);
      sound.start(at);
      sound.stop(at + .19);
    });
  }
}
