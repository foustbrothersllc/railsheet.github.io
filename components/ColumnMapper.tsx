"use client";

import { ColumnMapping, MAPPABLE_FIELDS } from "@/lib/importParser";
import { cn } from "@/lib/utils";
import { AlertTriangle } from "lucide-react";

interface ColumnMapperProps {
  headers: string[];
  /** Used to show a sample value under each picked column. */
  firstDataRow: unknown[] | undefined;
  mapping: ColumnMapping;
  onChange: (mapping: ColumnMapping) => void;
  /** Columns auto-detection didn't claim, so a missed one isn't silent. */
  unmappedHeaders: string[];
}

const NOT_USED = "";

/**
 * Lets an admin correct which column feeds which field when auto-detection
 * gets it wrong — the escape hatch for a sheet whose headers aren't in the
 * alias list. Starts from whatever was detected, so the common case is just
 * reading it and moving on.
 */
export function ColumnMapper({
  headers,
  firstDataRow,
  mapping,
  onChange,
  unmappedHeaders,
}: ColumnMapperProps) {
  function setField(field: keyof ColumnMapping, value: string) {
    onChange({ ...mapping, [field]: value === NOT_USED ? null : Number(value) });
  }

  const sampleFor = (col: number | null) => {
    if (col === null || !firstDataRow) return null;
    const v = firstDataRow[col];
    const s = v === null || v === undefined ? "" : String(v).trim();
    return s === "" ? null : s;
  };

  const missingRequired = MAPPABLE_FIELDS.filter(
    (f) => f.required && mapping[f.field] === null
  );

  return (
    <div className="space-y-3">
      <div>
        <p className="text-xs uppercase tracking-wide text-yard-faint mb-1">Columns</p>
        <p className="text-xs text-yard-faint">
          Detected automatically. Change any that landed in the wrong place.
        </p>
      </div>

      {unmappedHeaders.length > 0 && (
        <p className="text-xs text-amber bg-amber/10 border border-amber/25 rounded-card px-3 py-2">
          Not recognized, so currently ignored: {unmappedHeaders.join(", ")}
        </p>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
        {MAPPABLE_FIELDS.map(({ field, label, required }) => {
          const col = mapping[field];
          const sample = sampleFor(col);
          return (
            <div key={field}>
              <label className="block text-[11px] uppercase tracking-wide text-yard-muted mb-1">
                {label}
                {required && <span className="text-amber"> *</span>}
              </label>
              <select
                value={col === null ? NOT_USED : String(col)}
                onChange={(e) => setField(field, e.target.value)}
                className={cn(
                  "w-full h-9 px-2 rounded-md bg-yard-bg border text-xs text-yard-text outline-none focus:border-amber",
                  required && col === null ? "border-amber/60" : "border-yard-border"
                )}
              >
                <option value={NOT_USED}>— not in this sheet —</option>
                {headers.map((h, i) => (
                  <option key={i} value={String(i)}>
                    {i + 1}. {h}
                  </option>
                ))}
              </select>
              <p className="text-[11px] text-yard-faint mt-1 truncate h-4">
                {sample ? `e.g. ${sample}` : "\u00A0"}
              </p>
            </div>
          );
        })}
      </div>

      {missingRequired.length > 0 && (
        <p className="flex items-center gap-1.5 text-xs text-amber">
          <AlertTriangle size={13} />
          {missingRequired.map((f) => f.label).join(" and ")} must be set before importing.
        </p>
      )}
    </div>
  );
}
