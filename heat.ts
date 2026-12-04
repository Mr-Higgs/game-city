export class Heat {
  points = 0;
  arrest = 0;
  respawn = 0;
  private unseen = 0;
  private lastCrash = 0;
  reason = '';

  get stars() { return Math.min(5, Math.ceil(this.points / 24)); }

  raise(points: number, reason: string) {
    if (this.respawn) return;
    this.points = Math.min(120, this.points + points);
    this.unseen = 0;
    this.reason = reason;
  }

  step(dt: number, speed: number, impact: number, reckless: boolean, seen: boolean, close: boolean, driving = true) {
    if (this.respawn > 0) {
      this.respawn = Math.max(0, this.respawn - dt);
      if (this.respawn === 0) {
        this.reset();
        return true;
      }
      return false;
    }
    this.lastCrash = Math.max(0, this.lastCrash - dt);
    if (impact > 3.3 && this.lastCrash === 0) {
      this.raise(15 + Math.min(26, impact * 1.8), 'Collision reported');
      this.lastCrash = 1.1;
    } else if (reckless) {
      this.raise(dt * (speed > 23 ? 12 : 8), 'Reckless driving');
    }
    if (seen || reckless) this.unseen = 0;
    else if (this.points) {
      this.unseen += dt;
      if (this.unseen > 6) this.points = Math.max(0, this.points - dt * (this.unseen > 14 ? 9 : 5));
    }
    if (this.points && close && speed < (driving ? 3.4 : 6)) this.arrest += dt;
    else this.arrest = Math.max(0, this.arrest - dt * 2);
    if (this.arrest > 2.7) this.respawn = 2.35;
    return false;
  }

  reset() {
    this.points = this.arrest = this.respawn = this.unseen = this.lastCrash = 0;
    this.reason = '';
  }

  get status() {
    if (this.respawn) return 'Busted';
    if (this.arrest > .25) return 'Being detained';
    if (this.unseen > 6 && this.points) return 'Laying low';
    return this.points ? this.reason : 'Clear';
  }
}
