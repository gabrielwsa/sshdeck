import type { ReactNode } from "react";
import type { FileProto, Host, TransferView } from "./api";
import { t } from "./i18n";
import { TransferMenu } from "./TransferMenu";
import {
  ICON,
  KEY_ICON,
  KIND_ICON,
  KIND_LABEL,
  agoShort,
  elapsed,
  fileProto,
  kernelText,
  shortDatetime,
} from "./ui";

/** O que dá para fazer com um host (cards do detalhe e ações da paleta Ctrl+K). */
export type CapId = "connect" | "files" | "rsync" | "copy" | "copyid" | "collect" | "typepw" | "smb";
export type Cap = {
  id: CapId;
  icon: string;
  title: string;
  desc: string;
  key?: string;
  primary?: boolean;
  disabled?: boolean;
  busy?: boolean;
  /** cor do ícone (variável CSS) */
  color: string;
};

export type CapCtx = {
  /** true = conectado, false = conectando, undefined = sem sessão */
  connection?: boolean;
  /** segundos desde que a sessão abriu */
  since?: number;
  collecting?: boolean;
  transfer?: TransferView;
};

/** Todas as ações do tipo do host, na ordem dos cards; a primeira é a principal. */
export function capabilities(h: Host, ctx: CapCtx): Cap[] {
  const connected = ctx.connection !== undefined;
  const pw = h.hasPassword;
  const copy: Cap = {
    id: "copy",
    icon: ICON.copy,
    title: t("gui.copy_pw"),
    desc: !pw ? t("gui.no_password") : h.kind === "ssh" ? t("cap.copy_d") : t("cap.copy_d_other"),
    key: "c",
    disabled: !pw,
    color: "var(--green)",
  };
  const open = (icon: string, title: string, desc: string): Cap => ({
    id: "connect",
    icon,
    title: connected ? t("cap.goto") : title,
    desc:
      ctx.connection === false
        ? t("info.connecting")
        : connected && ctx.since !== undefined
          ? t("gui.connected_for", { t: elapsed(ctx.since) })
          : desc,
    key: "Enter",
    primary: true,
    color: "var(--accent)",
  });
  const proto = fileProto(h.kind);
  if (proto)
    return [
      open(ICON.folderOpen, t("cap.open_files"), t("cap.open_files_d", { proto: KIND_LABEL[h.kind] })),
      copy,
    ];
  if (h.kind === "rdp")
    return [
      open(ICON.rdp, t("cap.rdp"), t("cap.rdp_d")),
      { id: "smb", icon: ICON.folderOpen, title: t("cap.files"), desc: t("cap.smb_d"), key: "f", color: "var(--k-smb)" },
      copy,
      ...(ctx.connection === true && pw
        ? [{ id: "typepw", icon: ICON.keyboard, title: t("gui.type_pw"), desc: t("cap.typepw_d"), key: "Alt+P", color: "var(--cyan)" } as Cap]
        : []),
    ];
  const x = ctx.transfer;
  return [
    open(ICON.ssh, t("cap.terminal"), t("cap.terminal_d")),
    { id: "files", icon: ICON.folderOpen, title: t("cap.files"), desc: t("cap.files_d"), key: "f", color: "var(--k-sftp)" },
    {
      id: "rsync",
      icon: ICON.transfer,
      title: t("cap.rsync"),
      desc: x ? (x.bytes ? `${x.percent}% · ${x.rate}` : t("ui.transfer_preparing")) : t("cap.rsync_d"),
      key: "r",
      busy: !!x,
      color: "var(--yellow)",
    },
    copy,
    { id: "copyid", icon: ICON.key, title: t("cap.copyid"), desc: "ssh-copy-id", key: "K", color: "var(--purple)" },
    {
      id: "collect",
      icon: ctx.collecting ? ICON.spinner : ICON.refresh,
      title: t("cap.collect"),
      desc: ctx.collecting ? t("gui.collecting") : t("cap.collect_d"),
      key: "U",
      busy: ctx.collecting,
      disabled: ctx.collecting,
      color: "var(--blue)",
    },
  ];
}

/** `connection`: true = conectado (verde), false = conectando (amarelo), undefined = nada. */
export function KindBadge({ h, connection, size }: { h: Host; connection?: boolean; size?: "big" | "small" }) {
  return (
    <span className={`badge-icon k-${h.kind}${size ? ` ${size}` : ""}`}>
      {KIND_ICON[h.kind]}
      {connection !== undefined && <span className={`dot${connection ? "" : " wait"}`} />}
    </span>
  );
}

export type Row = [string, ReactNode, boolean?];

export function KV({ rows }: { rows: Row[] }) {
  return (
    <div className="kv">
      {rows.map(([k, v, plain]) => (
        <div key={k} style={{ display: "contents" }}>
          <span className="k">{k}</span>
          <span className={`v${plain ? " plain" : ""}`}>{v}</span>
        </div>
      ))}
    </div>
  );
}

const faint = (text: string) => <span className="faint">{text}</span>;

export function accessRows(h: Host): Row[] {
  const rows: Row[] = [
    [t("info.user"), h.user || faint("-")],
    [t("info.host"), h.hostname],
    [t("info.port"), String(h.port)],
  ];
  if (h.kind === "ssh" || h.kind === "sftp")
    rows.push([t("info.key"), h.identityFile || faint(t("info.key_default"))]);
  if ((h.kind === "rdp" || h.kind === "smb") && h.domain) rows.push([t("field.domain"), h.domain]);
  if (h.kind === "rdp") {
    rows.push([t("info.resolution"), h.resolution || faint(t("gui.res_default"))]);
    if (h.gateway) rows.push([t("field.gateway"), h.gateway]);
  }
  rows.push([
    t("info.password"),
    h.hasPassword ? (
      <span className="green">
        <span className="nf ico">{KEY_ICON}</span>
        {t("gui.password_saved")}
      </span>
    ) : (
      faint(t("gui.no_password"))
    ),
  ]);
  return rows;
}

/** O bloco que o sshdeck gera para o host no ~/.ssh/sshdeck.conf (palavras-chave coloridas). */
function SshConfig({ h }: { h: Host }) {
  const lines: [string, string, boolean][] = [["Host", h.alias, false], ["HostName", h.hostname, true]];
  if (h.user) lines.push(["User", h.user, true]);
  lines.push(["Port", String(h.port), true]);
  if (h.identityFile) lines.push(["IdentityFile", h.identityFile, true]);
  return (
    <pre className="code">
      {lines.map(([k, v, indent]) => (
        <div key={k}>
          {indent && "    "}
          <b>{k}</b> {v}
        </div>
      ))}
    </pre>
  );
}

function Card({ icon, title, extra, children }: { icon: string; title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <div className="card-label">
        <span className="nf">{icon}</span>
        {title}
        {extra}
      </div>
      {children}
    </section>
  );
}

function memText(kb: number) {
  return `${(kb / 1024 / 1024).toFixed(1)} GB`;
}

export function ServerCard({ h, collecting, onCollect }: { h: Host; collecting: boolean; onCollect: () => void }) {
  const i = h.sysinfo;
  return (
    <Card
      icon={ICON.server}
      title={t("gui.server")}
      extra={
        i && (
          <button className="icon-btn tiny" title={`${t("gui.collect")} (Shift+U)`} disabled={collecting} onClick={onCollect}>
            <span className={collecting ? "spin" : ""}>{collecting ? ICON.spinner : ICON.refresh}</span>
          </button>
        )
      }
    >
      {i ? (
        <>
          <div className="srv-os">{i.os || "-"}</div>
          <div className="srv-sub mono">{[i.hostname, kernelText(i)].filter(Boolean).join(" · ")}</div>
          <div className="stat">
            <span>{t("cap.cpu")}</span>
            <b>{i.cpus != null ? t("cap.cores", { n: i.cpus }) : "-"}</b>
          </div>
          <div className="stat">
            <span>{t("cap.memory")}</span>
            <b>{i.mem_kb != null ? memText(i.mem_kb) : "-"}</b>
          </div>
          <div className="srv-when mono">
            {t("info.collected")} {shortDatetime(i.collected)}
          </div>
        </>
      ) : (
        <div className="empty-section">
          {collecting ? t("gui.collecting") : t("gui.not_collected")}
          {!collecting && (
            <button className="btn small" title="Shift+U" onClick={onCollect}>
              <span className="nf">{ICON.refresh}</span> {t("gui.collect_yes")}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}

function Timeline({ rows }: { rows: [string, string, string | null][] }) {
  return (
    <div className="timeline">
      {rows.map(([icon, label, when]) => (
        <div key={label}>
          <span className="nf">{icon}</span>
          {label}
          <em>{when ?? t("info.never")}</em>
        </div>
      ))}
    </div>
  );
}

const date = (secs: number) => new Date(secs * 1000).toLocaleDateString(undefined, { day: "2-digit", month: "2-digit", year: "numeric" });

export function HostDetail({
  h,
  ctx,
  xferMenu,
  onXferMenu,
  onPickFiles,
  onCap,
  onEdit,
  onDelete,
  onDisconnect,
}: {
  h: Host;
  ctx: CapCtx;
  xferMenu: boolean;
  onXferMenu: (open: boolean) => void;
  onPickFiles: (c: FileProto) => void;
  onCap: (id: CapId) => void;
  onEdit: () => void;
  onDelete: () => void;
  onDisconnect: () => void;
}) {
  const caps = capabilities(h, ctx);
  const ssh = h.kind === "ssh";
  const connection = ctx.connection;
  const capCard = (c: Cap, onClick: () => void, on = false) => (
    <button
      key={c.id}
      className={`cap${c.primary ? " main" : ""}${on ? " on" : ""}`}
      style={{ "--c": c.color } as React.CSSProperties}
      disabled={c.disabled}
      title={c.key ? `${c.title} (${c.key})` : c.title}
      onClick={onClick}
    >
      <span className="ci">
        <span className={c.busy && c.id === "collect" ? "spin" : ""}>{c.icon}</span>
      </span>
      <b>{c.title}</b>
      <span className="cd">{c.desc}</span>
      {c.key && <kbd>{c.key}</kbd>}
    </button>
  );
  const activity: [string, string, string | null][] = [];
  if (connection !== undefined && ctx.since !== undefined)
    activity.push([KIND_ICON[h.kind], t("act.session_open"), elapsed(ctx.since)]);
  activity.push([ICON.signIn, t("act.last_used"), h.lastUsed ? agoShort(h.lastUsed) : null]);
  if (h.sysinfo) activity.push([ICON.refresh, t("act.collected"), shortDatetime(h.sysinfo.collected)]);
  if (h.updated) activity.push([ICON.edit, t("act.updated"), date(h.updated)]);
  if (h.created) activity.push([ICON.plus, t("act.created"), date(h.created)]);
  return (
    <div className="detail">
      <div className="detail-grid">
        <div className="detail-main">
          <div className={`hero k-${h.kind}`}>
            <span className="hero-av">{KIND_ICON[h.kind]}</span>
            <div className="hero-text">
              <h1>
                <span className="hero-name">{h.alias}</span>
                <span className="pill">{KIND_LABEL[h.kind]}</span>
              </h1>
              <div className="sub">
                <span className="mono">
                  {h.user ? `${h.user}@` : ""}
                  {h.hostname}:{h.port}
                </span>
                {connection === true && (
                  <span className="online">
                    <span className="dot" />
                    {t("cap.online")}
                  </span>
                )}
                {connection === false && (
                  <span className="online wait">
                    <span className="dot" />
                    {t("info.connecting")}
                  </span>
                )}
              </div>
            </div>
            <div className="hero-actions">
              {connection !== undefined && (
                <button className="btn ghost" title={`${t("gui.disconnect")} (x)`} onClick={onDisconnect}>
                  <span className="nf">{ICON.power}</span> {t("gui.disconnect")}
                </button>
              )}
              <button className="btn ghost" title={`${t("gui.edit")} (e)`} onClick={onEdit}>
                <span className="nf">{ICON.edit}</span> {t("gui.edit")}
              </button>
              <button className="btn wine square" title={`${t("gui.delete")} (d)`} onClick={onDelete}>
                <span className="nf">{ICON.trash}</span>
              </button>
            </div>
          </div>

          <div className="caps">
            {caps.map((c) =>
              c.id === "files" ? (
                <TransferMenu
                  key={c.id}
                  alias={h.alias}
                  open={xferMenu}
                  onClose={() => onXferMenu(false)}
                  onPick={onPickFiles}
                  trigger={capCard(c, () => onXferMenu(!xferMenu), xferMenu)}
                />
              ) : (
                capCard(c, () => onCap(c.id))
              ),
            )}
          </div>

          <div className="cards">
            <Card icon={ICON.key} title={t("gui.access")}>
              <KV rows={accessRows(h)} />
            </Card>
            {(ssh || h.kind === "sftp") && (
              <Card icon={ICON.code} title={t("gui.ssh_config")} extra={<span className="card-note mono">~/.ssh/sshdeck.conf</span>}>
                <SshConfig h={h} />
              </Card>
            )}
          </div>
        </div>

        <div className="detail-aside">
          {ssh && <ServerCard h={h} collecting={!!ctx.collecting} onCollect={() => onCap("collect")} />}
          <Card icon={ICON.clock} title={t("gui.activity")}>
            <Timeline rows={activity} />
          </Card>
          <Card icon={ICON.note} title={t("field.notes")}>
            {h.notes ? <div className="notes">{h.notes}</div> : <div className="faint">{t("gui.no_notes")}</div>}
          </Card>
        </div>
      </div>
    </div>
  );
}
