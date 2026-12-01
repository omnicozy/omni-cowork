import { createRoot } from "react-dom/client";
import { DefaultProviders } from "@/components/providers/default.tsx";
import SidePanelApp from "./SidePanelApp.tsx";
import "../index.css";

createRoot(document.getElementById("root")!).render(
  <DefaultProviders>
    <SidePanelApp />
  </DefaultProviders>,
);
