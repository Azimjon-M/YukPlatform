// Sahifa yiqilsa — qora ekran o'rniga xato matni va «Qayta yuklash» (2026-12-12, Azimjon: «Account bo'limiga o'tsam
// qop-qorong'u»). Xato serverga ham yuboriladi (POST /pub/client-error → boshqaruv markazi «Xatolar») — sababini
// foydalanuvchidan so'ramasdan ko'rish uchun. Boshqa bo'limga o'tilsa (resetKey o'zgarsa) — qaytadan urinadi.
import { Component } from "react";
import { reportClientError } from "./api.js";

export class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error, info) {
    reportClientError({ text: String(error?.message ?? error), stack: `${error?.stack ?? ""}\n${info?.componentStack ?? ""}`, where: this.props.where ?? null });
  }
  componentDidUpdate(prev) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.setState({ error: null });
  }
  render() {
    if (!this.state.error) return this.props.children;
    return (
      <section className="section">
        <h2>⚠️ Bu bo'limda xato chiqdi</h2>
        <p className="hint">Xato haqida bizga xabar yuborildi. Sahifani qayta yuklab ko'ring.</p>
        <p className="hint" style={{ wordBreak: "break-word" }}>
          {String(this.state.error?.message ?? this.state.error)}
        </p>
        <div className="account-actions">
          <button type="button" className="secondary plan-action" onClick={() => window.location.reload()}>
            🔄 Qayta yuklash
          </button>
        </div>
      </section>
    );
  }
}
