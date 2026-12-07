"use client";

/**
 * Warranty Terms master.
 *
 * How long the cover runs. One term is the standard one: it is the cover
 * already included in the price, and every line falls back to it when
 * nobody picks another.
 *
 * Each term may carry a price per unit (before GST). A priced term is
 * listed in Add Products under the Warranty Terms tab and sold as its own
 * line; the server prices that line from here when a document is saved.
 *
 * AI is kept here too: one price per Interactive Flat Panel. A panel set to
 * AI = Yes in Add Products brings an "AI" line at this price.
 */

import { useCallback, useEffect, useState } from "react";
import { FiCpu, FiEdit2, FiPlus, FiShield, FiTrash2 } from "react-icons/fi";

import PageHeader from "@/components/ui/PageHeader";
import { ListPage, ListToolbar, PrimaryAction } from "@/components/crm/ListPageShell";
import Table from "@/components/ui/Table";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import api from "@/lib/axios";
import { useUIStore } from "@/lib/store/ui.store";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { useShowThenRefresh } from "@/lib/requestMemory";

export interface WarrantyTerm {
  id: string;
  name: string;
  years: number;
  is_default: boolean;
  /** Rupees per unit, before GST. */
  price: number;
  description?: string | null;
  is_active: boolean;
}

const rupees = (value: number) => `₹${value.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export default function WarrantyTermsPage() {
  const { addToast } = useUIStore();

  /* Master data is maintained by the super admin; other roles given this
     page see it read-only. */
  const superAdmin = useAuthStore((state) => state.user?.is_super_admin === true);

  const [terms, setTerms] = useState<WarrantyTerm[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState("");

  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<WarrantyTerm | null>(null);
  const [toDelete, setToDelete] = useState<WarrantyTerm | null>(null);

  const [name, setName] = useState("");
  const [years, setYears] = useState("");
  const [isDefault, setIsDefault] = useState(false);
  const [price, setPrice] = useState("");
  const [description, setDescription] = useState("");

  /* The AI add-on's single price per panel, before GST. */
  const [aiPrice, setAiPrice] = useState(0);
  const [editingAi, setEditingAi] = useState(false);
  const [aiDraft, setAiDraft] = useState("");
  const [savingAi, setSavingAi] = useState(false);

  const fetchAiPrice = useCallback(async () => {
    try {
      const { data } = await api.get("/api/v1/warranty-terms/ai");
      setAiPrice(Number(data?.data?.price) || 0);
    } catch (error) {
      console.error(error);
      addToast("Could not load the AI price.", "error");
    }
  }, [addToast]);

  useEffect(() => {
    fetchAiPrice();
  }, [fetchAiPrice]);

  const openAiEdit = () => {
    setAiDraft(aiPrice ? String(aiPrice) : "");
    setEditingAi(true);
  };

  const saveAi = async (event: React.FormEvent) => {
    event.preventDefault();

    const value = aiDraft.trim() === "" ? 0 : Number(aiDraft);
    if (!Number.isFinite(value) || value < 0) {
      addToast("Enter the price as an amount of 0 or more.", "warning");
      return;
    }

    setSavingAi(true);

    try {
      const { data } = await api.put("/api/v1/warranty-terms/ai", { price: value });
      setAiPrice(Number(data?.data?.price) || 0);
      addToast("AI price saved.", "success");
      setEditingAi(false);
    } catch (error) {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail || "The AI price could not be saved.";
      addToast(detail, "error");
    } finally {
      setSavingAi(false);
    }
  };

  const showThenRefresh = useShowThenRefresh();

  const fetchTerms = useCallback(async () => {
    try {
      setLoading(true);
      await showThenRefresh(["warranty-terms"], async () => (await api.get("/api/v1/warranty-terms")).data, (answer) => {
        setTerms(answer?.data || []);
        setLoading(false);
      });
    } catch (error) {
      console.error(error);
      addToast("Could not load the warranty terms.", "error");
    } finally {
      setLoading(false);
    }
  }, [addToast, showThenRefresh]);

  useEffect(() => {
    fetchTerms();
  }, [fetchTerms]);

  const openAdd = () => {
    setEditing(null);
    setName("");
    setYears("");
    setIsDefault(false);
    setPrice("");
    setDescription("");
    setShowForm(true);
  };

  const openEdit = (term: WarrantyTerm) => {
    setEditing(term);
    setName(term.name || "");
    setYears(String(term.years ?? ""));
    setIsDefault(term.is_default);
    setPrice(term.price ? String(term.price) : "");
    setDescription(term.description || "");
    setShowForm(true);
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();

    if (!name.trim()) {
      addToast("A name is required.", "warning");
      return;
    }

    const priceValue = price.trim() === "" ? 0 : Number(price);
    if (!Number.isFinite(priceValue) || priceValue < 0) {
      addToast("Enter the price as an amount of 0 or more.", "warning");
      return;
    }

    setSubmitting(true);

    try {
      const payload = {
        name: name.trim(),
        years: Number(years) || 0,
        is_default: isDefault,
        price: priceValue,
        description: description.trim() || undefined,
      };

      if (editing) {
        await api.put(`/api/v1/warranty-terms/${editing.id}`, payload);
        addToast("Warranty term updated.", "success");
      } else {
        await api.post("/api/v1/warranty-terms/", payload);
        addToast("Warranty term added.", "success");
      }

      setShowForm(false);
      fetchTerms();
    } catch (error) {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail || "That warranty term could not be saved.";
      addToast(detail, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDelete = async () => {
    if (!toDelete) return;

    setDeleting(true);

    try {
      await api.delete(`/api/v1/warranty-terms/${toDelete.id}`);
      addToast("Warranty term removed.", "success");
      setToDelete(null);
      fetchTerms();
    } catch (error) {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail || "That warranty term could not be removed.";
      addToast(detail, "error");
    } finally {
      setDeleting(false);
    }
  };

  const term = search.trim().toLowerCase();

  const filtered = terms.filter((row) =>
    [row.name, row.description, String(row.years)]
      .filter(Boolean)
      .some((field) => String(field).toLowerCase().includes(term)),
  );

  const showAi = !term || "ai interactive flat panel".includes(term);

  return (
    <ListPage>
      <PageHeader
        title="Warranty Terms Master"
        description="How long the cover runs, and its price per unit before GST. Priced terms can be added in Add Products, under the Warranty Terms tab."
      />

      <ListToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search warranty terms"
        trailing={
          superAdmin ? (
            <PrimaryAction onClick={openAdd} icon={<FiPlus size={14} />}>
              Add Warranty Term
            </PrimaryAction>
          ) : undefined
        }
      />

      <Table
        headers={["Term", "Years", "Price / Unit", "Description", "Actions"]}
        loading={loading}
      >
        {filtered.map((row) => (
          <tr
            key={row.id}
            className="transition-all duration-150 hover:bg-slate-50/50 dark:hover:bg-[#071929]/20"
          >
            <td className="px-5 py-4 text-sm font-bold text-slate-800 dark:text-white">
              <div className="flex items-center gap-2">
                <FiShield className="text-primary" />
                <span>{row.name}</span>

                {row.is_default && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-600 dark:bg-emerald-950/30">
                    Standard
                  </span>
                )}
              </div>
            </td>

            <td className="px-5 py-4 text-sm text-slate-500">{row.years}</td>

            <td className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">
              {row.price > 0
                ? `${rupees(row.price)} + GST`
                : row.is_default
                  ? "Included in the price"
                  : "Not priced"}
            </td>

            <td className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">
              {row.description || "-"}
            </td>

            <td className="px-5 py-4 text-right">
              <div className="flex justify-end gap-1.5">
                {superAdmin && (
                  <>
                    <button
                      onClick={() => openEdit(row)}
                      className="cursor-pointer rounded-lg border-none bg-transparent p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#233353] dark:hover:bg-[#0d2336]"
                      title={`Edit ${row.name}`}
                    >
                      <FiEdit2 className="text-sm" />
                    </button>

                    {/* The standard term is what every line falls back to,
                        so it cannot be the one that is removed. */}
                    {!row.is_default && (
                      <button
                        onClick={() => setToDelete(row)}
                        className="cursor-pointer rounded-lg border-none bg-transparent p-1.5 text-slate-400 hover:bg-slate-100 hover:text-rose-500 dark:hover:bg-[#0d2336]"
                        title={`Delete ${row.name}`}
                      >
                        <FiTrash2 className="text-sm" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </td>
          </tr>
        ))}

        {/* AI: one price for every Interactive Flat Panel, added as its
            own line when a panel's AI is set to Yes. */}
        {!loading && showAi && (
          <tr className="transition-all duration-150 hover:bg-slate-50/50 dark:hover:bg-[#071929]/20">
            <td className="px-5 py-4 text-sm font-bold text-slate-800 dark:text-white">
              <div className="flex items-center gap-2">
                <FiCpu className="text-primary" />
                <span>AI</span>
              </div>
            </td>

            <td className="px-5 py-4 text-sm text-slate-500">-</td>

            <td className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">
              {aiPrice > 0 ? `${rupees(aiPrice)} + GST` : "Not priced"}
            </td>

            <td className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400">
              Per Interactive Flat Panel with AI set to Yes.
            </td>

            <td className="px-5 py-4 text-right">
              <div className="flex justify-end gap-1.5">
                {superAdmin && (
                  <button
                    onClick={openAiEdit}
                    className="cursor-pointer rounded-lg border-none bg-transparent p-1.5 text-slate-400 hover:bg-slate-100 hover:text-[#233353] dark:hover:bg-[#0d2336]"
                    title="Edit AI price"
                  >
                    <FiEdit2 className="text-sm" />
                  </button>
                )}
              </div>
            </td>
          </tr>
        )}
      </Table>

      <Modal isOpen={editingAi} onClose={() => setEditingAi(false)} title="Edit AI Price">
        <form onSubmit={saveAi} className="space-y-4">
          <div>
            <Input
              label="Price per panel (₹, before GST)"
              type="number"
              min={0}
              step="0.01"
              placeholder="0"
              value={aiDraft}
              onChange={(event) => setAiDraft(event.target.value)}
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Charged once for each Interactive Flat Panel set to AI = Yes in
              Add Products. New documents use it straight away.
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-3 dark:border-[#0d2336]">
            <Button variant="outline" type="button" onClick={() => setEditingAi(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={savingAi}>
              Save AI Price
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={showForm}
        onClose={() => setShowForm(false)}
        title={editing ? "Edit Warranty Term" : "Add Warranty Term"}
      >
        <form onSubmit={save} className="space-y-4">
          <Input
            label="Term Name *"
            required
            placeholder="e.g. 5 Years"
            value={name}
            onChange={(event) => setName(event.target.value)}
          />

          <Input
            label="Years of cover"
            type="number"
            min={0}
            placeholder="5"
            value={years}
            onChange={(event) => setYears(event.target.value)}
          />

          <div>
            <Input
              label="Price per unit (₹, before GST)"
              type="number"
              min={0}
              step="0.01"
              placeholder="0"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Shown under the Warranty Terms tab in Add Products and charged
              per unit added. Leave at 0 for the standard cover.
            </p>
          </div>

          <label className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300">
            <input
              type="checkbox"
              checked={isDefault}
              onChange={(event) => setIsDefault(event.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-[#233353]"
            />
            This is the standard term
          </label>

          <p className="-mt-2 text-[11px] text-slate-400">
            Every product line falls back to the standard term. Setting this
            one unsets whichever term holds it now.
          </p>

          <Input
            label="Description"
            placeholder="What this cover includes"
            value={description}
            onChange={(event) => setDescription(event.target.value)}
          />

          <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-3 dark:border-[#0d2336]">
            <Button variant="outline" type="button" onClick={() => setShowForm(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              {editing ? "Save Changes" : "Save Warranty Term"}
            </Button>
          </div>
        </form>
      </Modal>

      {toDelete && (
        <Modal isOpen onClose={() => setToDelete(null)} title="Delete Warranty Term">
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-slate-500 dark:text-slate-400">
              Remove{" "}
              <span className="font-bold text-slate-800 dark:text-white">
                {toDelete.name}
              </span>
              ? Documents already quoting it keep the figure they were saved
              with, and it stops being offered on new ones.
            </p>

            <div className="flex items-center justify-end gap-3 border-t border-slate-100 pt-3 dark:border-[#0d2336]">
              <Button variant="outline" onClick={() => setToDelete(null)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={confirmDelete} loading={deleting}>
                Delete Warranty Term
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </ListPage>
  );
}
