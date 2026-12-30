import type { FileProto, Host, HostKind } from "./api";
import { t } from "./i18n";

// Ícones do Nerd Fonts (Font Awesome)
export const KEY_ICON = "\uf023"; // cadeado
export const SSH_ICON = "\uf120"; // terminal
export const RDP_ICON = "\uf17a"; // windows
export const DOT = "\uf444";
/** Ordem dos grupos na barra lateral e das opções do formulário. */
export const KINDS: HostKind[] = ["ssh", "rdp", "sftp", "ftp", "smb"];
export const KIND_ICON: Record<HostKind, string> = {
  ssh: SSH_ICON,
  rdp: RDP_ICON,
  sftp: "\uf0ec", // setas de troca
  ftp: "\uf0ee", // nuvem com upload
  smb: "\uf0a0", // disco
};
export const KIND_LABEL: Record<HostKind, string> = {
  ssh: "SSH",
  rdp: "RDP",
  sftp: "SFTP",
  ftp: "FTP",
  smb: "SMB",
};
/** Hosts só de arquivos: o protocolo do navegador de arquivos que o "Conectar" abre. */
export function fileProto(kind: HostKind): FileProto | null {
  return kind === "sftp" || kind === "ftp" || kind === "smb" ? kind : null;
}
export const ICON = {
  search: "\uf002",
  plus: "\uf067",
  close: "\uf00d",
  panel: "\uf0db",
  copy: "\uf0c5",
  keyboard: "\uf11c",
  edit: "\uf040",
  trash: "\uf1f8",
  transfer: "\uf0ec",
  key: "\uf084",
  refresh: "\uf021",
  plug: "\uf1e6",
  power: "\uf011",
  info: "\uf05a",
  ssh: "\uf120",
  rdp: "\uf17a",
  download: "\uf019",
  upload: "\uf093",
  check: "\uf00c",
  question: "\uf128",
  gear: "\uf013",
  language: "\uf1ab",
  import: "\uf0ed",
  spinner: "\uf110",
  folder: "\uf07b",
  folderOpen: "\uf07c",
  chevronRight: "\uf054",
  folderPlus: "\u{f0257}",
  file: "\uf15b",
  link: "\uf0c1",
  up: "\uf062",
  left: "\uf060",
  right: "\uf061",
  chevronDown: "\uf078",
  sortUp: "\uf0d8",
  sortDown: "\uf0d7",
  server: "\uf233",
  laptop: "\uf109",
  globe: "\uf0ac",
  palette: "\uf1fc", // pincel
  clock: "\uf017",
  note: "\uf249",
  code: "\uf121",
  list: "\uf03a",
  desktop: "\uf108",
  checkCircle: "\uf058",
  warnCircle: "\uf06a",
  history: "\uf1da",
  calendar: "\uf073",
  signIn: "\uf090",
  bolt: "\uf0e7",
  filter: "\uf0b0",
  home: "\uf015",
  sun: "\uf185",
  moon: "\uf186",
  branch: "\uf126",
  down: "\uf063",
  unlink: "\uf127",
  expand: "\uf065",
  compress: "\uf066",
};

/** "agora", "5 min", "3 h", "2 d", "1 sem": a coluna da direita da lista de hosts. */
export function agoShort(then: number) {
  const secs = Math.max(0, Math.floor(Date.now() / 1000) - then);
  if (secs < 60) return t("info.ago_now");
  if (secs < 3600) return t("ago.min", { n: Math.floor(secs / 60) });
  if (secs < 86400) return t("ago.h", { n: Math.floor(secs / 3600) });
  if (secs < 7 * 86400) return t("ago.d", { n: Math.floor(secs / 86400) });
  return t("ago.w", { n: Math.floor(secs / (7 * 86400)) });
}

/** "15/12 15:35" (data curta no fuso do sistema). */
export function shortDatetime(secs: number) {
  const d = new Date(secs * 1000);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Busca aproximada: as letras da busca aparecem na ordem (pontua começo de palavra e sequência). */
export function fuzzy(query: string, text: string): number | null {
  const q = query.toLowerCase().replace(/\s+/g, "");
  if (!q) return 0;
  const s = text.toLowerCase();
  const direct = s.indexOf(q);
  if (direct >= 0) return 1000 - direct * 2 - (s.length - q.length) * 0.1;
  let score = 0;
  let last = -1;
  for (const ch of q) {
    const i = s.indexOf(ch, last + 1);
    if (i < 0) return null;
    score += i === last + 1 ? 8 : 1;
    if (i === 0 || /[\s._\-@/:]/.test(s[i - 1])) score += 6;
    last = i;
  }
  // letras soltas espalhadas pelo texto não contam como achado
  return score >= q.length * 4 ? score : null;
}

/** Coluna "Extra": chave do SSH/SFTP ou domínio/túnel do RDP/SMB. */
export function extra(h: Host) {
  if (h.kind === "ssh" || h.kind === "sftp") return h.identityFile;
  const parts = [];
  if (h.domain) parts.push(t("ui.extra_domain", { d: h.domain }));
  if (h.gateway) parts.push(t("ui.extra_via", { gw: h.gateway }));
  return parts.join(" · ");
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "13/10/2026 ● 14:59:11", no fuso do sistema. */
export function localDatetime(secs: number) {
  const d = new Date(secs * 1000);
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${DOT} ${pad(
    d.getHours(),
  )}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** "há 5 min", "há 2 h", "há 3 dia(s)" */
export function ago(then: number) {
  const secs = Math.max(0, Math.floor(Date.now() / 1000) - then);
  if (secs < 60) return t("info.ago_now");
  if (secs < 3600) return t("info.ago_min", { n: Math.floor(secs / 60) });
  if (secs < 86400) return t("info.ago_h", { n: Math.floor(secs / 3600) });
  return t("info.ago_d", { n: Math.floor(secs / 86400) });
}

export function elapsed(secs: number) {
  if (secs < 60) return `${secs}s`;
  if (secs < 3600) return `${Math.floor(secs / 60)}m ${pad(secs % 60)}s`;
  return `${Math.floor(secs / 3600)}h ${pad(Math.floor((secs % 3600) / 60))}m`;
}

/** Kernel sem repetir a arquitetura quando ela já está no nome. */
export function kernelText(i: { kernel: string; arch: string }) {
  return i.kernel.endsWith(i.arch) ? i.kernel : `${i.kernel} (${i.arch})`;
}

export function hardwareText(i: { cpus: number | null; mem_kb: number | null }) {
  return [
    i.cpus != null ? `${i.cpus} CPU` : "",
    i.mem_kb != null ? `${(i.mem_kb / 1024 / 1024).toFixed(1)} GB` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/** Tela de espera enquanto a conexão abre: ícone do protocolo com um anel girando e barra correndo. */
export function Connecting({ icon, title, sub }: { icon: string; title: string; sub?: string }) {
  return (
    <div className="connecting" role="status" aria-live="polite">
      <div className="connecting-ring">
        <span className="nf">{icon}</span>
      </div>
      <div className="connecting-title">{title}</div>
      {sub && <div className="connecting-sub">{sub}</div>}
      <div className="connecting-bar" />
    </div>
  );
}
