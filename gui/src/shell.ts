// Texto digitado no shell do servidor (terminal da sessão de arquivos) e preferências do git.

/**
 * Aspas para o shell do servidor (sh, bash, zsh, fish). Nomes simples ficam como estão;
 * o resto vai entre aspas simples, com `'` virando `'\''`. Devolve `null` para nomes com
 * caracteres de controle (quebra de linha, ESC...): digitar isso executaria outra coisa.
 */
export function shq(s: string): string | null {
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(s)) return null;
  if (s !== "" && /^[A-Za-z0-9_./@%+=:,][A-Za-z0-9_./@%+=:,-]*$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/**
 * Pasta informada pelo shell via OSC 7 (`file://host/pasta`, com %XX). `null` se não for um
 * caminho absoluto utilizável (outro esquema, caracteres de controle).
 */
export function parseOsc7(data: string): string | null {
  const m = /^file:\/\/[^/]*(\/.*)$/.exec(data.trim());
  if (!m) return null;
  let path = m[1];
  try {
    path = decodeURIComponent(path);
  } catch {
    /* % solto: usa o texto como veio */
  }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(path)) return null;
  return path.length > 1 ? path.replace(/\/+$/, "") : path;
}

const GIT_KEY = "sshdeck.git";
/** git na sessão de arquivos: ligado por padrão (Aparência ou botão no painel remoto) */
export const gitEnabled = () => localStorage.getItem(GIT_KEY) !== "off";
export function setGitEnabled(on: boolean) {
  localStorage.setItem(GIT_KEY, on ? "on" : "off");
  window.dispatchEvent(new Event("sshdeck-git"));
}

/** Letra e cor da coluna Git a partir do código `XY` do `git status --porcelain`. */
export function gitLetter(code: string): { letter: string; tone: "mod" | "add" | "del" | "new" | "bad" } {
  if (code === "??") return { letter: "U", tone: "new" };
  const [x, y] = [code[0] ?? " ", code[1] ?? " "];
  if (x === "U" || y === "U" || code === "AA" || code === "DD") return { letter: "!", tone: "bad" };
  const l = y !== " " ? y : x;
  if (l === "A" || l === "R" || l === "C") return { letter: l, tone: "add" };
  if (l === "D") return { letter: "D", tone: "del" };
  return { letter: l === "T" ? "T" : "M", tone: "mod" };
}
