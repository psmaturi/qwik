/**
 * Tenant-scoped loaders. Every lookup includes orgId, so an id from another
 * organization behaves exactly like an id that doesn't exist (404, no leak).
 */
import { prisma } from "@tokenflow/db";
import { assertBranchAccess, type AuthUser } from "../plugins/auth";
import { badRequest, notFound } from "./errors";

export async function getBranchFor(user: AuthUser, branchId: string) {
  const branch = await prisma.branch.findFirst({ where: { id: branchId, orgId: user.orgId } });
  if (!branch) throw notFound("Branch");
  assertBranchAccess(user, branch.id);
  return branch;
}

export async function getServiceFor(user: AuthUser, serviceId: string) {
  const service = await prisma.service.findFirst({ where: { id: serviceId, orgId: user.orgId } });
  if (!service) throw notFound("Service");
  assertBranchAccess(user, service.branchId);
  return service;
}

export async function getCounterFor(user: AuthUser, counterId: string) {
  const counter = await prisma.counter.findFirst({ where: { id: counterId, orgId: user.orgId } });
  if (!counter) throw notFound("Counter");
  assertBranchAccess(user, counter.branchId);
  return counter;
}

/** Ensures all service ids exist in this org AND in the given branch. */
export async function assertServicesInBranch(orgId: string, branchId: string, serviceIds: string[]) {
  if (serviceIds.length === 0) return;
  const unique = [...new Set(serviceIds)];
  const found = await prisma.service.count({ where: { id: { in: unique }, orgId, branchId } });
  if (found !== unique.length) throw badRequest("One or more services do not belong to this branch");
}

/** Ensures a user id belongs to this org (and, when pinned, to this branch). */
export async function assertUserInOrg(orgId: string, userId: string, branchId?: string) {
  const u = await prisma.user.findFirst({ where: { id: userId, orgId }, select: { branchId: true } });
  if (!u) throw badRequest("User does not belong to this organization");
  if (branchId && u.branchId && u.branchId !== branchId) throw badRequest("User is assigned to a different branch");
}
