const memory = new Map();
const unsaved = new Set();

export function get(key, fallback) {
  if (unsaved.has(key)) return memory.get(key);
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return memory.get(key) ?? fallback;
  }
}

export function put(key, value) {
  memory.set(key, value);
  try {
    localStorage.setItem(key, JSON.stringify(value));
    unsaved.delete(key);
    return true;
  } catch {
    unsaved.add(key);
    return false;
  }
}

export const THEMES = {light: "日间", dark: "暗黑", sepia: "护眼"};
const colors = {light: "#ffffff", dark: "#161b22", sepia: "#fbf6e9"};
export const themeModes = Object.keys(THEMES);
export const fontSize = value => Math.round(Math.max(13, Math.min(20, Number(value) || 16)));

export function preferences() {
  return {
    theme: get("fgl_theme", "light"),
    fs: fontSize(get("fgl_fs", 16)),
    wrap: get("fgl_wrap", false),
  };
}

export function applyPreferences(prefs = preferences()) {
  const theme = themeModes.includes(prefs.theme) ? prefs.theme : "light";
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.dataset.wrap = prefs.wrap ? "on" : "off";
  root.style.setProperty("--fs", fontSize(prefs.fs) + "px");
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", colors[theme]);
  return {...prefs, theme};
}

export function setPreferences(changes) {
  const prefs = {...preferences(), ...changes};
  put("fgl_theme", themeModes.includes(prefs.theme) ? prefs.theme : "light");
  put("fgl_fs", fontSize(prefs.fs));
  put("fgl_wrap", Boolean(prefs.wrap));
  return applyPreferences();
}

export function favorites() {
  const data = get("fgl_favorites", []);
  return Array.isArray(data) ? data : [];
}

export function toggleFavorite(entry) {
  const existing = favorites();
  const active = !existing.some(item => item.href === entry.href);
  const saved = put("fgl_favorites", active
    ? [{...entry, savedAt: new Date().toISOString()}, ...existing]
    : existing.filter(item => item.href !== entry.href));
  return {active, saved};
}

export function elText(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"}[char]));
}
