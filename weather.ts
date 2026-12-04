export const weatherModes = ['clear', 'haze', 'storm', 'nightFog'] as const;
export type WeatherMode = typeof weatherModes[number];
export const weatherLabels = { clear: 'Clear', haze: 'Humid haze', storm: 'Thunderstorm', nightFog: 'Night fog' } as const;
export const STORM_BUILD_MINUTES = 2.5;
export const DRY_MINUTES = 10;
export const gameHoursPerSecond = 1 / 21;

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const smooth = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const approach = (x: number, target: number, step: number) => x + Math.sign(target - x) * Math.min(Math.abs(target - x), step);
const normalizedHour = (hour: number) => ((hour % 24) + 24) % 24;

export function afternoonStorm(day: number) {
  const start = 15.4 + ((day * 73 + 39) % 100) * .018;
  return { start, end: start + .45 + ((day * 37 + 13) % 100) * .003 };
}

export function weatherAt(hour: number, day: number): WeatherMode {
  const time = normalizedHour(hour);
  const { start, end } = afternoonStorm(day);
  if (time >= start && time < end) return 'storm';
  if (time >= 21 || time < 5.8) return 'nightFog';
  return time >= 10 && time < 19 ? 'haze' : 'clear';
}

export function duskLights(hour: number) {
  const time = normalizedHour(hour);
  return time < 12 ? 1 - smooth((time - 5.5) / 1.1) : smooth((time - 17.25) / 1.15);
}

export const peakStreetCrowd = 14;

export function streetDensity(hour: number) {
  const time = normalizedHour(hour);
  const morning = 1 - smooth(Math.abs(time - 8) / 3.2);
  const evening = 1 - smooth(Math.abs(time - 17.5) / 4.5);
  const daytime = smooth((time - 6) / 4) * (1 - smooth((time - 19) / 4));
  return {
    traffic: Math.round(4 + 8 * Math.max(morning, evening, daytime * .64)),
    crowd: Math.round(3 + (peakStreetCrowd - 3) * Math.max(daytime * .86, evening)),
  };
}

export class Weather {
  override: WeatherMode | null = null;
  mode: WeatherMode = 'clear';
  storm = 0;
  rain = 0;
  haze = 0;
  fog = 0;
  wetness = 0;
  flash = 0;
  thunder = false;
  private seconds = 0;
  private nextFlash = 5.4;
  private streak = 0;
  private seed = 893;
  private initialized = false;

  cycle() {
    const current = this.override === null ? -1 : weatherModes.indexOf(this.override);
    this.override = weatherModes[current + 1] ?? null;
  }

  update(hour: number, day: number, seconds: number) {
    const minutes = seconds * gameHoursPerSecond * 60;
    this.mode = this.override ?? weatherAt(hour, day);
    const starting = !this.initialized;
    this.initialized = true;
    this.storm = approach(this.storm, Number(this.mode === 'storm'),
      minutes / (this.mode === 'storm' ? STORM_BUILD_MINUTES : .9));
    this.rain = smooth((this.storm - .28) / .72);
    this.haze = approach(this.haze, this.mode === 'haze' ? 1 : 0, starting ? 1 : minutes / 2);
    this.fog = approach(this.fog, this.mode === 'nightFog' ? 1 : 0, starting ? 1 : minutes / 2);

    if (this.rain > .025) this.wetness = clamp(this.wetness + minutes * this.rain * .78);
    else this.wetness = clamp(this.wetness - minutes / DRY_MINUTES);

    this.thunder = false;
    if (this.rain > .5) {
      this.seconds += seconds;
      if (this.seconds >= this.nextFlash) {
        this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
        this.nextFlash = this.seconds + 6 + this.seed / 2 ** 32 * 10;
        this.streak = .31;
        this.thunder = true;
      }
    }
    this.streak = Math.max(0, this.streak - seconds);
    const pulse = this.streak > .19 ? (this.streak - .19) * 8 : this.streak > .1 ? 0 : this.streak * 5;
    this.flash = this.rain > .5 ? pulse : 0;
    return this;
  }
}
