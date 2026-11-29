import QRCode from "qrcode";
import { config } from "../config";

export interface JoinLinks {
  shortCode: string;
  /** wa.me link with "JOIN <code>" pre-filled (null until a WhatsApp number is configured). */
  whatsappUrl: string | null;
  /** Web join page — the fallback for customers without WhatsApp. */
  webJoinUrl: string;
  /** What the QR code actually encodes: WhatsApp when available, otherwise the web page. */
  qrTarget: string;
}

/**
 * The QR only contains the branch short code. Editing the business name,
 * services, hours etc. never changes it, so printed posters keep working.
 */
export function joinLinks(shortCode: string): JoinLinks {
  const digits = (config.WHATSAPP_PHONE_NUMBER ?? "").replace(/\D/g, "");
  const whatsappUrl = digits ? `https://wa.me/${digits}?text=${encodeURIComponent(`JOIN ${shortCode}`)}` : null;
  const webJoinUrl = `${config.WEB_PUBLIC_URL}/j/${encodeURIComponent(shortCode)}`;
  return { shortCode, whatsappUrl, webJoinUrl, qrTarget: whatsappUrl ?? webJoinUrl };
}

const qrOptions = (size: number) => ({
  errorCorrectionLevel: "M" as const,
  margin: 2,
  width: size,
  color: { dark: "#111827", light: "#ffffff" },
});

export const qrPng = (text: string, size: number) => QRCode.toBuffer(text, { ...qrOptions(size), type: "png" });
export const qrSvg = (text: string, size: number) => QRCode.toString(text, { ...qrOptions(size), type: "svg" });
export const qrDataUrl = (text: string, size: number) => QRCode.toDataURL(text, qrOptions(size));
