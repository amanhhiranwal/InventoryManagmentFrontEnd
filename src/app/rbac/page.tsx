"use client";

import { useEffect, useMemo, useState, useCallback } from "react";
import { AxiosError } from "axios";
import {
  getRolesApi,
  getPermissionsApi,
  createRoleApi,
  createPermissionApi,
  deleteRoleApi,
  assignPermissionToRoleApi,
  removePermissionFromRoleApi,
  getRolePermissionsApi,
  updateRoleApi,
  Role,
  Permission,
} from "@/features/rbac/api/rbac.api";
import { getMenuTreeApi, DBMenuItem } from "@/features/menus/api/menus.api";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { hasPermission } from "@/features/auth/utils/permissions";
import { useUIStore } from "@/lib/store/ui.store";
import {
  FiPlus,
  FiTrash2,
  FiShield,
  FiLock,
  FiSearch,
  FiChevronDown,
  FiChevronRight,
  FiCheck,
  FiMinus,
  FiEdit2,
} from "react-icons/fi";
import { CgSpinner } from "react-icons/cg";
import Button from "@/components/ui/Button";
import Card from "@/components/ui/Card";
import Input from "@/components/ui/Input";
import PageHeader from "@/components/ui/PageHeader";
import Modal from "@/components/ui/Modal";
import RoleProductScope from "@/features/stock/components/RoleProductScope";
import RoleStoreAccess from "@/features/stock/components/RoleStoreAccess";
import PeopleAccess from "@/features/rbac/components/PeopleAccess";

function CustomCheckbox({
  checked,
  indeterminate,
  onChange,
  disabled,
}: {
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? "mixed" : checked}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange();
      }}
      className={`w-4.5 h-4.5 rounded border transition-all flex items-center justify-center cursor-pointer shrink-0 ${
        disabled
          ? "opacity-40 cursor-not-allowed border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-400"
          : checked || indeterminate
          ? "bg-[#233353] dark:bg-sky-500 border-[#233353] dark:border-sky-500 text-white shadow-sm"
          : "border-slate-300 dark:border-slate-600 bg-white dark:bg-[#071929] hover:border-[#233353] dark:hover:border-sky-400"
      }`}
    >
      {checked && !indeterminate && <FiCheck className="text-xs stroke-[3] text-white" />}
      {indeterminate && <FiMinus className="text-xs stroke-[3] text-white" />}
    </button>
  );
}

/** The FastAPI error text, falling back to the older message field. */
function errorText(err: unknown, fallback: string) {
  const data = (err as AxiosError<{ detail?: string; message?: string }>)
    .response?.data;
  return (typeof data?.detail === "string" && data.detail) || data?.message || fallback;
}

/** Actions inside a page that need their own tick, beyond opening it.
    Keyed by the page's permission; the backend checks each key. */
const PAGE_ACTIONS: Record<string, { key: string; title: string }[]> = {
  "customer.read": [
    { key: "customer.bulk_upload", title: "Bulk Upload from Excel" },
  ],
  /* Its own tick rather than the customers one. Importing a few hundred
     enquiries and importing a few hundred people who have already bought
     are different privileges, and somebody may well be trusted with one
     and not the other. */
  "lead.read": [
    { key: "lead.bulk_upload", title: "Bulk Upload from Excel" },
    { key: "lead.export", title: "Export Data (download all to Excel)" },
  ],
  /* Taking a whole list away is its own trust, apart from seeing it.
     Checked on the server (routes/export.py). */
  "opportunity.read": [
    { key: "opportunity.export", title: "Export Data (download all to Excel)" },
  ],
  "quotation.read": [
    { key: "quotation.export", title: "Export Data (download all to Excel)" },
  ],
  "order.read": [
    { key: "order.export", title: "Export Data (download all to Excel)" },
  ],
  /* Adding a hundred people from HR's sheet is a bigger trust than seeing
     the list. Checked on the server (routes/user.py). */
  "user.read": [
    { key: "user.bulk_upload", title: "Bulk Upload from Excel" },
    { key: "user.update", title: "Edit Users, Roles, Companies & Warehouses" },
    { key: "user.delete", title: "Delete Users" },
  ],
  /* The product catalogue: seeing it is not changing it. Each checked on
     the server (routes/inventory.py). */
  "inventory.read": [
    { key: "inventory.create", title: "Add Products" },
    { key: "inventory.update", title: "Edit Products" },
    { key: "inventory.delete", title: "Delete Products" },
    { key: "inventory.bulk_upload", title: "Bulk Upload from Excel" },
  ],
  /* Stock In: recording what arrived is the storekeeper's; accepting it
     into stock is the inspector's (routes/grn.py). */
  "grn.read": [
    { key: "grn.create", title: "Record Goods Received (GRN)" },
    { key: "grn.post", title: "Post GRN Receipt (into Quarantine)" },
    { key: "grn.approve", title: "Quality Check (release Accepted Goods)" },
  ],
  "requisition.create": [
    { key: "requisition.export", title: "Export Data (download all to Excel)" },
  ],
  /* Procurement's working permissions (app/core/procurement.py). */
  "procurement.read": [
    { key: "procurement.manage", title: "Work Requisitions: Allocate Stock, Raise PR, Quotations" },
  ],
  "vendor.read": [
    { key: "vendor.manage", title: "Add & Edit Vendors" },
    { key: "vendor.approve", title: "Verify, Approve or Block Vendors" },
    { key: "vendor.bulk_upload", title: "Bulk Upload from Excel (Add From Excel)" },
    { key: "vendor.export", title: "Export Data (download all to Excel)" },
  ],
  /* The Projects master has its own ticks, apart from the other
     procurement masters, which share procurement_masters.manage. */
  "project.read": [
    { key: "project.manage", title: "Add, Edit & Delete Projects" },
  ],
  "purchase_order.read": [
    { key: "purchase_order.manage", title: "Create & Move Purchase Orders" },
    { key: "purchase_order.export", title: "Export Data (download all to Excel)" },
  ],
  /* The business coordinator's Sales Order list also shows orders waiting
     for approval, read only, naming the approver each is with. Checked on
     the server (sales_order_service.hidden_from_coordinator). */
  "coordination_desk.read": [
    { key: "order.pending_approval.read", title: "View Pending Approvals (read only)" },
    { key: "order.export", title: "Export Data (download all to Excel)" },
  ],
};

/** Actions keyed by the page's path, for pages whose ticks don't follow
    their view permission: Stock gathers every stock document, and Stock
    Out shows both dispatch orders and the earlier issued-units record. */
const PATH_ACTIONS: Record<string, { key: string; title: string }[]> = {
  /* Each document is prepared by one person and approved by another; a
     transfer is also shipped and received (routes/stock.py, transfers.py). */
  "/inventory/stock": [
    { key: "transfer.create", title: "Request Transfers" },
    { key: "transfer.approve", title: "Approve or Decline Transfers" },
    { key: "transfer.ship", title: "Ship Transfers (stock leaves, in transit)" },
    { key: "transfer.receive", title: "Receive Transfers (shortage & damage)" },
    { key: "stock.count.create", title: "Start Counts & Enter Quantities" },
    { key: "stock.count.approve", title: "Approve Counts (differences posted)" },
    { key: "stock.adjust.create", title: "Prepare Stock Adjustments" },
    { key: "stock.adjust.approve", title: "Approve Stock Adjustments" },
    { key: "stock.adjust.finance", title: "Approve Adjustments & Counts Above the Finance Limit" },
    { key: "stock.opening.create", title: "Prepare Opening Stock" },
    { key: "stock.opening.approve", title: "Approve Opening Stock" },
    { key: "vendor_return.create", title: "Prepare Vendor Returns" },
    { key: "vendor_return.approve", title: "Approve Vendor Returns (stock goes back)" },
    { key: "department_issue.create", title: "Ask to Issue Requisitioned Items from Stock" },
    { key: "department_issue.approve", title: "Approve Issues to Departments (stock goes out)" },
  ],
  /* Reserving is a sales/warehouse act, working the dispatch order is
     logistics', and committing it - the moment stock leaves - is its own
     tick (routes/dispatch.py). */
  "/inventory/stock-out": [
    { key: "stock.reserve", title: "Reserve & Release Stock for Sales Orders" },
    { key: "dispatch.manage", title: "Create Dispatch, Pick, Pack, Documents & POD" },
    { key: "dispatch.commit", title: "Commit Dispatch (stock goes out)" },
    { key: "stock_out.read", title: "See Issued Units (earlier flow)" },
  ],
};

/** A row of the matrix: a page, or an action inside the page above it. */
type MatrixRow = DBMenuItem & { action?: boolean };

/** Plain names for the verbs the permission catalogue uses. */
const VERBS: Record<string, string> = {
  create: "Create",
  update: "Edit",
  delete: "Delete",
  write: "Create & Edit",
  bulk_upload: "Bulk Upload",
  approve: "Approve",
  manage: "Manage",
  post: "Post",
  pay: "Record Payments for",
  menu: "Show Menu Group for",
  read: "Open",
};

const titleCase = (text: string) => text.replace(/\b\w/g, (c) => c.toUpperCase());

/** "lead.delete" under Leads reads "Delete Leads". */
function actionTitle(key: string, pageTitle: string) {
  const action = key.split(".").slice(1).join(".");
  const verb = VERBS[action] || titleCase(action.replace(/[._]/g, " "));
  return `${verb} ${pageTitle || titleCase(key.split(".")[0].replace(/_/g, " "))}`;
}

/** The ticks a page carries beyond opening it: the hand-written ones
    (PATH_ACTIONS / PAGE_ACTIONS, which have tailored names), then every
    other permission in the catalogue that shares the page's prefix. */
type ExtraActions = Record<string, { key: string; title: string }[]>;

/** The pages a menu group grants. A group with sub-pages grants those; a
    standalone page (Dashboard, Customers...) grants itself. Each page is
    followed by its actions, each needing its own tick. */
function groupPages(group: DBMenuItem, extra: ExtraActions = {}): MatrixRow[] {
  const pages =
    group.children && group.children.length > 0 ? group.children : [group];

  return pages.flatMap((page) => [
    page,
    ...[
      ...(PATH_ACTIONS[page.path || ""] || PAGE_ACTIONS[page.permission_key || ""] || []),
      ...(extra[page.id] || []),
    ].map((action) => ({
      ...page,
      id: `${page.id}:${action.key}`,
      title: action.title,
      permission_key: action.key,
      children: [],
      action: true,
    })),
  ]);
}

/** In the catalogue but checked by nothing on the server, so a tick would
    promise what it does not do: leads and customers are edited and deleted
    by who owns them, companies and locations only by the super admin, and
    the procurement keys are unused. Left off the matrix (grants already
    made stay, and do nothing). */
const NOT_ENFORCED = new Set([
  "lead.update",
  "lead.delete",
  "customer.create",
  "customer.update",
  "customer.delete",
  "company.create",
  "company.update",
  "company.delete",
  "location.create",
  "location.update",
  "location.delete",
  "procurement.approve",
  "procurement_desk.read",
  // Left from the tax invoice, since taken out of the app.
  "tax_invoice.create",
  "tax_invoice.edit_ship_to",
]);

/** Places every permission in the catalogue on the matrix, so none can be
    granted or taken away only behind the scenes: under the first page whose
    key shares its prefix ("lead.delete" under Leads), the rest in an
    "Other Permissions" group at the end. */
function placeCatalogue(tree: DBMenuItem[], catalogue: Permission[]) {
  const pages = tree.flatMap((g) => (g.children && g.children.length > 0 ? g.children : [g]));
  const shown = new Set<string>();
  for (const page of pages) {
    if (page.permission_key) shown.add(page.permission_key);
    for (const a of PATH_ACTIONS[page.path || ""] || PAGE_ACTIONS[page.permission_key || ""] || []) shown.add(a.key);
  }

  const extra: ExtraActions = {};
  const other: MatrixRow[] = [];
  for (const name of catalogue.map((p) => p.name).sort()) {
    if (!name || shown.has(name) || NOT_ENFORCED.has(name)) continue;
    shown.add(name);
    const prefix = name.split(".")[0];
    const page = pages.find((p) => (p.permission_key || "").split(".")[0] === prefix);
    if (page) {
      (extra[page.id] ||= []).push({ key: name, title: actionTitle(name, page.title) });
    } else {
      other.push({
        id: `other:${name}`,
        title: actionTitle(name, ""),
        permission_key: name,
        order_index: other.length,
        is_active: true,
        children: [],
        action: true,
      });
    }
  }

  /* Create, Edit, Delete in that order; anything else after, A to Z. */
  const ORDER = ["create", "update", "write", "delete", "bulk_upload"];
  const rank = (key: string) => {
    const i = ORDER.indexOf(key.split(".").slice(1).join("."));
    return i === -1 ? ORDER.length : i;
  };
  for (const list of Object.values(extra)) {
    list.sort((a, b) => rank(a.key) - rank(b.key) || a.key.localeCompare(b.key));
  }

  const otherGroup: DBMenuItem | null = other.length
    ? { id: "__other", title: "Other Permissions", order_index: 9999, is_active: true, children: other }
    : null;
  return { extra, otherGroup };
}

export default function RBACPage() {
  const { addToast } = useUIStore();
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [dbMenuTree, setDbMenuTree] = useState<DBMenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [creatingRole, setCreatingRole] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [roleForm, setRoleForm] = useState({ name: "", description: "" });
  const [roleToEdit, setRoleToEdit] = useState<Role | null>(null);
  const [editForm, setEditForm] = useState({ name: "", description: "" });
  const [savingEdit, setSavingEdit] = useState(false);

  // Selected role & permissions mapping state
  const [selectedRoleId, setSelectedRoleId] = useState<string | null>(null);
  const [selectedRolePermissions, setSelectedRolePermissions] = useState<Permission[]>([]);
  const [loadingRolePerms, setLoadingRolePerms] = useState(false);
  const [permSearchQuery, setPermSearchQuery] = useState("");
  const [togglingPermKey, setTogglingPermKey] = useState<string | null>(null);
  const [roleToDelete, setRoleToDelete] = useState<Role | null>(null);

  // Group Expand / Collapse State
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>({});

  const user = useAuthStore((state) => state.user);
  const superAdmin = user?.is_super_admin === true;
  /* Anyone given Roles & Access can open it, read-only and limited to the
     roles below their own; only the super admin changes anything. */
  const canReadRBAC = superAdmin || hasPermission("role.read");
  const canManageRoles = superAdmin;
  const canToggleKey = (key?: string | null) => Boolean(key) && superAdmin;

  /* Every permission in the catalogue, placed under its page; the ones
     that match no page form a last group. */
  const { extra: catalogueActions, otherGroup } = useMemo(
    () => placeCatalogue(dbMenuTree, permissions),
    [dbMenuTree, permissions],
  );
  const matrixGroups = useMemo(
    () => (otherGroup ? [...dbMenuTree, otherGroup] : dbMenuTree),
    [dbMenuTree, otherGroup],
  );

  const fetchRolePermissions = useCallback(async (roleId: string) => {
    try {
      setLoadingRolePerms(true);
      const data = await getRolePermissionsApi(roleId);
      setSelectedRolePermissions(data);
    } catch (err) {
      console.error(err);
      addToast("Failed to fetch role permissions.", "error");
    } finally {
      setLoadingRolePerms(false);
    }
  }, [addToast]);

  useEffect(() => {
    if (selectedRoleId) {
      fetchRolePermissions(selectedRoleId);
    } else {
      setSelectedRolePermissions([]);
    }
  }, [selectedRoleId, fetchRolePermissions]);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      const [rolesData, permsData, menusData] = await Promise.all([
        getRolesApi(),
        getPermissionsApi(),
        getMenuTreeApi(),
      ]);

      /* Top of the hierarchy first; roles not on any chart after them. */
      rolesData.sort(
        (a, b) =>
          (a.level ?? 99) - (b.level ?? 99) || a.name.localeCompare(b.name),
      );
      setRoles(rolesData);
      setPermissions(permsData);
      setDbMenuTree(menusData || []);
      
      // Auto-expand all loaded groups
      const initialExp: Record<string, boolean> = {};
      (menusData || []).forEach((g) => { initialExp[g.id] = true; });
      setExpandedGroups(initialExp);

      if (rolesData.length > 0 && !selectedRoleId) {
        setSelectedRoleId(rolesData[0].id);
      }
    } catch (err: unknown) {
      console.error(err);
      addToast(errorText(err, "Failed to fetch RBAC configuration."), "error");
    } finally {
      setLoading(false);
    }
  }, [addToast, selectedRoleId]);

  useEffect(() => {
    if (canReadRBAC) {
      fetchData();
    }
  }, [canReadRBAC, fetchData]);

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleForm.name) {
      addToast("Role name is required.", "warning");
      return;
    }

    try {
      setCreatingRole(true);
      await createRoleApi(roleForm.name, roleForm.description);
      addToast("Role created successfully!", "success");
      setRoleForm({ name: "", description: "" });
      fetchData();
    } catch (err: unknown) {
      console.error(err);
      addToast(errorText(err, "Failed to create role."), "error");
    } finally {
      setCreatingRole(false);
    }
  };

  const handleConfirmDeleteRole = async () => {
    if (!roleToDelete) return;
    const id = roleToDelete.id;
    try {
      setDeletingId(id);
      await deleteRoleApi(id);
      addToast("Role deleted successfully!", "success");
      if (selectedRoleId === id) {
        setSelectedRoleId(null);
      }
      setRoleToDelete(null);
      fetchData();
    } catch (err: unknown) {
      console.error(err);
      addToast(errorText(err, "Failed to delete role."), "error");
    } finally {
      setDeletingId(null);
    }
  };

  const handleSaveRoleEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleToEdit || !editForm.name.trim()) {
      addToast("Role name is required.", "warning");
      return;
    }

    try {
      setSavingEdit(true);
      await updateRoleApi(roleToEdit.id, editForm.name.trim(), editForm.description.trim());
      addToast("Role updated.", "success");
      setRoleToEdit(null);
      fetchData();
    } catch (err) {
      console.error(err);
      addToast(errorText(err, "Failed to update role."), "error");
    } finally {
      setSavingEdit(false);
    }
  };

  // Helper to ensure a permission exists in system registry before assigning to role
  const ensurePermissionExists = async (permKey: string): Promise<Permission | null> => {
    const existing = permissions.find((p) => p.name === permKey);
    if (existing) return existing;

    try {
      const created = await createPermissionApi(permKey, `Auto-registered system permission for ${permKey}`);
      setPermissions((prev) => [...prev, created]);
      return created;
    } catch {
      const recheck = permissions.find((p) => p.name === permKey);
      return recheck || null;
    }
  };

  // Toggle single permission key for selected role
  const handleTogglePermissionByKey = async (permKey: string) => {
    if (!selectedRoleId || !permKey) return;
    try {
      setTogglingPermKey(permKey);
      const permObj = await ensurePermissionExists(permKey);
      if (!permObj) {
        addToast(`Permission key '${permKey}' could not be registered.`, "error");
        return;
      }

      const isAssigned = selectedRolePermissions.some((p) => p.id === permObj.id || p.name === permKey);

      if (isAssigned) {
        await removePermissionFromRoleApi(selectedRoleId, permObj.id);
        addToast(`Removed '${permKey}' from role.`, "info");
      } else {
        await assignPermissionToRoleApi(selectedRoleId, permObj.id);
        addToast(`Assigned '${permKey}' to role!`, "success");
      }

      const updatedPerms = await getRolePermissionsApi(selectedRoleId);
      setSelectedRolePermissions(updatedPerms);
    } catch (err) {
      console.error(err);
      addToast(errorText(err, "Failed to update role permission."), "error");
    } finally {
      setTogglingPermKey(null);
    }
  };

  // Group Checkbox toggle handler: Select all or Deselect all submenus under a group
  const handleToggleGroup = async (group: DBMenuItem) => {
    if (!selectedRoleId) return;
    const allChildKeys = groupPages(group, catalogueActions)
      .map((c) => c.permission_key)
      .filter((k): k is string => canToggleKey(k));
    
    if (allChildKeys.length === 0) return;

    const assignedKeys = allChildKeys.filter((key) =>
      selectedRolePermissions.some((p) => p.name === key)
    );

    const shouldAssignAll = assignedKeys.length < allChildKeys.length;

    try {
      setTogglingPermKey(group.id);
      for (const key of allChildKeys) {
        const permObj = await ensurePermissionExists(key);
        if (!permObj) continue;

        const isCurrentlyAssigned = selectedRolePermissions.some(
          (p) => p.id === permObj.id || p.name === key
        );

        if (shouldAssignAll && !isCurrentlyAssigned) {
          await assignPermissionToRoleApi(selectedRoleId, permObj.id);
        } else if (!shouldAssignAll && isCurrentlyAssigned) {
          await removePermissionFromRoleApi(selectedRoleId, permObj.id);
        }
      }

      const updated = await getRolePermissionsApi(selectedRoleId);
      setSelectedRolePermissions(updated);
      addToast(
        shouldAssignAll
          ? `Enabled all '${group.title}' menu options!`
          : `Disabled all '${group.title}' menu options.`,
        "success"
      );
    } catch (err) {
      console.error(err);
      addToast(errorText(err, "Failed to update group permissions."), "error");
    } finally {
      setTogglingPermKey(null);
    }
  };

  // Quick Select All / Deselect All for entire application
  const handleSelectAllAll = async (select: boolean) => {
    if (!selectedRoleId) return;
    const allKeys = matrixGroups
      .flatMap((g) => groupPages(g, catalogueActions).map((c) => c.permission_key))
      .filter((k): k is string => canToggleKey(k));

    try {
      setLoadingRolePerms(true);
      for (const key of allKeys) {
        const permObj = await ensurePermissionExists(key);
        if (!permObj) continue;

        const isAssigned = selectedRolePermissions.some(
          (p) => p.id === permObj.id || p.name === key
        );

        if (select && !isAssigned) {
          await assignPermissionToRoleApi(selectedRoleId, permObj.id);
        } else if (!select && isAssigned) {
          await removePermissionFromRoleApi(selectedRoleId, permObj.id);
        }
      }

      const updated = await getRolePermissionsApi(selectedRoleId);
      setSelectedRolePermissions(updated);
      addToast(select ? "Granted all menu permissions to role!" : "Revoked all menu permissions from role.", "success");
    } catch (err) {
      console.error(err);
      addToast(errorText(err, "Failed to bulk update permissions."), "error");
    } finally {
      setLoadingRolePerms(false);
    }
  };

  const toggleGroupExpand = (groupId: string) => {
    setExpandedGroups((prev) => ({ ...prev, [groupId]: !prev[groupId] }));
  };

  if (!canReadRBAC) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] p-8 text-center bg-white dark:bg-[#051422] border border-slate-200 dark:border-[#0d2336] rounded-2xl shadow-xl backdrop-blur-md">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-3xl mb-4 animate-bounce">
          !
        </div>
        <h2 className="text-xl font-bold text-slate-800 dark:text-white mb-2">Access Denied</h2>
        <p className="text-slate-500 dark:text-slate-400 max-w-md text-sm">
          Your role has not been given Roles &amp; Access.
        </p>
      </div>
    );
  }

  const selectedRoleObj = roles.find((r) => r.id === selectedRoleId);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Role Permissions & Menu Matrix"
        description="Configure role-based sidebar menu permissions and security privileges across your organization."
      />

      <p className="-mt-3 text-xs text-slate-500 dark:text-slate-400">
        {superAdmin
          ? "Tick the pages each role can open; they appear in the sidebar for everyone with that role. Roles given Masters, Roles & Access or Workflows see them read-only - only the super admin can change them. Who sees whose records follows the hierarchy on the Workflows page."
          : "Read-only: you can see the pages given to the roles below yours. Only the super admin can change them."}
      </p>

      {loading ? (
        <Card className="p-20 flex flex-col items-center justify-center gap-3">
          <CgSpinner className="animate-spin text-4xl text-[#233353] dark:text-sky-400" />
          <p className="text-sm font-semibold text-slate-500">Loading menu matrix...</p>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 lg:items-start gap-6">
          
          {/* COLUMN 1: SECURITY ROLES LIST. On wide screens it stays in view
              and fills the window while the matrix, Products Shown and Store
              Access scroll beside it, instead of ending in a blank column. */}
          <div className="space-y-6 lg:col-span-1 lg:sticky lg:top-0">
            <Card
              title={
                <div className="flex items-center justify-between w-full">
                  <h3 className="font-bold text-slate-800 dark:text-white text-base flex items-center gap-2">
                    <FiShield className="text-[#233353] dark:text-sky-400 text-lg" />
                    <span>Security Roles</span>
                  </h3>
                  <span className="text-xs text-slate-400 font-semibold bg-slate-100 dark:bg-[#0d2336] px-2.5 py-1 rounded-full">
                    {roles.length} Roles
                  </span>
                </div>
              }
              className="lg:flex lg:max-h-[calc(100vh-6.5rem)] lg:flex-col"
              bodyClassName="lg:flex lg:min-h-0 lg:flex-1 lg:flex-col"
            >
              {superAdmin && (
                <form onSubmit={handleCreateRole} className="p-4 mb-4 rounded-xl border border-dashed border-slate-200 dark:border-[#0d2336] bg-slate-50/50 dark:bg-[#071929]/20 space-y-3">
                  <p className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                    Add New Security Role
                  </p>
                  <div className="space-y-2">
                    <Input
                      placeholder="Role Name (e.g. Area Head)"
                      required
                      value={roleForm.name}
                      onChange={(e) => setRoleForm((p) => ({ ...p, name: e.target.value }))}
                    />
                    <Input
                      placeholder="Role Description"
                      value={roleForm.description}
                      onChange={(e) => setRoleForm((p) => ({ ...p, description: e.target.value }))}
                    />
                  </div>
                  <Button type="submit" loading={creatingRole} size="sm" className="w-full" icon={<FiPlus />}>
                    Save Role
                  </Button>
                </form>
              )}

              <div className="divide-y divide-slate-100 dark:divide-[#0d2336] max-h-[500px] overflow-y-auto pr-1 space-y-1 lg:max-h-none lg:min-h-0 lg:flex-1">
                {roles.length === 0 && (
                  <p className="py-8 text-center text-xs text-slate-400">
                    {superAdmin
                      ? "No roles yet. Add one above."
                      : "There are no roles below yours in the hierarchy."}
                  </p>
                )}
                {roles.map((role) => {
                  const isSelected = selectedRoleId === role.id;
                  return (
                    <div 
                      key={role.id} 
                      onClick={() => setSelectedRoleId(role.id)}
                      className={`py-3 px-3 rounded-xl flex items-center justify-between group cursor-pointer transition-all ${
                        isSelected 
                          ? "bg-[#233353]/10 dark:bg-sky-500/10 border-l-4 border-[#233353] dark:border-sky-400 shadow-xs" 
                          : "hover:bg-slate-50 dark:hover:bg-[#071929]/30"
                      }`}
                    >
                      <div className="space-y-0.5 min-w-0 pr-2">
                        <p className={`font-bold text-sm truncate ${isSelected ? "text-[#233353] dark:text-sky-400" : "text-slate-800 dark:text-white"}`}>
                          {role.name}
                        </p>
                        <p className="text-xs text-slate-400 line-clamp-1 truncate">
                          {role.description || <span className="italic">No description</span>}
                        </p>
                        <p className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px] text-slate-500 dark:text-slate-400">
                          {role.level ? (
                            <span className="rounded-full bg-[#233353]/10 px-1.5 py-0.5 font-semibold text-[#233353] dark:bg-sky-500/10 dark:text-sky-300">
                              Level {role.level}
                            </span>
                          ) : (
                            <span className="rounded-full bg-slate-100 px-1.5 py-0.5 dark:bg-[#0d2336]">
                              Not in hierarchy
                            </span>
                          )}
                          {(role.parent_role_ids || []).length > 0 && (
                            <span className="truncate">
                              Reports to{" "}
                              {(role.parent_role_ids || [])
                                .map((id) => roles.find((r) => r.id === id)?.name)
                                .filter(Boolean)
                                .join(", ") || "a senior role"}
                            </span>
                          )}
                          <span>
                            {role.user_count ?? 0} user{role.user_count === 1 ? "" : "s"}
                          </span>
                        </p>
                      </div>

                      {superAdmin && (
                        <div className="flex shrink-0 items-center opacity-0 transition-all group-hover:opacity-100 focus-within:opacity-100">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setEditForm({ name: role.name, description: role.description || "" });
                            setRoleToEdit(role);
                          }}
                          className="text-slate-400 hover:text-[#233353] dark:hover:text-sky-300 p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-[#0d2336] transition-all cursor-pointer"
                          title="Edit Role"
                        >
                          <FiEdit2 className="text-sm" />
                        </button>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            setRoleToDelete(role);
                          }}
                          disabled={deletingId === role.id}
                          className="text-slate-400 hover:text-rose-500 p-1.5 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-950/20 transition-all cursor-pointer disabled:opacity-50 shrink-0"
                          title="Delete Role"
                        >
                          {deletingId === role.id ? (
                            <CgSpinner className="animate-spin text-sm" />
                          ) : (
                            <FiTrash2 className="text-sm" />
                          )}
                        </button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </Card>
          </div>

          {/* COLUMN 2 & 3: ROLE MENU ACCESS PERMISSION MATRIX (100% DATABASE-DRIVEN) */}
          <div className="space-y-6 lg:col-span-2">
            <Card
              title={
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
                  <div className="space-y-0.5">
                    <h3 className="font-bold text-slate-800 dark:text-white text-base flex items-center gap-2">
                      <FiLock className="text-[#233353] dark:text-sky-400 text-lg" />
                      <span>Role Menu Access Matrix</span>
                    </h3>
                    <p className="text-xs font-semibold text-[#233353] dark:text-sky-400">
                      Target Role: {selectedRoleObj?.name || "Select a role..."}
                    </p>
                  </div>

                  {selectedRoleId && canManageRoles && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleSelectAllAll(true)}
                        className="px-2.5 py-1 text-xs font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 rounded-lg transition-all cursor-pointer"
                      >
                        Select All
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectAllAll(false)}
                        className="px-2.5 py-1 text-xs font-bold text-slate-600 dark:text-slate-400 bg-slate-100 dark:bg-[#071929] hover:bg-slate-200 rounded-lg transition-all cursor-pointer"
                      >
                        Deselect All
                      </button>
                    </div>
                  )}
                </div>
              }
            >
              {!selectedRoleId ? (
                <div className="py-20 text-center text-slate-400">
                  Select a role from the left list to configure its menu access permissions.
                </div>
              ) : loadingRolePerms ? (
                <div className="flex flex-col items-center justify-center py-20 gap-3">
                  <CgSpinner className="animate-spin text-3xl text-[#233353] dark:text-sky-400" />
                  <p className="text-xs font-semibold text-slate-400">Compiling permission tree...</p>
                </div>
              ) : (
                <div className="space-y-5">
                  {/* Search Filter Bar */}
                  <div className="relative">
                    <FiSearch className="absolute left-3.5 top-3 text-slate-400 text-sm" />
                    <input
                      type="text"
                      placeholder="Search menu groups and submenus..."
                      value={permSearchQuery}
                      onChange={(e) => setPermSearchQuery(e.target.value)}
                      className="w-full rounded-xl border border-slate-200 dark:border-[#0d2336] bg-slate-50/50 dark:bg-[#071929]/50 pl-10 pr-4 py-2.5 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 outline-none focus:border-[#233353] dark:focus:border-sky-400 transition-all"
                    />
                  </div>

                  {/* Hierarchical Tree Container */}
                  <div className="space-y-4 max-h-[550px] overflow-y-auto pr-1">
                    {matrixGroups.filter((group) => {
                      if (!permSearchQuery) return true;
                      const query = permSearchQuery.toLowerCase();
                      return (
                        group.title.toLowerCase().includes(query) ||
                        groupPages(group, catalogueActions).some(
                          (row) =>
                            row.title.toLowerCase().includes(query) ||
                            (row.permission_key || "").toLowerCase().includes(query),
                        )
                      );
                    }).map((group) => {
                      const isExpanded = expandedGroups[group.id] ?? true;
                      const children = groupPages(group, catalogueActions);

                      // Check submenus assigned for this group
                      const childPermKeys = children
                        .map((c) => c.permission_key)
                        .filter((k): k is string => Boolean(k));
                      
                      const assignedChildCount = childPermKeys.filter((key) =>
                        selectedRolePermissions.some((p) => p.name === key)
                      ).length;

                      const isAllChecked = assignedChildCount === childPermKeys.length && childPermKeys.length > 0;
                      const isIndeterminate = assignedChildCount > 0 && assignedChildCount < childPermKeys.length;
                      const isGroupToggling = togglingPermKey === group.id;

                      return (
                        <div
                          key={group.id}
                          className="rounded-2xl border border-slate-200/80 dark:border-[#0d2336] bg-white dark:bg-[#051422] overflow-hidden shadow-xs"
                        >
                          {/* Group Header Row */}
                          <div className="flex items-center justify-between px-4 py-3 bg-slate-50/70 dark:bg-[#071929]/50 border-b border-slate-100 dark:border-[#0d2336]">
                            <div className="flex items-center gap-3">
                              <button
                                type="button"
                                onClick={() => toggleGroupExpand(group.id)}
                                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 border-none bg-transparent cursor-pointer"
                              >
                                {isExpanded ? (
                                  <FiChevronDown className="text-base" />
                                ) : (
                                  <FiChevronRight className="text-base" />
                                )}
                              </button>

                              <div className="flex items-center gap-2">
                                <CustomCheckbox
                                  checked={isAllChecked}
                                  indeterminate={isIndeterminate}
                                  disabled={
                                    isGroupToggling ||
                                    !childPermKeys.some((key) => canToggleKey(key))
                                  }
                                  onChange={() => handleToggleGroup(group)}
                                />
                                <span className="font-extrabold text-sm text-slate-900 dark:text-white font-sans">
                                  {group.title}
                                </span>
                              </div>
                            </div>

                            <div className="flex items-center gap-2">
                              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 bg-white dark:bg-[#0d2336] px-2.5 py-0.5 rounded-full border border-slate-200 dark:border-slate-800">
                                {children.length > 1
                                  ? `${assignedChildCount} / ${childPermKeys.length} ${
                                      group.children && group.children.length > 0 && !children.some((c) => c.action)
                                        ? "Submenus"
                                        : "Permissions"
                                    } Enabled`
                                  : assignedChildCount > 0
                                    ? "Page Enabled"
                                    : "Page Hidden"}
                              </span>
                            </div>
                          </div>

                          {/* Submenus Tree Body */}
                          {isExpanded && children.length > 0 && (
                            <div className="p-3 pl-11 space-y-2 bg-white dark:bg-[#051422]">
                              {children
                                .filter((child) =>
                                  !permSearchQuery ||
                                  group.title.toLowerCase().includes(permSearchQuery.toLowerCase()) ||
                                  child.title.toLowerCase().includes(permSearchQuery.toLowerCase()) ||
                                  (child.permission_key || "").toLowerCase().includes(permSearchQuery.toLowerCase())
                                )
                                .map((child) => {
                                  const isChildAssigned = child.permission_key
                                    ? selectedRolePermissions.some((p) => p.name === child.permission_key)
                                    : false;
                                  const canToggleChild = canToggleKey(child.permission_key);

                                  return (
                                    <div
                                      key={child.id}
                                      onClick={() => {
                                        if (canToggleChild && child.permission_key && togglingPermKey !== child.permission_key) {
                                          handleTogglePermissionByKey(child.permission_key);
                                        }
                                      }}
                                      className={`flex items-center justify-between p-2.5 rounded-xl border border-slate-100 dark:border-[#0d2336] hover:bg-slate-50/50 dark:hover:bg-[#071929]/30 transition-all select-none ${
                                        canToggleChild ? "cursor-pointer" : "cursor-not-allowed opacity-60"
                                      } ${
                                        /* An action belongs to the page above it: set in under it. */
                                        child.action && group.id !== "__other"
                                          ? "ml-6 border-l-2 border-l-slate-200 dark:border-l-[#17304a]"
                                          : ""
                                      }`}
                                    >
                                      <div className="flex items-center gap-3">
                                        <CustomCheckbox
                                          checked={isChildAssigned}
                                          disabled={!canToggleChild || togglingPermKey === child.permission_key}
                                          onChange={() => child.permission_key && handleTogglePermissionByKey(child.permission_key)}
                                        />
                                        <div>
                                          <p className="text-xs font-bold text-slate-800 dark:text-white">
                                            {child.title}
                                          </p>
                                          <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                                            {child.path ? `Route: ${child.path} | ` : ""}Key: {child.permission_key || "None"}
                                          </p>

                                        </div>
                                      </div>

                                      <span
                                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                          isChildAssigned
                                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                            : "bg-slate-100 dark:bg-[#071929] text-slate-400"
                                        }`}
                                      >
                                        {child.action
                                          ? isChildAssigned
                                            ? "Allowed"
                                            : "Not Allowed"
                                          : isChildAssigned
                                            ? "Access Granted"
                                            : "Hidden"}
                                      </span>
                                    </div>
                                  );
                                })}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </Card>

            {selectedRoleId && (
              <RoleProductScope roleId={selectedRoleId} roleName={selectedRoleObj?.name} canManage={canManageRoles} />
            )}

            {selectedRoleId && (
              <RoleStoreAccess roleId={selectedRoleId} roleName={selectedRoleObj?.name} canManage={canManageRoles} />
            )}
          </div>

        </div>
      )}

      {/* Who has which role and companies - the super admin's alone. */}
      {superAdmin && !loading && <PeopleAccess roles={roles} />}

      {/* Edit Role Modal */}
      {roleToEdit && (
        <Modal isOpen={!!roleToEdit} onClose={() => setRoleToEdit(null)} title="Edit Role">
          <form onSubmit={handleSaveRoleEdit} className="space-y-4">
            <Input
              label="Role Name"
              required
              value={editForm.name}
              onChange={(e) => setEditForm((p) => ({ ...p, name: e.target.value }))}
            />
            <Input
              label="Role Description"
              value={editForm.description}
              onChange={(e) => setEditForm((p) => ({ ...p, description: e.target.value }))}
            />
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-[#0d2336]">
              <Button variant="outline" type="button" onClick={() => setRoleToEdit(null)}>
                Cancel
              </Button>
              <Button type="submit" loading={savingEdit}>
                Save Changes
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {/* Delete Role Modal */}
      {roleToDelete && (
        <Modal
          isOpen={!!roleToDelete}
          onClose={() => setRoleToDelete(null)}
          title="Delete Role"
        >
          <div className="space-y-4">
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Are you sure you want to delete the role <span className="font-bold text-slate-800 dark:text-white">{roleToDelete.name}</span>? This will detach all associated permissions.
            </p>
            <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-[#0d2336]">
              <Button variant="outline" onClick={() => setRoleToDelete(null)}>
                Cancel
              </Button>
              <Button variant="danger" onClick={handleConfirmDeleteRole} loading={deletingId === roleToDelete.id}>
                Delete Role
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
