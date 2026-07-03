// Light/dark theme controller. Pure decision logic (resolveTheme) is exported
// for unit tests; everything DOM-touching degrades to light theme on error.

export function resolveTheme(stored, systemPrefersDark) {
  if (stored === "light" || stored === "dark") return stored;
  return systemPrefersDark ? "dark" : "light";
}

const THEME_KEY = "aycfTheme";
let media = null;

function readStored() {
  try {
    return localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

function systemPrefersDark() {
  try {
    media = media || window.matchMedia("(prefers-color-scheme: dark)");
    return media.matches;
  } catch {
    return false;
  }
}

function applyTheme(theme) {
  try {
    document.documentElement.dataset.theme = theme;
    const btn = document.getElementById("theme-toggle");
    if (btn) {
      btn.textContent = theme === "dark" ? "☀️" : "🌙";
      btn.title = theme === "dark" ? "Switch to light theme" : "Switch to dark theme";
    }
  } catch (error) {
    console.warn("AYCF theme:", error);
  }
}

export function toggleTheme() {
  try {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    applyTheme(next);
    localStorage.setItem(THEME_KEY, next);
  } catch (error) {
    console.warn("AYCF theme:", error);
  }
}

export function initTheme() {
  try {
    let devOverride = null;
    try {
      devOverride = new URLSearchParams(location.search).get("theme");
    } catch {
      // location unavailable — ignore
    }
    const initial =
      devOverride === "dark" || devOverride === "light"
        ? devOverride
        : resolveTheme(readStored(), systemPrefersDark());
    applyTheme(initial);

    // Follow live OS changes only while the user has no explicit override.
    try {
      media = media || window.matchMedia("(prefers-color-scheme: dark)");
      media.addEventListener("change", (e) => {
        if (!readStored()) applyTheme(e.matches ? "dark" : "light");
      });
    } catch {
      // matchMedia unsupported — static theme is fine
    }

    const btn = document.getElementById("theme-toggle");
    if (btn) btn.addEventListener("click", toggleTheme);
  } catch (error) {
    console.warn("AYCF theme:", error);
    applyTheme("light");
  }
}
