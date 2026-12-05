import React from "react";
import { Renderer } from "@openuidev/react-lang";
import { openuiLibrary, ThemeProvider } from "@openuidev/react-ui";
import "@openuidev/react-ui/components.css";
import { sendMessage, useStore } from "../store";

function resolvedMode(theme: string): "light" | "dark" {
  if (theme === "light" || theme === "dark") return theme;
  return matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

function formatState(s: any): string {
  if (!s || typeof s !== "object") return "";
  const lines: string[] = [];
  const walk = (o: any, prefix = "") => {
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === "object" && "value" in (v as any)) lines.push(`- ${prefix}${k}: ${JSON.stringify((v as any).value)}`);
      else if (v && typeof v === "object") walk(v, `${prefix}${k}.`);
      else if (!k.startsWith("$")) lines.push(`- ${prefix}${k}: ${JSON.stringify(v)}`);
    }
  };
  walk(s);
  return lines.join("\n");
}

export default function OpenUIView({ code, streaming }: { code: string; streaming: boolean }) {
  const theme = useStore((s) => s.theme);
  return (
    <div className="openui-block">
      <ThemeProvider mode={resolvedMode(theme)}>
        <Renderer
          response={code}
          library={openuiLibrary as any}
          isStreaming={streaming}
          onAction={(e: any) => {
            if (e.type === "open_url" && e.params?.url) { window.open(String(e.params.url), "_blank"); return; }
            const fields = formatState(e.formState);
            sendMessage([e.humanFriendlyMessage || "Continue", fields].filter(Boolean).join("\n\n"));
          }}
        />
      </ThemeProvider>
    </div>
  );
}
