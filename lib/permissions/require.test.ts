import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/headers", () => ({ headers: vi.fn(async () => new Headers()) }));

const getSession = vi.fn();
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession } } }));

const baseDb = {
  user: { findUnique: vi.fn(), update: vi.fn() },
  session: { findUnique: vi.fn() },
  organization: { findUnique: vi.fn() },
  branch: { findUnique: vi.fn(), count: vi.fn() },
  warehouse: { findUnique: vi.fn() },
};
vi.mock("@/lib/db-base", () => ({ baseDb }));
vi.mock("@/lib/permissions/resolver", () => ({
  getEffectivePermissions: vi.fn(async () => []),
  hasPermissionInList: vi.fn(() => true),
}));

const { resolveOrganizationIdForSession, assertBranchInOrg, assertBranchesInOrg } = await import("./require");

beforeEach(() => {
  vi.clearAllMocks();
  getSession.mockResolvedValue({ user: { id: "u1" }, session: { id: "s1" } });
});

describe("resolveOrganizationIdForSession", () => {
  it("returns the user's own organization for client roles", async () => {
    baseDb.user.findUnique.mockResolvedValue({ role: "ADMIN", organizationId: "org-a" });
    await expect(resolveOrganizationIdForSession("u1")).resolves.toBe("org-a");
  });

  it("never falls back to another organization for users without one", async () => {
    baseDb.user.findUnique.mockResolvedValue({ role: "STAFF", organizationId: null });
    await expect(resolveOrganizationIdForSession("u1")).resolves.toBeNull();
  });

  it("derives (and backfills) the org from a legacy branch assignment", async () => {
    baseDb.user.findUnique.mockResolvedValue({ role: "STAFF", organizationId: null, branchId: "b1" });
    baseDb.branch.findUnique.mockResolvedValue({ organizationId: "org-b" });
    await expect(resolveOrganizationIdForSession("u1")).resolves.toBe("org-b");
    expect(baseDb.user.update).toHaveBeenCalledWith({ where: { id: "u1" }, data: { organizationId: "org-b" } });
  });

  it("platform staff act in the org entered for this session", async () => {
    baseDb.user.findUnique.mockResolvedValue({ role: "SUPER_ADMIN", organizationId: null });
    baseDb.session.findUnique.mockResolvedValue({ activeOrganizationId: "org-c" });
    baseDb.organization.findUnique.mockResolvedValue({ id: "org-c" });
    await expect(resolveOrganizationIdForSession("u1")).resolves.toBe("org-c");
  });

  it("platform staff without an entered org resolve to none (platform console)", async () => {
    baseDb.user.findUnique.mockResolvedValue({ role: "SUPER_ADMIN", organizationId: null });
    baseDb.session.findUnique.mockResolvedValue({ activeOrganizationId: null });
    await expect(resolveOrganizationIdForSession("u1")).resolves.toBeNull();
  });

  it("ignores an entered org that no longer exists", async () => {
    baseDb.user.findUnique.mockResolvedValue({ role: "SUPER_ADMIN", organizationId: null });
    baseDb.session.findUnique.mockResolvedValue({ activeOrganizationId: "gone" });
    baseDb.organization.findUnique.mockResolvedValue(null);
    await expect(resolveOrganizationIdForSession("u1")).resolves.toBeNull();
  });
});

describe("branch guards", () => {
  it("allows empty branch ids", async () => {
    await expect(assertBranchInOrg({ organizationId: "org-a" }, null)).resolves.toBeNull();
  });

  it("rejects branches outside the caller's organization", async () => {
    baseDb.branch.findUnique.mockResolvedValue({ organizationId: "org-b" });
    await expect(assertBranchInOrg({ organizationId: "org-a" }, "b-other")).resolves.toBe("Branch not found");
  });

  it("rejects unknown branches", async () => {
    baseDb.branch.findUnique.mockResolvedValue(null);
    await expect(assertBranchInOrg({ organizationId: "org-a" }, "b-missing")).resolves.toBe("Branch not found");
  });

  it("accepts branches inside the organization", async () => {
    baseDb.branch.findUnique.mockResolvedValue({ organizationId: "org-a" });
    await expect(assertBranchInOrg({ organizationId: "org-a" }, "b1")).resolves.toBeNull();
  });

  it("rejects a list when any branch is foreign", async () => {
    baseDb.branch.count.mockResolvedValue(1);
    await expect(assertBranchesInOrg({ organizationId: "org-a" }, ["b1", "b2"])).resolves.toBe(
      "Branch not found",
    );
  });
});
