import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.jsx";
import { start } from "./telegram.js";
import { reportClientError } from "./api.js";
import { ErrorBoundary } from "./ErrorBoundary.jsx";
import "./styles.css";
import "./app.css";

// React'dan tashqaridagi xatolar ham serverga (boshqaruv markazi → «Xatolar»)
window.addEventListener("error", (e) => reportClientError({ text: e.message, stack: e.error?.stack ?? `${e.filename}:${e.lineno}`, where: "window" }));
window.addEventListener("unhandledrejection", (e) => reportClientError({ text: String(e.reason?.message ?? e.reason), stack: e.reason?.stack ?? "", where: "promise" }));
start();
createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ErrorBoundary where="app">
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
