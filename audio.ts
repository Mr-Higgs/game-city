export class GameAudio {
  private context?: AudioContext;
  private engine?: OscillatorNode;
  private gain?: GainNode;
  enabled = true;

  unlock() {
    if (!this.enabled) return;
    if (!this.context) {
      this.context = new AudioContext();
      this.engine = this.context.createOscillator();
      this.engine.type = 'triangle';
      this.gain = this.context.createGain();
      this.gain.gain.value = 0;
      this.engine.connect(this.gain).connect(this.context.destination);
      this.engine.start();
    }
    if (this.context.state === 'suspended') void this.context.resume().catch(() => {});
  }

  update(driving: boolean, speed: number, throttle: number) {
    if (!this.context || !this.engine || !this.gain) return;
    const time = this.context.currentTime;
    this.engine.frequency.setTargetAtTime(39 + speed * 3.7 + Math.abs(throttle) * 12, time, .1);
    this.gain.gain.setTargetAtTime(this.enabled && driving ? .027 + Math.abs(throttle) * .018 : 0, time, .06);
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
