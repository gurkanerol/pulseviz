import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./index.css";

/** React render hatalarını yakalar: beyaz ekran yerine anlaşılır hata + bilgi. */
class DebugBoundary extends React.Component<
  { children: React.ReactNode },
  { error: Error | null }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  componentDidCatch(error: Error, info: React.ErrorInfo) {
    // Konsola da yaz (debug paneli runtime hatası olarak ayrıca yakalar)
    console.error("[PulseViz render hatası]", error, info.componentStack);
  }
  render() {
    if (this.state.error) {
      return (
        <div
          style={{
            minHeight: "100vh",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            background: "#0f1115",
            color: "#e6ebf2",
            fontFamily: "Segoe UI, system-ui, sans-serif",
            padding: 24,
          }}
        >
          <div style={{ maxWidth: 640 }}>
            <h2 style={{ marginTop: 0 }}>⚠️ PulseViz bir hatayla karşılaştı</h2>
            <pre
              style={{
                background: "#171b22",
                border: "1px solid #2a3140",
                borderRadius: 8,
                padding: 14,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
                fontSize: 13,
              }}
            >
              {this.state.error.message}
              {"\n\n"}
              {this.state.error.stack ?? ""}
            </pre>
            <button
              onClick={() => window.location.reload()}
              style={{
                background: "#7c3aed",
                color: "#fff",
                border: "none",
                borderRadius: 6,
                padding: "8px 16px",
                cursor: "pointer",
              }}
            >
              Yeniden başlat
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <DebugBoundary>
      <App />
    </DebugBoundary>
  </React.StrictMode>,
);
