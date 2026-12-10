import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { initTheme } from "./theme";
import "./index.css";
import { App } from "./App";

// Apply stored/system theme before first paint
initTheme();

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("Root element #root not found");
}

createRoot(rootEl).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
