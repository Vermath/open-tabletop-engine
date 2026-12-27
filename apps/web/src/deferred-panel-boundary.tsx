import { Component, type ReactNode } from "react";
import { t } from "./i18n.js";

export interface DeferredPanelBoundaryProps {
  label: string;
  children: ReactNode;
  onDismiss?(): void;
}

export class DeferredPanelErrorBoundary extends Component<DeferredPanelBoundaryProps, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }

  override render() {
    if (this.state.failed) {
      return (
        <div className="empty-state" role="alert">
          <p>{t("The {0} could not be loaded.", this.props.label)}</p>
          {this.props.onDismiss
            ? <button className="ghost-button" type="button" onClick={this.props.onDismiss}>{t("Close")}</button>
            : <button className="ghost-button" type="button" onClick={() => window.location.reload()}>{t("Reload workspace")}</button>}
        </div>
      );
    }
    return this.props.children;
  }
}
