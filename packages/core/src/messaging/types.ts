/**
 * Channel-agnostic outgoing message. The notification layer only talks to this
 * interface, so WhatsApp can be swapped for SMS / push / a dev simulator.
 */
export interface OutgoingMessage {
  /** E.164 phone, e.g. "+919876543210". */
  to: string;
  text: string;
  /** Up to 3 reply buttons (WhatsApp limit). Titles max 20 chars. */
  buttons?: { id: string; title: string }[];
  /** A list picker (up to 10 rows). */
  list?: { button: string; rows: { id: string; title: string; description?: string }[] };
}

export interface SendResult {
  providerMessageId: string;
}

export interface MessagingProvider {
  readonly name: string;
  send(msg: OutgoingMessage): Promise<SendResult>;
}

/** Inbound message, normalized from the WhatsApp webhook payload. */
export interface InboundMessage {
  providerMessageId: string;
  /** E.164 phone. */
  from: string;
  profileName?: string | null;
  /** Free text the customer typed (or the title of the button they tapped). */
  text: string;
  /** Id of the tapped reply button / list row, if any. */
  replyId?: string | null;
  timestamp?: number;
}
