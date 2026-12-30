import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  hostGet,
  hostSave,
  keyHint,
  langs,
  lsClose,
  lsOpen,
  lsSuggest,
  transferDefaults,
  transferStart,
  updateCheck,
  updateDownload,
  vaultRekey,
  type Host,
  type HostForm,
  type Suggest,
  type UpdateStatus,
} from "./api";
import { t } from "./i18n";
import { ICON, KIND_ICON, KIND_LABEL, KINDS, fuzzy } from "./ui";
import { MODES, THEMES, type HostLayout, type ModePref, type ThemeId } from "./theme";
import { Select } from "./Select";
import { gitEnabled, setGitEnabled } from "./shell";

/** Janela modal: Esc fecha (o App ignora as teclas enquanto ela está aberta). */
export function Modal({
  title,
  width,
  scroll,
  onClose,
  children,
  footer,
}: {
  title: ReactNode;
  width?: number;
  /** rola por dentro quando não cabe na tela (formulários longos) */
  scroll?: boolean;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // sem campo com autofocus, o foco vai para a janela (para o Esc funcionar)
    if (!box.current?.contains(document.activeElement)) box.current?.focus();
  }, []);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div
        ref={box}
        className={`modal${scroll ? " scroll" : ""}`}
        tabIndex={-1}
        style={width ? { width } : undefined}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.defaultPrevented) {
            e.preventDefault();
            onClose();
          }
        }}
      >
        <h3>{title}</h3>
        {children}
        {footer && <div className="row-btns">{footer}</div>}
      </div>
    </div>
  );
}

/** Pergunta de sim/não. */
export function Confirm({
  title,
  text,
  yes,
  no,
  danger,
  onYes,
  onNo,
  children,
}: {
  title: string;
  text: string;
  yes: string;
  no?: string;
  danger?: boolean;
  onYes: () => void;
  onNo: () => void;
  children?: ReactNode;
}) {
  return (
    <Modal
      title={title}
      width={460}
      onClose={onNo}
      footer={
        <>
          <button className="btn" onClick={onNo}>
            {no ?? t("gui.cancel")}
          </button>
          <button className={`btn ${danger ? "danger-solid" : "primary"}`} autoFocus onClick={onYes}>
            {yes}
          </button>
        </>
      }
    >
      <p className="pre">{text}</p>
      {children}
    </Modal>
  );
}

// --- formulário de host ---

const EMPTY: HostForm = {
  kind: "Ssh",
  alias: "",
  hostname: "",
  user: "",
  port: "",
  identityFile: "",
  password: "",
  notes: "",
  domain: "",
  resolution: "",
  gateway: "",
  sftpPort: "",
  ftpPort: "",
};

type FormKind = HostForm["kind"];
const DEFAULT_PORT: Record<FormKind, string> = { Ssh: "22", Rdp: "3389", Sftp: "22", Ftp: "21", Smb: "445" };
const defaultPort = (kind: FormKind) => DEFAULT_PORT[kind];
/** "Ssh" (formulário, Rust) <-> "ssh" (lista de hosts) */
const formKind = (k: Host["kind"]) => (k.charAt(0).toUpperCase() + k.slice(1)) as FormKind;
const hostKind = (k: FormKind) => k.toLowerCase() as Host["kind"];

export function HostFormModal({
  editing,
  hosts,
  onSaved,
  onClose,
}: {
  editing: string | null;
  hosts: Host[];
  onSaved: (hosts: Host[], alias: string) => void;
  onClose: () => void;
}) {
  const [form, setForm] = useState<HostForm | null>(editing ? null : EMPTY);
  const [hint, setHint] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    keyHint().then(setHint, () => {});
    if (editing) hostGet(editing).then(setForm, (e) => setError(String(e)));
  }, [editing]);

  if (!form) return null;
  const kind = form.kind;
  const ssh = kind === "Ssh";
  const rdp = kind === "Rdp";
  // o que cada tipo usa (o Rust descarta o resto ao salvar)
  const withKey = ssh || kind === "Sftp";
  const withDomain = rdp || kind === "Smb";
  const set = (k: keyof HostForm) => (v: string) => setForm({ ...form, [k]: v });

  function setKind(kind: FormKind) {
    if (!form || kind === form.kind) return;
    // a porta padrão acompanha o tipo
    const port = form.port.trim() === defaultPort(form.kind) ? "" : form.port;
    setForm({ ...form, kind, port });
  }

  async function save() {
    if (!form || busy) return;
    setBusy(true);
    try {
      onSaved(await hostSave(editing, form), form.alias.trim());
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }

  const gateways = hosts.filter((h) => h.kind === "ssh" && h.alias !== editing);
  const field = (
    label: string,
    key: keyof HostForm,
    opts: { placeholder?: string; mono?: boolean; autoFocus?: boolean; list?: string } = {},
  ) => (
    <label className="form-row">
      <span className="form-label">{label}</span>
      <input
        className={`input${opts.mono ? " mono" : ""}`}
        value={form[key]}
        placeholder={opts.placeholder}
        autoFocus={opts.autoFocus}
        list={opts.list}
        spellCheck={false}
        onChange={(e) => set(key)(e.target.value)}
      />
    </label>
  );

  return (
    <Modal
      title={editing ? t("form.edit") : t("form.new")}
      width={560}
      scroll
      onClose={onClose}
      footer={
        <>
          <span className="footer-note">
            <kbd>Ctrl+S</kbd> {t("gui.save").toLowerCase()}
          </span>
          <button className="btn" onClick={onClose}>
            {t("gui.cancel")}
          </button>
          <button className="btn primary" disabled={busy} onClick={save}>
            {t("gui.save")}
          </button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        onKeyDown={(e) => {
          if (e.ctrlKey && e.key.toLowerCase() === "s") {
            e.preventDefault();
            void save();
          }
        }}
      >
        <div className="form-row">
          <span className="form-label">{t("field.kind")}</span>
          <Select
            value={kind}
            onChange={(v) => setKind(v)}
            options={KINDS.map((k) => ({
              value: formKind(k),
              label: `${KIND_LABEL[k]} — ${t(`kind.${k}`)}`,
              icon: KIND_ICON[k],
              iconClass: `k-${k}`,
            }))}
          />
        </div>
        {field(t("field.alias"), "alias", { autoFocus: !editing, placeholder: "prod" })}
        {field(t("field.hostname"), "hostname", { mono: true, placeholder: "192.168.0.10" })}
        {field(t("field.user"), "user", {
          placeholder: rdp ? undefined : kind === "Ftp" ? t("ph.ftp_user") : t("gui.optional"),
        })}
        {withDomain && field(t("field.domain"), "domain", { placeholder: t("ph.domain") })}
        {field(t("field.port"), "port", {
          mono: true,
          placeholder: t("gui.port_default", { port: defaultPort(form.kind) }),
        })}
        {withKey && field(t("field.identity"), "identityFile", { mono: true, placeholder: hint })}
        {ssh &&
          field(t("field.sftp_port"), "sftpPort", {
            mono: true,
            placeholder: t("gui.ph_sftp_port", { port: form.port.trim() || "22" }),
          })}
        {ssh && field(t("field.ftp_port"), "ftpPort", { mono: true, placeholder: t("gui.ph_ftp_port") })}
        {rdp && field(t("field.resolution"), "resolution", { placeholder: t("gui.ph_resolution") })}
        {rdp &&
          field(t("field.gateway"), "gateway", { placeholder: t("ph.gateway"), list: "gateways" })}
        <datalist id="gateways">
          {gateways.map((h) => (
            <option key={h.alias} value={h.alias} />
          ))}
        </datalist>
        <label className="form-row">
          <span className="form-label">{t("field.password")}</span>
          <div className="input-with-btn">
            <input
              className="input"
              type={showPw ? "text" : "password"}
              value={form.password}
              placeholder={t("gui.no_pw_ph")}
              onChange={(e) => set("password")(e.target.value)}
            />
            <button type="button" className="btn ghost" onClick={() => setShowPw((s) => !s)}>
              {showPw ? t("gui.hide") : t("gui.show")}
            </button>
          </div>
        </label>
        <label className="form-row top">
          <span className="form-label">{t("field.notes")}</span>
          <textarea
            className="input"
            rows={3}
            value={form.notes}
            onChange={(e) => set("notes")(e.target.value)}
          />
        </label>
        {error && <div className="form-error">{error}</div>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

// --- rsync ---

const ROWS = 8;

export function TransferModal({
  host,
  onStarted,
  onClose,
}: {
  host: Host;
  onStarted: (msg: string) => void;
  onClose: () => void;
}) {
  const [upload, setUpload] = useState(false);
  const [remote, setRemote] = useState("");
  const [local, setLocal] = useState("");
  const [focus, setFocus] = useState<"remote" | "local">("remote");
  const [lister, setLister] = useState<number | null>(null);
  const [listerError, setListerError] = useState<string | null>(null);
  const [sugg, setSugg] = useState<Suggest | null>(null);
  const [hi, setHi] = useState<number | null>(null);
  /** Esc esconde as sugestões até o campo mudar */
  const [hidden, setHidden] = useState(false);
  /** algum campo de caminho está com o foco; sem foco, a lista some e libera o resto do popup */
  const [editing, setEditing] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [poll, setPoll] = useState(0);
  const inputs = useRef<Record<string, HTMLInputElement | null>>({});
  /** depois de completar, o cursor vai para o fim (e o campo rola até ele) */
  const toEnd = useRef(false);

  // conexão escondida para listar as pastas do servidor enquanto o popup está aberto
  useEffect(() => {
    let id: number | null = null;
    let closed = false;
    transferDefaults().then(setLocal, () => {});
    lsOpen(host.alias).then(
      (n) => {
        if (closed) void lsClose(n);
        else setLister((id = n));
      },
      (e) => setListerError(String(e)),
    );
    return () => {
      closed = true;
      if (id !== null) void lsClose(id);
    };
  }, [host.alias]);

  const value = focus === "remote" ? remote : local;
  const setValue = focus === "remote" ? setRemote : setLocal;

  useEffect(() => {
    let stop = false;
    if (focus === "remote" && lister === null) {
      setSugg(
        listerError
          ? { state: "failed", error: listerError, items: [] }
          : { state: "loading", error: "", items: [] },
      );
      return;
    }
    lsSuggest(focus === "remote" ? lister : null, value).then((s) => {
      if (stop) return;
      setSugg(s);
      // a listagem do servidor chega aos poucos: pergunta de novo em seguida
      if (s.state === "loading") setTimeout(() => setPoll((p) => p + 1), 150);
    });
    return () => {
      stop = true;
    };
  }, [focus, value, lister, listerError, poll]);

  useEffect(() => {
    const el = inputs.current[focus];
    if (!toEnd.current || !el) return;
    toEnd.current = false;
    el.setSelectionRange(el.value.length, el.value.length);
    el.scrollLeft = el.scrollWidth;
  }, [value, focus]);

  useEffect(() => setHidden(false), [value, focus]);

  const items = sugg?.state === "ready" && !hidden ? sugg.items : [];
  const dropdownOpen =
    editing && !!sugg && !hidden && (sugg.state !== "ready" || items.length > 0);
  const dir = value.slice(0, value.lastIndexOf("/") + 1);

  function accept(i: number) {
    toEnd.current = true;
    setValue(dir + items[i]);
    setHi(null);
  }

  function completeCommon() {
    if (!items.length) return;
    let common = items[0];
    for (const it of items) while (!it.startsWith(common)) common = common.slice(0, -1);
    const next = dir + common;
    if (next.length > value.length) {
      toEnd.current = true;
      setValue(next);
    }
    else setHi(0);
  }

  function onKey(e: React.KeyboardEvent) {
    if (e.key === "Tab" && !e.ctrlKey) {
      if (hi !== null && items.length) {
        setHi((hi + (e.shiftKey ? items.length - 1 : 1)) % items.length);
      } else if (!e.shiftKey) completeCommon();
      else return;
    } else if ((e.key === "ArrowDown" || e.key === "ArrowUp") && !dropdownOpen) {
      // sem sugestões, as setas trocam de campo
      inputs.current[focus === "remote" ? "local" : "remote"]?.focus();
    } else if (e.key === "ArrowDown" && items.length) {
      setHi(hi === null ? 0 : (hi + 1) % items.length);
    } else if (e.key === "ArrowUp" && items.length) {
      setHi(hi === null ? items.length - 1 : (hi + items.length - 1) % items.length);
    } else if (e.key === "Enter") {
      if (hi !== null && items[hi] !== undefined) accept(hi);
      else void start();
    } else if (e.key === "Escape" && dropdownOpen) {
      setHi(null);
      setHidden(true);
    } else return;
    e.preventDefault();
  }

  async function start() {
    try {
      onStarted(await transferStart(host.alias, upload, remote, local));
    } catch (e) {
      setError(String(e));
    }
  }

  const from = upload ? local : `${host.alias}:${remote}`;
  const to = upload ? `${host.alias}:${remote}` : local;

  const dropdown = (which: "remote" | "local") => {
    if (focus !== which || !sugg || !dropdownOpen) return null;
    return (
      // a lista do Servidor abre para cima, para não tampar o campo Local
      <div className={`suggest${which === "remote" ? " up" : ""}`}>
        {sugg.state === "loading" && <div className="suggest-msg">{t("transfer.loading")}</div>}
        {sugg.state === "failed" && (
          <div className="suggest-msg">{t("transfer.no_suggestions", { err: sugg.error })}</div>
        )}
        {items.slice(0, 200).map((it, i) => (
          <div
            key={it}
            ref={(el) => {
              if (i === hi) el?.scrollIntoView({ block: "nearest" });
            }}
            className={`suggest-item${it.endsWith("/") ? " dir" : ""}${i === hi ? " hi" : ""}`}
            onMouseDown={(e) => {
              e.preventDefault();
              accept(i);
            }}
          >
            {printable(it)}
          </div>
        ))}
      </div>
    );
  };

  const pathInput = (which: "remote" | "local") => (
    <div className="suggest-wrap">
      <input
        ref={(el) => {
          inputs.current[which] = el;
        }}
        className="input mono"
        autoFocus={which === "remote"}
        value={which === "remote" ? remote : local}
        placeholder={which === "remote" ? t("transfer.remote_ph") : ""}
        spellCheck={false}
        onFocus={() => {
          setFocus(which);
          setEditing(true);
          setHi(null);
        }}
        onBlur={() => {
          setEditing(false);
          setHi(null);
        }}
        onChange={(e) => {
          (which === "remote" ? setRemote : setLocal)(e.target.value);
          setHi(null);
        }}
        onKeyDown={onKey}
      />
      {dropdown(which)}
    </div>
  );

  return (
    <Modal
      title={
        <>
          {t("transfer.title")} <span className="muted">· {host.alias}</span>
        </>
      }
      width={640}
      onClose={onClose}
      footer={
        <>
          <span className="footer-note">
            <kbd>Tab</kbd> {t("h.complete")}
          </span>
          <button className="btn" onClick={onClose}>
            {t("gui.cancel")}
          </button>
          <button className="btn primary" onClick={() => void start()}>
            <span className="nf">{ICON.transfer}</span> {t("gui.start")}
          </button>
        </>
      }
    >
      <div className="form">
        <div className="form-row">
          <span className="form-label">{t("transfer.direction")}</span>
          <div className="segmented">
            <button type="button" className={upload ? "" : "on"} onClick={() => setUpload(false)}>
              <span className="nf">{ICON.download}</span> {t("transfer.down")}
            </button>
            <button type="button" className={upload ? "on" : ""} onClick={() => setUpload(true)}>
              <span className="nf">{ICON.upload}</span> {t("transfer.up")}
            </button>
          </div>
        </div>
        <div className="form-row">
          <span className="form-label">{t("transfer.remote")}</span>
          {pathInput("remote")}
        </div>
        <div className="form-row">
          <span className="form-label">{t("transfer.local")}</span>
          {pathInput("local")}
        </div>
        <div className="transfer-preview mono">
          <span>{from || "…"}</span>
          <span className="muted"> → </span>
          <span>{to || "…"}</span>
        </div>
        <div className="tips">
          <div>{t("transfer.tip_slash")}</div>
          <div>{t("transfer.tip_home")}</div>
        </div>
        {error && <div className="form-error">{error}</div>}
      </div>
    </Modal>
  );
}

/** Nomes com caracteres de controle (ex.: um arquivo criado sem querer colando um prompt com
 *  cores) aparecem com eles visíveis, em vez de sumirem ou bagunçarem a linha. */
function printable(name: string) {
  return name.replace(/[\u0000-\u001f\u007f]/g, (c) =>
    c === "\u001b" ? "^[" : `\\x${c.charCodeAt(0).toString(16).padStart(2, "0")}`,
  );
}

// --- idioma, senha mestra, atalhos ---

export function LangModal({ onPick, onClose }: { onPick: (code: string) => void; onClose: () => void }) {
  const [list, setList] = useState<{ code: string; name: string }[]>([]);
  const [current, setCurrent] = useState("");
  useEffect(() => {
    langs().then(([l, c]) => {
      setList(l);
      setCurrent(c);
    });
  }, []);
  return (
    <Modal title={t("gui.language")} width={320} onClose={onClose}>
      <div className="choice-list">
        {list.map((l) => (
          <button
            key={l.code}
            className={`choice${l.code === current ? " on" : ""}`}
            autoFocus={l.code === current}
            onClick={() => onPick(l.code)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                e.preventDefault();
                const sib =
                  e.key === "ArrowDown"
                    ? e.currentTarget.nextElementSibling
                    : e.currentTarget.previousElementSibling;
                (sib as HTMLElement | null)?.focus();
              }
            }}
          >
            {l.name}
            {l.code === current && <span className="nf accent-text">{ICON.check}</span>}
          </button>
        ))}
      </div>
    </Modal>
  );
}

export function RekeyModal({ onDone, onClose }: { onDone: (msg: string) => void; onClose: () => void }) {
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function save() {
    if (a.length < 4) return setError(t("pw.min_len"));
    if (a !== b) return setError(t("pw.mismatch"));
    try {
      onDone(await vaultRekey(a));
    } catch (e) {
      setError(String(e));
    }
  }

  return (
    <Modal
      title={t("pw.title_rekey")}
      width={420}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            {t("gui.cancel")}
          </button>
          <button className="btn primary" onClick={() => void save()}>
            {t("gui.save")}
          </button>
        </>
      }
    >
      <form
        className="form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <input
          className="input"
          type="password"
          autoFocus
          placeholder={t("gui.new_master")}
          value={a}
          onChange={(e) => setA(e.target.value)}
        />
        <input
          className="input"
          type="password"
          placeholder={t("gui.confirm_master")}
          value={b}
          onChange={(e) => setB(e.target.value)}
        />
        <p className="muted small">{t("pw.warning")}</p>
        {error && <div className="form-error">{error}</div>}
        <button type="submit" hidden />
      </form>
    </Modal>
  );
}

export function HelpModal({ onClose }: { onClose: () => void }) {
  const list: [string, string][] = [
    ["Ctrl+K", t("help.ctrlk")],
    ["Enter", t("gui.help_enter")],
    ["x", t("gui.help_x")],
    ["K", t("help.k")],
    ["r", t("help.r")],
    ["f", t("files.help_f")],
    ["c", t("help.c")],
    ["a", t("help.a")],
    ["e", t("help.e")],
    ["d", t("help.d")],
    ["/", t("help.filter")],
    ["Shift+U", t("help.u")],
    ["i", t("help.i")],
    ["P", t("help.rekey")],
    ["L", t("help.lang")],
    ["T", t("help.appearance")],
    [",", t("gui.settings")],
    ["t", t("help.t")],
    ["Tab", t("help.tab")],
    ["↑/↓ j/k", t("help.nav")],
    ["←/→", t("help.group")],
    ["q", t("help.quit")],
  ];
  const term: [string, string][] = [
    ["Ctrl+]", t("help.back")],
    ["Ctrl+`", t("help.term_toggle")],
    ["Ctrl+Shift+C / V", t("help.copy_paste")],
    ["Alt+P", t("help.altp")],
    ["Alt+←/→", t("help.switch")],
    ["Shift+PgUp/PgDn", t("help.scroll")],
    ["Alt+I", t("gui.panel")],
    ["2× M", t("help.git_diff")],
  ];
  const table = (rows: [string, string][]) => (
    <div className="help-grid">
      {rows.map(([k, d]) => (
        <div key={k} style={{ display: "contents" }}>
          <span>
            <kbd>{k}</kbd>
          </span>
          <span>{d}</span>
        </div>
      ))}
    </div>
  );
  return (
    <Modal
      title={t("gui.shortcuts")}
      width={640}
      onClose={onClose}
    >
      <div className="help-cols">
        <div>
          <h4>{t("gui.in_list")}</h4>
          {table(list)}
        </div>
        <div>
          <h4>{t("gui.in_terminal")}</h4>
          {table(term)}
          <p className="muted small" style={{ marginTop: 10 }}>{t("help.ctrlk_note")}</p>
          <h4 style={{ marginTop: 18 }}>{t("help.tip_key")}</h4>
          <p className="muted">{t("help.tip")}</p>
        </div>
      </div>
    </Modal>
  );
}

/** ←/→/↑/↓ passam o foco para o botão vizinho (seletor de tema e de lista). */
function arrowFocus(e: React.KeyboardEvent<HTMLElement>) {
  const next = e.key === "ArrowRight" || e.key === "ArrowDown";
  if (!next && e.key !== "ArrowLeft" && e.key !== "ArrowUp") return;
  e.preventDefault();
  const sib = next ? e.currentTarget.nextElementSibling : e.currentTarget.previousElementSibling;
  (sib as HTMLElement | null)?.focus();
}

/** Aparência: modo (claro/escuro/sistema), jeito da lista de hosts e cor de destaque (vale na hora). */
export function AppearanceModal({
  theme,
  layout,
  mode,
  onTheme,
  onLayout,
  onMode,
  onClose,
}: {
  theme: ThemeId;
  layout: HostLayout;
  mode: ModePref;
  onTheme: (id: ThemeId) => void;
  onLayout: (l: HostLayout) => void;
  onMode: (m: ModePref) => void;
  onClose: () => void;
}) {
  const layouts: [HostLayout, string, string, string][] = [
    ["groups", ICON.folderOpen, t("gui.layout_groups"), t("gui.layout_groups_note")],
    ["flat", ICON.list, t("gui.layout_flat"), t("gui.layout_flat_note")],
  ];
  const [git, setGit] = useState(gitEnabled);
  const modeIcon: Record<ModePref, string> = { light: ICON.sun, dark: ICON.moon, system: ICON.desktop };
  return (
    <Modal
      title={t("gui.appearance")}
      width={560}
      onClose={onClose}
      footer={
        <button className="btn primary" onClick={onClose}>
          <span className="nf">{ICON.check}</span> {t("gui.done")}
        </button>
      }
    >
      <h4 className="ap-title">{t("gui.mode")}</h4>
      <div className="mode-pick">
        {MODES.map((id) => (
          <button
            key={id}
            className={`layout-opt${mode === id ? " on" : ""}`}
            autoFocus={mode === id}
            onClick={() => onMode(id)}
            onKeyDown={arrowFocus}
          >
            <span className="nf layout-ico">{modeIcon[id]}</span>
            <span className="layout-text">
              <span className="layout-name">{t(`mode.${id}`)}</span>
            </span>
            {mode === id && <span className="nf accent-text">{ICON.check}</span>}
          </button>
        ))}
      </div>
      <h4 className="ap-title">{t("gui.layout")}</h4>
      <div className="layout-pick">
        {layouts.map(([id, icon, name, note]) => (
          <button
            key={id}
            className={`layout-opt${layout === id ? " on" : ""}`}
            onClick={() => onLayout(id)}
            onKeyDown={arrowFocus}
          >
            <span className="nf layout-ico">{icon}</span>
            <span className="layout-text">
              <span className="layout-name">{name}</span>
              <span className="layout-note">{note}</span>
            </span>
            {layout === id && <span className="nf accent-text">{ICON.check}</span>}
          </button>
        ))}
      </div>
      <h4 className="ap-title">{t("git.appearance")}</h4>
      <button
        className={`layout-opt${git ? " on" : ""}`}
        role="switch"
        aria-checked={git}
        onClick={() => {
          setGitEnabled(!git);
          setGit(!git);
        }}
      >
        <span className="nf layout-ico">{ICON.branch}</span>
        <span className="layout-text">
          <span className="layout-name">{t("git.show")}</span>
          <span className="layout-note">{t("git.appearance_note")}</span>
        </span>
        {git && <span className="nf accent-text">{ICON.check}</span>}
      </button>
      <h4 className="ap-title">{t("gui.theme")}</h4>
      <div className="theme-pick">
        {THEMES.map(({ id }) => (
          <button
            key={id}
            data-theme={id}
            className={`theme-opt${theme === id ? " on" : ""}`}
            title={t(`theme.${id}`)}
            onClick={() => onTheme(id)}
            onKeyDown={arrowFocus}
          >
            <span className="swatch">
              <span className="sw-top">
                <span className="sw-pill" />
                <span className="sw-pill dim" />
              </span>
              <span className="sw-btn" />
              <span className="sw-row">
                <span />
                <span />
                <span />
              </span>
            </span>
            <span className="theme-name">
              {theme === id && <span className="nf">{ICON.check}</span>}
              {t(`theme.${id}`)}
            </span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

type SettingsItem = "appearance" | "lang" | "import" | "rekey" | "help" | "about";

/** Uma linha da paleta Ctrl+K. */
export type PaletteItem = {
  id: string;
  group: "hosts" | "actions" | "app";
  icon: string;
  /** classe de cor do ícone (k-ssh, ...) */
  tone?: string;
  title: string;
  sub?: string;
  key?: string;
  disabled?: boolean;
  /** texto usado na busca aproximada */
  search: string;
  /** ordem sem busca (maior primeiro) */
  rank?: number;
  /** `shift`: Shift+Enter (nos hosts, só seleciona) */
  run: (shift: boolean) => void;
};

/** Paleta de comandos (Ctrl+K): hosts, ações do host selecionado e do app, com busca aproximada. */
export function CommandPalette({
  items,
  actionsTitle,
  onClose,
}: {
  items: PaletteItem[];
  actionsTitle: string;
  onClose: () => void;
}) {
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const groups: [PaletteItem["group"], string][] = [
    ["hosts", t("pal.hosts")],
    ["actions", actionsTitle],
    ["app", t("pal.app")],
  ];
  const shown = groups
    .map(([g, title]) => {
      let rows = items
        .filter((x) => x.group === g)
        .map((x) => ({ x, score: fuzzy(q, x.search) }))
        .filter((r): r is { x: PaletteItem; score: number } => r.score !== null);
      rows = q
        ? rows.sort((a, b) => b.score - a.score)
        : rows.sort((a, b) => (b.x.rank ?? 0) - (a.x.rank ?? 0));
      const max = g === "hosts" ? (q ? 8 : 6) : 99;
      return { g, title, rows: rows.slice(0, max).map((r) => r.x) };
    })
    .filter((s) => s.rows.length > 0);
  const flat = shown.flatMap((s) => s.rows);
  const cur = Math.min(cursor, Math.max(flat.length - 1, 0));

  useEffect(() => setCursor(0), [q]);
  useEffect(() => {
    list.current?.querySelector(".pi.on")?.scrollIntoView({ block: "nearest" });
  }, [cur, q]);

  function run(x: PaletteItem | undefined, shift: boolean) {
    if (!x || x.disabled) return;
    onClose();
    x.run(shift);
  }

  function onKey(e: React.KeyboardEvent) {
    const n = flat.length;
    let handled = true;
    if (e.key === "Escape" || (e.ctrlKey && e.key.toLowerCase() === "k")) onClose();
    else if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) setCursor(n ? (cur + 1) % n : 0);
    else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) setCursor(n ? (cur + n - 1) % n : 0);
    else if (e.key === "PageDown") setCursor(Math.min(n - 1, cur + 8));
    else if (e.key === "PageUp") setCursor(Math.max(0, cur - 8));
    else if (e.key === "Enter") run(flat[cur], e.shiftKey);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  let idx = -1;
  return (
    <div className="overlay top" onMouseDown={onClose}>
      <div className="palette" role="dialog" aria-label={t("pal.placeholder")} onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKey}>
        <label className="pal-in">
          <span className="nf">{ICON.search}</span>
          <input
            autoFocus
            value={q}
            placeholder={t("pal.placeholder")}
            spellCheck={false}
            onChange={(e) => setQ(e.target.value)}
          />
          <kbd>Esc</kbd>
        </label>
        <div className="pal-list" ref={list}>
          {flat.length === 0 && <div className="pal-empty">{t("pal.empty")}</div>}
          {shown.map((s) => (
            <div className="pal-grp" key={s.g}>
              <span className="label">{s.title}</span>
              {s.rows.map((x) => {
                idx++;
                const i = idx;
                return (
                  <div
                    key={x.id}
                    className={`pi${i === cur ? " on" : ""}${x.disabled ? " off" : ""}${x.tone ? ` ${x.tone}` : ""}`}
                    onMouseMove={() => cursor !== i && setCursor(i)}
                    onClick={(e) => run(x, e.shiftKey)}
                  >
                    <span className="ic">{x.icon}</span>
                    <b>{x.title}</b>
                    <em>{x.sub}</em>
                    {x.key ? <kbd>{x.key}</kbd> : <span />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
        <div className="pal-foot">
          <span>
            <kbd>↑↓</kbd> {t("pal.move")}
          </span>
          <span>
            <kbd>Enter</kbd> {t("pal.run")}
          </span>
          <span>
            <kbd>Shift+Enter</kbd> {t("pal.select")}
          </span>
          <span>
            <kbd>Esc</kbd> {t("gui.close").toLowerCase()}
          </span>
        </div>
      </div>
    </div>
  );
}

/** Engrenagem do rodapé: reúne as opções do app num só lugar. */
/** Sobre o programa: versão, busca de atualizações e, achando uma, baixar e instalar sem sair daqui. */
export function AboutModal({
  update,
  onRestart,
  onClose,
}: {
  update: UpdateStatus | null;
  onRestart: () => void;
  onClose: () => void;
}) {
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState("");
  const [found, setFound] = useState<UpdateStatus | null>(null);
  function check() {
    setChecking(true);
    setMsg("");
    // a busca nunca fica girando para sempre: 20 s e libera o botão
    const limit = new Promise<never>((_, no) => window.setTimeout(() => no(new Error("timeout")), 20000));
    Promise.race([updateCheck(), limit])
      .then((s) => {
        // nova versão: o estado (abaixo) mostra o botão de atualizar
        setFound(s);
        if (s.state === "none") setMsg(t("gui.upd_none", { v: s.current }));
        else if (s.state === "error") setMsg(t("gui.upd_error", { e: s.error ?? "" }));
      }, (e) => setMsg(t("gui.upd_error", { e: String(e instanceof Error ? e.message : e) })))
      .finally(() => setChecking(false));
  }
  // o evento do Rust manda no estado; a resposta da busca cobre o intervalo até ele chegar
  const busy = (x: UpdateStatus | null) => !!x && ["available", "downloading", "ready", "installing"].includes(x.state);
  const s = busy(update) ? update : busy(found) ? found : update;
  const v = s?.version ?? "";
  const cur = s?.current ?? "";
  // buscar: botão principal quando não há nada a fazer; discreto (só ícone) ao lado da ação
  const checkBtn = (primary: boolean) =>
    primary ? (
      <button className="btn primary" autoFocus disabled={checking} onClick={check}>
        <span className={`nf${checking ? " spin" : ""}`}>{checking ? ICON.spinner : ICON.refresh}</span>
        {checking ? t("gui.upd_checking") : t("gui.upd_check")}
      </button>
    ) : (
      <button className="btn square" disabled={checking} onClick={check} title={t("gui.upd_again")} aria-label={t("gui.upd_again")}>
        <span className={`nf${checking ? " spin" : ""}`}>{checking ? ICON.spinner : ICON.refresh}</span>
      </button>
    );
  const found2 = (icon: React.ReactNode, hint: React.ReactNode, bad = false) => (
    <div className={`about-upd${bad ? " bad" : ""}`}>
      <span className="nf">{icon}</span>
      <div>
        <b>{t("gui.upd_new")}</b>
        <span className="mono">{cur} → {v}</span>
        {hint && <span>{hint}</span>}
      </div>
    </div>
  );

  // o que fazer com a nova versão, seguindo o estado ao vivo do atualizador
  let status: React.ReactNode = msg ? <p className="about-result">{msg}</p> : null;
  let action: React.ReactNode = checkBtn(true);
  if (s?.state === "available") {
    status = found2(ICON.download, s.error ? t("gui.upd_failed", { e: s.error }) : s.mode === "auto" ? t("gui.upd_hint_auto") : t("gui.upd_hint_manual"), !!s.error);
    action = (
      <>
        {checkBtn(false)}
        <button className="btn primary" autoFocus disabled={checking} onClick={() => void updateDownload()}>
          <span className="nf">{ICON.download}</span>
          {s.error ? t("gui.upd_retry_short") : s.mode === "auto" ? t("gui.upd_do") : t("gui.upd_open")}
        </button>
      </>
    );
  } else if (s?.state === "downloading") {
    status = (
      <div className="about-upd">
        <span className="nf spin">{ICON.spinner}</span>
        <div>
          <b>{t("gui.upd_downloading", { p: s.percent })}</b>
          <span className="mono">{cur} → {v}</span>
          <span className="about-bar"><i style={{ width: `${s.percent}%` }} /></span>
        </div>
      </div>
    );
    action = null;
  } else if (s?.state === "ready") {
    status = found2(ICON.refresh, s.error ?? (s.needsPassword ? t("gui.upd_hint_ready_pw") : t("gui.upd_hint_ready")), !!s.error);
    action = (
      <button className="btn primary" autoFocus onClick={onRestart}>
        <span className="nf">{ICON.refresh}</span>
        {t("gui.upd_restart")}
      </button>
    );
  } else if (s?.state === "installing") {
    status = (
      <div className="about-upd">
        <span className="nf spin">{ICON.spinner}</span>
        <div>
          <b>{s.needsPassword ? t("gui.upd_installing_pw") : t("gui.upd_installing")}</b>
          <span className="mono">{cur} → {v}</span>
        </div>
      </div>
    );
    action = null;
  }

  return (
    <Modal title={t("gui.about")} width={440} onClose={onClose} footer={action ?? undefined}>
      <div className="about">
        <div className="about-logo nf">{ICON.ssh}</div>
        <div className="about-text">
          <div className="about-head">
            <b>sshdeck</b>
            {s && <span className="about-chip">v{s.current}</span>}
          </div>
          <p>{t("gui.about_desc")}</p>
          <span className="about-repo">github.com/gabrielwsa/sshdeck</span>
        </div>
      </div>
      {status}
    </Modal>
  );
}

export function SettingsModal({ onPick, onClose }: { onPick: (id: SettingsItem) => void; onClose: () => void }) {
  const items: [SettingsItem, string, string, string][] = [
    ["appearance", ICON.palette, t("gui.appearance"), "T"],
    ["lang", ICON.language, t("gui.language"), "L"],
    ["import", ICON.import, t("gui.import"), "i"],
    ["rekey", ICON.key, t("gui.change_master"), "P"],
    ["help", ICON.question, t("gui.shortcuts"), "?"],
    ["about", ICON.info, t("gui.about"), ""],
  ];
  return (
    <Modal title={t("gui.settings")} width={400} onClose={onClose}>
      <div
        className="settings-list"
        onKeyDown={(e) => {
          // ↑/↓ andam entre as opções; Enter abre a selecionada
          if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
          e.preventDefault();
          const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button")];
          const i = all.indexOf(document.activeElement as HTMLButtonElement);
          all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus();
        }}
      >
        {items.map(([id, icon, label, key], i) => (
          <button key={id} className="settings-item" autoFocus={i === 0} onClick={() => onPick(id)}>
            <span className="nf">{icon}</span>
            <span className="settings-label">{label}</span>
            {key && <kbd>{key}</kbd>}
          </button>
        ))}
      </div>
    </Modal>
  );
}
