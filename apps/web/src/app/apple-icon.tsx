import { ImageResponse } from "next/og";

export const size = { width: 180, height: 180 };
export const contentType = "image/png";

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#047857"/><g transform="translate(17 15) scale(0.68)"><circle cx="40" cy="40" r="27" fill="none" stroke="#fff" stroke-width="13"/><circle cx="40" cy="40" r="10" fill="#F97316"/><path d="M59 59 L81 81" stroke="#fff" stroke-width="12" stroke-linecap="round"/><path d="M87 64 V87 H64" fill="none" stroke="#fff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/></g></svg>`;

// Home-screen icon (iPhone needs a PNG; iOS rounds the corners itself).
export default function AppleIcon() {
  return new ImageResponse(
    // eslint-disable-next-line @next/next/no-img-element
    <img alt="" width={180} height={180} src={`data:image/svg+xml;utf8,${encodeURIComponent(ICON)}`} />,
    size,
  );
}
