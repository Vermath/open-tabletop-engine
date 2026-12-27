import { Heart } from "lucide-react";
import { t } from "./i18n.js";

export type HitPointEditDecision =
  | { kind: "commit"; value: number }
  | { kind: "review-damage"; value: number; amount: number }
  | { kind: "reset"; value: number };

export function resolveHitPointEdit(current: number, max: number, requested: number, damageRequiresReview: boolean): HitPointEditDecision {
  const safeCurrent = Math.max(0, Math.min(Math.max(0, Math.floor(max)), Math.floor(current)));
  if (!Number.isFinite(requested)) return { kind: "reset", value: safeCurrent };
  const safeRequested = Math.max(0, Math.min(Math.max(0, Math.floor(max)), Math.floor(requested)));
  if (damageRequiresReview && safeRequested < safeCurrent) return { kind: "review-damage", value: safeCurrent, amount: safeCurrent - safeRequested };
  if (safeRequested === safeCurrent) return { kind: "reset", value: safeCurrent };
  return { kind: "commit", value: safeRequested };
}

export function HpBar(props: { current?: number; max?: number; canEdit: boolean; damageRequiresReview?: boolean; onAdjust(delta: number): void; onReviewDamage?(): void }) {
  const max = Math.max(0, Math.round(props.max ?? 0));
  const current = Math.max(0, Math.round(props.current ?? 0));
  const ratio = max > 0 ? Math.min(1, current / max) : 0;
  const tone = max === 0 ? "unknown" : ratio <= 0.25 ? "danger" : ratio <= 0.5 ? "warning" : "healthy";
  return (
    <div className="hp-bar">
      <div className="hp-bar-track" role={max ? "meter" : "img"} aria-label={max ? t("Hit points") : t("Hit points unknown")}
        aria-valuemin={max ? 0 : undefined} aria-valuemax={max || undefined} aria-valuenow={max ? Math.min(current, max) : undefined}
        aria-valuetext={max ? t("{0} of {1}", String(props.current ?? "?"), String(props.max)) : undefined}>
        <div className={`hp-bar-fill ${tone}`} style={{ width: `${max > 0 ? Math.round(ratio * 100) : 0}%` }} />
        <span className="hp-bar-value">
          <span><Heart size={15} fill="currentColor" aria-hidden="true" /> {t("Hit points")}</span>{" "}
          <strong>{props.current ?? "?"} / {props.max ?? "?"}</strong>
        </span>
      </div>
      {props.canEdit && (
        <div className={props.damageRequiresReview ? "hp-bar-steppers hp-bar-reviewed" : "hp-bar-steppers"} role="group" aria-label={t("Adjust hit points")}>
          {props.damageRequiresReview ? (
            <button className="hp-step hp-step-damage" type="button" aria-label={t("Open reviewed typed damage")} title={t("Review damage with resistances, temporary HP, and death saves included")} onClick={props.onReviewDamage}>{t("Review damage")}</button>
          ) : (
            <>
              <button className="hp-step hp-step-damage" type="button" aria-label={t("Take 5 damage")} onClick={() => props.onAdjust(-5)}>-5</button>
              <button className="hp-step hp-step-damage" type="button" aria-label={t("Take 1 damage")} onClick={() => props.onAdjust(-1)}>-1</button>
            </>
          )}
          <button className="hp-step hp-step-heal" type="button" aria-label={t("Heal 1")} onClick={() => props.onAdjust(1)}>+1</button>
          <button className="hp-step hp-step-heal" type="button" aria-label={t("Heal 5")} onClick={() => props.onAdjust(5)}>+5</button>
        </div>
      )}
    </div>
  );
}
