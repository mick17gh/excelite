import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/db-base", () => ({ baseDb: {} }));
vi.mock("@/lib/tenant/context", () => ({ getTenantState: vi.fn() }));

const { mergeWhere, TENANT_SCOPES } = await import("./prisma-scope");

/** Models with branch/org columns that are deliberately not auto-scoped. */
const UNSCOPED_ALLOWLIST = new Set([
  "User", // auth + platform staff; org filters are explicit in user actions
  "Session",
  "ChatSession", // per-user
  "PosOfflineMutation", // per-device queue, replayed through scoped actions
  "Organization",
]);

function modelsWithTenantColumns(): string[] {
  const schema = readFileSync(path.resolve(__dirname, "../../prisma/schema.prisma"), "utf8");
  const models: string[] = [];
  for (const match of schema.matchAll(/^model (\w+) \{([\s\S]*?)^\}/gm)) {
    const [, name, body] = match;
    if (/^\s+(organizationId|branchId|warehouseId)\s+String/m.test(body ?? "")) models.push(name!);
  }
  return models;
}

describe("mergeWhere", () => {
  it("adds the scope under AND and keeps unique fields at the top level", () => {
    expect(mergeWhere({ id: "a" }, { organizationId: "o" })).toEqual({
      id: "a",
      AND: [{ organizationId: "o" }],
    });
  });

  it("preserves existing AND clauses", () => {
    expect(mergeWhere({ AND: { x: 1 } }, { organizationId: "o" })).toEqual({
      AND: [{ x: 1 }, { organizationId: "o" }],
    });
  });

  it("handles missing where", () => {
    expect(mergeWhere(undefined, { organizationId: "o" })).toEqual({ AND: [{ organizationId: "o" }] });
  });
});

describe("TENANT_SCOPES coverage", () => {
  it("scopes every model that carries an organization, branch or warehouse column", () => {
    const missing = modelsWithTenantColumns().filter(
      (model) => !TENANT_SCOPES[model] && !UNSCOPED_ALLOWLIST.has(model),
    );
    expect(missing).toEqual([]);
  });

  it("org-column models filter by organizationId", () => {
    expect(TENANT_SCOPES.MenuItem?.where("org-1")).toEqual({ organizationId: "org-1" });
    expect(TENANT_SCOPES.Customer?.where("org-1")).toEqual({ organizationId: "org-1" });
  });

  it("branch-owned models filter through their branch", () => {
    expect(TENANT_SCOPES.Order?.where("org-1")).toEqual({ branch: { organizationId: "org-1" } });
  });
});
