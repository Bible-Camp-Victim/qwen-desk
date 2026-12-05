// <I n="search" />: one icon component for the whole app, drawn from the active icon style
// (web/public/icons/<style>.json, built by scripts/build-icons.mjs). Lucide ships in the bundle as the fallback.
import React, { useEffect, useState } from "react";
import lucide from "../../public/icons/lucide.json";
import { useStore } from "../store";

type Data = Record<string, [string, number, number]>;
const cache: Record<string, Data> = { lucide: lucide as any };
const loading: Record<string, Promise<Data>> = {};
const LINE = new Set(["lucide", "tabler"]);

function load(style: string): Promise<Data> {
  if (cache[style]) return Promise.resolve(cache[style]);
  return (loading[style] ||= fetch(`/icons/${style}.json`).then((r) => r.json()).then((d) => (cache[style] = d)).catch(() => (cache[style] = cache.lucide)));
}
export function useIconStyle() {
  const style = useStore((s) => s.iconSet);
  const [, bump] = useState(0);
  useEffect(() => { if (!cache[style]) load(style).then(() => bump((n) => n + 1)); }, [style]);
  return cache[style] ? style : "lucide";
}

export function I({ n, size = 16, className = "", title, style: css, set }: { n: string; size?: number; className?: string; title?: string; style?: React.CSSProperties; set?: string }) {
  const active = useIconStyle();
  const [, bump] = useState(0);
  useEffect(() => { if (set && !cache[set]) load(set).then(() => bump((x) => x + 1)); }, [set]);
  const style = set && cache[set] ? set : active;
  const ic = cache[style]?.[n] || cache.lucide[n];
  if (!ic) return <span className={`ic ${className}`} style={{ width: size, height: size, ...css }} />;
  return (
    <svg className={`ic ${LINE.has(style) && cache[style]?.[n] ? "line" : ""} ${className}`} width={size} height={size} viewBox={`0 0 ${ic[1]} ${ic[2]}`}
      aria-hidden={!title} role={title ? "img" : undefined} style={css} dangerouslySetInnerHTML={{ __html: (title ? `<title>${title}</title>` : "") + ic[0] }} />
  );
}
// a few call sites want a lucide-like component
export const icon = (n: string) => (p: { size?: number; className?: string }) => <I n={n} {...p} />;
