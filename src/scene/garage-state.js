// Original AF studio palettes and fictional graphic marks; no uploads, remote art or public names.
export const GARAGE_CATALOG = Object.freeze({
  paint: Object.freeze([
    { id: 'cobalt', label: 'Cobalt', color: '#257def' },
    { id: 'chalk', label: 'Chalk', color: '#dce4df' },
    { id: 'ember', label: 'Ember', color: '#d95232' },
    { id: 'petrol', label: 'Petrol', color: '#137b79' },
    { id: 'night', label: 'Night', color: '#263447' },
  ].map(Object.freeze)),
  livery: Object.freeze([
    { id: 'works', label: 'Works', detail: 'Twin rails · AF chevron', accent: '#c7eff4' },
    { id: 'vector', label: 'Vector', detail: 'Diagonal signal · split tail', accent: '#e5f58a' },
    { id: 'orbit', label: 'Orbit', detail: 'Offset band · orbital mark', accent: '#ffc29d' },
  ].map(Object.freeze)),
  number: Object.freeze(['07', '12', '24', '38', '56', '88'].map(id => Object.freeze({ id, label: id }))),
  rims: Object.freeze([
    { id: 'alloy', label: 'Silver six', detail: 'Forged six-spoke', color: '#b2bdc7' },
    { id: 'bronze', label: 'Bronze six', detail: 'Satin six-spoke', color: '#b98a51' },
    { id: 'aero', label: 'Aero disc', detail: 'Graphite disc', color: '#475360' },
  ].map(Object.freeze)),
});
export const GARAGE_STORAGE_KEY = 'apex-feint.garage.v1';
export const DEFAULT_GARAGE_LOOK = Object.freeze({ version: 1, paint: 'cobalt', livery: 'works', number: '07', rims: 'alloy' });

export function validateGarageLook(value) {
  if (!value || Array.isArray(value) || typeof value !== 'object' || value.version !== 1) return null;
  if (Object.keys(value).length !== 5 || Object.keys(value).some(key => !['version', ...Object.keys(GARAGE_CATALOG)].includes(key))) return null;
  const look = { version: 1 };
  for (const [key, choices] of Object.entries(GARAGE_CATALOG)) {
    if (!choices.some(choice => choice.id === value[key])) return null;
    look[key] = value[key];
  }
  return look;
}

// Storage is accessed inside try: merely reading window.localStorage can throw.
export function readGarageLook(storage) {
  try {
    const source = storage === undefined ? globalThis.localStorage : storage;
    const raw = source?.getItem(GARAGE_STORAGE_KEY);
    if (typeof raw !== 'string' || raw.length > 512) return { ...DEFAULT_GARAGE_LOOK };
    return validateGarageLook(JSON.parse(raw)) || { ...DEFAULT_GARAGE_LOOK };
  } catch { return { ...DEFAULT_GARAGE_LOOK }; }
}

export function saveGarageLook(value, storage) {
  const look = validateGarageLook(value);
  if (!look) return false;
  try {
    const source = storage === undefined ? globalThis.localStorage : storage;
    if (!source) return false;
    source.setItem(GARAGE_STORAGE_KEY, JSON.stringify(look));
    return source.getItem(GARAGE_STORAGE_KEY) === JSON.stringify(look);
  } catch { return false; }
}
