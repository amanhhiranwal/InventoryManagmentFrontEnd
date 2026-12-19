"use client";

/**
 * The two ticks on Masters that decide what Add Product asks for in
 * Inventory: a serial number, and an ECP rate. Shown on the Category Group
 * and Product Type forms; a ticked group covers every type under it.
 */

interface StockTicksProps {
  serial: boolean;
  ecp: boolean;
  onSerial: (next: boolean) => void;
  onEcp: (next: boolean) => void;
  /** Who the ticks apply to, as the start of a sentence: "A product of this type". */
  subject: string;
}

function Tick({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  hint: string;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-[#233353]"
      />
      <span className="min-w-0">
        <span className="block text-xs font-semibold text-slate-700 dark:text-slate-200">{label}</span>
        <span className="block text-[11px] text-slate-400">{hint}</span>
      </span>
    </label>
  );
}

export default function StockTicks({ serial, ecp, onSerial, onEcp, subject }: StockTicksProps) {
  return (
    <div className="space-y-2.5 rounded-xl border border-slate-200 p-3.5 dark:border-[#0d2336]">
      <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
        When adding a product in Inventory
      </p>

      <Tick
        checked={serial}
        onChange={onSerial}
        label="Serial number not needed"
        hint={`${subject} can be saved without a serial number.`}
      />

      <Tick
        checked={ecp}
        onChange={onEcp}
        label="ECP rate not needed"
        hint={`${subject} can be saved without an ECP rate.`}
      />
    </div>
  );
}
