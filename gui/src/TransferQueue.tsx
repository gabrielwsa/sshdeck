import { t } from "./i18n";
import { ICON } from "./ui";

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

/** Painel de baixo com as transferências (rail "Transferências", tecla t). */
export function TransferQueue({
  items,
  onCancel,
  onDismiss,
  onClear,
  onClose,
}: {
  items: QueueItem[];
  onCancel: (it: QueueItem) => void;
  onDismiss: (it: QueueItem) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const active = items.filter((x) => x.state === "run").length;
  const finished = items.length - active;
  return (
    <section className="queue" aria-label={t("gui.transfers")}>
      <div className="qh">
        <span className="label">{t("gui.transfers")}</span>
        {active > 0 && <span className="pill">{t("queue.active", { n: active })}</span>}
        <span className="spacer" />
        {finished > 0 && (
          <button className="link-btn" onClick={onClear}>
            {t("queue.clear")}
          </button>
        )}
        <button className="icon-btn tiny" title={`${t("gui.close")} (t)`} onClick={onClose}>
          {ICON.close}
        </button>
      </div>
      <div className="qlist">
        {items.length === 0 && <div className="qempty faint">{t("queue.empty")}</div>}
        {items.map((x) => {
          const icon =
            x.state === "done"
              ? ICON.checkCircle
              : x.state === "error"
                ? ICON.warnCircle
                : x.state === "cancelled"
                  ? ICON.close
                  : x.upload
                    ? ICON.upload
                    : ICON.download;
          return (
            <div key={x.key} className={`qrow ${x.state}${x.rsync ? " rsync" : ""}`}>
              <span className="nf qi">{icon}</span>
              <span className="qname" title={`${x.name} ${x.arrow ? "→ " : "· "}${x.where}`}>
                {x.name}
                <span className="faint">
                  {" "}
                  {x.arrow ? "→" : "·"} {x.where}
                </span>
              </span>
              <span className={`bar${x.percent === null && x.state === "run" ? " indet" : ""}`}>
                <i style={{ width: `${x.state === "done" ? 100 : (x.percent ?? 0)}%` }} />
              </span>
              <span className="m">{x.size}</span>
              <span className="m" title={x.error}>
                {x.state === "run"
                  ? x.rate
                  : x.state === "done"
                    ? t("queue.done")
                    : x.state === "cancelled"
                      ? t("files.cancelled")
                      : x.error}
              </span>
              <button
                className="icon-btn tiny"
                title={x.state === "run" ? t("gui.cancel") : t("gui.close")}
                onClick={() => (x.state === "run" ? onCancel(x) : onDismiss(x))}
              >
                {ICON.close}
              </button>
            </div>
          );
        })}
      </div>
    </section>
  );
}
