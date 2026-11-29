import type { FieldDef } from "./fields";

/**
 * Business templates pre-fill services, counters, fields and strategy during
 * onboarding. The owner can change everything afterwards — templates are just
 * starting configuration, never hard-coded behaviour.
 */
export type OrgTypeKey = "CLINIC" | "BANK" | "SALON" | "RESTAURANT" | "HOTEL" | "GOVERNMENT" | "OTHER";
export type StrategyKey = "FIFO" | "PRIORITY" | "CAPACITY_MATCH";

export interface TemplateService {
  name: string;
  prefix: string;
  avgServiceSec: number;
  strategy: StrategyKey;
  fields: FieldDef[];
}

export interface TemplateCounter {
  name: string;
  capacity: number;
  /** Prefixes of the services this counter serves. */
  serves: string[];
}

export interface BusinessTemplate {
  type: OrgTypeKey;
  label: string;
  description: string;
  counterNoun: string;
  services: TemplateService[];
  counters: TemplateCounter[];
}

const nameField: FieldDef = { key: "name", label: "Your name", type: "text", required: true };

export const BUSINESS_TEMPLATES: Record<OrgTypeKey, BusinessTemplate> = {
  CLINIC: {
    type: "CLINIC",
    label: "Clinic / Hospital",
    description: "One queue per doctor or department, priority for emergencies and seniors.",
    counterNoun: "Cabin",
    services: [
      {
        name: "General OPD",
        prefix: "A",
        avgServiceSec: 480,
        strategy: "PRIORITY",
        fields: [
          nameField,
          { key: "age", label: "Age", type: "number", required: false, min: 0, max: 120 },
          { key: "reason", label: "Reason for visit", type: "text", required: false },
        ],
      },
      { name: "Lab tests", prefix: "L", avgServiceSec: 240, strategy: "FIFO", fields: [nameField] },
    ],
    counters: [
      { name: "Dr. Cabin 1", capacity: 1, serves: ["A"] },
      { name: "Dr. Cabin 2", capacity: 1, serves: ["A"] },
      { name: "Lab desk", capacity: 1, serves: ["L"] },
    ],
  },
  BANK: {
    type: "BANK",
    label: "Bank / Post office",
    description: "One queue per service; counters can serve several services.",
    counterNoun: "Counter",
    services: [
      { name: "Cash deposit / withdrawal", prefix: "C", avgServiceSec: 240, strategy: "PRIORITY", fields: [nameField] },
      { name: "Loans", prefix: "L", avgServiceSec: 900, strategy: "FIFO", fields: [nameField] },
      { name: "KYC / Account opening", prefix: "K", avgServiceSec: 600, strategy: "FIFO", fields: [nameField] },
    ],
    counters: [
      { name: "Counter 1", capacity: 1, serves: ["C"] },
      { name: "Counter 2", capacity: 1, serves: ["C", "K"] },
      { name: "Counter 3", capacity: 1, serves: ["L", "K"] },
    ],
  },
  SALON: {
    type: "SALON",
    label: "Salon / Barber",
    description: "Queue per service with an optional preferred stylist.",
    counterNoun: "Chair",
    services: [
      {
        name: "Haircut",
        prefix: "H",
        avgServiceSec: 1200,
        strategy: "FIFO",
        fields: [
          nameField,
          { key: "stylist", label: "Preferred stylist", type: "select", required: false, options: ["Any", "Chair 1", "Chair 2"] },
        ],
      },
      { name: "Facial", prefix: "F", avgServiceSec: 1800, strategy: "FIFO", fields: [nameField] },
    ],
    counters: [
      { name: "Chair 1", capacity: 1, serves: ["H", "F"] },
      { name: "Chair 2", capacity: 1, serves: ["H"] },
    ],
  },
  RESTAURANT: {
    type: "RESTAURANT",
    label: "Restaurant",
    description: "Waitlist by party size, matched to free table capacity.",
    counterNoun: "Table",
    services: [
      {
        name: "Table waitlist",
        prefix: "T",
        avgServiceSec: 2700,
        strategy: "CAPACITY_MATCH",
        fields: [nameField, { key: "partySize", label: "Party size", type: "number", required: true, min: 1, max: 20 }],
      },
    ],
    counters: [
      { name: "Table 1", capacity: 2, serves: ["T"] },
      { name: "Table 2", capacity: 2, serves: ["T"] },
      { name: "Table 3", capacity: 4, serves: ["T"] },
      { name: "Table 4", capacity: 4, serves: ["T"] },
      { name: "Table 5", capacity: 6, serves: ["T"] },
    ],
  },
  HOTEL: {
    type: "HOTEL",
    label: "Hotel",
    description: "Reception check-in / check-out, concierge, and a restaurant waitlist by party size.",
    counterNoun: "Desk",
    services: [
      {
        name: "Check-in / Check-out",
        prefix: "R",
        avgServiceSec: 420,
        strategy: "PRIORITY",
        fields: [
          nameField,
          { key: "booking", label: "Booking ID (if any)", type: "text", required: false },
        ],
      },
      { name: "Concierge / Travel desk", prefix: "C", avgServiceSec: 300, strategy: "FIFO", fields: [nameField] },
      {
        name: "Restaurant table",
        prefix: "T",
        avgServiceSec: 2700,
        strategy: "CAPACITY_MATCH",
        fields: [nameField, { key: "partySize", label: "Party size", type: "number", required: true, min: 1, max: 20 }],
      },
    ],
    counters: [
      { name: "Reception 1", capacity: 1, serves: ["R"] },
      { name: "Reception 2", capacity: 1, serves: ["R", "C"] },
      { name: "Table 1", capacity: 2, serves: ["T"] },
      { name: "Table 2", capacity: 4, serves: ["T"] },
      { name: "Table 3", capacity: 6, serves: ["T"] },
    ],
  },
  GOVERNMENT: {
    type: "GOVERNMENT",
    label: "Government office",
    description: "Queue per service or document type; document checklist while waiting.",
    counterNoun: "Window",
    services: [
      { name: "New application", prefix: "N", avgServiceSec: 600, strategy: "PRIORITY", fields: [nameField] },
      { name: "Document verification", prefix: "D", avgServiceSec: 420, strategy: "FIFO", fields: [nameField] },
    ],
    counters: [
      { name: "Window 1", capacity: 1, serves: ["N"] },
      { name: "Window 2", capacity: 1, serves: ["N", "D"] },
    ],
  },
  OTHER: {
    type: "OTHER",
    label: "Other",
    description: "A single general queue — configure it any way you like.",
    counterNoun: "Desk",
    services: [{ name: "General", prefix: "A", avgServiceSec: 300, strategy: "FIFO", fields: [nameField] }],
    counters: [{ name: "Desk 1", capacity: 1, serves: ["A"] }],
  },
};
