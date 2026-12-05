import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { I } from "./Icon";

export type MenuItem = { id?: string; icon?: string; label: string; hint?: string; kbd?: string; danger?: boolean; on?: boolean; disabled?: boolean; onClick?: () => void; sep?: boolean };

// A popover menu anchored to a button; flips above/below and left/right to stay on screen.
export function Popover({ anchor, onClose, children, align = "start", className = "" }: { anchor: HTMLElement | null; onClose: () => void; children: React.ReactNode; align?: "start" | "end"; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number; origin: string } | null>(null);
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const a = anchor.getBoundingClientRect(), m = ref.current.getBoundingClientRect();
    const below = a.bottom + 6 + m.height < innerHeight - 8;
    const top = below ? a.bottom + 6 : Math.max(8, a.top - 6 - m.height);
    let left = align === "end" ? a.right - m.width : a.left;
    left = Math.max(8, Math.min(innerWidth - m.width - 8, left));
    setPos({ top, left, origin: `${below ? "top" : "bottom"} ${align === "end" ? "right" : "left"}` });
  }, [anchor]);
  useEffect(() => {
    const down = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node) && !anchor?.contains(e.target as Node)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } };
    setTimeout(() => addEventListener("mousedown", down));
    addEventListener("keydown", key, true);
    return () => { removeEventListener("mousedown", down); removeEventListener("keydown", key, true); };
  }, [anchor]);
  return createPortal(
    <div ref={ref} className={`popover glass strong ${className}`} style={pos ? { top: pos.top, left: pos.left, transformOrigin: pos.origin } : { visibility: "hidden", top: 0, left: 0 }}>{children}</div>,
    document.body,
  );
}

export function Menu({ anchor, items, onClose, align, title }: { anchor: HTMLElement | null; items: MenuItem[]; onClose: () => void; align?: "start" | "end"; title?: string }) {
  return (
    <Popover anchor={anchor} onClose={onClose} align={align}>
      {title && <div className="menu-title">{title}</div>}
      {items.map((it, i) => it.sep ? <div key={i} className="menu-sep" /> : (
        <button key={it.id || it.label} disabled={it.disabled} className={`menu-item ${it.on ? "on" : ""} ${it.danger ? "danger" : ""}`} onClick={() => { onClose(); it.onClick?.(); }}>
          {it.icon && <I n={it.icon} size={15} />}
          <span className="menu-label"><span>{it.label}</span>{it.hint && <span className="muted small">{it.hint}</span>}</span>
          {it.on && <I n="check" size={14} className="menu-check" />}
          {it.kbd && <span className="menu-kbd">{it.kbd}</span>}
        </button>
      ))}
    </Popover>
  );
}

// A button that opens a menu.
export function MenuButton({ className = "icon-btn", title, children, items, align, menuTitle }: { className?: string; title?: string; children: React.ReactNode; items: MenuItem[] | (() => MenuItem[]); align?: "start" | "end"; menuTitle?: string }) {
  const [el, setEl] = useState<HTMLElement | null>(null);
  return (
    <>
      <button className={`${className} ${el ? "on" : ""}`} title={title} onClick={(e) => setEl(el ? null : e.currentTarget)}>{children}</button>
      {el && <Menu anchor={el} items={typeof items === "function" ? items() : items} onClose={() => setEl(null)} align={align} title={menuTitle} />}
    </>
  );
}
