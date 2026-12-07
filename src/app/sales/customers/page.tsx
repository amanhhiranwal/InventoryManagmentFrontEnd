"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AxiosError } from "axios";

import { getSalesOrdersApi } from "@/features/salesOrders/api/salesOrders.api";
import CustomerContactDrawer from "@/components/ui/CustomerContactDrawer";
import Pagination from "@/components/crm/Pagination";
import { useCloseOnOutsideClick } from "@/components/crm/useCloseOnOutsideClick";
import { SortTh, useTableSort } from "@/components/crm/sort";
import { RowMenu } from "@/components/crm/RowMenu";
import { useShowThenRefresh } from "@/lib/requestMemory";

/** The columns the customer list can be ordered by. */
type CustomerSortKey =
  | "code"
  | "name"
  | "company"
  | "assigned"
  | "status"
  | "activity";
import {
  LIST_TABLE,
  ListPage,
  ListPageHeader,
  ListToolbar,
  PrimaryAction,
  TableCard,
} from "@/components/crm/ListPageShell";
import ListActionsMenu, {
  ExportColumn,
} from "@/components/crm/ListActions";
import { useUIStore } from "@/lib/store/ui.store";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { hasPermission } from "@/features/auth/utils/permissions";
import CustomerImportModal from "@/features/customers/components/CustomerImportModal";
import {
  CUSTOMER_BULK_UPLOAD_PERMISSION,
  CUSTOMER_STAGES,
  CustomerActivity,
  CustomerActivityType,
  CustomerModel,
  CustomerStage,
  getCustomerActivitiesApi,
  getCustomerApi,
  getCustomersApi,
  logCustomerActivityApi,
  updateCustomerStageApi,
  updateCustomerStatusApi,
} from "@/features/customers/api/customers.api";
import { getStatesApi } from "@/features/locations/api/locations.api";

import {
  FiActivity,
  FiCalendar,
  FiChevronDown,
  FiCopy,
  FiEdit2,
  FiLink,
  FiMapPin,
  FiMoreVertical,
  FiPhone,
  FiPlus,
  FiRotateCcw,
  FiShoppingBag,
  FiSlash,
  FiUserPlus,
} from "react-icons/fi";
import { CgSpinner } from "react-icons/cg";

/** A row of the list: the stored customer plus the fields the table,
    filters and export read. */
interface Customer {
  id: string;
  code: string;
  name: string;
  contactName: string;
  email: string;
  phone: string;
  address: string;
  gst?: string;
  pan?: string;
  category: string;
  status: "Active" | "Inactive";
  stage: CustomerStage;
  customerType?: string;
  assignedTo?: string;
  state?: string;
  lastActivity?: string;
  convertedLeadId?: number | null;
  raw: CustomerModel;
}

const CUSTOMER_TYPES = [
  "Distributor",
  "OEM",
  "End Customer",
  "Dealer",
  "Corporate",
  "Other",
];

const STATUS_OPTIONS = ["All", "Active", "Inactive"];

function toRow(raw: CustomerModel): Customer {
  return {
    id: raw.id,
    code: raw.customer_code ? `#${raw.customer_code}` : "—",
    name: raw.name || "Unnamed Customer",
    contactName: raw.contact_name || raw.name || "",
    email: raw.email || "",
    phone: raw.phone || "",
    address: raw.address || "",
    gst: raw.gst || "",
    pan: raw.pan || "",
    category: raw.category || "General",
    status: raw.status === "Inactive" ? "Inactive" : "Active",
    stage: (raw.stage || "NEW") as CustomerStage,
    customerType: raw.customer_type || "",
    /* A customer with no assignee is followed up by whoever added it. */
    assignedTo: raw.assigned_to_name || raw.creator_name || "",
    state: raw.state || "",
    lastActivity: raw.last_activity_at || raw.updated_at || raw.created_at || "",
    convertedLeadId: raw.converted_lead_id ?? null,
    raw,
  };
}

function parseDate(value?: string) {
  if (!value) return null;

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    const parts = value.split("/");

    if (parts.length === 3) {
      const [day, month, year] = parts.map(Number);
      return new Date(year, month - 1, day);
    }

    return null;
  }

  return date;
}

function formatDate(value?: string) {
  if (!value) return "—";

  const date = parseDate(value);

  if (!date) return value;

  return date.toLocaleDateString("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

function errorText(error: unknown, fallback: string) {
  const data = (error as AxiosError<{ detail?: string; message?: string }>)
    .response?.data;
  return (typeof data?.detail === "string" && data.detail) || data?.message || fallback;
}

export default function CustomersPage() {
  const router = useRouter();
  const { addToast } = useUIStore();
  const superAdmin = useAuthStore((state) => state.user?.is_super_admin === true);

  /* Add From Excel needs its own tick in Roles & Access. */
  const canBulkUpload =
    superAdmin || hasPermission(CUSTOMER_BULK_UPLOAD_PERMISSION);

  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState("");

  const [filterOpen, setFilterOpen] = useState(false);

  /* The buttons the row menus hang from; the panel is drawn into the
     body and needs their place on screen. */
  const rowMenuAnchors = useRef<Record<string, HTMLButtonElement | null>>({});

  /* Wraps the toolbar and the popover together, so the filter button
     itself does not count as an outside click. */
  const filterRef = useCloseOnOutsideClick(filterOpen, () =>
    setFilterOpen(false),
  );
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [customerType, setCustomerType] = useState("");
  const [assignedTo, setAssignedTo] = useState("");
  const [status, setStatus] = useState("All");
  const [stateFilter, setStateFilter] = useState("");

  const [newCustomerMenuOpen, setNewCustomerMenuOpen] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [openRowMenu, setOpenRowMenu] = useState<string | null>(null);

  const [currentPage, setCurrentPage] = useState(1);
  const PAGE_SIZE = 10;

  /* Who has already bought, and the last order they placed.

     Somebody who has bought is not a lead again: their next order starts
     from the last one rather than from a blank form or a fresh lead. Read
     once when the page loads and keyed on the customer's name, which is
     what the order carries - orders hold no customer id. */
  const [lastOrderByCustomer, setLastOrderByCustomer] = useState<
    Record<string, { id: string; number: string }>
  >({});

  useEffect(() => {
    getSalesOrdersApi()
      .then((orders) => {
        const latest: Record<string, { id: string; number: string }> = {};

        for (const order of [...(orders || [])].sort(
          (a, b) => Number(a.id) - Number(b.id),
        )) {
          const entry = {
            id: String(order.id),
            number: order.order_number || "",
          };

          /* Filed under both names the order carries. An order records the
             organisation in company_name and the person in customer_name,
             while a customer record holds the organisation as its name and
             the person beside it - so matching on one of them only meant a
             customer who had plainly bought still looked new. */
          for (const name of [order.company_name, order.customer_name]) {
            const key = (name || "").trim().toLowerCase();
            if (key) latest[key] = entry;
          }
        }

        setLastOrderByCustomer(latest);
      })
      .catch(() => setLastOrderByCustomer({}));
  }, []);

  /** Their most recent order, looked up by either name on the record. */
  const lastOrderFor = useCallback(
    (customer?: { name?: string | null; contact_name?: string | null } | string | null) => {
      const names =
        typeof customer === "string" || customer == null
          ? [customer]
          : [customer.name, customer.contact_name];

      for (const name of names) {
        const key = (name || "").trim().toLowerCase();
        const found = key ? lastOrderByCustomer[key] : undefined;

        if (found) return found;
      }

      return null;
    },
    [lastOrderByCustomer],
  );

  /* Contact Details */
  const [drawerCustomer, setDrawerCustomer] = useState<CustomerModel | null>(null);
  const [activities, setActivities] = useState<CustomerActivity[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);
  const [drawerBusy, setDrawerBusy] = useState(false);

  const [masterStates, setMasterStates] = useState<string[]>([]);

  // --------------------------------------------------
  // Loading
  // --------------------------------------------------

  const showThenRefresh = useShowThenRefresh();

  const fetchCustomers = useCallback(async () => {
    try {
      setLoading(true);
      await showThenRefresh(["customers"], () => getCustomersApi(), (list) => {
        setCustomers(list.map(toRow));
        setLoading(false);
      });
    } catch (error) {
      console.error("Failed to fetch customers:", error);
      setCustomers([]);
      addToast(errorText(error, "Failed to load customers."), "error");
    } finally {
      setLoading(false);
    }
  }, [addToast, showThenRefresh]);

  const handleRefreshCustomers = async () => {
    await fetchCustomers();
  };

  useEffect(() => {
    fetchCustomers();
  }, [fetchCustomers]);

  /* The State filter lists every state in the States master, not only the
     ones customers already have - otherwise it is empty until one is set. */
  useEffect(() => {
    getStatesApi()
      .then((list) => setMasterStates(list.map((state) => state.name).filter(Boolean)))
      .catch(() => setMasterStates([]));
  }, []);

  /* Replace one customer in the list after an action, without a reload. */
  const applyCustomer = (updated: CustomerModel) => {
    setCustomers((current) =>
      current.map((row) => (row.id === updated.id ? toRow(updated) : row)),
    );
    setDrawerCustomer((open) => (open?.id === updated.id ? updated : open));
  };

  const loadActivities = useCallback(async (id: string) => {
    try {
      setActivitiesLoading(true);
      setActivities(await getCustomerActivitiesApi(id));
    } catch (error) {
      console.error(error);
      setActivities([]);
    } finally {
      setActivitiesLoading(false);
    }
  }, []);

  // --------------------------------------------------
  // Filters
  // --------------------------------------------------

  const assignedOptions = useMemo(
    () =>
      Array.from(
        new Set(
          customers
            .map((customer) => customer.assignedTo)
            .filter((value): value is string => Boolean(value)),
        ),
      ),
    [customers],
  );

  const stateOptions = useMemo(
    () =>
      Array.from(
        new Set([
          ...masterStates,
          ...customers
            .map((customer) => customer.state)
            .filter((value): value is string => Boolean(value)),
        ]),
      ).sort((a, b) => a.localeCompare(b)),
    [customers, masterStates],
  );

  const filteredCustomers = useMemo(() => {
    const searchValue = search.trim().toLowerCase();
    const fromDate = dateFrom ? new Date(`${dateFrom}T00:00:00`) : null;
    const toDate = dateTo ? new Date(`${dateTo}T23:59:59`) : null;

    return customers.filter((customer) => {
      const searchableText = [
        customer.code,
        customer.name,
        customer.contactName,
        customer.email,
        customer.phone,
        customer.category,
        customer.customerType,
        customer.assignedTo,
        customer.state,
        customer.gst,
        customer.pan,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();

      const matchesSearch = !searchValue || searchableText.includes(searchValue);
      const matchesCustomerType = !customerType || customer.customerType === customerType;
      const matchesAssigned = !assignedTo || customer.assignedTo === assignedTo;
      const matchesStatus = !status || status === "All" || customer.status === status;
      const matchesState = !stateFilter || customer.state === stateFilter;

      let matchesDate = true;

      if (fromDate || toDate) {
        const activityDate = parseDate(customer.lastActivity);

        if (!activityDate) {
          matchesDate = false;
        } else {
          if (fromDate && activityDate < fromDate) matchesDate = false;
          if (toDate && activityDate > toDate) matchesDate = false;
        }
      }

      return (
        matchesSearch &&
        matchesCustomerType &&
        matchesAssigned &&
        matchesStatus &&
        matchesState &&
        matchesDate
      );
    });
  }, [customers, search, dateFrom, dateTo, customerType, assignedTo, status, stateFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, dateFrom, dateTo, customerType, assignedTo, status, stateFilter]);

  const { sort, toggleSort, sortRows } = useTableSort<CustomerSortKey, Customer>({
    code: (row) => row.code || "",
    name: (row) => (row.contactName || row.name || "").toLowerCase(),
    company: (row) => (row.name || "").toLowerCase(),
    assigned: (row) => (row.assignedTo || "").toLowerCase(),
    status: (row) => (row.status || "").toLowerCase(),
    activity: (row) => new Date(row.lastActivity || 0).getTime() || 0,
  });

  const paginatedCustomers = sortRows(filteredCustomers).slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );

  const clearFilters = () => {
    setDateFrom("");
    setDateTo("");
    setCustomerType("");
    setAssignedTo("");
    setStatus("All");
    setStateFilter("");
    setCurrentPage(1);
  };

  const activeFilterCount =
    (dateFrom || dateTo ? 1 : 0) +
    (customerType ? 1 : 0) +
    (assignedTo ? 1 : 0) +
    (status && status !== "All" ? 1 : 0) +
    (stateFilter ? 1 : 0);

  // --------------------------------------------------
  // Export
  // --------------------------------------------------

  /* A customer as a spreadsheet row. Built here rather than at module
     level because the stage label comes from the stage master. */
  const customerColumns: ExportColumn<Customer>[] = useMemo(() => {
    const stageLabel = (stage: CustomerStage) =>
      CUSTOMER_STAGES.find((item) => item.value === stage)?.label || stage;

    return [
      { header: "Customer ID", value: (row) => row.code.replace("#", "") },
      { header: "Company", value: (row) => row.name },
      { header: "Contact Name", value: (row) => row.contactName },
      { header: "Email", value: (row) => row.email },
      { header: "Phone", value: (row) => row.phone },
      { header: "Customer Type", value: (row) => row.customerType || "" },
      { header: "Assigned To", value: (row) => row.assignedTo || "" },
      { header: "Stage", value: (row) => stageLabel(row.stage) },
      { header: "Status", value: (row) => row.status },
      { header: "State", value: (row) => row.state || "" },
      { header: "Last Activity", value: (row) => formatDate(row.lastActivity) },
      { header: "Category", value: (row) => row.category },
      { header: "GST", value: (row) => row.gst || "" },
      { header: "PAN", value: (row) => row.pan || "" },
    ];
  }, []);

  const handleAddSingleLead = () => {
    setNewCustomerMenuOpen(false);
    router.push("/sales/customers/create");
  };

  /* Kept, unreferenced, with the modal it opens. Underscored so the
     linter knows it is deliberate. Restore the menu entry above to use
     it again. */
  const _handleAddFromExcel = () => {
    setNewCustomerMenuOpen(false);

    if (!canBulkUpload) {
      addToast("Your role has not been given Bulk Upload for customers.", "warning");
      return;
    }

    setShowImportModal(true);
  };

  const openIntegrationContact = () => {
    setNewCustomerMenuOpen(false);
    addToast("No integration is connected yet.", "info");
  };

  // --------------------------------------------------
  // Contact Details
  // --------------------------------------------------

  const openContactDetails = (customer: Customer) => {
    setOpenRowMenu(null);
    setNewCustomerMenuOpen(false);
    setDrawerCustomer(customer.raw);
    loadActivities(customer.id);

    /* Pick up anything changed since the list loaded. */
    getCustomerApi(customer.id)
      .then(applyCustomer)
      .catch(() => undefined);
  };

  const editCustomer = (customer: CustomerModel) => {
    router.push(`/sales/customers/create?edit=${customer.id}`);
  };

  /** Runs a drawer action, refreshing the customer and its timeline. */
  const runDrawerAction = async (
    customer: CustomerModel,
    action: () => Promise<CustomerModel | void>,
    success: string,
    failure: string,
  ) => {
    try {
      setDrawerBusy(true);
      const updated = await action();
      if (updated) applyCustomer(updated);
      await loadActivities(customer.id);
      addToast(success, "success");
      return true;
    } catch (error) {
      console.error(error);
      addToast(errorText(error, failure), "error");
      return false;
    } finally {
      setDrawerBusy(false);
    }
  };

  const changeStage = (customer: CustomerModel, stage: CustomerStage) => {
    const label = CUSTOMER_STAGES.find((item) => item.value === stage)?.label;

    runDrawerAction(
      customer,
      () => updateCustomerStageApi(customer.id, stage),
      `Moved to ${label}.`,
      "Could not change the stage.",
    );
  };

  const logActivity = (
    customer: CustomerModel,
    type: CustomerActivityType,
    description: string,
  ) =>
    runDrawerAction(
      customer,
      async () => {
        await logCustomerActivityApi(customer.id, type, description);
        return getCustomerApi(customer.id);
      },
      "Activity logged.",
      "Could not log the activity.",
    );

  const markDead = (customer: CustomerModel, reason: string) =>
    runDrawerAction(
      customer,
      () => updateCustomerStatusApi(customer.id, "Inactive", reason),
      `${customer.name} marked as dead.`,
      "Could not mark the customer as dead.",
    );

  const reactivate = (customer: CustomerModel) =>
    runDrawerAction(
      customer,
      () => updateCustomerStatusApi(customer.id, "Active"),
      `${customer.name} is active again.`,
      "Could not reactivate the customer.",
    );

  /* Convert To Lead is gone from this page. A customer has already been
     qualified and written down; turning one back into an enquiry was a
     step backwards, and the next thing to do with a customer is sell to
     them. The endpoint is left on the server for anything else that wants
     it. */


  return (
    <ListPage>
      <div
        className="space-y-5"
        onClick={() => {
          setOpenRowMenu(null);
          setNewCustomerMenuOpen(false);
        }}
      >
        {/* ============================================================
            PAGE HEADER
        ============================================================ */}

        <ListPageHeader
          title="Customers"
          refreshing={loading}
          onRefresh={handleRefreshCustomers}
          actions={
            <ListActionsMenu
              name="Customers"
              rows={filteredCustomers}
              columns={customerColumns}
              chart={[
                {
                  label: "Active",
                  value: filteredCustomers.filter((row) => row.status === "Active").length,
                },
                {
                  label: "Inactive",
                  value: filteredCustomers.filter((row) => row.status === "Inactive").length,
                },
              ]}
            />
          }
        />

        {/* ============================================================
            SEARCH + FILTER + NEW CUSTOMER
        ============================================================ */}

        <div
          className="relative"
          ref={filterRef}
          onClick={(e) => e.stopPropagation()}
        >
          <ListToolbar
            search={search}
            onSearchChange={setSearch}
            placeholder="Search Customers"
            activeFilterCount={activeFilterCount}
            onToggleFilters={() => {
              setFilterOpen((prev) => !prev);
              setNewCustomerMenuOpen(false);
            }}
            trailing={
              <PrimaryAction
                onClick={() => {
                  setNewCustomerMenuOpen((prev) => !prev);
                  setFilterOpen(false);
                }}
                icon={<FiPlus size={15} />}
              >
                New Customer
              </PrimaryAction>
            }
          />

          {/* New Customer menu */}
          {newCustomerMenuOpen && (
            <div className="absolute right-0 top-[48px] z-50 w-56 overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xl dark:border-[#17304a] dark:bg-[#071929]">
              <MenuItem icon={<FiUserPlus />} onClick={handleAddSingleLead}>
                Add Single Customer
              </MenuItem>

              {/* Add From Excel is off here for now. Importing a
                  spreadsheet of customers is not something anyone is
                  asking for yet, and the same action on Leads is where
                  the rows actually belong — an import is a list of
                  enquiries, not of people who have already bought. The
                  handler and the modal are still below; restore this
                  entry to bring it back. */}

              <MenuItem icon={<FiLink />} onClick={openIntegrationContact}>
                Add From Integration
              </MenuItem>
            </div>
          )}

          {/* Filter popover */}
          {filterOpen && (
            <div className="absolute right-0 top-[48px] z-50 w-full max-w-[520px] rounded-2xl border border-slate-200 bg-white p-5 shadow-[0_8px_30px_rgba(15,23,42,0.12)] sm:right-[150px] dark:border-[#17304a] dark:bg-[#071929]">
              {/* Clear All Filter at the foot of the panel already does
                  this - two buttons a few lines apart reading the same. */}
              <label className="mb-4 block text-xs font-medium text-slate-500">
                Date Range
              </label>

              <div className="mb-5 flex items-center gap-2">
                <div className="relative flex-1">
                  <FiCalendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />

                  <input
                    type="date"
                    value={dateFrom}
                    max={dateTo || undefined}
                    onChange={(e) => setDateFrom(e.target.value)}
                    className="h-[39px] w-full rounded-lg border border-[#d1d1d1] bg-white pl-10 pr-3 text-[13px] text-slate-700 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#051422] dark:text-white"
                  />
                </div>

                <span className="text-slate-400">-</span>

                <div className="relative flex-1">
                  <FiCalendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />

                  <input
                    type="date"
                    value={dateTo}
                    min={dateFrom || undefined}
                    onChange={(e) => setDateTo(e.target.value)}
                    className="h-[39px] w-full rounded-lg border border-[#d1d1d1] bg-white pl-10 pr-3 text-[13px] text-slate-700 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#051422] dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <FilterSelect
                  label="Customer Type"
                  value={customerType}
                  placeholder="Select the customer type"
                  options={CUSTOMER_TYPES}
                  onChange={setCustomerType}
                />

                <FilterSelect
                  label="Assigned to"
                  value={assignedTo}
                  placeholder="Select"
                  options={assignedOptions}
                  onChange={setAssignedTo}
                />
              </div>

              <div className="mt-4 grid grid-cols-2 gap-4">
                <FilterSelect
                  label="Status"
                  value={status}
                  placeholder="Select Status"
                  options={STATUS_OPTIONS}
                  onChange={setStatus}
                />

                <FilterSelect
                  label="State"
                  value={stateFilter}
                  placeholder="Select State"
                  options={stateOptions}
                  onChange={setStateFilter}
                />
              </div>

              <div className="mt-6 flex items-center justify-end gap-5">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-xs font-medium text-slate-600 hover:text-[#233353] dark:text-slate-300"
                >
                  Clear All Filter
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFilterOpen(false);
                    setCurrentPage(1);
                  }}
                  className="h-[39px] rounded-lg bg-[#273756] px-5 text-[13px] font-medium text-white transition hover:bg-[#18243a]"
                >
                  Apply Filter
                </button>
              </div>
            </div>
          )}
        </div>

        {/* ============================================================
            CUSTOMER TABLE
        ============================================================ */}

        <TableCard>
          {loading ? (
            <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 text-slate-400">
              <CgSpinner className="animate-spin text-3xl text-[#233353]" />
              <span className="text-xs font-semibold">Loading customers...</span>
            </div>
          ) : filteredCustomers.length === 0 ? (
            <div className="flex min-h-[320px] flex-col items-center justify-center gap-2 text-center">
              <p className="text-[13px] font-semibold text-slate-700 dark:text-slate-200">
                No Customers Found
              </p>
              <p className="text-[12px] text-[#777777] dark:text-slate-400">
                Try changing your search or filters.
              </p>
            </div>
          ) : (
            <>
              {/* The rows scroll under the heading rather than past it. */}
              <div className="max-h-[calc(100vh-360px)] min-h-[260px] overflow-auto">
                <table
                  className={`w-full min-w-[900px] border-collapse text-left ${LIST_TABLE}`}
                >
                  <thead className="sticky top-0 z-20">
                    <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:bg-white dark:[&>th]:bg-[#071929]">
                      {/* The select-all box had no bulk action behind it. */}
                      <SortTh label="Cust. ID" sortKey="code" sort={sort} onSort={toggleSort} className="px-4 py-3 text-[11px] font-semibold text-slate-500" />
                      <SortTh label="Customer Name" sortKey="name" sort={sort} onSort={toggleSort} className="px-4 py-3 text-[11px] font-semibold text-slate-500" />
                      <SortTh label="Company" sortKey="company" sort={sort} onSort={toggleSort} className="px-4 py-3 text-[11px] font-semibold text-slate-500" />
                      <SortTh label="Assigned To" sortKey="assigned" sort={sort} onSort={toggleSort} className="px-4 py-3 text-[11px] font-semibold text-slate-500" />
                      <SortTh label="Status" sortKey="status" sort={sort} onSort={toggleSort} className="px-4 py-3 text-[11px] font-semibold text-slate-500" />
                      <SortTh label="Last Activity" sortKey="activity" sort={sort} onSort={toggleSort} className="px-4 py-3 text-[11px] font-semibold text-slate-500" />
                      <th className="px-4 py-3 text-center">Actions</th>
                    </tr>
                  </thead>

                  <tbody>
                    {paginatedCustomers.map((customer) => (
                      <tr
                        key={customer.id}
                        onClick={() => openContactDetails(customer)}
                        className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-[#0b2034]/50"
                      >
                        <td className="px-4 py-3">
                          <span className="whitespace-nowrap text-[11px] font-medium text-slate-800 dark:text-slate-300">
                            {customer.code}
                          </span>
                        </td>

                        <td className="px-4 py-3">
                          <p className="text-[12px] font-semibold text-slate-900 dark:text-white">
                            {customer.contactName || customer.name}
                          </p>

                          <p className="text-[10px] text-slate-700 [overflow-wrap:anywhere] dark:text-slate-400">
                            {customer.email || "No email"}
                          </p>

                          <p className="flex items-center gap-1 text-[9px] text-slate-600 dark:text-slate-400">
                            <FiMapPin size={9} />
                            {customer.state || customer.address || "India"}
                          </p>

                          {customer.raw.is_draft && (
                            <span className="mr-1 mt-1 inline-flex rounded bg-[#dae8f4] px-1.5 py-0.5 text-[9px] font-semibold text-[#038aff] dark:bg-blue-950/30 dark:text-blue-400">
                              Draft
                            </span>
                          )}

                          {customer.convertedLeadId && (
                            <span className="mt-1 inline-flex rounded bg-emerald-50 px-1.5 py-0.5 text-[9px] font-semibold text-emerald-600 dark:bg-emerald-950/30 dark:text-emerald-400">
                              Lead #{customer.convertedLeadId}
                            </span>
                          )}
                        </td>

                        <td className="max-w-[180px] px-4 py-3">
                          <p className="text-[12px] text-slate-700 dark:text-slate-300">
                            {customer.name}
                          </p>
                        </td>

                        <td className="px-4 py-3">
                          {customer.assignedTo ? (
                            <div className="inline-flex items-center gap-1.5 whitespace-nowrap rounded bg-slate-100 px-2 py-1 dark:bg-[#0b2034]">
                              <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-300 text-[8px] text-slate-700 dark:bg-[#17304a] dark:text-slate-200">
                                {customer.assignedTo.charAt(0).toUpperCase()}
                              </span>

                              <span className="max-w-[130px] truncate text-[10px] text-slate-700 dark:text-slate-200">
                                {customer.assignedTo}
                              </span>
                            </div>
                          ) : (
                            <span className="text-[11px] text-slate-400">Unassigned</span>
                          )}
                        </td>

                        <td className="px-4 py-3">
                          <CustomerStatus status={customer.status} />
                        </td>

                        <td className="px-4 py-3">
                          <span className="whitespace-nowrap text-[10px] text-slate-700 dark:text-slate-300">
                            {formatDate(customer.lastActivity)}
                          </span>
                        </td>

                        <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-center gap-1">
                            <a
                              href={customer.phone ? `tel:${customer.phone}` : undefined}
                              onClick={(event) => {
                                if (!customer.phone) {
                                  event.preventDefault();
                                  openContactDetails(customer);
                                }
                              }}
                              title={customer.phone ? `Call ${customer.phone}` : "Contact Details"}
                              aria-label="Call"
                              className="rounded-lg p-2 text-[#131313] transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#0b2034]"
                            >
                              <FiPhone size={13} />
                            </a>

                            <div className="relative" data-row-menu>
                              <button
                                type="button"
                                title="More Actions"
                                aria-label="More Actions"
                                ref={(node) => {
                                  rowMenuAnchors.current[String(customer.id)] = node;
                                }}
                                onClick={() =>
                                  setOpenRowMenu(openRowMenu === customer.id ? null : customer.id)
                                }
                                className="rounded-lg p-2 text-[#131313] transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#0b2034]"
                              >
                                <FiMoreVertical size={14} />
                              </button>

                              {/* Drawn over the page, so the last rows'
                                  menus are not cut off by the scroll box. */}
                              <RowMenu
                                open={openRowMenu === customer.id}
                                onClose={() => setOpenRowMenu(null)}
                                anchor={() => rowMenuAnchors.current[String(customer.id)] ?? null}
                                width={176}
                              >
                                <>
                                  <MenuItem
                                    icon={<FiEdit2 />}
                                    onClick={() => editCustomer(customer.raw)}
                                  >
                                    Edit
                                  </MenuItem>

                                  <MenuItem
                                    icon={<FiActivity />}
                                    onClick={() => openContactDetails(customer)}
                                  >
                                    View Activities
                                  </MenuItem>

                                  {/* A customer is not a lead. They have
                                      already been qualified and written
                                      down, so the next thing to do with
                                      one is sell to them. Their details
                                      carry over either way: from the last
                                      order when there is one, from the
                                      customer record when there is not. */}
                                  <MenuItem
                                    icon={<FiShoppingBag />}
                                    onClick={() => {
                                      setOpenRowMenu(null);

                                      const order = lastOrderFor(customer.raw);

                                      router.push(
                                        order
                                          ? `/sales/orders?repeat=${encodeURIComponent(
                                              customer.name,
                                            )}`
                                          : `/sales/orders?customer=${customer.id}`,
                                      );
                                    }}
                                  >
                                    New Sales Order
                                  </MenuItem>

                                  {/* Only once there is something to copy. */}
                                  {lastOrderFor(customer.raw) && (
                                    <MenuItem
                                      icon={<FiCopy />}
                                      onClick={() => {
                                        setOpenRowMenu(null);
                                        router.push(
                                          `/sales/orders?duplicate=${
                                            lastOrderFor(customer.raw)!.id
                                          }`,
                                        );
                                      }}
                                    >
                                      Duplicate Last Order
                                    </MenuItem>
                                  )}

                                  {customer.status === "Inactive" ? (
                                    <MenuItem
                                      icon={<FiRotateCcw />}
                                      onClick={() => {
                                        setOpenRowMenu(null);
                                        reactivate(customer.raw);
                                      }}
                                    >
                                      Reactivate
                                    </MenuItem>
                                  ) : (
                                    <MenuItem
                                      icon={<FiSlash />}
                                      onClick={() => openContactDetails(customer)}
                                    >
                                      Mark as Dead
                                    </MenuItem>
                                  )}
                                </>
                              </RowMenu>
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <Pagination
                page={currentPage}
                pageSize={PAGE_SIZE}
                totalItems={filteredCustomers.length}
                totalPages={Math.max(1, Math.ceil(filteredCustomers.length / PAGE_SIZE))}
                onPageChange={setCurrentPage}
                noun="customers"
              />
            </>
          )}
        </TableCard>
      </div>

      {showImportModal && (
        <CustomerImportModal
          onClose={() => setShowImportModal(false)}
          onImported={(result) => {
            addToast(
              `${result.created} customer${result.created === 1 ? "" : "s"} imported.`,
              "success",
            );
            fetchCustomers();
          }}
        />
      )}

      <CustomerContactDrawer
        lastOrder={lastOrderFor(drawerCustomer)}
        onRepeatOrder={(mode) => {
          const order = lastOrderFor(drawerCustomer);

          if (!order) return;

          router.push(
            mode === "duplicate"
              ? `/sales/orders?duplicate=${order.id}`
              : `/sales/orders?repeat=${encodeURIComponent(
                  drawerCustomer?.name || "",
                )}`,
          );
        }}
        customer={drawerCustomer}
        activities={activities}
        loading={activitiesLoading}
        busy={drawerBusy}
        onClose={() => setDrawerCustomer(null)}
        onEdit={editCustomer}
        onStageChange={changeStage}
        onLogActivity={logActivity}
        onMarkDead={markDead}
        onReactivate={reactivate}
      />

    </ListPage>
  );
}

/* ================================================================
   FILTER SELECT
================================================================ */

function FilterSelect({
  label,
  value,
  placeholder,
  options,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  options: string[];
  onChange: (value: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <label className="block text-xs font-medium text-slate-500">
        {label}
      </label>

      <div className="relative">
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="h-[39px] w-full cursor-pointer appearance-none rounded-lg border border-[#d1d1d1] bg-white px-3.5 pr-9 text-[13px] text-slate-700 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#051422] dark:text-white"
        >
          <option value="">{placeholder}</option>

          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>

        <FiChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-slate-400" />
      </div>
    </div>
  );
}

/* ================================================================
   SMALL PIECES
================================================================ */

/** Column label with the design's sort chevrons. */
function SortLabel({ label }: { label: string }) {
  return (
    <span className="flex items-center gap-2 whitespace-nowrap">
      {label}

      <span className="flex flex-col leading-[6px] text-slate-300">
        <span>⌃</span>
        <span>⌄</span>
      </span>
    </span>
  );
}

/** Outlined pill with a leading dot, as in the design. */
function CustomerStatus({ status }: { status: Customer["status"] }) {
  const active = status === "Active";

  return (
    <span
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${
        active
          ? "border-emerald-400 bg-emerald-50 text-emerald-600 dark:border-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-400"
          : "border-rose-400 bg-rose-50 text-rose-500 dark:border-rose-700 dark:bg-rose-950/30 dark:text-rose-400"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          active ? "bg-emerald-500" : "bg-rose-500"
        }`}
      />
      {status}
    </span>
  );
}

function MenuItem({
  icon,
  onClick,
  children,
}: {
  icon: React.ReactNode;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-[12px] text-slate-700 transition hover:bg-slate-50 dark:text-slate-200 dark:hover:bg-[#0b2034]"
    >
      <span className="text-slate-500">{icon}</span>
      {children}
    </button>
  );
}
