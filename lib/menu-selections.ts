import { db } from "@/lib/db";
import { buildConfigurationKey, MAX_OPTION_GROUPS_PER_MENU_ITEM } from "@/lib/menu-option-client";

export { buildConfigurationKey, MAX_OPTION_GROUPS_PER_MENU_ITEM };

export type ResolvedMenuSelections = {
  configurationKey: string;
  configurationLabel: string;
  unitPrice: number;
  priceDeltaSum: number;
  resolvedOptionIds: string[];
};

type MenuOptionRow = {
  id: string;
  name: string;
  priceDelta: unknown;
  isDefault: boolean;
  isActive: boolean;
  sortOrder: number;
};

type MenuOptionGroupRow = {
  id: string;
  name: string;
  isRequired: boolean;
  minSelections: number;
  maxSelections: number;
  isActive: boolean;
  sortOrder: number;
  options: MenuOptionRow[];
};

export type MenuItemSelectionCatalog = {
  id: string;
  price: unknown;
  optionGroups: MenuOptionGroupRow[];
};

const catalogInclude = {
  optionGroups: {
    where: { isActive: true },
    orderBy: { sortOrder: "asc" as const },
    include: {
      options: {
        where: { isActive: true },
        orderBy: { sortOrder: "asc" as const },
      },
    },
  },
};

/** One DB round-trip for many menu items (option groups + options). */
export async function loadMenuItemSelectionCatalog(
  menuItemIds: string[],
): Promise<Map<string, MenuItemSelectionCatalog>> {
  const ids = [...new Set(menuItemIds.filter(Boolean))];
  if (ids.length === 0) return new Map();

  const rows = await db.menuItem.findMany({
    where: { id: { in: ids }, deletedAt: null },
    include: catalogInclude,
  });

  return new Map(rows.map((row) => [row.id, row as MenuItemSelectionCatalog]));
}

/** Apply default options for required groups when client sent none (in-memory). */
export function applyDefaultMenuItemSelectionsFromCatalog(
  menuItem: MenuItemSelectionCatalog | null | undefined,
  menuItemOptionIds: string[] | undefined | null,
): string[] {
  const selected = new Set(menuItemOptionIds || []);
  if (!menuItem?.optionGroups.length) return [...selected];

  for (const g of menuItem.optionGroups) {
    const picksInGroup = [...selected].filter((id) => g.options.some((o) => o.id === id));
    const minReq = g.isRequired ? g.minSelections : 0;
    if (picksInGroup.length >= minReq) continue;
    const def = g.options.find((o) => o.isDefault) || g.options[0];
    if (def && g.isRequired) selected.add(def.id);
  }

  return [...selected];
}

/** Validate selections and price against an already-loaded catalog row. */
export function resolveMenuItemSelectionsFromCatalog(
  menuItem: MenuItemSelectionCatalog | null | undefined,
  menuItemOptionIds: string[] | undefined | null,
): { ok: true; data: ResolvedMenuSelections } | { ok: false; error: string } {
  const selected = [...new Set(menuItemOptionIds || [])].filter(Boolean);

  if (!menuItem) {
    return { ok: false, error: "Menu item not found" };
  }

  const groups = menuItem.optionGroups;
  const basePrice = Number(menuItem.price);

  if (groups.length === 0) {
    if (selected.length > 0) {
      return { ok: false, error: "This product has no configurable options" };
    }
    return {
      ok: true,
      data: {
        configurationKey: "",
        configurationLabel: "",
        unitPrice: basePrice,
        priceDeltaSum: 0,
        resolvedOptionIds: [],
      },
    };
  }

  const optionById = new Map<
    string,
    { groupId: string; name: string; priceDelta: number; groupName: string }
  >();
  for (const g of groups) {
    for (const o of g.options) {
      optionById.set(o.id, {
        groupId: g.id,
        name: o.name,
        priceDelta: Number(o.priceDelta),
        groupName: g.name,
      });
    }
  }

  for (const id of selected) {
    if (!optionById.has(id)) {
      return { ok: false, error: `Invalid or inactive option: ${id}` };
    }
  }

  const selectedByGroup = new Map<string, string[]>();
  for (const id of selected) {
    const meta = optionById.get(id)!;
    const arr = selectedByGroup.get(meta.groupId) || [];
    arr.push(id);
    selectedByGroup.set(meta.groupId, arr);
  }

  for (const g of groups) {
    const picks = selectedByGroup.get(g.id) || [];
    const n = picks.length;
    const minReq = g.isRequired ? g.minSelections : 0;
    if (n > g.maxSelections) {
      return { ok: false, error: `At most ${g.maxSelections} selection(s) for "${g.name}"` };
    }
    if (n < minReq) {
      return { ok: false, error: `Select at least ${minReq} for "${g.name}"` };
    }
  }

  let priceDeltaSum = 0;
  const labelParts: string[] = [];
  for (const id of [...selected].sort()) {
    const meta = optionById.get(id)!;
    priceDeltaSum += meta.priceDelta;
    labelParts.push(`${meta.groupName}: ${meta.name}`);
  }

  const configurationKey = buildConfigurationKey(selected);
  const unitPrice = Math.round((basePrice + priceDeltaSum) * 100) / 100;

  return {
    ok: true,
    data: {
      configurationKey,
      configurationLabel: labelParts.join("; "),
      unitPrice,
      priceDeltaSum,
      resolvedOptionIds: selected,
    },
  };
}

/**
 * Defaults + resolve for many cart lines in one catalog fetch.
 */
export async function resolveCartLineSelections(
  lines: Array<{ menuItemId: string; menuItemOptionIds?: string[] | null }>,
): Promise<
  | { ok: true; data: ResolvedMenuSelections[] }
  | { ok: false; error: string }
> {
  const catalog = await loadMenuItemSelectionCatalog(lines.map((l) => l.menuItemId));
  const resolved: ResolvedMenuSelections[] = [];

  for (const line of lines) {
    const menuItem = catalog.get(line.menuItemId);
    const withDefaults = applyDefaultMenuItemSelectionsFromCatalog(
      menuItem,
      line.menuItemOptionIds,
    );
    const result = resolveMenuItemSelectionsFromCatalog(menuItem, withDefaults);
    if (!result.ok) return result;
    resolved.push(result.data);
  }

  return { ok: true, data: resolved };
}

/**
 * Validates selected menu options against catalog rules and returns
 * server-authoritative line price (base + sum of priceDelta) and display strings.
 */
export async function resolveMenuItemSelections(
  menuItemId: string,
  menuItemOptionIds: string[] | undefined | null,
): Promise<
  | { ok: true; data: ResolvedMenuSelections }
  | { ok: false; error: string }
> {
  const catalog = await loadMenuItemSelectionCatalog([menuItemId]);
  return resolveMenuItemSelectionsFromCatalog(catalog.get(menuItemId), menuItemOptionIds);
}

/** Apply default options for required groups when client sent none */
export async function applyDefaultMenuItemSelections(
  menuItemId: string,
  menuItemOptionIds: string[] | undefined | null,
): Promise<string[]> {
  const catalog = await loadMenuItemSelectionCatalog([menuItemId]);
  return applyDefaultMenuItemSelectionsFromCatalog(catalog.get(menuItemId), menuItemOptionIds);
}
