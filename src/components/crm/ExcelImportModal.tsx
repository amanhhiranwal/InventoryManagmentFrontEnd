"use client";

/* "Add From Excel": choose a sheet, see the first rows as they will be saved,
 * and send them. The first row of the sheet is the headers; each header is
 * matched to a field ignoring case, spaces and punctuation, so "PIN / ZIP
 * Code" and "pin code" land in the same place. The server checks every row
 * and answers with the ones it skipped and why, so just those can be fixed and
 * uploaded again. Reading the sheet happens here, in the browser; nothing is
 * kept until the server accepts a row. */

import { type ChangeEvent, type DragEvent, useRef, useState } from "react";
import { CgSpinner } from "react-icons/cg";
import { FiAlertTriangle, FiCheckCircle, FiDownload, FiFileText, FiUploadCloud, FiX } from "react-icons/fi";
import * as XLSX from "xlsx";

import Modal from "@/components/ui/Modal";

export type SheetRow = Record<string, string>;

export interface ImportOutcome {
  created: number;
  total: number;
  /** Rows not saved, with their sheet row number and why. */
  skipped: { row: number; name: string; reason: string }[];
}

export interface ImportConfig {
  title: string;
  /** What a row is: "vendor". */
  noun: string;
  /** Each field, with the headers (normalised) that mean it. */
  aliases: Record<string, string[]>;
  /** At least one of these must be found, else the sheet is not of this kind. */
  anyOf: string[];
  missingColumnHint: string;
  /** The file offered as a sample: its headers and one example row. */
  sample: { file: string; sheet: string; headers: string[]; row: string[] };
  /** The columns of the preview of what was read. */
  preview: { label: string; value: (row: SheetRow) => string | undefined }[];
  /** A line under the drop box, for what is particular to this sheet. */
  hint?: string;
  send: (rows: SheetRow[]) => Promise<ImportOutcome>;
}

const normalise = (header: string) => header.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The first sheet of a workbook, as rows of fields. A date cell is read as
    yyyy-mm-dd whatever format the cell shows. */
async function readRows(file: File, aliases: ImportConfig["aliases"]): Promise<SheetRow[]> {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: "array", cellDates: true });
  const sheet = workbook.SheetNames[0];
  if (!sheet) throw new Error("The file has no sheets.");
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheet], { defval: "", raw: false, dateNF: "yyyy-mm-dd" });
  /* The same cells as numbers: the shown text of a long whole number, an
     account number typed as one, is "1.23457E+11". */
  const exact = XLSX.utils.sheet_to_json<Record<string, unknown>>(workbook.Sheets[sheet], { defval: "", raw: true });
  const wholeDigits = (value: unknown) =>
    typeof value === "number" && Number.isInteger(value) && Math.abs(value) >= 1e11
      ? value.toLocaleString("fullwide", { useGrouping: false })
      : null;

  return raw
    .map((record, at) => {
      const byHeader = new Map(
        Object.entries(record).map(([key, value]) => [normalise(key), wholeDigits(exact[at]?.[key]) ?? String(value ?? "").trim()]),
      );
      const row: SheetRow = {};
      Object.entries(aliases).forEach(([field, names]) => {
        const match = names.find((name) => byHeader.get(name));
        if (match) row[field] = byHeader.get(match) as string;
      });
      return row;
    })
    /* Blank lines at the bottom of a sheet are not rows. */
    .filter((row) => Object.values(row).some(Boolean));
}

export default function ExcelImportModal({
  config,
  onClose,
  onImported,
}: {
  config: ImportConfig;
  onClose: () => void;
  /** After rows were saved, so the list can reload. */
  onImported: (outcome: ImportOutcome) => void;
}) {
  const input = useRef<HTMLInputElement | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<SheetRow[]>([]);
  const [error, setError] = useState("");
  const [dragging, setDragging] = useState(false);
  const [reading, setReading] = useState(false);
  const [sending, setSending] = useState(false);
  const [outcome, setOutcome] = useState<ImportOutcome | null>(null);
  const many = (count: number) => `${count} ${config.noun}${count === 1 ? "" : "s"}`;

  const reset = () => {
    setFile(null);
    setRows([]);
    setError("");
    setOutcome(null);
    if (input.current) input.current.value = "";
  };

  const accept = async (next: File) => {
    setError("");
    setOutcome(null);
    setRows([]);
    const extension = next.name.split(".").pop()?.toLowerCase();
    if (!extension || !["csv", "xlsx", "xls"].includes(extension)) return setError("Please upload a .xlsx, .xls or .csv file.");
    if (next.size > 10 * 1024 * 1024) return setError("The file is larger than 10 MB.");
    setFile(next);
    setReading(true);
    try {
      const parsed = await readRows(next, config.aliases);
      if (!parsed.length) return setError(`No ${config.noun} rows were found in the file.`);
      if (!parsed.some((row) => config.anyOf.some((field) => row[field]))) return setError(config.missingColumnHint);
      setRows(parsed);
    } catch {
      setError("The file could not be read. Check it opens in Excel and try again.");
    } finally {
      setReading(false);
    }
  };

  const downloadSample = () => {
    const sheet = XLSX.utils.aoa_to_sheet([config.sample.headers, config.sample.row]);
    const book = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(book, sheet, config.sample.sheet);
    XLSX.writeFile(book, config.sample.file);
  };

  const send = async () => {
    if (!rows.length) return;
    setSending(true);
    setError("");
    try {
      const answer = await config.send(rows);
      setOutcome(answer);
      if (answer.created > 0) onImported(answer);
    } catch (failure) {
      const detail = (failure as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setError(detail || "The import failed. Please try again.");
    } finally {
      setSending(false);
    }
  };

  return (
    <Modal isOpen onClose={onClose} title={config.title} size="lg">
      <div className="space-y-5">
        {!outcome && (
          <>
            <button
              type="button"
              onClick={() => input.current?.click()}
              onDragOver={(event) => event.preventDefault()}
              onDragEnter={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event: DragEvent<HTMLButtonElement>) => {
                event.preventDefault();
                setDragging(false);
                const dropped = event.dataTransfer.files?.[0];
                if (dropped) accept(dropped);
              }}
              className={`flex min-h-[124px] w-full flex-col items-center justify-center rounded-xl border border-dashed px-6 py-6 text-center transition ${
                dragging
                  ? "border-[#233353] bg-[#233353]/5"
                  : "border-[#d1d1d1] bg-white hover:bg-slate-50 dark:border-[#17304a] dark:bg-[#051422] dark:hover:bg-[#071929]"
              }`}
            >
              <FiUploadCloud className="text-2xl text-slate-400" />
              <span className="mt-3 text-[13px] text-slate-600 dark:text-slate-200">
                Drag and drop your file here, or <span className="font-semibold text-[#233353] underline dark:text-sky-400">Browse</span>
              </span>
              <span className="mt-1 text-[11px] text-slate-400">.xlsx, .xls or .csv · up to 10 MB · first row must be the headers</span>
            </button>
            <input
              ref={input}
              type="file"
              accept=".csv,.xlsx,.xls"
              aria-label={`Choose the file of ${config.noun}s`}
              className="hidden"
              onChange={(event: ChangeEvent<HTMLInputElement>) => {
                const picked = event.target.files?.[0];
                if (picked) accept(picked);
              }}
            />
            {config.hint && <p className="text-[11px] text-slate-500 dark:text-slate-400">{config.hint}</p>}

            {file && (
              <div className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-[#17304a] dark:bg-[#071929]">
                <div className="flex min-w-0 items-center gap-2">
                  {reading ? <CgSpinner className="shrink-0 animate-spin text-slate-400" /> : <FiFileText className="shrink-0 text-slate-500" />}
                  <span className="truncate text-[12px] font-medium text-slate-700 dark:text-slate-200">{file.name}</span>
                  {rows.length > 0 && (
                    <span className="shrink-0 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400">
                      {many(rows.length)} found
                    </span>
                  )}
                </div>
                <button type="button" onClick={reset} aria-label="Remove file" className="rounded-md p-1 text-slate-400 hover:text-rose-500">
                  <FiX />
                </button>
              </div>
            )}

            {/* The first rows as they will be saved, so a wrong column
                is caught before anything is created. */}
            {rows.length > 0 && (
              <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-[#17304a]">
                <table className="w-full min-w-[560px] text-left text-[11px]">
                  <thead className="bg-slate-50 text-[#777777] dark:bg-[#071929] dark:text-slate-400">
                    <tr>
                      {config.preview.map((column) => (
                        <th key={column.label} className="px-3 py-2 font-normal">{column.label}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 5).map((row, index) => (
                      <tr key={index} className="border-t border-slate-100 text-slate-700 dark:border-[#17304a] dark:text-slate-200">
                        {config.preview.map((column) => (
                          <td key={column.label} className="px-3 py-2">{column.value(row) || "—"}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {rows.length > 5 && (
                  <p className="border-t border-slate-100 px-3 py-2 text-[11px] text-slate-400 dark:border-[#17304a]">…and {rows.length - 5} more</p>
                )}
              </div>
            )}
          </>
        )}

        {outcome && (
          <div className="space-y-3" aria-live="polite">
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-[13px] text-emerald-700 dark:border-emerald-900/40 dark:bg-emerald-950/20 dark:text-emerald-400">
              <FiCheckCircle className="shrink-0" />
              {outcome.created} of {many(outcome.total)} imported.
            </div>
            {outcome.skipped.length > 0 && (
              <div className="rounded-lg border border-amber-200 dark:border-amber-900/40">
                <p className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-3 py-2 text-[12px] font-medium text-amber-700 dark:border-amber-900/40 dark:bg-amber-950/20 dark:text-amber-400">
                  <FiAlertTriangle className="shrink-0" />
                  {outcome.skipped.length} row{outcome.skipped.length === 1 ? " was" : "s were"} skipped. Fix {outcome.skipped.length === 1 ? "it" : "them"} and upload just {outcome.skipped.length === 1 ? "that row" : "those rows"} again.
                </p>
                <div className="max-h-56 overflow-y-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="text-[#777777] dark:text-slate-400">
                      <tr>
                        <th className="px-3 py-2 font-normal">Row</th>
                        <th className="px-3 py-2 font-normal">Name</th>
                        <th className="px-3 py-2 font-normal">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {outcome.skipped.map((item) => (
                        <tr key={`${item.row}-${item.name}`} className="border-t border-slate-100 text-slate-700 dark:border-[#17304a] dark:text-slate-200">
                          <td className="px-3 py-2">{item.row}</td>
                          <td className="px-3 py-2">{item.name}</td>
                          <td className="px-3 py-2">{item.reason}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}

        {error && (
          <p role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-[12px] text-rose-600 dark:bg-rose-950/20 dark:text-rose-400">
            {error}
          </p>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-slate-100 pt-4 dark:border-[#17304a]">
          <button type="button" onClick={downloadSample} className="inline-flex items-center gap-2 text-[12px] font-medium text-[#233353] hover:underline dark:text-sky-400">
            <FiDownload />
            Download sample file
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-[39px] rounded-lg border border-[#d1d1d1] bg-white px-4 text-[13px] text-slate-700 transition hover:bg-slate-50 dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-200"
            >
              {outcome ? "Close" : "Cancel"}
            </button>
            {outcome ? (
              <button type="button" onClick={reset} className="h-[39px] rounded-lg bg-[#273756] px-4 text-[13px] font-medium text-white transition hover:bg-[#18243a]">
                Upload Another File
              </button>
            ) : (
              <button
                type="button"
                onClick={send}
                disabled={!rows.length || sending || reading}
                className="inline-flex h-[39px] items-center gap-2 rounded-lg bg-[#273756] px-4 text-[13px] font-medium text-white transition hover:bg-[#18243a] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {sending && <CgSpinner className="animate-spin" />}
                {rows.length ? `Import ${many(rows.length)}` : "Import"}
              </button>
            )}
          </div>
        </div>
      </div>
    </Modal>
  );
}
