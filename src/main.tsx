import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { useI18n } from "./i18n";

document.documentElement.lang = useI18n.getState().lang;

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
