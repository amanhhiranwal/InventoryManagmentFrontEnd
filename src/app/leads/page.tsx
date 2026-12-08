"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type FormEvent,
  type ReactNode,
} from "react";

import * as XLSX from "xlsx";

import api from "@/lib/axios";
import { readActiveCompany } from "@/lib/activeCompany";

import {
  capCode,
  capMobile,
  capPin,
  emailError,
  websiteError,
  gstinError,
  mobileError,
  panError,
  pinError,
} from "@/lib/fieldChecks";

import { useUIStore } from "@/lib/store/ui.store";
import {
  ATTACHMENT_ACCEPT,
  MAX_ATTACHMENT_BYTES,
  StoredAttachment,
  asAttachments,
  uploadAttachments,
} from "@/features/attachments/attachments.api";
import { AttachmentList, DocumentSlot } from "@/features/attachments/AttachmentList";
import { useAuthStore } from "@/features/auth/store/auth.store";
import { hasPermission } from "@/features/auth/utils/permissions";

import {
  createLeadApi,
  getLeadActivitiesApi,
  importLeadsApi,
  getLeadsApi,
  getLeadsPageApi,
  ListFigure,
  logLeadActivityApi,
  progressLeadApi,
  updateLeadApi,
  Lead,
  LeadActivity,
  LogLeadActivityPayload,
} from "@/features/workflows/api/workflows.api";

import { useRouter } from "next/navigation";
import { getUsersApi, User } from "@/features/users/api/users.api";
import StatCard from "@/components/crm/StatCard";
import { LIST_TABLE, ListPageHeader } from "@/components/crm/ListPageShell";
import ListActionsMenu, {
  ExportColumn,
} from "@/components/crm/ListActions";
import { percentChange } from "@/components/crm/kpiChange";
import Pagination from "@/components/crm/Pagination";
import { SortTh, useTableSort } from "@/components/crm/sort";
import { COUNTRIES, regionBelongsTo, regionsFor } from "@/lib/regions";
import { RowMenu } from "@/components/crm/RowMenu";
import { StatusPill } from "@/components/crm/Pill";
import { FormCard, FormSectionBlock } from "@/components/crm/FormCard";
import FormPageHeader, {
  CancelButton,
  DraftButton,
  SubmitButton,
} from "@/components/crm/FormPageHeader";
import { getCustomerTypesApi, CustomerTypeModel } from "@/features/inventory/api/inventory.api";
import { getStatesApi, StateModel } from "@/features/locations/api/locations.api";

import Modal from "@/components/ui/Modal";
import Button from "@/components/ui/Button";
import Input from "@/components/ui/Input";

import {
  FiPlus,
  FiMoreVertical,
  FiSearch,
  FiSliders,
  FiPhone,
  FiUserPlus,
  FiFileText,
  FiLink,
  FiCalendar,
  FiMapPin,
  FiMail,
  FiMessageSquare,
  FiEdit3,
  FiCheckCircle,
  FiPhoneCall,
  FiXCircle,
  FiUploadCloud,
  FiUser,
  FiBriefcase,
  FiShield,
  FiInfo,
  FiArrowUpRight,
  FiX,
  FiChevronDown,
} from "react-icons/fi";

import { CgSpinner } from "react-icons/cg";
import { useShowThenRefresh } from "@/lib/requestMemory";

/* ============================================================================
   TYPES
============================================================================ */

interface LeadDetails {
  customerType: string;
  contactName: string;
  organizationName: string;
  website: string;

  address: string;
  city: string;
  state: string;
  zipCode: string;
  country: string;


  gstNumber: string;
  panNumber: string;
  coiNumber: string;

  designation: string;
  mobileNumber: string;
  email: string;

  leadSource: string;
  remarks: string;

  /* Stored files, not just their names. A lead saved before the CRM kept
     the bytes carries a bare string, which asAttachments() reads as a
     name with nothing behind it. */
  attachments: StoredAttachment[];
}

interface LeadFormState extends LeadDetails {
  assignedToId: string;
  /** From the categories of the chosen company's products; optional. */
  productCategory: string;
  /** The company the lead is for. Asked on a new lead; fixed after. */
  companyId: string;
}

/** A lead nobody has started working: saved from an unfinished form. */
function isDraftLead(lead: { status?: string | null }) {
  return String(lead?.status || "").toUpperCase() === "DRAFT";
}

/** The columns the list can be ordered by. */
type LeadSortKey =
  | "id"
  | "company"
  | "contact"
  | "assigned"
  | "status"
  | "created";

interface LeadFilters {
  dateFrom: string;
  dateTo: string;
  customerType: string;
  assignedTo: string;
  status: string;
  state: string;
}

/* ============================================================================
   CONSTANTS
============================================================================ */

const PAGE_SIZE = 10;

const EMPTY_FORM: LeadFormState = {
  customerType: "",
  contactName: "",
  organizationName: "",
  website: "",

  address: "",
  city: "",
  state: "",
  zipCode: "",
  country: "India",


  gstNumber: "",
  panNumber: "",
  coiNumber: "",

  designation: "",
  mobileNumber: "",
  email: "",

  leadSource: "",
  remarks: "",
  attachments: [],

  assignedToId: "",
  productCategory: "",
  companyId: "",
};

const EMPTY_FILTERS: LeadFilters = {
  dateFrom: "",
  dateTo: "",
  customerType: "",
  assignedTo: "",
  status: "all",
  state: "",
};





/* Canonical lead pipeline shown in the details drawer. LOST is rendered as
   a separate terminal cell because it is an outcome, not a step. */
const LEAD_PIPELINE: { label: string; status: string }[] = [
  { label: "New", status: "NEW" },
  { label: "Contacted", status: "CONTACTED" },
  { label: "Qualified", status: "QUALIFIED" },
  { label: "Converted", status: "CONVERTED" },
];

/* Mirrors LEAD_TRANSITIONS in app/core/workflow_status.py. Kept here so the
   UI only ever offers a step the backend will accept, rather than firing the
   call and surfacing a 400.

   A lead may skip ahead, the same way an opportunity may: somebody who
   arrives already knowing what they want is qualified on the first call,
   and making the salesperson mark them Contacted first records a
   conversation that never happened. Going back is not offered.

   CONVERTED is absent on purpose. It is reached by converting - which also
   creates the opportunity - and the backend refuses to set it from the
   status menu or the activity log. CONVERTED and LOST are terminal. */
const LEAD_NEXT_STATUSES: Record<string, string[]> = {
  /* A draft has not been worked, so it cannot have been contacted or
     qualified. Finishing the form makes it a lead; the other way out is
     to drop it. Same two moves the server allows. */
  DRAFT: ["LOST"],
  NEW: ["CONTACTED", "QUALIFIED", "LOST"],
  CONTACTED: ["QUALIFIED", "LOST"],
  QUALIFIED: ["LOST"],
  CONVERTED: [],
  LOST: [],
};

const LEAD_STATUS_LABELS: Record<string, string> = {
  DRAFT: "Draft",
  NEW: "New",
  CONTACTED: "Contacted",
  QUALIFIED: "Qualified",
  CONVERTED: "Converted",
  LOST: "Dead",
};

function leadStatusLabel(status?: string) {
  if (!status) return "New";

  return LEAD_STATUS_LABELS[status] || status;
}

function canAdvanceLead(lead: Lead, target: string) {
  return (LEAD_NEXT_STATUSES[lead.status] || []).includes(target);
}

/* Converting has its own gate rather than a line in the transition map,
   because it is not a status change the menu may make: it creates the
   opportunity and the lead follows. Anything still live may be converted,
   from wherever it stands. */
function canConvertLead(lead: Lead) {
  /* A draft is not a lead yet - there is nothing in it to carry into an
     opportunity, and half of it is usually blank. Finish it first. */
  return (
    lead.status !== "CONVERTED" &&
    lead.status !== "LOST" &&
    !isDraftLead(lead)
  );
}

/* What the Log Activity form may move a lead to. CONVERTED is excluded on
   purpose: converting also has to create the opportunity, so it runs through
   the New Opportunity page rather than being set from a dropdown. The
   backend refuses it here too. */
function logActivityStatuses(status: string) {
  return (LEAD_NEXT_STATUSES[status] || []).filter(
    (next) => next !== "CONVERTED",
  );
}

/* Fallback only. Lead sources are configured in Masters and fetched below;
   this is what the picker offers if that endpoint is unavailable. */
const FALLBACK_LEAD_SOURCES = ["Marketing", "Cold Calling", "In-bound"];



/* ============================================================================
   HELPERS
============================================================================ */

function parseLeadDescription(description?: string): LeadDetails {
  const result: LeadDetails = {
    customerType: "",
    contactName: "",
    organizationName: "",
    website: "",

    address: "",
    city: "",
    state: "",
    zipCode: "",
    country: "India",


    gstNumber: "",
    panNumber: "",
    coiNumber: "",

    designation: "",
    mobileNumber: "",
    email: "",

    leadSource: "",
    remarks: "",
    attachments: [],
  };

  if (!description) {
    return result;
  }

  if (description.startsWith("CRM_META:")) {
    try {
      const parsed = JSON.parse(
        description.replace(/^CRM_META:/, ""),
      ) as Partial<LeadDetails>;

      return {
        ...result,
        ...parsed,
        attachments: Array.isArray(parsed.attachments)
          ? asAttachments(parsed.attachments)
          : [],
      };
    } catch {
      // Continue to legacy parser.
    }
  }

  description.split("|").forEach((part) => {
    const value = part.trim();

    if (value.startsWith("Contact Name:")) {
      result.contactName = value.replace("Contact Name:", "").trim();
    }

    if (value.startsWith("Email:")) {
      result.email = value.replace("Email:", "").trim();
    }

    if (value.startsWith("Organization:")) {
      result.organizationName = value.replace("Organization:", "").trim();
    }

    if (value.startsWith("Type:")) {
      result.customerType = value.replace("Type:", "").trim();
    }

    if (value.startsWith("Address:")) {
      const address = value.replace("Address:", "").trim();
      const pieces = address.split(",").map((item) => item.trim());

      result.address = pieces[0] || "";
      result.city = pieces[1] || "";
      result.state = pieces[2] || "";

      const last = pieces.slice(3).join(" ");
      const pinMatch = last.match(/\b\d{5,6}\b/);

      if (pinMatch) {
        result.zipCode = pinMatch[0];
      }
    }

    if (value.startsWith("GST:")) {
      result.gstNumber = value.replace("GST:", "").trim();
    }

    if (value.startsWith("PAN:")) {
      result.panNumber = value.replace("PAN:", "").trim();
    }

    if (value.startsWith("COI:")) {
      result.coiNumber = value.replace("COI:", "").trim();
    }

    if (value.startsWith("Lead Source:")) {
      result.leadSource = value.replace("Lead Source:", "").trim();
    }
  });

  return result;
}

function getLeadDetails(lead: Lead): LeadDetails {
  const parsed = parseLeadDescription(lead.description);
  return {
    customerType: lead.customer_type_name || parsed.customerType || "",
    contactName: lead.contact_name || parsed.contactName || "",
    organizationName: lead.organization_name || parsed.organizationName || "",
    website: lead.website || parsed.website || "",
    address: lead.office_address || parsed.address || "",
    city: lead.city || parsed.city || "",
    state: lead.state_name || parsed.state || "",
    zipCode: lead.zip_code || parsed.zipCode || "",
    country: lead.country || parsed.country || "India",

    gstNumber: lead.gst_number || parsed.gstNumber || "",
    panNumber: lead.pan_number || parsed.panNumber || "",
    coiNumber: lead.coi_number || parsed.coiNumber || "",
    designation: lead.designation || parsed.designation || "",
    mobileNumber: lead.mobile_number || parsed.mobileNumber || "",
    email: lead.email || parsed.email || "",
    leadSource: lead.lead_source_name || parsed.leadSource || "",
    remarks: lead.remarks || parsed.remarks || "",
    attachments: asAttachments(parsed.attachments),
  };
}

function getLeadDisplayName(lead: Lead) {
  const details = getLeadDetails(lead);

  return (
    details.contactName ||
    lead.title?.split("(")[0]?.trim() ||
    lead.title ||
    "Unnamed Lead"
  );
}

function getLeadCompany(lead: Lead) {
  const details = getLeadDetails(lead);

  return details.organizationName || lead.title?.match(/\((.*?)\)/)?.[1] || "—";
}

/* Shown under the organisation name: where this company is, as one word.
   Figma prints the state and nothing else - a list scanned for territory
   does not want a full postal address in every row - so the city and the
   country are only there for a lead whose state we never captured. */
function formatLeadLocation(details: LeadDetails) {
  return details.state || details.city || details.country || "No address";
}

function formatDate(value?: string) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "—";
  }

  return date.toLocaleDateString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

/* Timestamp shown on an activity card. Recent entries read better relative -
   "Today, 2:15 PM" - because the timeline is mostly consulted for what just
   happened; anything older falls back to a plain date. */
function formatActivityStamp(value?: string) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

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

function formatLeadId(id: number | string) {
  const str = String(id);
  return `#LD-${str.replace(/-/g, "").slice(0, 6).toUpperCase()}`;
}

function getUserName(user: User) {
  return `${user.first_name || ""} ${user.last_name || ""}`.trim();
}

/** A lead as a spreadsheet row.
 *
 * Read through getLeadDetails, which takes each field from the lead's own
 * column and only falls back to the legacy description blob for records
 * old enough to have been stored that way. The export used to read the
 * blob directly, so every lead created since those columns existed came
 * out with an ID, an owner, a status and eighteen empty cells.
 */
const LEAD_COLUMNS: ExportColumn<Lead>[] = [
  /* The table's own columns first, in the table's order, so the sheet opens
     reading like the screen it came from. Everything else the record holds
     follows, which is what makes the export worth having over a screenshot. */
  { header: "Lead ID", value: (lead) => formatLeadId(lead.id) },
  {
    header: "Organization Name",
    value: (lead) => getLeadDetails(lead).organizationName,
  },
  {
    header: "Contact Person",
    value: (lead) => getLeadDetails(lead).contactName,
  },
  { header: "Assigned To", value: (lead) => lead.assigned_to_name || "" },
  { header: "Status", value: (lead) => lead.status },
  { header: "Created At", value: (lead) => formatDate(lead.created_at) },

  /* The rest of the record, in the order it was already in. */
  { header: "Customer Type", value: (lead) => getLeadDetails(lead).customerType },
  { header: "Website", value: (lead) => getLeadDetails(lead).website },
  { header: "Email", value: (lead) => getLeadDetails(lead).email },
  { header: "Mobile", value: (lead) => getLeadDetails(lead).mobileNumber },
  { header: "Address", value: (lead) => getLeadDetails(lead).address },
  { header: "City", value: (lead) => getLeadDetails(lead).city },
  { header: "State", value: (lead) => getLeadDetails(lead).state },
  { header: "PIN / ZIP", value: (lead) => getLeadDetails(lead).zipCode },
  { header: "Country", value: (lead) => getLeadDetails(lead).country },
  { header: "GST", value: (lead) => getLeadDetails(lead).gstNumber },
  { header: "PAN", value: (lead) => getLeadDetails(lead).panNumber },
  { header: "COI", value: (lead) => getLeadDetails(lead).coiNumber },
  { header: "Designation", value: (lead) => getLeadDetails(lead).designation },
  { header: "Lead Source", value: (lead) => getLeadDetails(lead).leadSource },
  { header: "Title", value: (lead) => lead.title },
  { header: "Requirements", value: (lead) => lead.requirements || "" },
  { header: "Remarks", value: (lead) => getLeadDetails(lead).remarks },
  { header: "Created By", value: (lead) => lead.creator_name || "" },
  { header: "Stage", value: (lead) => lead.stage },
];

function getInitials(value?: string) {
  if (!value) return "U";

  return value
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function isLeadDead(lead: Lead) {
  return lead.status === "LOST" || lead.stage === "dead";
}

function isLeadQualified(lead: Lead) {
  return (
    lead.status === "QUALIFIED" ||
    lead.status === "CONVERTED" ||
    lead.stage === "opportunity" ||
    lead.stage === "quotation"
  );
}

function isLeadNew(lead: Lead) {
  return lead.status === "NEW" || lead.stage === "lead";
}

function formatDateInput(value: string) {
  if (!value) return "";

  const date = new Date(`${value}T00:00:00`);

  if (Number.isNaN(date.getTime())) return "";

  return date.toLocaleDateString("en-IN");
}

/* ============================================================================
   MAIN PAGE
============================================================================ */

/**
 * Permission ticked in Roles & Access to allow Add From Excel here.
 *
 * Separate from the customers one. Importing a few hundred enquiries and
 * importing a few hundred people who have already bought are different
 * privileges, and somebody may be trusted with one and not the other.
 */
export const LEAD_BULK_UPLOAD_PERMISSION = "lead.bulk_upload";

export default function LeadsPage() {
  const { addToast } = useUIStore();

  /* Add From Excel needs its own tick in Roles & Access, separate from
     the customers one: importing enquiries and importing people who have
     already bought are different privileges. */
  const superAdmin = useAuthStore((state) => state.user?.is_super_admin === true);
  const currentUserId = useAuthStore((state) => state.user?.id);

  const canBulkUpload =
    superAdmin || hasPermission(LEAD_BULK_UPLOAD_PERMISSION);

  const router = useRouter();

  const [leads, setLeads] = useState<Lead[]>([]);
  const [users, setUsers] = useState<User[]>([]);
  const [customerTypes, setCustomerTypes] = useState<string[]>([]);
  const [customerTypesList, setCustomerTypesList] = useState<CustomerTypeModel[]>([]);
  const [dbStates, setDbStates] = useState<string[]>([]);
  const [statesList, setStatesList] = useState<StateModel[]>([]);

  /* Lead sources as configured in Masters. The form offered three fixed
     names and sent none of them, so every lead was saved with no source -
     which then left the Opportunity it converted into with a blank one. */
  const [leadSourcesList, setLeadSourcesList] = useState<
    Array<{ id: number | string; name: string }>
  >([]);
  const [productCategories, setProductCategories] = useState<string[]>([]);
  /* The companies a lead may be for: the person's own (every one for a
     super admin). Null until loaded. */
  const [companies, setCompanies] = useState<{ id: string; name: string }[] | null>(null);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const [search, setSearch] = useState("");

  const [showAddMenu, setShowAddMenu] = useState(false);

  const [showFilter, setShowFilter] = useState(false);

  /*
   * Active filters are only changed after Apply Filter.
   */
  const [filters, setFilters] = useState<LeadFilters>(EMPTY_FILTERS);
  const [draftFilters, setDraftFilters] = useState<LeadFilters>(EMPTY_FILTERS);

  const [showExcelModal, setShowExcelModal] = useState(false);

  const [showDetailsModal, setShowDetailsModal] = useState(false);
  const [detailsLead, setDetailsLead] = useState<Lead | null>(null);
  const [editingLead, setEditingLead] = useState<Lead | null>(null);

  /* Activity History for the lead the drawer is showing. Held here rather
     than inside the drawer so a status change made from the row menu can
     refresh it without the drawer having to watch for it. */
  const [activities, setActivities] = useState<LeadActivity[]>([]);
  const [activitiesLoading, setActivitiesLoading] = useState(false);

  /*
   * Create/Edit page mode.
   */
  const [pageMode, setPageMode] = useState<"list" | "create" | "edit">("list");

  const [form, setForm] = useState<LeadFormState>(EMPTY_FORM);
  /* The document fields ("gst", "pan", "coi") with an upload in flight. */
  const [uploadingDocs, setUploadingDocs] = useState<string[]>([]);

  const [rowMenuLeadId, setRowMenuLeadId] = useState<number | string | null>(null);

  /* The buttons the row menus hang from. The panel is drawn into the
     body, so it needs the button's position on screen rather than a
     parent to be absolute inside. */
  const rowMenuAnchors = useRef<Record<string, HTMLButtonElement | null>>({});

  /* Id of the lead whose status call is in flight, so the row and the drawer
     can disable their actions instead of allowing a double submit. */
  const [statusUpdatingId, setStatusUpdatingId] = useState<
    number | string | null
  >(null);

  /*
   * Pagination.
   */
  const [currentPage, setCurrentPage] = useState(1);

  /* How many leads match, and the figures across the top - both counted
     by the server over the whole list rather than over this page. */
  const [totalLeadRecords, setTotalLeadRecords] = useState(0);
  const [leadSummary, setLeadSummary] = useState<Record<string, ListFigure>>({});

  /* What was actually asked of the server. Held back briefly so typing a
     name is one request and not eight. */
  const [appliedSearch, setAppliedSearch] = useState("");

  /*
   * CSV / Excel import.
   */
  const [excelFile, setExcelFile] = useState<File | null>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);

  const excelInputRef = useRef<HTMLInputElement | null>(null);
  const filterRef = useRef<HTMLDivElement | null>(null);
  const addMenuRef = useRef<HTMLDivElement | null>(null);

  /* --------------------------------------------------------------------------
     FETCH
  -------------------------------------------------------------------------- */

  /* One page of leads, searched by the server across every lead this
     person can see - not a filter over the ten rows the browser happens
     to be holding, which found nothing for a customer on page 3 and said
     there were none. */
  const showThenRefresh = useShowThenRefresh();

  const fetchLeads = useCallback(async () => {
    try {
      setLoading(true);

      const query = { page: currentPage, size: PAGE_SIZE, search: appliedSearch };

      await showThenRefresh(["leads", query], () => getLeadsPageApi(query), (page) => {
        setLeads(page.leads);
        setTotalLeadRecords(page.total);
        setLeadSummary(page.summary);
        setLoading(false);
      });
    } catch (err) {
      console.error(err);
      addToast("Failed to load leads from system.", "error");
    } finally {
      setLoading(false);
    }
  }, [currentPage, appliedSearch, addToast, showThenRefresh]);

  const loadActivities = useCallback(
    async (leadId: number | string) => {
      try {
        setActivitiesLoading(true);

        const data = await getLeadActivitiesApi(leadId);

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

  const fetchUsers = useCallback(async () => {
    try {
      const response = await getUsersApi(1, 100);
      if (response && Array.isArray(response.data)) {
        setUsers(response.data);
      }
    } catch (error) {
      console.error("Failed to load users:", error);
    }
  }, []);

  const fetchCustomerTypes = useCallback(async () => {
    try {
      const response = await getCustomerTypesApi();
      if (Array.isArray(response)) {
        setCustomerTypesList(response);
        setCustomerTypes(response.map((ct) => ct.name));
      }
    } catch (error) {
      console.error("Failed to load customer types:", error);
    }
  }, []);

  /* The categories of the products of the company chosen on the form, or
     of all the user's own companies while none is chosen. */
  const fetchProductCategories = useCallback(
    async (companyId?: string) => {
      try {
        const response = await api.get("/api/v1/leads/product-categories", {
          params: companyId ? { company_id: companyId } : undefined,
        });
        setProductCategories(response.data?.data || []);
      } catch {
        addToast("Could not load the product categories.", "error");
      }
    },
    [addToast],
  );

  const fetchCompanies = useCallback(async () => {
    try {
      const response = await api.get("/api/v1/profile/companies");
      setCompanies(response.data?.data || []);
    } catch {
      setCompanies([]);
      addToast("Could not load your companies.", "error");
    }
  }, [addToast]);

  const fetchLeadSources = useCallback(async () => {
    try {
      const response = await api.get("/api/v1/lead-sources");

      if (response.data?.success) {
        setLeadSourcesList(
          (response.data.data || []).filter(
            (source: any) => source.is_active !== false,
          ),
        );
      }
    } catch (error) {
      console.warn("Lead sources endpoint unavailable.", error);
    }
  }, []);

  const fetchStates = useCallback(async () => {
    try {
      const response = await getStatesApi();
      if (Array.isArray(response)) {
        setStatesList(response);
        setDbStates(response.map((st) => st.name));
      }
    } catch (error) {
      console.error("Failed to load states:", error);
    }
  }, []);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  /* The lists behind the form do not change as you turn a page. */
  useEffect(() => {
    fetchUsers();
    fetchCustomerTypes();
    fetchStates();
    fetchLeadSources();
    fetchCompanies();
  }, [
    fetchUsers,
    fetchCustomerTypes,
    fetchStates,
    fetchLeadSources,
    fetchCompanies,
  ]);

  /* The categories follow the company on the form. */
  useEffect(() => {
    void fetchProductCategories(form.companyId || undefined);
  }, [fetchProductCategories, form.companyId]);

  /* --------------------------------------------------------------------------
     CLOSE MENUS WHEN CLICKING OUTSIDE
  -------------------------------------------------------------------------- */

  useEffect(() => {
    function handleDocumentClick(event: MouseEvent) {
      const target = event.target as Node;

      if (filterRef.current && !filterRef.current.contains(target)) {
        setShowFilter(false);
      }

      if (addMenuRef.current && !addMenuRef.current.contains(target)) {
        setShowAddMenu(false);
      }

      /* Only close the row menu when the click landed outside it. Closing
         unconditionally here unmounted the menu on mousedown, which fires
         before click — so the row actions never received their click and
         appeared to do nothing. */
      if (
        target instanceof Element &&
        target.closest("[data-row-menu]")
      ) {
        return;
      }

      setRowMenuLeadId(null);
    }

    document.addEventListener("mousedown", handleDocumentClick);

    return () => {
      document.removeEventListener("mousedown", handleDocumentClick);
    };
  }, []);

  /* --------------------------------------------------------------------------
     KPI
  -------------------------------------------------------------------------- */

  /* The four cards are counted by the server over every lead this person
     can see, so they still describe the whole list once it is shown a
     page at a time - a total made of the ten rows on screen is not a
     total. Each card also carries this month's and last month's figure,
     which is what the percentage pill is made of. */
  const card = (name: string) => leadSummary[name] || { count: 0, this_month: 0, last_month: 0 };

  const figureOf = (name: string) => Number(card(name).count ?? card(name).value ?? 0);

  const changeOf = (name: string) =>
    percentChange(card(name).this_month, card(name).last_month);

  const totalLeads = figureOf("total");
  const newLeads = figureOf("new");
  const qualifiedLeads = figureOf("qualified");
  const deadLeads = figureOf("dead");

  const totalLeadsChange = changeOf("total");
  const newLeadsChange = changeOf("new");
  const qualifiedLeadsChange = changeOf("qualified");
  const deadLeadsChange = changeOf("dead");

  /* --------------------------------------------------------------------------
     FILTERING
  -------------------------------------------------------------------------- */

  /* The search is the server's job now - it looks through every lead
     this person can see. What is left here are the extra filters in the
     panel, which narrow the page that came back. */
  const filteredLeads = useMemo(() => {
    return leads.filter((lead) => {
      const details = parseLeadDescription(lead.description);

      const matchesCustomerType =
        !filters.customerType || details.customerType === filters.customerType;

      const matchesAssigned =
        !filters.assignedTo || lead.assigned_to_id === filters.assignedTo;

      const matchesState = !filters.state || details.state === filters.state;

      const matchesStatus =
        filters.status === "all" ||
        (filters.status === "active" && !isLeadDead(lead)) ||
        (filters.status === "inactive" && isLeadDead(lead));

      const created = new Date(lead.created_at);

      const matchesDateFrom =
        !filters.dateFrom ||
        created >= new Date(`${filters.dateFrom}T00:00:00`);

      const matchesDateTo =
        !filters.dateTo || created <= new Date(`${filters.dateTo}T23:59:59`);

      return (
        matchesCustomerType &&
        matchesAssigned &&
        matchesState &&
        matchesStatus &&
        matchesDateFrom &&
        matchesDateTo
      );
    });
  }, [leads, filters]);

  /*
   * Always go back to page 1 when search/filter changes.
   */
  useEffect(() => {
    const timer = setTimeout(() => setAppliedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [appliedSearch, filters]);

  /* --------------------------------------------------------------------------
     PAGINATION
  -------------------------------------------------------------------------- */

  /* The server sent one page, so there is nothing left to slice. The
     page count is of everything that matches, not of what came back. */
  const totalPages = Math.max(1, Math.ceil(totalLeadRecords / PAGE_SIZE));

  const safeCurrentPage = Math.min(currentPage, totalPages);

  /* One column at a time, over the page the server sent. */
  const { sort, toggleSort, sortRows } = useTableSort<LeadSortKey, Lead>({
    id: (lead) => Number(lead.id) || 0,
    company: (lead) => getLeadCompany(lead).toLowerCase(),
    contact: (lead) => getLeadDisplayName(lead).toLowerCase(),
    assigned: (lead) =>
      (lead.assigned_to_name || lead.creator_name || "").toLowerCase(),
    status: (lead) => `${lead.stage || ""} ${lead.status || ""}`.toLowerCase(),
    created: (lead) => new Date(lead.created_at).getTime() || 0,
  });

  const paginatedLeads = useMemo(
    () => sortRows(filteredLeads),
    [filteredLeads, sortRows],
  );

  /* --------------------------------------------------------------------------
     FORM
  -------------------------------------------------------------------------- */

  const updateForm = <K extends keyof LeadFormState>(
    field: K,
    value: LeadFormState[K],
  ) => {
    setForm((previous) => ({
      ...previous,
      [field]: value,
      // Another company has its own categories.
      ...(field === "companyId" && value !== previous.companyId ? { productCategory: "" } : {}),
    }));
  };

  /* A new lead starts on the company picked at the top, or the person's
     only company; with several and none picked they choose. */
  const defaultCompanyId = () => {
    const picked = readActiveCompany(currentUserId);
    if (picked && companies?.some((c) => c.id === picked.id)) return picked.id;
    return companies?.length === 1 ? companies[0].id : "";
  };

  /* The companies can arrive after the form opened. */
  useEffect(() => {
    if (pageMode !== "create" || !companies || form.companyId) return;
    const picked = readActiveCompany(currentUserId);
    const id = picked && companies.some((c) => c.id === picked.id) ? picked.id : companies.length === 1 ? companies[0].id : "";
    if (id) setForm((previous) => ({ ...previous, companyId: id }));
  }, [pageMode, companies, currentUserId, form.companyId]);

  const resetForm = () => {
    setForm({
      ...EMPTY_FORM,
      assignedToId: currentUserId || users[0]?.id || "",
      companyId: defaultCompanyId(),
    });
  };

  useEffect(() => {
    if (pageMode === "create" && currentUserId && (!form.assignedToId || form.assignedToId === users[0]?.id)) {
      if (users.some((u) => u.id === currentUserId)) {
        setForm((prev) => ({ ...prev, assignedToId: currentUserId }));
      }
    }
  }, [pageMode, currentUserId, users, form.assignedToId]);

  const openCreatePage = () => {
    resetForm();

    setPageMode("create");

    setShowAddMenu(false);
  };

  const openEditPage = (lead: Lead) => {
    const details = getLeadDetails(lead);

    setEditingLead(lead);

    setForm({
      ...details,
      assignedToId: lead.assigned_to_id || "",
      productCategory: lead.product_category || "",
      companyId: lead.company_id || "",
    });

    setPageMode("edit");

    setShowDetailsModal(false);
    setRowMenuLeadId(null);
  };

  const closeLeadForm = () => {
    setPageMode("list");
    setEditingLead(null);
    resetForm();
  };

  /* --------------------------------------------------------------------------
     FORM VALIDATION
  -------------------------------------------------------------------------- */

  const validateLeadForm = (creating = false) => {
    if (creating && companies && companies.length > 0 && !form.companyId) {
      addToast("Choose the company this lead is for.", "warning");
      return false;
    }

    if (!form.contactName.trim()) {
      addToast("Full Name is required.", "warning");
      return false;
    }

    if (!form.organizationName.trim()) {
      addToast("Organization Name is required.", "warning");
      return false;
    }

    /* The same checks the API applies, so the form refuses what the server
       would refuse rather than reporting it as a failed save. The old
       length check here only caught numbers that were too short, which let
       a nineteen-digit one through to a 400. */
    const problems = [
      mobileError(form.mobileNumber),
      emailError(form.email),
      websiteError(form.website),
      pinError(form.zipCode),
      gstinError(form.gstNumber),
      panError(form.panNumber),
    ].filter(Boolean);

    if (problems.length) {
      addToast(problems[0] as string, "warning");
      return false;
    }

    return true;
  };

  /* The form as the API wants it. Create, update and Save as Draft all
     send the same body and differ only in the status on it, so a draft
     cannot drift from the lead it becomes. */
  const leadPayload = () => {
    const details: LeadDetails = {
      customerType: form.customerType,
      contactName: form.contactName.trim(),
      organizationName: form.organizationName.trim(),
      website: form.website.trim(),

      address: form.address.trim(),
      city: form.city.trim(),
      state: form.state.trim(),
      zipCode: form.zipCode.trim(),
      country: form.country,

      gstNumber: form.gstNumber.trim(),
      panNumber: form.panNumber.trim(),
      coiNumber: form.coiNumber.trim(),

      designation: form.designation.trim(),
      mobileNumber: form.mobileNumber.trim(),
      email: form.email.trim(),

      leadSource: form.leadSource,
      remarks: form.remarks.trim(),
      attachments: form.attachments,
    };

    const selectedCt = customerTypesList.find(
      (c) =>
        c.name === form.customerType ||
        String(c.id) === String(form.customerType),
    );

    const selectedSt = statesList.find(
      (st) => st.name === form.state || String(st.id) === String(form.state),
    );

    const selectedSource = leadSourcesList.find(
      (item) =>
        item.name === form.leadSource ||
        String(item.id) === String(form.leadSource),
    );

    return {
      /* A draft usually has neither name yet, so it is titled by whatever
         it does have rather than reading "()" in the list. */
      title:
        details.organizationName ||
        details.contactName ||
        "Untitled draft",
      contact_name: details.contactName,
      organization_name: details.organizationName,
      email: details.email,
      mobile_number: details.mobileNumber,
      website: details.website,
      office_address: details.address,
      city: details.city,
      zip_code: details.zipCode,
      country: details.country,
      gst_number: details.gstNumber,
      pan_number: details.panNumber,
      coi_number: details.coiNumber,
      designation: details.designation,
      remarks: details.remarks,
      customer_type_id: selectedCt?.id,
      state_id: selectedSt?.id,
      lead_source_id: selectedSource?.id,
      assigned_to_id: form.assignedToId || undefined,
      // "" clears it on an edit; the server checks it is the company's own.
      product_category: form.productCategory,
      // Read on create only: a lead keeps the company it was raised for.
      company_id: form.companyId || undefined,
    };
  };

  /* Keep what has been typed so far without asking the sales team to
     work it. The lead is saved with the status DRAFT, which is outside
     the pipeline: it is not counted as New and the only moves open to it
     are becoming a lead or being dropped. Nothing is validated, because
     the point of a draft is that it is not finished. */
  const saveLeadDraft = async () => {
    try {
      setSaving(true);

      if (editingLead) {
        const updated = await updateLeadApi(editingLead.id, {
          ...leadPayload(),
          status: "DRAFT",
        });

        setLeads((previous) =>
          previous.map((lead) =>
            lead.id === editingLead.id ? { ...lead, ...updated } : lead,
          ),
        );
      } else {
        await createLeadApi({ ...leadPayload(), status: "DRAFT" });
      }

      addToast("Saved as a draft. It is in the list, marked Draft.", "success");

      closeLeadForm();

      await fetchLeads();
    } catch (error) {
      console.error(error);

      addToast("Could not save the draft.", "error");
    } finally {
      setSaving(false);
    }
  };

  /* --------------------------------------------------------------------------
     CREATE
  -------------------------------------------------------------------------- */

  const handleCreateLead = async (event: FormEvent) => {
    event.preventDefault();

    if (!validateLeadForm(true)) return;

    try {
      setSaving(true);

      await createLeadApi({ ...leadPayload(), status: "NEW" });

      addToast("New lead created successfully.", "success");

      closeLeadForm();

      await fetchLeads();
    } catch (error) {
      console.error(error);

      addToast("Failed to create lead.", "error");
    } finally {
      setSaving(false);
    }
  };

  /* --------------------------------------------------------------------------
     UPDATE
  -------------------------------------------------------------------------- */

  const handleUpdateLead = async (event: FormEvent) => {
    event.preventDefault();

    if (!editingLead) return;

    if (!validateLeadForm()) return;

    try {
      setSaving(true);

      const updated = await updateLeadApi(editingLead.id, {
        ...leadPayload(),
        /* Saving a finished draft is what turns it into a lead. Any
           other lead keeps the status it already had. */
        ...(isDraftLead(editingLead) ? { status: "NEW" } : {}),
      });

      const refreshedLead = {
        ...editingLead,
        ...updated,
      };

      setLeads((previous) =>
        previous.map((lead) =>
          lead.id === editingLead.id ? refreshedLead : lead,
        ),
      );

      addToast("Lead updated successfully.", "success");

      closeLeadForm();

      setDetailsLead(refreshedLead);
      setShowDetailsModal(true);
    } catch (error) {
      console.error(error);

      addToast("Failed to update lead.", "error");
    } finally {
      setSaving(false);
    }
  };

  /* --------------------------------------------------------------------------
     LEAD ACTIONS
  -------------------------------------------------------------------------- */

  /* Move a lead one step along NEW -> CONTACTED -> QUALIFIED. Without
     this there was no way to reach those states from the UI at all. */
  const advanceLeadStatus = async (lead: Lead, next: string) => {
    /* Guard here as well as in the menu so the drawer, the row menu and any
       future caller all report the same reason instead of relying on the
       backend to reject the transition. */
    const allowed = LEAD_NEXT_STATUSES[lead.status] || [];

    if (!allowed.includes(next)) {
      addToast(
        `A lead that is ${leadStatusLabel(lead.status)} cannot be moved to ${leadStatusLabel(next)}.`,
        "warning",
      );
      return;
    }

    setStatusUpdatingId(lead.id);

    try {
      await progressLeadApi(String(lead.id), {
        stage: "lead",
        status: next,
      });

      addToast(
        `${getLeadDisplayName(lead)} is now ${leadStatusLabel(next)}.`,
        "success",
      );

      setRowMenuLeadId(null);

      await fetchLeads();

      /* The move is now part of the lead's history, so the open drawer has
         to pick it up rather than keep showing the timeline as it was. */
      if (detailsLead && String(detailsLead.id) === String(lead.id)) {
        await loadActivities(lead.id);
      }
    } catch (error: any) {
      console.error(error);

      addToast(
        error?.response?.data?.detail || "Failed to update lead status.",
        "error",
      );
    } finally {
      setStatusUpdatingId(null);
    }
  };

  const markLeadDead = async (lead: Lead) => {
    if (lead.status === "LOST") {
      addToast("This lead is already marked as dead.", "info");
      return;
    }

    if (lead.status === "CONVERTED") {
      addToast(
        "A converted lead cannot be marked as dead. Close its opportunity instead.",
        "warning",
      );
      return;
    }

    setStatusUpdatingId(lead.id);

    try {
      await progressLeadApi(String(lead.id), {
        stage: "dead",
        status: "LOST",
      });

      addToast(`${getLeadDisplayName(lead)} was marked as dead.`, "success");

      setRowMenuLeadId(null);

      await fetchLeads();

      if (detailsLead && String(detailsLead.id) === String(lead.id)) {
        await loadActivities(lead.id);
      }
    } catch (error: any) {
      console.error(error);

      addToast(
        error?.response?.data?.detail || "Failed to mark lead as dead.",
        "error",
      );
    } finally {
      setStatusUpdatingId(null);
    }
  };

  /* Opens the New Opportunity page prefilled from this lead. The
     opportunity (and the lead's move to CONVERTED) is created when that
     form is saved, not here. */
  const convertToOpportunity = (lead: Lead) => {
    if (lead.status === "CONVERTED") {
      addToast("This lead has already been converted.", "info");
      return;
    }

    if (lead.status === "LOST") {
      addToast("A lost lead cannot be converted.", "error");
      return;
    }

    /* No qualification gate: raising an opportunity is itself the act of
       qualifying, and requiring the status to be set first - which meant
       logging a call that may never have happened - only added steps
       between a salesperson and the deal. */

    setRowMenuLeadId(null);
    setShowDetailsModal(false);

    router.push(`/sales/opportunities?leadId=${lead.id}`);
  };

  /* The Log Activity form posts the note and the status move together, so a
     status change always carries the reason it happened. Returns whether it
     succeeded, so the form knows whether to clear itself. */
  const logActivity = async (lead: Lead, payload: LogLeadActivityPayload) => {
    setStatusUpdatingId(lead.id);

    try {
      const result = await logLeadActivityApi(lead.id, payload);

      addToast(
        payload.status
          ? `${getLeadDisplayName(lead)} is now ${leadStatusLabel(
              result.lead.status,
            )}.`
          : `Activity logged against ${getLeadDisplayName(lead)}.`,
        "success",
      );

      await fetchLeads();
      await loadActivities(lead.id);

      return true;
    } catch (error: any) {
      console.error(error);

      addToast(
        error?.response?.data?.detail || "Failed to log the activity.",
        "error",
      );

      return false;
    } finally {
      setStatusUpdatingId(null);
    }
  };

  const openLeadDetails = (lead: Lead) => {
    setDetailsLead(lead);
    setShowDetailsModal(true);
    setRowMenuLeadId(null);

    setActivities([]);
    loadActivities(lead.id);
  };

  /* A notification links here as /leads?open=<id>: open that lead's drawer
     once the list has loaded, then drop the parameter. Read from the URL
     directly so the page needs no Suspense boundary for useSearchParams. */
  const handledOpenParam = useRef(false);

  useEffect(() => {
    if (handledOpenParam.current || leads.length === 0) return;

    const openId = new URLSearchParams(window.location.search).get("open");

    if (!openId) return;

    handledOpenParam.current = true;

    const match = leads.find((lead) => String(lead.id) === openId);

    if (match) openLeadDetails(match);

    window.history.replaceState(null, "", "/leads");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leads]);

  /* The drawer must render the lead as it exists in the freshly fetched
     list, not the snapshot captured when it was opened. Without this the
     status strip kept showing the status the lead had on open, even though
     the change had already been saved. */
  const liveDetailsLead = useMemo(() => {
    if (!detailsLead) return null;

    return (
      leads.find((item) => String(item.id) === String(detailsLead.id)) ||
      detailsLead
    );
  }, [leads, detailsLead]);

  /* --------------------------------------------------------------------------
     FILTERS
  -------------------------------------------------------------------------- */

  const openFilters = () => {
    setDraftFilters(filters);
    setShowFilter(true);
  };

  const applyFilters = () => {
    const next = {
      ...draftFilters,
    };

    if (next.dateFrom && next.dateTo && next.dateFrom > next.dateTo) {
      const from = next.dateFrom;

      next.dateFrom = next.dateTo;
      next.dateTo = from;
    }

    setFilters(next);
    setCurrentPage(1);
    setShowFilter(false);
  };

  const clearFilters = () => {
    setDraftFilters(EMPTY_FILTERS);
    setFilters(EMPTY_FILTERS);
    setCurrentPage(1);
    setShowFilter(false);
  };

  const hasActiveFilters =
    Boolean(filters.dateFrom) ||
    Boolean(filters.dateTo) ||
    Boolean(filters.customerType) ||
    Boolean(filters.assignedTo) ||
    filters.status !== "all" ||
    Boolean(filters.state);

  const leadSourceNames = leadSourcesList.length
    ? leadSourcesList.map((item) => item.name)
    : FALLBACK_LEAD_SOURCES;

  const availableStates = Array.from(
    new Set([
      ...dbStates,
      ...leads
        .map((lead) => parseLeadDescription(lead.description).state)
        .filter(Boolean),
    ]),
  );

  /* --------------------------------------------------------------------------
     FILE IMPORT
  -------------------------------------------------------------------------- */

  const acceptImportFile = (file: File) => {
    const extension = file.name.split(".").pop()?.toLowerCase();

    const allowed = ["csv", "xlsx", "xls"];

    if (!extension || !allowed.includes(extension)) {
      addToast("Please upload a CSV, XLSX or XLS file.", "warning");

      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      addToast("Maximum file size is 10MB.", "warning");

      return;
    }

    setExcelFile(file);
  };

  const handleExcelFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];

    if (!file) return;

    acceptImportFile(file);
  };

  const handleFileDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();

    setIsDraggingFile(false);

    const file = event.dataTransfer.files?.[0];

    if (file) {
      acceptImportFile(file);
    }
  };

  const downloadSampleCSV = () => {
    const sample = [
      [
        "Full Name",
        "Designation",
        "Email",
        "Mobile",
        "Organization Name",
        "Organization Website",
        "Customer Type",
        "Address",
        "City",
        "State",
        "PIN / ZIP Code",
        "Country",
        "GST Number",
        "PAN Number",
        "COI",
        "Lead Source",
        "Assigned To",
        "Remarks",
      ],
      [
        "Rahul Sharma",
        "Procurement Manager",
        "rahul@example.com",
        "9876543210",
        "Example Technologies",
        "www.example.com",
        "Corporate",
        "MG Road",
        "Bengaluru",
        "Karnataka",
        "560001",
        "India",
        "29ABCDE1234F1ZW",
        "ABCDE1234F",
        "COI-001",
        "Website",
        "",
        "Sample imported lead",
      ],
    ];

    const csv = sample
      .map((row) =>
        row.map((cell) => `"${cell.replace(/"/g, '""')}"`).join(","),
      )
      .join("\n");

    const blob = new Blob([csv], {
      type: "text/csv;charset=utf-8;",
    });

    const url = URL.createObjectURL(blob);

    const link = document.createElement("a");

    link.href = url;
    link.download = "sample-leads-import.csv";

    link.click();

    URL.revokeObjectURL(url);
  };

  const importExcel = async () => {
    if (!excelFile) {
      addToast("Select a file first.", "warning");

      return;
    }

    try {
      setSaving(true);

      const buffer = await excelFile.arrayBuffer();

      const workbook = XLSX.read(buffer, {
        type: "array",
      });

      const sheetName = workbook.SheetNames[0];

      if (!sheetName) {
        throw new Error("Workbook contains no sheets.");
      }

      const sheet = workbook.Sheets[sheetName];

      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
        defval: "",
        raw: false,
      });

      if (!rows.length) {
        throw new Error("File contains no records.");
      }

      /* The whole sheet goes up in one request. It used to loop here,
         calling the ordinary single-create route once per row, which meant
         the permission that gates this was only hiding a button - anybody
         could post the rows one at a time. The server decides now, checks
         each row on its own, and hands back which were skipped and why, so
         one bad cell in two hundred rows does not cost the other
         hundred and ninety-nine.

         The master lists go up by name. A salesperson's sheet says
         "Dealer" and "Maharashtra"; resolving those to row ids is the
         server's job, and a name it does not hold comes back named rather
         than silently dropped. */
      const payload = rows.map((rawRow) => {
        const row: Record<string, string> = {};

        Object.entries(rawRow).forEach(([key, value]) => {
          row[key.toLowerCase().trim()] = String(value ?? "").trim();
        });

        const get = (...keys: string[]) => {
          for (const key of keys) {
            if (row[key]) return row[key];
          }
          return "";
        };

        return {
          contact_name: get("full name", "customer name", "name", "contact name"),
          organization_name: get("organization name", "company", "organization"),
          designation: get("designation"),
          email: get("email"),
          mobile_number: get("mobile", "mobile number", "phone", "phone number"),
          website: get("website", "organization website"),
          office_address: get("address"),
          city: get("city"),
          zip_code: get("pin / zip code", "pin", "zip", "zip code"),
          country: get("country"),
          gst_number: get("gst number", "gst"),
          pan_number: get("pan number", "pan"),
          coi_number: get("coi", "coi number"),
          remarks: get("remarks"),
          customer_type: get("customer type"),
          state: get("state"),
          lead_source: get("lead source"),
          assigned_to: get("assigned to"),
        };
      });

      const result = await importLeadsApi(payload);
      const imported = result.created;

      /* Named rather than counted. "12 of 50 imported" leaves somebody
         opening the file to work out which twelve. */
      if (result.skipped.length) {
        const first = result.skipped
          .slice(0, 3)
          .map((entry) => `row ${entry.row}: ${entry.reason}`)
          .join(" \u00b7 ");

        addToast(
          `${result.skipped.length} row(s) skipped \u2014 ${first}` +
            (result.skipped.length > 3 ? " \u2026" : ""),
          "warning",
        );
      }

      addToast(`${imported} lead(s) imported successfully.`, "success");

      setExcelFile(null);
      setShowExcelModal(false);

      if (excelInputRef.current) {
        excelInputRef.current.value = "";
      }

      await fetchLeads();
    } catch (error) {
      console.error(error);

      addToast("Failed to import the file.", "error");
    } finally {
      setSaving(false);
    }
  };

  /* --------------------------------------------------------------------------
     ATTACHMENTS
  -------------------------------------------------------------------------- */

  /** Upload the document for one field. It shows in that field's own
      slot, and choosing another replaces it. */
  const addAttachment = async (
    doc: string,
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];

    // Cleared straight away: the upload is awaited below, and the input
    // keeping the file means choosing the same one again does nothing.
    event.target.value = "";

    if (!file) return;

    if (file.size > MAX_ATTACHMENT_BYTES) {
      addToast(`${file.name}: File size must be 10MB or less.`, "warning");
      return;
    }

    setUploadingDocs((current) => [...current, doc]);

    try {
      // Stored now, so the GSTIN or PAN document can be opened from the
      // lead afterwards. It used to keep the filename and drop the file.
      const stored = await uploadAttachments([file], (failed, reason) =>
        addToast(`${failed.name}: ${reason}`, "warning"),
      );

      if (stored.length) {
        setForm((previous) => ({
          ...previous,
          attachments: [
            ...previous.attachments.filter((item) => item.doc !== doc),
            { ...stored[0], doc },
          ],
        }));
      }
    } finally {
      setUploadingDocs((current) => current.filter((item) => item !== doc));
    }
  };

  const removeDocument = (doc: string) =>
    setForm((previous) => ({
      ...previous,
      attachments: previous.attachments.filter((item) => item.doc !== doc),
    }));

  /* ==========================================================================
     CREATE / EDIT PAGE
  ========================================================================== */

  if (pageMode === "create" || pageMode === "edit") {
    return (
      <LeadFormPage
        title={pageMode === "create" ? "New Lead" : "Edit Lead"}
        form={form}
        users={users}
        customerTypes={customerTypes}
        states={availableStates}
        leadSources={leadSourceNames}
        productCategories={productCategories}
        companies={companies || []}
        companyLocked={pageMode !== "create"}
        saving={saving}
        onChange={updateForm}
        onSubmit={pageMode === "create" ? handleCreateLead : handleUpdateLead}
        onAttachment={addAttachment}
        onRemoveDocument={removeDocument}
        uploadingDocs={uploadingDocs}
        onSaveDraft={
          pageMode === "create" || (editingLead && isDraftLead(editingLead))
            ? saveLeadDraft
            : undefined
        }
        onClose={closeLeadForm}
      />
    );
  }

  /* ==========================================================================
     LIST PAGE
  ========================================================================== */

  return (
    <div
      className="
        min-h-full
        space-y-5
        pb-8
        select-none
      "
    >
      {/* HEADER */}

      <ListPageHeader
        title="Leads"
        refreshing={loading}
        onRefresh={fetchLeads}
        actions={
          <ListActionsMenu
            name="Leads"
            rows={filteredLeads}
            server={{ path: "/api/v1/exports/leads", permission: "lead.export" }}
            columns={LEAD_COLUMNS}
            chart={[
              { label: "Total Leads", value: totalLeads },
              { label: "New", value: newLeads },
              { label: "Qualified", value: qualifiedLeads },
              { label: "Dead", value: deadLeads },
            ]}
          />
        }
      />

      {/* KPI */}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 min-[68.75rem]:grid-cols-4">
        <StatCard
          label="Total Leads"
          value={totalLeads}
          change={totalLeadsChange.text}
          positive={totalLeadsChange.up}
        />

        <StatCard
          label="New"
          value={newLeads}
          change={newLeadsChange.text}
          positive={newLeadsChange.up}
        />

        <StatCard
          label="Qualified"
          value={qualifiedLeads}
          change={qualifiedLeadsChange.text}
          positive={qualifiedLeadsChange.up}
        />

        {/* More dead leads is bad news, so a rise shows red. */}
        <StatCard
          label="Dead"
          value={deadLeads}
          change={deadLeadsChange.text}
          positive={!deadLeadsChange.up || deadLeadsChange.text === "0.0%"}
        />
      </div>

      {/* SEARCH + FILTER + ADD */}

      <div className="flex flex-col gap-3 lg:flex-row">
        <div className="relative flex-1">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search Leads"
            className="h-[39px] w-full rounded-lg border border-[#cccccc] bg-[#f3f3f3] pl-3.5 pr-10 text-[13px] text-[#141414] outline-none transition placeholder:text-[#aaaaaa] focus:border-[#233353] dark:border-[#0d2336] dark:bg-[#051422] dark:text-white"
          />

          <FiSearch
            size={15}
            className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 text-[#131313] dark:text-slate-400"
          />
        </div>

        {/* FILTER POPOVER */}

        <div
          ref={filterRef}
          className="relative"
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            onClick={openFilters}
            className="
              relative
              flex
              h-[39px]
              w-[39px]
              shrink-0
              items-center
              justify-center
              rounded-lg
              bg-white
              text-[#131313]
              transition
              hover:bg-slate-50
              dark:border-[#17304a]
              dark:bg-[#071929]
              dark:text-slate-300
              dark:hover:bg-[#0b2034]
            "
            aria-label="Filters"
          >
            <FiSliders size={16} />
            {hasActiveFilters && (
              <span
                className="
                  absolute
                  -right-1
                  -top-1
                  flex
                  h-4
                  min-w-4
                  items-center
                  justify-center
                  rounded-full
                  bg-[#233353]
                  px-1
                  text-[9px]
                  font-bold
                  text-white
                "
              >
                {
                  [
                    filters.dateFrom || filters.dateTo,
                    filters.customerType,
                    filters.assignedTo,
                    filters.status !== "all" ? filters.status : "",
                    filters.state,
                  ].filter(Boolean).length
                }
              </span>
            )}
          </button>

          {showFilter && (
            <FilterPopover
              filters={draftFilters}
              users={users}
              customerTypes={customerTypes}
              states={availableStates}
              onChange={(field, value) =>
                setDraftFilters((previous) => ({
                  ...previous,
                  [field]: value,
                }))
              }
              onApply={applyFilters}
              onClear={clearFilters}
            />
          )}
        </div>

        {/* ADD */}

        <div
          ref={addMenuRef}
          className="relative"
          onClick={(event) => event.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setShowAddMenu((previous) => !previous)}
            className="
              flex
              h-[39px]
              w-full
              items-center
              justify-center
              gap-2
              rounded-lg
              bg-[#273756]
              px-4
              text-[13px]
              font-medium
              text-white
              shadow-sm
              hover:bg-[#18243a]
              lg:w-auto
            "
          >
            <FiPlus />
            Add New Lead
          </button>

          {showAddMenu && (
            <DropdownMenu className="w-64">
              <DropdownButton
                icon={<FiUserPlus className="text-primary" />}
                onClick={openCreatePage}
              >
                Add Single Lead
              </DropdownButton>

              {/* Putting a few hundred records in at once is its own
                  privilege, ticked in Roles & Access. The same one
                  governs Add From Excel on Customers. */}
              {canBulkUpload && (
                <DropdownButton
                  icon={<FiFileText className="text-emerald-500" />}
                  onClick={() => {
                    setShowAddMenu(false);
                    setShowExcelModal(true);
                  }}
                >
                  Add From Excel
                </DropdownButton>
              )}

              <DropdownButton
                icon={<FiLink className="text-indigo-500" />}
                onClick={() => {
                  setShowAddMenu(false);

                  if (leads.length > 0) {
                    const lead = leads[0];

                    setDetailsLead(lead);
                    setShowDetailsModal(true);
                  } else {
                    addToast("No lead is available to display.", "warning");
                  }
                }}
              >
                Add From Integration
              </DropdownButton>
            </DropdownMenu>
          )}
        </div>
      </div>

      {/* ACTIVE FILTER SUMMARY */}

      {hasActiveFilters && (
        <div
          className="
            flex
            flex-wrap
            items-center
            gap-2
            rounded-xl
            border
            border-slate-200
            bg-white
            px-4
            py-3
            dark:border-[#0d2336]
            dark:bg-[#051422]
          "
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Active Filters
          </span>

          {filters.dateFrom || filters.dateTo ? (
            <FilterChip
              label={`Date: ${formatDateInput(filters.dateFrom) || "Any"} - ${
                formatDateInput(filters.dateTo) || "Any"
              }`}
            />
          ) : null}

          {filters.customerType && <FilterChip label={filters.customerType} />}

          {filters.assignedTo && (
            <FilterChip
              label={
                users.find((user) => user.id === filters.assignedTo)
                  ? getUserName(
                      users.find((user) => user.id === filters.assignedTo)!,
                    )
                  : "Assigned"
              }
            />
          )}

          {filters.status !== "all" && (
            <FilterChip
              label={filters.status === "inactive" ? "Inactive" : "Active"}
            />
          )}

          {filters.state && <FilterChip label={filters.state} />}

          <button
            type="button"
            onClick={clearFilters}
            className="
              ml-auto
              flex
              items-center
              gap-1
              text-[10px]
              font-bold
              text-rose-500
            "
          >
            <FiX />
            Clear
          </button>
        </div>
      )}

      {/* TABLE */}

      <div
        className="
          overflow-hidden
          rounded-2xl
          border
          border-slate-200/80
          bg-white
          shadow-sm
          dark:border-[#0d2336]
          dark:bg-[#051422]
        "
      >
        {loading ? (
          <div className="flex min-h-[420px] flex-col items-center justify-center gap-3 text-slate-400">
            <CgSpinner className="animate-spin text-4xl text-primary" />

            <span className="text-xs font-semibold">Loading leads...</span>
          </div>
        ) : filteredLeads.length === 0 ? (
          <EmptyLeads />
        ) : (
          <>
            {/* The rows scroll under the heading rather than past it, so
                the column a value belongs to is still readable at the
                bottom of a full page. */}
            <div className="max-h-[calc(100vh-330px)] min-h-[260px] overflow-auto">
              <table className={`w-full min-w-[900px] border-collapse text-left ${LIST_TABLE}`}>
                <thead className="sticky top-0 z-20">
                  <tr
                    className="
                      border-b
                      border-slate-200
                      bg-slate-50
                      text-[10px]
                      font-bold
                      uppercase
                      tracking-wider
                      text-slate-400
                      [&>th]:sticky
                      [&>th]:top-0
                      [&>th]:bg-slate-50
                      dark:border-[#0d2336]
                      dark:bg-[#071929]
                      dark:[&>th]:bg-[#071929]
                    "
                  >
                    {/* The select-all box selected nothing - there was no
                        bulk action behind it on this list - so it is gone
                        rather than left looking broken. */}

                    <SortTh label="Lead ID" sortKey="id" sort={sort} onSort={toggleSort} />

                    {/* The organisation leads, and the person second. A list
                        of leads is read company by company - "who is this
                        from?" before "who do I call?" - which is the order
                        Figma settled on. */}
                    <SortTh label="Organization Name" sortKey="company" sort={sort} onSort={toggleSort} />

                    <SortTh label="Contact Person" sortKey="contact" sort={sort} onSort={toggleSort} />

                    <SortTh label="Assigned To" sortKey="assigned" sort={sort} onSort={toggleSort} />

                    <SortTh label="Status" sortKey="status" sort={sort} onSort={toggleSort} />

                    <SortTh label="Created" sortKey="created" sort={sort} onSort={toggleSort} />

                    <th className="px-4 py-4 text-center">Actions</th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-slate-100 dark:divide-[#0d2336]/70">
                  {paginatedLeads.map((lead) => {
                    /* getLeadDetails reads the real columns first and only
                       falls back to the legacy description blob. Using the
                       parser alone meant email, state and customer type were
                       always blank for rows created through the API. */
                    const details = getLeadDetails(lead);

                    return (
                      <tr
                        key={lead.id}
                        /* The whole row opens the lead, not just the name:
                           that is where a reader's eye and cursor already
                           are. The checkbox and the action cell stop the
                           event so they still work on their own. */
                        onClick={() => openLeadDetails(lead)}
                        className="
                            cursor-pointer
                            transition
                            hover:bg-slate-50
                            dark:hover:bg-[#071929]/50
                          "
                      >
                        <td className="px-4 py-4">
                          <span className="whitespace-nowrap text-[11px] font-medium text-slate-800 dark:text-slate-300">
                            {formatLeadId(lead.id)}
                          </span>
                        </td>

                        {/* Plain markup now the row itself is clickable - a
                            nested button would fire the same handler a second
                            time. */}
                        <td className="px-4 py-4">
                          <p className="text-[12px] font-semibold text-slate-900 dark:text-white">
                            {getLeadCompany(lead)}
                          </p>

                          <p className="flex items-center gap-1 text-[10px] text-slate-600 dark:text-slate-400">
                            <FiMapPin size={9} />
                            {formatLeadLocation(details)}
                          </p>
                        </td>

                        <td className="px-4 py-4">
                          <p className="text-[12px] font-semibold text-slate-900 dark:text-white">
                            {getLeadDisplayName(lead)}
                          </p>

                          <p className="text-[10px] text-slate-700 [overflow-wrap:anywhere] dark:text-slate-400">
                            {details.email || "No email"}
                          </p>
                        </td>

                        <td className="px-4 py-4">
                          <div className="inline-flex items-center gap-1.5 whitespace-nowrap rounded bg-slate-100 px-2 py-1 dark:bg-[#0b2034]">
                            <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-300 text-[8px] text-slate-700 dark:bg-[#17304a] dark:text-slate-200">
                              {getInitials(
                                lead.assigned_to_name || lead.creator_name,
                              ).charAt(0)}
                            </span>

                            <span className="max-w-[130px] truncate text-[10px] text-slate-700 dark:text-slate-200">
                              {lead.assigned_to_name ||
                                lead.creator_name ||
                                "Unassigned"}
                            </span>
                          </div>
                        </td>

                        <td className="px-4 py-4">
                          <StatusBadge
                            status={lead.status}
                            stage={lead.stage}
                          />
                        </td>

                        <td className="px-4 py-4">
                          <span className="whitespace-nowrap text-[10px] text-slate-700 dark:text-slate-300">
                            {formatDate(lead.created_at)}
                          </span>
                        </td>

                        <td className="px-4 py-4">
                          <div
                            className="flex items-center justify-center gap-1"
                            onClick={(event) => event.stopPropagation()}
                          >
                            {/* The phone icon opened the details drawer,
                                which is now what clicking the row does. */}
                            <div className="relative" data-row-menu>
                              <button
                                type="button"
                                title="More Actions"
                                ref={(node) => {
                                  rowMenuAnchors.current[String(lead.id)] = node;
                                }}
                                onClick={() =>
                                  setRowMenuLeadId((previous) =>
                                    previous === lead.id ? null : lead.id,
                                  )
                                }
                                className="
                                    rounded-lg
                                    p-2
                                    text-slate-400
                                    hover:bg-slate-100
                                    hover:text-slate-700
                                    dark:hover:bg-[#071929]
                                    dark:hover:text-white
                                  "
                              >
                                <FiMoreVertical />
                              </button>

                              {/* Drawn over the page, not inside the table,
                                  so the last rows' menus are not cut off by
                                  the scroll box they sit in. */}
                              <RowMenu
                                open={rowMenuLeadId === lead.id}
                                onClose={() => setRowMenuLeadId(null)}
                                anchor={() => rowMenuAnchors.current[String(lead.id)] ?? null}
                              >
                                <>
                                  <RowAction
                                    icon={<FiEdit3 />}
                                    onClick={() => openEditPage(lead)}
                                  >
                                    Edit
                                  </RowAction>

                                  {canAdvanceLead(lead, "CONTACTED") && (
                                    <RowAction
                                      icon={<FiPhoneCall />}
                                      disabled={statusUpdatingId === lead.id}
                                      onClick={() =>
                                        advanceLeadStatus(lead, "CONTACTED")
                                      }
                                    >
                                      Mark as Contacted
                                    </RowAction>
                                  )}

                                  {canAdvanceLead(lead, "QUALIFIED") && (
                                    <RowAction
                                      icon={<FiCheckCircle />}
                                      disabled={statusUpdatingId === lead.id}
                                      onClick={() =>
                                        advanceLeadStatus(lead, "QUALIFIED")
                                      }
                                    >
                                      Mark as Qualified
                                    </RowAction>
                                  )}

                                  {/* Terminal leads have nowhere left to go,
                                      so offering these only produced a 400. */}
                                  {canAdvanceLead(lead, "LOST") && (
                                    <RowAction
                                      icon={<FiXCircle />}
                                      danger
                                      disabled={statusUpdatingId === lead.id}
                                      onClick={() => markLeadDead(lead)}
                                    >
                                      Mark as Dead
                                    </RowAction>
                                  )}

                                  {canConvertLead(lead) && (
                                    <RowAction
                                      icon={<FiArrowUpRight />}
                                      success
                                      disabled={statusUpdatingId === lead.id}
                                      onClick={() => convertToOpportunity(lead)}
                                    >
                                      Convert to Opportunity
                                    </RowAction>
                                  )}
                                </>
                              </RowMenu>
                            </div>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* PAGINATION */}
            <Pagination
              page={safeCurrentPage}
              pageSize={PAGE_SIZE}
              totalItems={totalLeadRecords}
              totalPages={totalPages}
              onPageChange={setCurrentPage}
              noun="leads"
            />
          </>
        )}
      </div>

      {/* ======================================================================
          EXCEL IMPORT
      ====================================================================== */}

      {showExcelModal && (
        <ExcelImportModal
          file={excelFile}
          saving={saving}
          dragging={isDraggingFile}
          inputRef={excelInputRef}
          onClose={() => {
            if (!saving) {
              setShowExcelModal(false);
              setExcelFile(null);
            }
          }}
          onFile={handleExcelFile}
          onDrop={handleFileDrop}
          onDragEnter={() => setIsDraggingFile(true)}
          onDragLeave={() => setIsDraggingFile(false)}
          onDownloadSample={downloadSampleCSV}
          onImport={importExcel}
        />
      )}

      {/* ======================================================================
          DETAILS
      ====================================================================== */}

      {liveDetailsLead && (
        <LeadDetailsModal
          lead={liveDetailsLead}
          isOpen={showDetailsModal}
          activities={activities}
          activitiesLoading={activitiesLoading}
          saving={statusUpdatingId === liveDetailsLead.id}
          onClose={() => setShowDetailsModal(false)}
          onEdit={() => openEditPage(liveDetailsLead)}
          onMarkDead={() => markLeadDead(liveDetailsLead)}
          onConvert={() => convertToOpportunity(liveDetailsLead)}
          onLogActivity={(payload) => logActivity(liveDetailsLead, payload)}
        />
      )}
    </div>
  );
}

/* ============================================================================
   FILTER POPOVER
============================================================================ */

function FilterPopover({
  filters,
  users,
  customerTypes,
  states,
  onChange,
  onApply,
  onClear,
}: {
  filters: LeadFilters;
  users: User[];
  customerTypes: string[];
  states: string[];
  onChange: <K extends keyof LeadFilters>(
    field: K,
    value: LeadFilters[K],
  ) => void;
  onApply: () => void;
  onClear: () => void;
}) {
  return (
    <div
      className="
        absolute
        right-0
        top-full
        z-50
        mt-3
        w-[520px]
        max-w-[calc(100vw-32px)]
        rounded-2xl
        border
        border-slate-200
        bg-white
        p-5
        shadow-2xl
        dark:border-[#0d2336]
        dark:bg-[#051422]
      "
      onClick={(event) => event.stopPropagation()}
    >
      {/* DATE RANGE */}

      <div className="mb-5">
        {/* Clear All Filter at the foot of the panel already does this,
            and did it for every field rather than only the dates - two
            buttons a few lines apart that read the same and behaved
            differently. */}
        <label className="mb-2 block text-xs font-semibold text-slate-500">
          Date Range
        </label>

        <div className="grid grid-cols-2 gap-3">
          <DateFilterInput
            value={filters.dateFrom}
            max={filters.dateTo}
            onChange={(value) => onChange("dateFrom", value)}
          />

          <DateFilterInput
            value={filters.dateTo}
            min={filters.dateFrom}
            onChange={(value) => onChange("dateTo", value)}
          />
        </div>
      </div>

      {/* FILTER GRID */}

      <div className="grid grid-cols-2 gap-4">
        <FilterField label="Customer Type">
          <SelectInput
            value={filters.customerType}
            onChange={(value) => onChange("customerType", value)}
            placeholder="All Customer Types"
            options={customerTypes}
          />
        </FilterField>

        <FilterField label="Assigned To">
          <SelectInput
            value={filters.assignedTo}
            onChange={(value) => onChange("assignedTo", value)}
            placeholder="All Users"
            options={users.map((user) => ({
              value: user.id,
              label: getUserName(user),
            }))}
          />
        </FilterField>

        <FilterField label="Status">
          <SelectInput
            value={filters.status}
            onChange={(value) => onChange("status", value)}
            placeholder="All"
            options={[
              {
                value: "all",
                label: "All",
              },
              {
                value: "active",
                label: "Active",
              },
              {
                value: "inactive",
                label: "Inactive",
              },
            ]}
          />
        </FilterField>

        <FilterField label="State">
          <SelectInput
            value={filters.state}
            onChange={(value) => onChange("state", value)}
            placeholder="All"
            options={states}
          />
        </FilterField>
      </div>

      {/* ACTIONS */}

      <div className="mt-5 flex items-center justify-end gap-4 border-t border-slate-100 pt-4 dark:border-[#0d2336]">
        <button
          type="button"
          onClick={onClear}
          className="
            text-xs
            font-bold
            text-slate-500
            hover:text-slate-900
            dark:hover:text-white
          "
        >
          Clear All Filter
        </button>

        <Button onClick={onApply}>Apply Filter</Button>
      </div>
    </div>
  );
}

/* ============================================================================
   NEW LEAD PAGE
============================================================================ */

function LeadFormPage({
  title,
  form,
  users,
  customerTypes,
  states,
  leadSources,
  productCategories,
  companies,
  companyLocked,
  saving,
  onChange,
  onSubmit,
  onAttachment,
  onRemoveDocument,
  uploadingDocs,
  onSaveDraft,
  onClose,
}: {
  title: string;
  form: LeadFormState;
  users: User[];
  customerTypes: string[];
  states: string[];
  leadSources: string[];
  productCategories: string[];
  /** The companies the lead may be for. */
  companies: { id: string; name: string }[];
  /** A saved lead keeps its company. */
  companyLocked: boolean;
  saving: boolean;
  onChange: <K extends keyof LeadFormState>(
    field: K,
    value: LeadFormState[K],
  ) => void;
  onSubmit: (event: FormEvent) => void;
  onAttachment: (doc: string, event: ChangeEvent<HTMLInputElement>) => void;
  onRemoveDocument: (doc: string) => void;
  uploadingDocs: string[];
  /** Keeps the half-filled form. Absent while editing a saved lead. */
  onSaveDraft?: () => void;
  onClose: () => void;
}) {
  /* A field complains once it has been left, not while it is being filled:
     an email is wrong for every keystroke up to the last one. Submitting
     marks every field as left, so the errors appear together. */
  const [touched, setTouched] = useState<Record<string, boolean>>({});

  const touch = (field: string) =>
    setTouched((previous) => ({ ...previous, [field]: true }));

  const shown = (field: string, problem: string | null) =>
    touched[field] && problem ? problem : undefined;

  const handleSubmit = (event: FormEvent) => {
    setTouched({
      mobileNumber: true,
      email: true,
      website: true,
      zipCode: true,
      gstNumber: true,
      panNumber: true,
    });

    onSubmit(event);
  };

  return (
    <div className="min-h-full pb-8">
      {/* PAGE HEADER */}

      <FormPageHeader
        title={title}
        parentLabel="Leads"
        currentLabel={title === "Edit Lead" ? "Edit" : "New"}
        actions={
          <>
            <CancelButton onClick={onClose} />

            {onSaveDraft && (
              <DraftButton disabled={saving} onClick={onSaveDraft} />
            )}

            <SubmitButton formId="lead-form" disabled={saving}>
              {saving
                ? "Creating..."
                : title === "Edit Lead"
                  ? "Save Lead"
                  : "Create Lead"}
            </SubmitButton>
          </>
        }
      />

      <form
        id="lead-form"
        onSubmit={handleSubmit}
        className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_372px]"
      >
        {/* LEFT */}

        <FormCard>
          <FormSectionBlock first icon={<FiInfo />} title="Customer Information">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="md:col-span-2">
                <FormSelect
                  label="Customer Type"
                  required
                  value={form.customerType}
                  onChange={(value) => onChange("customerType", value)}
                  options={customerTypes}
                />
              </div>

              <FormInput
                label="Organization Name"
                required
                value={form.organizationName}
                onChange={(value) => onChange("organizationName", value)}
              />

              {/* Not every organisation has one, and a lead is not worth
                  losing over a field somebody has to invent a value for. */}
              <FormInput
                label="Organization Website"
                value={form.website}
                placeholder="www.company.com"
                /* Optional here, but if something is typed it has to be a
                   web address. */
                error={shown("website", websiteError(form.website))}
                onBlur={() => touch("website")}
                onChange={(value) => onChange("website", value)}
              />
            </div>
          </FormSectionBlock>

          <FormSectionBlock icon={<FiMapPin />} title="Organization Details">
            <div className="space-y-4">
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormInput
                  label="Street Address"
                  required
                  value={form.address}
                  placeholder="Street Address, Building, Suite"
                  onChange={(value) => onChange("address", value)}
                />

                {/* The list follows the country: the masters table holds
                    India's states, and the others come from the regions
                    map. Without this the picker offered Indian states
                    whatever the country was, so a lead could sit in
                    Jharkhand, China. */}
                <FormSelect
                  label="State / Province"
                  required
                  value={form.state}
                  onChange={(value) => onChange("state", value)}
                  options={regionsFor(form.country, states)}
                  disabled={!form.country}
                  placeholder={
                    form.country
                      ? "Select State / Province"
                      : "Choose a country first"
                  }
                  allowCustom
                />
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                <FormInput
                  label="City"
                  required
                  value={form.city}
                  placeholder="Type or select"
                  onChange={(value) => onChange("city", value)}
                />

                <FormSelect
                  label="Country"
                  required
                  value={form.country}
                  onChange={(value) => {
                    onChange("country", value);

                    /* A state that does not exist in the new country
                       would otherwise stay in the field and be saved. */
                    if (!regionBelongsTo(value, form.state, states)) {
                      onChange("state", "");
                    }
                  }}
                  options={[...COUNTRIES]}
                />
              </div>

              <FormInput
                label="PIN / ZIP Code"
                required
                value={form.zipCode}
                placeholder="Pin Code"
                inputMode="numeric"
                transform={capPin}
                error={shown("zipCode", pinError(form.zipCode))}
                onBlur={() => touch("zipCode")}
                onChange={(value) => onChange("zipCode", value)}
              />
            </div>
          </FormSectionBlock>

          <FormSectionBlock icon={<FiShield />} title="Registration & Compliance">
            <div className="space-y-4">
              <DocumentField
                label="GST Number"
                value={form.gstNumber}
                transform={(value) => capCode(value, 15)}
                error={shown("gstNumber", gstinError(form.gstNumber))}
                onBlur={() => touch("gstNumber")}
                onChange={(value) => onChange("gstNumber", value)}
                file={form.attachments.find((item) => item.doc === "gst")}
                uploading={uploadingDocs.includes("gst")}
                onFile={(event) => onAttachment("gst", event)}
                onRemove={() => onRemoveDocument("gst")}
              />

              <DocumentField
                label="PAN Number"
                value={form.panNumber}
                transform={(value) => capCode(value, 10)}
                error={shown("panNumber", panError(form.panNumber))}
                onBlur={() => touch("panNumber")}
                onChange={(value) => onChange("panNumber", value)}
                file={form.attachments.find((item) => item.doc === "pan")}
                uploading={uploadingDocs.includes("pan")}
                onFile={(event) => onAttachment("pan", event)}
                onRemove={() => onRemoveDocument("pan")}
              />

              <DocumentField
                label="COI (Certificate of Incorporation)"
                value={form.coiNumber}
                onChange={(value) => onChange("coiNumber", value)}
                file={form.attachments.find((item) => item.doc === "coi")}
                uploading={uploadingDocs.includes("coi")}
                onFile={(event) => onAttachment("coi", event)}
                onRemove={() => onRemoveDocument("coi")}
              />
            </div>

            {/* Each field's document shows in its own slot above. Files
                saved before that - with no field - are still listed here
                so they can be opened or removed. */}
            {form.attachments.some((item) => !item.doc) && (
              <div className="mt-4">
                <p className="mb-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Uploaded Documents
                </p>

                <AttachmentList
                  files={form.attachments.filter((item) => !item.doc)}
                  onRemove={(index) => {
                    const loose = form.attachments.filter((item) => !item.doc);
                    const gone = loose[index];
                    onChange(
                      "attachments",
                      form.attachments.filter((item) => item !== gone),
                    );
                  }}
                />
              </div>
            )}
          </FormSectionBlock>

          <FormSectionBlock icon={<FiUser />} title="Primary Contact">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <FormInput
                label="Full Name"
                required
                value={form.contactName}
                onChange={(value) => onChange("contactName", value)}
              />

              <FormInput
                label="Designation"
                required
                value={form.designation}
                placeholder="e.g. Procurement Manager"
                onChange={(value) => onChange("designation", value)}
              />

              <FormInput
                label="Mobile Number"
                required
                value={form.mobileNumber}
                placeholder="XXXXXXXXXX"
                inputMode="numeric"
                transform={capMobile}
                error={shown(
                  "mobileNumber",
                  mobileError(form.mobileNumber),
                )}
                hint="10 digits, starting 6, 7, 8 or 9."
                onBlur={() => touch("mobileNumber")}
                onChange={(value) => onChange("mobileNumber", value)}
              />

              <FormInput
                label="Email Address"
                required
                type="email"
                inputMode="email"
                value={form.email}
                error={shown("email", emailError(form.email))}
                onBlur={() => touch("email")}
                onChange={(value) => onChange("email", value)}
              />
            </div>
          </FormSectionBlock>
        </FormCard>

        {/* RIGHT */}

        <FormCard className="h-fit">
          <FormSectionBlock first icon={<FiBriefcase />} title="Sales Information">
            <div className="space-y-4">
              <FormSelect
                label="Lead Source"
                required
                value={form.leadSource}
                onChange={(value) => onChange("leadSource", value)}
                options={leadSources}
              />

              <UserSelect
                label="Assigned To"
                required
                value={form.assignedToId}
                users={users}
                onChange={(value) => onChange("assignedToId", value)}
              />

              {companies.length > 0 && (
                <div>
                  <label
                    htmlFor="lead-company"
                    className="mb-1.5 block text-xs text-[#777777] dark:text-slate-400"
                  >
                    Company
                    {!companyLocked && <span className="ml-0.5">*</span>}
                  </label>

                  <div className="relative">
                    <select
                      id="lead-company"
                      value={form.companyId}
                      required={!companyLocked}
                      disabled={companyLocked}
                      onChange={(event) => onChange("companyId", event.target.value)}
                      className={`
                        ${filterInput}
                        appearance-none
                        pr-9
                        disabled:cursor-not-allowed
                        disabled:opacity-60
                      `}
                    >
                      <option value="">
                        {companyLocked ? "Not set (raised before leads had one)" : "Select Company"}
                      </option>

                      {companies.map((company) => (
                        <option key={company.id} value={company.id}>
                          {company.name}
                        </option>
                      ))}

                      {form.companyId && !companies.some((c) => c.id === form.companyId) && (
                        <option value={form.companyId}>Another company</option>
                      )}
                    </select>

                    <FiChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#141414] dark:text-slate-400" />
                  </div>
                </div>
              )}

              <FormSelect
                label="Product Category"
                value={form.productCategory}
                onChange={(value) => onChange("productCategory", value)}
                options={productCategories}
              />
            </div>
          </FormSectionBlock>

          <FormSectionBlock icon={<FiFileText />} title="Requirements">
            <div className="space-y-5">
              {/* Remarks */}
              <div>
                <label className="mb-1.5 block text-xs text-[#777777] dark:text-slate-400">
                  Remarks
                </label>

                <textarea
                  rows={6}
                  value={form.remarks}
                  onChange={(event) => onChange("remarks", event.target.value)}
                  placeholder="Enter specific hardware requirements or customization requests..."
                  className="
                    w-full
                    resize-none
                    rounded-lg
                    border
                    border-[#d1d1d1]
                    bg-[#f3f3f3]
                    p-3
                    text-[13px]
                    text-[#141414]
                    placeholder:text-[#a9a9a9]
                    outline-none
                    transition
                    focus:border-primary
                    focus:ring-2
                    focus:ring-primary/20
                    dark:border-[#0d2336]
                    dark:bg-[#071929]
                    dark:text-white
                  "
                />
              </div>

            </div>
          </FormSectionBlock>
        </FormCard>
      </form>
    </div>
  );
}

/* ============================================================================
   EXCEL IMPORT MODAL
============================================================================ */

function ExcelImportModal({
  file,
  saving,
  dragging,
  inputRef,
  onClose,
  onFile,
  onDrop,
  onDragEnter,
  onDragLeave,
  onDownloadSample,
  onImport,
}: {
  file: File | null;
  saving: boolean;
  dragging: boolean;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onClose: () => void;
  onFile: (event: ChangeEvent<HTMLInputElement>) => void;
  onDrop: (event: DragEvent<HTMLDivElement>) => void;
  onDragEnter: () => void;
  onDragLeave: () => void;
  onDownloadSample: () => void;
  onImport: () => void;
}) {
  return (
    <Modal isOpen onClose={onClose} title="Upload a CSV File" size="lg">
      <div className="space-y-5">
        {/* Upload Box */}
        <div
          onClick={() => inputRef.current?.click()}
          onDrop={onDrop}
          onDragOver={(event) => event.preventDefault()}
          onDragEnter={(event) => {
            event.preventDefault();
            onDragEnter();
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            onDragLeave();
          }}
          className={`
            flex
            min-h-[116px]
            w-full
            cursor-pointer
            flex-col
            items-center
            justify-center
            rounded-xl
            border
            border-dashed
            px-6
            py-6
            text-center
            transition-all
            duration-200

            ${
              dragging
                ? "border-primary bg-primary/5"
                : "border-slate-300 bg-white hover:bg-slate-50"
            }

            dark:border-[#0d2336]
            dark:bg-[#051422]
            dark:hover:bg-[#071929]
          `}
        >
          <FiUploadCloud
            className={`
              text-2xl
              transition-colors
              ${dragging ? "text-primary" : "text-slate-400"}
            `}
          />

          <p className="mt-3 text-xs text-slate-600 dark:text-slate-200">
            Drag and drop your file here, or{" "}
            <span
              className="font-semibold text-blue-500 hover:text-blue-600"
              onClick={(event) => {
                event.stopPropagation();
                inputRef.current?.click();
              }}
            >
              Browse
            </span>
          </p>

          <p className="mt-1 text-[10px] text-slate-400">
            Supported formats: .xlsx, .xls, .csv • Max file size: 10 MB
          </p>

          <input
            ref={inputRef}
            type="file"
            accept=".csv,.xlsx,.xls"
            className="hidden"
            onChange={onFile}
          />
        </div>

        {/* Selected File */}
        {file && (
          <div
            className="
              flex
              items-center
              justify-between
              rounded-lg
              border
              border-emerald-200
              bg-emerald-50
              px-3
              py-2.5
              dark:border-emerald-900/40
              dark:bg-emerald-950/20
            "
          >
            <div className="flex min-w-0 items-center gap-2">
              <FiCheckCircle className="shrink-0 text-emerald-500" />

              <span
                className="
                  truncate
                  text-xs
                  font-semibold
                  text-emerald-700
                  dark:text-emerald-400
                "
              >
                {file.name}
              </span>
            </div>

            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation();

                if (inputRef.current) {
                  inputRef.current.value = "";
                }
              }}
              className="
                shrink-0
                rounded-md
                p-1
                text-slate-400
                transition-colors
                hover:bg-white
                hover:text-rose-500
                dark:hover:bg-[#071929]
              "
            >
              <FiX className="text-sm" />
            </button>
          </div>
        )}

        {/* Sample CSV */}
        <button
          type="button"
          onClick={onDownloadSample}
          className="
            text-xs
            font-semibold
            text-slate-600
            underline
            underline-offset-2
            transition-colors
            hover:text-primary
            dark:text-slate-300
          "
        >
          Download a sample CSV file
        </button>

        {/* Footer */}
        <div
          className="
            flex
            justify-end
            gap-3
            border-t
            border-slate-100
            pt-4
            dark:border-[#0d2336]
          "
        >
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>

          <Button type="button" disabled={!file || saving} onClick={onImport}>
            {saving ? (
              <span className="flex items-center gap-2">
                <CgSpinner className="animate-spin" />
                Importing...
              </span>
            ) : (
              "Import Leads"
            )}
          </Button>
        </div>
      </div>
    </Modal>
  );
}

/* ============================================================================
   LEAD DETAILS MODAL
============================================================================ */

function LeadDetailsModal({
  lead,
  isOpen,
  activities,
  activitiesLoading,
  saving,
  onClose,
  onEdit,
  onMarkDead,
  onConvert,
  onLogActivity,
}: {
  lead: Lead;
  isOpen: boolean;
  activities: LeadActivity[];
  activitiesLoading: boolean;
  saving: boolean;
  onClose: () => void;
  onEdit: () => void;
  onMarkDead: () => void;
  onConvert: () => void;
  onLogActivity: (payload: LogLeadActivityPayload) => Promise<boolean>;
}) {
  const details = getLeadDetails(lead);

  const [showActivityForm, setShowActivityForm] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setShowActivityForm(false);
    }
  }, [isOpen]);

  /* A different lead in the same drawer starts with a closed form, so a
     half-written note never carries over to somebody else's record. */
  useEffect(() => {
    setShowActivityForm(false);
  }, [lead.id]);

  if (!isOpen) return null;

  const isDead = lead.status === "LOST" || lead.stage === "dead";
  /* Index of this lead along the canonical NEW -> CONVERTED path.
     LOST is a terminal outcome shown in its own cell, not a step. */
  const pipelineIndex = LEAD_PIPELINE.findIndex(
    (step) => step.status === lead.status,
  );

  return (
    <div className="fixed inset-0 z-[100]">
      {/* BACKDROP */}

      <button
        type="button"
        aria-label="Close lead details"
        onClick={onClose}
        className="
          absolute
          inset-0
          bg-slate-950/45
          backdrop-blur-[2px]
        "
      />

      {/* DRAWER */}

      <aside
        className="
          absolute
          right-0
          top-0
          flex
          h-full
          w-full
          max-w-[560px]
          flex-col
          bg-white
          shadow-2xl
          dark:bg-[#051422]
        "
      >
        {/* HEADER */}

        <div
          className="
            flex
            h-[76px]
            shrink-0
            items-center
            justify-between
            border-b
            border-slate-200
            px-6
            dark:border-[#0d2336]
          "
        >
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={onClose}
              className="
                rounded-lg
                p-1
                text-slate-500
                transition
                hover:bg-slate-100
                hover:text-slate-800
                dark:hover:bg-[#071929]
              "
            >
              <FiX className="text-xl" />
            </button>

            <h2 className="text-[17px] font-normal text-[#141414] dark:text-white">
              Lead Details
            </h2>
          </div>

          <button
            type="button"
            onClick={onConvert}
            disabled={!canConvertLead(lead)}
            className="
              rounded-lg
              bg-[#1d2b45]
              px-4
              py-2.5
              text-xs
              font-bold
              text-white
              transition
              hover:bg-[#162238]
              disabled:cursor-not-allowed
              disabled:opacity-40
            "
          >
            Convert To Opportunity
          </button>
        </div>

        {/* STATUS PIPELINE */}

        <div
          className="
            grid
            shrink-0
            grid-cols-5
            border-b
            border-slate-200
            dark:border-[#0d2336]
          "
        >
          {LEAD_PIPELINE.map((step, index) => (
            <LeadStage
              key={step.status}
              label={step.label}
              active={!isDead && index === pipelineIndex}
              completed={!isDead && pipelineIndex > -1 && index < pipelineIndex}
              first={index === 0}
            />
          ))}

          <LeadStage label="Lost" active={isDead} completed={false} />
        </div>

        {/* CONTENT */}

        <div className="flex-1 overflow-y-auto">
          <div className="p-6">
            {/* LEAD HEADER */}

            <div className="flex items-start justify-between gap-4">
              <div className="flex min-w-0 items-center gap-4">
                {/* AVATAR */}

                <div
                  className="
                    relative
                    flex
                    h-20
                    w-20
                    shrink-0
                    items-center
                    justify-center
                    overflow-hidden
                    rounded-full
                    bg-slate-200
                    text-xl
                    font-bold
                    text-slate-500
                    dark:bg-[#0d2336]
                  "
                >
                  {getInitials(details.contactName || lead.title)}

                  <span
                    className="
                      absolute
                      bottom-1
                      right-1
                      h-5
                      w-5
                      rounded-full
                      border-2
                      border-white
                      bg-emerald-500
                      dark:border-[#051422]
                    "
                  />
                </div>

                <div className="min-w-0">
                  <h3 className="truncate text-xl font-semibold text-slate-900 dark:text-white">
                    {details.contactName || getLeadDisplayName(lead)}
                  </h3>

                  <p className="mt-0.5 text-sm text-slate-700 dark:text-slate-300">
                    {details.designation || "Lead"}{" "}
                    {details.organizationName
                      ? `@ ${details.organizationName}`
                      : ""}
                  </p>

                  <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
                    {details.email && (
                      <span className="flex items-center gap-1">
                        <FiMail />
                        {details.email}
                      </span>
                    )}

                    {details.mobileNumber && (
                      <span className="flex items-center gap-1">
                        <FiPhone />
                        {details.mobileNumber}
                      </span>
                    )}
                  </div>

                  {(details.state || details.city) && (
                    <p className="mt-1 flex items-center gap-1 text-[11px] text-slate-400">
                      <FiMapPin />
                      {details.city
                        ? `${details.city}${
                            details.state ? `, ${details.state}` : ""
                          }`
                        : details.state}
                    </p>
                  )}
                </div>
              </div>

              {/* ACTION BUTTONS */}

              {/* The three-dot menu that sat here is gone: Edit Lead and
                  Mark Dead are in the footer, and the remaining status moves
                  belong to the Log Activity form, which also captures why
                  the lead moved. */}
              <div className="relative flex shrink-0 items-center gap-2">
                <button
                  type="button"
                  className="
                    flex
                    h-9
                    w-9
                    items-center
                    justify-center
                    rounded-lg
                    border
                    border-slate-200
                    bg-white
                    text-slate-600
                    shadow-sm
                    hover:bg-slate-50
                    dark:border-[#0d2336]
                    dark:bg-[#071929]
                    dark:text-slate-300
                  "
                >
                  <FiMessageSquare />
                </button>

              </div>
            </div>

            {/* ACTIVITY HISTORY */}

            <div className="mt-8">
              <div className="mb-4 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-800 dark:text-white">
                  Activity History
                </h3>

                <button
                  type="button"
                  onClick={() => setShowActivityForm((value) => !value)}
                  className="
                    text-[11px]
                    font-medium
                    text-slate-500
                    hover:text-primary
                    dark:text-slate-400
                  "
                >
                  {showActivityForm ? "Cancel" : "+ Log Activity"}
                </button>
              </div>

              {showActivityForm && (
                <LogActivityForm
                  lead={lead}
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

              <div className="relative pl-5">
                {/* TIMELINE */}

                <div
                  className="
                    absolute
                    bottom-1
                    left-[4px]
                    top-1
                    w-px
                    bg-slate-200
                    dark:bg-[#0d2336]
                  "
                />

                {activitiesLoading ? (
                  <div className="flex items-center gap-2 py-6 text-[11px] font-semibold text-slate-400">
                    <CgSpinner className="animate-spin text-base" />
                    Loading activity...
                  </div>
                ) : activities.length ? (
                  <div className="space-y-5">
                    {activities.map((activity, index) => (
                      <ActivityTimelineCard
                        key={activity.id || `${activity.created_at}-${index}`}
                        title={activity.action}
                        description={activity.description}
                        date={activity.created_at}
                        author={activity.created_by_name}
                        active={index === 0}
                      />
                    ))}
                  </div>
                ) : (
                  /* Only reached for a lead raised before the history table
                     existed and never touched since. */
                  <div className="space-y-5">
                    <ActivityTimelineCard
                      title="Lead Created"
                      description={
                        details.remarks || "Lead was registered in the CRM."
                      }
                      date={lead.created_at}
                      active
                    />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* FOOTER ACTIONS */}

        <div
          className="
            flex
            shrink-0
            items-center
            gap-3
            border-t
            border-slate-200
            bg-white
            px-6
            py-4
            dark:border-[#0d2336]
            dark:bg-[#051422]
          "
        >
          <button
            type="button"
            onClick={onEdit}
            className="
              flex
              flex-1
              items-center
              justify-center
              gap-2
              rounded-lg
              border
              border-slate-200
              bg-white
              py-3
              text-xs
              font-bold
              text-slate-700
              transition
              hover:bg-slate-50
              dark:border-[#0d2336]
              dark:bg-[#071929]
              dark:text-slate-200
              dark:hover:bg-[#0b2034]
            "
          >
            <FiEdit3 />
            Edit Lead
          </button>

          <button
            type="button"
            onClick={onMarkDead}
            disabled={saving || !canAdvanceLead(lead, "LOST")}
            className="
              flex
              flex-1
              items-center
              justify-center
              gap-2
              rounded-lg
              border
              border-rose-200
              bg-white
              py-3
              text-xs
              font-bold
              text-rose-500
              transition
              hover:bg-rose-50
              disabled:cursor-not-allowed
              disabled:opacity-40
              dark:border-rose-900/40
              dark:bg-[#071929]
              dark:hover:bg-rose-950/20
            "
          >
            <FiXCircle />
            Mark Dead
          </button>
        </div>
      </aside>
    </div>
  );
}

/* ============================================================================
   LOG ACTIVITY FORM
============================================================================ */

/* Opens under the Activity History heading. Status and remarks are submitted
   together so the timeline records why a lead moved, not just that it did. */
function LogActivityForm({
  lead,
  saving,
  onCancel,
  onSubmit,
}: {
  lead: Lead;
  saving: boolean;
  onCancel: () => void;
  onSubmit: (payload: LogLeadActivityPayload) => Promise<boolean>;
}) {
  const leadId = lead.id;
  const leadStatus = lead.status;

  const nextStatuses = logActivityStatuses(leadStatus);

  /* Default to the step forward rather than to "no change": moving the lead
     on is what this form is opened for most of the time. */
  const [status, setStatus] = useState(nextStatuses[0] || "");
  const [remarks, setRemarks] = useState("");

  /* Reset once the lead moves, so the select is never left offering a step
     that has already been taken. */
  useEffect(() => {
    setStatus(logActivityStatuses(leadStatus)[0] || "");
    setRemarks("");
  }, [leadId, leadStatus]);

  const handleSubmit = async (event: FormEvent) => {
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
      className="
        mb-5
        rounded-xl
        border
        border-slate-200
        bg-slate-50/70
        p-4
        dark:border-[#0d2336]
        dark:bg-[#071929]
      "
    >
      <div className="mb-3">
        <label className="mb-1.5 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
          Move Status To
        </label>

        <div className="relative">
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="
              h-10
              w-full
              appearance-none
              rounded-lg
              border
              border-slate-200
              bg-white
              px-3
              pr-9
              text-xs
              text-slate-700
              outline-none
              focus:border-primary
              focus:ring-2
              focus:ring-primary/10
              dark:border-[#0d2336]
              dark:bg-[#051422]
              dark:text-white
            "
          >
            {/* Always available, so the form can also be used to record a
                call or a note without moving the lead on. */}
            <option value="">Keep as {leadStatusLabel(lead.status)}</option>

            {nextStatuses.map((next) => (
              <option key={next} value={next}>
                {leadStatusLabel(next)}
              </option>
            ))}
          </select>

          <FiChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
        </div>

        {!nextStatuses.length && (
          <p className="mt-1.5 text-[10px] text-slate-400">
            This lead is {leadStatusLabel(lead.status)} and cannot move
            further. You can still log a note against it.
          </p>
        )}
      </div>

      <div>
        <label className="mb-1.5 block text-[11px] font-semibold text-slate-600 dark:text-slate-400">
          Remarks
        </label>

        <textarea
          rows={3}
          value={remarks}
          onChange={(event) => setRemarks(event.target.value)}
          placeholder="What happened? e.g. Discussed technical specs and power requirements."
          className="
            w-full
            resize-none
            rounded-lg
            border
            border-slate-200
            bg-white
            p-3
            text-xs
            text-slate-800
            outline-none
            focus:border-primary
            focus:ring-2
            focus:ring-primary/10
            dark:border-[#0d2336]
            dark:bg-[#051422]
            dark:text-white
          "
        />
      </div>

      <div className="mt-3 flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="
            rounded-lg
            px-3
            py-2
            text-[11px]
            font-bold
            text-slate-500
            hover:text-slate-800
            dark:hover:text-white
          "
        >
          Cancel
        </button>

        <button
          type="submit"
          disabled={saving || (!status && !remarks.trim())}
          className="
            flex
            items-center
            gap-2
            rounded-lg
            bg-[#1d2b45]
            px-4
            py-2
            text-[11px]
            font-bold
            text-white
            transition
            hover:bg-[#162238]
            disabled:cursor-not-allowed
            disabled:opacity-40
          "
        >
          {saving && <CgSpinner className="animate-spin" />}
          {saving ? "Saving..." : "Submit"}
        </button>
      </div>
    </form>
  );
}

function LeadStage({
  label,
  active,
  completed,
  first,
}: {
  label: string;
  active?: boolean;
  completed?: boolean;
  first?: boolean;
}) {
  return (
    <div
      className={`
        flex
        h-8
        items-center
        justify-center
        gap-1.5
        border-r
        border-slate-200
        text-[10px]
        font-medium
        dark:border-[#0d2336]
        ${
          active
            ? "bg-amber-50 text-slate-700 dark:bg-amber-950/20 dark:text-slate-200"
            : completed
              ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-950/20"
              : "bg-white text-slate-500 dark:bg-[#051422] dark:text-slate-400"
        }
        ${first ? "" : ""}
      `}
    >
      <span
        className={`
          flex
          h-3
          w-3
          items-center
          justify-center
          rounded-full
          border
          text-[7px]
          ${
            completed
              ? "border-emerald-500 bg-emerald-500 text-white"
              : active
                ? "border-amber-500 text-amber-500"
                : "border-slate-300 text-slate-400 dark:border-slate-600"
          }
        `}
      >
        {completed ? "✓" : ""}
      </span>

      {label}
    </div>
  );
}

function ActivityTimelineCard({
  title,
  description,
  date,
  author,
  active = false,
}: {
  title: string;
  description?: string;
  date?: string;
  author?: string | null;
  active?: boolean;
}) {
  return (
    <div className="relative">
      {/* TIMELINE DOT */}

      <span
        className={`
          absolute
          -left-[25px]
          top-2
          h-2.5
          w-2.5
          rounded-full
          border-2
          border-white
          dark:border-[#051422]
          ${active ? "bg-[#1d2b45]" : "bg-slate-200 dark:bg-slate-600"}
        `}
      />

      {/* CARD */}

      <div
        className="
          rounded-xl
          border
          border-slate-200
          bg-white
          px-4
          py-3
          shadow-sm
          dark:border-[#0d2336]
          dark:bg-[#071929]
        "
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-xs font-bold text-slate-800 dark:text-white">
            {title}
          </p>

          <span className="shrink-0 text-[9px] text-slate-400">
            {formatActivityStamp(date)}
          </span>
        </div>

        {description && (
          <p className="mt-1.5 max-w-[90%] text-[11px] leading-5 text-slate-500 dark:text-slate-400">
            {description}
          </p>
        )}

        {date && (
          <p className="mt-1.5 flex items-center gap-1 text-[9px] text-slate-400">
            <FiCalendar />
            {formatActivityDateTime(date)}
            {author ? ` • ${author}` : ""}
          </p>
        )}
      </div>
    </div>
  );
}

/* ============================================================================
   UI COMPONENTS
============================================================================ */

function StatusBadge({ status, stage }: { status: string; stage: string }) {
  /* Leads carry a legacy `stage` alongside the canonical status; fall back to
     it so older rows still render, then let the shared pill pick the colour so
     the badge matches Opportunity and Sales Order. */
  const canonical =
    status ||
    (stage === "dead"
      ? "LOST"
      : stage === "opportunity" || stage === "quotation"
        ? "CONVERTED"
        : "NEW");

  return <StatusPill status={canonical} />;
}
function TableHeader({ label }: { label: string }) {
  return (
    <span className="flex items-center gap-2">
      {label}

      <span className="flex flex-col leading-[6px] text-slate-300">
        <span>⌃</span>
        <span>⌄</span>
      </span>
    </span>
  );
}

function FilterChip({ label }: { label: string }) {
  return (
    <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 text-[10px] font-semibold text-slate-600 dark:bg-[#071929] dark:text-slate-300">
      {label}
    </span>
  );
}

function FilterField({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-xs font-semibold text-slate-500">
        {label}
      </label>

      {children}
    </div>
  );
}

function DateFilterInput({
  value,
  min,
  max,
  onChange,
}: {
  value: string;
  /** Earliest date the picker offers - the From date, on the To field. */
  min?: string;
  /** Latest date the picker offers - the To date, on the From field. */
  max?: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="relative">
      <FiCalendar className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />

      <input
        type="date"
        value={value}
        min={min || undefined}
        max={max || undefined}
        onChange={(event) => onChange(event.target.value)}
        className="
          h-11
          w-full
          rounded-xl
          border
          border-slate-200
          bg-white
          pl-10
          pr-3
          text-xs
          text-slate-700
          outline-none
          focus:border-primary
          focus:ring-2
          focus:ring-primary/10
          dark:border-[#0d2336]
          dark:bg-[#071929]
          dark:text-white
        "
      />
    </div>
  );
}

function SelectInput({
  value,
  onChange,
  options,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  options: Array<
    | string
    | {
        value: string;
        label: string;
      }
  >;
  placeholder: string;
}) {
  return (
    <div className="relative">
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="
          h-11
          w-full
          appearance-none
          rounded-xl
          border
          border-slate-200
          bg-white
          px-3
          pr-9
          text-xs
          text-slate-700
          outline-none
          focus:border-primary
          focus:ring-2
          focus:ring-primary/10
          dark:border-[#0d2336]
          dark:bg-[#071929]
          dark:text-white
        "
      >
        <option value="">{placeholder}</option>

        {options.map((option) => {
          const item =
            typeof option === "string"
              ? {
                  value: option,
                  label: option,
                }
              : option;

          return (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          );
        })}
      </select>

      <FiChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-slate-400" />
    </div>
  );
}

/* Form field look from the design: white, 39px, light grey border. */
const filterInput = `
  h-[39px]
  w-full
  rounded-lg
  border
  border-[#d1d1d1]
  bg-white
  px-3
  text-[13px]
  text-[#141414]
  outline-none
  focus:border-[#243454]
  focus:ring-1
  focus:ring-[#243454]/20
  dark:border-[#0d2336]
  dark:bg-[#071929]
  dark:text-white
`;

/* The shared Input keeps its own classes elsewhere; these win on this form. */
const formInputOverride =
  "h-[39px]! rounded-lg! border-[#d1d1d1]! px-3! text-[13px]! text-[#141414]! placeholder:text-[#a9a9a9]! dark:border-[#0d2336]! dark:text-white!";

/**
 * The override above, with the border reddened when the field is wrong.
 *
 * The grey border is marked important, so a second important rule beside
 * it is settled by the order of the generated stylesheet rather than by
 * the order written here - appending one leaves the field grey. Taking
 * the grey token out removes the contest instead of entering it.
 */
function fieldOverride(error?: string) {
  if (!error) return formInputOverride;

  return `${formInputOverride
    .replace("border-[#d1d1d1]!", "")
    .replace("dark:border-[#0d2336]!", "")} border-rose-400! dark:border-rose-400!`;
}

function FormInput({
  label,
  value,
  onChange,
  required,
  placeholder,
  type = "text",
  error,
  hint,
  inputMode,
  onBlur,
  transform,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  placeholder?: string;
  type?: string;
  /** Shown under the field, and reddens its border. */
  error?: string;
  /** Shown under the field when there is nothing wrong with it. */
  hint?: string;
  inputMode?: "text" | "numeric" | "tel" | "email";
  onBlur?: () => void;
  /** Settles what the field may hold, per keystroke. */
  transform?: (value: string) => string;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-xs text-[#777777] dark:text-slate-400">
        {label}

        {required && <span className="ml-0.5">*</span>}
      </label>

      <Input
        className={fieldOverride(error)}
        type={type}
        value={value}
        /* The asterisk used to be the whole of it - the control itself
           was never marked, so a form could be submitted with every
           starred field empty. */
        required={required}
        inputMode={inputMode}
        aria-invalid={Boolean(error)}
        placeholder={placeholder || `Enter ${label.toLowerCase()}`}
        onBlur={onBlur}
        onChange={(event) =>
          onChange(transform ? transform(event.target.value) : event.target.value)
        }
      />

      {error ? (
        <p className="mt-1 text-[11px] text-rose-500">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-[11px] text-[#a9a9a9]">{hint}</p>
      ) : null}
    </div>
  );
}

function FormSelect({
  label,
  value,
  onChange,
  options,
  required,
  allowCustom = false,
  disabled = false,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: string[];
  required?: boolean;
  allowCustom?: boolean;
  /** Greyed out until whatever it depends on has been chosen. */
  disabled?: boolean;
  placeholder?: string;
}) {
  const isCustom = allowCustom && value && !options.includes(value);

  return (
    <div>
      <label className="mb-1.5 block text-xs text-[#777777] dark:text-slate-400">
        {label}

        {required && <span className="ml-0.5">*</span>}
      </label>

      <div className="relative">
        <select
          value={isCustom ? "" : value}
          required={required}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className={`
            ${filterInput}
            appearance-none
            pr-9
            disabled:cursor-not-allowed
            disabled:opacity-60
          `}
        >
          <option value="">{placeholder || `Select ${label}`}</option>

          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>

        <FiChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#141414] dark:text-slate-400" />
      </div>

      {/* {allowCustom && (
        <input
          value={isCustom ? value : ""}
          onChange={(event) => onChange(event.target.value)}
          placeholder="Or enter custom state"
          className={`
            ${filterInput}
            mt-2
          `}
        />
      )} */}
    </div>
  );
}

function UserSelect({
  label,
  value,
  users,
  onChange,
  required,
}: {
  label: string;
  value: string;
  users: User[];
  onChange: (value: string) => void;
  required?: boolean;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-xs text-[#777777] dark:text-slate-400">
        {label}

        {required && <span className="ml-0.5">*</span>}
      </label>

      <div className="relative">
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className={`${filterInput} appearance-none pr-9`}
        >
          <option value="">Select Assigned To</option>

          {users.map((user) => (
            <option key={user.id} value={user.id}>
              {getUserName(user)}
            </option>
          ))}
        </select>

        <FiChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[#141414] dark:text-slate-400" />
      </div>
    </div>
  );
}

function DocumentField({
  label,
  value,
  onChange,
  onFile,
  file,
  uploading,
  onRemove,
  error,
  onBlur,
  transform,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  onFile: (event: ChangeEvent<HTMLInputElement>) => void;
  /** This field's uploaded document, shown in place of Upload Doc. */
  file?: StoredAttachment;
  uploading?: boolean;
  onRemove: () => void;
  error?: string;
  onBlur?: () => void;
  transform?: (value: string) => string;
}) {
  return (
    <div>
      <label className="mb-1.5 block text-xs text-[#777777] dark:text-slate-400">
        {label}
      </label>

      <div className="grid grid-cols-[minmax(0,1fr)_150px] gap-3">
        <Input
          className={fieldOverride(error)}
          value={value}
          aria-invalid={Boolean(error)}
          onBlur={onBlur}
          onChange={(event) =>
            onChange(transform ? transform(event.target.value) : event.target.value)
          }
          placeholder={`Enter ${label}`}
        />

        <DocumentSlot
          label={label}
          file={file}
          uploading={uploading}
          onFile={onFile}
          onRemove={onRemove}
          emptyClassName="flex h-[39px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-dashed border-[#c4c4c4] px-3 text-[13px] font-medium text-[#a9a9a9] hover:bg-slate-50 dark:border-[#0d2336] dark:hover:bg-[#071929]"
          filledClassName="flex h-[39px] min-w-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2.5 text-[12px] dark:border-[#0d2336] dark:bg-[#0b2034]"
        />
      </div>

      {error && <p className="mt-1 text-[11px] text-rose-500">{error}</p>}
    </div>
  );
}

function DropdownMenu({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`
        absolute
        right-0
        top-full
        z-50
        mt-2
        w-52
        rounded-2xl
        border
        border-slate-200
        bg-white
        p-1.5
        shadow-2xl
        dark:border-[#0d2336]
        dark:bg-[#051422]
        ${className}
      `}
    >
      {children}
    </div>
  );
}

function DropdownButton({
  icon,
  children,
  onClick,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="
        flex
        w-full
        items-center
        gap-3
        rounded-xl
        px-3
        py-2.5
        text-left
        text-xs
        font-semibold
        text-slate-700
        hover:bg-slate-100
        dark:text-slate-200
        dark:hover:bg-[#071929]
      "
    >
      {icon}
      {children}
    </button>
  );
}

function RowAction({
  icon,
  children,
  onClick,
  danger,
  success,
  disabled,
}: {
  icon: ReactNode;
  children: ReactNode;
  onClick: () => void;
  danger?: boolean;
  success?: boolean;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`
        flex
        w-full
        items-center
        gap-2
        rounded-lg
        px-3
        py-2
        text-left
        text-xs
        font-semibold
        hover:bg-slate-100
        disabled:cursor-not-allowed
        disabled:opacity-40
        dark:hover:bg-[#071929]
        ${
          danger
            ? "text-rose-500"
            : success
              ? "text-emerald-600"
              : "text-slate-700 dark:text-slate-200"
        }
      `}
    >
      {icon}
      {children}
    </button>
  );
}

function EmptyLeads() {
  return (
    <div className="flex min-h-[420px] flex-col items-center justify-center gap-3">
      <div
        className="
          rounded-2xl
          bg-slate-100
          p-4
          text-slate-400
          dark:bg-[#071929]
        "
      >
        <FiUser className="text-3xl" />
      </div>

      <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
        No Leads Found
      </p>

      <p className="text-xs text-slate-400">
        Try changing your search or filters.
      </p>
    </div>
  );
}
