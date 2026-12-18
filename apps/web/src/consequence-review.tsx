import type { RulesSupportBoundary } from "@open-tabletop/core";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useModalAccessibility } from "./modal-accessibility.js";
import { RulesSupportBoundaryNotice } from "./rules-support-boundary.js";
import "./consequence-review.css";

export interface ConsequenceReviewItem {
  label: string;
  value: string;
  detail?: string;
}

export interface ConsequenceReviewSection {
  id: string;
  label: string;
  items: ConsequenceReviewItem[];
  collapsed?: boolean;
}

export interface ConsequenceReviewRequest {
  title: string;
  summary: string;
  source: string;
  sections: ConsequenceReviewSection[];
  boundary?: RulesSupportBoundary;
  blockingIssues?: string[];
  confirmLabel?: string;
  cancelLabel?: string;
  notice?: string;
  isCurrent?(): boolean;
}

type Decision = "confirm" | "alternative" | "cancel";
export function ConsequenceReviewDialog(props: {
  request: ConsequenceReviewRequest;
  onConfirm(): void;
  onCancel(): void;
  alternative?: { label: string; choose(): void };
}) {
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const dialogRef = useModalAccessibility<HTMLDivElement>(props.onCancel, { initialFocusRef: headingRef });
  const issues = props.request.blockingIssues ?? [];
  const { boundary, source } = props.request;
  const sourceLine = <p className="account-summary"><strong>Rule source:</strong> {source}</p>;
  return (
    <div className="modal-backdrop consequence-review-backdrop" role="presentation">
      <div ref={dialogRef} className="modal-dialog consequence-review-dialog" role="dialog" aria-modal="true" aria-labelledby="consequence-review-title" aria-describedby="consequence-review-summary" tabIndex={-1}>
        <div className="consequence-review-content" tabIndex={-1}>
          <header className="operator-heading">
            <div>
              <span className="section-title">{props.alternative ? "Record a table ruling" :
                <><span>Structured consequence review</span><span>Final confirmation - step 2 of 2</span></>}</span>
              <h2 id="consequence-review-title" ref={headingRef} tabIndex={-1}>{props.request.title}</h2>
              <p id="consequence-review-summary">{props.request.summary}</p>
            </div>
          </header>
          <p className="account-summary" role="status">{props.request.notice ??
            <><strong>Nothing has been committed yet.</strong> Cancel or press Escape to go back.</>}</p>
          {boundary ? <RulesSupportBoundaryNotice boundary={{ ...boundary, sources: boundary.sources.filter((value) => value !== source) }}>
            {sourceLine}
          </RulesSupportBoundaryNotice> : sourceLine}
          {issues.length > 0 && (
            <div className="lore-load-state error" role="alert" aria-label="Choices required before commit">
              <strong>Resolve before commit</strong>
              <ul>{issues.map((issue) => <li key={issue}>{issue}</li>)}</ul>
            </div>
          )}
          <div className="consequence-review-sections">
            {props.request.sections.length > 0 ? props.request.sections.map((section) => {
              const rows = <dl>
                {section.items.map((item, index) => (
                  <div className="consequence-review-row" key={`${item.label}:${index}`}>
                    <dt>{item.label}</dt>
                    <dd>{item.value}{item.detail && <small>{item.detail}</small>}</dd>
                  </div>
                ))}
              </dl>;
              return section.collapsed ? (
                <details className="operator-section" key={section.id}>
                  <summary>{section.label}</summary>
                  {rows}
                </details>
              ) : (
                <section className="operator-section" key={section.id} data-section={section.id} aria-labelledby={`consequence-section-${section.id}`}>
                  <h3 id={`consequence-section-${section.id}`}>{section.label}</h3>
                  {rows}
                </section>
              );
            }) : <p role="status">No state-changing consequences were returned by the server.</p>}
          </div>
        </div>
        <footer className={props.alternative ? "consequence-choices" : "rest-choice-grid"} role="group" aria-label="Consequence review decision">
          <button className="ghost-button" type="button" onClick={props.onCancel}>{props.request.cancelLabel ?? "Cancel"}</button>
          {props.alternative && <button className="ghost-button" type="button" disabled={issues.length > 0}
            onClick={props.alternative.choose}>{props.alternative.label}</button>}
          <button className="primary-button" type="button" disabled={issues.length > 0} onClick={props.onConfirm}>{props.request.confirmLabel ?? "Commit reviewed consequences"}</button>
        </footer>
      </div>
    </div>
  );
}

export function useConsequenceReview(scope?: string) {
  const [request, setRequest] = useState<{ scope?: string; review: ConsequenceReviewRequest; alternative?: string }>();
  const resolverRef = useRef<((decision: Decision) => void) | undefined>(undefined);
  const settle = useCallback((decision: Decision) => {
    const resolve = resolverRef.current;
    resolverRef.current = undefined;
    setRequest(undefined);
    resolve?.(decision);
  }, []);
  const choose = useCallback((next: ConsequenceReviewRequest, alternative?: string): Promise<Decision> => new Promise((resolve) => {
    resolverRef.current?.("cancel");
    resolverRef.current = resolve;
    setRequest({ scope, review: next, alternative });
  }), [scope]);
  const review = useCallback(async (next: ConsequenceReviewRequest) => (await choose(next)) === "confirm", [choose]);
  // Recheck after the current snapshot ref has been published, before painting stale details.
  useLayoutEffect(() => {
    if (request && (request.scope !== scope || request.review.isCurrent?.() === false)) settle("cancel");
  });
  useEffect(() => () => resolverRef.current?.("cancel"), []);
  return {
    review, choose,
    dialog: request && request.scope === scope ? <ConsequenceReviewDialog request={request.review}
      alternative={request.alternative ? { label: request.alternative, choose: () => settle("alternative") } : undefined}
      onConfirm={() => settle("confirm")} onCancel={() => settle("cancel")} /> : null
  };
}
