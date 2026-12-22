import { ChevronRight, Dices } from "lucide-react";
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
export function VaultInvitation({ onPlay }: { onPlay?: () => void }) {
  return (
    <div className="entry-brand">
      <div className="entry-eyebrow"><Dices size={26} aria-hidden="true" /> {t("OpenTabletop")}</div>
      {onPlay ? (
        <section className="vault-invitation" aria-labelledby="vault-title">
          <VaultStage />
          <div className="vault-invite-copy">
            <div className="vault-kicker">{t("Solo adventure")}</div>
            <h2 id="vault-title">{t("The Ember Vault")}</h2>
            <p>{t("Get past the sentry and steal the ember key. Two missed rolls seal the vault.")}</p>
            <button type="button" onClick={onPlay} className="primary-button">
              {t("Play the adventure")} <ChevronRight size={18} aria-hidden="true" />
            </button>
            <small>{t("Play in this tab.")} <span>{t("No account or saved changes.")}</span></small>
          </div>
        </section>
      ) : <h2>{t("Join your party.")}</h2>}
    </div>
  );
}
