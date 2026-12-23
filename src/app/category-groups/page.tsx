"use client";

import { useState, useEffect, useCallback } from "react";
import PageHeader from "@/components/ui/PageHeader";
import {
  ListPage,
  ListToolbar,
  PrimaryAction,
} from "@/components/crm/ListPageShell";
import Table from "@/components/ui/Table";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";
import Modal from "@/components/ui/Modal";
import { useUIStore } from "@/lib/store/ui.store";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { FiPlus, FiTrash2, FiTag } from "react-icons/fi";
import {
  getCategoryGroupsApi,
  createCategoryGroupApi,
  updateCategoryGroupApi,
  deleteCategoryGroupApi,
  CategoryGroupModel,
} from "@/features/inventory/api/inventory.api";
import StockTicks from "@/features/inventory/components/StockTicks";
import { useShowThenRefresh } from "@/lib/requestMemory";

export default function CategoryGroupsPage() {
  const { addToast } = useUIStore();
  /* Master data is maintained by the super admin; other roles given
     this page see it read-only. */
  const superAdmin = useAuthStore((state) => state.user?.is_super_admin === true);
  const [groups, setGroups] = useState<CategoryGroupModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [search, setSearch] = useState("");
  const [showAddModal, setShowAddModal] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [groupToDelete, setGroupToDelete] = useState<CategoryGroupModel | null>(null);

  // Form Fields
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [serialNotRequired, setSerialNotRequired] = useState(false);
  const [ecpNotRequired, setEcpNotRequired] = useState(false);

  /* The group whose ticks are being saved, so its boxes wait for the answer. */
  const [savingTicksId, setSavingTicksId] = useState<string | null>(null);

  const showThenRefresh = useShowThenRefresh();

  const fetchCategoryGroups = useCallback(async () => {
    try {
      setLoading(true);
      await showThenRefresh(["category-groups"], getCategoryGroupsApi, (answer) => {
        setGroups(answer);
        setLoading(false);
      });
    } catch (err) {
      console.error(err);
      addToast("Failed to fetch category groups.", "error");
    } finally {
      setLoading(false);
    }
  }, [addToast, showThenRefresh]);

  useEffect(() => {
    fetchCategoryGroups();
  }, [fetchCategoryGroups]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !code.trim()) {
      addToast("Name and Code are required.", "warning");
      return;
    }

    try {
      setSubmitting(true);
      await createCategoryGroupApi({
        name: name.trim(),
        code: code.toUpperCase().trim(),
        serial_not_required: serialNotRequired,
        ecp_not_required: ecpNotRequired,
      });
      addToast("Category Group created successfully!", "success");
      setName("");
      setCode("");
      setSerialNotRequired(false);
      setEcpNotRequired(false);
      setShowAddModal(false);
      fetchCategoryGroups();
    } catch (err: any) {
      console.error(err);
      addToast(err.response?.data?.detail || "Failed to create category group.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  /* Ticking or unticking a box saves at once; both ticks go together. */
  const handleTick = async (
    g: CategoryGroupModel,
    change: { serial_not_required?: boolean; ecp_not_required?: boolean },
  ) => {
    try {
      setSavingTicksId(g.id);
      const saved = await updateCategoryGroupApi(g.id, {
        serial_not_required: change.serial_not_required ?? Boolean(g.serial_not_required),
        ecp_not_required: change.ecp_not_required ?? Boolean(g.ecp_not_required),
      });
      setGroups((rows) => rows.map((row) => (row.id === g.id ? { ...row, ...saved } : row)));
    } catch (err: any) {
      console.error(err);
      addToast(err.response?.data?.detail || "Failed to save the change.", "error");
    } finally {
      setSavingTicksId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!groupToDelete) return;
    try {
      setDeleting(true);
      await deleteCategoryGroupApi(groupToDelete.id);
      addToast("Category Group deleted successfully.", "success");
      setShowDeleteModal(false);
      setGroupToDelete(null);
      fetchCategoryGroups();
    } catch (err) {
      console.error(err);
      addToast("Failed to delete category group.", "error");
    } finally {
      setDeleting(false);
    }
  };

  const filtered = groups.filter(
    (g) =>
      (g.name || "").toLowerCase().includes(search.toLowerCase()) ||
      (g.code || "").toLowerCase().includes(search.toLowerCase())
  );

  return (
    <ListPage>
      <PageHeader
        title="Category Groups Master"
        description="Manage main category groupings for products."
      />

      <ListToolbar
        search={search}
        onSearchChange={setSearch}
        placeholder="Search category groups"
        trailing={
          superAdmin ? (
            <PrimaryAction
              onClick={() => setShowAddModal(true)}
              icon={<FiPlus size={14} />}
            >
              Add Category Group
            </PrimaryAction>
          ) : undefined
        }
      />

      {/* Table draws its own card, spinner and empty state, so there is
          no second container or page-level ternary around it. */}
      <Table headers={["Category Group", "Code", "Serial Number", "ECP Rate", "Actions"]} loading={loading}>
            {filtered.map((g) => (
              <tr
                key={g.id}
                className="hover:bg-slate-50/50 dark:hover:bg-[#071929]/20 transition-all duration-150"
              >
                <td className="py-4 px-5 font-bold text-slate-800 dark:text-white text-sm">
                  <div className="flex items-center gap-2">
                    <FiTag className="text-primary" />
                    <span>{g.name}</span>
                  </div>
                </td>
                <td className="py-4 px-5">
                  <span className="inline-flex items-center rounded bg-primary-light/30 dark:bg-primary-light/5 text-primary px-2 py-0.5 text-xs font-semibold uppercase tracking-wider">
                    {g.code}
                  </span>
                </td>

                {/* Whether Add Product in Inventory asks for them, for every
                    type in this group. */}
                {(
                  [
                    ["serial_not_required", "serial number"],
                    ["ecp_not_required", "ECP rate"],
                  ] as const
                ).map(([field, what]) => (
                  <td key={field} className="py-4 px-5 text-xs">
                    {superAdmin ? (
                      <label className="inline-flex cursor-pointer items-center gap-2 text-slate-600 dark:text-slate-300">
                        <input
                          type="checkbox"
                          checked={Boolean(g[field])}
                          disabled={savingTicksId === g.id}
                          onChange={(e) => handleTick(g, { [field]: e.target.checked })}
                          aria-label={`${g.name}: ${what} not needed`}
                          className="h-4 w-4 cursor-pointer accent-[#233353] disabled:cursor-wait"
                        />
                        Not needed
                      </label>
                    ) : (
                      <span className={g[field] ? "text-slate-600 dark:text-slate-300" : "text-slate-400"}>
                        {g[field] ? "Not needed" : "Needed"}
                      </span>
                    )}
                  </td>
                ))}
                <td className="py-4 px-5 text-right">
                  <div className="flex justify-end gap-1.5">
                    {superAdmin && (
                      <button
                        onClick={() => {
                          setGroupToDelete(g);
                          setShowDeleteModal(true);
                        }}
                        className="p-1.5 text-slate-400 hover:text-rose-500 rounded-lg hover:bg-slate-100 dark:hover:bg-[#0d2336] border-none bg-transparent cursor-pointer"
                        title="Delete Category Group"
                      >
                        <FiTrash2 className="text-sm" />
                      </button>
                    )}
                  </div>
                </td>
              </tr>
            ))}
      </Table>

      {/* Add Modal */}
      <Modal
        isOpen={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add Category Group"
      >
        <form onSubmit={handleAdd} className="space-y-4">
          <Input
            label="Category Group Name"
            required
            placeholder="e.g. Hardware"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />

          <Input
            label="Category Group Code"
            required
            placeholder="e.g. HARDWARE"
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />

          <StockTicks
            serial={serialNotRequired}
            ecp={ecpNotRequired}
            onSerial={setSerialNotRequired}
            onEcp={setEcpNotRequired}
            subject="A product under any type in this group"
          />

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-[#0d2336]">
            <Button
              variant="outline"
              type="button"
              onClick={() => setShowAddModal(false)}
            >
              Cancel
            </Button>
            <Button type="submit" loading={submitting}>
              Save Group
            </Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      {showDeleteModal && groupToDelete && (
        <Modal
          isOpen={showDeleteModal}
          onClose={() => {
            setShowDeleteModal(false);
            setGroupToDelete(null);
          }}
          title="Delete Category Group"
        >
          <div className="space-y-4">
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Are you sure you want to delete category group <span className="font-bold text-slate-800 dark:text-white">{groupToDelete.name}</span>? This is permanent.
            </p>

            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-[#0d2336]">
              <Button
                variant="outline"
                onClick={() => {
                  setShowDeleteModal(false);
                  setGroupToDelete(null);
                }}
              >
                Cancel
              </Button>
              <Button variant="danger" onClick={handleConfirmDelete} loading={deleting}>
                Delete Group
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </ListPage>
  );
}
