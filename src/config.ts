export const presets=['rift','genesis','ridges','shifting','deep'] as const;
export type Preset=typeof presets[number];
export const presetNames={rift:'The Rift',genesis:'First Genesis',ridges:'Twin Ridges',
  shifting:'Shifting Plumes',deep:'Deep History'};

export const lenses = ['optical','thermal','trophic','clades','migration'] as const;
export type Lens = typeof lenses[number];
export const lensNames = ['Optical ROV','Thermal IR','Chemo / Trophic','Clades','Migration'];
export const viewpoints = ['overview', 'mid-ridge', 'closeup-rov'] as const;
export type Viewpoint = typeof viewpoints[number];
// Bound untrusted replay work. Versioned links use a cancellable worker.
export const MAX_VIEW_TICK=1_200_000;

export function readConfig(search: string) {
  const q = new URLSearchParams(search);
  function choice<T extends string>(name: string, options: readonly T[]): T {
    const value = q.get(name);
    return options.find(item => item === value) ?? options[0];
  }
  function integer(name: string, fallback: number, max: number) {
    const s = q.get(name);
    return s && /^\d+$/.test(s) && +s <= max ? +s : fallback;
  }
  return {
    preset: choice('preset', presets),
    seed: integer('seed', 42, 0xffffffff), ticks: integer('ticks', 0, q.get('view')==='1' ? MAX_VIEW_TICK : 36_000),
    paused: q.has('ticks') || q.has('paused'), lens: choice('lens', lenses),
    cam: choice('cam', viewpoints),
  };
}
