/**
 * Phone numbers are stored in E.164-like form: "+919876543210".
 * WhatsApp sends "919876543210" (no plus). Local 10-digit numbers get the
 * default country code.
 */
export function normalizePhone(input: string, defaultCountryCode = "91"): string | null {
  const trimmed = input.trim();
  const hadPlus = trimmed.startsWith("+");
  let digits = trimmed.replace(/\D/g, "");
  if (!digits) return null;
  if (!hadPlus && digits.startsWith("00")) digits = digits.slice(2);
  else if (!hadPlus && digits.length === 11 && digits.startsWith("0")) digits = defaultCountryCode + digits.slice(1);
  else if (!hadPlus && digits.length === 10) digits = defaultCountryCode + digits;
  if (digits.length < 8 || digits.length > 15) return null;
  return `+${digits}`;
}

/** "+919876543210" -> "+91 ••••• •3210" (for staff screens / logs). */
export function maskPhone(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const last4 = phone.slice(-4);
  return `${phone.slice(0, 3)} ••••• ${last4}`;
}

/** "Rahul Kumar" -> "R*** K." (privacy on shared screens). */
export function maskName(name: string | null | undefined): string | null {
  if (!name) return null;
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return null;
  const first = `${parts[0]![0]!.toUpperCase()}***`;
  return parts.length > 1 ? `${first} ${parts[parts.length - 1]![0]!.toUpperCase()}.` : first;
}
