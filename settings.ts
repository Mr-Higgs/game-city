export const actions = {
  forward: ['Forward / accelerate / pitch forward', 'KeyW'], back: ['Back / brake / pitch back', 'KeyS'],
  left: ['Left / steer or bank left', 'KeyA'], right: ['Right / steer or bank right', 'KeyD'],
  run: ['Run / descend', 'ShiftLeft'], jump: ['Jump / vehicle brake / climb', 'Space'],
  lookLeft: ['Look left', 'KeyQ'], lookRight: ['Look right', 'KeyE'],
  lookBehind: ['Look back in vehicle', 'KeyC'],
  vehicle: ['Enter / exit vehicle', 'KeyF'], jobs: ['Jobs board', 'KeyM'],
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
const defaultKeys = () => Object.fromEntries(actionNames.map(action => [action, actions[action][1]])) as Record<Action, string>;

export class Settings {
  quality: Quality = 'balanced';
  audio = true;
  keys = defaultKeys();

  resetKeys() { this.keys = defaultKeys(); }

  actionForKey(code: string) { return actionNames.find(action => this.keys[action] === code); }

  bind(action: Action, code: unknown) {
    if (!validKey(code)) return false;
    const other = this.actionForKey(code);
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
