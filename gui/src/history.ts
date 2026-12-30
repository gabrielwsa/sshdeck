// Histórico de transferências (baixadas/enviadas), guardado no localStorage: sobrevive ao
// fechamento da aba de arquivos e à reinicialização do app. Só sai por "x" ou "Limpar histórico".
import { t } from "./i18n";

export type HistRec = {
  id: string;
  alias: string;
  name: string;
  /** pasta de destino (no envio, `alias:pasta`) */
  where: string;
  upload: boolean;
  size: string;
  state: "done" | "error" | "cancelled";
  error?: string;
  /** ms desde 1970 */
  finishedAt: number;
  rsync?: boolean;
  /** pasta local de um download (botão "abrir pasta") */
  localDir?: string;
};

const KEY = "sshdeck.transfer.history";
export const HISTORY_CAP = 300;

export function loadHistory(): HistRec[] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    if (!Array.isArray(v)) return [];
    return v
      .filter(
        (x): x is HistRec =>
          !!x && typeof x.id === "string" && typeof x.name === "string" && typeof x.finishedAt === "number",
      )
      .slice(0, HISTORY_CAP);
  } catch {
    return [];
  }
}

export function saveHistory(list: HistRec[]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(list.slice(0, HISTORY_CAP)));
  } catch {
    /* cota cheia: o histórico da sessão continua na memória */
  }
}

/** Novos registros na frente (mais recente primeiro), com o teto de 300. */
export const pushHistory = (list: HistRec[], recs: HistRec[]) => [...recs, ...list].slice(0, HISTORY_CAP);

const pad = (n: number) => String(n).padStart(2, "0");

/** "hoje 10:42", "ontem 18:03", "23/12 09:15" */
export function whenLabel(ms: number, now = Date.now()) {
  const d = new Date(ms);
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(new Date(now)) - day(d)) / 86400000);
  if (diff === 0) return `${t("queue.today")} ${hm}`;
  if (diff === 1) return `${t("queue.yesterday")} ${hm}`;
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${hm}`;
}
