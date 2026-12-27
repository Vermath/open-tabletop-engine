import { Play } from "lucide-react";
import vault from "../../api/demo-art/previews/ember-vault-thumbnail.webp?url";
import mira from "../../api/demo-art/previews/mira-thumbnail.webp?url";
import valen from "../../api/demo-art/previews/valen-thumbnail.webp?url";
import sentry from "../../api/demo-art/previews/sentry-thumbnail.webp?url";
import "./vault-invitation.css";
import { t } from "./i18n.js";

export function VaultStage({ lazy }: { lazy?: boolean }) {
  const loading = lazy ? "lazy" : undefined;
  return (
    <div className="vault-stage" aria-hidden="true">
      <img className="vault-map" src={vault} alt="" loading={loading} />
      <div className="vault-grid" />
      <img className="vault-piece sentry" src={sentry} alt="" loading={loading} />
      <img className="vault-piece mira" src={mira} alt="" loading={loading} />
      <img className="vault-piece valen" src={valen} alt="" loading={loading} />
    </div>
  );
}

/** Only thumbnails belong on the welcome screen. The board loads full-size art on entry. */
export function VaultInvitation({ onPlay }: { onPlay(): void }) {
  const sample = import.meta.env.MODE === "table-sample";
  return <section className={sample ? "vault-invitation" : "vault-cover"} aria-labelledby="vault-title">
    {sample ? <VaultStage /> : <div className="vault-cover-art" aria-hidden="true">
      <img className="vault-cover-map" src={vault} alt="" />
      <div className="vault-portraits">
        <img className="sentry" src={sentry} alt="" />
        <img className="valen" src={valen} alt="" />
        <img className="mira" src={mira} alt="" />
      </div>
    </div>}
    <div className="vault-invite-copy">
      <div className="vault-kicker">{t("Solo adventure")}</div>
      <h2 id="vault-title">{t("The Ember Vault")}</h2>
      <p>{t("Get past the sentry and steal the ember key. Two missed rolls seal the vault.")}</p>
      <button type="button" onClick={onPlay} className="primary-button">
        <Play size={16} fill="currentColor" aria-hidden="true" /> {t("Play the adventure")}
      </button>
      {sample ? <small>{t("Play in this tab.")} <span>{t("No account or saved changes.")}</span></small>
        : <small>{t("No account needed · Progress resets on refresh")}</small>}
    </div>
  </section>;
}
