import { Dices } from "lucide-react";
import { t } from "./i18n.js";
import "./wordmark.css";

export function Wordmark() {
  return <span className="wordmark">
    <Dices size={26} strokeWidth={1.7} aria-hidden="true" />
    <span>{t("OpenTabletop")}</span>
  </span>;
}
