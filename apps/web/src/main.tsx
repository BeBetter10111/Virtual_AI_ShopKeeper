import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import { startPreferences } from "./store/persistPreferences";

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element #root not found in index.html");
}

startPreferences();

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
