import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  clipWrite,
  hostGet,
  hostSave,
  copyPassword,
  filesCancel,
  hostDelete,
  hostsImport,
  listHosts,
  markUsed,
  rdpCertSave,
  rdpTypePassword,
  updateInstall,
  setLang,
  sysinfoAllow,
  sysinfoCollect,
  tick,
  transferCancel,
  openFolder,
  typePassword,
  vaultState,
  type Host,
  type HostKind,
  type TransferView,
  type VaultState,
} from "./api";
import { loadTranslations, t } from "./i18n";
import Lock from "./Lock";
import {
  AppearanceModal,
  CommandPalette,
  SettingsModal,
  Confirm,
  HelpModal,
  AboutModal,
  HostFormModal,
  LangModal,
  RekeyModal,
  TransferModal,
  type PaletteItem,
} from "./modals";
import Terminal, { type TermHandle } from "./Terminal";
import RdpTab, { type RdpEvent, type RdpHandle } from "./RdpTab";
import { UpdatePill, useUpdate } from "./Update";
import FilesTab, { fmtSize, type Job } from "./FilesTab";
import type { FileProto } from "./api";
import {
  applyMode,
  applyTheme,
  loadLayout,
  loadMode,
  loadTheme,
  saveLayout,
  type HostLayout,
  type ModePref,
  type ThemeId,
} from "./theme";
import { HostDetail, KV, KindBadge, accessRows, capabilities, type CapId, type Row } from "./HostDetail";
import { TransferQueue, type QueueItem } from "./TransferQueue";
import { type HistRec, loadHistory, pushHistory, saveHistory } from "./history";
import {
  Connecting,
  ICON,
  KIND_ICON,
  KIND_LABEL,
  KINDS,
  agoShort,
  elapsed,
  fileProto,
  hardwareText,
  kernelText,
  localDatetime,
} from "./ui";

/** Largura da coluna de hosts (px): padrão e limites do arraste. */
const SIDE_DEFAULT = 290;
const SIDE_MIN = 220;
const SIDE_MAX = 520;
const TOAST_MS = 5000;
const TOAST_ERROR_MS = 5000;
const TOAST_MAX = 3;
/** grupos (tipos) recolhidos na lista de hosts */
const COLLAPSED_KEY = "sshdeck.groups.collapsed";
let toastSeq = 0;
type Toast = { id: number; msg: string; at: number; error: boolean; out?: boolean };

export default function App() {
  const [state, setState] = useState<VaultState | null>(null);
  const [hosts, setHosts] = useState<Host[]>([]);

  const refresh = useCallback(async () => {
    const s = await vaultState();
    if (s === "unlocked") {
      // o idioma pode ter mudado com a escolha salva no cofre
      await loadTranslations();
      setHosts(await listHosts());
    }
    setState(s);
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  if (state === null) return null;
  if (state !== "unlocked") return <Lock state={state} onOpen={refresh} />;
  return <Main hosts={hosts} setHosts={setHosts} />;
}

type Session = {
  key: number;
  alias: string;
  /** "copyid" é uma aba rodando o ssh-copy-id; ela fica aberta depois de terminar */
  kind: "ssh" | "copyid" | "rdp" | "files";
  /** aba "files": o protocolo do navegador de arquivos */
  proto?: FileProto;
  started: number;
  ended?: boolean;
  /** RDP ainda conectando (túnel, login) */
  connecting?: boolean;
};
type View = "host" | "session";
type ModalState =
  | { kind: "form"; editing: string | null }
  | { kind: "delete"; alias: string }
  | { kind: "sysinfo"; alias: string }
  | { kind: "cert"; alias: string; fingerprint: string }
  | { kind: "transfer"; alias: string }
  | { kind: "lang" }
  | { kind: "rekey" }
  | { kind: "help" }
  | { kind: "about" }
  | { kind: "appearance" }
  | { kind: "settings" }
  | { kind: "palette" }
  | { kind: "update" }
  | { kind: "quit" };

// campos de texto da janela (busca, formulários); o textarea interno do xterm não conta
const isTyping = (e: KeyboardEvent) =>
  e.target instanceof HTMLInputElement ||
  (e.target instanceof HTMLTextAreaElement &&
    !e.target.classList.contains("xterm-helper-textarea"));

/** As cópias de uma aba de arquivos (para a fila de transferências). */
type TabJobs = { alias: string; jobs: Job[] };

/** Final de um caminho, para caber na fila: "Contabilidad/2026". */
const tail = (path: string) => path.split("/").filter(Boolean).slice(-2).join("/") || "/";

function Main({ hosts, setHosts }: { hosts: Host[]; setHosts: (h: Host[]) => void }) {
  const [selected, setSelected] = useState<string | null>(hosts[0]?.alias ?? null);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<HostKind>>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? "[]");
      return new Set(Array.isArray(saved) ? (saved as HostKind[]).filter((k) => KINDS.includes(k)) : []);
    } catch {
      return new Set();
    }
  });
  /** lista de hosts em pastas por tipo ou simples (como antes das pastas) */
  const [layout, setLayout] = useState<HostLayout>(loadLayout);
  const [theme, setTheme] = useState<ThemeId>(loadTheme);
  const [mode, setMode] = useState<ModePref>(loadMode);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [active, setActive] = useState(0);
  const [view, setView] = useState<View>("host");
  const [termFocus, setTermFocus] = useState(false);
  const [showPanel, setShowPanel] = useState(() => localStorage.getItem("sshdeck.panel") !== "0");
  const [scrollback, setScrollback] = useState<Record<number, number>>({});
  // notificações no canto inferior direito; somem sozinhas depois de TOAST_MS
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [modal, setModal] = useState<ModalState | null>(null);
  const [transfers, setTransfers] = useState<TransferView[]>([]);
  /** cópias das abas de arquivos, por aba */
  const [tabJobs, setTabJobs] = useState<Record<number, TabJobs>>({});
  /** linhas concluídas que o usuário tirou da fila */
  const [history, setHistory] = useState<HistRec[]>(loadHistory);
  useEffect(() => saveHistory(history), [history]);
  /** transferências já gravadas no histórico (chave da fila) e as que o usuário cancelou */
  const recorded = useRef(new Set<string>());
  const cancelledRsync = useRef(new Set<string>());
  /** última foto de cada cópia em andamento (para gravar se a aba fechar no meio) */
  const runSeen = useRef(new Map<string, HistRec>());
  /** fila de transferências aberta embaixo (barra de baixo, tecla t) */
  const [queueOpen, setQueueOpen] = useState(false);
  const [collecting, setCollecting] = useState<string[]>([]);
  const [sideWidth, setSideWidth] = useState(() => {
    const saved = Number(localStorage.getItem("sidebar-width"));
    return saved >= SIDE_MIN && saved <= SIDE_MAX ? saved : SIDE_DEFAULT;
  });
  const [resizing, setResizing] = useState(false);
  /** menu "Arquivos" (SFTP/FTP) aberto (as teclas vão para ele) */
  const [xferMenu, setXferMenu] = useState(false);
  const update = useUpdate();

  /** Reiniciar para atualizar: com sessões ou transferências abertas, pergunta antes. */
  function restartToUpdate() {
    if (openCount > 0 || activeTransfers > 0) setModal({ kind: "update" });
    else void updateInstall();
  }

  /** Arrasta o divisor: a largura acompanha o mouse e fica salva para a próxima vez. */
  function startResize(e: React.PointerEvent<HTMLDivElement>) {
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    setResizing(true);
    const startX = e.clientX;
    const startW = sideWidth;
    let width = startW;
    const move = (ev: PointerEvent) => {
      width = Math.min(SIDE_MAX, Math.max(SIDE_MIN, startW + ev.clientX - startX));
      setSideWidth(width);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
      setResizing(false);
      localStorage.setItem("sidebar-width", String(width));
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  }
  const [, setNow] = useState(0);
  const [closing, setClosing] = useState<number[]>([]);
  const terms = useRef<Record<number, TermHandle | RdpHandle | null>>({});
  const nextKey = useRef(0);
  const search = useRef<HTMLInputElement>(null);

  const setStatus = (msg: string, error = false) =>
    setToasts((ts) => {
      const at = Date.now();
      // a mesma mensagem repetida só renova a que já está na tela
      const rest = ts.filter((x) => x.msg !== msg);
      return [...rest, { id: ++toastSeq, msg, at, error }].slice(-TOAST_MAX);
    });
  /** A notificação sai com animação (classe `out`) e só depois é removida. */
  const dismiss = (id: number) => {
    setToasts((ts) => ts.map((x) => (x.id === id ? { ...x, out: true } : x)));
    window.setTimeout(() => setToasts((ts) => ts.filter((x) => x.id !== id)), 180);
  };
  /** Notas editadas no detalhe: mesmo caminho do formulário (host_get + host_save). */
  async function saveNotes(alias: string, notes: string) {
    try {
      const form = await hostGet(alias);
      setHosts(await hostSave(alias, { ...form, notes }));
      return true;
    } catch (e) {
      report(e);
      return false;
    }
  }
  const report = (e: unknown) => setStatus(String(e), true);

  // relógio de 1 s: tempo de conexão, "há 5 min" e as notificações que somem sozinhas
  useEffect(() => {
    const timer = setInterval(() => {
      setNow((n) => n + 1);
      setToasts((ts) => {
        const gone = ts.filter((x) => !x.out && Date.now() - x.at >= (x.error ? TOAST_ERROR_MS : TOAST_MS));
        if (!gone.length) return ts;
        gone.forEach((x) => window.setTimeout(() => setToasts((l) => l.filter((y) => y.id !== x.id)), 180));
        return ts.map((x) => (gone.includes(x) ? { ...x, out: true } : x));
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // RDP e rsync rodam no Rust: a janela pergunta o estado de tempos em tempos
  const tickRef = useRef<() => void>(() => {});
  tickRef.current = () => {
    tick()
      .then((r) => {
        setTransfers(r.transfers);
        for (const ev of r.events) setStatus(ev.msg);
        if (r.events.length)
          setHistory((h) =>
            pushHistory(
              h,
              r.events.map((ev, i): HistRec => {
                const cancelled = !ev.ok && cancelledRsync.current.delete(ev.alias);
                return {
                  id: `rsync:${ev.alias}:${Date.now()}:${i}`,
                  alias: ev.alias,
                  name: `${ev.alias} · rsync`,
                  where: ev.upload ? t("transfer.up") : t("transfer.down"),
                  upload: ev.upload,
                  size: ev.bytes,
                  state: ev.ok ? "done" : cancelled ? "cancelled" : "error",
                  error: ev.ok || cancelled ? undefined : ev.msg,
                  finishedAt: Date.now(),
                  rsync: true,
                };
              }),
            ),
          );
      })
      .catch(() => {});
  };
  const busyBackground = transfers.length > 0;
  useEffect(() => {
    const timer = setInterval(() => tickRef.current(), busyBackground ? 250 : 1000);
    return () => clearInterval(timer);
  }, [busyBackground]);

  useEffect(() => localStorage.setItem("sshdeck.panel", showPanel ? "1" : "0"), [showPanel]);
  // o menu "Arquivos" é do host selecionado: trocou de host, fecha
  useEffect(() => setXferMenu(false), [selected]);
  useEffect(() => {
    if (view === "session") setXferMenu(false);
  }, [view]);

  const grouped = layout === "groups";
  const activeSession = sessions[active] as Session | undefined;
  /** aba da conexão do host (SSH, RDP ou, nos hosts só de arquivos, a aba de arquivos do tipo);
   *  as do ssh-copy-id e as de arquivos abertas pelo card Arquivos não contam */
  const sessionOf = (alias: string) => {
    const proto = fileProto(hosts.find((h) => h.alias === alias)?.kind ?? "ssh");
    return sessions.findIndex(
      (s) =>
        s.alias === alias &&
        (proto ? s.kind === "files" && s.proto === proto : s.kind === "ssh" || s.kind === "rdp"),
    );
  };
  /** true = conectado, false = RDP ainda conectando, undefined = sem conexão */
  const connection = (alias: string) => {
    const pos = sessionOf(alias);
    return pos < 0 ? undefined : !sessions[pos].connecting;
  };
  /** segundos desde que a sessão do host abriu */
  const sinceOf = (alias: string) => {
    const pos = sessionOf(alias);
    return pos < 0 ? undefined : Math.floor((Date.now() - sessions[pos].started) / 1000);
  };

  /** hosts que passam na busca e no filtro rápido, na ordem da lista que veio do cofre */
  const matching = useMemo(() => {
    const q = query.toLowerCase();
    return hosts.filter(
      (h) =>
        !q ||
        h.alias.toLowerCase().includes(q) ||
        h.hostname.toLowerCase().includes(q) ||
        h.user.toLowerCase().includes(q),
    );
  }, [hosts, query]);
  /** Grupos automáticos por tipo, na ordem de KINDS; só os que têm hosts depois do filtro.
   *  Na lista simples não há grupos. */
  const groups = useMemo(
    () =>
      grouped
        ? KINDS.map((kind) => ({
            kind,
            hosts: matching.filter((h) => h.kind === kind),
            // com busca, os grupos com resultado abrem sozinhos
            open: !!query || !collapsed.has(kind),
          })).filter((g) => g.hosts.length > 0)
        : [],
    [grouped, matching, query, collapsed],
  );
  /** todos os hosts que passam no filtro, na ordem em que aparecem */
  const visible = useMemo(
    () => (grouped ? groups.flatMap((g) => g.hosts) : matching),
    [grouped, groups, matching],
  );
  /** os que aparecem na lista (grupo aberto): é por eles que as setas andam */
  const navList = useMemo(
    () => (grouped ? groups.flatMap((g) => (g.open ? g.hosts : [])) : matching),
    [grouped, groups, matching],
  );

  useEffect(() => localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...collapsed])), [collapsed]);

  function toggleGroup(kind: HostKind, open?: boolean) {
    setCollapsed((c) => {
      const next = new Set(c);
      if (open ?? next.has(kind)) next.delete(kind);
      else next.add(kind);
      return next;
    });
  }

  // a seleção aponta para um host que passa no filtro (de preferência um que aparece)
  const current = (visible.find((h) => h.alias === selected) ?? navList[0] ?? visible[0]) as
    | Host
    | undefined;
  const hostByAlias = (alias: string) => hosts.find((h) => h.alias === alias);
  const inSession = view === "session" && !!activeSession;
  const openCount = sessions.filter((s) => s.kind !== "copyid").length;

  // --- fila de transferências: rsync (tick) + cópias das abas de arquivos ---
  // A fila mostra só o que está rodando; o que termina (ou é cancelado, ou perde a aba) vai para o
  // histórico persistente, que só perde itens por "x" ou "Limpar histórico".
  const liveKeys = new Set(sessions.map((s) => s.key));
  const fileJobs = Object.entries(tabJobs).flatMap(([k, tj]) => tj.jobs.map((j) => ({ k: Number(k), tj, j })));
  const queue: QueueItem[] = [
    ...transfers.map(
      (x): QueueItem => ({
        key: `rsync:${x.alias}`,
        upload: x.upload,
        name: `${x.alias} · rsync`,
        where: x.upload ? t("transfer.up") : t("transfer.down"),
        percent: x.bytes ? x.percent : null,
        size: x.bytes,
        rate: x.bytes ? `${x.rate} · ${x.eta}` : t("ui.transfer_preparing"),
        state: "run",
        rsync: true,
      }),
    ),
    ...fileJobs
      .filter(({ k, j }) => liveKeys.has(k) && !j.finished)
      .map(
        ({ k, tj, j }): QueueItem => ({
          key: `f:${k}:${j.id}`,
          upload: j.upload,
          name: j.label,
          where: j.upload ? `${tj.alias}:${tail(j.dest)}` : tail(j.dest),
          arrow: true,
          percent: j.total ? Math.min(100, Math.floor((j.done / j.total) * 100)) : null,
          size: j.total ? `${fmtSize(j.done)} / ${fmtSize(j.total)}` : "",
          rate: j.total ? `${fmtSize(j.rate)}/s` : t("ui.transfer_preparing"),
          state: "run",
          jobId: j.id,
        }),
      ),
  ];
  const activeTransfers = queue.length;
  // transferência nova: a fila abre sozinha (fecha no rail ou com t)
  const prevActive = useRef(0);
  useEffect(() => {
    if (activeTransfers > prevActive.current) setQueueOpen(true);
    prevActive.current = activeTransfers;
  }, [activeTransfers]);

  const histRec = (alias: string, j: Job, state: HistRec["state"]): HistRec => ({
    id: `f:${alias}:${j.id}:${Date.now()}`,
    alias,
    name: j.label,
    where: j.upload ? `${alias}:${j.dest}` : j.dest,
    upload: j.upload,
    size: j.total ? fmtSize(j.total) : j.done ? fmtSize(j.done) : "",
    state,
    error: state === "error" ? (j.error ?? undefined) : undefined,
    finishedAt: Date.now(),
    localDir: j.upload ? undefined : j.dest,
  });
  // grava no histórico as cópias que terminaram e as que sumiram sem terminar (aba fechada)
  useEffect(() => {
    const recs: HistRec[] = [];
    const running = new Set<string>();
    for (const { k, tj, j } of fileJobs) {
      const key = `f:${k}:${j.id}`;
      if (j.finished) {
        if (recorded.current.has(key)) continue;
        recorded.current.add(key);
        runSeen.current.delete(key);
        recs.push(histRec(tj.alias, j, j.error ? "error" : j.cancelled ? "cancelled" : "done"));
      } else if (liveKeys.has(k)) {
        running.add(key);
        runSeen.current.set(key, histRec(tj.alias, j, "cancelled"));
      }
    }
    for (const [key, rec] of runSeen.current) {
      if (running.has(key) || recorded.current.has(key)) continue;
      recorded.current.add(key);
      runSeen.current.delete(key);
      recs.push(rec);
    }
    if (recs.length) setHistory((h) => pushHistory(h, recs));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabJobs, sessions]);

  function cancelQueued(x: QueueItem) {
    if (x.rsync) {
      cancelledRsync.current.add(x.key.slice("rsync:".length));
      void transferCancel(x.key.slice("rsync:".length));
    } else if (x.jobId !== undefined) void filesCancel(x.jobId);
  }

  useEffect(() => {
    if (sessions.length === 0) {
      setView("host");
      setTermFocus(false);
    }
    setActive((a) => Math.min(a, Math.max(sessions.length - 1, 0)));
  }, [sessions.length]);

  async function copy(h: Host) {
    try {
      setStatus(await copyPassword(h.alias));
    } catch (e) {
      report(e);
    }
  }

  function goToSession(pos: number) {
    if (!sessions[pos]) return;
    setActive(pos);
    setView("session");
    setSelected(sessions[pos].alias);
    setTermFocus(true);
  }

  /** Volta para os hosts (Ctrl+]): o host da sessão fica selecionado. */
  function backToHosts() {
    if (activeSession) setSelected(activeSession.alias);
    setView("host");
    setTermFocus(false);
  }

  function addTab(alias: string, kind: Session["kind"], proto?: FileProto) {
    setSessions((ss) => [
      ...ss,
      {
        key: nextKey.current++,
        alias,
        kind,
        proto,
        started: Date.now(),
        connecting: kind === "rdp" || kind === "files",
      },
    ]);
    setActive(sessions.length);
    setView("session");
    setSelected(alias);
    setTermFocus(true);
  }

  function connect(h: Host) {
    const pos = sessionOf(h.alias);
    if (pos >= 0) return goToSession(pos);
    const proto = fileProto(h.kind);
    if (proto) {
      // host só de arquivos: "Conectar" abre o navegador de arquivos
      pickFiles(h, proto);
      markUsed(h.alias).then(setHosts, () => {});
      return;
    }
    if (h.kind === "rdp") {
      // o RDP abre numa aba, como o SSH (IronRDP desenhando num canvas)
      if (!h.user) return setStatus(t("err.rdp_user"), true);
      setStatus(
        h.gateway
          ? t("st.rdp_opening_tunnel", { gw: h.gateway, alias: h.alias })
          : t("st.rdp_opening", { alias: h.alias }),
      );
      addTab(h.alias, "rdp");
      return;
    }
    addTab(h.alias, "ssh");
    markUsed(h.alias)
      .then(setHosts)
      .catch((e) => setStatus(t("st.save_error", { err: String(e) }), true));
    // 1ª conexão: pergunta se pode coletar as informações do servidor
    if (h.sysinfoAllowed === null && !modal) setModal({ kind: "sysinfo", alias: h.alias });
  }

  function copyId(h: Host) {
    if (h.kind !== "ssh") return setStatus(t("st.ssh_only"));
    addTab(h.alias, "copyid");
  }

  function collect(alias: string) {
    const h = hostByAlias(alias);
    if (!h || collecting.includes(alias)) return;
    if (h.kind !== "ssh") return setStatus(t("st.sysinfo_ssh_only"));
    setCollecting((c) => [...c, alias]);
    setStatus(t("st.sysinfo_started", { alias }));
    sysinfoCollect(alias)
      .then((list) => {
        setHosts(list);
        setStatus(t("st.sysinfo_ok", { alias }));
      }, report)
      .finally(() => setCollecting((c) => c.filter((a) => a !== alias)));
  }

  function openTransfer(h: Host) {
    if (h.kind !== "ssh") return setStatus(t("st.ssh_only"));
    if (transfers.some((x) => x.alias === h.alias))
      return setStatus(t("st.transfer_busy", { alias: h.alias }));
    setModal({ kind: "transfer", alias: h.alias });
  }

  /** Abre (ou mostra) o navegador de arquivos do protocolo. */
  function pickFiles(h: Host, c: FileProto) {
    setXferMenu(false);
    const pos = sessions.findIndex((s) => s.alias === h.alias && s.kind === "files" && s.proto === c);
    if (pos >= 0) return goToSession(pos);
    setStatus(t("files.opening", { proto: c.toUpperCase(), alias: h.alias }));
    addTab(h.alias, "files", c);
  }

  /** Card "Arquivos" de um host SSH (SFTP/FTP): mostra o host e abre o menu. */
  function openFilesMenu(h: Host) {
    setSelected(h.alias);
    setView("host");
    setTermFocus(false);
    setXferMenu(true);
  }

  /** As ações dos cards do detalhe e da paleta. */
  function runCap(h: Host, id: CapId) {
    if (id === "connect") connect(h);
    else if (id === "files") openFilesMenu(h);
    else if (id === "smb") pickFiles(h, "smb");
    else if (id === "rsync") openTransfer(h);
    else if (id === "copy") void copy(h);
    else if (id === "copyid") copyId(h);
    else if (id === "collect") collect(h.alias);
    else if (id === "typepw") typePw(h.alias);
  }

  function closeSession(alias: string) {
    const pos = sessionOf(alias);
    if (pos < 0) return;
    const s = sessions[pos];
    setSessions((ss) =>
      ss.filter((x) => x.key !== s.key && !(x.alias === alias && (x.kind === "ssh" || x.kind === "rdp"))),
    );
    setView("host");
    setTermFocus(false);
    setStatus(
      s.kind === "files"
        ? t("files.disconnected", { proto: s.proto!.toUpperCase(), alias })
        : s.kind === "rdp"
          ? t("st.rdp_closed", { alias })
          : t("st.session_closed", { alias }),
    );
  }

  /** abas RDP já tiradas pelo app (aviso de certificado): o "fim" delas não vira mensagem */
  const rdpDropped = useRef(new Set<number>());

  /** O que a sessão RDP conta: conectou, certificado, fim. */
  function onRdpEvent(key: number, alias: string, ev: RdpEvent) {
    const drop = () => setSessions((ss) => ss.filter((x) => x.key !== key));
    if (ev.type === "connected") {
      setSessions((ss) => ss.map((x) => (x.key === key ? { ...x, connecting: false } : x)));
      setStatus(t("st.rdp_connected", { alias }));
      markUsed(alias).then(setHosts, () => {});
    } else if (ev.type === "certNew") {
      // 1ª conexão: guarda o certificado para comparar nas próximas
      rdpCertSave(alias, ev.fingerprint).then(setHosts, report);
    } else if (ev.type === "certChanged") {
      rdpDropped.current.add(key);
      drop();
      setModal({ kind: "cert", alias, fingerprint: ev.fingerprint });
    } else if (ev.type === "ended") {
      // a aba pode já ter saído pelo aviso de certificado
      if (rdpDropped.current.delete(key)) return;
      drop();
      setStatus(
        ev.error
          ? t("st.rdp_error", { alias, err: ev.error })
          : t("st.rdp_closed", { alias }),
      );
    }
  }

  /** O × da pílula: ela encolhe e some (classe `closing`) antes de a sessão ser fechada de fato. */
  function closeTabAnimated(key: number) {
    if (closing.includes(key)) return;
    setClosing((c) => [...c, key]);
    window.setTimeout(() => {
      closeTab(key);
      setClosing((c) => c.filter((k) => k !== key));
    }, 160);
  }

  function closeTab(key: number) {
    const s = sessions.find((x) => x.key === key);
    if (!s) return;
    if (s.kind === "ssh") return closeSession(s.alias);
    setSessions((ss) => ss.filter((x) => x.key !== key));
  }

  function sessionEnded(key: number) {
    const s = sessions.find((x) => x.key === key);
    if (!s) return;
    if (s.kind === "copyid") {
      // a aba fica aberta para mostrar o resultado; fecha no ×
      setSessions((ss) => ss.map((x) => (x.key === key ? { ...x, ended: true } : x)));
      return;
    }
    setSessions((ss) => ss.filter((x) => x.key !== key));
    setStatus(t("st.sessions_ended", { list: s.alias }));
  }

  function typePw(alias: string) {
    const pos = sessionOf(alias);
    const id = pos >= 0 ? terms.current[sessions[pos].key]?.id() : null;
    if (id == null) return;
    const typed = sessions[pos].kind === "rdp" ? rdpTypePassword(id, alias) : typePassword(id, alias);
    typed.then(setStatus, report);
    setTermFocus(true);
  }

  function requestQuit() {
    if (openCount || activeTransfers) setModal({ kind: "quit" });
    else void getCurrentWindow().close();
  }

  /** Escolher um host na lista: mostra os detalhes dele (Enter vai para a sessão). */
  function select(alias: string) {
    setSelected(alias);
    setView("host");
  }

  /** Anda pelos hosts que aparecem (os grupos recolhidos ficam de fora). */
  function move(delta: number) {
    const n = navList.length;
    if (!n) return;
    const i = navList.findIndex((h) => h.alias === current?.alias);
    if (i < 0) return select(navList[delta > 0 ? 0 : n - 1].alias);
    select(navList[(i + delta + n) % n].alias);
  }

  function importHosts() {
    hostsImport().then(({ added, hosts: list }) => {
      setHosts(list);
      setStatus(added ? t("st.imported", { n: added }) : t("st.import_none"));
    }, (e) => setStatus(t("st.import_error", { err: String(e) }), true));
  }

  async function pickLang(code: string) {
    setModal(null);
    try {
      const msg = await setLang(code);
      await loadTranslations();
      setHosts([...hosts]); // redesenha com os textos novos
      setStatus(msg);
    } catch (e) {
      report(e);
    }
  }

  /** Ctrl+K vale em todo lugar, menos com o foco num terminal ou no RDP (lá vai para o servidor). */
  const paletteBlocked = inSession && termFocus && activeSession!.kind !== "files";

  function onKey(e: KeyboardEvent) {
    if (modal) return; // a janela modal trata as próprias teclas
    const ctrl = e.ctrlKey,
      alt = e.altKey,
      shift = e.shiftKey,
      k0 = e.key;
    if (ctrl && !alt && !shift && e.code === "KeyK" && !paletteBlocked) {
      e.preventDefault();
      e.stopPropagation();
      setXferMenu(false);
      setModal({ kind: "palette" });
      return;
    }
    if (xferMenu) return; // o menu Arquivos trata as próprias teclas
    let handled = true;
    const back = ctrl && (e.code === "BracketRight" || k0 === "]");

    if (isTyping(e)) {
      return; // a busca trata as próprias teclas
    } else if (alt && e.code === "KeyI") {
      setShowPanel((p) => !p);
    } else if (inSession && termFocus && activeSession!.ended) {
      // aba do ssh-copy-id que já terminou: Enter/Esc fecham
      if (k0 === "Enter" || k0 === "Escape") closeTab(activeSession!.key);
      else if (back) backToHosts();
      else handled = false;
    } else if (inSession && termFocus && activeSession!.kind === "files") {
      // o navegador de arquivos trata as próprias teclas; aqui só a volta e a troca de aba
      if (back) backToHosts();
      else if (alt && e.key === "ArrowLeft") goToSession((active + sessions.length - 1) % sessions.length);
      else if (alt && e.key === "ArrowRight") goToSession((active + 1) % sessions.length);
      else handled = false;
    } else if (inSession && termFocus && activeSession!.kind === "rdp") {
      // no RDP quase tudo vai para o Windows; só a volta aos hosts e o Alt+P ficam aqui
      if (back) backToHosts();
      else if (alt && e.code === "KeyP") typePw(activeSession!.alias);
      else handled = false;
    } else if (inSession && termFocus) {
      if (back || (ctrl && e.key === "5")) backToHosts();
      else if (alt && e.code === "KeyP") typePw(activeSession!.alias);
      else if (alt && e.key === "ArrowLeft") goToSession((active + sessions.length - 1) % sessions.length);
      else if (alt && e.key === "ArrowRight") goToSession((active + 1) % sessions.length);
      else if (shift && (e.key === "PageUp" || e.key === "PageDown"))
        (terms.current[activeSession!.key] as TermHandle | null)?.scroll(e.key === "PageUp" ? 1 : -1);
      else handled = false; // o resto vai para o ssh
    } else {
      const k = e.key;
      if (ctrl || alt) handled = false;
      else if (k === "q") requestQuit();
      else if (k === "Escape") {
        if (query) setQuery("");
        else if (inSession) backToHosts();
        else requestQuit();
      } else if (k === "ArrowDown" || k === "j") move(1);
      else if (k === "ArrowUp" || k === "k") move(-1);
      else if ((k === "Home" || k === "g") && navList.length) select(navList[0].alias);
      else if ((k === "End" || k === "G") && navList.length) select(navList[navList.length - 1].alias);
      else if ((k === "ArrowLeft" || k === "ArrowRight") && current && !query && grouped)
        // ←/→ recolhem/abrem o grupo do host selecionado
        toggleGroup(current.kind, k === "ArrowRight");
      else if (k === "/") {
        setView("host");
        setTimeout(() => search.current?.focus());
      } else if (k === "Tab" && sessions.length) goToSession(active);
      else if (k === "t") setQueueOpen((o) => !o);
      else if (k === "a") setModal({ kind: "form", editing: null });
      else if (k === "i") importHosts();
      else if (k === "L") setModal({ kind: "lang" });
      else if (k === "P") setModal({ kind: "rekey" });
      else if (k === "?") setModal({ kind: "help" });
      else if (k === "T") setModal({ kind: "appearance" });
      else if (k === ",") setModal({ kind: "settings" });
      else if (!current) handled = false;
      else if (k === "Enter" || k === "s") connect(current);
      else if (k === "x") closeSession(current.alias);
      else if (k === "c" || k === "y") void copy(current);
      else if (k === "e") setModal({ kind: "form", editing: current.alias });
      else if (k === "d" || k === "Delete") setModal({ kind: "delete", alias: current.alias });
      else if (k === "K") copyId(current);
      else if (k === "r") openTransfer(current);
      else if (k === "f" && current.kind === "ssh") openFilesMenu(current);
      else if (k === "f" && current.kind === "rdp") pickFiles(current, "smb");
      else if (k === "U") collect(current.alias);
      else handled = false;
    }

    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  }

  // captura antes do xterm: os atalhos do sshdeck não chegam ao ssh
  const keyRef = useRef(onKey);
  keyRef.current = onKey;
  useEffect(() => {
    const listener = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", listener, true);
    return () => window.removeEventListener("keydown", listener, true);
  }, []);

  function onSearchKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") {
      setQuery("");
      e.currentTarget.blur();
    } else if (e.key === "Enter") {
      e.currentTarget.blur();
      if (current) connect(current);
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.currentTarget.blur();
      move(e.key === "ArrowDown" ? 1 : -1);
    } else return;
    e.preventDefault();
  }

  // barra de status: até 4 dicas do contexto atual
  const hints: [string, string][] =
    inSession && termFocus && activeSession!.kind === "files"
      ? [
          ...(activeSession!.proto === "sftp" ? [["Ctrl `", t("files.h_term")] as [string, string]] : []),
          ["F5", t("files.h_copy")],
          ...(activeSession!.proto === "smb"
            ? [["Ctrl C / V", t("files.h_clipboard")] as [string, string]]
            : []),
          ["Tab", t("files.h_side")],
          ["Ctrl ]", t("h.back")],
        ]
      : inSession && termFocus && activeSession!.kind === "rdp"
        ? [
            ["Alt P", t("h.type_pw")],
            ["Ctrl ]", t("h.back")],
          ]
        : inSession && termFocus
          ? [
              ["Alt P", t("h.type_pw")],
              ["Alt ←/→", t("h.switch_session")],
              ["Ctrl ]", t("h.back")],
            ]
          : [["?", t("gui.shortcuts").toLowerCase()]];

  const panelHost = activeSession && hostByAlias(activeSession.alias);
  const modalHost = (alias: string) => hostByAlias(alias);
  const ctxOf = (h: Host) => ({
    connection: connection(h.alias),
    since: sinceOf(h.alias),
    collecting: collecting.includes(h.alias),
    transfer: transfers.find((x) => x.alias === h.alias),
  });

  /** Itens da paleta Ctrl+K: hosts, ações do host atual e do app. */
  function paletteItems(): PaletteItem[] {
    const items: PaletteItem[] = hosts.map((h) => ({
      id: `host:${h.alias}`,
      group: "hosts",
      icon: KIND_ICON[h.kind],
      tone: `k-${h.kind}`,
      title: h.alias,
      sub: `${h.user ? `${h.user}@` : ""}${h.hostname}`,
      search: `${h.alias} ${h.hostname} ${h.user} ${h.kind}`,
      rank: (sessionOf(h.alias) >= 0 ? 1e12 : 0) + (h.lastUsed ?? 0),
      run: (shiftKey) => {
        setQuery("");
        if (shiftKey) select(h.alias);
        else {
          setSelected(h.alias);
          connect(h);
        }
      },
    }));
    if (current) {
      const h = current;
      for (const c of capabilities(h, ctxOf(h)))
        items.push({
          id: `cap:${c.id}`,
          group: "actions",
          icon: c.icon,
          title: c.title,
          sub: c.desc,
          key: c.key,
          disabled: c.disabled,
          search: `${c.title} ${c.desc}`,
          run: () => runCap(h, c.id),
        });
      if (connection(h.alias) !== undefined)
        items.push({
          id: "host:disconnect",
          group: "actions",
          icon: ICON.power,
          title: t("gui.disconnect"),
          key: "x",
          search: t("gui.disconnect"),
          run: () => closeSession(h.alias),
        });
      items.push({
        id: "host:edit",
        group: "actions",
        icon: ICON.edit,
        title: t("gui.edit"),
        key: "e",
        search: t("gui.edit"),
        run: () => setModal({ kind: "form", editing: h.alias }),
      });
    }
    const app: [string, string, string, string, () => void][] = [
      ["new", ICON.plus, t("gui.new_host"), "a", () => setModal({ kind: "form", editing: null })],
      ["theme", ICON.palette, t("pal.theme"), "T", () => setModal({ kind: "appearance" })],
      ["lang", ICON.language, t("gui.language"), "L", () => setModal({ kind: "lang" })],
      ["import", ICON.import, t("gui.import"), "i", importHosts],
      ["queue", ICON.transfer, t("gui.transfers"), "t", () => setQueueOpen((o) => !o)],
      ["rekey", ICON.key, t("gui.change_master"), "P", () => setModal({ kind: "rekey" })],
      ["help", ICON.question, t("gui.shortcuts"), "?", () => setModal({ kind: "help" })],
      ["settings", ICON.gear, t("gui.settings"), ",", () => setModal({ kind: "settings" })],
      ["about", ICON.info, t("gui.about"), "", () => setModal({ kind: "about" })],
    ];
    for (const [id, icon, title, key, run] of app)
      items.push({ id: `app:${id}`, group: "app", icon, title, key, search: title, run: () => run() });
    return items;
  }

  const hostRow = (h: Host) => (
    <HostItem
      key={h.alias}
      h={h}
      selected={h.alias === current?.alias}
      connection={connection(h.alias)}
      onClick={() => {
        select(h.alias);
        setTermFocus(false);
      }}
      onOpen={() => connect(h)}
    />
  );

  const goHosts = () => {
    setView("host");
    setTermFocus(false);
  };
  const runningItems = queue.filter((x) => x.state === "run");
  const firstRun = runningItems[0] as QueueItem | undefined;

  useEffect(() => {
    const go = () => document.querySelector(".ptab.on")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    go();
    const id = window.setTimeout(go, 150);
    return () => window.clearTimeout(id);
  }, [active, inSession, sessions.length]);

  return (
    <div className={`app${resizing ? " resizing" : ""}${queueOpen ? " queue-open" : ""}`}>
      <header className="topbar">
        <span className="word" aria-hidden>
          ssh<span>deck</span>
        </span>
        <div className="ptabs" role="tablist">
          <div
            role="tab"
            aria-selected={!inSession}
            className={`ptab${!inSession ? " on" : ""}`}
            title={`${t("rail.hosts")}${inSession ? " (Ctrl+])" : ""}`}
            onMouseDown={goHosts}
          >
            <span className="nf ti">{ICON.home}</span>
            <span className="label">{t("rail.hosts")}</span>
          </div>
          {sessions.map((s, i) => {
            const h = hostByAlias(s.alias);
            const isActive = inSession && i === active;
            const copyid = s.kind === "copyid";
            const files = s.kind === "files";
            const proto = (s.proto ?? "").toUpperCase();
            return (
              <div
                key={s.key}
                role="tab"
                aria-selected={isActive}
                className={`ptab k-${copyid ? "copyid" : files ? (s.proto ?? "sftp") : (h?.kind ?? "ssh")}${isActive ? " on" : ""}${s.ended ? " ended" : ""}${closing.includes(s.key) ? " closing" : ""}`}
                title={copyid ? `ssh-copy-id ${s.alias}` : files ? `${proto} ${s.alias}` : `${(h?.kind ?? "ssh").toUpperCase()} ${s.alias}`}
                onMouseDown={() => goToSession(i)}
              >
                <span className={`live${s.ended ? " off" : s.connecting ? " wait" : ""}`} />
                <span className="nf ti">
                  {copyid ? ICON.key : files ? (s.proto === "smb" ? ICON.folderOpen : KIND_ICON[s.proto ?? "sftp"]) : KIND_ICON[h?.kind ?? "ssh"]}
                </span>
                <span className="label">{s.alias}</span>
                {(files || copyid) && <span className="tsub">{copyid ? "ssh-copy-id" : proto}</span>}
                <span
                  className="x"
                  role="button"
                  title={`${t("gui.close")} (x)`}
                  onMouseDown={(e) => e.stopPropagation()}
                  onClick={() => closeTabAnimated(s.key)}
                >
                  {ICON.close}
                </span>
              </div>
            );
          })}
        </div>
        <button className="tsearch" onClick={() => setModal({ kind: "palette" })}>
          <span className="nf">{ICON.search}</span>
          <span className="ph">{t("top.cmd")}</span>
          <kbd>Ctrl K</kbd>
        </button>
        {inSession && (scrollback[activeSession!.key] ?? 0) > 0 && (
          <span className="history-tag">{t("ui.history", { n: scrollback[activeSession!.key] })}</span>
        )}
        {inSession && (activeSession!.kind === "ssh" || activeSession!.kind === "rdp") && (
          <button
            className={`ticon${showPanel ? " on" : ""}`}
            title={`${t("gui.panel")} (Alt+I)`}
            onClick={() => setShowPanel((p) => !p)}
          >
            {ICON.panel}
          </button>
        )}
        <button
          className={`ticon${modal?.kind === "appearance" ? " on" : ""}`}
          title={`${t("gui.appearance")} (T)`}
          aria-label={t("gui.appearance")}
          onClick={() => setModal({ kind: "appearance" })}
        >
          {ICON.palette}
        </button>
        <button
          className={`ticon${modal?.kind === "settings" ? " on" : ""}`}
          title={`${t("gui.settings")} (,)`}
          aria-label={t("gui.settings")}
          onClick={() => setModal({ kind: "settings" })}
        >
          {ICON.gear}
        </button>
      </header>

      <div className="body">
        {!inSession && (
          <>
            <aside className="hostlist" style={{ width: sideWidth }}>
              <label className="hl-filter">
                <span className="nf">{ICON.search}</span>
                <input
                  ref={search}
                  value={query}
                  placeholder={t("list.filter")}
                  spellCheck={false}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={onSearchKey}
                />
                {!query && <kbd>/</kbd>}
              </label>
              <div className="host-list">
                {grouped
                  ? groups.map((g) => (
                      <div className={`host-group k-${g.kind}${g.open ? " open" : ""}`} key={g.kind}>
                        <button
                          className="group-head"
                          title={g.open ? t("gui.group_collapse") : t("gui.group_expand")}
                          disabled={!!query}
                          onClick={() => toggleGroup(g.kind)}
                        >
                          <span className="chev">{g.open ? ICON.chevronDown : ICON.chevronRight}</span>
                          <span className="group-name">{KIND_LABEL[g.kind]}</span>
                          <span className="group-count">{g.hosts.length}</span>
                        </button>
                        {g.open && g.hosts.map(hostRow)}
                      </div>
                    ))
                  : matching.map(hostRow)}
                {visible.length === 0 && (
                  <div className="empty-list">{hosts.length ? t("ui.no_match") : t("gui.select_host")}</div>
                )}
                <button className="new-host" title="a" onClick={() => setModal({ kind: "form", editing: null })}>
                  <span className="nf">{ICON.plus}</span>
                  {t("gui.new_host")}
                </button>
              </div>
            </aside>
            <div
              className="splitter"
              onPointerDown={startResize}
              onDoubleClick={() => {
                setSideWidth(SIDE_DEFAULT);
                localStorage.removeItem("sidebar-width");
              }}
            />
          </>
        )}

        <main className="main">
            <div className="content">
              {/* os terminais ficam montados mesmo escondidos, para as sessões não caírem */}
              <div className="term-area" style={{ display: inSession ? "block" : "none" }}>
                {sessions.map((s, i) =>
                  s.kind === "files" ? (
                    <FilesTab
                      key={s.key}
                      alias={s.alias}
                      proto={s.proto!}
                      visible={inSession && i === active}
                      focused={termFocus && !modal}
                      onStatus={setStatus}
                      onJobs={(jobs) => setTabJobs((m) => ({ ...m, [s.key]: { alias: s.alias, jobs } }))}
                      onReady={() => {
                        setSessions((ss) => ss.map((x) => (x.key === s.key ? { ...x, connecting: false } : x)));
                        setStatus(t("files.connected", { proto: s.proto!.toUpperCase(), alias: s.alias }));
                      }}
                      onFail={(err) => {
                        setSessions((ss) => ss.filter((x) => x.key !== s.key));
                        setStatus(t("files.open_failed", { proto: s.proto!.toUpperCase(), alias: s.alias, err }), true);
                      }}
                      onDisconnect={() => {
                        // fecha a aba e volta para a tela do host
                        setSessions((ss) => ss.filter((x) => x.key !== s.key));
                        select(s.alias);
                        setTermFocus(false);
                        setStatus(t("files.disconnected", { proto: s.proto!.toUpperCase(), alias: s.alias }));
                      }}
                      onClick={() => setTermFocus(true)}
                    />
                  ) : s.kind === "rdp" ? (
                    <RdpTab
                      key={s.key}
                      ref={(h) => {
                        terms.current[s.key] = h;
                      }}
                      alias={s.alias}
                      resolution={hostByAlias(s.alias)?.resolution ?? ""}
                      visible={inSession && i === active}
                      focused={termFocus && !modal}
                      onEvent={(ev) => onRdpEvent(s.key, s.alias, ev)}
                      onClick={() => setTermFocus(true)}
                    />
                  ) : (
                    <Terminal
                      key={s.key}
                      ref={(h) => {
                        terms.current[s.key] = h;
                      }}
                      alias={s.alias}
                      kind={s.kind}
                      visible={inSession && i === active}
                      focused={termFocus && !modal}
                      onExit={() => sessionEnded(s.key)}
                      onScrollback={(n) => setScrollback((m) => ({ ...m, [s.key]: n }))}
                      onClick={() => setTermFocus(true)}
                    />
                  ),
                )}
                {inSession && activeSession.connecting && activeSession.kind === "rdp" && (
                  <div className="rdp-wait">
                    <Connecting
                      icon={ICON.rdp}
                      title={t("info.connecting_to", { alias: activeSession.alias })}
                      sub={panelHost ? `${panelHost.user ? `${panelHost.user}@` : ""}${panelHost.hostname}:${panelHost.port}` : undefined}
                    />
                  </div>
                )}
              </div>
              {inSession && showPanel && panelHost && (activeSession.kind === "ssh" || activeSession.kind === "rdp") && (
                <SessionPanel
                  h={panelHost}
                  session={activeSession}
                  onTypePw={() => typePw(panelHost.alias)}
                  onCopy={() => copy(panelHost)}
                  onSmb={() => pickFiles(panelHost, "smb")}
                  onDisconnect={() => closeSession(panelHost.alias)}
                />
              )}
              {!inSession &&
                (current ? (
                  <HostDetail
                    h={current}
                    ctx={ctxOf(current)}
                    xferMenu={xferMenu}
                    onXferMenu={setXferMenu}
                    onPickFiles={(c) => pickFiles(current, c)}
                    onCap={(id) => runCap(current, id)}
                    onEdit={() => setModal({ kind: "form", editing: current.alias })}
                    onDelete={() => setModal({ kind: "delete", alias: current.alias })}
                    onDisconnect={() => closeSession(current.alias)}
                    onCopyText={(text) =>
                      clipWrite(text).then(
                        () => true,
                        (e) => (report(e), false),
                      )
                    }
                    onSaveNotes={(notes) => saveNotes(current.alias, notes)}
                  />
                ) : (
                  <div className="placeholder">
                    <div className="empty-state">
                      <p>{hosts.length ? t("gui.select_host") : t("ui.empty").split("\n")[0]}</p>
                      {!hosts.length && (
                        <div className="actions">
                          <button
                            className="btn primary"
                            onClick={() => setModal({ kind: "form", editing: null })}
                          >
                            <span className="nf">{ICON.plus}</span> {t("gui.new_host")}
                          </button>
                          <button className="btn" onClick={importHosts}>
                            <span className="nf">{ICON.import}</span> {t("gui.import")}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </main>
        </div>

      {queueOpen && (
        <TransferQueue
          items={queue}
          history={history}
          onCancel={cancelQueued}
          onDismiss={(r) => setHistory((h) => h.filter((x) => x.id !== r.id))}
          onClear={() => setHistory([])}
          onOpenFolder={(r) => r.localDir && void openFolder(r.localDir).catch((e) => setStatus(String(e), true))}
          onClose={() => setQueueOpen(false)}
        />
      )}

      <footer className="statusbar">
        <span>
          {t("gui.hosts_n", { n: hosts.length })}
          {openCount > 0 && ` · ${t("sb.sessions", { n: openCount })}`}
        </span>
        <button
          className={`sb-xfer${queueOpen ? " on" : ""}`}
          title={`${t("gui.transfers")} (t)`}
          onClick={() => setQueueOpen((o) => !o)}
        >
          <span className="nf">{firstRun ? (firstRun.upload ? ICON.upload : ICON.download) : ICON.transfer}</span>
          {firstRun ? (
            <>
              <span className="sb-name">
                {firstRun.name}
                {runningItems.length > 1 && ` +${runningItems.length - 1}`}
              </span>
              <span className={`sb-bar${firstRun.percent === null ? " indet" : ""}`}>
                <i style={{ width: `${firstRun.percent ?? 0}%` }} />
              </span>
              <span className="sb-pct">{firstRun.percent !== null ? `${firstRun.percent}%` : ""}</span>
            </>
          ) : (
            t("gui.transfers")
          )}
        </button>
        <span className="right">
          <UpdatePill s={update} onRestart={restartToUpdate} />
          {hints.map(([k, d]) => (
            <span
              className="hint"
              key={k}
              style={k === "?" ? { cursor: "pointer" } : undefined}
              onClick={k === "?" ? () => setModal({ kind: "help" }) : undefined}
            >
              <kbd>{k}</kbd> {d}
            </span>
          ))}
        </span>
      </footer>

      <div className="toasts" aria-live="polite">
        {toasts.map((x) => (
          <div key={x.id} className={`toast${x.error ? " error" : ""}${x.out ? " out" : ""}`} role={x.error ? "alert" : "status"}>
            <span className="nf">{x.error ? ICON.warnCircle : ICON.info}</span>
            <span className="toast-msg">{x.msg}</span>
            <button className="icon-btn" title={t("gui.close")} onClick={() => dismiss(x.id)}>
              <span className="nf">{ICON.close}</span>
            </button>
          </div>
        ))}
      </div>

      {modal?.kind === "palette" && (
        <CommandPalette
          items={paletteItems()}
          actionsTitle={current ? t("pal.actions", { alias: current.alias }) : t("pal.hosts")}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "quit" && (
        <Confirm
          title={t("ui.quit_title")}
          text={[
            openCount ? t("ui.quit_q", { n: openCount }) : "",
            activeTransfers ? t("ui.quit_transfers_q", { n: activeTransfers }) : "",
          ]
            .filter(Boolean)
            .join("\n")}
          yes={t("gui.quit")}
          danger
          onYes={() => void getCurrentWindow().close()}
          onNo={() => setModal(null)}
        />
      )}
      {modal?.kind === "form" && (
        <HostFormModal
          editing={modal.editing}
          hosts={hosts}
          onClose={() => setModal(null)}
          onSaved={(list, alias) => {
            setHosts(list);
            setModal(null);
            setQuery("");
            setSelected(alias);
            setView("host");
            setStatus(t("st.saved", { alias }));
          }}
        />
      )}
      {modal?.kind === "delete" && (
        <Confirm
          title={t("ui.delete_title")}
          text={t("ui.delete_q", { alias: modal.alias })}
          yes={t("gui.delete")}
          danger
          onNo={() => setModal(null)}
          onYes={() => {
            const alias = modal.alias;
            setModal(null);
            hostDelete(alias).then((list) => {
              setHosts(list);
              setStatus(t("st.removed", { alias }));
            }, report);
          }}
        />
      )}
      {modal?.kind === "sysinfo" && (
        <Confirm
          title={t("ui.sysinfo_title")}
          text={t("ui.sysinfo_q", { alias: modal.alias })}
          yes={t("gui.collect_yes")}
          no={t("gui.not_now")}
          onNo={() => {
            sysinfoAllow(modal.alias, false).then(setHosts, report);
            setModal(null);
          }}
          onYes={() => {
            const alias = modal.alias;
            setModal(null);
            sysinfoAllow(alias, true).then(setHosts, report);
            // espera a sessão aceitar a chave do servidor e a senha funcionar
            setTimeout(() => collect(alias), 5000);
          }}
        />
      )}
      {modal?.kind === "cert" && (
        <Confirm
          title={t("ui.cert_title")}
          text={t("gui.cert_q", { alias: modal.alias, thumb: modal.fingerprint })}
          yes={t("gui.trust")}
          no={t("gui.refuse")}
          onNo={() => {
            setStatus(t("st.cert_kept", { alias: modal.alias }));
            setModal(null);
          }}
          onYes={() => {
            const { alias, fingerprint } = modal;
            setModal(null);
            rdpCertSave(alias, fingerprint).then((list) => {
              setHosts(list);
              const h = list.find((x) => x.alias === alias);
              if (h) connect(h);
            }, report);
          }}
        />
      )}
      {modal?.kind === "transfer" && modalHost(modal.alias) && (
        <TransferModal
          host={modalHost(modal.alias)!}
          onClose={() => setModal(null)}
          onStarted={(msg) => {
            setModal(null);
            setStatus(msg);
            tickRef.current();
          }}
        />
      )}
      {modal?.kind === "lang" && <LangModal onPick={pickLang} onClose={() => setModal(null)} />}
      {modal?.kind === "rekey" && (
        <RekeyModal
          onClose={() => setModal(null)}
          onDone={(msg) => {
            setModal(null);
            setStatus(msg);
          }}
        />
      )}
      {modal?.kind === "help" && <HelpModal onClose={() => setModal(null)} />}
      {modal?.kind === "about" && <AboutModal update={update} onRestart={restartToUpdate} onClose={() => setModal(null)} />}
      {modal?.kind === "settings" && (
        <SettingsModal
          onClose={() => setModal(null)}
          onPick={(id) => {
            if (id === "import") {
              setModal(null);
              importHosts();
            } else setModal({ kind: id });
          }}
        />
      )}
      {modal?.kind === "appearance" && (
        <AppearanceModal
          theme={theme}
          layout={layout}
          mode={mode}
          onMode={(m) => {
            applyMode(m);
            setMode(m);
          }}
          onTheme={(id) => {
            applyTheme(id);
            setTheme(id);
          }}
          onLayout={(l) => {
            saveLayout(l);
            setLayout(l);
          }}
          onClose={() => setModal(null)}
        />
      )}
      {modal?.kind === "update" && (
        <Confirm
          title={t("gui.upd_title")}
          text={t("gui.upd_restart_q")}
          yes={t("gui.upd_restart")}
          onNo={() => setModal(null)}
          onYes={() => {
            setModal(null);
            void updateInstall();
          }}
        />
      )}
    </div>
  );
}

/** Linha da lista de hosts: avatar do tipo (com o ponto da conexão), alias, endereço e quando foi usado. */
function HostItem({
  h,
  selected,
  connection,
  onClick,
  onOpen,
}: {
  h: Host;
  selected: boolean;
  connection?: boolean;
  onClick: () => void;
  onOpen: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  return (
    <div
      ref={ref}
      className={`host-item k-${h.kind}${selected ? " sel" : ""}`}
      onMouseDown={onClick}
      onDoubleClick={onOpen}
      title={`${h.user ? `${h.user}@` : ""}${h.hostname}`}
    >
      <span className="nf hi">{KIND_ICON[h.kind]}</span>
      <span className="alias">{h.alias}</span>
      {connection !== undefined && <span className={`live${connection ? "" : " wait"}`} />}
      <span className="when">{connection !== undefined ? t("info.ago_now") : h.lastUsed ? agoShort(h.lastUsed) : ""}</span>
    </div>
  );
}

function serverRows(h: Host): Row[] | null {
  const i = h.sysinfo;
  if (!i) return null;
  return [
    [t("info.system"), i.os || "-", true],
    [t("info.hostname"), i.hostname || "-"],
    [t("info.kernel"), kernelText(i)],
    [t("info.hardware"), hardwareText(i) || "-"],
    [t("info.collected"), localDatetime(i.collected)],
  ];
}

/** Painel suspenso sobre o terminal/RDP (Alt+I). */
function SessionPanel({
  h,
  session,
  onTypePw,
  onCopy,
  onSmb,
  onDisconnect,
}: {
  h: Host;
  session: Session;
  onTypePw: () => void;
  onCopy: () => void;
  onSmb: () => void;
  onDisconnect: () => void;
}) {
  const server = serverRows(h);
  return (
    <aside className="info-panel">
      <div className="head">
        <KindBadge h={h} connection />
        <div>
          <div className="name">{h.alias}</div>
          <div className="time">
            {t("gui.connected_for", {
              t: elapsed(Math.floor((Date.now() - session.started) / 1000)),
            })}
          </div>
        </div>
      </div>

      <div className="buttons">
        <button className="btn" disabled={!h.hasPassword} onClick={onTypePw}>
          <span className="nf">{ICON.keyboard}</span> {t("gui.type_pw")} <kbd>Alt+P</kbd>
        </button>
        <button className="btn" disabled={!h.hasPassword} onClick={onCopy}>
          <span className="nf">{ICON.copy}</span> {t("gui.copy_pw")}
        </button>
        {h.kind === "rdp" && (
          <button className="btn" onClick={onSmb}>
            <span className="nf">{ICON.folderOpen}</span> {t("files.smb")}
          </button>
        )}
        <button className="btn danger" onClick={onDisconnect}>
          <span className="nf">{ICON.power}</span> {t("gui.disconnect")}
        </button>
      </div>

      <section className="card">
        <div className="card-label">
          <span className="nf">{ICON.key}</span>
          {t("gui.access")}
        </div>
        <KV rows={accessRows(h)} />
      </section>
      {server && (
        <section className="card">
          <div className="card-label">
            <span className="nf">{ICON.server}</span>
            {t("gui.server")}
          </div>
          <KV rows={server} />
        </section>
      )}
      {h.notes && (
        <section className="card">
          <div className="card-label">
            <span className="nf">{ICON.note}</span>
            {t("field.notes")}
          </div>
          <div className="notes">{h.notes}</div>
        </section>
      )}
    </aside>
  );
}
