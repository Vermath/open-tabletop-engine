import { Component, type ReactNode } from "react";

export interface DeferredPanelBoundaryProps {
  label: string;
  children: ReactNode;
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
          <p>The {this.props.label} could not be loaded.</p>
          <button className="ghost-button" type="button" onClick={() => window.location.reload()}>Reload workspace</button>
        </div>
      );
    }
    return this.props.children;
  }
}
