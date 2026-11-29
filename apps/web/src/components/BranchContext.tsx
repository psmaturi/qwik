"use client";

import { createContext, useContext } from "react";
import type { BranchDetail } from "@/lib/types";

export interface BranchCtx {
  branch: BranchDetail;
  reload: () => Promise<void>;
}

export const BranchContext = createContext<BranchCtx | null>(null);

export function useBranch(): BranchCtx {
  const c = useContext(BranchContext);
  if (!c) throw new Error("useBranch must be used inside a branch page");
  return c;
}
