import React from "react";
import { createRoot } from "react-dom/client";
import "katex/dist/katex.min.css";
import "./styles.css";
import "./shell.css";
import App from "./App";

import { Boundary } from "./components/Boundary";
try { setTimeout(() => sessionStorage.removeItem("qd:reloaded"), 10000); } catch {}
createRoot(document.getElementById("root")!).render(<Boundary label="Qwen Desk hit an error (reload with ⌘R)"><App /></Boundary>);
