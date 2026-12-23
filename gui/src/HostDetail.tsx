import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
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

const date = (secs: number) => new Date(secs * 1000).toLocaleDateString(undefined, { day: "2-digit", month: "2-digit", year: "numeric" });

function memText(kb: number) {
  return `${(kb / 1024 / 1024).toFixed(1)} GB`;
}

// Nerd Font (nf-linux-*, nf-fa-*, nf-md-*): todos conferidos na JetBrainsMono Nerd Font embutida
const G = {
  chip: "\uf2db",
  memory: "\u{f035b}",
  user: "\uf007",
  globe: "\uf0ac",
  plug: "\uf1e6",
  lock: "\uf023",
  key: "\uf084",
  domain: "\uf0e8",
  desktop: "\uf108",
  checkCircle: "\uf058",
};

/** Glifo e cor da distribuição, a partir do nome do SO que o sysinfo coletou. */
export function osLook(os: string): { glyph: string; color: string } {
  const o = os.toLowerCase();
  const rules: [RegExp, string, string][] = [
    [/windows/, "\uf17a", "var(--blue)"],
    [/mac ?os|darwin|os x/, "\uf179", "var(--muted)"],
    [/centos/, "\uf304", "var(--purple)"],
    [/ubuntu/, "\uf31b", "var(--yellow)"],
    [/debian/, "\uf306", "var(--red)"],
    [/red ?hat|rhel/, "\uf316", "var(--red)"],
    [/fedora/, "\uf30a", "var(--blue)"],
    [/arch/, "\uf303", "var(--cyan)"],
    [/alpine/, "\uf300", "var(--blue)"],
    [/suse/, "\uf314", "var(--green)"],
    [/mint/, "\uf30e", "var(--green)"],
    [/rocky/, "\uf32b", "var(--green)"],
    [/alma/, "\uf31d", "var(--cyan)"],
  ];
  for (const [re, glyph, color] of rules) if (re.test(o)) return { glyph, color };
  return { glyph: "\uf31a", color: "var(--muted)" }; // tux: Oracle e qualquer outro Linux
}

/** A linha de comando equivalente (só o que já está no host; nunca a senha). */
export function commandLine(h: Host): string {
  const who = h.user ? `${h.user}@${h.hostname}` : h.hostname;
  if (h.kind === "ssh") return `ssh ${who} -p ${h.port}`;
  if (h.kind === "sftp") return `sftp -P ${h.port} ${who}`;
  const port = (def: number) => (h.port && h.port !== def ? `:${h.port}` : "");
  if (h.kind === "rdp") return `rdp://${h.hostname}:${h.port || 3389}`;
  if (h.kind === "smb") return `smb://${h.hostname}${port(445)}`;
  return `ftp://${h.hostname}${port(21)}`;
}

/** "copiado" por ~1,2 s depois de copiar; `copyText` devolve false se a cópia falhou. */
function useCopied(copyText: (text: string) => Promise<boolean>) {
  const [done, setDone] = useState<string | null>(null);
  const timer = useRef<number>(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const copy = async (id: string, text: string) => {
    if (!(await copyText(text))) return;
    setDone(id);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setDone(null), 1200);
  };
  return [done, copy] as const;
}

/** Ícone de copiar que vira o de check (os dois ficam empilhados, só troca a opacidade). */
function CopyGlyph() {
  return (
    <span className="cg" aria-hidden>
      <span className="nf c1">{ICON.copy}</span>
      <span className="nf c2">{ICON.check}</span>
    </span>
  );
}

/** Bloco que o sshdeck gera para o host no ~/.ssh/sshdeck.conf (palavras-chave coloridas). */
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

function Card({ icon, label, children, i }: { icon: string; label: string; children: ReactNode; i: number }) {
  return (
    <section className="icard" style={{ "--i": i } as CSSProperties}>
      <div className="ic-h">
        <span className="nf">{icon}</span>
        {label}
      </div>
      {children}
    </section>
  );
}

function ServerCard({
  h,
  collecting,
  onCollect,
  i,
}: {
  h: Host;
  collecting?: boolean;
  onCollect: () => void;
  i: number;
}) {
  const info = h.sysinfo;
  const look = info ? osLook(info.os) : null;
  return (
    <Card icon={ICON.server} label={t("gui.server")} i={i}>
      {info && look ? (
        <>
          <div className="srv">
            <span className="os-badge" style={{ "--dc": look.color } as CSSProperties}>
              {look.glyph}
            </span>
            <div className="srv-t">
              <div className="os-name">{info.os || "-"}</div>
              <div className="os-sub">{[info.hostname, kernelText(info)].filter(Boolean).join(" · ")}</div>
            </div>
          </div>
          <div className="chips">
            {info.cpus != null && (
              <span className="chip">
                <span className="nf">{G.chip}</span>
                {t("cap.cores", { n: info.cpus })}
              </span>
            )}
            {info.mem_kb != null && (
              <span className="chip">
                <span className="nf">{G.memory}</span>
                {memText(info.mem_kb)}
              </span>
            )}
          </div>
          <div className="ic-f">
            <span>
              {t("info.collected")} {shortDatetime(info.collected)}
            </span>
            <button
              className="icon-btn tiny"
              title={`${t("cap.collect")} (U)`}
              aria-label={t("cap.collect")}
              disabled={collecting}
              onClick={onCollect}
            >
              <span className={`nf${collecting ? " spin" : ""}`}>{collecting ? ICON.spinner : ICON.refresh}</span>
            </button>
          </div>
        </>
      ) : (
        <div className="srv-empty">
          <span className="os-badge ghost">{collecting ? <span className="nf spin">{ICON.spinner}</span> : ICON.server}</span>
          <p>{collecting ? t("gui.collecting") : t("gui.not_collected")}</p>
          {!collecting && (
            <button className="btn small" title="U" onClick={onCollect}>
              <span className="nf">{ICON.refresh}</span> {t("gui.collect_yes")}
            </button>
          )}
        </div>
      )}
    </Card>
  );
}

function AccessCard({
  h,
  i,
  copied,
  onCopy,
}: {
  h: Host;
  i: number;
  copied: string | null;
  onCopy: (id: string, text: string) => void;
}) {
  const [cfgOpen, setCfgOpen] = useState(false);
  const rows: { id: string; icon: string; label: string; value: string; faint?: boolean; copy?: boolean }[] = [
    { id: "user", icon: G.user, label: t("info.user"), value: h.user || "-", copy: !!h.user, faint: !h.user },
    { id: "host", icon: G.globe, label: t("info.host"), value: h.hostname, copy: true },
    { id: "port", icon: G.plug, label: t("info.port"), value: String(h.port), copy: true },
  ];
  if (h.kind === "ssh" || h.kind === "sftp")
    rows.push({
      id: "key",
      icon: G.key,
      label: t("info.key"),
      value: h.identityFile || t("info.key_default"),
      copy: !!h.identityFile,
      faint: !h.identityFile,
    });
  if ((h.kind === "rdp" || h.kind === "smb") && h.domain)
    rows.push({ id: "domain", icon: G.domain, label: t("field.domain"), value: h.domain, copy: true });
  if (h.kind === "rdp") {
    rows.push({
      id: "res",
      icon: G.desktop,
      label: t("info.resolution"),
      value: h.resolution || t("gui.res_default"),
      copy: !!h.resolution,
      faint: !h.resolution,
    });
    if (h.gateway) rows.push({ id: "gw", icon: G.plug, label: t("field.gateway"), value: h.gateway, copy: true });
  }
  const hasCfg = h.kind === "ssh" || h.kind === "sftp";
  return (
    <Card icon={G.user} label={t("gui.access")} i={i}>
      <div className="arows">
        {rows.map((r) => {
          const body = (
            <>
              <span className="nf ar-i">{r.icon}</span>
              <span className="ar-k">{r.label}</span>
              <span className={`ar-v${r.faint ? " faint" : ""}`}>{r.value}</span>
            </>
          );
          return r.copy ? (
            <button
              key={r.id}
              className={`arow${copied === r.id ? " done" : ""}`}
              title={t("gui.click_copy")}
              onClick={() => onCopy(r.id, r.value)}
            >
              {body}
              <span className="ar-c">
                <span className="ar-t">{t("gui.copied_short")}</span>
                <CopyGlyph />
              </span>
            </button>
          ) : (
            <div key={r.id} className="arow static">
              {body}
              <span className="ar-c" />
            </div>
          );
        })}
        <div className="arow static">
          <span className="nf ar-i">{G.lock}</span>
          <span className="ar-k">{t("info.password")}</span>
          <span className="ar-v">
            {h.hasPassword ? (
              <span className="chip ok">
                <span className="nf">{G.checkCircle}</span>
                {t("gui.password_saved")}
              </span>
            ) : (
              <span className="faint">{t("gui.no_password")}</span>
            )}
          </span>
          <span className="ar-c" />
        </div>
      </div>
      {hasCfg && (
        <>
          <button className={`cfg-toggle${cfgOpen ? " open" : ""}`} aria-expanded={cfgOpen} onClick={() => setCfgOpen((o) => !o)}>
            <span className="nf">{ICON.chevronRight}</span>
            {t("gui.ssh_config")}
          </button>
          <div className={`collapse${cfgOpen ? " open" : ""}`} aria-hidden={!cfgOpen}>
            <div>
              <SshConfig h={h} />
            </div>
          </div>
        </>
      )}
    </Card>
  );
}

/** Notas editáveis no lugar: clique abre o campo; Ctrl+Enter ou sair do campo salva; Esc cancela. */
function NotesCard({ h, i, onSave }: { h: Host; i: number; onSave: (notes: string) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const skipBlur = useRef(false);

  const fit = () => {
    const a = area.current;
    if (!a) return;
    a.style.height = "auto";
    a.style.height = `${Math.min(a.scrollHeight, 320)}px`;
  };
  useEffect(() => {
    if (!editing) return;
    const a = area.current;
    if (a) {
      a.focus();
      a.setSelectionRange(a.value.length, a.value.length);
    }
    fit();
  }, [editing]);

  const open = () => {
    skipBlur.current = false;
    setDraft(h.notes);
    setEditing(true);
  };
  const cancel = () => {
    skipBlur.current = true;
    setEditing(false);
  };
  async function save() {
    if (skipBlur.current || saving) return;
    skipBlur.current = true;
    if (draft.trim() === h.notes.trim()) return setEditing(false);
    setSaving(true);
    const ok = await onSave(draft.trim());
    setSaving(false);
    if (ok) setEditing(false);
    else skipBlur.current = false;
  }
  const meta = [
    h.lastUsed ? `${t("act.last_used").toLowerCase()} ${agoShort(h.lastUsed)}` : "",
    h.updated ? `${t("act.updated").toLowerCase()} ${date(h.updated)}` : "",
    h.created ? `${t("act.created").toLowerCase()} ${date(h.created)}` : "",
  ].filter(Boolean);
  return (
    <Card icon={ICON.note} label={t("field.notes")} i={i}>
      {editing ? (
        <>
          <textarea
            ref={area}
            className="notes-edit"
            value={draft}
            placeholder={t("notes.placeholder")}
            disabled={saving}
            onChange={(e) => {
              setDraft(e.target.value);
              fit();
            }}
            onBlur={save}
            onKeyDown={(e) => {
              if (e.key === "Escape") {
                e.preventDefault();
                e.stopPropagation();
                cancel();
              } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void save();
              }
            }}
          />
          <div className="notes-hint">{t("notes.hint")}</div>
        </>
      ) : (
        <div
          className={`notes-view${h.notes ? "" : " empty"}`}
          role="button"
          tabIndex={0}
          title={t("notes.edit")}
          onClick={open}
          onKeyDown={(e) => {
            if (e.key === "Enter") open();
          }}
        >
          {h.notes || t("gui.no_notes")}
          <span className="nf nv-e">{ICON.edit}</span>
        </div>
      )}
      {meta.length > 0 && <div className="ic-f meta">{meta.join(" · ")}</div>}
    </Card>
  );
}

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
  onCopyText,
  onSaveNotes,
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
  onCopyText: (text: string) => Promise<boolean>;
  onSaveNotes: (notes: string) => Promise<boolean>;
}) {
  const [copied, copy] = useCopied(onCopyText);
  const caps = capabilities(h, ctx);
  const ssh = h.kind === "ssh";
  const connection = ctx.connection;
  const cmd = commandLine(h);
  const btn = (c: Cap, onClick: () => void, on = false) => (
    <button
      key={c.id}
      className={`abtn${c.primary ? " pri" : ""}${on ? " on" : ""}`}
      disabled={c.disabled}
      title={c.id === "connect" && connection !== undefined ? c.desc : c.key ? `${c.desc} (${c.key})` : c.desc}
      onClick={onClick}
    >
      <span className={`ai${c.busy && c.id === "collect" ? " spin" : ""}`}>{c.icon}</span>
      <span className="al">{c.title}</span>
      {c.id === "rsync" && c.busy && <span className="faint">{c.desc}</span>}
      {c.key && <kbd>{c.key}</kbd>}
    </button>
  );
  return (
    <div className={`detail k-${h.kind}`}>
      <div className="doc" key={h.alias}>
        <div className="d-kind">
          {KIND_LABEL[h.kind]}
          {connection === true && (
            <span className="d-live">
              {ctx.since !== undefined ? t("gui.connected_for", { t: elapsed(ctx.since) }) : t("cap.online")}
            </span>
          )}
          {connection === false && <span className="d-live wait">{t("info.connecting")}</span>}
          {connection !== undefined && (
            <button
              className="d-off"
              title={`${t("gui.disconnect")} (x)`}
              aria-label={`${t("gui.disconnect")} (x)`}
              onClick={onDisconnect}
            >
              <span className="nf">{ICON.power}</span>
              <kbd>x</kbd>
            </button>
          )}
        </div>
        <h1>{h.alias}</h1>
        <div className="d-cmd">
          <span className="p">$</span>
          <code>{cmd}</code>
          <button className={`cp${copied === "cmd" ? " done" : ""}`} title={t("gui.copy_cmd")} onClick={() => copy("cmd", cmd)}>
            <CopyGlyph />
            <span className="cp-l">
              <span className="l1">{t("gui.copy_cmd")}</span>
              <span className="l2">{t("gui.copied_short")}</span>
            </span>
          </button>
        </div>

        <div className="d-acts">
          {caps.map((c) =>
            c.id === "files" ? (
              <TransferMenu
                key={c.id}
                alias={h.alias}
                open={xferMenu}
                onClose={() => onXferMenu(false)}
                onPick={onPickFiles}
                trigger={btn(c, () => onXferMenu(!xferMenu), xferMenu)}
              />
            ) : (
              btn(c, () => onCap(c.id))
            ),
          )}
          <button className="abtn" title={`${t("gui.edit")} (e)`} onClick={onEdit}>
            <span className="ai">{ICON.edit}</span>
            <span className="al">{t("gui.edit")}</span>
            <kbd>e</kbd>
          </button>
          <button className="abtn trash" title={`${t("gui.delete")} (d)`} aria-label={t("gui.delete")} onClick={onDelete}>
            <span className="ai">{ICON.trash}</span>
          </button>
        </div>

        <div className="d-cols">
          {ssh && <ServerCard h={h} i={0} collecting={ctx.collecting} onCollect={() => onCap("collect")} />}
          <AccessCard h={h} i={ssh ? 1 : 0} copied={copied} onCopy={copy} />
          <NotesCard key={h.alias} h={h} i={ssh ? 2 : 1} onSave={onSaveNotes} />
        </div>
      </div>
    </div>
  );
}
