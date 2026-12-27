import type { Visibility } from "@open-tabletop/core";
import { Search, X } from "lucide-react";
import { useRef, type ReactNode } from "react";
import { t } from "./i18n.js";
import "./library-header.css";

interface LibraryHeaderProps {
  title: string;
  titleId?: string;
  className?: string;
  searchLabel: string;
  placeholder: string;
  searchType?: "search" | "text";
  query: string;
  onQuery(value: string): void;
  children?: ReactNode;
}

/** Libraries share a heading, a search field, then the actions this seat can use. */
export function LibraryHeader({ title, titleId, className, searchLabel, placeholder, searchType = "text", query, onQuery, children }: LibraryHeaderProps) {
  const input = useRef<HTMLInputElement>(null);
  return <header className={"library-header" + (className ? " " + className : "")}>
    <h2 id={titleId}>{title}</h2>
    <div className="library-search">
      <Search size={17} aria-hidden="true" />
      <input ref={input} type={searchType} dir="auto" aria-label={searchLabel} value={query}
        placeholder={placeholder} onChange={event => onQuery(event.target.value)} />
      {query && <button type="button" className="icon-button" aria-label={t("Clear search")}
        onClick={() => { onQuery(""); input.current?.focus(); }}><X size={16} aria-hidden="true" /></button>}
    </div>
    {children && <div className="library-actions">{children}</div>}
  </header>;
}

export function visibilityLabel(visibility: Visibility): string {
  switch (visibility) {
    case "gm_only": return t("GM only");
    case "specific_players": return t("Selected players");
    case "specific_characters": return t("Owners of selected characters");
    case "public": return t("Everyone");
  }
}
