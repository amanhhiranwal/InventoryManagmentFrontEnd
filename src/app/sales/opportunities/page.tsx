"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter, useSearchParams } from "next/navigation";
import api from "@/lib/axios";
import { useUIStore } from "@/lib/store/ui.store";

import { parseAmount, numericText } from "@/components/crm/AmountInput";
import { formatRupees } from "@/lib/money";
import {
  useWarrantyTerms,
  type WarrantyTermOption,
} from "@/features/pricing/warrantyTerms";
import {
  LineDiscountInput,
  LineSellingPriceInput,
} from "@/features/pricing/LinePriceInputs";
import { formatPercent } from "@/features/pricing/lineMath";
import {
  priceBasisFor,
  productSku,
  rateFor,
  type CatalogProduct,
  type PriceBasis,
} from "@/features/catalog/productCatalog";
import {
  catalogNotice,
  isWarrantyLine,
  useInventoryCatalog,
} from "@/features/catalog/useInventoryCatalog";
import {
  AI_SKU,
  alignAiLine,
  isAiLine,
  removeAiLine,
  setLineAi,
  takesAi,
  useAiRate,
} from "@/features/catalog/aiLines";
import {
  alignWarrantyLines,
  coverFor,
  unitsOnTerm,
  warrantyCaption,
  warrantyLineProblems,
  warrantyTermOfSku,
} from "@/features/catalog/warrantyLines";
import { Lead, getLeadsApi } from "@/features/workflows/api/workflows.api";
import StatCard from "@/components/crm/StatCard";
import { percentChange } from "@/components/crm/kpiChange";
import Pagination from "@/components/crm/Pagination";
import { PriorityPill, StatusPill } from "@/components/crm/Pill";
import {
  BillingShippingHeader,
  FormCard,
  FormSectionBlock,
} from "@/components/crm/FormCard";
import FormPageHeader, {
  CancelButton,
  DraftButton,
  SubmitButton,
} from "@/components/crm/FormPageHeader";
import {
  LIST_TABLE,
  Th,
  ListPageHeader,
  ListToolbar,
  PrimaryAction,
} from "@/components/crm/ListPageShell";
import ListActionsMenu, {
  ExportColumn,
} from "@/components/crm/ListActions";
import {
  OPPORTUNITY_STATUS,
  OPPORTUNITY_STATUS_LABEL,
  OPPORTUNITY_TRANSITIONS,
  OpportunityStatus as CanonicalOpportunityStatus,
  canTransitionOpportunity,
  createOpportunityApi,
  getOpportunitiesApi,
  getOpportunitiesPageApi,
  getOpportunityActivitiesApi,
  getOpportunityApi,
  logOpportunityActivityApi,
  updateOpportunityApi,
  updateOpportunityStatusApi,
  LogOpportunityActivityPayload,
  OpportunityActivity,
} from "@/features/opportunities/api/opportunities.api";
import {
  FiPlus,
  FiMinus,
  FiInfo,
  FiTrash2,
  FiSearch,
  FiGrid,
  FiList,
  FiRefreshCw,
  FiPhone,
  FiMoreVertical,
  FiMessageSquare,
  FiX,
  FiCalendar,
  FiMapPin,
  FiUser,
  FiMail,
  FiCheckCircle,
  FiClock,
  FiFileText,
  FiShoppingCart,
  FiEdit2,
  FiChevronDown,
  FiAlertCircle,
} from "react-icons/fi";
import { ProductItemsIcon } from "@/components/icons/SectionIcons";
import { useCloseOnOutsideClick } from "@/components/crm/useCloseOnOutsideClick";
import { AttachmentList, DocumentSlot } from "@/features/attachments/AttachmentList";
import {
  MAX_ATTACHMENT_BYTES,
  asAttachments,
  uploadAttachments,
  type StoredAttachment,
} from "@/features/attachments/attachments.api";
import { SortTh, useTableSort } from "@/components/crm/sort";
import {
  addressErrors,
  capCode,
  capMobile,
  capPinFor,
  emailError,
  mobileError,
  organisationErrors,
  summariseProblems,
  websiteError,
} from "@/lib/fieldChecks";
import { RowMenu } from "@/components/crm/RowMenu";
import { useShowThenRefresh } from "@/lib/requestMemory";

interface ProductItem {
  name: string;
  qty: number;
  price: number;
}

/** Inline editors inside the Products & Order Items table. */
/* Fixed widths, not w-full: a stretching input widens its column and makes
   the whole table jump between view and edit mode. */
const LINE_CELL_BASE =
  "h-8 rounded-md border border-slate-200 bg-white px-2 text-[10px] text-slate-800 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";

const LINE_CELL_SMALL = `${LINE_CELL_BASE} w-[46px] text-center`;

const LINE_STEPPER =
  "flex h-6 w-6 items-center justify-center rounded border border-slate-200 text-slate-500 transition hover:bg-slate-100 dark:border-[#17304a] dark:hover:bg-[#0d2336]";

/** Buying windows offered on the New Opportunity form. */
const PURCHASE_TIMELINES = ["Immediate (0-15 days)", "30 Days", "6 Months"];

/** A priced line on the opportunity, chosen through Add Product. */
interface OpportunityLineItem {
  key: string;
  productId: string;
  product: string;
  model: string;
  sku: string;
  /** HSN for goods, SAC for a service. Carried from the product so it
      survives the trip to the proposal and on to the order. */
  hsn: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  tax: number;
  /** The warranty term quoted on this line, by name. What it costs is
      decided by Masters and applied on the server, never here. */
  warrantyTerm: string;
  /** The price list's figure. ``unitPrice`` is above it only when the
      line is marked up. */
  listPrice?: number;
  /** Sold above the list price: the unit price is the selling price, and
      the line takes no discount. */
  markedUp?: boolean;
  /** AI taken on this Interactive Flat Panel; charged on the AI line. */
  ai?: boolean;
}

type CustomerType =
  | "Distributor"
  | "OEM"
  | "End Customer"
  | "Dealer"
  | "Corporate"
  | "Other";

type OpportunityStage =
  | "Qualified"
  | "Requirement"
  | "Demo Scheduled"
  | "Proposal Sent"
  | "Negotiation"
  | "Closed Won"
  | "Dead";

/* Display label <-> canonical backend status. The labels below are the
   existing UI wording; only the persisted values are canonical. */
const STAGE_TO_STATUS: Record<OpportunityStage, CanonicalOpportunityStatus> = {
  Qualified: OPPORTUNITY_STATUS.QUALIFICATION,
  Requirement: OPPORTUNITY_STATUS.REQUIREMENT,
  "Demo Scheduled": OPPORTUNITY_STATUS.DEMO,
  "Proposal Sent": OPPORTUNITY_STATUS.PROPOSAL,
  Negotiation: OPPORTUNITY_STATUS.NEGOTIATION,
  "Closed Won": OPPORTUNITY_STATUS.WON,
  Dead: OPPORTUNITY_STATUS.LOST,
};

/* Next step along the pipeline, or WON after NEGOTIATION. */
function nextStatusOf(
  current: CanonicalOpportunityStatus,
): CanonicalOpportunityStatus | null {
  const order: CanonicalOpportunityStatus[] = [
    OPPORTUNITY_STATUS.QUALIFICATION,
    OPPORTUNITY_STATUS.REQUIREMENT,
    OPPORTUNITY_STATUS.DEMO,
    OPPORTUNITY_STATUS.PROPOSAL,
    OPPORTUNITY_STATUS.NEGOTIATION,
    OPPORTUNITY_STATUS.WON,
  ];

  const index = order.indexOf(current);

  if (index === -1 || index === order.length - 1) {
    return null;
  }

  return order[index + 1];
}

function statusToStage(status?: string | null): OpportunityStage {
  return (OPPORTUNITY_STATUS_LABEL[
    (status || "QUALIFICATION") as CanonicalOpportunityStatus
  ] || "Qualified") as OpportunityStage;
}

type OpportunityStatus = "Active" | "Inactive";

type Priority = "High" | "Medium" | "Low";

/** Sorting Priority alphabetically puts High, Low, Medium; it is ranked. */
const PRIORITY_ORDER: Record<Priority, number> = { High: 0, Medium: 1, Low: 2 };

/** The columns the opportunity list can be ordered by. */
type OppSortKey =
  | "lead"
  | "name"
  | "contact"
  | "value"
  | "assigned"
  | "status"
  | "priority";

/** The stages the pipeline chart is drawn across, in pipeline order. */
const OPPORTUNITY_STAGES = [
  "Qualified",
  "Demo Scheduled",
  "Proposal Sent",
  "Negotiation",
] as const;

interface Opportunity {
  id: string;
  leadId: string;
  /** The opportunity's own title, distinct from the customer or company. */
  name: string;
  customerName: string;
  email: string;
  phone: string;
  company: string;
  city: string;
  state: string;
  country: string;

  customerType: CustomerType;
  stage: OpportunityStage;
  status: OpportunityStatus;
  priority: Priority;

  dealValue: number;
  owner: string;
  ownerId?: string;

  expectedClosingDate?: string;
  createdAt?: string;

  designation?: string;
  officeAddress?: string;

  gstNumber?: string;
  panNumber?: string;
  coiNumber?: string;

  requirements?: string;
  remarks?: string;

  productItems?: ProductItem[];
  opportunityName?: string;
  lineItems?: OpportunityLineItem[];

  /** The API record this was mapped from, kept so Edit can reopen the full
      New Opportunity form with every field - shipping address, product
      lines, lead source - rather than only the handful mapped above. */
  raw?: Record<string, any>;
}

/** An opportunity as a spreadsheet row. */
const OPPORTUNITY_COLUMNS: ExportColumn<Opportunity>[] = [
  /* The table's own columns first, in the table's order, so the sheet opens
     reading like the screen it came from. The opportunity's name was missing
     from the export altogether - the one column a reader looks for first. */
  { header: "Lead ID", value: (row) => row.leadId },
  { header: "Opportunity Name", value: (row) => row.name },
  { header: "Organization Name", value: (row) => row.company },
  { header: "Contact Person", value: (row) => row.customerName },
  { header: "Est. Deal Value", value: (row) => row.dealValue },
  { header: "Assigned To", value: (row) => row.owner },
  /* The stage, because that is what the screen's Status column shows. The
     export used to put `status` here - Active or Inactive, a different
     thing entirely - and carry the stage in a separate column further
     along, so the two disagreed on what "Status" meant. */
  { header: "Status", value: (row) => row.stage },
  { header: "Priority", value: (row) => row.priority },

  /* The rest of the record, in the order it was already in. */
  { header: "Email", value: (row) => row.email },
  { header: "Phone", value: (row) => row.phone },
  { header: "City", value: (row) => row.city },
  { header: "State", value: (row) => row.state },
  { header: "Customer Type", value: (row) => row.customerType },
  { header: "Active / Inactive", value: (row) => row.status },
  { header: "Expected Closing Date", value: (row) => row.expectedClosingDate || "" },
];

interface SalesUser {
  id: string;
  name: string;
}

interface OpportunityFilters {
  dateFrom: string;
  dateTo: string;
  customerType: string;
  assignedTo: string;
  status: string;
  state: string;
}

const CUSTOMER_TYPES: CustomerType[] = [
  "Distributor",
  "OEM",
  "End Customer",
  "Dealer",
  "Corporate",
  "Other",
];

const STATES = [
  "All",
  "Delhi",
  "Maharashtra",
  "Pune",
  "Gujarat",
  "Karnataka",
  "Tamil Nadu",
  "Telangana",
  "Uttar Pradesh",
  "West Bengal",
  "Rajasthan",
  "Madhya Pradesh",
  "Kerala",
  "Andhra Pradesh",
  "Haryana",
  "Punjab",
];

const BOARD_STAGES: OpportunityStage[] = [
  "Qualified",
  "Requirement",
  "Demo Scheduled",
  "Proposal Sent",
  "Negotiation",
];

/* Pipeline shown in the details drawer, in canonical order. */
const DRAWER_PIPELINE: { label: string; stage: OpportunityStage }[] = [
  { label: "Qualified", stage: "Qualified" },
  { label: "Requirement", stage: "Requirement" },
  { label: "Demo", stage: "Demo Scheduled" },
  { label: "Proposal", stage: "Proposal Sent" },
  { label: "Negotiation", stage: "Negotiation" },
  { label: "Closed Won", stage: "Closed Won" },
];

const STATUS_OPTIONS = ["All", "Active", "Inactive"];

const DEFAULT_FILTERS: OpportunityFilters = {
  dateFrom: "",
  dateTo: "",
  customerType: "",
  assignedTo: "",
  status: "",
  state: "",
};

function formatCurrency(value: number) {
  return `₹${value.toLocaleString("en-IN")}`;
}


/** Used to read "₹61.0 K"; the figure is written in full now. */
const formatShortCurrency = formatRupees;

function formatDate(value?: string) {
  if (!value) return "-";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return date.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
}

/* Timestamp shown on an activity card. Recent entries read better relative -
   "Today, 2:15 PM" - because the timeline is mostly consulted for what just
   happened; anything older falls back to a plain date. */
function formatActivityStamp(value?: string) {
  if (!value) return "-";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "-";

  const time = date.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });

  const startOfDay = (input: Date) =>
    new Date(input.getFullYear(), input.getMonth(), input.getDate()).getTime();

  const dayDiff = Math.round(
    (startOfDay(new Date()) - startOfDay(date)) / 86400000,
  );

  if (dayDiff === 0) return `Today, ${time}`;

  if (dayDiff === 1) return "Yesterday";

  return formatDate(value);
}

/* Full date and time for the footer line of an activity card. */
function formatActivityDateTime(value?: string) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return `${formatDate(value)} at ${date.toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  })}`;
}

function getInitials(name: string) {
  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

function normalizePriority(value: any): Priority {
  const priority = String(value || "").toLowerCase();

  if (priority === "high") return "High";
  if (priority === "low") return "Low";

  return "Medium";
}

function normalizeStatus(value: any): OpportunityStatus {
  /* Terminal opportunities read as Inactive in the existing UI. */
  const status = String(value || "").toUpperCase();

  if (status === OPPORTUNITY_STATUS.LOST || status === OPPORTUNITY_STATUS.WON) {
    return "Inactive";
  }

  return "Active";
}

function normalizeCustomerType(value: any): CustomerType {
  const type = String(value || "").toLowerCase();

  if (type === "oem") return "OEM";
  if (type === "end customer") return "End Customer";
  if (type === "dealer") return "Dealer";
  if (type === "corporate") return "Corporate";
  if (type === "other") return "Other";

  return "Distributor";
}

function normalizeStage(record: any): OpportunityStage {
  return statusToStage(record?.status);
}

function getLeadId(lead: any) {
  return lead.lead_id || lead.leadId || lead.reference_id || lead.id || "";
}

function getDealValue(lead: any) {
  if (typeof lead.deal_value === "number") {
    return lead.deal_value;
  }

  if (typeof lead.value === "number") {
    return lead.value;
  }

  if (typeof lead.estimated_value === "number") {
    return lead.estimated_value;
  }

  if (Array.isArray(lead.quotation_items) && lead.quotation_items.length) {
    return lead.quotation_items.reduce(
      (sum: number, item: any) =>
        sum + Number(item.qty || 1) * Number(item.price || 0),
      0,
    );
  }

  return 0;
}

function mapLeadToOpportunity(lead: any): Opportunity {
  /* Accepts an OpportunityModel from /api/v1/opportunities. */
  const customerName =
    lead.customer_name ||
    lead.contact_name ||
    lead.full_name ||
    lead.name ||
    lead.title ||
    "Unknown Customer";

  const company =
    lead.company ||
    lead.organization_name ||
    lead.account ||
    lead.description ||
    "Corporate Client";

  const owner =
    lead.assigned_to_name ||
    lead.assignee_name ||
    lead.creator_name ||
    lead.assigned_to ||
    "Sales Team";

  const stage = normalizeStage(lead);

  return {
    id: String(lead.id),
    leadId: String(lead.lead_id ?? getLeadId(lead)),

    /* Clean opportunity name: prefer organization name if title was formatted
       as "Contact (Organization)". */
    name: (() => {
      const rawName = lead.title || lead.opportunity_name || company;
      if (rawName && rawName.includes("(") && rawName.endsWith(")")) {
        const match = rawName.match(/\((.*?)\)$/);
        if (match && match[1]) {
          return match[1].trim();
        }
      }
      return rawName;
    })(),

    customerName,
    email: lead.email || lead.email_address || "",
    phone: lead.phone || lead.mobile || lead.mobile_number || "",

    company,

    city: lead.city || lead.location_city || "",

    state: lead.state || lead.state_name || "",

    country: lead.country || "India",

    customerType: normalizeCustomerType(
      lead.customer_type_name || lead.customer_type,
    ),

    stage,

    status: normalizeStatus(lead.status),

    priority: normalizePriority(lead.priority),

    dealValue: getDealValue(lead),

    owner,

    ownerId: lead.assigned_to_id || lead.owner_id || undefined,

    expectedClosingDate:
      lead.expected_closing_date ||
      lead.expected_close_date ||
      lead.closing_date ||
      undefined,

    createdAt: lead.created_at || lead.createdAt,

    designation: lead.designation || lead.contact_designation || "",

    officeAddress: lead.office_address || lead.address || "",

    gstNumber: lead.gst_number || lead.gstin || "",

    panNumber: lead.pan_number || lead.pan || "",

    coiNumber: lead.coi_number || "",

    requirements: lead.requirements || "",

    remarks: lead.remarks || lead.notes || "",

    productItems: Array.isArray(lead.product_items)
      ? lead.product_items
      : Array.isArray(lead.quotation_items)
        ? lead.quotation_items
        : [],

    raw: lead,
  };
}

function OpportunitiesPageInner() {
  const { addToast } = useUIStore();

  const searchParams = useSearchParams();

  const [opps, setOpps] = useState<Opportunity[]>([]);
  const [salesUsers, setSalesUsers] = useState<SalesUser[]>([]);

  /* Lead sources come from Masters so the source recorded on a lead can
     always be shown here; the form previously offered three fixed values. */

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [search, setSearch] = useState("");

  const [viewMode, setViewMode] = useState<"board" | "list">("list");

  const [page, setPage] = useState(1);
  const PAGE_SIZE = 10;

  /* How many opportunities match, and the figures across the top - both
     counted by the server over the whole list rather than this page. */
  const [totalOpps, setTotalOpps] = useState(0);
  const [oppSummary, setOppSummary] = useState<
    Record<string, { count?: number; value?: number; this_month: number; last_month: number }>
  >({});

  /* What was actually asked of the server, a moment after typing stops. */
  const [appliedSearch, setAppliedSearch] = useState("");

  const [showFilters, setShowFilters] = useState(false);

  /* Wraps the toolbar and the popover together, so the filter button
     itself does not count as an outside click. */
  const filterRef = useCloseOnOutsideClick(showFilters, () =>
    setShowFilters(false),
  );

  const [filters, setFilters] = useState<OpportunityFilters>(DEFAULT_FILTERS);

  const [appliedFilters, setAppliedFilters] =
    useState<OpportunityFilters>(DEFAULT_FILTERS);

  const [showAddModal, setShowAddModal] = useState(false);

  /* A stage change waiting on its reason. The row menus set this instead
     of moving the deal, so the history never gets an entry nobody can
     account for. */
  const [stageMove, setStageMove] = useState<{
    opportunity: Opportunity;
    next: CanonicalOpportunityStatus;
  } | null>(null);
  const [movingStage, setMovingStage] = useState(false);

  /* Lead-driven creation: pick a lead, then open the prefilled form. */
  const [showLeadPicker, setShowLeadPicker] = useState(false);
  const [convertibleLeads, setConvertibleLeads] = useState<Lead[]>([]);
  const [loadingLeads, setLoadingLeads] = useState(false);
  const [sourceLead, setSourceLead] = useState<Lead | null>(null);

  const [selectedOpportunity, setSelectedOpportunity] =
    useState<Opportunity | null>(null);

  const [showDetails, setShowDetails] = useState(false);

  const [openActionMenu, setOpenActionMenu] = useState<string | null>(null);

  const [editingOpportunity, setEditingOpportunity] =
    useState<Opportunity | null>(null);

  /* Activity History for the opportunity the drawer is showing. Held here so
     a stage change made from the row or board menu can refresh it without
     the drawer having to watch for it. */
  const [activities, setActivities] = useState<OpportunityActivity[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);
  const [loggingActivity, setLoggingActivity] = useState(false);


  const showThenRefresh = useShowThenRefresh();

  const fetchOpportunities = useCallback(
    async (silent = false) => {
      try {
        if (silent) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        const query = { page, size: PAGE_SIZE, search: appliedSearch };

        await showThenRefresh(["opportunities", query], () => getOpportunitiesPageApi(query), (answer) => {
          setOpps(answer.opportunities.map(mapLeadToOpportunity));
          setTotalOpps(answer.total);
          setOppSummary(answer.summary);
          setLoading(false);
        });
      } catch (error) {
        console.error("Failed to fetch opportunities:", error);

        addToast("Unable to load opportunities.", "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [addToast, page, appliedSearch, showThenRefresh],
  );

  const fetchSalesUsers = async () => {
    try {
      /*
       * If your application already has a users endpoint,
       * replace this URL with your actual endpoint.
       */
      const res = await api.get("/api/v1/users/");

      if (res.data?.success) {
        const users = Array.isArray(res.data.data) ? res.data.data : [];

        setSalesUsers(
          users.map((user: any) => ({
            id: String(user.id || user.user_id),
            /* The users endpoint returns first_name/last_name; without
               these every option read "Sales User". */
            name:
              `${user.first_name || ""} ${user.last_name || ""}`.trim() ||
              user.name ||
              user.full_name ||
              user.email ||
              "Sales User",
          })),
        );
      }
    } catch (error) {
      /*
       * Users are optional for rendering the page.
       * The page still works if this endpoint doesn't exist.
       */
      console.warn("Sales users endpoint unavailable.", error);
    }
  };

  /* Any lead still live may become an opportunity - raising one is itself
     the act of qualifying it, which is the rule the API now applies too.
     Lost leads cannot be converted, and a lead already carrying an
     opportunity is excluded so it cannot be converted twice. */
  const loadConvertibleLeads = useCallback(async () => {
    setLoadingLeads(true);

    try {
      const [leads, existing] = await Promise.all([
        getLeadsApi(),
        getOpportunitiesApi(),
      ]);

      const taken = new Set(
        existing
          .map((opportunity) => opportunity.lead_id)
          .filter((id): id is number => id !== null && id !== undefined)
          .map(String),
      );

      setConvertibleLeads(
        leads.filter(
          (lead) =>
            lead.status !== "LOST" &&
            lead.status !== "CONVERTED" &&
            !taken.has(String(lead.id)),
        ),
      );
    } catch (error) {
      console.error(error);

      addToast("Unable to load leads.", "error");
      setConvertibleLeads([]);
    } finally {
      setLoadingLeads(false);
    }
  }, [addToast]);

  const openLeadPicker = () => {
    setShowLeadPicker(true);
    loadConvertibleLeads();
  };

  const startFromLead = (lead: Lead | null) => {
    setSourceLead(lead);
    setShowLeadPicker(false);
    setShowAddModal(true);
  };

  useEffect(() => {
    fetchOpportunities();
    fetchSalesUsers();
  }, [fetchOpportunities]);

  /* Arriving from the Leads page via "Convert To Opportunity". */
  const handledLeadParam = useRef(false);

  useEffect(() => {
    const leadId = searchParams.get("leadId");

    if (!leadId || handledLeadParam.current) return;

    handledLeadParam.current = true;

    (async () => {
      try {
        const leads = await getLeadsApi();
        const match = leads.find((lead) => String(lead.id) === String(leadId));

        if (!match) {
          addToast("That lead could not be found.", "error");
          return;
        }

        if (match.status === "CONVERTED") {
          addToast("This lead has already been converted.", "info");
          return;
        }

        setSourceLead(match);
        setShowAddModal(true);
      } catch (error) {
        console.error(error);
        addToast("Unable to load that lead.", "error");
      } finally {
        /* Drop the param so a refresh does not reopen the form. A plain
           history replace is used rather than router.replace: the latter
           re-runs the Suspense boundary and remounts this page, which would
           discard the state we just set. */
        window.history.replaceState({}, "", "/sales/opportunities");
      }
    })();
  }, [searchParams, addToast]);

  /* The search is the server's job now - it looks through every
     opportunity this person can see. What is left here are the extra
     filters in the panel, which narrow the page that came back. */
  const filtered = useMemo(() => {
    return opps.filter((opp) => {
      const matchesCustomerType =
        !appliedFilters.customerType ||
        opp.customerType === appliedFilters.customerType;

      const matchesAssignedTo =
        !appliedFilters.assignedTo ||
        opp.ownerId === appliedFilters.assignedTo ||
        opp.owner === appliedFilters.assignedTo;

      const matchesStatus =
        !appliedFilters.status ||
        appliedFilters.status === "All" ||
        opp.status === appliedFilters.status;

      const matchesState =
        !appliedFilters.state ||
        appliedFilters.state === "All" ||
        opp.state === appliedFilters.state;

      let matchesDate = true;

      if (appliedFilters.dateFrom || appliedFilters.dateTo) {
        const created = opp.createdAt ? new Date(opp.createdAt) : null;

        if (created && !Number.isNaN(created.getTime())) {
          if (
            appliedFilters.dateFrom &&
            created < new Date(`${appliedFilters.dateFrom}T00:00:00`)
          ) {
            matchesDate = false;
          }

          if (
            appliedFilters.dateTo &&
            created > new Date(`${appliedFilters.dateTo}T23:59:59`)
          ) {
            matchesDate = false;
          }
        }
      }

      return (
        matchesCustomerType &&
        matchesAssignedTo &&
        matchesStatus &&
        matchesState &&
        matchesDate
      );
    });
  }, [opps, appliedFilters]);

  /* The server sent one page, so there is nothing left to slice, and the
     page count is of everything that matches. */
  const totalPages = Math.max(1, Math.ceil(totalOpps / PAGE_SIZE));

  const paginated = filtered;

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  /*
   * KPI cards: Total Opportunities, Pipeline Value, Win Rate and
   * Closing This Month. All four are derived from the loaded
   * opportunities rather than being fixed numbers.
   */
  /* The four cards are counted by the server over every opportunity this
     person can see, so they describe the whole pipeline rather than the
     ten rows on screen. The definitions are unchanged: pipeline value
     leaves out decided deals, and the win rate is measured against
     decided deals only. */
  const oppCard = (name: string) =>
    oppSummary[name] || { count: 0, value: 0, this_month: 0, last_month: 0 };

  const oppFigure = (name: string) =>
    Number(oppCard(name).count ?? oppCard(name).value ?? 0);

  const oppChange = (name: string) =>
    percentChange(oppCard(name).this_month, oppCard(name).last_month);

  const totalOpportunities = oppFigure("total");
  const pipelineValue = oppFigure("pipeline_value");

  const rateOf = (won: number, decided: number) => (decided ? (won / decided) * 100 : 0);

  const winRate = rateOf(oppFigure("won"), oppFigure("decided"));

  const totalOpportunitiesChange = oppChange("total");
  const pipelineValueChange = oppChange("pipeline_value");

  const winRateChange = percentChange(
    rateOf(oppCard("won").this_month, oppCard("decided").this_month),
    rateOf(oppCard("won").last_month, oppCard("decided").last_month),
  );

  const closingThisMonth = oppFigure("closing_this_month");

  useEffect(() => {
    const timer = setTimeout(() => setAppliedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [appliedSearch]);

  const applyFilters = () => {
    setAppliedFilters({
      ...filters,
    });

    setPage(1);
    setShowFilters(false);

    addToast("Opportunity filters applied.", "success");
  };

  const clearFilters = () => {
    setFilters(DEFAULT_FILTERS);
    setAppliedFilters(DEFAULT_FILTERS);
    setPage(1);
  };

  const activeFilterCount = [
    appliedFilters.dateFrom,
    appliedFilters.dateTo,
    appliedFilters.customerType,
    appliedFilters.assignedTo,
    appliedFilters.status,
    appliedFilters.state,
  ].filter(Boolean).length;

  const handleCreateOpportunity = async (payload: Record<string, any>) => {
    try {
      setLoading(true);

      await createOpportunityApi({
        ...(payload.leadId ? { lead_id: Number(payload.leadId) } : {}),

        /* Exactly what was typed. It used to fall back to the contact or
           the organisation, which is how a deal ended up named after its
           own company; the form now insists on a name of its own. */
        title: payload.opportunityName,
        description: payload.organizationName,

        organization_name: payload.organizationName,
        website: payload.organizationWebsite,
        office_address: payload.officeAddress,
        city: payload.city,
        zip_code: payload.pinCode,
        country: payload.country,

        shipping_address: payload.shippingAddress,
        shipping_city: payload.shippingCity,
        shipping_state: payload.shippingState,
        shipping_zip_code: payload.shippingPinCode,
        shipping_country: payload.shippingCountry,

        gst_number: payload.gstNumber,
        pan_number: payload.panNumber,
        coi_number: payload.coiNumber,
        attachments: payload.attachments,

        contact_name: payload.contactName,
        designation: payload.designation,
        mobile_number: payload.mobileNumber,
        email: payload.email,

        priority: payload.priority,
        expected_closing_date: payload.expectedClosingDate || null,
        deal_value: Number(payload.dealValue) || 0,

        requirements: payload.remarks,
        remarks: payload.remarks,

        /* These three were gathered by the form and then dropped: the
           payload carried them but the request never did. */
        lead_source: payload.leadSource,
        purchase_timeline: payload.purchaseTimeline,

        /* Assigned to was a single hardcoded option and was never sent, so
           every opportunity was created unassigned. */
        assigned_to_id: payload.ownerId || undefined,

        product_items: (payload.lineItems || []).map(
          (item: OpportunityLineItem) => ({
            product: item.product,
            model: item.model,
            sku: item.sku,
            hsn: item.hsn,
            quantity: item.quantity,
            unit_price: item.unitPrice,
            discount: item.discount,
            tax: item.tax,
            warranty_term: item.warrantyTerm,
            list_price: item.listPrice ?? item.unitPrice,
            marked_up: Boolean(item.markedUp),
            ai: Boolean(item.ai),
          }),
        ),
      });

      addToast("Opportunity created successfully.", "success");

      setShowAddModal(false);
      setSourceLead(null);

      /*
       * IMPORTANT:
       * Refresh immediately after creation.
       */
      await fetchOpportunities(true);

      setPage(1);
    } catch (error: any) {
      console.error("Create opportunity error:", error);

      addToast(
        error?.response?.data?.detail ||
          error?.message ||
          "Failed to create opportunity.",
        "error",
      );
    } finally {
      setLoading(false);
    }
  };

  // The header raises the "refreshed" toast for every list screen, so
  // this one no longer raises its own on top of it.
  const handleRefresh = async () => {
    await fetchOpportunities(true);
  };

  const loadActivities = useCallback(
    async (opportunityId: string) => {
      try {
        setActivitiesLoading(true);

        const data = await getOpportunityActivitiesApi(opportunityId);

        setActivities(data || []);
      } catch (error) {
        console.error(error);

        setActivities([]);

        addToast("Failed to load the activity history.", "error");
      } finally {
        setActivitiesLoading(false);
      }
    },
    [addToast],
  );

  const openDetails = async (opp: Opportunity) => {
    setSelectedOpportunity(opp);
    setShowDetails(true);
    setOpenActionMenu(null);

    setActivities([]);
    loadActivities(opp.id);

    /*
     * Optional detail endpoint.
     * If unavailable, the already loaded lead
     * remains usable.
     */
    try {
      const fresh = await getOpportunityApi(opp.id);

      setSelectedOpportunity(mapLeadToOpportunity(fresh));
    } catch {
      // Keep current opportunity data.
    }
  };

  /* A notification links here as ?open=<id>: open that opportunity's
     drawer once the list has loaded, then drop the parameter. */
  const handledOpenParam = useRef(false);

  useEffect(() => {
    const openId = searchParams.get("open");

    if (!openId || handledOpenParam.current || opps.length === 0) return;

    handledOpenParam.current = true;

    const match = opps.find((opp) => String(opp.id) === openId);

    if (match) openDetails(match);

    window.history.replaceState(null, "", "/sales/opportunities");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opps, searchParams]);


  /* The Log Activity form posts the note and the stage move together, so a
     stage change always carries the reason it happened. Returns whether it
     succeeded, so the form knows whether to clear itself. */
  const handleLogActivity = async (
    opp: Opportunity,
    payload: LogOpportunityActivityPayload,
  ) => {
    setLoggingActivity(true);

    try {
      const result = await logOpportunityActivityApi(opp.id, payload);

      const updated = mapLeadToOpportunity(result.opportunity);

      setOpps((current) =>
        current.map((item) => (item.id === opp.id ? updated : item)),
      );

      setSelectedOpportunity((currentSelected) =>
        currentSelected && currentSelected.id === opp.id
          ? updated
          : currentSelected,
      );

      addToast(
        payload.status
          ? `${opp.customerName} moved to ${updated.stage}.`
          : `Activity logged against ${opp.customerName}.`,
        "success",
      );

      await loadActivities(opp.id);

      return true;
    } catch (error: any) {
      console.error(error);

      addToast(
        error?.response?.data?.detail || "Failed to log the activity.",
        "error",
      );

      return false;
    } finally {
      setLoggingActivity(false);
    }
  };

  /* Advance an opportunity one step along the canonical pipeline.
     This is what previously never reached the backend.

     It no longer moves anything on its own: a stage change goes on the
     deal's permanent history, and the row menu was writing those entries
     with nothing to explain them. It opens the same question the drawer's
     stage picker asks, and the answer travels with the move. */
  const handleAdvanceStage = (opp: Opportunity) => {
    const current = STAGE_TO_STATUS[opp.stage];
    const next = nextStatusOf(current);

    /* Returning silently here left the user with no idea why nothing
       happened, which is exactly the case at the end of the pipeline. */
    if (!next) {
      addToast(
        `${opp.customerName} is already at ${opp.stage} — there is no further stage.`,
        "info",
      );
      return;
    }

    if (!canTransitionOpportunity(current, next)) {
      addToast(
        `An opportunity at ${opp.stage} cannot move to ${statusToStage(next)}.`,
        "warning",
      );
      return;
    }

    setOpenActionMenu(null);
    setStageMove({ opportunity: opp, next });
  };

  /* Dropping a card on a column is the same move as choosing the stage
     from the card's menu, so it goes through the same confirmation and
     writes the same remark - a stage change that leaves no trace of why
     is not worth having. */
  const handleDropOnStage = (opp: Opportunity, stage: OpportunityStage) => {
    if (opp.stage === stage) return;

    const current = STAGE_TO_STATUS[opp.stage];
    const next = STAGE_TO_STATUS[stage];

    if (!next) return;

    if (!canTransitionOpportunity(current, next)) {
      addToast(
        `An opportunity at ${opp.stage} cannot move to ${stage}.`,
        "warning",
      );
      return;
    }

    setOpenActionMenu(null);
    setStageMove({ opportunity: opp, next });
  };

  const confirmStageMove = async (remarks: string) => {
    if (!stageMove) return;

    const { opportunity: opp, next } = stageMove;

    setMovingStage(true);

    try {
      const updated = await updateOpportunityStatusApi(opp.id, next, {
        remarks,
      });

      setOpps((current) =>
        current.map((item) =>
          item.id === opp.id ? mapLeadToOpportunity(updated) : item,
        ),
      );

      setSelectedOpportunity((currentSelected) =>
        currentSelected && currentSelected.id === opp.id
          ? mapLeadToOpportunity(updated)
          : currentSelected,
      );

      setOpenActionMenu(null);
      setStageMove(null);

      /* The move is now part of the opportunity's history, so an open drawer
         has to pick it up rather than keep showing the timeline as it was. */
      if (selectedOpportunity && selectedOpportunity.id === opp.id) {
        await loadActivities(opp.id);
      }

      addToast(`Opportunity moved to ${statusToStage(next)}.`, "success");
    } catch (error: any) {
      console.error(error);

      addToast(
        error?.response?.data?.detail || "Failed to update opportunity stage.",
        "error",
      );
    } finally {
      setMovingStage(false);
    }
  };

  const handleMarkDead = async (opp: Opportunity) => {
    try {
      /*
       * Change this endpoint/body if your backend
       * uses a dedicated "mark dead" endpoint.
       */
      await updateOpportunityStatusApi(opp.id, OPPORTUNITY_STATUS.LOST);

      setOpps((current) =>
        current.map((item) =>
          item.id === opp.id
            ? {
                ...item,
                stage: "Dead",
                status: "Inactive",
              }
            : item,
        ),
      );

      /* Keep the open drawer in step with the list, the same way
         handleAdvanceStage does. */
      setSelectedOpportunity((currentSelected) =>
        currentSelected && currentSelected.id === opp.id
          ? { ...currentSelected, stage: "Dead", status: "Inactive" }
          : currentSelected,
      );

      setOpenActionMenu(null);

      if (selectedOpportunity && selectedOpportunity.id === opp.id) {
        await loadActivities(opp.id);
      }

      addToast(`${opp.customerName} was marked as dead.`, "success");
    } catch (error: any) {
      console.error(error);

      addToast(
        error?.response?.data?.detail ||
          "Failed to mark opportunity as dead.",
        "error",
      );
    }
  };

  /* Takes the same payload the create form produces, so editing saves every
     field the page collects rather than the four the old modal carried. */
  const handleSaveEdit = async (payload: Record<string, any>) => {
    if (!editingOpportunity) {
      return;
    }

    try {
      const updated = await updateOpportunityApi(editingOpportunity.id, {
        /* Exactly what was typed. It used to fall back to the contact or
           the organisation, which is how a deal ended up named after its
           own company; the form now insists on a name of its own. */
        title: payload.opportunityName,
        description: payload.organizationName,

        organization_name: payload.organizationName,
        website: payload.organizationWebsite,
        office_address: payload.officeAddress,
        city: payload.city,
        zip_code: payload.pinCode,
        country: payload.country,

        shipping_address: payload.shippingAddress,
        shipping_city: payload.shippingCity,
        shipping_state: payload.shippingState,
        shipping_zip_code: payload.shippingPinCode,
        shipping_country: payload.shippingCountry,

        gst_number: payload.gstNumber,
        pan_number: payload.panNumber,
        coi_number: payload.coiNumber,
        attachments: payload.attachments,

        contact_name: payload.contactName,
        designation: payload.designation,
        mobile_number: payload.mobileNumber,
        email: payload.email,

        priority: payload.priority,
        expected_closing_date: payload.expectedClosingDate || null,
        deal_value: Number(payload.dealValue) || 0,

        requirements: payload.remarks,
        remarks: payload.remarks,

        lead_source: payload.leadSource,
        purchase_timeline: payload.purchaseTimeline,

        assigned_to_id: payload.ownerId || undefined,

        product_items: (payload.lineItems || []).map(
          (item: OpportunityLineItem) => ({
            product: item.product,
            model: item.model,
            sku: item.sku,
            hsn: item.hsn,
            quantity: item.quantity,
            unit_price: item.unitPrice,
            discount: item.discount,
            tax: item.tax,
            warranty_term: item.warrantyTerm,
            list_price: item.listPrice ?? item.unitPrice,
            marked_up: Boolean(item.markedUp),
            ai: Boolean(item.ai),
          }),
        ),
      });

      if (updated) {
        const mapped = mapLeadToOpportunity(updated);

        setOpps((current) =>
          current.map((item) =>
            item.id === editingOpportunity.id ? mapped : item,
          ),
        );

        setSelectedOpportunity((currentSelected) =>
          currentSelected && currentSelected.id === editingOpportunity.id
            ? mapped
            : currentSelected,
        );

        setEditingOpportunity(null);

        addToast("Opportunity updated.", "success");
      }
    } catch (error: any) {
      console.error(error);

      addToast(
        error?.response?.data?.detail || "Failed to update opportunity.",
        "error",
      );
    }
  };

  /* Edit opens the same full page as New, prefilled, rather than the old
     four-field modal - which could not reach the address, compliance,
     sourcing or product lines that the form collects. */
  if (showAddModal || editingOpportunity) {
    return (
      <NewOpportunityPage
        lead={sourceLead}
        opportunity={editingOpportunity}
        onClose={() => {
          setShowAddModal(false);
          setSourceLead(null);
          setEditingOpportunity(null);
        }}
        onSubmit={
          editingOpportunity ? handleSaveEdit : handleCreateOpportunity
        }
      />
    );
  }

  return (
    <div className="min-h-full space-y-5 pb-8">
        {/* =========================================================
            PAGE HEADER
        ========================================================= */}
        <ListPageHeader
          title="Opportunity"
          refreshing={refreshing}
          onRefresh={handleRefresh}
          actions={
            <ListActionsMenu
              name="Opportunities"
              rows={filtered}
              server={{ path: "/api/v1/exports/opportunities", permission: "opportunity.export" }}
              columns={OPPORTUNITY_COLUMNS}
              chart={OPPORTUNITY_STAGES.map((stage) => ({
                label: stage,
                value: opps.filter((row) => row.stage === stage).length,
              }))}
            />
          }
        />

        {/* =========================================================
            KPI CARDS
        ========================================================= */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-[68.75rem]:grid-cols-4">
          <StatCard
            label="Total Opportunities"
            value={totalOpportunities}
            change={totalOpportunitiesChange.text}
            positive={totalOpportunitiesChange.up}
          />

          <StatCard
            label="Pipeline Value"
            value={formatShortCurrency(pipelineValue)}
            change={pipelineValueChange.text}
            positive={pipelineValueChange.up}
          />

          <StatCard
            label="Win Rate"
            value={`${winRate.toFixed(1)}%`}
            change={winRateChange.text}
            positive={winRateChange.up}
          />

          <StatCard
            label="Closing This Month"
            value={closingThisMonth}
            caption=""
          />
        </div>

        {/* =========================================================
            SEARCH + VIEW + FILTER + ADD
        ========================================================= */}
        <div className="relative" ref={filterRef}>
        <ListToolbar
          search={search}
          onSearchChange={(value) => {
            setSearch(value);
            setPage(1);
          }}
          placeholder="Search Opportunities"
          activeFilterCount={activeFilterCount}
          onToggleFilters={() => setShowFilters((value) => !value)}
          trailing={
            <PrimaryAction onClick={openLeadPicker} icon={<FiPlus size={16} />}>
              Add New Opportunity
            </PrimaryAction>
          }
        >
          <div className="flex h-11 shrink-0 items-center rounded-lg border border-slate-200 bg-white p-1 dark:border-[#17304a] dark:bg-[#071929]">
            <button
              type="button"
              onClick={() => setViewMode("list")}
              className={`flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-semibold ${
                viewMode === "list"
                  ? "bg-slate-100 text-slate-900 shadow-sm dark:bg-[#10243a] dark:text-white"
                  : "text-slate-500"
              }`}
            >
              <FiList size={14} />
              List
            </button>

            <button
              type="button"
              onClick={() => setViewMode("board")}
              className={`flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-semibold ${
                viewMode === "board"
                  ? "bg-slate-100 text-slate-900 shadow-sm dark:bg-[#10243a] dark:text-white"
                  : "text-slate-500"
              }`}
            >
              <FiGrid size={14} />
              Board
            </button>
          </div>
        </ListToolbar>

          {/* =====================================================
              FILTER POPOVER
          ===================================================== */}
          {showFilters && (
            <OpportunityFilterPopover
              filters={filters}
              setFilters={setFilters}
              salesUsers={salesUsers}
              onApply={applyFilters}
              onClear={clearFilters}
            />
          )}
        </div>

        {/* =========================================================
            CONTENT
        ========================================================= */}
        {loading ? (
          <LoadingState />
        ) : viewMode === "board" ? (
          <BoardView
            opportunities={filtered}
            onDetails={openDetails}
            openActionMenu={openActionMenu}
            setOpenActionMenu={setOpenActionMenu}
            onEdit={(opp) => {
              setEditingOpportunity(opp);
              setOpenActionMenu(null);
            }}
            onMarkDead={handleMarkDead}
            onAdvance={handleAdvanceStage}
            onDropStage={handleDropOnStage}
          />
        ) : (
          <ListView
            opportunities={paginated}
            filteredCount={totalOpps}
            page={page}
            pageSize={PAGE_SIZE}
            totalPages={totalPages}
            onPageChange={setPage}
            onDetails={openDetails}
            openActionMenu={openActionMenu}
            setOpenActionMenu={setOpenActionMenu}
            onEdit={(opp) => {
              setEditingOpportunity(opp);
              setOpenActionMenu(null);
            }}
            onMarkDead={handleMarkDead}
            onAdvance={handleAdvanceStage}
          />
        )}

        {/* =========================================================
            SELECT LEAD TO CONVERT
        ========================================================= */}
        {showLeadPicker && (
          <LeadPickerModal
            leads={convertibleLeads}
            loading={loadingLeads}
            onClose={() => setShowLeadPicker(false)}
            onSelect={startFromLead}
          />
        )}

        {/* Asked by the row menus, which used to move a deal on a single
            click and leave the history with no account of why. */}
        {stageMove && (
          <StageRemarksModal
            from={stageMove.opportunity.stage}
            to={statusToStage(stageMove.next)}
            saving={movingStage}
            onCancel={() => setStageMove(null)}
            onConfirm={confirmStageMove}
          />
        )}

        {/* Editing is handled by the full New Opportunity page above, which
            returns early when editingOpportunity is set. */}

        {/* =========================================================
            LEAD DETAILS DRAWER
        ========================================================= */}
        {showDetails && selectedOpportunity && (
          <LeadDetailsDrawer
            opportunity={selectedOpportunity}
            activities={activities}
            activitiesLoading={activitiesLoading}
            saving={loggingActivity}
            onClose={() => setShowDetails(false)}
            onEdit={() => {
              setShowDetails(false);
              setEditingOpportunity(selectedOpportunity);
            }}
            onMarkDead={() => {
              setShowDetails(false);
              handleMarkDead(selectedOpportunity);
            }}
            onLogActivity={(payload) =>
              handleLogActivity(selectedOpportunity, payload)
            }
          />
        )}
    </div>
  );
}

/* ================================================================
   KPI CARD
================================================================ */

/* ================================================================
   FILTER POPOVER
================================================================ */

function OpportunityFilterPopover({
  filters,
  setFilters,
  salesUsers,
  onApply,
  onClear,
}: {
  filters: OpportunityFilters;
  setFilters: React.Dispatch<React.SetStateAction<OpportunityFilters>>;
  salesUsers: SalesUser[];
  onApply: () => void;
  onClear: () => void;
}) {
  return (
    <div className="absolute right-0 top-14 z-[90] w-[455px] rounded-2xl border border-slate-200 bg-white p-5 shadow-2xl dark:border-[#17304a] dark:bg-[#071929]">
      {/* Clear All Filter at the foot of the panel already does this -
          two buttons a few lines apart reading the same. */}
      <span className="mb-5 block text-xs font-semibold text-slate-500">
        Date Range
      </span>

      {/* Date Range */}
      <div className="mb-5 flex items-center gap-2">
        <div className="relative flex-1">
          <FiCalendar
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
            size={15}
          />

          <input
            type="date"
            value={filters.dateFrom}
            max={filters.dateTo || undefined}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                dateFrom: event.target.value,
              }))
            }
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-10 pr-2 text-xs outline-none dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
          />
        </div>

        <span className="text-slate-400">-</span>

        <div className="relative flex-1">
          <FiCalendar
            className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
            size={15}
          />

          <input
            type="date"
            value={filters.dateTo}
            /* To cannot be earlier than From. */
            min={filters.dateFrom || undefined}
            onChange={(event) =>
              setFilters((current) => ({
                ...current,
                dateTo: event.target.value,
              }))
            }
            className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-10 pr-2 text-xs outline-none dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
          />
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4">
        {/* Customer Type */}
        <FilterSelect
          label="Customer Type *"
          value={filters.customerType}
          placeholder="Select the customer type"
          options={CUSTOMER_TYPES}
          onChange={(value) =>
            setFilters((current) => ({
              ...current,
              customerType: value,
            }))
          }
        />

        {/* Assigned To */}
        <FilterSelect
          label="Assigned to"
          value={filters.assignedTo}
          placeholder="Select"
          options={salesUsers.map((user) => user.id)}
          displayOptions={salesUsers.map((user) => ({
            value: user.id,
            label: user.name,
          }))}
          onChange={(value) =>
            setFilters((current) => ({
              ...current,
              assignedTo: value,
            }))
          }
        />

        {/* Status */}
        <FilterSelect
          label="Status"
          value={filters.status}
          placeholder="Select Status"
          options={STATUS_OPTIONS}
          onChange={(value) =>
            setFilters((current) => ({
              ...current,
              status: value,
            }))
          }
        />

        {/* State */}
        <FilterSelect
          label="State"
          value={filters.state}
          placeholder="Select"
          options={STATES}
          onChange={(value) =>
            setFilters((current) => ({
              ...current,
              state: value,
            }))
          }
        />
      </div>

      <div className="mt-5 flex items-center justify-end gap-4">
        <button
          type="button"
          onClick={onApply}
          className="rounded-lg bg-[#233353] px-5 py-2.5 text-xs font-semibold text-white hover:bg-[#18243a]"
        >
          Apply Filter
        </button>

        <button
          type="button"
          onClick={onClear}
          className="text-xs font-medium text-slate-600 dark:text-slate-300"
        >
          Clear All Filter
        </button>
      </div>
    </div>
  );
}

function FilterSelect({
  label,
  value,
  placeholder,
  options,
  displayOptions,
  onChange,
}: {
  label: string;
  value: string;
  placeholder: string;
  options: string[];
  displayOptions?: {
    value: string;
    label: string;
  }[];
  onChange: (value: string) => void;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-[10px] font-medium text-slate-500">
        {label}
      </label>

      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full appearance-none rounded-lg border border-slate-200 bg-white px-3 text-xs outline-none dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
      >
        <option value="">{placeholder}</option>

        {displayOptions
          ? displayOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))
          : options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
      </select>
    </div>
  );
}

/* ================================================================
   BOARD VIEW
================================================================ */

function BoardView({
  opportunities,
  onDetails,
  openActionMenu,
  setOpenActionMenu,
  onEdit,
  onMarkDead,
  onAdvance,
  onDropStage,
}: {
  opportunities: Opportunity[];
  onDetails: (opportunity: Opportunity) => void;
  openActionMenu: string | null;
  setOpenActionMenu: (id: string | null) => void;
  onEdit: (opportunity: Opportunity) => void;
  onMarkDead: (opportunity: Opportunity) => void;
  onAdvance: (opportunity: Opportunity) => void;
  /** A card dropped on a column. */
  onDropStage: (opportunity: Opportunity, stage: OpportunityStage) => void;
}) {
  /* The card being carried, and the column under the pointer. */
  const [carrying, setCarrying] = useState<Opportunity | null>(null);
  const [over, setOver] = useState<OpportunityStage | null>(null);

  /* Grab-and-pan the board sideways, the way a Kanban board behaves. */
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [dragging, setDragging] = useState(false);

  const dragState = useRef({ startX: 0, startScroll: 0, moved: false });

  useEffect(() => {
    if (!dragging) return;

    /* Listen on the document so the pan keeps working when the pointer
       leaves the board, and still ends wherever the button is released. */
    function handleMove(event: MouseEvent) {
      const element = scrollRef.current;

      if (!element) return;

      const distance = event.pageX - dragState.current.startX;

      if (Math.abs(distance) > 4) dragState.current.moved = true;

      element.scrollLeft = dragState.current.startScroll - distance;
    }

    function handleUp() {
      setDragging(false);
    }

    document.addEventListener("mousemove", handleMove);
    document.addEventListener("mouseup", handleUp);

    return () => {
      document.removeEventListener("mousemove", handleMove);
      document.removeEventListener("mouseup", handleUp);
    };
  }, [dragging]);

  return (
    /* A flex row rather than a fixed grid: grid-cols-4 held five stages,
       so Negotiation wrapped onto a second row instead of scrolling. */
    <div
      ref={scrollRef}
      onMouseDown={(event) => {
        /* Left button only. Cards are themselves buttons, so panning has
           to be allowed to start on one; a drag that actually moved is
           stopped from becoming a click in onClickCapture below. Real form
           controls are excluded so typing and selection still work. */
        if (event.button !== 0) return;

        if ((event.target as HTMLElement).closest("input, select, textarea")) {
          return;
        }

        /* A card carries itself to another column; the board pans from
           the space around the cards. Without this the two gestures
           fought and the card never left its column. */
        if ((event.target as HTMLElement).closest("[draggable='true']")) {
          return;
        }

        const element = scrollRef.current;

        if (!element) return;

        dragState.current = {
          startX: event.pageX,
          startScroll: element.scrollLeft,
          moved: false,
        };

        setDragging(true);
      }}
      /* A pan that moved should not also register as a click on whatever
         happened to be under the pointer. */
      onClickCapture={(event) => {
        if (dragState.current.moved) {
          event.preventDefault();
          event.stopPropagation();
          dragState.current.moved = false;
        }
      }}
      /* scrollbar-none: the board is panned by dragging, so the bar itself
         is just a line across the page. Scrolling still works. */
      className={`scrollbar-none overflow-x-auto pb-2 ${
        dragging ? "cursor-grabbing select-none" : "cursor-grab"
      }`}
    >
      <div className="flex gap-4">
        {BOARD_STAGES.map((stage) => {
          const stageDeals = opportunities.filter((opp) => opp.stage === stage);

          const totalValue = stageDeals.reduce(
            (sum, deal) => sum + deal.dealValue,
            0,
          );

          return (
            <div
              key={stage}
              onDragOver={(event) => {
                if (!carrying || carrying.stage === stage) return;

                /* Without preventDefault the browser refuses the drop and
                   the card springs back. */
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";

                if (over !== stage) setOver(stage);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) {
                  setOver((current) => (current === stage ? null : current));
                }
              }}
              onDrop={(event) => {
                event.preventDefault();
                setOver(null);

                if (carrying) onDropStage(carrying, stage);

                setCarrying(null);
              }}
              /* Viewport-relative so the board's horizontal scrollbar
                 always sits above the fold, whatever the screen height. */
              className={`flex h-[calc(100vh-380px)] max-h-[720px] min-h-[380px] w-[290px] shrink-0 flex-col rounded-xl border bg-white p-3 transition-colors dark:bg-[#071929] ${
                over === stage
                  ? "border-[#233353] bg-slate-50 dark:border-sky-400 dark:bg-[#0b2034]"
                  : "border-slate-200 dark:border-[#17304a]"
              }`}
            >
              {/* Column Header */}
              <div className="mb-3 flex shrink-0 items-center justify-between border-b border-slate-100 pb-3 dark:border-[#17304a]">
                <div className="flex items-center gap-2">
                  <span className="text-[13px] font-semibold">{stage}</span>

                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[9px] font-bold text-blue-500 dark:bg-blue-500/10">
                    {stageDeals.length}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-medium text-slate-400">
                    {formatShortCurrency(totalValue)}
                  </span>

                  <button type="button" className="text-slate-500">
                    <FiMoreVertical size={15} />
                  </button>
                </div>
              </div>

              {/* Cards scroll within the column: the board keeps a fixed
                  height so its horizontal scrollbar is always in reach. */}
              <div className="flex-1 space-y-2.5 overflow-y-auto pr-1">
                {stageDeals.map((opp) => (
                  <OpportunityBoardCard
                    key={opp.id}
                    opportunity={opp}
                    carrying={carrying?.id === opp.id}
                    onCarry={setCarrying}
                    onDetails={onDetails}
                    openActionMenu={openActionMenu}
                    setOpenActionMenu={setOpenActionMenu}
                    onEdit={onEdit}
                    onMarkDead={onMarkDead}
                    onAdvance={onAdvance}
                  />
                ))}

                {!stageDeals.length && (
                  <div className="flex min-h-[130px] items-center justify-center rounded-lg border border-dashed border-slate-200 text-[10px] italic text-slate-400 dark:border-[#17304a]">
                    No opportunities
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ================================================================
   BOARD CARD
================================================================ */

function OpportunityBoardCard({
  opportunity,
  onDetails,
  openActionMenu,
  setOpenActionMenu,
  onEdit,
  onMarkDead,
  onAdvance,
  carrying = false,
  onCarry,
}: {
  opportunity: Opportunity;
  onDetails: (opportunity: Opportunity) => void;
  openActionMenu: string | null;
  setOpenActionMenu: (id: string | null) => void;
  onEdit: (opportunity: Opportunity) => void;
  onMarkDead: (opportunity: Opportunity) => void;
  onAdvance: (opportunity: Opportunity) => void;
  /** This is the card currently being carried to another column. */
  carrying?: boolean;
  onCarry?: (opportunity: Opportunity | null) => void;
}) {
  return (
    <div
      draggable={Boolean(onCarry)}
      onDragStart={(event) => {
        onCarry?.(opportunity);
        event.dataTransfer.effectAllowed = "move";
        // Firefox will not start a drag without something on the
        // transfer, even when nothing reads it.
        event.dataTransfer.setData("text/plain", String(opportunity.id));
      }}
      onDragEnd={() => onCarry?.(null)}
      title={onCarry ? "Drag onto another stage to move it" : undefined}
      className={`relative rounded-xl border border-slate-200 bg-white p-3 shadow-sm transition hover:shadow-md dark:border-[#17304a] dark:bg-[#0b1d2e] ${
        onCarry ? "cursor-grab active:cursor-grabbing" : ""
      } ${carrying ? "opacity-40" : ""}`}
    >
      <div className="flex items-start justify-between gap-2">
        <button
          type="button"
          onClick={() => onDetails(opportunity)}
          className="min-w-0 text-left"
        >
          <p className="truncate text-[12px] font-bold text-slate-900 dark:text-white">
            {opportunity.name}
          </p>

          {opportunity.company &&
            opportunity.company.trim().toLowerCase() !==
              opportunity.name.trim().toLowerCase() && (
              <p className="truncate text-[9px] font-medium text-slate-500">
                {opportunity.company}
              </p>
            )}
        </button>

        <ActionMenu
          opportunity={opportunity}
          open={openActionMenu === opportunity.id}
          onToggle={() =>
            setOpenActionMenu(
              openActionMenu === opportunity.id ? null : opportunity.id,
            )
          }
          onEdit={() => onEdit(opportunity)}
          onMarkDead={() => onMarkDead(opportunity)}
          onAdvance={() => onAdvance(opportunity)}
        />
      </div>

      {/* Value and closing date share a line, as in the design. */}
      <div className="mt-3 flex items-center gap-2 text-[10px] text-slate-500">
        <span className="font-semibold text-slate-600 dark:text-slate-300">
          {formatShortCurrency(opportunity.dealValue)}
        </span>

        <span className="text-slate-300">·</span>

        <span className="flex items-center gap-1">
          <FiCalendar size={9} />
          {formatDate(
            opportunity.expectedClosingDate || opportunity.createdAt,
          )}
        </span>
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-2.5 dark:border-[#17304a]">
        <div className="flex items-center gap-1.5">
          <Avatar name={opportunity.owner} />

          <span className="max-w-[95px] truncate text-[9px] font-medium text-slate-500">
            {opportunity.owner}
          </span>
        </div>

        <PriorityBadge priority={opportunity.priority} />
      </div>
    </div>
  );
}

/* ================================================================
   LIST VIEW
================================================================ */

function ListView({
  opportunities,
  filteredCount,
  page,
  pageSize,
  totalPages,
  onPageChange,
  onDetails,
  openActionMenu,
  setOpenActionMenu,
  onEdit,
  onMarkDead,
  onAdvance,
}: {
  opportunities: Opportunity[];
  filteredCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  onDetails: (opportunity: Opportunity) => void;
  openActionMenu: string | null;
  setOpenActionMenu: (id: string | null) => void;
  onEdit: (opportunity: Opportunity) => void;
  onMarkDead: (opportunity: Opportunity) => void;
  onAdvance: (opportunity: Opportunity) => void;
}) {
  const { sort, toggleSort, sortRows } = useTableSort<OppSortKey, Opportunity>({
    lead: (opp) => String(opp.leadId || ""),
    name: (opp) => (opp.name || "").toLowerCase(),
    contact: (opp) => (opp.customerName || "").toLowerCase(),
    value: (opp) => opp.dealValue || 0,
    assigned: (opp) => (opp.owner || "").toLowerCase(),
    status: (opp) => (opp.stage || "").toLowerCase(),
    priority: (opp) => PRIORITY_ORDER[opp.priority] ?? 99,
  });

  const rows = sortRows(opportunities);

  return (
    <div className="overflow-hidden rounded-xl bg-white dark:border dark:border-[#17304a] dark:bg-[#071929]">
      {/* The rows scroll under the heading rather than past it. */}
      <div className="max-h-[calc(100vh-340px)] min-h-[260px] overflow-auto">
        <table className={`w-full min-w-[900px] border-collapse ${LIST_TABLE}`}>
          <thead className="sticky top-0 z-20">
            <tr className="border-b border-slate-200 bg-white [&>th]:sticky [&>th]:top-0 [&>th]:bg-white dark:border-[#17304a] dark:bg-[#071929] dark:[&>th]:bg-[#071929]">
              {/* The select-all box had no bulk action behind it. */}

              <SortTh label="Lead ID" sortKey="lead" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[10px] font-semibold text-slate-500" />

              <SortTh label="Opportunity Name" sortKey="name" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[10px] font-semibold text-slate-500" />

              <SortTh label="Contact Person" sortKey="contact" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[10px] font-semibold text-slate-500" />

              <SortTh label="Est. Deal Value" sortKey="value" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[10px] font-semibold text-slate-500" />

              <SortTh label="Assigned To" sortKey="assigned" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[10px] font-semibold text-slate-500" />

              <SortTh label="Status" sortKey="status" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[10px] font-semibold text-slate-500" />

              <SortTh label="Priority" sortKey="priority" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[10px] font-semibold text-slate-500" />

              <TableHeader align="right">Actions</TableHeader>
            </tr>
          </thead>

          <tbody>
            {rows.map((opp) => (
              <tr
                key={opp.id}
                /* The whole row opens the opportunity, not just the two name
                   cells: that is where the cursor already is. The checkbox
                   and the action cell stop the event so they still work. */
                onClick={() => onDetails(opp)}
                className="cursor-pointer border-b border-slate-100 transition hover:bg-slate-50 dark:border-[#17304a]/70 dark:hover:bg-[#0b2034]"
              >
                <td className="px-3 py-3.5">
                  <span className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    #{opp.leadId}
                  </span>
                </td>

                {/* The deal, then the company it belongs to, then where that
                    company is - the three things needed to place a row at a
                    glance, which is why Figma keeps the territory here and
                    leaves the contact cell to the person. Plain markup now
                    the row is clickable: a nested button would fire the same
                    handler a second time. */}
                <td className="max-w-[170px] px-3 py-3.5">
                  <p className="text-[12px] font-bold text-slate-900 dark:text-white">
                    {opp.name}
                  </p>

                  {opp.company &&
                    opp.company.trim().toLowerCase() !==
                      opp.name.trim().toLowerCase() && (
                      <p className="mt-0.5 text-[10px] text-slate-500">
                        {opp.company}
                      </p>
                    )}

                  {(opp.state || opp.city) && (
                    <p className="mt-0.5 flex items-center gap-1 text-[9px] text-slate-500">
                      <FiMapPin size={9} />
                      {opp.state || opp.city}
                    </p>
                  )}
                </td>

                <td className="px-3 py-3.5">
                  <p className="text-[12px] font-bold text-slate-900 dark:text-white">
                    {opp.customerName}
                  </p>

                  <p className="mt-0.5 text-[10px] text-slate-500 [overflow-wrap:anywhere]">
                    {opp.email}
                  </p>
                </td>

                <td className="px-3 py-3.5">
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-white">
                    {formatShortCurrency(opp.dealValue)}
                  </span>
                </td>

                <td className="px-3 py-3.5">
                  <div className="flex items-center gap-2">
                    <Avatar name={opp.owner} />

                    <span className="max-w-[80px] truncate text-[10px] font-medium text-slate-600 dark:text-slate-300">
                      {opp.owner}
                    </span>
                  </div>
                </td>

                <td className="px-3 py-3.5">
                  <StatusBadge status={opp.stage} />
                </td>

                <td className="px-3 py-3.5">
                  <PriorityBadge priority={opp.priority} />
                </td>

                <td
                  className="px-3 py-3.5"
                  onClick={(event) => event.stopPropagation()}
                >
                  {/* The phone icon opened the details drawer, which is now
                      what clicking the row does. */}
                  <div className="flex items-center justify-end gap-3">
                    <ActionMenu
                      opportunity={opp}
                      open={openActionMenu === opp.id}
                      onToggle={() =>
                        setOpenActionMenu(
                          openActionMenu === opp.id ? null : opp.id,
                        )
                      }
                      onEdit={() => onEdit(opp)}
                      onMarkDead={() => onMarkDead(opp)}
                      onAdvance={() => onAdvance(opp)}
                    />
                  </div>
                </td>
              </tr>
            ))}

            {opportunities.length === 0 && (
              <tr>
                <td colSpan={9} className="py-16 text-center">
                  <div className="flex flex-col items-center gap-2 text-slate-400">
                    <FiAlertCircle size={24} />

                    <p className="text-xs font-medium">
                      No opportunities found.
                    </p>
                  </div>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <Pagination
        page={page}
        pageSize={pageSize}
        totalItems={filteredCount}
        totalPages={totalPages}
        onPageChange={onPageChange}
        noun="opportunities"
      />
    </div>
  );
}

function TableHeader({
  children,
  align,
}: {
  children: React.ReactNode;
  align?: "left" | "right";
}) {
  return (
    <th
      className={`px-3 py-3 text-[10px] font-semibold text-slate-500 ${
        align === "right" ? "text-right" : "text-left"
      }`}
    >
      {children}
    </th>
  );
}

/* ================================================================
   ACTION MENU
================================================================ */

function ActionMenu({
  opportunity,
  open,
  onToggle,
  onEdit,
  onMarkDead,
  onAdvance,
}: {
  opportunity: Opportunity;
  open: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onMarkDead: () => void;
  onAdvance: () => void;
}) {
  /* The menu is drawn over the page, so it needs the button's place on
     screen rather than a parent to be absolute inside. */
  const anchorRef = useRef<HTMLButtonElement | null>(null);

  return (
    <div className="relative" data-row-menu>
      <button
        type="button"
        ref={anchorRef}
        onClick={(event) => {
          event.stopPropagation();
          onToggle();
        }}
        className="flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-200 dark:hover:bg-[#17304a]"
      >
        <FiMoreVertical size={15} />
      </button>

      <RowMenu
        open={open}
        onClose={() => {
          if (open) onToggle();
        }}
        anchor={() => anchorRef.current}
        width={160}
      >
        <>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onEdit();
            }}
            className="flex w-full items-center gap-2 px-3 py-2 text-left text-[10px] font-medium hover:bg-slate-50 dark:hover:bg-[#0b2034]"
          >
            <FiEdit2 size={12} />
            Edit
          </button>

          {(() => {
            const next = nextStatusOf(STAGE_TO_STATUS[opportunity.stage]);

            if (!next) return null;

            return (
              <button
                type="button"
                onClick={(event) => {
                  event.stopPropagation();
                  onAdvance();
                }}
                className="flex w-full items-center gap-2 px-3 py-2 text-left text-[10px] font-medium hover:bg-slate-50 dark:hover:bg-[#0b2034]"
              >
                <FiCheckCircle size={12} />
                Move to {statusToStage(next)}
              </button>
            );
          })()}

          {opportunity.stage !== "Dead" && (
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();
                onMarkDead();
              }}
              className="flex w-full items-center gap-2 px-3 py-2 text-left text-[10px] font-medium text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-500/10"
            >
              <FiX size={12} />
              Mark as Dead
            </button>
          )}
        </>
      </RowMenu>
    </div>
  );
}

/** The same question the drawer's stage picker asks, as a dialog.

    The row menus on the list and the board move a deal in one click, and
    that click writes an entry on a history somebody reads months later.
    So they ask here first, in the same words, and the answer goes on the
    entry instead of a line saying only what the status already says. */
function StageRemarksModal({
  from,
  to,
  saving,
  onCancel,
  onConfirm,
}: {
  from: string;
  to: string;
  saving: boolean;
  onCancel: () => void;
  onConfirm: (remarks: string) => Promise<void>;
}) {
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState("");

  const confirm = () => {
    if (!remarks.trim()) {
      setError("Say why it is moving — this goes on the deal's history.");
      return;
    }

    void onConfirm(remarks.trim());
  };

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl dark:bg-[#051422]">
        <h3 className="text-[13px] font-bold text-slate-900 dark:text-white">
          Move to {to}
        </h3>

        <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
          Why is it moving from {from} to {to}? *
        </p>

        <textarea
          value={remarks}
          autoFocus
          rows={4}
          placeholder="e.g. Demo went well, they have asked for a formal proposal by Friday."
          onChange={(event) => {
            setRemarks(event.target.value);
            if (error) setError("");
          }}
          className={`mt-2.5 w-full rounded-lg border bg-white px-3 py-2 text-[11px] outline-none placeholder:text-slate-400 dark:bg-[#071929] dark:text-white ${
            error
              ? "border-rose-400 focus:border-rose-500 dark:border-rose-500/70"
              : "border-slate-200 focus:border-[#233353] dark:border-[#17304a]"
          }`}
        />

        {error && <p className="mt-1 text-[10px] text-rose-500">{error}</p>}

        <div className="mt-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="rounded-lg px-4 py-2 text-[11px] font-medium text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-[#0b2034]"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={confirm}
            disabled={saving}
            className="rounded-lg bg-[#233353] px-4 py-2 text-[11px] font-semibold text-white transition hover:bg-[#18243a] disabled:opacity-50"
          >
            {saving ? "Moving..." : `Move to ${to}`}
          </button>
        </div>
      </div>
    </div>
  );
}

/** The stage picker on the opportunity detail drawer.

    Only stages ahead of the current one are offered, plus Closed Won and
    Dead: moving a deal backwards would leave its history meaningless. The
    backend enforces the same rule.

    Picking a stage does not move it. A deal rarely walks the pipeline a
    step at a time, and a jump - Qualification straight to Proposal, or
    anything to Closed Won - is the part of the history somebody will ask
    about later. So the move is held until a reason is given, and that
    reason is what lands on the timeline instead of the canned line this
    used to write. */
function StageSelect({
  opportunity,
  saving,
  onMove,
}: {
  opportunity: Opportunity;
  saving: boolean;
  onMove: (
    status: CanonicalOpportunityStatus,
    remarks: string,
  ) => Promise<boolean>;
}) {
  const current = STAGE_TO_STATUS[opportunity.stage];
  const ahead = OPPORTUNITY_TRANSITIONS[current] || [];

  const [target, setTarget] = useState<CanonicalOpportunityStatus | "">("");
  const [remarks, setRemarks] = useState("");
  const [error, setError] = useState("");

  if (!ahead.length) return null;

  const close = () => {
    setTarget("");
    setRemarks("");
    setError("");
  };

  const move = async () => {
    if (!target) return;

    if (!remarks.trim()) {
      setError("Say why it is moving — this goes on the deal's history.");
      return;
    }

    const moved = await onMove(target, remarks.trim());

    if (moved) close();
  };

  return (
    <div className="border-t border-slate-200 px-5 py-2.5 dark:border-[#17304a]">
      <div className="flex items-center gap-2">
        <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
          Move to stage
        </span>

        <div className="relative flex-1">
          <select
            value={target}
            disabled={saving}
            onChange={(event) => {
              setTarget(event.target.value as CanonicalOpportunityStatus);
              setError("");
            }}
            className="h-8 w-full appearance-none rounded-lg border border-slate-200 bg-white px-3 pr-8 text-[11px] text-slate-700 outline-none focus:border-[#233353] disabled:opacity-50 dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
          >
            <option value="">Currently {opportunity.stage}</option>

            {ahead.map((status) => (
              <option key={status} value={status}>
                {statusToStage(status)}
              </option>
            ))}
          </select>

          <FiChevronDown
            size={12}
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
        </div>
      </div>

      {target && (
        <div className="mt-2.5 rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-[#17304a] dark:bg-[#071929]">
          <label className="mb-1.5 block text-[10px] font-semibold text-slate-600 dark:text-slate-300">
            Why is it moving from {opportunity.stage} to{" "}
            {statusToStage(target)}? *
          </label>

          <textarea
            value={remarks}
            autoFocus
            rows={3}
            placeholder="e.g. Demo went well, they have asked for a formal proposal by Friday."
            onChange={(event) => {
              setRemarks(event.target.value);
              if (error) setError("");
            }}
            className={`w-full rounded-lg border bg-white px-3 py-2 text-[11px] outline-none placeholder:text-slate-400 dark:bg-[#051422] dark:text-white ${
              error
                ? "border-rose-400 focus:border-rose-500 dark:border-rose-500/70"
                : "border-slate-200 focus:border-[#233353] dark:border-[#17304a]"
            }`}
          />

          {error && <p className="mt-1 text-[9px] text-rose-500">{error}</p>}

          <div className="mt-2 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={close}
              disabled={saving}
              className="rounded-lg px-3 py-1.5 text-[10px] font-medium text-slate-500 hover:bg-slate-100 disabled:opacity-50 dark:text-slate-400 dark:hover:bg-[#0b2034]"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={() => void move()}
              disabled={saving}
              className="rounded-lg bg-[#233353] px-3 py-1.5 text-[10px] font-semibold text-white transition hover:bg-[#18243a] disabled:opacity-50"
            >
              {saving ? "Moving..." : `Move to ${statusToStage(target)}`}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/* ================================================================
   LEAD DETAILS DRAWER
================================================================ */

function LeadDetailsDrawer({
  opportunity,
  activities,
  activitiesLoading,
  saving,
  onClose,
  onEdit,
  onMarkDead,
  onLogActivity,
}: {
  opportunity: Opportunity;
  activities: OpportunityActivity[];
  activitiesLoading: boolean;
  saving: boolean;
  onClose: () => void;
  onEdit: () => void;
  onMarkDead: () => void;
  onLogActivity: (
    payload: LogOpportunityActivityPayload,
  ) => Promise<boolean>;
}) {
  const router = useRouter();
  const [showActivityForm, setShowActivityForm] = useState(false);

  /* A different opportunity in the same drawer starts with a closed form, so
     a half-written note never carries over to another record. */
  useEffect(() => {
    setShowActivityForm(false);
  }, [opportunity.id]);

  return (
    <div className="fixed inset-0 z-[200]">
      <div
        className="absolute inset-0 bg-black/35 backdrop-blur-[1px]"
        onClick={onClose}
      />

      <aside className="absolute right-0 top-0 flex h-full w-full max-w-[570px] flex-col bg-white shadow-2xl dark:bg-[#071929]">
        {/* Drawer Header */}
        <div className="border-b border-slate-200 dark:border-[#17304a]">
          <div className="flex items-center justify-between px-5 py-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="text-slate-600 dark:text-slate-300"
              >
                <FiX size={18} />
              </button>

              <h2 className="text-[16px] font-semibold">Lead Details</h2>
            </div>

            {/* A quotation is the next step out of an opportunity - the
                sales order follows from the quotation, not from here - and
                the new quotation opens already filled in from this deal. */}
            <button
              type="button"
              onClick={() =>
                router.push(`/sales/quotations?opportunity=${opportunity.id}`)
              }
              className="rounded-lg bg-[#233353] px-4 py-2 text-[11px] font-semibold text-white"
            >
              Create Proposal
            </button>
          </div>

          {/* Pipeline Progress - reflects the opportunity's real status */}
          <div className="grid grid-cols-6 border-t border-slate-200 dark:border-[#17304a]">
            {(() => {
              const isLost = opportunity.stage === "Dead";

              const currentIndex = DRAWER_PIPELINE.findIndex(
                (step) => step.stage === opportunity.stage,
              );

              return DRAWER_PIPELINE.map((step, index) => {
                const done = !isLost && currentIndex > -1 && index < currentIndex;
                const current = !isLost && index === currentIndex;

                /* The final cell doubles as the outcome: Closed Won
                   normally, Dead when the opportunity was lost. */
                const isOutcomeCell = index === DRAWER_PIPELINE.length - 1;
                const label = isOutcomeCell && isLost ? "Dead" : step.label;

                return (
                  <div
                    key={step.stage}
                    title={label}
                    className={`flex h-8 items-center justify-center gap-1 px-1 text-center text-[9px] ${
                      isOutcomeCell && isLost
                        ? "bg-rose-50 text-rose-600 dark:bg-rose-950/20"
                        : current
                          ? "bg-amber-50 text-amber-600 dark:bg-amber-950/20"
                          : done
                            ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20"
                            : "bg-slate-50 text-slate-400 dark:bg-[#051422]"
                    }`}
                  >
                    {done ? (
                      <FiCheckCircle size={11} className="shrink-0" />
                    ) : current || (isOutcomeCell && isLost) ? (
                      <FiClock size={11} className="shrink-0" />
                    ) : (
                      <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-slate-400" />
                    )}

                    <span className="truncate">{label}</span>
                  </div>
                );
              });
            })()}
          </div>

          {/* Jump straight to a stage. A deal rarely walks the pipeline a
              step at a time - a customer who has already seen the product
              goes to Proposal - so any stage ahead can be picked. */}
          <StageSelect
            opportunity={opportunity}
            saving={saving}
            onMove={(status, remarks) => onLogActivity({ status, remarks })}
          />
        </div>

        {/* Customer */}
        <div className="flex items-start justify-between px-6 py-5">
          <div className="flex items-center gap-4">
            <div className="flex h-14 w-14 items-center justify-center rounded-full bg-slate-200 text-sm font-bold text-slate-600 dark:bg-[#17304a] dark:text-white">
              {getInitials(opportunity.customerName)}
            </div>

            <div>
              <h3 className="text-[18px] font-semibold">
                {opportunity.customerName}
              </h3>

              <p className="text-[11px] text-slate-500">
                {opportunity.designation || "IT Director"} @{" "}
                {opportunity.company}
              </p>

              <div className="mt-1 flex flex-wrap items-center gap-3 text-[10px] text-slate-500">
                {opportunity.email && (
                  <span className="flex items-center gap-1">
                    <FiMail size={11} />
                    {opportunity.email}
                  </span>
                )}

                {opportunity.phone && (
                  <span className="flex items-center gap-1">
                    <FiPhone size={11} />
                    {opportunity.phone}
                  </span>
                )}
              </div>

              {opportunity.state && (
                <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-500">
                  <FiMapPin size={11} />
                  {opportunity.state}
                </p>
              )}
            </div>
          </div>

          {/* The three-dot menu that sat beside this is gone: Edit and Mark
              as Dead are the footer buttons, and the stage moves belong to
              the Log Activity form, which also captures why. */}
          <div className="flex items-center gap-1">
            <button
              type="button"
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 dark:border-[#17304a] dark:text-slate-300"
            >
              <FiMessageSquare size={16} />
            </button>
          </div>
        </div>

        {/* Activity */}
        <div className="flex-1 overflow-y-auto px-6 pb-8">
          <div className="mb-4 flex items-center justify-between">
            <h4 className="text-[12px] font-bold">Activity History</h4>

            <button
              type="button"
              onClick={() => setShowActivityForm((value) => !value)}
              className="text-[10px] font-medium text-slate-500 hover:text-[#233353] dark:hover:text-white"
            >
              {showActivityForm ? "Cancel" : "+ Log Activity"}
            </button>
          </div>

          {showActivityForm && (
            <LogOpportunityActivityForm
              opportunity={opportunity}
              saving={saving}
              onCancel={() => setShowActivityForm(false)}
              onSubmit={async (payload) => {
                const ok = await onLogActivity(payload);

                if (ok) {
                  setShowActivityForm(false);
                }

                return ok;
              }}
            />
          )}

          <div className="relative ml-2 border-l border-slate-200 pl-5 dark:border-[#17304a]">
            {activitiesLoading ? (
              <p className="py-4 text-[10px] font-medium text-slate-400">
                Loading activity...
              </p>
            ) : activities.length === 0 ? (
              <p className="py-4 text-[10px] text-slate-400">
                No activity recorded yet.
              </p>
            ) : (
              activities.map((activity, index) => (
                <div
                  key={activity.id || `${activity.created_at}-${index}`}
                  className="relative mb-5"
                >
                  <span
                    className={`absolute -left-[25px] top-2 h-2.5 w-2.5 rounded-full border-2 border-white dark:border-[#071929] ${
                      index === 0
                        ? "bg-[#233353]"
                        : "bg-slate-300 dark:bg-slate-600"
                    }`}
                  />

                  <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-[#17304a] dark:bg-[#0b1d2e]">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h5 className="text-[11px] font-bold">
                          {activity.action}
                        </h5>

                        {activity.description && (
                          <p className="mt-1 text-[10px] leading-5 text-slate-500">
                            {activity.description}
                          </p>
                        )}
                      </div>

                      <span className="whitespace-nowrap text-[9px] text-slate-400">
                        {formatActivityStamp(activity.created_at)}
                      </span>
                    </div>

                    <p className="mt-1.5 flex items-center gap-1 text-[9px] text-slate-400">
                      <FiCalendar size={9} />
                      {formatActivityDateTime(activity.created_at)}
                      {activity.created_by_name
                        ? ` • ${activity.created_by_name}`
                        : ""}
                    </p>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Opportunity information */}
          <div className="mt-8 grid grid-cols-2 gap-3">
            <InfoBox label="Lead ID" value={opportunity.leadId} />

            <InfoBox
              label="Deal Value"
              value={formatCurrency(opportunity.dealValue)}
            />

            <InfoBox label="Customer Type" value={opportunity.customerType} />

            <InfoBox label="Priority" value={opportunity.priority} />
          </div>
        </div>

        {/* Footer actions */}
        <div className="flex shrink-0 items-center gap-3 border-t border-slate-200 bg-white px-6 py-4 dark:border-[#17304a] dark:bg-[#071929]">
          <button
            type="button"
            onClick={onEdit}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white py-3 text-[11px] font-bold text-slate-700 transition hover:bg-slate-50 dark:border-[#17304a] dark:bg-[#0b1d2e] dark:text-slate-200 dark:hover:bg-[#0b2034]"
          >
            <FiEdit2 size={13} />
            Edit Opportunity
          </button>

          <button
            type="button"
            onClick={onMarkDead}
            disabled={saving || opportunity.stage === "Dead"}
            className="flex flex-1 items-center justify-center gap-2 rounded-lg border border-rose-200 bg-white py-3 text-[11px] font-bold text-rose-500 transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-rose-900/40 dark:bg-[#0b1d2e] dark:hover:bg-rose-950/20"
          >
            <FiX size={13} />
            Mark as Dead
          </button>
        </div>
      </aside>
    </div>
  );
}

/* ================================================================
   LOG ACTIVITY FORM
================================================================ */

/* Opens under the Activity History heading. Stage and remarks are submitted
   together so the timeline records why an opportunity moved, not just that
   it did. */
function LogOpportunityActivityForm({
  opportunity,
  saving,
  onCancel,
  onSubmit,
}: {
  opportunity: Opportunity;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (payload: LogOpportunityActivityPayload) => Promise<boolean>;
}) {
  const currentStatus = STAGE_TO_STATUS[opportunity.stage];

  const nextStatuses = OPPORTUNITY_TRANSITIONS[currentStatus] || [];

  /* Default to the step forward rather than to "no change": moving the
     opportunity on is what this form is opened for most of the time. */
  const [status, setStatus] = useState<string>(nextStatuses[0] || "");
  const [remarks, setRemarks] = useState("");

  /* Reset once the opportunity moves, so the select is never left offering a
     step that has already been taken. */
  useEffect(() => {
    setStatus((OPPORTUNITY_TRANSITIONS[currentStatus] || [])[0] || "");
    setRemarks("");
  }, [opportunity.id, currentStatus]);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    const ok = await onSubmit({
      status: status || undefined,
      remarks: remarks.trim() || undefined,
    });

    if (ok) {
      setRemarks("");
    }
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="mb-5 rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-[#17304a] dark:bg-[#0b1d2e]"
    >
      <div className="mb-3">
        <label className="mb-1.5 block text-[10px] font-semibold text-slate-600 dark:text-slate-400">
          Move Stage To
        </label>

        <div className="relative">
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="h-10 w-full appearance-none rounded-lg border border-slate-200 bg-white px-3 pr-9 text-[11px] text-slate-700 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
          >
            {/* Always available, so the form can also record a call or a note
                without moving the opportunity on. */}
            <option value="">Keep at {opportunity.stage}</option>

            {nextStatuses.map((next) => (
              <option key={next} value={next}>
                {statusToStage(next)}
              </option>
            ))}
          </select>

          <FiChevronDown
            size={13}
            className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400"
          />
        </div>

        {!nextStatuses.length && (
          <p className="mt-1.5 text-[9px] text-slate-400">
            This opportunity is {opportunity.stage} and cannot move further.
            You can still log a note against it.
          </p>
        )}
      </div>

      <div>
        <label className="mb-1.5 block text-[10px] font-semibold text-slate-600 dark:text-slate-400">
          Remarks
        </label>

        <textarea
          rows={3}
          value={remarks}
          onChange={(event) => setRemarks(event.target.value)}
          placeholder="What happened? e.g. Discussed technical specifications and requirements."
          className="w-full resize-none rounded-lg border border-slate-200 bg-white p-3 text-[11px] text-slate-800 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
        />
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="rounded-lg px-3 py-2 text-[10px] font-bold text-slate-500 hover:text-slate-800 dark:hover:text-white"
        >
          Cancel
        </button>

        <button
          type="submit"
          disabled={saving || (!status && !remarks.trim())}
          className="rounded-lg bg-[#233353] px-4 py-2 text-[10px] font-bold text-white transition hover:bg-[#18243a] disabled:cursor-not-allowed disabled:opacity-40"
        >
          {saving ? "Saving..." : "Submit"}
        </button>
      </div>
    </form>
  );
}

function InfoBox({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg border border-slate-200 p-3 dark:border-[#17304a]">
      <p className="text-[9px] text-slate-400">{label}</p>

      <p className="mt-1 text-[11px] font-semibold">{value || "-"}</p>
    </div>
  );
}

/* ================================================================
   NEW OPPORTUNITY PAGE
================================================================ */

/* ================================================================
   SELECT LEAD TO CONVERT
================================================================ */

function LeadPickerModal({
  leads,
  loading,
  onClose,
  onSelect,
}: {
  leads: Lead[];
  loading: boolean;
  onClose: () => void;
  onSelect: (lead: Lead | null) => void;
}) {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const term = query.trim().toLowerCase();

    if (!term) return leads;

    return leads.filter((lead) =>
      [
        lead.title,
        lead.contact_name,
        lead.organization_name,
        lead.email,
        String(lead.id),
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(term)),
    );
  }, [leads, query]);

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center bg-slate-900/40 p-4 backdrop-blur-sm">
      <div className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-[#17304a] dark:bg-[#071929]">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-[#17304a]">
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-white">
              Select a Lead
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
              Details carry over to the new opportunity.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-[#0b2034]"
          >
            <FiX size={16} />
          </button>
        </div>

        <div className="border-b border-slate-200 px-5 py-3 dark:border-[#17304a]">
          <div className="relative">
            <FiSearch
              size={14}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
            />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search leads"
              className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-primary dark:border-[#17304a] dark:bg-[#051422] dark:text-white"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-3">
          {loading ? (
            <p className="py-10 text-center text-xs text-slate-400">
              Loading leads...
            </p>
          ) : filtered.length === 0 ? (
            <p className="py-10 text-center text-xs text-slate-400">
              No qualified leads waiting. Mark a lead as Qualified on the
              Leads page first.
            </p>
          ) : (
            <div className="space-y-2">
              {filtered.map((lead) => (
                <button
                  key={String(lead.id)}
                  type="button"
                  onClick={() => onSelect(lead)}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-200 px-4 py-3 text-left transition hover:border-primary hover:bg-slate-50 dark:border-[#17304a] dark:hover:bg-[#0b2034]"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-slate-800 dark:text-white">
                      {lead.contact_name || lead.title}
                    </p>
                    <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      {lead.organization_name || "—"}
                      {lead.email ? ` · ${lead.email}` : ""}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-2">
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-[#0b2034] dark:text-slate-300">
                      {lead.status}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      #LD-{lead.id}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-slate-200 px-5 py-3 dark:border-[#17304a]">
          <button
            type="button"
            onClick={() => onSelect(null)}
            className="text-[11px] font-semibold text-slate-500 underline hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
          >
            Continue without a lead
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 px-4 py-2 text-[11px] font-semibold text-slate-600 hover:bg-slate-50 dark:border-[#17304a] dark:text-slate-300 dark:hover:bg-[#0b2034]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}

function NewOpportunityPage({
  lead,
  opportunity,
  onClose,
  onSubmit,
}: {
  /** When present, the form opens prefilled from this lead and saving it
      converts the lead rather than creating a standalone opportunity. */
  lead?: Lead | null;
  /** When present, the form opens as Edit Opportunity, prefilled from the
      record. Editing used to open a four-field modal, which could not reach
      the address, compliance, sourcing or product lines at all. */
  opportunity?: Opportunity | null;
  onClose: () => void;
  onSubmit: (payload: Record<string, any>) => Promise<void>;
}) {
  const isEditing = Boolean(opportunity);
  const { addToast } = useUIStore();

  /* The opportunity record and the lead carry the same field names, so one
     seed serves both; the record wins when editing an existing row. */
  const seed: Record<string, any> = opportunity?.raw || lead || {};

  const [customerType, setCustomerType] = useState<CustomerType>(
    normalizeCustomerType(seed.customer_type_name),
  );

  /* Which price list this deal is being shaped against. An End Customer
     is quoted ECP; everybody else is bought through at the fixed DTP, so
     the lines take that rate from the moment the deal is opened rather
     than being repriced when it becomes a proposal. */
  const priceBasis = priceBasisFor(customerType);

  const [organizationName, setOrganizationName] = useState(
    seed.organization_name || "",
  );

  /* Said under the website field once the form has been submitted; it
     clears as soon as the field is touched again. */
  const [websiteFieldError, setWebsiteFieldError] = useState("");

  const [organizationWebsite, setOrganizationWebsite] = useState(
    seed.website || "",
  );

  const [officeAddress, setOfficeAddress] = useState(seed.office_address || "");

  const [city, setCity] = useState(seed.city || "");

  const [state, setState] = useState(seed.state_name || "");

  const [pinCode, setPinCode] = useState(seed.zip_code || "");

  const [country, setCountry] = useState(seed.country || "India");

  const [shippingAddress, setShippingAddress] = useState(
    seed.shipping_address || "",
  );
  const [shippingCity, setShippingCity] = useState(seed.shipping_city || "");
  const [shippingState, setShippingState] = useState(seed.shipping_state || "");
  const [shippingPinCode, setShippingPinCode] = useState(
    seed.shipping_zip_code || "",
  );
  const [shippingCountry, setShippingCountry] = useState(
    seed.shipping_country || "India",
  );
  const [sameAsBilling, setSameAsBilling] = useState(false);

  /* Names the opportunity itself. Defaults to the organisation name so the
     opportunity is named after the client. */
  const [opportunityName, setOpportunityName] = useState(() => {
    if (opportunity) return seed.title || "";
    const org = seed.organization_name || seed.company;
    if (org) return org;
    if (seed.title && seed.title.includes("(") && seed.title.endsWith(")")) {
      const match = seed.title.match(/\((.*?)\)$/);
      if (match && match[1]) return match[1].trim();
    }
    return seed.title || "";
  });

  const [opportunityNameError, setOpportunityNameError] = useState("");

  const [gstNumber, setGstNumber] = useState(seed.gst_number || "");

  const [panNumber, setPanNumber] = useState(seed.pan_number || "");

  const [coiNumber, setCoiNumber] = useState(seed.coi_number || "");

  const [contactName, setContactName] = useState(seed.contact_name || "");

  const [designation, setDesignation] = useState(seed.designation || "");

  const [mobileNumber, setMobileNumber] = useState(seed.mobile_number || "");

  const [email, setEmail] = useState(seed.email || "");

  const [priority, setPriority] = useState<Priority>(
    normalizePriority(seed.priority),
  );

  /* The date input needs YYYY-MM-DD; the API sends a full ISO timestamp. */
  const [expectedClosingDate, setExpectedClosingDate] = useState(
    seed.expected_closing_date
      ? String(seed.expected_closing_date).slice(0, 10)
      : "",
  );

  const [remarks, setRemarks] = useState(
    seed.remarks || seed.requirements || "",
  );

  const [purchaseTimeline, setPurchaseTimeline] = useState(
    seed.purchase_timeline || "",
  );

  /* Kept as text so the field can be cleared; parsed on submit. */
  const [totalEstValue, setTotalEstValue] = useState(
    seed.deal_value ? String(seed.deal_value) : "",
  );

  /* Carried over from the lead rather than defaulting to Marketing, which
     misreported the source of every lead that came in another way. */
  const [leadSource] = useState(
    seed.lead_source || seed.lead_source_name || "",
  );

  /* Holds the user id, not a display name: the previous single hardcoded
     "Sales Team" option could never map to a real user. */
  const [assignedTo] = useState(seed.assigned_to_id || "");

  /* The GST, PAN and COI documents (PDF, Word, Excel or an image such as
     a JPEG), stored as files and kept on the opportunity. A converted
     lead's documents come across with it. */
  const [attachments, setAttachments] = useState<StoredAttachment[]>(() =>
    asAttachments(seed.attachments),
  );
  /* The document fields ("gst", "pan", "coi") with an upload in flight. */
  const [uploadingDocs, setUploadingDocs] = useState<string[]>([]);

  /** Upload the document for one field. It shows in that field's own
      slot, and choosing another replaces it. */
  const addAttachment = async (
    doc: string,
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    if (file.size > MAX_ATTACHMENT_BYTES) {
      addToast(`${file.name}: File size must be 10MB or less.`, "warning");
      return;
    }

    setUploadingDocs((current) => [...current, doc]);
    try {
      const stored = await uploadAttachments([file], (failed, reason) =>
        addToast(`${failed.name}: ${reason}`, "warning"),
      );
      if (stored.length) {
        setAttachments((current) => [
          ...current.filter((item) => item.doc !== doc),
          { ...stored[0], doc },
        ]);
      }
    } finally {
      setUploadingDocs((current) => current.filter((item) => item !== doc));
    }
  };

  const documentProps = (doc: string) => ({
    file: attachments.find((item) => item.doc === doc),
    uploading: uploadingDocs.includes(doc),
    onFile: (event: React.ChangeEvent<HTMLInputElement>) => addAttachment(doc, event),
    onRemove: () =>
      setAttachments((current) => current.filter((item) => item.doc !== doc)),
  });


  /* Line items chosen through Add Product, replacing the old fixed
     checkbox list which could not carry a model, SKU, price or tax. */
  const [rawLineItems, setLineItems] = useState<OpportunityLineItem[]>(() =>
    (seed.product_items || []).map((item: any, index: number) => ({
      key: `${item.sku || item.product || "line"}-${index}`,
      productId: String(item.product_id ?? item.sku ?? index),
      product: item.product || "",
      model: item.model || "",
      sku: item.sku || "",
      hsn: item.hsn || item.hsn_code || "",
      quantity: Number(item.quantity) || 1,
      unitPrice: Number(item.unit_price ?? item.unitPrice) || 0,
      discount: Number(item.discount) || 0,
      tax: Number(item.tax) || 0,
      /* The term it was saved quoting; empty falls back to standard. */
      warrantyTerm: item.warranty_term || "",
      listPrice: Number(item.list_price) || Number(item.unit_price ?? item.unitPrice) || 0,
      markedUp: Boolean(item.marked_up),
      ai: Boolean(item.ai),
    })),
  );
  /* What the table shows, totals and saves: each warranty line's quantity
     follows the products on its term, so it is never typed. */
  const lineItems = useMemo(
    () => alignAiLine(alignWarrantyLines(rawLineItems, (item) => item.sku), (item) => item.sku),
    [rawLineItems],
  );

  /* Offered against each line. Only the choice travels with the document;
     what the cover costs is settled on the server against Masters. */
  const { terms: warrantyTerms, standard: defaultWarrantyTerm } =
    useWarrantyTerms();

  /* Row whose cells are currently editable. */
  const [editingLineKey, setEditingLineKey] = useState<string | null>(null);

  const productsRef = useRef<HTMLDivElement | null>(null);

  /* Clicking away from the table closes the open row, so a filled-in line
     goes back to its read-only form instead of staying in edit mode. */
  useEffect(() => {
    if (!editingLineKey) return;

    function handleOutside(event: MouseEvent) {
      if (!productsRef.current?.contains(event.target as Node)) {
        setEditingLineKey(null);
      }
    }

    function handleKey(event: KeyboardEvent) {
      if (event.key === "Enter" || event.key === "Escape") {
        setEditingLineKey(null);
      }
    }

    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleKey);

    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleKey);
    };
  }, [editingLineKey]);

  const [showProductModal, setShowProductModal] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [productCategory, setProductCategory] = useState("All");
  const [rawPicked, setPickedProducts] = useState<OpportunityLineItem[]>([]);
  /* The picker's choices, counted with the lines already on the
     opportunity: a panel already on 4 Years is covered by a 4 Years
     Warranty picked now. */
  const pickedProducts = useMemo(
    () =>
      alignAiLine(
        alignWarrantyLines(rawPicked, (item) => item.sku, lineItems),
        (item) => item.sku,
        lineItems,
      ),
    [rawPicked, lineItems],
  );
  /* The AI price per panel from Masters; the AI line starts at it. */
  const aiRate = useAiRate();
  const warrantyCover = useMemo(
    () => unitsOnTerm([...lineItems, ...pickedProducts], (item) => item.sku),
    [lineItems, pickedProducts],
  );

  const catalog = useInventoryCatalog(showProductModal);

  const [submitting, setSubmitting] = useState(false);

  /* Mirrors compute_product_totals in app/services/opportunity_service.py
     so the table shows live figures while editing. The backend recomputes
     on save and its values are what get stored. */
  const productTotals = lineItems.reduce(
    (acc, item) => {
      const line = item.quantity * item.unitPrice;
      const discount = (line * (item.discount || 0)) / 100;
      const taxable = line - discount;

      acc.subtotal += line;
      acc.discount += discount;
      acc.tax += (taxable * (item.tax || 0)) / 100;

      return acc;
    },
    { subtotal: 0, discount: 0, tax: 0 },
  );

  const productsTotal =
    productTotals.subtotal - productTotals.discount + productTotals.tax;

  /* The estimate follows the Total Amount. Adding a line, changing a
     quantity or a discount restates it, so the two figures cannot drift
     apart the way they did when it was typed by hand and then forgotten.

     The first render is skipped: opening a saved opportunity shows the
     value it was saved with rather than quietly restating it from lines
     that may since have been repriced. Only an edit moves it.

     It stays editable afterwards, because a deal with no lines yet still
     needs a ballpark figure - clearing the table empties the field rather
     than forcing a zero over what was typed. */
  const lastProductsTotal = useRef(productsTotal);

  useEffect(() => {
    if (lastProductsTotal.current === productsTotal) return;

    lastProductsTotal.current = productsTotal;

    setTotalEstValue(productsTotal ? String(Math.round(productsTotal)) : "");
  }, [productsTotal]);

  const filteredProducts = catalog.products.filter((product) => {
    if (productCategory !== "All" && product.category !== productCategory) {
      return false;
    }

    const term = productSearch.trim().toLowerCase();

    if (!term) return true;

    return (
      product.name.toLowerCase().includes(term) ||
      productSku(product.id).toLowerCase().includes(term)
    );
  });

  const togglePicked = (product: CatalogProduct) => {
    if (isAiLine(product.id)) {
      setPickedProducts((current) => removeAiLine(current, (item) => item.sku));
      return;
    }

    setPickedProducts((current) => {
      if (current.some((item) => item.productId === product.id)) {
        return current.filter((item) => item.productId !== product.id);
      }

      return [
        ...current,
        {
          key: `${product.id}-${Date.now()}-${current.length}`,
          productId: product.id,
          product: product.category,
          model: product.name,
          sku: productSku(product.id),
          hsn: product.hsn || "",
          quantity: 1,
          /* The rate that matches who is buying, so an opportunity and
             the proposal raised off it never disagree on the price. */
          unitPrice: rateFor(product, priceBasis),
          listPrice: rateFor(product, priceBasis),
          markedUp: false,
          discount: 0,
          tax: 18,
          /* The standard term, which is included in the price. A
             warranty sold as its own line carries none. */
          warrantyTerm: product.service ? "" : defaultWarrantyTerm,
        },
      ];
    });
  };

  const updatePicked = (key: string, patch: Partial<OpportunityLineItem>) =>
    setPickedProducts((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );

  /** AI on or off for a picked panel; the first panel on AI adds the AI
      line, unless the opportunity already carries one. */
  const setPickedAi = (sku: string, ai: boolean) =>
    setPickedProducts((current) =>
      setLineAi(
        current,
        (item) => item.sku,
        sku,
        ai,
        () => ({
          key: `${AI_SKU}-${Date.now()}`,
          productId: AI_SKU,
          product: "AI",
          model: "AI",
          sku: AI_SKU,
          hsn: "",
          quantity: 1,
          unitPrice: aiRate,
          listPrice: aiRate,
          markedUp: false,
          discount: 0,
          tax: 18,
          warrantyTerm: "",
        }),
        lineItems,
      ),
    );

  const confirmProducts = () => {
    if (!pickedProducts.length) return;

    const problems = warrantyLineProblems(
      [...lineItems, ...pickedProducts],
      (item) => item.sku,
    );
    if (problems.length) {
      addToast(problems[0], "error");
      return;
    }

    setLineItems((current) => [...current, ...pickedProducts]);
    setPickedProducts([]);
    setShowProductModal(false);
  };

  const updateLineItem = (key: string, patch: Partial<OpportunityLineItem>) =>
    setLineItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );

  const removeLineItem = (key: string) =>
    setLineItems((current) =>
      isAiLine(current.find((item) => item.key === key)?.sku)
        ? removeAiLine(current, (item) => item.sku)
        : current.filter((item) => item.key !== key),
    );

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();

    /* The name has to be given, and has to say something the organisation
       does not. The list prints the deal over the company it belongs to,
       and two identical lines tell a reader nothing - which is what came
       of accepting the organisation's own name here. */
    const name = opportunityName.trim();
    const organisation = organizationName.trim();

    if (!name) {
      setOpportunityNameError("Give this opportunity a name.");
      return;
    }

    if (name.toLowerCase() === organisation.toLowerCase()) {
      setOpportunityNameError(
        `"${organisation}" is the organisation. Name the deal itself — what they are buying, or the project it is for.`,
      );
      return;
    }

    setOpportunityNameError("");

    /* A warranty line has to go with products on its term. */
    const warrantyProblems = warrantyLineProblems(lineItems, (item) => item.sku);
    if (warrantyProblems.length) {
      addToast(warrantyProblems[0], "error");
      return;
    }

    /* The website is optional - plenty of schools have none - but what is
       typed is still checked, so "zdxfcgv" is not saved as a company's
       web address. The browser's own check only runs on fields it knows
       are URLs, and this one takes acme.com without a scheme. */
    const websiteProblem = websiteError(organizationWebsite, {
      field: "Organization website",
    });

    setWebsiteFieldError(websiteProblem || "");

    if (websiteProblem) return;

    /* Every field the form stars, and the shape of every number typed.
       The browser's own check catches an empty field; one holding only
       spaces got past it and made Save do nothing, with no word of why.
       Now the first problem is said, with how many more there are. */
    const missing = [
      [organizationName, "Organization name"],
      [contactName, "Full name"],
      [designation, "Designation"],
    ]
      .filter(([value]) => !String(value).trim())
      .map(([, field]) => `${field} is required.`);

    const problems = [
      ...missing,
      mobileError(mobileNumber, { required: true }),
      emailError(email, { required: true }),
      ...organisationErrors({ gst: gstNumber, pan: panNumber }),
      ...addressErrors(
        { street: officeAddress, country, state, city, pin: pinCode },
        { label: "Billing address", required: true },
      ),
      ...(sameAsBilling
        ? []
        : addressErrors(
            {
              street: shippingAddress,
              country: shippingCountry,
              state: shippingState,
              city: shippingCity,
              pin: shippingPinCode,
            },
            { label: "Shipping address", required: true },
          )),
    ].filter((problem): problem is string => Boolean(problem));

    if (problems.length) {
      addToast(summariseProblems(problems), "warning");
      return;
    }

    setSubmitting(true);

    try {
      await onSubmit({
        leadId: lead?.id,

        shippingAddress: sameAsBilling ? officeAddress : shippingAddress,
        shippingCity: sameAsBilling ? city : shippingCity,
        shippingState: sameAsBilling ? state : shippingState,
        shippingPinCode: sameAsBilling ? pinCode : shippingPinCode,
        shippingCountry: sameAsBilling ? country : shippingCountry,

        customerType,
        organizationName,
        organizationWebsite,
        officeAddress,
        city,
        state,
        pinCode,
        country,
        gstNumber,
        panNumber,
        coiNumber,
        attachments,
        contactName,
        designation,
        mobileNumber,
        email,
        priority,
        expectedClosingDate,
        purchaseTimeline,
        leadSource,
        assignedTo,
        ownerId: assignedTo,
        remarks,
        opportunityName,
        /* Left blank, the estimate is what the lines already add up to.
           Defaulting to 0 instead meant an opportunity worth lakhs counted
           as nothing towards Pipeline Value. */
        dealValue: totalEstValue.trim()
          ? totalEstValue
          : String(
              Math.round(
                productTotals.subtotal -
                  productTotals.discount +
                  productTotals.tax,
              ),
            ),
        lineItems,
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-full pb-8">
      {/* =========================================================
          PAGE HEADER
      ========================================================= */}

      <FormPageHeader
        title={isEditing ? "Edit Opportunity" : "New Opportunity"}
        parentLabel="Opportunity"
        currentLabel={isEditing ? "Edit" : "New"}
        actions={
          <>
            <CancelButton onClick={onClose} />

            <DraftButton disabled={submitting} onClick={onClose} />

            <SubmitButton formId="new-opportunity-form" disabled={submitting}>
              {submitting
                ? isEditing
                  ? "Saving..."
                  : "Creating..."
                : isEditing
                  ? "Save Opportunity"
                  : "Create Opportunity"}
            </SubmitButton>
          </>
        }
      />

      {/* =========================================================
          FORM
      ========================================================= */}

      <form
        id="new-opportunity-form"
        onSubmit={handleSubmit}
        className="flex min-h-[calc(100vh-138px)] flex-col"
      >
        {/* =======================================================
            CONTENT
        ======================================================= */}

        <div className="flex-1 overflow-y-auto">
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_372px]">
            {/* ===================================================
                LEFT COLUMN
            =================================================== */}

            <FormCard>
              {/* =================================================
                  CUSTOMER INFORMATION
              ================================================= */}

              <FormSectionBlock
                first
                icon={<FiInfo size={17} />}
                title="Opportunity Information"
              >
                <div className="mb-4 flex items-center gap-3">
                  <span className="text-[10px] text-slate-500 dark:text-slate-400">
                    Lead ID:
                  </span>

                  <span className="text-[11px] font-bold text-slate-800 dark:text-white">
                    {lead?.id ? `#LD-${lead.id}` : "Not from a lead"}
                  </span>
                </div>

                <FormInput
                  label="Opportunity Name *"
                  value={opportunityName}
                  onChange={(value) => {
                    setOpportunityName(value);
                    if (opportunityNameError) setOpportunityNameError("");
                  }}
                  placeholder="e.g. Interactive Panel Setup, Campus Wi-Fi Refresh"
                  error={opportunityNameError}
                  hint="What the deal is for — not the organisation's name, which the list already shows underneath."
                />
              </FormSectionBlock>

              <FormSectionBlock
                icon={<FiUser size={17} />}
                title="Organization Details"
              >
                <div className="space-y-4">
                  <FormSelect
                    label="Customer Type *"
                    value={customerType}
                    options={CUSTOMER_TYPES}
                    onChange={(value) => setCustomerType(value as CustomerType)}
                  />

                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <FormInput
                      label="Organization Name *"
                      value={organizationName}
                      onChange={setOrganizationName}
                      placeholder="Acme Solutions Pvt. Ltd."
                    />

                    <FormInput
                      label="Organization Website"
                      value={organizationWebsite}
                      error={websiteFieldError}
                      onChange={(value) => {
                        setOrganizationWebsite(value);

                        if (websiteFieldError) setWebsiteFieldError("");
                      }}
                      placeholder="www.acmesolutions.example"
                    />
                  </div>
                </div>
              </FormSectionBlock>

              {/* =================================================
                  ORGANIZATION DETAILS
              ================================================= */}

              <FormSectionBlock
                icon={<FiMapPin size={17} />}
                title="Location Information"
              >
                <div className="space-y-4">
                  <BillingShippingHeader
                    sameAsBilling={sameAsBilling}
                    onToggle={(value: boolean) => {
                      setSameAsBilling(value);

                      if (value) {
                        setShippingAddress(officeAddress);
                        setShippingCity(city);
                        setShippingState(state);
                        setShippingPinCode(pinCode);
                        setShippingCountry(country);
                      }
                    }}
                  />

                  <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormInput
                          label="Street Address *"
                          value={officeAddress}
                          onChange={setOfficeAddress}
                          placeholder="Street Address, Building, Suite"
                        />

                        <FormInput
                          label="State / Province *"
                          value={state}
                          onChange={setState}
                          placeholder="State"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <FormInput
                          label="City *"
                          value={city}
                          onChange={setCity}
                          placeholder="Type or select"
                        />

                        <FormInput
                          label="Country *"
                          value={country}
                          onChange={setCountry}
                          placeholder="India"
                        />

                        <FormInput
                          label="PIN / ZIP Code *"
                          value={pinCode}
                          onChange={(value) => setPinCode(capPinFor(country, value))}
                          placeholder="Pin Code"
                        />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <FormInput
                          label="Street Address *"
                          value={shippingAddress}
                          onChange={setShippingAddress}
                          placeholder="Street Address, Building, Suite"
                        />

                        <FormInput
                          label="State / Province *"
                          value={shippingState}
                          onChange={setShippingState}
                          placeholder="State"
                        />
                      </div>

                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <FormInput
                          label="City *"
                          value={shippingCity}
                          onChange={setShippingCity}
                          placeholder="Type or select"
                        />

                        <FormInput
                          label="Country *"
                          value={shippingCountry}
                          onChange={setShippingCountry}
                          placeholder="India"
                        />

                        <FormInput
                          label="PIN / ZIP Code *"
                          value={shippingPinCode}
                          onChange={(value) =>
                            setShippingPinCode(capPinFor(shippingCountry, value))
                          }
                          placeholder="Pin Code"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </FormSectionBlock>

              {/* =================================================
                  REGISTRATION & COMPLIANCE
              ================================================= */}

              <FormSectionBlock
                icon={<FiCheckCircle size={17} />}
                title="Registration & Compliance"
              >
                <div className="space-y-3">
                  <DocumentInput
                    label="GST Number"
                    value={gstNumber}
                    onChange={(value) => setGstNumber(capCode(value, 15))}
                    placeholder="Enter GSTIN"
                    {...documentProps("gst")}
                  />

                  <DocumentInput
                    label="PAN Number"
                    value={panNumber}
                    onChange={(value) => setPanNumber(capCode(value, 10))}
                    placeholder="Enter PAN"
                    {...documentProps("pan")}
                  />

                  <DocumentInput
                    label="COI (Certificate of Incorporation)"
                    value={coiNumber}
                    onChange={setCoiNumber}
                    placeholder="COI Number"
                    {...documentProps("coi")}
                  />
                </div>

                {/* Each field's document shows in its own slot above.
                    Files with no field - a lead's older documents - are
                    listed here so they can be opened or removed. */}
                {attachments.some((item) => !item.doc) && (
                  <div className="mt-4">
                    <p className="mb-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                      Uploaded Documents
                    </p>

                    <AttachmentList
                      files={attachments.filter((item) => !item.doc)}
                      onRemove={(index) => {
                        const gone = attachments.filter((item) => !item.doc)[index];
                        setAttachments((current) => current.filter((item) => item !== gone));
                      }}
                    />
                  </div>
                )}
              </FormSectionBlock>

              {/* =================================================
                  PRIMARY CONTACT
              ================================================= */}

              <FormSectionBlock icon={<FiUser size={17} />} title="Primary Contact">
                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  <FormInput
                    label="Full Name *"
                    value={contactName}
                    onChange={setContactName}
                    placeholder="Arjun Mehta"
                  />

                  <FormInput
                    label="Designation *"
                    value={designation}
                    onChange={setDesignation}
                    placeholder="Procurement Manager"
                  />

                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium text-slate-500">
                      Mobile Number *
                    </label>

                    <div className="grid grid-cols-[74px_1fr] gap-2">
                      <div className="flex h-10 items-center justify-center rounded-lg border border-slate-200 bg-white text-[10px] text-slate-700 dark:border-[#17304a] dark:bg-[#071929] dark:text-white">
                        🇮🇳 +91
                      </div>

                      <input
                        type="tel"
                        value={mobileNumber}
                        inputMode="numeric"
                        onChange={(event) =>
                          setMobileNumber(capMobile(event.target.value))
                        }
                        placeholder="9876543210"
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[10px] outline-none placeholder:text-slate-400 focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
                      />
                    </div>
                  </div>

                  <FormInput
                    label="Email Address *"
                    value={email}
                    onChange={setEmail}
                    placeholder="arjun.mehta@acmesolutions.example"
                    type="email"
                  />
                </div>
              </FormSectionBlock>

              {/* =================================================
                  PRODUCTS & ORDER ITEMS
              ================================================= */}

              {/* Unlike the other sections this one has no heading rule:
                  the title and Add Product share a single row. */}
              <section className="mt-8">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <span className="text-[#474747] dark:text-slate-400">
                      <ProductItemsIcon size={17} />
                    </span>

                    <h3 className="text-[15px] font-semibold text-slate-800 dark:text-white">
                      Products &amp; Order Items
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setPickedProducts([]);
                      setProductSearch("");
                      setProductCategory("All");
                      setShowProductModal(true);
                    }}
                    className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#233353] px-4 text-xs font-semibold text-white transition hover:bg-[#18243a]"
                  >
                    <FiPlus size={13} />
                    Add Product
                  </button>
                </div>

                <div
                  ref={productsRef}
                  className="overflow-x-auto rounded-lg border border-slate-200 dark:border-[#17304a]"
                >
                  {/* A floor under the column widths, and the wrapper
                      scrolls below it. The design draws this table at
                      desktop width, where ten columns fit the panel; on a
                      laptop, or at 150% zoom, the same shares are narrower
                      than their contents - the warranty select ran over the
                      unit price beside it, and the headings ran into each
                      other. Scrolling sideways is the honest trade there,
                      and above this width nothing changes. */}
                  <table className="w-full min-w-[720px] table-fixed">
                    {/* Shared out explicitly rather than left to the browser.
                        Fixed layout gives the first row's cells the say, which
                        handed Product 293px and squeezed Unit Price to 44 -
                        its input then overflowed and the panel grew a
                        scrollbar the design does not have. */}
                    {/* One col per column. The shares come to 97 rather
                        than 100: the delete column is a fixed 44px, and
                        counting the rest to a full 100 beside it meant
                        every column was quietly squeezed to make room. */}
                    <colgroup>
                      <col className="w-[18%]" />
                      <col className="w-[14%]" />
                      <col className="w-[9%]" />
                      <col className="w-[6%]" />
                      <col className="w-[9%]" />
                      <col className="w-[7%]" />
                      {/* Holds a select, so it gets the widest share of
                          the narrow columns. */}
                      <col className="w-[13%]" />
                      <col className="w-[10%]" />
                      <col className="w-[11%]" />
                      <col className="w-[44px]" />
                    </colgroup>

                    <thead className="border-b border-slate-200 dark:border-[#17304a]">
                      <tr>
                        {/* wrap: this table is laid out in shares of the
                            panel and cannot scroll sideways, so a label
                            too long for its share has to break rather
                            than run into the one beside it. */}
                        <Th wrap className="px-2">Product</Th>
                        <Th wrap className="px-2">Model / Variant</Th>
                        <Th wrap className="px-2">HSN / SAC</Th>
                        <Th wrap className="px-2">Qty</Th>
                        <Th wrap className="px-2">Discount</Th>
                        <Th wrap className="px-2">Tax</Th>
                        <Th wrap className="px-2">Warranty</Th>
                        <Th wrap className="px-2">Unit Price</Th>
                        <Th wrap className="px-2">Selling Price</Th>
                        <Th />
                      </tr>
                    </thead>

                    <tbody className="divide-y divide-slate-100 dark:divide-[#0d2336]">
                      {lineItems.length === 0 && (
                        <tr>
                          <td
                            colSpan={10}
                            className="px-3 py-8 text-center text-[11px] text-slate-400"
                          >
                            No products added yet. Use Add Product to build the
                            opportunity.
                          </td>
                        </tr>
                      )}

                      {lineItems.map((item) => {
                        const editing = editingLineKey === item.key;

                        /* Clicking a row puts its cells into edit mode; the
                           design has no pencil, only the delete icon. */
                        return (
                          <tr
                            key={item.key}
                            onClick={() => setEditingLineKey(item.key)}
                            className={`cursor-pointer ${
                              editing
                                ? "bg-slate-50 dark:bg-[#071929]"
                                : "hover:bg-slate-50/60 dark:hover:bg-[#071929]/50"
                            }`}
                          >
                            <td className="px-2 py-2.5">
                              <p className="text-[11px] font-bold text-slate-900 dark:text-white">
                                {item.product}
                              </p>

                              <p className="mt-0.5 text-[9px] text-slate-400">
                                SKU: {item.sku}
                              </p>
                            </td>

                            {/* The model is the product picked, or the
                                warranty term: it comes from the catalogue
                                and Masters, so it is not typed over here. */}
                            <td className="px-2 py-2.5">
                              <span className="text-[10px] text-slate-600 dark:text-slate-300">
                                {item.model}
                              </span>
                            </td>

                            {/* Set here so it carries to the proposal and the
                                order rather than being typed again on each. */}
                            {/* The classification the product is filed
                                under, and the seller answers for it on a
                                tax document. Changed on the Product List,
                                where it changes everywhere at once. */}
                            <td className="px-2 py-2.5">
                              {(
                                <span className="font-mono text-[10px] text-slate-600 dark:text-slate-300">
                                  {item.hsn || "—"}
                                </span>
                              )}
                            </td>

                            <td className="px-2 py-2.5">
                              {/* A warranty line's quantity follows the
                                  products on its term, so it has no stepper. */}
                              {editing && !isWarrantyLine(item.sku) && !isAiLine(item.sku) ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    aria-label="Decrease quantity"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      updateLineItem(item.key, {
                                        quantity: Math.max(1, item.quantity - 1),
                                      });
                                    }}
                                    className={LINE_STEPPER}
                                  >
                                    <FiMinus size={10} />
                                  </button>

                                  <span className="w-5 text-center text-[10px] font-semibold">
                                    {item.quantity}
                                  </span>

                                  <button
                                    type="button"
                                    aria-label="Increase quantity"
                                    onClick={(event) => {
                                      event.stopPropagation();
                                      updateLineItem(item.key, {
                                        quantity: item.quantity + 1,
                                      });
                                    }}
                                    className={LINE_STEPPER}
                                  >
                                    <FiPlus size={10} />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[10px] text-slate-600 dark:text-slate-300">
                                  {item.quantity}
                                </span>
                              )}
                            </td>

                            <td className="px-2 py-2.5">
                              {/* Sold above the list price: no discount. */}
                              {item.markedUp ? (
                                <span className="text-[10px] text-slate-400" title="Sold above the list price - no discount">—</span>
                              ) : editing ? (
                                <div className="flex items-center gap-1">
                                  <LineNumberInput
                                    ariaLabel={`Discount for ${item.model}`}
                                    value={formatPercent(item.discount)}
                                    onChange={(next) =>
                                      updateLineItem(item.key, {
                                        discount: next,
                                      })
                                    }
                                  />
                                  <span className="text-[10px] text-slate-500">
                                    %
                                  </span>
                                </div>
                              ) : (
                                <span className="text-[10px] text-slate-600 dark:text-slate-300">
                                  {formatPercent(item.discount)} %
                                </span>
                              )}
                            </td>

                            <td className="px-2 py-2.5">
                              {editing ? (
                                <div className="flex items-center gap-1">
                                  <LineNumberInput
                                    ariaLabel={`Tax for ${item.model}`}
                                    value={item.tax}
                                    onChange={(next) =>
                                      updateLineItem(item.key, { tax: next })
                                    }
                                  />
                                  <span className="text-[10px] text-slate-500">
                                    %
                                  </span>
                                </div>
                              ) : (
                                <span className="text-[10px] text-slate-600 dark:text-slate-300">
                                  {item.tax} %
                                </span>
                              )}
                            </td>

                            {/* The cover quoted, and nothing about what it
                                costs: that is held against the product and
                                applied on the server, so it cannot be
                                retyped here. */}
                            <td className="px-2 py-2.5">
                              {(isWarrantyLine(item.sku) || isAiLine(item.sku)) && (
                                <span className="text-[10px] text-slate-400">—</span>
                              )}
                              <select
                                hidden={isWarrantyLine(item.sku) || isAiLine(item.sku)}
                                value={item.warrantyTerm}
                                aria-label={`Warranty for ${item.model}`}
                                onChange={(event) =>
                                  updateLineItem(item.key, {
                                    warrantyTerm: event.target.value,
                                  })
                                }
                                className="h-8 w-full min-w-0 rounded-md border border-slate-200 bg-white px-1.5 text-[10px] text-slate-700 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
                              >
                                {warrantyTerms.length === 0 && (
                                  <option value="">Standard</option>
                                )}

                                {warrantyTerms.map((term) => (
                                  <option key={term.id} value={term.name}>
                                    {term.name}
                                  </option>
                                ))}
                              </select>
                            </td>

                            {/* Seeded from the catalogue by Add Product, then
                                the salesperson's to change: a negotiated price
                                is the whole point of the line, and the totals
                                below follow whatever it is set to. */}
                            {/* The price list decides the price, and which
                                list follows from the customer type. The
                                discount is the negotiating lever, and it is
                                the one the approval chain sees — a rate
                                typed over the top went past both. */}
                            <td className="px-2 py-2.5">
                              <span className="text-[10px] text-slate-600 dark:text-slate-300">
                                {item.unitPrice.toLocaleString("en-IN")}
                              </span>
                            </td>

                            {/* What the line actually sells at. Typing here
                                moves the discount rather than the price list,
                                so the approval chain still sees the lever it
                                is meant to see. */}
                            <td className="px-2 py-2.5">
                              <LineSellingPriceInput
                                unitPrice={item.unitPrice}
                                discount={item.discount}
                                listPrice={item.listPrice}
                                ariaLabel={`Selling price for ${item.model}`}
                                onPrice={(price) => updateLineItem(item.key, price)}
                              />
                            </td>

                            <td className="px-3 py-2.5 text-right">
                              <button
                                type="button"
                                aria-label={`Remove ${item.model}`}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  removeLineItem(item.key);
                                }}
                                className={`rounded p-1 text-rose-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/20 ${
                                  editing ? "bg-rose-50 dark:bg-rose-950/20" : ""
                                }`}
                              >
                                <FiTrash2 size={12} />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>

                    <tfoot>
                      <tr className="border-t border-slate-200 dark:border-[#17304a]">
                        <td
                          colSpan={5}
                          className="px-3 py-2.5 text-[11px] text-slate-600 dark:text-slate-300"
                        >
                          Total Amount
                        </td>

                        <td
                          colSpan={2}
                          className="px-3 py-2.5 text-right text-[11px] font-bold text-slate-900 dark:text-white"
                          title={
                            `Subtotal ${formatRupees(productTotals.subtotal)}` +
                            ` − discount ${formatRupees(productTotals.discount)}` +
                            ` + tax ${formatRupees(productTotals.tax)}`
                          }
                        >
                          {formatRupees(productsTotal)}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>

                {/* Restated from the Total Amount above whenever the lines
                    change, but still editable: the figure quoted to a client
                    is a commercial decision, and a deal at Qualification
                    often has an estimate before it has any products. */}
                <div className="mt-3">
                  <FormInput
                    label="Total Est. Value *"
                    value={totalEstValue}
                    onChange={setTotalEstValue}
                    placeholder="₹ 0.00"
                    type="number"
                    hint={
                      lineItems.length
                        ? `Taken from the Total Amount above (${formatRupees(
                            productsTotal,
                          )}). Change it if the deal is worth something else.`
                        : "Add products above and this follows their total."
                    }
                  />
                </div>

                <div className="mt-3">
                  <FormSelect
                    label="Purchase Timeline *"
                    value={purchaseTimeline}
                    options={PURCHASE_TIMELINES}
                    onChange={setPurchaseTimeline}
                  />
                </div>
              </section>
            </FormCard>

            {/* ===================================================
                RIGHT COLUMN
            =================================================== */}

            <FormCard className="h-fit">
              {/* =================================================
                  SALES INFORMATION

                  `first` matters: without it the section picks up mt-8 and
                  this card's heading sits 32px below the one opposite it.
              ================================================= */}

              <FormSectionBlock
                first
                icon={<FiUser size={17} />}
                title="Sales Information"
              >
                <div className="space-y-3">
                  {/* Lead Source and Assigned To were asked for again here
                      having already been answered on the lead. They are
                      carried over rather than re-picked - the state is
                      still seeded from the lead and still sent - so the
                      two cannot disagree about where the deal came from
                      or whose it is. */}

                  {/* Priority */}
                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium text-slate-500">
                      Priority
                    </label>

                    <div className="flex gap-2">
                      {(["High", "Medium", "Low"] as Priority[]).map((item) => {
                        const isSelected = priority === item;

                        return (
                          <button
                            type="button"
                            key={item}
                            onClick={() => setPriority(item)}
                            className={`rounded-md px-3 py-1.5 text-[10px] font-semibold transition ${
                              isSelected
                                ? item === "High"
                                  ? "border border-rose-100 bg-rose-50 text-rose-500 shadow-sm"
                                  : item === "Medium"
                                    ? "border border-amber-100 bg-amber-50 text-amber-600 shadow-sm"
                                    : "border border-slate-200 bg-white text-slate-700 shadow-sm"
                                : "border border-transparent bg-slate-100 text-slate-500 dark:bg-[#10243a] dark:text-slate-400"
                            }`}
                          >
                            {item}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1.5 block text-[10px] font-medium text-slate-500">
                      Expected Closing Date
                    </label>

                    <div className="relative">
                      <FiCalendar
                        size={15}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500"
                      />

                      <input
                        type="date"
                        value={expectedClosingDate}
                        onChange={(event) =>
                          setExpectedClosingDate(event.target.value)
                        }
                        className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3 text-[10px] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
                      />
                    </div>
                  </div>
                </div>
              </FormSectionBlock>


              {/* =================================================
                  SALES INFORMATION
              ================================================= */}


              {/* =================================================
                  REQUIREMENTS & FILES
              ================================================= */}

              <FormSectionBlock
                icon={<FiFileText size={17} />}
                title="Requirements"
              >
                <label className="mb-1.5 block text-[10px] font-medium text-slate-500">
                  Remarks
                </label>

                <textarea
                  value={remarks}
                  onChange={(event) => setRemarks(event.target.value)}
                  rows={5}
                  placeholder="Enter specific hardware requirements or customization requests..."
                  className="w-full resize-none rounded-lg border border-slate-200 bg-white p-3 text-[10px] outline-none placeholder:text-slate-400 focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
                />

              </FormSectionBlock>
            </FormCard>
          </div>
        </div>

        {/* =======================================================
            FOOTER
        ======================================================= */}

      </form>

      {showProductModal && (
        <OpportunityProductModal
          warrantyTerms={warrantyTerms}
          products={filteredProducts}
          categories={catalog.categories}
          notice={catalogNotice(catalog)}
          noticeIsError={Boolean(catalog.error)}
          picked={pickedProducts}
          warrantyCover={warrantyCover}
          priceBasis={priceBasis}
          search={productSearch}
          onSearch={setProductSearch}
          category={productCategory}
          onCategory={setProductCategory}
          onToggle={togglePicked}
          onUpdate={updatePicked}
          onAi={setPickedAi}
          aiPriced={aiRate > 0}
          onClose={() => setShowProductModal(false)}
          onConfirm={confirmProducts}
        />
      )}
    </div>
  );
}

/**
 * Percentage cell inside the Products & Order Items table.
 *
 * Holds the text while focused so a half-typed or cleared value is not
 * clobbered by the parsed number, and selects on focus so typing replaces
 * the existing figure rather than appending to it.
 */
function LineNumberInput({
  value,
  onChange,
  ariaLabel,
}: {
  value: number;
  onChange: (next: number) => void;
  ariaLabel: string;
}) {
  const [draft, setDraft] = useState(String(value));

  /* Focus is tracked in a ref rather than state: setting state here would
     re-render and move the caret to the end, defeating select-on-focus. */
  const focusedRef = useRef(false);

  useEffect(() => {
    if (!focusedRef.current) setDraft(String(value));
  }, [value]);

  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      value={draft}
      onClick={(event) => event.stopPropagation()}
      onFocus={(event) => {
        focusedRef.current = true;
        event.target.select();
      }}
      onChange={(event) => {
        const text = numericText(event.target.value);

        setDraft(text);
        onChange(parseAmount(text));
      }}
      onBlur={() => {
        focusedRef.current = false;
        setDraft(String(parseAmount(draft)));
      }}
      className={LINE_CELL_SMALL}
    />
  );
}

/* ================================================================
   ADD PRODUCTS TO ORDER
================================================================ */

/**
 * Product picker shared in shape with the Quotation and Sales Order
 * screens, reading the same catalogue so all three offer the same
 * products at the same prices.
 */
function OpportunityProductModal({
  warrantyTerms,
  warrantyCover,
  products,
  categories,
  notice,
  noticeIsError,
  picked,
  priceBasis,
  search,
  onSearch,
  category,
  onCategory,
  onToggle,
  onUpdate,
  onAi,
  aiPriced,
  onClose,
  onConfirm,
}: {
  /** Offered against each picked line. What a term costs is settled on
      the server, so only the choice is made here. */
  warrantyTerms: WarrantyTermOption[];
  /** Units of product on each warranty term, here and already on the
      opportunity. A warranty item is offered only for a term that has some. */
  warrantyCover: Record<string, number>;
  products: CatalogProduct[];
  /** The tabs, from what inventory holds. */
  categories: string[];
  /** Shown in place of the list while it loads, fails or is empty. */
  notice: string | null;
  noticeIsError: boolean;
  picked: OpportunityLineItem[];
  /** Which price list to show, so the figure in the picker is the one the
      line will actually take. */
  priceBasis: PriceBasis;
  search: string;
  onSearch: (value: string) => void;
  category: string;
  onCategory: (value: string) => void;
  onToggle: (product: CatalogProduct) => void;
  onUpdate: (key: string, patch: Partial<OpportunityLineItem>) => void;
  /** AI on or off for a picked Interactive Flat Panel, by SKU. */
  onAi: (sku: string, ai: boolean) => void;
  /** Whether Masters has an AI price yet; until then AI cannot be chosen. */
  aiPriced: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  const lineTotal = picked.reduce(
    (sum, item) =>
      sum + item.quantity * item.unitPrice * (1 - (item.discount || 0) / 100),
    0,
  );

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-black/60 p-5">
      <div className="flex h-[640px] w-full max-w-[940px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#051422]">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-5 dark:border-[#17304a]">
          <h2 className="text-sm font-semibold text-slate-800 dark:text-white">
            Add Products to Order
          </h2>

          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 transition hover:text-slate-700"
          >
            <FiX size={17} />
          </button>
        </div>

        <div className="px-5 pt-4">
          <div className="relative">
            <input
              value={search}
              onChange={(event) => onSearch(event.target.value)}
              placeholder="Search by product name, model or SKU..."
              className="h-10 w-full rounded-md border border-slate-300 px-3 pr-10 text-xs outline-none focus:border-slate-400 dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
            />

            <FiSearch
              size={15}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600"
            />
          </div>
        </div>

        <div className="px-5 pt-3">
          <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200 dark:border-[#17304a]">
            {categories.map((entry) => (
              <button
                key={entry}
                type="button"
                onClick={() => onCategory(entry)}
                className={`whitespace-nowrap px-3 py-2 text-[10px] font-medium transition ${
                  category === entry
                    ? "rounded-t-md bg-[#24395f] text-white"
                    : "text-slate-600 hover:bg-slate-50 dark:text-slate-300"
                }`}
              >
                {entry}
              </button>
            ))}
          </div>
        </div>

        <div className="grid flex-1 grid-cols-[300px_minmax(0,1fr)] gap-5 overflow-hidden px-5 py-4">
          <div className="space-y-2 overflow-y-auto pr-1">
            {notice && (
              <p
                role={noticeIsError ? "alert" : "status"}
                className={`px-1 py-2 text-[11px] ${
                  noticeIsError ? "text-rose-600" : "text-slate-500"
                }`}
              >
                {notice}
              </p>
            )}

            {products.map((product) => {
              const checked = picked.some(
                (item) => item.productId === product.id,
              );

              /* Nothing to sell, or no price to sell it at. Both read
                 as ordinary selectable rows before, so a line could go
                 out at Rs 0.00 or against stock that is not there. An
                 item already picked stays clickable so it can be taken
                 off again. */
              /* A warranty item goes with products on its term. */
              const uncovered =
                Boolean(product.service) && coverFor(warrantyCover, product.id) <= 0;

              const unavailable =
                !checked &&
                (!product.service && Number(product.available) <= 0 ||
                  rateFor(product, priceBasis) <= 0 ||
                  uncovered);

              return (
                <button
                  type="button"
                  key={product.id}
                  disabled={unavailable}
                  title={
                    unavailable
                      ? !product.service && Number(product.available) <= 0
                        ? "Out of stock"
                        : rateFor(product, priceBasis) <= 0
                          ? "This product has no price set"
                          : `Set a product's Warranty to ${warrantyTermOfSku(product.id)} first`
                      : undefined
                  }
                  onClick={() => onToggle(product)}
                  className={`w-full rounded-xl border p-3 text-left transition ${
                    unavailable
                      ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-60 dark:border-[#17304a] dark:bg-[#071929]/50"
                      : checked
                        ? "border-slate-400 bg-slate-50 dark:bg-[#0b2034]"
                        : "border-slate-200 bg-white hover:bg-slate-50 dark:border-[#17304a] dark:bg-[#071929]"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-4 w-4 items-center justify-center rounded border text-[9px] ${
                        unavailable
                          ? "border-slate-200 bg-slate-100 dark:border-[#17304a] dark:bg-[#0b2034]"
                          : checked
                          ? "border-[#24395f] bg-[#24395f] text-white"
                          : "border-slate-300"
                      }`}
                    >
                      {checked ? "\u2713" : ""}
                    </span>

                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-bold text-slate-800 dark:text-white">
                        {product.name}
                      </p>

                      <p className="mt-1 text-[10px] text-slate-500">
                        {/* A catalogue line the price list leaves blank says so.
                            Rs 0.00 reads like a free product, and it reaches
                            a customer's document that way. */}
                        {rateFor(product, priceBasis) > 0 ? (
                          formatShortCurrency(rateFor(product, priceBasis))
                        ) : (
                          <span className="font-medium text-amber-600">
                            Price not set
                          </span>
                        )}{" "}
                        · {product.service
                          ? warrantyCaption(product.id, warrantyCover)
                          : `${product.available} available`}
                      </p>
                    </div>
                  </div>
                </button>
              );
            })}

            {products.length === 0 && (
              <p className="py-10 text-center text-[11px] text-slate-400">
                No products match that search.
              </p>
            )}
          </div>

          <div className="flex flex-col overflow-hidden">
            <div className="mb-2 flex items-center gap-2">
              <FiShoppingCart size={13} className="text-slate-500" />

              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Selected Products
              </p>
            </div>

            <div className="flex-1 space-y-3 overflow-y-auto border-t border-slate-200 pt-3 dark:border-[#17304a]">
              {picked.length === 0 && (
                <div className="flex h-full flex-col items-center justify-center gap-1 text-center">
                  <FiInfo size={16} className="text-slate-300" />

                  <p className="text-[11px] font-semibold text-slate-500">
                    No Product Selected
                  </p>

                  <p className="text-[10px] text-slate-400">
                    Select product to get started
                  </p>
                </div>
              )}

              {picked.map((item) => (
                <div
                  key={item.key}
                  className="rounded-xl border border-slate-200 p-3 dark:border-[#17304a]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="text-[11px] font-bold text-slate-800 dark:text-white">
                      {item.model}
                    </p>

                    <button
                      type="button"
                      aria-label={`Remove ${item.model}`}
                      onClick={() =>
                        onToggle({
                          id: item.productId,
                          name: item.model,
                          category: item.product,
                          price: item.unitPrice,
                          available: 0,
                          hsn: item.hsn,
                        })
                      }
                      className="text-rose-400 transition hover:text-rose-600"
                    >
                      <FiTrash2 size={13} />
                    </button>
                  </div>

                  <div className="mt-3 flex items-center justify-between">
                    <span className="text-[10px] text-slate-500">
                      {isWarrantyLine(item.sku)
                        ? `Quantity · matches the products on ${warrantyTermOfSku(item.sku)}`
                        : isAiLine(item.sku)
                          ? "Quantity · matches the panels with AI"
                          : "Quantity"}
                    </span>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        hidden={isWarrantyLine(item.sku) || isAiLine(item.sku)}
                        onClick={() =>
                          onUpdate(item.key, {
                            quantity: Math.max(1, item.quantity - 1),
                          })
                        }
                        className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 text-slate-500 transition hover:bg-slate-100 dark:border-[#17304a]"
                      >
                        −
                      </button>

                      <span className="w-6 text-center text-[11px] font-semibold">
                        {item.quantity}
                      </span>

                      <button
                        type="button"
                        aria-label="Increase quantity"
                        hidden={isWarrantyLine(item.sku) || isAiLine(item.sku)}
                        onClick={() =>
                          onUpdate(item.key, { quantity: item.quantity + 1 })
                        }
                        className="flex h-6 w-6 items-center justify-center rounded border border-slate-200 text-slate-500 transition hover:bg-slate-100 dark:border-[#17304a]"
                      >
                        +
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-6 gap-2">
                    <div>
                      <label className="mb-1 block text-[9px] text-slate-500">
                        Unit Price (₹)
                      </label>

                      {/* From the price list, not typed. */}
                      <p className="flex h-8 items-center text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        {item.unitPrice.toLocaleString("en-IN")}
                      </p>
                    </div>

                    <div>
                      <label className="mb-1 block text-[9px] text-slate-500">
                        Selling Price (₹)
                      </label>

                      {/* The other way of saying the discount: type what the
                          line sells at and the percentage follows. */}
                      <LineSellingPriceInput
                        fill
                        unitPrice={item.unitPrice}
                        discount={item.discount}
                        listPrice={item.listPrice}
                        ariaLabel={`Selling price for ${item.model}`}
                        onPrice={(price) => onUpdate(item.key, price)}
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[9px] text-slate-500">
                        Discount
                      </label>

                      {/* Sold above the list price: no discount. */}
                      <LineDiscountInput
                        fill
                        unitPrice={item.unitPrice}
                        discount={item.discount}
                        disabled={item.markedUp}
                        ariaLabel={`Discount for ${item.model}`}
                        onChange={(discount) => onUpdate(item.key, { discount })}
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-[9px] text-slate-500">
                        Warranty
                      </label>

                      {/* The cover quoted on this line. What it costs is
                          settled on the server from Masters, so the figure
                          cannot be typed here. The rate is not named on
                          the option because it differs by product. */}
                      {(isWarrantyLine(item.sku) || isAiLine(item.sku)) && (
                        <p className="flex h-8 items-center text-[11px] text-slate-400">—</p>
                      )}
                      <select
                        hidden={isWarrantyLine(item.sku) || isAiLine(item.sku)}
                        value={item.warrantyTerm}
                        aria-label={`Warranty for ${item.model}`}
                        onChange={(event) =>
                          onUpdate(item.key, { warrantyTerm: event.target.value })
                        }
                        className="h-8 w-full rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
                      >
                        {warrantyTerms.length === 0 && (
                          <option value="">Standard</option>
                        )}

                        {warrantyTerms.map((term) => (
                          <option key={term.id} value={term.name}>
                            {term.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-[9px] text-slate-500">
                        AI
                      </label>

                      {/* Interactive Flat Panels only. Yes adds the AI
                          line, priced from Masters. */}
                      {takesAi(item.product) ? (
                        <select
                          value={item.ai ? "yes" : "no"}
                          disabled={!item.ai && !aiPriced}
                          title={!item.ai && !aiPriced ? "Set the AI price in Masters > Warranty Terms first" : undefined}
                          aria-label={`AI for ${item.model}`}
                          onChange={(event) => onAi(item.sku, event.target.value === "yes")}
                          className="h-8 w-full rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
                        >
                          <option value="no">No</option>
                          <option value="yes">Yes</option>
                        </select>
                      ) : (
                        <p className="flex h-8 items-center text-[11px] text-slate-400">—</p>
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-[9px] text-slate-500">
                        Tax (GST %)
                      </label>

                      <select
                        value={item.tax}
                        onChange={(event) =>
                          onUpdate(item.key, { tax: Number(event.target.value) })
                        }
                        className="h-8 w-full rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
                      >
                        <option value={18}>18%</option>
                        <option value={15}>15%</option>
                        <option value={12}>12%</option>
                      </select>
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-3 flex items-center justify-between border-t border-slate-200 pt-3 dark:border-[#17304a]">
              <span className="text-[11px] text-slate-500">Line Total</span>

              <span className="text-[11px] font-bold text-slate-800 dark:text-white">
                {picked.length ? formatShortCurrency(lineTotal) : 0}
              </span>
            </div>
          </div>
        </div>

        <div className="flex h-16 shrink-0 items-center justify-end gap-3 border-t border-slate-200 px-5 dark:border-[#17304a]">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-lg border border-slate-200 px-5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-[#17304a] dark:text-slate-200"
          >
            Cancel
          </button>

          <button
            type="button"
            onClick={onConfirm}
            className="flex h-9 items-center gap-1.5 rounded-lg bg-[#233353] px-5 text-xs font-bold text-white transition hover:bg-[#18243a]"
          >
            <FiPlus size={13} />
            Add & Proceed
          </button>
        </div>
      </div>
    </div>
  );
}

/* ================================================================
   EDIT MODAL
================================================================ */

/* EditOpportunityModal lived here: a four-field modal (name, company,
   priority, owner) that could not reach the address, compliance,
   sourcing or product lines. Edit now opens the full New Opportunity
   page prefilled instead. */


/* ================================================================
   FORM COMPONENTS
================================================================ */

/* The form marks a field as required by ending its label with an
   asterisk, and nothing ever did anything with it: the control was not
   marked, so the page submitted with every starred field empty. The
   asterisk is now read off the label, so each of the twenty call sites
   already says which fields are required and none of them has to be
   touched. */
function requiredFromLabel(label: string) {
  const required = /\*\s*$/.test(label);

  return { required, text: required ? label.replace(/\s*\*\s*$/, "") : label };
}

function FormInput({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  error,
  hint,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  type?: string;
  /** Said under the field in red, and reddens its border. */
  error?: string;
  /** Said under the field in grey, when there is nothing wrong. */
  hint?: string;
}) {
  const { required, text } = requiredFromLabel(label);

  return (
    <div>
      <label className="mb-1.5 block text-[10px] font-medium text-slate-500">
        {text}

        {required && <span className="ml-0.5">*</span>}
      </label>

      <input
        type={type}
        value={value}
        required={required}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        className={`h-10 w-full rounded-lg border bg-white px-3 text-[10px] outline-none placeholder:text-slate-400 dark:bg-[#071929] dark:text-white ${
          error
            ? "border-rose-400 focus:border-rose-500 dark:border-rose-500/70"
            : "border-slate-200 focus:border-[#233353] dark:border-[#17304a]"
        }`}
      />

      {(error || hint) && (
        <p
          className={`mt-1 text-[9px] ${
            error ? "text-rose-500" : "text-slate-400"
          }`}
        >
          {error || hint}
        </p>
      )}
    </div>
  );
}

function FormSelect({
  label,
  value,
  options,
  displayOptions,
  onChange,
}: {
  label: string;
  value: string;
  options: string[];
  displayOptions?: {
    value: string;
    label: string;
  }[];
  onChange: (value: string) => void;
}) {
  const { required, text } = requiredFromLabel(label);

  return (
    <div>
      <label className="mb-1.5 block text-[10px] font-medium text-slate-500">
        {text}

        {required && <span className="ml-0.5">*</span>}
      </label>

      <select
        value={value}
        required={required}
        onChange={(event) => onChange(event.target.value)}
        className="h-10 w-full rounded-lg border border-slate-200 bg-white px-3 text-[10px] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
      >
        <option value="">Select here</option>

        {displayOptions
          ? displayOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))
          : options.map((option) => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
      </select>
    </div>
  );
}

function DocumentInput({
  label,
  value,
  onChange,
  placeholder,
  file,
  uploading,
  onFile,
  onRemove,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  /** This field's uploaded document, shown in place of Upload Doc. */
  file?: StoredAttachment;
  uploading?: boolean;
  /** Receives the chosen document: PDF, Word, Excel or an image. */
  onFile: (event: React.ChangeEvent<HTMLInputElement>) => void;
  onRemove: () => void;
}) {
  return (
    <div className="grid grid-cols-[1fr_145px] items-end gap-3">
      <FormInput
        label={label}
        value={value}
        onChange={onChange}
        placeholder={placeholder}
      />

      <DocumentSlot
        label={label}
        file={file}
        uploading={uploading}
        onFile={onFile}
        onRemove={onRemove}
        emptyClassName="mb-0 flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 text-[10px] font-medium text-slate-400 transition hover:bg-slate-50 dark:border-[#31506b] dark:hover:bg-[#071929]"
        filledClassName="mb-0 flex h-10 min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 text-[10px] dark:border-[#17304a] dark:bg-[#0b2034]"
      />
    </div>
  );
}

/* ================================================================
   BADGES / AVATAR
================================================================ */

function Avatar({ name }: { name: string }) {
  return (
    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-200 text-[8px] font-bold text-slate-600 dark:bg-[#17304a] dark:text-slate-200">
      {getInitials(name)}
    </span>
  );
}

function PriorityBadge({ priority }: { priority: Priority }) {
  return <PriorityPill priority={priority} />;
}

function StatusBadge({ status }: { status: OpportunityStage }) {
  /* The board/list work in display labels; map back to the canonical
     status so the shared pill picks the right colour. */
  return <StatusPill status={STAGE_TO_STATUS[status]} label={status} />;
}

/* ================================================================
   LOADING
================================================================ */

function LoadingState() {
  return (
    <div className="flex min-h-[420px] items-center justify-center rounded-xl border border-slate-200 bg-white dark:border-[#17304a] dark:bg-[#071929]">
      <div className="flex flex-col items-center gap-3">
        <FiRefreshCw
          className="animate-spin text-[#233353] dark:text-sky-400"
          size={25}
        />

        <span className="text-xs font-medium text-slate-400">
          Loading opportunities...
        </span>
      </div>
    </div>
  );
}

export default function OpportunitiesPage() {
  return (
    <Suspense fallback={<LoadingState />}>
      <OpportunitiesPageInner />
    </Suspense>
  );
}
