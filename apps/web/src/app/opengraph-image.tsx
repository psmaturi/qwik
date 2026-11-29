import { ImageResponse } from "next/og";

export const alt = "Qwik: your turn, right on time";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const MARK = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><circle cx="40" cy="40" r="27" fill="none" stroke="#047857" stroke-width="13"/><circle cx="40" cy="40" r="10" fill="#F97316"/><path d="M59 59 L81 81" stroke="#047857" stroke-width="12" stroke-linecap="round"/><path d="M87 64 V87 H64" fill="none" stroke="#047857" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

// Share preview for links to Qwik (WhatsApp, LinkedIn, Slack...).
export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 90, background: "#F7F9F8", color: "#0F172A" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 28 }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img alt="" width={150} height={150} src={`data:image/svg+xml;utf8,${encodeURIComponent(MARK)}`} />
          <div style={{ fontSize: 150, fontWeight: 900, letterSpacing: -6 }}>qwik</div>
        </div>
        <div style={{ marginTop: 36, fontSize: 56, fontWeight: 700 }}>Your turn, right on time.</div>
        <div style={{ marginTop: 18, fontSize: 32, color: "#55606F" }}>Scan a QR, wait anywhere, get notified when it&apos;s your turn.</div>
        <div style={{ position: "absolute", right: 90, top: 90, display: "flex", background: "#F97316", color: "#0F172A", fontSize: 44, fontWeight: 900, padding: "10px 26px", borderRadius: 18 }}>A27</div>
      </div>
    ),
    size,
  );
}
