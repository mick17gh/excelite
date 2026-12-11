import type { PaperWidth } from "@/lib/printing/types";

const COLUMNS: Record<PaperWidth, number> = { MM_58: 32, MM_76: 42, MM_80: 48 };

export function columnsForPaperWidth(width: PaperWidth): number {
  return COLUMNS[width] ?? 48;
}

export const PAPER_WIDTH_LABELS: Record<PaperWidth, string> = {
  MM_58: "58 mm",
  MM_76: "76 mm",
  MM_80: "80 mm",
};

const SYMBOL_REPLACEMENTS: [RegExp, string][] = [
  [/₵/g, "C"],
  [/€/g, "EUR "],
  [/£/g, "GBP "],
  [/₦/g, "N"],
  [/[‘’]/g, "'"],
  [/[“”]/g, '"'],
  [/[–—]/g, "-"],
  [/…/g, "..."],
  [/×/g, "x"],
  [/\u00a0/g, " "],
];

/** Cheap thermal printers print non-ASCII as garbage: map common symbols, strip accents, drop the rest. */
export function sanitizeThermalText(value: string | null | undefined): string {
  if (!value) return "";
  let text = String(value);
  for (const [pattern, replacement] of SYMBOL_REPLACEMENTS) text = text.replace(pattern, replacement);
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\x20-\x7e\n]/g, "")
    .replace(/[ \t]+/g, " ")
    .trim();
}

/** Word-wrap to `width` columns; words longer than a line are hard-split. */
export function wrapThermalText(value: string, width: number): string[] {
  const text = sanitizeThermalText(value);
  if (!text) return [""];
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let current = "";
    for (const rawWord of paragraph.split(" ")) {
      let word = rawWord;
      while (word.length > width) {
        if (current) {
          lines.push(current);
          current = "";
        }
        lines.push(word.slice(0, width));
        word = word.slice(width);
      }
      if (!word) continue;
      if (!current) current = word;
      else if (current.length + 1 + word.length <= width) current += ` ${word}`;
      else {
        lines.push(current);
        current = word;
      }
    }
    lines.push(current);
  }
  return lines;
}

/** Label left, value right-aligned on the last line; the label wraps when it doesn't fit. */
export function formatTwoColumnLine(left: string, right: string, columns: number): string[] {
  const value = sanitizeThermalText(right);
  const labelWidth = Math.max(8, columns - value.length - 1);
  const labelLines = wrapThermalText(left, labelWidth);
  const last = labelLines.pop() ?? "";
  const gap = Math.max(1, columns - last.length - value.length);
  return [...labelLines, `${last}${" ".repeat(gap)}${value}`];
}

export function ruleLine(columns: number, char = "-"): string {
  return char.repeat(columns);
}
