// The styles of the design system come first, so later styles can build on them.
import "./styles/index.css";
// Before the app: no schema may be used before this setting.
import "./zodConfig.ts";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { markHomeScreenApp } from "./homeScreenApp.ts";
import { sounds } from "./sound/sounds.ts";

// Before the first picture: opened from the home screen of a phone, the
// page keeps clear of the status bar.
markHomeScreenApp();
// A browser allows no sound before the person tapped: wait for that.
sounds.watchForTap();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
