// What you see when part of the office fails: code that didn't load (an old
// tab after an update) or a bug while drawing it. Without this, React takes
// the whole page away. The rest of the office stays up.
import { Component, type ReactNode } from "react";

interface Props {
  /** How the message is framed: over the office like a window, or in place of the panel. */
  as: "page" | "window" | "panel";
  /** Lets a window be closed without reloading. */
  onClose?: () => void;
  children: ReactNode;
}

export class ErrorBoundary extends Component<Props, { failed: boolean }> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override render() {
    if (!this.state.failed) return this.props.children;
    const { as, onClose } = this.props;
    // Loading the code again can't work here: React keeps the failure. A reload gets the current version.
    const message = (
      <div role="alert">
        <p>{as === "page" ? "Cubicle hit a problem and can't show the office." : "This part of the office didn't load."} Reload the page to fix it.</p>
        <p>
          <button className="btn primary" onClick={() => location.reload()}>
            Reload
          </button>{" "}
          {onClose && (
            <button className="btn" onClick={onClose}>
              Close
            </button>
          )}
        </p>
      </div>
    );
    if (as === "page") return <div className="loading">{message}</div>;
    if (as === "panel") return message;
    return (
      <div className="modal-backdrop">
        <section className="modal">{message}</section>
      </div>
    );
  }
}
