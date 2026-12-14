import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ICON } from "./ui";

export type SelectOption<T> = {
  value: T;
  label: ReactNode;
  /** glifo Nerd Font à esquerda */
  icon?: string;
  /** classe extra do ícone (ex.: k-rdp para a cor do tipo) */
  iconClass?: string;
};

/**
 * Select desenhado pelo app. O <select> nativo abre a lista do GTK, que ignora o tema;
 * este segue as cores do tema e funciona pelo teclado (↑/↓, Home/End, Enter, Esc, letra).
 */
export function Select<T extends string | number>({
  value,
  options,
  onChange,
  className,
  small,
  title,
}: {
  value: T;
  options: SelectOption<T>[];
  onChange: (v: T) => void;
  className?: string;
  /** versão baixa, para rodapés */
  small?: boolean;
  title?: string;
}) {
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState<{ left: number; width: number; top?: number; bottom?: number }>();
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const index = Math.max(
    0,
    options.findIndex((o) => o.value === value),
  );
  const cur = options[index];

  // a lista fica fixa na tela (não é cortada pela janela modal) e abre para cima se faltar espaço
  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const want = Math.min(options.length * 28 + 8, 300);
    const below = window.innerHeight - r.bottom;
    setPos(
      below < want && r.top > below
        ? { left: r.left, width: r.width, bottom: window.innerHeight - r.top + 3 }
        : { left: r.left, width: r.width, top: r.bottom + 3 },
    );
  }, [open, options.length]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      const el = e.target as Node;
      if (!list.current?.contains(el) && !btn.current?.contains(el)) setOpen(false);
    };
    const away = () => setOpen(false);
    document.addEventListener("mousedown", close, true);
    window.addEventListener("resize", away);
    window.addEventListener("blur", away);
    return () => {
      document.removeEventListener("mousedown", close, true);
      window.removeEventListener("resize", away);
      window.removeEventListener("blur", away);
    };
  }, [open]);

  useEffect(() => {
    if (open) list.current?.children[hi]?.scrollIntoView({ block: "nearest" });
  }, [open, hi]);

  function pick(i: number) {
    const o = options[i];
    if (o && o.value !== value) onChange(o.value);
    setOpen(false);
    btn.current?.focus();
  }

  function onKey(e: React.KeyboardEvent) {
    const n = options.length;
    const at = open ? hi : index;
    let next: number | null = null;
    if (e.key === "ArrowDown") next = Math.min(n - 1, at + 1);
    else if (e.key === "ArrowUp") next = Math.max(0, at - 1);
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = n - 1;
    else if (e.key === "Enter" || e.key === " ") {
      if (open) pick(hi);
      else {
        setHi(index);
        setOpen(true);
      }
    } else if (e.key === "Escape" && open) setOpen(false);
    else if (e.key === "Tab") {
      setOpen(false);
      return;
    } else if (e.key.length === 1 && !e.ctrlKey && !e.altKey) {
      // primeira letra: vai para a próxima opção que começa com ela
      const k = e.key.toLowerCase();
      const text = (o: SelectOption<T>) => String(typeof o.label === "string" ? o.label : o.value).toLowerCase();
      for (let s = 1; s <= n; s++) {
        const i = (at + s) % n;
        if (text(options[i]).startsWith(k)) {
          next = i;
          break;
        }
      }
      if (next === null) return;
    } else return;
    e.preventDefault();
    e.stopPropagation();
    if (next === null) return;
    // fechado, as setas trocam o valor direto (como o select nativo)
    if (open) setHi(next);
    else if (options[next].value !== value) onChange(options[next].value);
  }

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={`xselect${small ? " small" : ""}${open ? " open" : ""}${className ? ` ${className}` : ""}`}
        title={title}
        aria-haspopup="listbox"
        aria-expanded={open}
        onMouseDown={(e) => {
          if (e.button !== 0) return;
          e.preventDefault();
          btn.current?.focus();
          setHi(index);
          setOpen((o) => !o);
        }}
        onKeyDown={onKey}
      >
        {cur?.icon && <span className={`nf xselect-ico${cur.iconClass ? ` ${cur.iconClass}` : ""}`}>{cur.icon}</span>}
        <span className="xselect-label">{cur?.label}</span>
        <span className="nf xselect-chev">{ICON.chevronDown}</span>
      </button>
      {open &&
        pos &&
        createPortal(
          <div
            ref={list}
            className={`xselect-list${small ? " small" : ""}`}
            role="listbox"
            style={{ left: pos.left, minWidth: pos.width, top: pos.top, bottom: pos.bottom }}
            onMouseDown={(e) => e.preventDefault()}
          >
            {options.map((o, i) => (
              <div
                key={String(o.value)}
                role="option"
                aria-selected={o.value === value}
                className={`xselect-opt${i === hi ? " hi" : ""}${o.value === value ? " on" : ""}`}
                onMouseEnter={() => setHi(i)}
                onClick={() => pick(i)}
              >
                {o.icon !== undefined && (
                  <span className={`nf xselect-ico${o.iconClass ? ` ${o.iconClass}` : ""}`}>{o.icon}</span>
                )}
                <span className="xselect-label">{o.label}</span>
                <span className="nf xselect-check">{o.value === value ? ICON.check : ""}</span>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}
