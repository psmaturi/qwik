// Alphabet without look-alike characters (no 0/O, 1/I/L) so codes are easy to read and type.
const SHORT_CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

function randomIndex(max: number): number {
  const buf = new Uint32Array(1);
  globalThis.crypto.getRandomValues(buf);
  return buf[0]! % max;
}

/** Branch short code used in the QR / WhatsApp JOIN message, e.g. "BR-7KQ2". */
export function generateBranchShortCode(length = 4): string {
  let s = "";
  for (let i = 0; i < length; i++) s += SHORT_CODE_ALPHABET[randomIndex(SHORT_CODE_ALPHABET.length)];
  return `BR-${s}`;
}

/** Long random URL-safe slug for public token status links (not guessable). */
export function generatePublicSlug(bytes = 16): string {
  const buf = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(buf);
  let bin = "";
  for (const b of buf) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/** "A" + 27 -> "A27". */
export function formatDisplayCode(prefix: string, number: number): string {
  return `${prefix}${number}`;
}

/** Normalise a branch code typed by a customer: "br 7kq2" -> "BR-7KQ2". */
export function normalizeShortCode(input: string): string {
  const raw = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const body = raw.startsWith("BR") ? raw.slice(2) : raw;
  return `BR-${body}`;
}
