export const actions = {
  forward: ['Forward / accelerate', 'KeyW'], back: ['Back / brake', 'KeyS'],
  left: ['Left / steer left', 'KeyA'], right: ['Right / steer right', 'KeyD'],
  run: ['Run', 'ShiftLeft'], jump: ['Jump / handbrake', 'Space'],
  lookLeft: ['Look left', 'KeyQ'], lookRight: ['Look right', 'KeyE'],
  vehicle: ['Enter / exit car', 'KeyF'], jobs: ['Jobs board', 'KeyM'],
  accept: ['Accept job', 'KeyJ'], survey: ['Survey view', 'KeyV'],
  time: ['Advance time', 'KeyT'],
} as const;
export type Action = keyof typeof actions;
export const actionNames = Object.keys(actions) as Action[];
export const qualityLevels = { performance: .72, balanced: 1, high: 1.5 } as const;
type Quality = keyof typeof qualityLevels;
const storageKey = 'dade-city-settings';
const validKey = (code: unknown): code is string => typeof code === 'string'
  && /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space)$/.test(code);
export const keyLabel = (code: string) => code.replace(/^Key|^Digit|^Arrow/, '').replace(/^Shift(Left|Right)$/, 'Shift');

export class Settings {
  quality: Quality = 'balanced';
  audio = true;
  keys = Object.fromEntries(actionNames.map(action => [action, actions[action][1]])) as Record<Action, string>;

  bind(action: Action, code: unknown) {
    if (!validKey(code)) return false;
    const other = actionNames.find(key => this.keys[key] === code);
    if (other) this.keys[other] = this.keys[action];
    this.keys[action] = code;
    return true;
  }

  restore(raw: string | null) {
    if (!raw) return;
    try {
      const saved = JSON.parse(raw);
      if (Object.hasOwn(qualityLevels, saved.quality)) this.quality = saved.quality;
      if (typeof saved.audio === 'boolean') this.audio = saved.audio;
      for (const action of actionNames) this.bind(action, saved.keys?.[action]);
    } catch {}
  }

  load() { try { this.restore(localStorage.getItem(storageKey)); } catch {} }
  save() { try { localStorage.setItem(storageKey, JSON.stringify(this)); } catch {} }
}
