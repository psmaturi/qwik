// Shapes of the API payloads the web app reads.

export type TokenStatus = "WAITING" | "CALLED" | "SERVING" | "COMPLETED" | "CANCELLED" | "NO_SHOW" | "SKIPPED";
export type Strategy = "FIFO" | "PRIORITY" | "CAPACITY_MATCH";
export type CounterStatus = "OPEN" | "PAUSED" | "CLOSED";

export interface Estimate {
  sec: number;
  lowSec: number;
  highSec: number;
  label: string;
}

export interface FieldDef {
  key: string;
  label: string;
  type: "text" | "number" | "phone" | "select";
  required?: boolean;
  options?: string[];
  min?: number;
  max?: number;
}

export interface PublicStatus {
  version: number;
  displayCode: string;
  status: TokenStatus;
  serviceName: string | null;
  branch: { name: string; orgName: string; address: string | null; shortCode: string };
  position: number | null;
  ahead: number | null;
  estimate: Estimate | null;
  counterName: string | null;
  joinedAt: string;
  calledAt: string | null;
  nowServing: { displayCode: string; counterName: string }[];
  partySize: number;
  name: string | null;
  canCancel: boolean;
  canLate: boolean;
  canRejoin: boolean;
  canRate?: boolean;
  feedbackGiven: boolean;
  finished: boolean;
}

export interface DisplayState {
  version: number;
  generatedAt: string;
  branch: { name: string; orgName: string; shortCode: string; isOpen: boolean };
  nowServing: { counterId: string; counterName: string; displayCode: string; status: TokenStatus; calledAt: string | null }[];
  upNext: { serviceId: string; serviceName: string; prefix: string; waitingCount: number; estimate: Estimate | null; codes: string[] }[];
  counters: { id: string; name: string; status: CounterStatus }[];
}

export interface StaffToken {
  id: string;
  displayCode: string;
  number: number;
  status: TokenStatus;
  serviceId: string;
  priority: number;
  partySize: number;
  name: string | null;
  phoneMasked: string | null;
  fields: Record<string, unknown>;
  channel: "WHATSAPP" | "WEB" | "STAFF";
  joinedAt: string;
  calledAt: string | null;
  servedAt: string | null;
  counterId: string | null;
  counterName: string | null;
  rejoinCount: number;
  lateCount: number;
  position: number | null;
  ahead: number | null;
  estimate: Estimate | null;
  version: number;
}

export interface StaffSnapshot {
  version: number;
  generatedAt: string;
  branch: { id: string; name: string; shortCode: string; isOpen: boolean; orgName: string; noShowGraceSec: number };
  services: {
    id: string;
    name: string;
    prefix: string;
    strategy: Strategy;
    avgServiceSec: number;
    openCounters: number;
    waitingCount: number;
    newJoinerEstimate: Estimate | null;
    fieldsSchema: FieldDef[];
    tokens: StaffToken[];
  }[];
  counters: { id: string; name: string; status: CounterStatus; capacity: number; serviceIds: string[]; current: StaffToken | null }[];
  parked: StaffToken[];
  recent: StaffToken[];
}

export interface Branch {
  id: string;
  name: string;
  address: string | null;
  shortCode: string;
  timezone: string;
  openHours: Record<string, [string, string][]>;
  isOpen: boolean;
  noShowGraceSec: number;
  almostTurnThreshold: number;
  links: { shortCode: string; whatsappUrl: string | null; webJoinUrl: string; qrTarget: string };
  _count?: { services: number; counters: number };
}

export interface Service {
  id: string;
  name: string;
  description: string | null;
  prefix: string;
  avgServiceSec: number;
  maxQueue: number | null;
  fieldsSchema: FieldDef[];
  strategy: Strategy;
  priorityBurst: number;
  maxPassOver: number;
  isActive: boolean;
  sortOrder: number;
}

export interface Counter {
  id: string;
  name: string;
  capacity: number;
  status: CounterStatus;
  serviceIds: string[];
  assignedUserId: string | null;
  sortOrder: number;
}

export interface BranchDetail extends Branch {
  services: Service[];
  counters: Counter[];
}
