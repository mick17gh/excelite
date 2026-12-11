import { describe, expect, it } from "vitest";
import { getUserAssignableRoles } from "@/lib/permissions/labels";
import { canAssignRole, canEditUserWithRole, isOrgOwnerRole, isPlatformAdminRole } from "./roles";

describe("role guards", () => {
  it("SUPER_ADMIN is platform-only and never assignable from an org", () => {
    expect(isPlatformAdminRole("SUPER_ADMIN")).toBe(true);
    expect(isPlatformAdminRole("ADMIN")).toBe(false);
    expect(canAssignRole("SUPER_ADMIN", "SUPER_ADMIN")).toBe(false);
    expect(canAssignRole("ADMIN", "SUPER_ADMIN")).toBe(false);
  });

  it("only owners (or platform staff) can assign ADMIN", () => {
    expect(canAssignRole("ADMIN", "ADMIN")).toBe(true);
    expect(canAssignRole("SUPER_ADMIN", "ADMIN")).toBe(true);
    expect(canAssignRole("EXECUTIVE", "ADMIN")).toBe(false);
    expect(canAssignRole("BRANCH_MANAGER", "ADMIN")).toBe(false);
  });

  it("lower roles can be assigned by anyone with users:create", () => {
    expect(canAssignRole("EXECUTIVE", "STAFF")).toBe(true);
    expect(canAssignRole("BRANCH_MANAGER", "BRANCH_MANAGER")).toBe(true);
  });

  it("protects owners and platform staff from being edited by lower roles", () => {
    expect(canEditUserWithRole("EXECUTIVE", "ADMIN")).toBe(false);
    expect(canEditUserWithRole("ADMIN", "ADMIN")).toBe(true);
    expect(canEditUserWithRole("ADMIN", "SUPER_ADMIN")).toBe(false);
    expect(canEditUserWithRole("SUPER_ADMIN", "SUPER_ADMIN")).toBe(true);
    expect(canEditUserWithRole("BRANCH_MANAGER", "STAFF")).toBe(true);
  });

  it("isOrgOwnerRole covers ADMIN and platform staff acting inside an org", () => {
    expect(isOrgOwnerRole("ADMIN")).toBe(true);
    expect(isOrgOwnerRole("SUPER_ADMIN")).toBe(true);
    expect(isOrgOwnerRole("EXECUTIVE")).toBe(false);
  });

  it("assignable role dropdowns never offer SUPER_ADMIN, and only owners see ADMIN", () => {
    expect(getUserAssignableRoles("ADMIN")).toContain("ADMIN");
    expect(getUserAssignableRoles("ADMIN")).not.toContain("SUPER_ADMIN");
    expect(getUserAssignableRoles("SUPER_ADMIN")).not.toContain("SUPER_ADMIN");
    expect(getUserAssignableRoles("BRANCH_MANAGER")).not.toContain("ADMIN");
  });
});
