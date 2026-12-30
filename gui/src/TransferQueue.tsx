import { t } from "./i18n";
import { ICON } from "./ui";
import { type HistRec, whenLabel } from "./history";

/** Uma linha da fila: rsync (vem do tick) ou cópia de uma aba de arquivos. */
export type QueueItem = {
  key: string;
  upload: boolean;
  name: string;
  /** destino ou origem, em cinza depois do nome */
  where: string;
  /** null = sem total ainda (barra indeterminada) */
  percent: number | null;
  size: string;
  rate: string;
  state: "run" | "done" | "error" | "cancelled";
  error?: string;
  rsync?: boolean;
  /** "→ destino" (cópias de arquivos); no rsync, `where` é só a direção */
  arrow?: boolean;
  /** id da cópia no Rust (cancelar) */
  jobId?: number;
};

/** Painel de baixo com as transferências (barra de baixo, tecla t): em andamento e histórico. */
export function TransferQueue({
  items,
  history,
  onCancel,
  onDismiss,
  onClear,
  onOpenFolder,
  onClose,
}: {
  items: QueueItem[];
  history: HistRec[];
  onCancel: (it: QueueItem) => void;
  onDismiss: (it: HistRec) => void;
  onClear: () => void;
  onOpenFolder: (it: HistRec) => void;
  onClose: () => void;
}) {
  const stateIcon = (state: QueueItem["state"], upload: boolean) =>
    state === "done"
      ? ICON.checkCircle
      : state === "error"
        ? ICON.warnCircle
        : state === "cancelled"
          ? ICON.close
          : upload
            ? ICON.upload
            : ICON.download;
  return (
    <section className="queue" aria-label={t("gui.transfers")}>
      <div className="qh">
        <span className="label">{t("gui.transfers")}</span>
        {items.length > 0 && <span className="pill">{t("queue.active", { n: items.length })}</span>}
        <span className="spacer" />
        {history.length > 0 && (
          <button className="link-btn" onClick={onClear}>
            {t("queue.clear")}
          </button>
        )}
        <button className="icon-btn tiny" title={`${t("gui.close")} (t)`} onClick={onClose}>
          {ICON.close}
        </button>
      </div>
      <div className="qlist">
        {items.length === 0 && history.length === 0 && <div className="qempty faint">{t("queue.empty")}</div>}
        {items.length > 0 && <div className="qsec">{t("queue.running")}</div>}
        {items.map((x) => (
          <div key={x.key} className={`qrow run${x.rsync ? " rsync" : ""}`}>
            <span className="nf qi">{stateIcon(x.state, x.upload)}</span>
            <span className="qname" title={`${x.name} ${x.arrow ? "→ " : "· "}${x.where}`}>
              {x.name}
              <span className="faint">
                {" "}
                {x.arrow ? "→" : "·"} {x.where}
              </span>
            </span>
            <span className={`bar${x.percent === null ? " indet" : ""}`}>
              <i style={{ width: `${x.percent ?? 0}%` }} />
            </span>
            <span className="m">{x.size}</span>
            <span className="m">{x.rate}</span>
            <span className="qbtns">
              <button className="icon-btn tiny" title={t("gui.cancel")} onClick={() => onCancel(x)}>
                {ICON.close}
              </button>
            </span>
          </div>
        ))}
        {history.length > 0 && <div className="qsec">{t("queue.history")}</div>}
        {history.map((r) => (
          <div key={r.id} className={`qrow hist ${r.state}${r.rsync ? " rsync" : ""}`}>
            <span className="nf qi">{stateIcon(r.state, r.upload)}</span>
            <span className="qname" title={`${r.name} → ${r.where}`}>
              {r.name}
              <span className="faint"> → {r.where}</span>
            </span>
            <span className="m qwhen">{whenLabel(r.finishedAt)}</span>
            <span className="m">{r.size}</span>
            <span className="m" title={r.error}>
              {r.state === "done" ? t("queue.done") : r.state === "cancelled" ? t("files.cancelled") : r.error}
            </span>
            <span className="qbtns">
              {r.localDir && r.state === "done" && (
                <button className="icon-btn tiny" title={t("queue.open_folder")} onClick={() => onOpenFolder(r)}>
                  {ICON.folderOpen}
                </button>
              )}
              <button className="icon-btn tiny" title={t("gui.close")} onClick={() => onDismiss(r)}>
                {ICON.close}
              </button>
            </span>
          </div>
        ))}
      </div>
    </section>
  );
}
