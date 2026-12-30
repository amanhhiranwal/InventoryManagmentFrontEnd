"use client";

/**
 * The business coordinator's advance box: what arrived, read against the
 * payment terms as it is typed. Styled as the sales order page's own form
 * fields, where it sits.
 */

import { numericText, parseAmount } from "@/components/crm/AmountInput";
import { money } from "@/features/fulfilment/api/fulfilment.api";

export interface AdvanceVerdict {
  amount: number;
  /** Why it cannot be accepted yet, or null. */
  blocked: string | null;
}

/**
 * Whether the typed advance can be accepted, against the order's terms.
 *
 * With an advance above 0% the amount the terms work out to has to be
 * entered - less is not accepted, and the order stays with the coordinator
 * until it is. With 0% nothing is asked for, so 0 is accepted. The server
 * holds the same rule whoever presses the button.
 */
export function advanceVerdict(
  typed: string,
  expected: number,
  grandTotal: number,
  hasInvoice: boolean,
  advancePercent: number,
): AdvanceVerdict {
  const amount = parseAmount(typed);
  const asked = advancePercent > 0;
  const shortBy = asked ? Math.max(0, expected - amount) : 0;
  const over = amount > grandTotal + 0.5;

  return {
    amount,
    blocked: !hasInvoice
      ? "Generate the proforma invoice from the sales order first."
      : asked && amount <= 0
        ? `Enter the advance received - the terms ask for ${money(expected)}.`
        : asked && shortBy > 0.5
          ? `Enter at least ${money(expected)} (${advancePercent}%) to accept it.`
          : over
            ? "The advance cannot be more than the order is worth."
            : null,
  };
}

export default function AdvanceEntry({
  id,
  typed,
  onType,
  expected,
  grandTotal,
  advancePercent,
}: {
  id: string;
  typed: string;
  onType: (value: string) => void;
  expected: number;
  grandTotal: number;
  advancePercent: number;
}) {
  const amount = parseAmount(typed);
  const asked = advancePercent > 0;
  const shortBy = asked ? Math.max(0, expected - amount) : 0;
  const over = amount > grandTotal + 0.5;

  return (
    <div>
      <label
        htmlFor={id}
        className="mb-1.5 block text-[10px] font-semibold text-slate-600 dark:text-slate-400"
      >
        Advance received (₹)
      </label>

      <input
        id={id}
        inputMode="decimal"
        value={typed}
        onChange={(event) => onType(numericText(event.target.value))}
        placeholder={asked ? String(Math.round(expected)) : "0"}
        className="h-9 w-full rounded-lg border border-slate-200 bg-white px-2 text-[11px] text-slate-700 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
      />

      <p
        className={`mt-1.5 text-[10px] ${
          amount <= 0
            ? "text-slate-400"
            : over || shortBy > 0.5
              ? "text-rose-600 dark:text-rose-400"
              : "text-emerald-600 dark:text-emerald-400"
        }`}
      >
        {over
          ? "That is more than the order is worth."
          : !asked && amount <= 0
            ? "No advance is asked for on these terms - 0 is accepted."
            : amount <= 0
              ? `The terms ask for ${money(expected)}.`
              : shortBy > 0.5
                ? `${money(shortBy)} short of the ${money(expected)} the terms ask for. It is not accepted until that amount is entered.`
                : `Meets the terms. Balance after it: ${money(grandTotal - amount)}.`}
      </p>
    </div>
  );
}
