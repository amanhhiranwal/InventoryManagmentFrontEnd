"use client";

/**
 * Sales Order Approval, under Masters.
 *
 * Who signs a sales order follows from the advance payment in its payment
 * terms, and from nothing else - not the customer type, not the discount.
 * Two lists of approvers, each in the order they sign: one for an order
 * that asks for an advance (more than 0%), one for an order that asks for
 * none. Out of the box they are the AVP then the CEO, and the Founder.
 *
 * A change applies to orders sent for approval afterwards; one already in
 * approval keeps the chain it was given. Reading and saving both need
 * sales_approval.manage (Roles & Access; a super admin always has it): the
 * server refuses anyone else, so a page that has loaded is one this person
 * may edit. The server checks every approver again on save.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { FiArrowLeft, FiArrowRight, FiX } from "react-icons/fi";

import { ListPage } from "@/components/crm/ListPageShell";
import Button from "@/components/ui/Button";
import PageHeader from "@/components/ui/PageHeader";
import {
  getApprovalRulesApi,
  saveApprovalRulesApi,
  type ApprovalRuleKey,
  type ApprovalRules,
} from "@/features/approvals/api/approvals.api";
import { errorDetail } from "@/features/procurement/api/procurement.api";
import {
  ErrorState,
  INPUT,
  LABEL,
  Loading,
} from "@/features/procurement/components/shared";
import { useUIStore } from "@/lib/store/ui.store";

type Draft = Record<ApprovalRuleKey, string[]>;

const toDraft = (rules: ApprovalRules): Draft => ({
  with_advance: [...(rules.rules.find((r) => r.key === "with_advance")?.steps ?? [])],
  without_advance: [...(rules.rules.find((r) => r.key === "without_advance")?.steps ?? [])],
});

export default function SalesOrderApprovalPage() {
  const { addToast } = useUIStore();

  const [rules, setRules] = useState<ApprovalRules | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [saving, setSaving] = useState(false);

  const show = (loaded: ApprovalRules) => {
    setRules(loaded);
    setDraft(toDraft(loaded));
  };

  const load = useCallback(async () => {
    setError(null);

    try {
      const loaded = await getApprovalRulesApi();
      setRules(loaded);
      setDraft(toDraft(loaded));
    } catch (failure) {
      const refused = (failure as { response?: { status?: number } })?.response?.status === 403;

      setForbidden(refused);
      setError(
        refused
          ? "You do not have access to Sales Order Approval. Ask an admin to tick it for your role on Roles & Access."
          : errorDetail(failure, "Could not load who signs a sales order."),
      );
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const changed = useMemo(
    () => (rules && draft ? JSON.stringify(draft) !== JSON.stringify(toDraft(rules)) : false),
    [rules, draft],
  );

  const problems = useMemo(() => {
    if (!rules || !draft) return [];

    return rules.rules
      .filter((rule) => draft[rule.key].length === 0)
      .map((rule) => `${rule.title}: needs at least one approver.`);
  }, [rules, draft]);

  const edit = (key: ApprovalRuleKey, change: (steps: string[]) => string[]) =>
    setDraft((current) => (current ? { ...current, [key]: change(current[key]) } : current));

  const move = (key: ApprovalRuleKey, from: number, to: number) =>
    edit(key, (steps) => {
      const next = [...steps];
      const [step] = next.splice(from, 1);
      next.splice(to, 0, step);
      return next;
    });

  const save = async () => {
    if (!draft) return;

    setSaving(true);

    try {
      show(await saveApprovalRulesApi(draft));
      addToast("Saved. Orders sent for approval from now on follow these.", "success");
    } catch {
      /* The API client shows the server's reason; the draft is kept so
         nothing typed is lost. */
    } finally {
      setSaving(false);
    }
  };

  if (error) return <ErrorState text={error} onRetry={forbidden ? undefined : load} />;
  if (!rules || !draft) return <Loading text="Loading who signs a sales order..." />;

  return (
    <ListPage>
      <PageHeader
        title="Sales Order Approval"
        description="Who signs a sales order follows from the advance payment in its payment terms - whatever the customer type or the discount. Orders already in approval keep the chain they were given."
      />

      {rules.warning && (
        <p role="alert" className="mb-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-[12px] text-amber-800">
          {rules.warning}
        </p>
      )}

      <div className="space-y-4">
        {rules.rules.map((rule) => {
          const steps = draft[rule.key];
          const unused = rules.options.filter((option) => !steps.includes(option));

          return (
            <section
              key={rule.key}
              aria-label={rule.title}
              className="rounded-xl bg-white p-5 dark:border dark:border-[#17304a] dark:bg-[#071929]"
            >
              <h2 className="text-[15px] font-medium text-[#474747] dark:text-white">{rule.title}</h2>
              <p className="mt-0.5 text-[12px] text-[#777777]">{rule.when}</p>

              <p className={`${LABEL} mt-4`}>Approved by, in order</p>

              <ol className="flex flex-wrap items-center gap-2">
                {steps.map((step, index) => (
                  <li key={step} className="flex items-center gap-1">
                    {index > 0 && (
                      <span className="px-1 text-[#999999]" aria-hidden>
                        →
                      </span>
                    )}
                    <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 py-1 pl-2 pr-1 text-[13px] text-slate-700 dark:bg-[#0b2034] dark:text-slate-200">
                      {step}
                      <button
                        type="button"
                        aria-label={`Move ${step} earlier`}
                        disabled={index === 0}
                        onClick={() => move(rule.key, index, index - 1)}
                        className="rounded p-1 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-[#17304a]"
                      >
                        <FiArrowLeft size={12} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Move ${step} later`}
                        disabled={index === steps.length - 1}
                        onClick={() => move(rule.key, index, index + 1)}
                        className="rounded p-1 hover:bg-slate-200 disabled:opacity-30 dark:hover:bg-[#17304a]"
                      >
                        <FiArrowRight size={12} />
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${step}`}
                        onClick={() => edit(rule.key, (current) => current.filter((s) => s !== step))}
                        className="rounded p-1 text-rose-600 hover:bg-rose-100 dark:hover:bg-rose-950/40"
                      >
                        <FiX size={12} />
                      </button>
                    </span>
                  </li>
                ))}

                {unused.length > 0 && steps.length < rules.max_approvers && (
                  <li>
                    <select
                      aria-label={`Add an approver to: ${rule.title}`}
                      className={`${INPUT} w-auto py-1.5`}
                      value=""
                      onChange={(event) => {
                        const value = event.target.value;
                        if (value) edit(rule.key, (current) => [...current, value]);
                      }}
                    >
                      <option value="">+ Add approver</option>
                      {unused.map((option) => (
                        <option key={option} value={option}>
                          {option}
                        </option>
                      ))}
                    </select>
                  </li>
                )}
              </ol>
            </section>
          );
        })}
      </div>

      <p className="mt-4 text-[11px] text-[#999999]">
        Whoever raised the order is taken off the levels they hold themselves: an AVP&apos;s own order skips the
        AVP, and the Founder&apos;s own order needs no approval. Each approver is the person holding that role in
        the raiser&apos;s own line; where nobody does, another holder of the role in the business (the longest
        serving, preferring the raiser&apos;s company), and failing that a super admin, approves.
      </p>

      <div className="mt-4">
        {problems.length > 0 && (
          <ul className="mb-3 space-y-0.5 text-[12px] text-rose-600" role="alert">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={save} loading={saving} disabled={!changed || problems.length > 0}>
            Save
          </Button>
          <Button variant="outline" disabled={!changed} onClick={() => show(rules)}>
            Reset
          </Button>
          {!changed && <span className="text-[12px] text-[#999999]">Make a change to save it.</span>}
        </div>
      </div>
    </ListPage>
  );
}
