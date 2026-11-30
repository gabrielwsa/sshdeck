// Aparência: esquema de cores e o jeito da lista de hosts, guardados no localStorage.
// As cores de cada tema ficam no styles.css ([data-theme="..."] no <html>).

export type ThemeId = "graphite" | "ocean" | "purple" | "forest" | "wine";
export type HostLayout = "groups" | "flat";

/** Temas na ordem do seletor; `preview` são as cores da amostra (lateral, fundo, destaque, tipos). */
export const THEMES: { id: ThemeId; preview: { side: string; bg: string; elev: string; accent: string; dots: string[] } }[] = [
  {
    id: "graphite",
    preview: { side: "#17181a", bg: "#1e1f22", elev: "#2a2c31", accent: "#1abc9c", dots: ["#3ecf6e", "#4aa8e8", "#e5b44a", "#b48ef0"] },
  },
  {
    id: "ocean",
    preview: { side: "#0a1322", bg: "#0f1b2e", elev: "#182841", accent: "#22c7e8", dots: ["#3ddc97", "#5b9cff", "#f2c14e", "#b69cff"] },
  },
  {
    id: "purple",
    preview: { side: "#1f2029", bg: "#282a36", elev: "#353849", accent: "#bd93f9", dots: ["#50fa7b", "#8be9fd", "#f1fa8c", "#ff79c6"] },
  },
  {
    id: "forest",
    preview: { side: "#111a14", bg: "#17221b", elev: "#22312a", accent: "#a6d94c", dots: ["#5fd38d", "#5cb8e6", "#f0b43c", "#c79bf2"] },
  },
  {
    id: "wine",
    preview: { side: "#1b0e13", bg: "#241319", elev: "#331c25", accent: "#f2839f", dots: ["#7bd88f", "#7fb4f0", "#e9c35b", "#c9a0f5"] },
  },
];

const THEME_KEY = "sshdeck.theme";
const LAYOUT_KEY = "sshdeck.layout";

export function loadTheme(): ThemeId {
  const saved = localStorage.getItem(THEME_KEY);
  return THEMES.some((x) => x.id === saved) ? (saved as ThemeId) : "graphite";
}

export function loadLayout(): HostLayout {
  return localStorage.getItem(LAYOUT_KEY) === "flat" ? "flat" : "groups";
}

export function saveLayout(layout: HostLayout) {
  localStorage.setItem(LAYOUT_KEY, layout);
}

/** Troca as cores da janela; o terminal escuta o evento para trocar as dele. */
export function applyTheme(id: ThemeId, save = true) {
  document.documentElement.dataset.theme = id;
  if (save) localStorage.setItem(THEME_KEY, id);
  window.dispatchEvent(new Event("sshdeck-theme"));
}

const cssVar = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Cores do xterm para o tema atual: fundo/texto/cursor do tema, ANSI do esquema Breeze. */
export function termTheme() {
  const bg = cssVar("--bg") || "#1e1f22";
  const fg = cssVar("--term-fg") || "#fcfcfc";
  const accent = cssVar("--accent") || "#1abc9c";
  return {
    background: bg,
    foreground: fg,
    cursor: accent,
    cursorAccent: bg,
    selectionBackground: `${accent}55`,
    black: cssVar("--bg-hover") || "#2b2d31",
    red: "#ed1515",
    green: "#11d116",
    yellow: "#f67400",
    blue: "#1d99f3",
    magenta: "#9b59b6",
    cyan: "#1abc9c",
    white: "#fcfcfc",
    brightBlack: "#7f8c8d",
    brightRed: "#c0392b",
    brightGreen: "#1cdc9a",
    brightYellow: "#fdbc4b",
    brightBlue: "#3daee9",
    brightMagenta: "#8e44ad",
    brightCyan: "#16a085",
    brightWhite: "#ffffff",
  };
}
