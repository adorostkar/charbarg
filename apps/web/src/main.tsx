// The styles of the design system come first, so later styles can build on them.
import "./styles/index.css";
// Before the app: no schema may be used before this setting.
import "./zodConfig.ts";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
