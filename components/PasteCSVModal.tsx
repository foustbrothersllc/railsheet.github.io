"use client";

import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { createClient } from "@/lib/supabase/client";
import {
  buildRows,
  inspectSheet,
  recomputeIssues,
  ColumnMapping,
  Field,
  MAPPABLE_FIELDS,
} from "@/lib/importParser";
import { ParsedTrailerRow, Trailer } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  DuplicateIncoming,
  DuplicateResolutionPanel,
  DuplicateRow,
  ResolvedFields,
} from "@/components/DuplicateResolutionPanel";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { useState } from "react";

interface PasteCSVModalProps {
  open: boolean;
  onClose: () => void;
}

type Stage = "paste" | "review" | "checking" | "duplicates" | "importing" | "done";

/** A row written for an equipment number that already exists. Deliberately
 * carries no `status`, so a re-import never moves a Departed trailer. */
type MergedPayload = DuplicateIncoming & { equipment_number: string };

/** What the upsert accepts: brand-new rows (which may set status) and merged
 * rows for existing equipment (which never do). pickup_number is nullable here
 * only to fit the merged shape — an existing row always has one, and new rows
 * are blocked by validation before they get this far. */
type UpsertRow = MergedPayload & { status?: "staged" };

export function PasteCSVModal({ open, onClose }: PasteCSVModalProps) {
  const supabase = createClient();
  const [stage, setStage] = useState<Stage>("paste");
  const [csvText, setCsvText] = useState("");
  const [rows, setRows] = useState<ParsedTrailerRow[]>([]);
  // The sheet is kept after parsing so an unrecognized column can be assigned
  // to a field here, without re-pasting.
  const [headers, setHeaders] = useState<string[]>([]);
  const [dataRows, setDataRows] = useState<unknown[][]>([]);
  const [mapping, setMapping] = useState<ColumnMapping | null>(null);
  // Columns explicitly dismissed, so they stop being asked about.
  const [ignoredColumns, setIgnoredColumns] = useState<number[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [importedCount, setImportedCount] = useState(0);
  // Where this batch goes: straight onto the live At Rail list (existing
  // behavior), or staged as a separate, not-yet-promoted numbered train so it
  // doesn't mix in with what's currently at rail.
  const [importMode, setImportMode] = useState<"at_rail" | "train">("at_rail");
  const [trainNumber, setTrainNumber] = useState("");
  // Rows whose equipment number already exists in the database — held here
  // while the duplicate-resolution panel is shown, alongside the rows that
  // are genuinely new and can go straight into the write.
  const [duplicates, setDuplicates] = useState<DuplicateRow[]>([]);
  const [freshRows, setFreshRows] = useState<ParsedTrailerRow[]>([]);
  // Existing trailers whose incoming data raised no disagreement.
  const [agreedRows, setAgreedRows] = useState<MergedPayload[]>([]);

  function reset() {
    setStage("paste");
    setCsvText("");
    setRows([]);
    setHeaders([]);
    setDataRows([]);
    setMapping(null);
    setIgnoredColumns([]);
    setError(null);
    setImportedCount(0);
    setImportMode("at_rail");
    setTrainNumber("");
    setDuplicates([]);
    setFreshRows([]);
    setAgreedRows([]);
  }

  function handleClose() {
    reset();
    onClose();
  }

  function parseCSVText() {
    setError(null);

    try {
      // Split by newlines and parse as CSV
      const lines = csvText
        .trim()
        .split("\n")
        .map((line) =>
          line.split(",").map((cell) => {
            const trimmed = cell.trim();
            return trimmed === "" ? null : trimmed;
          })
        );

      if (lines.length === 0) {
        setError("No data to parse.");
        return;
      }

      const sheet = inspectSheet(lines);
      if (sheet.dataRows.length === 0) {
        setError("Couldn't find any data rows in that CSV.");
        return;
      }

      setHeaders(sheet.headers);
      setDataRows(sheet.dataRows);
      setMapping(sheet.mapping);
      setIgnoredColumns([]);
      setRows(buildRows(sheet.dataRows, sheet.mapping));
      setStage("review");
    } catch (err) {
      console.error(err);
      setError("Couldn't parse that CSV. Make sure it's comma-separated.");
    }
  }

  /** Points `field` at this column and re-derives every row from the sheet. */
  function assignColumn(colIndex: number, field: Field) {
    if (!mapping) return;
    const next: ColumnMapping = { ...mapping, [field]: colIndex };
    setMapping(next);
    // Re-derived from the sheet, so any per-row edits typed below are dropped:
    // they were made against the previous columns.
    setRows(buildRows(dataRows, next));
  }

  function updateRow(rowIndex: number, patch: Partial<ParsedTrailerRow>) {
    setRows((current) => {
      const updated = current.map((r) =>
        r.row_index === rowIndex ? { ...r, ...patch } : r
      );
      return recomputeIssues(updated);
    });
  }

  // Deliberately omit status/assignment/flag/hot fields here. On INSERT
  // (brand-new equipment number) they fall back to the table's defaults
  // (status = 'at_rail', everything else null/false) — exactly right for
  // a new trailer. On UPDATE (equipment number already exists), leaving
  // them out means they're never touched, so re-importing the same data
  // never bounces an already-Departed trailer back to At Rail.
  function rowToPayload(r: ParsedTrailerRow) {
    return {
      equipment_number: r.equipment_number!,
      pickup_number: r.pickup_number!,
      origin: r.origin || null,
      origin_sort_type: r.origin_sort_type || null,
      destination: r.destination || null,
      destination_sort_type: r.destination_sort_type || null,
      load_percentage: r.load_percentage,
      due_date: r.due_date,
      // A train number is optional here — the batch can be "Numbered" with
      // no actual number and just shows as a generic "Staged Train" on the
      // dashboard. Left null for "at_rail" mode so a re-import never
      // accidentally re-stages an already-live trailer.
      train_number: importMode === "train" ? trainNumber.trim() || null : null,
      // Explicitly staged on brand-new rows only — this key is never
      // included for duplicates (see writeImport), so re-importing an
      // existing equipment number never bounces its status around.
      ...(importMode === "train" ? { status: "staged" as const } : {}),
    };
  }

  /** Blank means "the new sheet says nothing here" — a missing column and an
   * empty cell are treated the same, so neither can wipe a stored value. */
  function isBlank(v: unknown) {
    return v === null || v === undefined || String(v).trim() === "";
  }

  /**
   * Combines what's stored with what was just imported, for one trailer.
   *
   * - new blank, old has a value  -> keep the old value, silently
   * - new has a value, old blank  -> take the new value
   * - both set and equal          -> nothing to decide
   * - both set and different      -> a conflict, raised for the admin to settle
   *
   * So a re-import can only ever add information. It never removes any.
   */
  function mergeWithExisting(existing: Trailer, incoming: DuplicateIncoming) {
    const merged: DuplicateIncoming = { ...incoming };
    const conflictKeys: (keyof DuplicateIncoming)[] = [];

    (Object.keys(incoming) as (keyof DuplicateIncoming)[]).forEach((key) => {
      const oldVal = (existing as any)[key] ?? null;
      const newVal = incoming[key];

      if (isBlank(newVal)) {
        (merged as any)[key] = oldVal;
        return;
      }
      if (isBlank(oldVal)) return; // new information filling a gap
      if (String(oldVal) !== String(newVal)) conflictKeys.push(key);
    });

    return { merged, conflictKeys };
  }

  async function handleImport() {
    setStage("checking");
    const cleanRows = rows.filter((r) => r.issues.length === 0);
    const equipNums = cleanRows.map((r) => r.equipment_number!);

    const { data: existing, error: lookupError } = await supabase
      .from("trailers")
      .select("*")
      .in("equipment_number", equipNums);

    if (lookupError) {
      setError(lookupError.message);
      setStage("review");
      return;
    }

    const existingByEquip = new Map<string, Trailer>(
      (existing ?? []).map((t: Trailer) => [t.equipment_number, t])
    );

    const dups: DuplicateRow[] = [];
    const fresh: ParsedTrailerRow[] = [];
    // Already-merged rows that need no decision — written as-is.
    const agreed: MergedPayload[] = [];

    for (const r of cleanRows) {
      const match = existingByEquip.get(r.equipment_number!);
      if (!match) {
        fresh.push(r);
        continue;
      }

      const p = rowToPayload(r);
      const incoming: DuplicateIncoming = {
        pickup_number: p.pickup_number,
        origin: p.origin,
        origin_sort_type: p.origin_sort_type,
        destination: p.destination,
        destination_sort_type: p.destination_sort_type,
        load_percentage: p.load_percentage,
        due_date: p.due_date,
        train_number: p.train_number,
      };

      const { merged, conflictKeys } = mergeWithExisting(match, incoming);

      // train_number only counts as a disagreement when this batch is actually
      // being staged as a numbered train; otherwise it's noise.
      const realConflicts =
        importMode === "train" ? conflictKeys : conflictKeys.filter((k) => k !== "train_number");

      if (realConflicts.length === 0) {
        agreed.push({ equipment_number: r.equipment_number!, ...merged });
      } else {
        dups.push({
          equipment_number: r.equipment_number!,
          existing: match,
          incoming,
          conflictKeys: realConflicts,
          merged,
        });
      }
    }

    if (dups.length > 0) {
      setDuplicates(dups);
      setFreshRows(fresh);
      setAgreedRows(agreed);
      setStage("duplicates");
      return;
    }

    await writeImport([...fresh.map(rowToPayload), ...agreed], {});
  }

  async function writeImport(
    freshPayload: UpsertRow[],
    resolvedByEquip: Record<string, ResolvedFields>
  ) {
    setStage("importing");

    // Start from the merged row (old values already preserved) and lay the
    // admin's picks for the disputed fields over the top.
    const resolvedPayload = duplicates.map((d) => ({
      equipment_number: d.equipment_number,
      ...d.merged,
      ...(resolvedByEquip[d.equipment_number] ?? {}),
    }));

    const payload = [...freshPayload, ...agreedRows, ...resolvedPayload];

    const { error } = await supabase
      .from("trailers")
      .upsert(payload, { onConflict: "equipment_number", ignoreDuplicates: false });

    if (error) {
      setError(error.message);
      setStage(duplicates.length > 0 ? "duplicates" : "review");
      return;
    }

    setImportedCount(payload.length);
    setStage("done");
  }

  // Columns no field is reading and that haven't been dismissed. Derived from
  // the live mapping, so assigning one makes it drop off the list immediately.
  const unknownColumns = mapping
    ? headers
        .map((label, index) => ({ label, index }))
        .filter(
          ({ index }) =>
            !ignoredColumns.includes(index) &&
            !MAPPABLE_FIELDS.some(({ field }) => mapping[field] === index)
        )
    : [];

  const validRows = rows.filter((r) => r.issues.length === 0);
  const problemRows = rows.filter((r) => r.issues.length > 0);

  return (
    <Modal open={open} onClose={handleClose} title="Paste CSV Data">
      {stage === "paste" && (
        <div className="space-y-4">
          <div>
            <label className="block text-xs uppercase tracking-wide text-yard-muted mb-2">
              Paste CSV Data
            </label>
            <textarea
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder="Equipment #,Pickup #,Origin,Destination&#10;EMHU489025,PU123,CHI,NYC&#10;EMHU489026,PU124,LAX,DEN"
              rows={8}
              className="w-full px-3.5 py-3 rounded-card bg-yard-bg border border-yard-border focus:border-amber outline-none text-sm font-mono resize-none"
            />
            <p className="text-xs text-yard-muted mt-2">
              Paste data directly from Excel (copy and paste as CSV format)
            </p>
          </div>

          {error && (
            <p className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-card px-3 py-2">
              {error}
            </p>
          )}

          <Button
            className="w-full"
            disabled={csvText.trim().length === 0}
            onClick={parseCSVText}
          >
            Parse & Review
          </Button>
        </div>
      )}

      {stage === "review" && (
        <div className="space-y-5">
          <div className="flex gap-4 text-sm">
            <span className="flex items-center gap-1.5 text-okay">
              <CheckCircle2 size={16} /> {validRows.length} ready
            </span>
            <span className="flex items-center gap-1.5 text-amber">
              <AlertTriangle size={16} /> {problemRows.length} need attention
            </span>
          </div>

          {unknownColumns.length > 0 && (
            <div className="bg-amber/10 border border-amber/30 rounded-card px-3 py-2.5 space-y-2.5">
              <div>
                <p className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-amber">
                  <AlertTriangle size={13} />
                  {unknownColumns.length === 1
                    ? "Column not recognized"
                    : `${unknownColumns.length} columns not recognized`}
                </p>
                <p className="text-xs text-yard-faint mt-1">
                  Tell it what each one is and the data comes in with the rest. Leave it and
                  the column is skipped.
                </p>
              </div>

              {unknownColumns.map(({ label, index }) => (
                <div key={index} className="flex items-center gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-yard-text truncate">&quot;{label}&quot;</p>
                    <p className="text-[11px] text-yard-faint truncate">
                      {(() => {
                        const sample = dataRows[0]?.[index];
                        const text =
                          sample === null || sample === undefined ? "" : String(sample).trim();
                        return text ? `e.g. ${text}` : "no sample value";
                      })()}
                    </p>
                  </div>
                  <select
                    value=""
                    onChange={(e) => {
                      if (e.target.value === "__skip") {
                        setIgnoredColumns((c) => [...c, index]);
                      } else if (e.target.value) {
                        assignColumn(index, e.target.value as Field);
                      }
                    }}
                    className="h-9 px-2 shrink-0 rounded-md bg-yard-bg border border-yard-border text-xs text-yard-text outline-none focus:border-amber"
                  >
                    <option value="">Use as…</option>
                    {MAPPABLE_FIELDS.map(({ field, label: fieldLabel }) => (
                      <option key={field} value={field}>
                        {fieldLabel}
                        {mapping && mapping[field] !== null
                          ? ` (replaces ${headers[mapping[field] as number]})`
                          : ""}
                      </option>
                    ))}
                    <option value="__skip">Skip this column</option>
                  </select>
                </div>
              ))}
            </div>
          )}

          {problemRows.length > 0 && (
            <div>
              <p className="text-xs uppercase tracking-wide text-amber mb-2">Problem Rows</p>
              <div className="space-y-2 max-h-64 overflow-y-auto scrollbar-hidden">
                {problemRows.map((r) => (
                  <div
                    key={r.row_index}
                    className="bg-amber/5 border border-amber/25 rounded-card p-3 space-y-2"
                  >
                    <p className="text-xs text-amber">
                      Row {r.row_index + 1}: {r.issues.join(", ")}
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      {(
                        [
                          ["equipment_number", "Equipment #"],
                          ["pickup_number", "Pickup #"],
                          ["origin", "Origin"],
                          ["origin_sort_type", "Origin Sort"],
                          ["destination", "Destination"],
                          ["destination_sort_type", "Destination Sort"],
                        ] as const
                      ).map(([key, label]) => (
                        <input
                          key={key}
                          value={r[key] ?? ""}
                          onChange={(e) => updateRow(r.row_index, { [key]: e.target.value })}
                          placeholder={label}
                          className="h-9 px-2.5 rounded-md bg-yard-bg border border-yard-border text-xs focus:border-amber outline-none"
                        />
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {validRows.length > 0 && (
            <div>
              <p className="text-xs uppercase tracking-wide text-okay mb-2">
                Ready to Import
              </p>
              <div className="max-h-40 overflow-y-auto scrollbar-hidden space-y-1">
                {validRows.map((r) => (
                  <div
                    key={r.row_index}
                    className="flex items-center justify-between text-xs px-2.5 py-1.5 rounded-md bg-okay/5"
                  >
                    <span className="font-stencil font-semibold">{r.equipment_number}</span>
                    <span className="text-yard-faint">{r.destination}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {error && (
            <p className="text-sm text-danger bg-danger/10 border border-danger/30 rounded-card px-3 py-2">
              {error}
            </p>
          )}

          <div className="space-y-2 rounded-card border border-yard-border p-3">
            <p className="text-xs uppercase tracking-wide text-yard-muted">Import As</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setImportMode("at_rail")}
                className={cn(
                  "flex-1 h-9 rounded-card border text-xs font-semibold",
                  importMode === "at_rail"
                    ? "bg-amber/15 border-amber text-amber"
                    : "bg-yard-bg border-yard-border text-yard-muted hover:border-yard-borderLight"
                )}
              >
                Add to At Rail
              </button>
              <button
                type="button"
                onClick={() => setImportMode("train")}
                className={cn(
                  "flex-1 h-9 rounded-card border text-xs font-semibold",
                  importMode === "train"
                    ? "bg-train/15 border-train text-train"
                    : "bg-yard-bg border-yard-border text-yard-muted hover:border-yard-borderLight"
                )}
              >
                Number This Train
              </button>
            </div>
            {importMode === "train" && (
              <input
                value={trainNumber}
                onChange={(e) => setTrainNumber(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && validRows.length > 0) {
                    e.preventDefault();
                    handleImport();
                  }
                }}
                placeholder="Train Number"
                className="w-full h-9 px-2.5 rounded-md bg-yard-bg border border-yard-border text-sm focus:border-train outline-none"
              />
            )}
          </div>

          <div className="flex gap-3">
            <Button
              variant="secondary"
              onClick={() => setStage("paste")}
              className="flex-1"
            >
              Back
            </Button>
            <Button className="flex-1" disabled={validRows.length === 0} onClick={handleImport}>
              {importMode === "train"
                ? trainNumber.trim()
                  ? `Stage Train ${trainNumber.trim()} (${validRows.length})`
                  : `Stage Train (${validRows.length})`
                : `Import (${validRows.length})`}
            </Button>
          </div>
        </div>
      )}

      {stage === "checking" && (
        <div className="py-12 text-center">
          <div className="h-8 w-8 mx-auto rounded-full border-2 border-amber border-t-transparent animate-spin mb-4" />
          <p className="text-sm text-yard-muted">Checking for existing equipment…</p>
        </div>
      )}

      {stage === "duplicates" && (
        <DuplicateResolutionPanel
          duplicates={duplicates}
          showTrainNumber={importMode === "train"}
          onCancel={() => setStage("review")}
          onConfirm={(resolved) => writeImport(freshRows.map(rowToPayload), resolved)}
        />
      )}

      {stage === "importing" && (
        <div className="py-12 text-center">
          <div className="h-8 w-8 mx-auto rounded-full border-2 border-amber border-t-transparent animate-spin mb-4" />
          <p className="text-sm text-yard-muted">Importing trailers…</p>
        </div>
      )}

      {stage === "done" && (
        <div className="py-10 text-center space-y-4">
          <CheckCircle2 size={32} className="mx-auto text-okay" />
          <p className="text-sm text-yard-text">
            Imported {importedCount} trailer{importedCount === 1 ? "" : "s"}.
          </p>
          <Button onClick={handleClose} className="w-full">
            Done
          </Button>
        </div>
      )}
    </Modal>
  );
}
