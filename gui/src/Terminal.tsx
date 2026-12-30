import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Terminal as XTerm } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { clipRead, clipWrite, sshClose, sshOpen, sshResize, sshWrite } from "./api";
import { termTheme } from "./theme";
import { parseOsc7 } from "./shell";


export type TermHandle = {
  /** id da sessão no Rust (null enquanto o ssh não abriu) */
  id: () => number | null;
  /** rola o histórico em páginas (+ para cima) */
  scroll: (pages: number) => void;
  /** manda texto ao shell como se fosse digitado (espera o ssh abrir, se preciso) */
  write: (data: string) => void;
  focus: () => void;
  /** texto selecionado (vazio se nada) */
  selection: () => string;
  /**
   * O shell está num prompt livre? Falso com programa em tela cheia (vim, top), com texto já
   * digitado na linha ou quando a última linha da tela não termina como um prompt: aí nada é
   * digitado por fora (o sshdeck não sabe se há um comando rodando, só vê o que está na tela).
   */
  atPrompt: () => boolean;
};

type Props = {
  alias: string;
  /** "copyid" roda o ssh-copy-id em vez do ssh */
  kind: "ssh" | "copyid";
  /** pasta remota onde o shell começa (terminal da sessão de arquivos) */
  cwd?: string;
  /** o usuário apertou Enter ou Ctrl+C no terminal (a pasta do shell pode ter mudado) */
  onUserEnter?: () => void;
  /** o shell informou a pasta atual (OSC 7, só no bash iniciado pelo sshdeck ou shells que já emitem) */
  onCwd?: (path: string) => void;
  visible: boolean;
  focused: boolean;
  onExit: () => void;
  /** linhas de histórico acima da tela (0 = no fim) */
  onScrollback: (n: number) => void;
  onClick: () => void;
};

/**
 * Um terminal xterm.js ligado a um `ssh alias`. Fica montado mesmo escondido, para a sessão
 * não cair; quando volta a aparecer, reajusta o tamanho.
 */
export default forwardRef<TermHandle, Props>(function Terminal(
  { alias, kind, cwd, onUserEnter, onCwd, visible, focused, onExit, onScrollback, onClick },
  ref,
) {
  const box = useRef<HTMLDivElement>(null);
  const term = useRef<XTerm | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const sid = useRef<number | null>(null);
  const cb = useRef({ onExit, onScrollback, onUserEnter, onCwd });
  cb.current = { onExit, onScrollback, onUserEnter, onCwd };
  const pending = useRef<string[]>([]);
  /** há texto digitado na linha que ainda não foi enviado com Enter */
  const dirty = useRef(false);

  useImperativeHandle(ref, () => ({
    id: () => sid.current,
    scroll: (pages) => {
      const x = term.current;
      if (!x) return;
      x.scrollLines(-Math.round(pages * Math.max(1, Math.floor(x.rows / 2))));
    },
    write: (data) => {
      const id = sid.current;
      if (id === null) pending.current.push(data);
      else void sshWrite(id, data);
    },
    focus: () => term.current?.focus(),
    selection: () => term.current?.getSelection() ?? "",
    atPrompt: () => {
      const x = term.current;
      if (!x || sid.current === null || dirty.current || x.buffer.active.type === "alternate") return false;
      const b = x.buffer.active;
      const line = b.getLine(b.baseY + b.cursorY)?.translateToString(true).trimEnd() ?? "";
      return /[$#%>❯➜»λ→]$/.test(line);
    },
  }));

  useEffect(() => {
    const xterm = new XTerm({
      fontFamily: '"sshdeck mono", "JetBrainsMono Nerd Font", "JetBrainsMono NF", monospace',
      fontSize: 13.5,
      lineHeight: 1.0,
      cursorBlink: false,
      scrollback: 5000,
      // fundo, texto e cursor seguem o tema da janela; as cores ANSI são as do Breeze (Konsole)
      theme: termTheme(),
      allowProposedApi: true,
    });
    const fitAddon = new FitAddon();
    xterm.loadAddon(fitAddon);
    xterm.open(box.current!);
    fitAddon.fit();
    term.current = xterm;
    fit.current = fitAddon;

    let closed = false;
    sshOpen(
      alias,
      kind,
      cwd,
      xterm.rows,
      xterm.cols,
      (bytes) => xterm.write(bytes),
      () => cb.current.onExit(),
    )
      .then((id) => {
        // o efeito pode ter sido desfeito antes do ssh abrir (sessão fechada)
        if (closed) return void sshClose(id);
        sid.current = id;
        pending.current.splice(0).forEach((d) => sshWrite(id, d));
        // o tamanho pode ter mudado enquanto o ssh abria
        sshResize(id, xterm.rows, xterm.cols);
      })
      .catch((err) => xterm.write(`\x1b[31m${String(err)}\x1b[0m\r\n`));

    // Ctrl+Shift+C / Ctrl+Shift+V (e Ctrl+Insert / Shift+Insert), como no Konsole e no GNOME Terminal;
    // Ctrl+C sozinho continua indo para o servidor
    xterm.attachCustomKeyEventHandler((e) => {
      const code = e.code;
      const copy = (e.ctrlKey && e.shiftKey && !e.altKey && code === "KeyC") || (e.ctrlKey && !e.shiftKey && code === "Insert");
      const paste = (e.ctrlKey && e.shiftKey && !e.altKey && code === "KeyV") || (e.shiftKey && !e.ctrlKey && code === "Insert");
      if (!copy && !paste) return true;
      e.preventDefault();
      if (e.type !== "keydown") return false;
      if (copy) {
        const sel = xterm.getSelection();
        if (sel) void clipWrite(sel).catch(() => {});
      } else {
        clipRead().then((text) => text && xterm.paste(text), () => {});
      }
      return false;
    });

    // OSC 7: o shell diz em que pasta está (o painel de arquivos segue)
    const osc7 = xterm.parser.registerOscHandler(7, (data) => {
      const p = parseOsc7(data);
      if (p) cb.current.onCwd?.(p);
      return true;
    });
    const input = xterm.onData((d) => {
      const id = sid.current;
      if (d === "\r" || d === "\x03" || d === "\x04" || d === "\x15") {
        dirty.current = false;
        if (d !== "\x15") cb.current.onUserEnter?.();
      } else if (d.length > 1 || d >= " ") dirty.current = true;
      if (id === null) pending.current.push(d);
      else void sshWrite(id, d);
    });
    const resize = xterm.onResize(({ rows, cols }) => {
      const id = sid.current;
      if (id !== null) void sshResize(id, rows, cols);
    });
    const scrolled = xterm.onScroll(() => {
      const b = xterm.buffer.active;
      cb.current.onScrollback(b.baseY - b.viewportY);
    });
    const observer = new ResizeObserver(() => {
      if (box.current?.offsetParent) fitAddon.fit();
    });
    observer.observe(box.current!);
    const retheme = () => {
      xterm.options.theme = termTheme();
    };
    window.addEventListener("sshdeck-theme", retheme);

    return () => {
      closed = true;
      observer.disconnect();
      window.removeEventListener("sshdeck-theme", retheme);
      osc7.dispose();
      input.dispose();
      resize.dispose();
      scrolled.dispose();
      if (sid.current !== null) void sshClose(sid.current);
      xterm.dispose();
    };
  }, [alias, kind, cwd]);

  useEffect(() => {
    if (visible) fit.current?.fit();
  }, [visible]);

  useEffect(() => {
    if (visible && focused) term.current?.focus();
    else term.current?.blur();
  }, [visible, focused]);

  return (
    <div
      className="terminal"
      ref={box}
      style={{ display: visible ? "block" : "none" }}
      onMouseDown={onClick}
    />
  );
});
