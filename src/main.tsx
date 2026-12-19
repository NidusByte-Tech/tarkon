import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/ibm-plex-sans/400.css";
import "@fontsource/ibm-plex-sans/500.css";
import "@fontsource/ibm-plex-sans/600.css";
import "@fontsource/plus-jakarta-sans/600.css";
import "@fontsource/plus-jakarta-sans/700.css";
import "@fontsource/space-grotesk/600.css";
import "@fontsource/space-grotesk/700.css";

import "@/lib/i18n";
import "@/styles/index.css";

import App from "@/app/App";
import { ChatWidgetApp } from "@/features/widget/ChatWidgetApp";

const rootElement = document.getElementById("root");
if (!rootElement) {
  throw new Error("Root element #root was not found in index.html");
}

const isWidgetMode =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).get("mode") === "widget";

if (isWidgetMode) {
  document.documentElement.classList.add("nb-widget-mode");
}

createRoot(rootElement).render(
  <StrictMode>{isWidgetMode ? <ChatWidgetApp /> : <App />}</StrictMode>,
);
