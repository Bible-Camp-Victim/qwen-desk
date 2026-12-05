import React from "react";

// Keeps one broken block (bad SVG, OpenUI parse error, stale chunk after an app update) from blanking the app.
export class Boundary extends React.Component<{ children: React.ReactNode; label?: string }, { err: string }> {
  state = { err: "" };
  static getDerivedStateFromError(e: any) { return { err: String(e?.message || e) }; }
  componentDidCatch(e: any) {
    if (/dynamically imported module|Importing a module script failed/i.test(String(e?.message))) {
      try { if (!sessionStorage.getItem("qd:reloaded")) { sessionStorage.setItem("qd:reloaded", "1"); location.reload(); } } catch {}
    }
  }
  render() {
    if (this.state.err) return <div className="notice error">{this.props.label || "This part couldn't be shown"}: {this.state.err.slice(0, 200)}</div>;
    return this.props.children;
  }
}
