// The 12 design sets: each pairs a look (palette + material), an accent, a UI icon style, an app icon and type.
// Any field can be revised in Settings → Appearance; revisions are kept per set (store.custom[setId]).
import { useEffect } from "react";
import { useStore, savePref } from "./store";

export type DesignSet = {
  id: string; name: string; blurb: string;
  look: "claude" | "clay" | "graphite" | "noir" | "mist";
  accent: string; icons: string; appIcon: string; chatFont: "serif" | "sans";
  appearance: "system" | "light" | "dark"; tint: number; stroke: number; radius: number;
};

export const SETS: DesignSet[] = [
  { id: "claude", name: "Claude", blurb: "The familiar Claude desktop: warm paper, clay accent, opaque", look: "claude", accent: "auto", icons: "lucide", appIcon: "paper", chatFont: "serif", appearance: "system", tint: 0, stroke: 2, radius: 1 },
  { id: "clay", name: "Clay Glass", blurb: "Claude's warmth on Liquid Glass: floating sidebar, frosted composer", look: "clay", accent: "auto", icons: "ph", appIcon: "clay-glass", chatFont: "serif", appearance: "system", tint: 0, stroke: 2, radius: 1 },
  { id: "graphite", name: "Graphite", blurb: "Plain macOS: neutral glass, system blue, SF everywhere", look: "graphite", accent: "auto", icons: "solar-linear", appIcon: "graphite", chatFont: "sans", appearance: "system", tint: 0, stroke: 1.75, radius: 1 },
  { id: "noir", name: "Noir", blurb: "Droppy-style: true black, charcoal cards, electric indigo", look: "noir", accent: "auto", icons: "ph-bold", appIcon: "noir", chatFont: "sans", appearance: "dark", tint: 0, stroke: 2, radius: 1.15 },
  { id: "mist", name: "Mist", blurb: "Airy frosted panes over a soft aurora", look: "mist", accent: "auto", icons: "solar-duotone", appIcon: "aurora", chatFont: "sans", appearance: "system", tint: 0, stroke: 1.75, radius: 1.15 },
  { id: "studio", name: "Studio", blurb: "Dark graphite workspace with a warm orange signal", look: "graphite", accent: "orange", icons: "tabler", appIcon: "studio", chatFont: "sans", appearance: "dark", tint: 0, stroke: 1.75, radius: 0.85 },
  { id: "midnight", name: "Midnight", blurb: "Deep black with a cool blue glow and technical icons", look: "noir", accent: "blue", icons: "carbon", appIcon: "midnight", chatFont: "sans", appearance: "dark", tint: 0.04, stroke: 2, radius: 1 },
  { id: "blossom", name: "Blossom", blurb: "Soft pink aurora, duotone icons, gentle and bright", look: "mist", accent: "pink", icons: "ph-duotone", appIcon: "blossom", chatFont: "sans", appearance: "light", tint: 0.05, stroke: 1.75, radius: 1.2 },
  { id: "grove", name: "Grove", blurb: "Forest green on warm glass, serif reading", look: "clay", accent: "green", icons: "ph", appIcon: "grove", chatFont: "serif", appearance: "system", tint: 0.05, stroke: 2, radius: 1 },
  { id: "tide", name: "Tide", blurb: "Ocean teal glass with crisp bold icons", look: "graphite", accent: "teal", icons: "solar-bold", appIcon: "tide", chatFont: "sans", appearance: "system", tint: 0.05, stroke: 2, radius: 1.1 },
  { id: "ink", name: "Ink", blurb: "Black on paper, hairline icons, nothing extra", look: "claude", accent: "graphite", icons: "lucide", appIcon: "ink", chatFont: "serif", appearance: "light", tint: 0, stroke: 1.5, radius: 0.8 },
  { id: "sunset", name: "Sunset", blurb: "Warm orange-to-rose glass with filled icons", look: "clay", accent: "orange", icons: "ph-fill", appIcon: "sunset", chatFont: "sans", appearance: "system", tint: 0.06, stroke: 2, radius: 1.1 },
];

export const ICON_STYLES: [string, string][] = [
  ["lucide", "Lucide line"], ["tabler", "Tabler line"], ["ph", "Phosphor"], ["ph-bold", "Phosphor bold"], ["ph-fill", "Phosphor fill"],
  ["ph-duotone", "Phosphor duotone"], ["solar-linear", "Solar line"], ["solar-bold", "Solar bold"], ["solar-duotone", "Solar duotone"],
  ["carbon", "Carbon"], ["mingcute-line", "MingCute line"], ["mingcute-fill", "MingCute fill"],
];
export const APP_ICONS = ["paper", "clay-glass", "graphite", "noir", "aurora", "studio", "midnight", "blossom", "grove", "tide", "ink", "sunset"];
export const ACCENTS: [string, string][] = [["auto", "Set default"], ["clay", "#c96442"], ["orange", "#f2850c"], ["pink", "#e5498a"], ["purple", "#9b51e0"],
  ["indigo", "#4f5bff"], ["blue", "#007aff"], ["teal", "#0f9fb0"], ["green", "#2fa45a"], ["graphite", "#6e6e73"]];
export const LOOKS: [DesignSet["look"], string][] = [["claude", "Claude (opaque)"], ["clay", "Clay Glass"], ["graphite", "Graphite Glass"], ["noir", "Noir"], ["mist", "Mist"]];

export function effectiveSet(id: string, custom: Record<string, any>): DesignSet {
  const base = SETS.find((s) => s.id === id) || SETS[1];
  return { ...base, ...(custom[id] || {}) };
}

// Applies the active set to <html>, the icon style and (in the app) the window material and Dock icon.
export function useDesign() {
  const { designSet, custom, theme } = useStore();
  const ds = effectiveSet(designSet, custom);
  useEffect(() => {
    const root = document.documentElement;
    const mq = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const pref = theme !== "system" ? theme : ds.appearance;
      const dark = pref === "dark" || (pref === "system" && mq.matches);
      root.dataset.theme = dark ? "dark" : "light";
      root.dataset.look = ds.look;
      root.dataset.accent = ds.accent;
      root.style.setProperty("--icon-stroke", String(ds.stroke));
      root.style.setProperty("--tint", String(ds.tint));
      root.style.setProperty("--radius", `${Math.round(12 * ds.radius)}px`);
      root.style.setProperty("--radius-lg", `${Math.round(18 * ds.radius)}px`);
      root.style.setProperty("--radius-xl", `${Math.round(24 * ds.radius)}px`);
      root.classList.toggle("tinted", ds.tint > 0);
      const h = (window as any).webkit?.messageHandlers?.qd;
      if (h) {
        root.classList.add("native");
        h.postMessage({ appearance: { dark, glass: ds.look !== "claude" && ds.look !== "noir", look: ds.look } });
      }
    };
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [ds.look, ds.accent, ds.appearance, ds.stroke, ds.tint, ds.radius, theme]);
  useEffect(() => { if (useStore.getState().iconSet !== ds.icons) useStore.setState({ iconSet: ds.icons }); }, [ds.icons]);
  useEffect(() => { if (useStore.getState().chatFont !== ds.chatFont) useStore.setState({ chatFont: ds.chatFont }); }, [ds.chatFont]);
  useEffect(() => {
    const h = (window as any).webkit?.messageHandlers?.qd;
    if (h) h.postMessage({ appIcon: `${location.origin}/appicons/${ds.appIcon}.png` });
    const link = document.querySelector<HTMLLinkElement>("link[rel=icon]");
    if (link) link.href = `/appicons/${ds.appIcon}.svg`;
  }, [ds.appIcon]);
  return ds;
}

export function chooseSet(id: string) { useStore.setState({ designSet: id }); savePref("designSet", id); }
export function reviseSet(id: string, patch: Partial<DesignSet>) {
  const custom = { ...useStore.getState().custom, [id]: { ...(useStore.getState().custom[id] || {}), ...patch } };
  useStore.setState({ custom }); savePref("custom", custom);
}
export function resetSet(id: string) {
  const custom = { ...useStore.getState().custom }; delete custom[id];
  useStore.setState({ custom }); savePref("custom", custom);
}
