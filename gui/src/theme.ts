// Aparência: esquema de cores e o jeito da lista de hosts, guardados no localStorage.
// As cores de cada tema ficam no styles.css ([data-theme="..."] no <html>).

export type ThemeId = "graphite" | "ocean" | "purple" | "forest" | "wine";
export type HostLayout = "groups" | "flat";
/** Preferência de modo: claro, escuro ou o do sistema (prefers-color-scheme). */
export type ModePref = "light" | "dark" | "system";
export type Mode = "light" | "dark";

/** Cores de destaque na ordem do seletor; as cores em si ficam no styles.css (uma por modo).
 *  `graphite` é o verde-azulado padrão (o id antigo fica para não perder a escolha salva). */
export const THEMES: { id: ThemeId }[] = [
  { id: "graphite" },
  { id: "ocean" },
  { id: "purple" },
  { id: "forest" },
  { id: "wine" },
];
export const MODES: ModePref[] = ["light", "dark", "system"];

const THEME_KEY = "sshdeck.theme";
const LAYOUT_KEY = "sshdeck.layout";
const MODE_KEY = "sshdeck.mode";

export function loadTheme(): ThemeId {
  const saved = localStorage.getItem(THEME_KEY);
  return THEMES.some((x) => x.id === saved) ? (saved as ThemeId) : "graphite";
}

export function loadMode(): ModePref {
  const saved = localStorage.getItem(MODE_KEY);
  return saved === "light" || saved === "dark" || saved === "system" ? saved : "system";
}

export function loadLayout(): HostLayout {
  return localStorage.getItem(LAYOUT_KEY) === "flat" ? "flat" : "groups";
}

export function saveLayout(layout: HostLayout) {
  localStorage.setItem(LAYOUT_KEY, layout);
}

const systemDark = () => window.matchMedia("(prefers-color-scheme: dark)");
export const resolveMode = (pref: ModePref): Mode =>
  pref === "system" ? (systemDark().matches ? "dark" : "light") : pref;

/** Liga por 300 ms a classe que faz as cores (só elas) transitarem na troca de tema/modo. */
let fadeTimer = 0;
function crossfade() {
  const root = document.documentElement;
  root.classList.add("theming");
  window.clearTimeout(fadeTimer);
  fadeTimer = window.setTimeout(() => root.classList.remove("theming"), 300);
}

/** Troca as cores da janela; o terminal escuta o evento para trocar as dele. */
export function applyTheme(id: ThemeId, save = true) {
  crossfade();
  document.documentElement.dataset.theme = id;
  if (save) localStorage.setItem(THEME_KEY, id);
  window.dispatchEvent(new Event("sshdeck-theme"));
}

/** Claro/escuro (ou o do sistema): vale na hora, via data-mode no <html>. */
export function applyMode(pref: ModePref, save = true) {
  crossfade();
  document.documentElement.dataset.mode = resolveMode(pref);
  if (save) localStorage.setItem(MODE_KEY, pref);
  window.dispatchEvent(new Event("sshdeck-theme"));
}

/** Com "Sistema", acompanha a troca do tema do sistema operacional. */
export function watchSystemMode() {
  systemDark().addEventListener("change", () => {
    if (loadMode() === "system") applyMode("system", false);
  });
}

const cssVar = (name: string) =>
  getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** Cores do xterm para o tema atual: fundo/texto/cursor do tema; ANSI Breeze no escuro e uma
 *  versão mais escura (legível no papel) no claro. */
export function termTheme() {
  const light = document.documentElement.dataset.mode === "light";
  const bg = cssVar("--bg") || "#17181b";
  const fg = cssVar("--term-fg") || "#e8e6e1";
  const accent = cssVar("--accent") || "#1abc9c";
  const ansi = light
    ? {
        black: "#1d2026", red: "#b3362f", green: "#2f7d5b", yellow: "#8a6212", blue: "#3b63b8",
        magenta: "#8e44ad", cyan: "#0f766e", white: "#8d9099",
        brightBlack: "#6b6f78", brightRed: "#d0453c", brightGreen: "#3a9468", brightYellow: "#a8741a",
        brightBlue: "#4a73cc", brightMagenta: "#a259c4", brightCyan: "#14958a", brightWhite: "#1d2026",
      }
    : {
        black: cssVar("--bg-hover") || "#2b2d31", red: "#ed1515", green: "#11d116", yellow: "#f67400",
        blue: "#1d99f3", magenta: "#9b59b6", cyan: "#1abc9c", white: "#fcfcfc",
        brightBlack: "#7f8c8d", brightRed: "#c0392b", brightGreen: "#1cdc9a", brightYellow: "#fdbc4b",
        brightBlue: "#3daee9", brightMagenta: "#8e44ad", brightCyan: "#16a085", brightWhite: "#ffffff",
      };
  return {
    background: bg,
    foreground: fg,
    cursor: accent,
    cursorAccent: bg,
    selectionBackground: `${accent}${light ? "33" : "55"}`,
    ...ansi,
  };
}
