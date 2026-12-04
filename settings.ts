export const actions = {
  forward: ['Forward / accelerate / pitch forward', 'KeyW'], back: ['Back / brake / pitch back', 'KeyS'],
  left: ['Left / steer or bank left', 'KeyA'], right: ['Right / steer or bank right', 'KeyD'],
  run: ['Run / descend', 'ShiftLeft'], jump: ['Jump / vehicle brake / climb', 'Space'],
  lookLeft: ['Look left', 'KeyQ'], lookRight: ['Look right', 'KeyE'],
  lookBehind: ['Look back in vehicle', 'KeyC'],
  vehicle: ['Enter / exit vehicle', 'KeyF'], jobs: ['Jobs board', 'KeyM'],
  accept: ['Accept job', 'KeyJ'], survey: ['Survey view', 'KeyV'],
  time: ['Advance time', 'KeyT'], weather: ['Cycle weather override (debug)', 'KeyY'],
} as const;
export type Action = keyof typeof actions;
export const actionNames = Object.keys(actions) as Action[];
export const qualityLevels = {
  low: { label: 'Low', cascades: 1, shadowSize: 1024, aoScale: 0, aoSamples: 0, reflections: 'off', npcCap: 30, textureCap: 512 },
  medium: { label: 'Medium', cascades: 2, shadowSize: 2048, aoScale: .5, aoSamples: 6, reflections: 'off', npcCap: 60, textureCap: 1024 },
  high: { label: 'High', cascades: 3, shadowSize: 2048, aoScale: .5, aoSamples: 9, reflections: 'wet', npcCap: 100, textureCap: 2048 },
  ultra: { label: 'Ultra', cascades: 3, shadowSize: 4096, aoScale: 1, aoSamples: 24, reflections: 'glossy', npcCap: 150, textureCap: 2048 },
} as const;
type Quality = keyof typeof qualityLevels;
export const graphicsEffects = {
  ao: 'Ambient occlusion', reflections: 'Screen-space reflections', fog: 'Height fog and sun haze',
  bloom: 'Bloom', tone: 'AgX tone mapping', grade: 'Color grading', aa: 'SMAA',
  blur: 'Motion blur', grain: 'Film grain', vignette: 'Vignette',
} as const;
export type GraphicsEffect = keyof typeof graphicsEffects;
export type EffectLevel = 'off' | 'low' | 'high';
export const effectNames = Object.keys(graphicsEffects) as GraphicsEffect[];
const effectLevel = (value: unknown): value is EffectLevel => value === 'off' || value === 'low' || value === 'high';
const defaults = (quality: Quality): Record<GraphicsEffect, EffectLevel> => ({
  ao: quality === 'low' ? 'off' : quality === 'ultra' ? 'high' : 'low',
  reflections: quality === 'ultra' ? 'high' : quality === 'high' ? 'low' : 'off',
  fog: 'low', bloom: quality === 'low' ? 'off' : 'low', tone: 'high', grade: 'high',
  aa: quality === 'low' ? 'off' : quality === 'ultra' ? 'high' : 'low',
  blur: quality === 'low' ? 'off' : 'low', grain: 'low', vignette: 'low',
});
const storageKey = 'dade-city-settings';
const validKey = (code: unknown): code is string => typeof code === 'string'
  && /^(Key[A-Z]|Digit[0-9]|Arrow(Up|Down|Left|Right)|Shift(Left|Right)|Space)$/.test(code);
export const keyLabel = (code: string) => code.replace(/^Key|^Digit|^Arrow/, '').replace(/^Shift(Left|Right)$/, 'Shift');
const defaultKeys = () => Object.fromEntries(actionNames.map(action => [action, actions[action][1]])) as Record<Action, string>;

export class Settings {
  quality: Quality = 'high';
  effects: Partial<Record<GraphicsEffect, EffectLevel>> = {};
  audio = true;
  ambience = true;
  weatherEffects = true;
  keys = defaultKeys();

  resetKeys() { this.keys = defaultKeys(); }

  selectQuality(quality: Quality) {
    this.quality = quality;
    this.effects = {};
  }

  effect(effect: GraphicsEffect): EffectLevel {
    return this.effects[effect] ?? defaults(this.quality)[effect];
  }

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
      if (saved.quality === 'performance') this.quality = 'low';
      else if (saved.quality === 'balanced') this.quality = 'medium';
      else if (Object.hasOwn(qualityLevels, saved.quality)) this.quality = saved.quality;
      for (const effect of effectNames) {
        const level: unknown = saved.effects?.[effect];
        if (effectLevel(level)) this.effects[effect] = level;
      }
      if (typeof saved.audio === 'boolean') this.audio = saved.audio;
      if (typeof saved.ambience === 'boolean') this.ambience = saved.ambience;
      if (typeof saved.weatherEffects === 'boolean') this.weatherEffects = saved.weatherEffects;
      for (const action of actionNames) this.bind(action, saved.keys?.[action]);
    } catch {}
  }

  load() { try { this.restore(localStorage.getItem(storageKey)); } catch {} }
  save() { try { localStorage.setItem(storageKey, JSON.stringify(this)); } catch {} }
}
