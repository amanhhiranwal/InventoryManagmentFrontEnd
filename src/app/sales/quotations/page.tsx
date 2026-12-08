"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { formatRupees } from "@/lib/money";

import { useRouter, useSearchParams } from "next/navigation";
import { useUIStore } from "@/lib/store/ui.store";
import {
  addressErrors,
  capMobile,
  capPinFor,
  emailError,
  mobileError,
  summariseProblems,
} from "@/lib/fieldChecks";

import {
  LIST_TABLE,
  ListPage,
  ListPageHeader,
  ListToolbar,
  PrimaryAction,
  StatGrid,
  TableCard,
  Th,
} from "@/components/crm/ListPageShell";
import ListActionsMenu, {
  ExportColumn,
} from "@/components/crm/ListActions";
import StatCard from "@/components/crm/StatCard";
import { percentChange } from "@/components/crm/kpiChange";
import Pagination from "@/components/crm/Pagination";
import { StatusPill } from "@/components/crm/Pill";
import { FormCard, FormSectionBlock, BillingShippingHeader } from "@/components/crm/FormCard";
import AmountInput, {
  resolveAmount,
  type AmountMode,
} from "@/components/crm/AmountInput";
import {
  LineDiscountInput,
  LineSellingPriceInput,
} from "@/features/pricing/LinePriceInputs";
import {
  StoredAttachment,
  uploadAttachments,
} from "@/features/attachments/attachments.api";
import { formatPercent, sellingPriceFor } from "@/features/pricing/lineMath";
import {
  upliftFor,
  useWarrantyRates,
  useWarrantyTerms,
  type WarrantyRatesBySku,
  type WarrantyTermOption,
} from "@/features/pricing/warrantyTerms";
import RichTextEditor, {
  htmlToText,
  textToHtml,
} from "@/components/crm/RichTextEditor";
import SearchableSelect from "@/components/ui/SearchableSelect";
import {
  getInventoryCompaniesApi,
  type ScopeCompany,
} from "@/features/inventory/api/inventory.api";
import {
  PRICE_TYPE,
  type PriceType,
  previewApprovalApi,
  requestApprovalApi,
} from "@/features/approvals/api/approvals.api";
import FormPageHeader, {
  CancelButton,
  DraftButton,
} from "@/components/crm/FormPageHeader";

import {
  PRICE_BASIS,
  missingDtp,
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

import {
  createQuotationApi,
  getQuotationApi,
  getQuotationSenderApi,
  getQuotationsApi,
  getQuotationsPageApi,
  saveQuotationEmailDraftApi,
  sendQuotationApi,
  downloadQuotationPdfApi,
  updateQuotationApi,
  updateQuotationStatusApi,
  nextQuotationStatuses,
  quotationStatusLabel,
  QUOTATION_STATUS,
  type QuotationAddress,
  type QuotationAttachment,
  type QuotationItem,
  type QuotationModel,
  type QuotationSender,
  type QuotationStatus,
} from "@/features/quotations/api/quotations.api";

import {
  getOpportunitiesApi,
  type OpportunityModel,
} from "@/features/opportunities/api/opportunities.api";

import { getUsersApi } from "@/features/users/api/users.api";
import { getStatesApi, type StateModel } from "@/features/locations/api/locations.api";
import { getCustomerTypesApi, type CustomerTypeModel } from "@/features/inventory/api/inventory.api";

import {
  FiPlus,
  FiSearch,
  FiX,
  FiInfo,
  FiMapPin,
  FiFileText,
  FiPackage,
  FiShield,
  FiTrash2,
  FiDownload,
  FiMail,
  FiMoreVertical,
  FiSend,
  FiGrid,
  FiBookmark,
  FiMinus,
  FiUser,
  FiEdit2,
  FiCheck,
} from "react-icons/fi";

import { CgSpinner } from "react-icons/cg";
import { OrderSummaryIcon, ProductItemsIcon } from "@/components/icons/SectionIcons";
import { SortTh, useTableSort } from "@/components/crm/sort";
import { RowMenu } from "@/components/crm/RowMenu";
import { useShowThenRefresh } from "@/lib/requestMemory";

/** The columns the proposal list can be ordered by. */
type QuotationSortKey =
  | "id"
  | "organization"
  | "opportunity"
  | "value"
  | "assigned"
  | "date"
  | "status";

/* ============================================================================
   TYPES
============================================================================ */

interface LineItem {
  key: string;
  productId: string;
  product: string;
  model: string;
  sku: string;
  /** HSN for goods, SAC for a service, carried from the product. */
  hsn: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  tax: number;
  /** The warranty term quoted on this line, by name. What it costs is
      decided by Masters and applied on the server, never here. */
  warrantyTerm: string;
  /** The price list's figure; ``unitPrice`` is above it only when marked up. */
  listPrice?: number;
  /** Sold above the list price: the unit price is the selling price, and
      the line takes no discount. */
  markedUp?: boolean;
  /** AI taken on this Interactive Flat Panel; charged on the AI line. */
  ai?: boolean;
}

interface AddressState {
  street: string;
  state: string;
  city: string;
  country: string;
  zipCode: string;
}

type AttachmentState = StoredAttachment;

interface TermState {
  label: string;
  checked: boolean;
}

interface QuotationFilters {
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

const EMPTY_ADDRESS: AddressState = {
  street: "",
  state: "",
  city: "",
  country: "",
  zipCode: "",
};

const EMPTY_FILTERS: QuotationFilters = {
  dateFrom: "",
  dateTo: "",
  customerType: "",
  assignedTo: "",
  status: "",
  state: "",
};

/** The status moves a person makes, as against the ones that happen.
 *
 *  Expired is reached by the validity date going by, not by anybody
 *  choosing it, so it is not offered in the row menu. */
function manualStatuses(status?: string | null): QuotationStatus[] {
  return nextQuotationStatuses(status).filter(
    (next) => next !== QUOTATION_STATUS.EXPIRED,
  );
}

/** Status tabs, matching the canonical vocabulary on the backend. */
const STATUS_TABS: { label: string; value: "All" | QuotationStatus }[] = [
  { label: "All", value: "All" },
  { label: "Draft", value: QUOTATION_STATUS.DRAFT },
  { label: "Sent", value: QUOTATION_STATUS.SENT },
  /* Accepted and Rejected are gone: nothing sets them any more, so the
     two tabs only ever read (0) and invited somebody to go looking for
     a step that does not exist. Expired stays - the server lapses a
     proposal once its validity date passes. */
  { label: "Expired", value: QUOTATION_STATUS.EXPIRED },
];

/** Default Statutory & Operational Clauses on the create form. */
const DEFAULT_TERMS: TermState[] = [
  {
    label:
      "Taxes & Duties: Prices indicated are exclusive of GST. Prevailing GST (18% / 28%) will be charged at actual rate on date of invoice.",
    checked: true,
  },
  {
    label:
      "Offer Validity: This Proposal remains firm for 30 calendar days from issue date. Subject to reconfirmation thereafter.",
    checked: true,
  },
  {
    label:
      "Inspection & FAT: Factory Acceptance Testing (FAT) to be conducted by client engineers at our works prior to dispatch.",
    checked: true,
  },
  {
    label:
      "Liquidated Damages (LD): Penalty clause capped at 0.5% per week of delay, subject to an overall ceiling of 5% contract value.",
    checked: true,
  },
];

/** Toggles in the Send Quotation dialog. */
const SEND_OPTIONS: { key: SendOptionKey; label: string }[] = [
  { key: "track_opens", label: "Track Email Opens (Read Receipt)" },
  { key: "alert_on_download", label: "Instant Alert on Proposal PDF Download" },
  { key: "attach_gst_audit_trail", label: "Attach GST Digital Signature Audit Trail" },
  { key: "notify_lead_owner", label: "Notify Lead Owner upon Client Interaction" },
];

type SendOptionKey =
  | "track_opens"
  | "alert_on_download"
  | "attach_gst_audit_trail"
  | "notify_lead_owner";

const ROWS_PER_PAGE = 10;

/* ============================================================================
   HELPERS
============================================================================ */

const money = (value: number | null | undefined) =>
  `₹${Number(value || 0).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`;

/** The KPI cards used to read "₹52.4 L"; they show the figure in full. */
const compactMoney = formatRupees;

function formatDate(value?: string | null) {
  if (!value) return "—";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "—";

  return date.toLocaleDateString("en-GB").replace(/\//g, "/");
}

/** Today, as a yyyy-mm-dd value for a date input. */
function todayInput() {
  return new Date().toISOString().slice(0, 10);
}

/** Default offer validity: 30 days out, matching the form's label. */
function validityInput() {
  return validityFor(todayInput());
}

/** Thirty days after whatever the proposal is dated, as the label says. */
function validityFor(proposalDate: string): string {
  const start = proposalDate ? new Date(proposalDate) : new Date();

  // An unparseable date falls back to thirty days from today rather than
  // writing "Invalid Date" into the field.
  const from = Number.isNaN(start.getTime()) ? new Date() : start;

  return new Date(from.getTime() + 30 * 86400000).toISOString().slice(0, 10);
}

function toInputDate(value?: string | null) {
  if (!value) return "";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "";

  return date.toISOString().slice(0, 10);
}

function getInitials(name?: string | null) {
  if (!name) return "NA";

  return name
    .split(" ")
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

/**
 * Mirrors compute_totals in app/services/quotation_service.py so the form can
 * show live figures while typing. The backend recomputes on save, and its
 * values are what get stored - this is only for immediate feedback.
 */
function computeTotals(
  items: LineItem[],
  warrantyRates: WarrantyRatesBySku,
  charges: {
    discountMode: AmountMode;
    discountInput: number | null;
    orcMode: AmountMode;
    orcInput: number;
    freight: number;
    installation: number;
    gstPercent: number;
    advancePercent: number;
  },
) {
  const {
    discountMode,
    discountInput,
    orcMode,
    orcInput,
    freight,
    installation,
    gstPercent,
    advancePercent,
  } = charges;

  let subtotal = 0;
  let lineDiscount = 0;

  for (const item of items) {
    /* Extended cover is part of the line, as it is on the server: the
       figure on screen has to be the figure the document will carry. */
    const cover = upliftFor(
      warrantyRates,
      item.sku,
      item.warrantyTerm,
      item.unitPrice || 0,
      item.quantity || 0,
    );

    const lineTotal = (item.quantity || 0) * (item.unitPrice || 0) + cover;

    subtotal += lineTotal;
    lineDiscount += (lineTotal * (item.discount || 0)) / 100;
  }

  /* A discount typed into the summary overrides the per-line total, and can
     never exceed what is being discounted. */
  const typedDiscount =
    discountInput === null
      ? lineDiscount
      : resolveAmount(discountInput, discountMode, subtotal);

  const discountAmount = Math.max(0, Math.min(typedDiscount, subtotal));

  const orcAmount = resolveAmount(orcInput, orcMode, subtotal);
  const orcPercent = subtotal ? (orcAmount / subtotal) * 100 : 0;

  /* The client pays the discounted price, plus delivery and installation.
     The discount is applied but never itemised on a quotation, and the ORC
     is left out altogether - it is a commission the company pays out, not
     something the client is charged. Both are itemised on the sales order.
     Mirrors compute_totals on the backend. */
  const taxableAmount = subtotal - discountAmount + freight + installation;

  const gstAmount = (taxableAmount * gstPercent) / 100;
  const totalPayable = taxableAmount + gstAmount;
  const advanceAmount = (totalPayable * advancePercent) / 100;

  return {
    subtotal,
    discountAmount,
    orcPercent,
    orcAmount,
    freight,
    installation,
    taxableAmount,
    gstAmount,
    totalPayable,
    advanceAmount,
    onDeliveryAmount: totalPayable - advanceAmount,
  };
}

/**
 * How the total's tax is described in the email.
 *
 * Total Payable = taxable amount + GST, so the figure is inclusive; this
 * states the actual amount and rate held on the quotation rather than
 * assuming 18%, and says nothing at all when no GST applies.
 */
function gstClause(quotation: QuotationModel) {
  const percent = Number(quotation.gst_percent || 0);

  if (percent <= 0) return " (GST not applicable)";

  const amount = Number(quotation.gst_amount || 0);
  const rate = `${Number(percent.toFixed(2))}%`;

  return amount > 0
    ? ` (inclusive of ${money(amount)} GST at ${rate})`
    : ` (inclusive of ${rate} GST)`;
}

/** The payment split in words, as it reads on the PDF and in the email. */
function paymentTerms(quotation: QuotationModel): string[] {
  const advance = Number(quotation.advance_percent || 0);
  const total = Number(quotation.total_payable || 0);
  const advanceAmount = Number(
    quotation.advance_amount || (total * advance) / 100,
  );
  const onDelivery = Number(
    quotation.on_delivery_amount || total - advanceAmount,
  );

  return [
    `${advance}% advance with the purchase order — ${money(advanceAmount)}`,
    `${100 - advance}% against delivery — ${money(onDelivery)}`,
  ];
}

function splitAddresses(raw: string) {
  return raw
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/* ============================================================================
   PAGE
============================================================================ */

export default function QuotationPage() {
  const { addToast } = useUIStore();

  const router = useRouter();
  const searchParams = useSearchParams();

  const [quotations, setQuotations] = useState<QuotationModel[]>([]);
  const [opportunities, setOpportunities] = useState<OpportunityModel[]>([]);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [states, setStates] = useState<StateModel[]>([]);
  const [customerTypes, setCustomerTypes] = useState<CustomerTypeModel[]>([]);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);

  const [pageMode, setPageMode] = useState<"list" | "create">("list");

  /* Set when the detail page sent us here to edit an existing quotation; the
     form then saves through the update endpoint instead of raising a second
     quotation. */
  const [editingId, setEditingId] = useState<number | null>(null);

  const [search, setSearch] = useState("");
  const [statusTab, setStatusTab] = useState<"All" | QuotationStatus>("All");
  const [currentPage, setCurrentPage] = useState(1);

  /* How many proposals match, and the figures across the top - counted
     by the server over the whole list rather than over this page. */
  const [totalQuotations, setTotalQuotations] = useState(0);
  const [quotationSummary, setQuotationSummary] = useState<
    Record<string, { count?: number; value?: number; this_month: number; last_month: number }>
  >({});

  const [appliedSearch, setAppliedSearch] = useState("");

  const [showFilter, setShowFilter] = useState(false);
  const [filters, setFilters] = useState<QuotationFilters>(EMPTY_FILTERS);
  const [draftFilters, setDraftFilters] = useState<QuotationFilters>(EMPTY_FILTERS);

  const [rowMenuId, setRowMenuId] = useState<number | null>(null);

  /* The buttons the row menus hang from; the panel is drawn into the
     body and needs their place on screen. */
  const rowMenuAnchors = useRef<Record<string, HTMLButtonElement | null>>({});

  /* ---- create form ---- */
  const [opportunityId, setOpportunityId] = useState<number | null>(null);

  /* Who is buying. Carried from the opportunity, and the one thing that
     decides which price list this proposal is written against: an End
     Customer is quoted ECP, everybody else is bought through at the fixed
     DTP. It replaced a Price Type dropdown here, which asked the
     salesperson a question the customer record already answers. */
  const [customerTypeName, setCustomerTypeName] = useState("");
  const [opportunityName, setOpportunityName] = useState("");
  const [organizationName, setOrganizationName] = useState("");
  const [contactName, setContactName] = useState("");
  const [designation, setDesignation] = useState("");
  const [mobileNumber, setMobileNumber] = useState("");
  const [email, setEmail] = useState("");
  const [assignedToId, setAssignedToId] = useState("");
  /* Lazy initialisers: reading the clock during render would produce a new
     value on every re-render. */
  const [quotationDate, setQuotationDate] = useState(() => todayInput());
  const [validationDate, setValidationDate] = useState(() => validityInput());

  const [billing, setBilling] = useState<AddressState>(EMPTY_ADDRESS);
  const [shipping, setShipping] = useState<AddressState>(EMPTY_ADDRESS);
  const [sameAsBilling, setSameAsBilling] = useState(false);

  const [rawItems, setItems] = useState<LineItem[]>([]);
  /* What the table shows, totals and saves: each warranty line's quantity
     follows the products on its term, so it is never typed. */
  const items = useMemo(
    () => alignAiLine(alignWarrantyLines(rawItems, (item) => item.sku), (item) => item.sku),
    [rawItems],
  );
  const [editingItemKey, setEditingItemKey] = useState<string | null>(null);

  /* Discount stays null until the user overrides it, so an untouched form
     keeps deriving the total from the per-line discounts. */
  /* Discount and ORC never reach the client's quotation, but they are
     what the approval chain is about: who has to sign depends on how much
     margin is being given away, and on whether this is an end customer
     price or a dealer transfer price. */
  /* Which of our companies is selling. One installation can run several,
     and the proposal goes out on that company's letterhead - so a
     quotation for Unique Event must not carry Qonevo's website. */
  const [sellingCompanyId, setSellingCompanyId] = useState("");
  const [sellingCompanies, setSellingCompanies] = useState<ScopeCompany[]>([]);

  /* Derived, never chosen. Mirrors price_type_for() on the server, which
     is what actually decides the approval chain, so the screen and the
     refusal cannot describe different deals. */
  const priceBasis = priceBasisFor(customerTypeName);
  const priceType: PriceType =
    priceBasis === PRICE_BASIS.DTP ? PRICE_TYPE.DP : PRICE_TYPE.ECP;
  const [approvalChain, setApprovalChain] = useState<string[]>([]);
  const [approvalReason, setApprovalReason] = useState("");
  const [requestingApproval, setRequestingApproval] = useState(false);

  const [discountMode, setDiscountMode] = useState<AmountMode>("AMOUNT");
  const [discountInput, setDiscountInput] = useState<number | null>(null);

  const [orcMode, setOrcMode] = useState<AmountMode>("AMOUNT");
  const [orcInput, setOrcInput] = useState(0);
  const [freight, setFreight] = useState(0);
  const [installation, setInstallation] = useState(0);

  /* Whether the client is being charged for delivery and for installation
     at all. Both used to be plain amounts sitting at zero, which reads the
     same as "included free" and the same as "not decided yet"; the tick
     says which. The figure survives an untick, so changing your mind does
     not cost you what you typed. */
  const [includeFreight, setIncludeFreight] = useState(false);
  const [includeInstallation, setIncludeInstallation] = useState(false);

  const chargedFreight = includeFreight ? freight : 0;
  const chargedInstallation = includeInstallation ? installation : 0;
  const [gstPercent, setGstPercent] = useState(18);
  /* The split the client is asked to pay on. One number decides all of
     it: the two figures below, the terms printed on the PDF, and the
     covering email - which is why it is a field rather than a constant.
     It used to be fixed at 30 with no way to quote anything else. */
  const [advancePercent, setAdvancePercent] = useState(30);

  const [attachments, setAttachments] = useState<AttachmentState[]>([]);

  const [terms, setTerms] = useState<TermState[]>(DEFAULT_TERMS);
  /* The clause being typed into, by position, and what it says so far. */
  const [editingTerm, setEditingTerm] = useState<number | null>(null);
  const [termDraft, setTermDraft] = useState("");

  const startEditingTerm = (index: number) => {
    setEditingTerm(index);
    setTermDraft(terms[index]?.label || "");
  };

  /* A clause saved empty is removed rather than kept as a blank bullet. */
  const saveTerm = () => {
    if (editingTerm === null) return;

    const label = termDraft.trim();

    setTerms((current) =>
      label
        ? current.map((entry, i) => (i === editingTerm ? { ...entry, label } : entry))
        : current.filter((_, i) => i !== editingTerm),
    );
    setEditingTerm(null);
    setTermDraft("");
  };

  const cancelTerm = () => {
    // A clause just added and never written in goes away again.
    if (editingTerm !== null && !terms[editingTerm]?.label) {
      setTerms((current) => current.filter((_, i) => i !== editingTerm));
    }
    setEditingTerm(null);
    setTermDraft("");
  };

  const addTerm = () => {
    setTerms((current) => [...current, { label: "", checked: true }]);
    setEditingTerm(terms.length);
    setTermDraft("");
  };

  const removeTerm = (index: number) => {
    setTerms((current) => current.filter((_, i) => i !== index));
    if (editingTerm === index) {
      setEditingTerm(null);
      setTermDraft("");
    }
  };
  const [remarks, setRemarks] = useState("");

  /* ---- product picker ---- */
  const [showProductModal, setShowProductModal] = useState(false);
  const [productSearch, setProductSearch] = useState("");
  const [productCategory, setProductCategory] = useState("All");

  const catalog = useInventoryCatalog(showProductModal);
  const [rawPicked, setPicked] = useState<LineItem[]>([]);
  /* The picker's choices, counted with the lines already on the proposal:
     a panel already on 4 Years is covered by a 4 Years Warranty picked now. */
  const picked = useMemo(
    () =>
      alignAiLine(
        alignWarrantyLines(rawPicked, (item) => item.sku, items),
        (item) => item.sku,
        items,
      ),
    [rawPicked, items],
  );
  /* The AI price per panel from Masters; the AI line starts at it. */
  const aiRate = useAiRate();
  const warrantyCover = useMemo(
    () => unitsOnTerm([...items, ...picked], (item) => item.sku),
    [items, picked],
  );

  /* Offered against each line. Only the choice travels with the document;
     what the cover costs is settled on the server against Masters. */
  const { terms: warrantyTerms, standard: defaultWarrantyTerm } =
    useWarrantyTerms();

  /* What each product charges for each term, so the running total moves
     as a term is picked rather than only once the document is saved. */
  const warrantyRates = useWarrantyRates();

  /* ---- send dialog ---- */
  const [sendTarget, setSendTarget] = useState<QuotationModel | null>(null);

  /* Set when the detail page's Send to Client opened the dialog, so
     closing it goes back to that proposal rather than leaving the user
     on the list. */
  const [sendReturnId, setSendReturnId] = useState<number | null>(null);
  const [sender, setSender] = useState<QuotationSender | null>(null);

  const filterRef = useRef<HTMLDivElement | null>(null);

  /* --------------------------------------------------------------------------
     FETCH
  -------------------------------------------------------------------------- */

  /* One page of proposals, searched and filtered by the server across
     every proposal this person can see - rather than over the rows the
     browser happens to be holding. */
  const showThenRefresh = useShowThenRefresh();

  const fetchQuotations = useCallback(async () => {
    try {
      const query = { page: currentPage, size: ROWS_PER_PAGE, search: appliedSearch, status: statusTab };

      await showThenRefresh(["quotations", query], () => getQuotationsPageApi(query), (answer) => {
        setQuotations(answer.quotations || []);
        setTotalQuotations(answer.total);
        setQuotationSummary(answer.summary);
        setLoading(false);
      });
    } catch (error) {
      console.error(error);
      addToast("Unable to load proposals.", "error");
    } finally {
      setLoading(false);
    }
  }, [addToast, currentPage, appliedSearch, statusTab, showThenRefresh]);

  useEffect(() => {
    const timer = setTimeout(() => setAppliedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [appliedSearch, statusTab]);

  const fetchSupporting = useCallback(async () => {
    /* Each of these only enriches the form; a failure must not stop the
       quotation list from rendering. */
    try {
      setOpportunities((await getOpportunitiesApi()) || []);
    } catch (error) {
      console.error(error);
    }

    try {
      const response = await getUsersApi(1, 100);
      const list = Array.isArray(response?.data) ? response.data : [];

      setUsers(
        list.map((user) => ({
          id: String(user.id),
          name:
            `${user.first_name || ""} ${user.last_name || ""}`.trim() ||
            user.email,
        })),
      );
    } catch (error) {
      console.error(error);
    }

    try {
      setStates((await getStatesApi()) || []);
    } catch (error) {
      console.error(error);
    }

    try {
      setCustomerTypes((await getCustomerTypesApi()) || []);
    } catch (error) {
      console.error(error);
    }

    try {
      setSender(await getQuotationSenderApi());
    } catch (error) {
      console.error(error);
    }
  }, []);

  useEffect(() => {
    fetchQuotations();
  }, [fetchQuotations]);

  /* What the form offers does not change as you turn a page. */
  useEffect(() => {
    fetchSupporting();
  }, [fetchSupporting]);

  useEffect(() => {
    function handleOutside(event: MouseEvent) {
      const target = event.target as Element;

      if (filterRef.current && !filterRef.current.contains(target)) {
        setShowFilter(false);
      }

      /* Only close the row menu for clicks outside it: closing on every
         mousedown unmounts the button before its click can land. */
      if (target instanceof Element && target.closest("[data-row-menu]")) {
        return;
      }

      setRowMenuId(null);
    }

    document.addEventListener("mousedown", handleOutside);

    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  // The header raises the "refreshed" toast for every list screen.
  const refresh = async () => {
    setRefreshing(true);
    await fetchQuotations();
    setRefreshing(false);
  };

  /* --------------------------------------------------------------------------
     DERIVED
  -------------------------------------------------------------------------- */

  /* One figure from the server's summary. Declared before the two memos
     that read it: a const is not in scope above its own line, and stats
     running first met it in the temporal dead zone. */
  const figureOf = (name: string) => {
    const card = quotationSummary[name];
    return Number(card?.count ?? card?.value ?? 0);
  };

  /* The figures across the top, counted by the server over every
     proposal this person can see, so they still describe the whole list
     once it is shown a page at a time. */
  const stats = useMemo(() => {
    const change = (name: string) => {
      const card = quotationSummary[name];
      return percentChange(card?.this_month || 0, card?.last_month || 0);
    };

    return {
      total: figureOf("total"),
      totalChange: change("total"),
      grossValue: figureOf("gross_value"),
      grossValueChange: change("gross_value"),
      drafts: figureOf("drafts"),
      draftValue: figureOf("draft_value"),
      sent: figureOf("sent"),
      sentValue: figureOf("sent_value"),
      accepted: figureOf("accepted"),
      expired: figureOf("expired"),
      rejected: figureOf("rejected"),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotationSummary]);

  /* The count on each tab, as the server counted it over every proposal
     this person can see. Counting the page would have said "Draft 3"
     about a list of thirty drafts. */
  const tabCounts = useMemo(() => {
    const byStatus: Record<string, string> = {
      [QUOTATION_STATUS.DRAFT]: "drafts",
      [QUOTATION_STATUS.SENT]: "sent",
      [QUOTATION_STATUS.ACCEPTED]: "accepted",
      [QUOTATION_STATUS.REJECTED]: "rejected",
      [QUOTATION_STATUS.EXPIRED]: "expired",
    };

    const counts: Record<string, number> = { All: figureOf("total") };

    for (const tab of STATUS_TABS) {
      if (tab.value === "All") continue;
      counts[tab.value] = figureOf(byStatus[tab.value] || "");
    }

    return counts;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quotationSummary]);

  /* The search and the status tab are requests now. What is left here
     are the extra filters in the panel, over the page that came back. */
  const filtered = useMemo(() => {

    return quotations.filter((quotation) => {

      const rowDate = toInputDate(quotation.quotation_date || quotation.created_at);

      if (filters.dateFrom && rowDate && rowDate < filters.dateFrom) return false;
      if (filters.dateTo && rowDate && rowDate > filters.dateTo) return false;

      if (filters.customerType && quotation.customer_type !== filters.customerType) {
        return false;
      }

      if (filters.assignedTo && quotation.assigned_to_id !== filters.assignedTo) {
        return false;
      }

      if (filters.status && quotation.status !== filters.status) return false;

      if (filters.state && String(quotation.state_id || "") !== filters.state) {
        return false;
      }

      return true;
    });
  }, [quotations, filters]);

  const { sort, toggleSort, sortRows } = useTableSort<
    QuotationSortKey,
    QuotationModel
  >({
    id: (row) => row.quote_number || "",
    organization: (row) => (row.organization_name || "").toLowerCase(),
    opportunity: (row) => (row.opportunity_name || "").toLowerCase(),
    value: (row) => Number(row.total_payable) || 0,
    assigned: (row) => userName(row.assigned_to_id).toLowerCase(),
    date: (row) =>
      new Date(row.quotation_date || row.created_at || 0).getTime() || 0,
    status: (row) => String(row.status || "").toLowerCase(),
  });

  const paginated = useMemo(() => {
    return sortRows(filtered);
  }, [filtered, sortRows]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, statusTab, filters]);

  const activeFilterCount = useMemo(
    () => Object.values(filters).filter(Boolean).length,
    [filters],
  );

  const totals = useMemo(
    () =>
      computeTotals(items, warrantyRates, {
        discountMode,
        discountInput,
        orcMode,
        orcInput,
        freight: chargedFreight,
        installation: chargedInstallation,
        gstPercent,
        advancePercent,
      }),
    [
      items,
      warrantyRates,
      discountMode,
      discountInput,
      orcMode,
      orcInput,
      chargedFreight,
      chargedInstallation,
      gstPercent,
      advancePercent,
    ],
  );

  /* The discount as a share of the lines, which is what the bands are
     measured against. */
  /* THE DISCOUNT THE CHAIN IS BUILT ON

     The deepest cut given anywhere, not the blended share of the whole
     subtotal. 10% off one of two panels is a 10% discount; showing it as
     5.07% was not only confusing, it decided which band owned it - so a
     deep cut on a cheap line could land below the role whose authority it
     actually uses up, or skip the chain altogether. The server works the
     same figure out from the saved lines and does not trust this one.

     A summary-level discount is still measured against the subtotal,
     because that is what it was typed against. */
  const summaryDiscountPercent = totals.subtotal
    ? (totals.discountAmount / totals.subtotal) * 100
    : 0;

  const discountPercent = Math.max(
    summaryDiscountPercent,
    ...items.map((item) => Number(item.discount) || 0),
    0,
  );

  /* A transfer price is fixed, so a dealer proposal carries no discount.
     Hiding the field is not enough: picking a dealer opportunity after
     discounts were already typed would leave them on the lines, priced
     into the total and sent up a chain that refuses them. */
  useEffect(() => {
    if (priceBasis !== PRICE_BASIS.DTP) return;

    setItems((current) =>
      current.some((item) => item.discount)
        ? current.map((item) => ({ ...item, discount: 0 }))
        : current,
    );

    setDiscountInput((current) => (current ? null : current));
  }, [priceBasis]);

  /* A line sold above its list price takes no discount, and neither does
     the document then - the server refuses an overall discount with one. */
  const anyMarkedUp = items.some((item) => item.markedUp);
  useEffect(() => {
    if (anyMarkedUp) setDiscountInput((current) => (current ? null : current));
  }, [anyMarkedUp]);

  /* Asked of the server rather than worked out here, so the bands live in
     one place and a change to them does not need a frontend release. */
  useEffect(() => {
    let cancelled = false;

    previewApprovalApi(priceType, Number(discountPercent.toFixed(2)), {
      customerType: customerTypeName,
      documentType: "QUOTATION",
    })
      .then((preview) => {
        if (cancelled) return;
        setApprovalChain(preview.chain);
        setApprovalReason(preview.reason);
      })
      .catch(() => {
        if (!cancelled) {
          setApprovalChain([]);
          setApprovalReason("");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [priceType, discountPercent, customerTypeName]);

  /* The saved proposal being edited, if there is one. The preview says
     what *would* need signing; this says what actually has been. */
  const editingRow =
    editingId === null
      ? undefined
      : quotations.find((row) => row.id === editingId);

  /* A proposal needs no signature to go out, and nothing holds the
     email back. It is a price put in front of a customer to see what
     they say; the commitment is the sales order, and the approval sits
     there.

     An approval left in flight on a proposal used to block it. Under
     the current workflow none is ever raised on one, so that only
     caught rows from the old flow - and it stopped a salesperson
     emailing a customer over a signature the business no longer asks
     for.

     Nor does it need saving first: the button saves it and then opens
     the send dialog, so demanding a save beforehand asked for something
     it was about to do anyway. */

  /** Saves the quotation, then sends the discount up for approval. */
  const sendForApproval = async () => {
    if (!validate()) return;

    setRequestingApproval(true);

    try {
      const saved = editingId
        ? await updateQuotationApi(editingId, toPayload(QUOTATION_STATUS.DRAFT))
        : await createQuotationApi(toPayload(QUOTATION_STATUS.DRAFT));

      const approval = await requestApprovalApi({
        document_type: "QUOTATION",
        document_id: saved.id,
        document_number: saved.quote_number,
        price_type: priceType,
        discount_percent: Number(discountPercent.toFixed(2)),
        discount_amount: totals.discountAmount,
        orc_percent: totals.orcPercent,
        orc_amount: totals.orcAmount,
        document_value: totals.totalPayable,
      });

      addToast(
        approval
          ? `${saved.quote_number} sent to the ${approval.waiting_on} for approval.`
          : `${saved.quote_number} saved. No discount, so it needs no approval.`,
        "success",
      );

      await fetchQuotations();
      setPageMode("list");
      setEditingId(null);
      resetForm();
    } catch (error) {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail || "That could not be sent for approval.";

      console.error(error);
      addToast(detail, "error");
    } finally {
      setRequestingApproval(false);
    }
  };

  const userName = useCallback(
    (id?: string | null) => users.find((user) => user.id === id)?.name || "Unassigned",
    [users],
  );

  /* --------------------------------------------------------------------------
     FORM
  -------------------------------------------------------------------------- */

  const resetForm = () => {
    setOpportunityId(null);
    setCustomerTypeName("");
    setOpportunityName("");
    setOrganizationName("");
    setContactName("");
    setDesignation("");
    setMobileNumber("");
    setEmail("");
    setAssignedToId("");
    setQuotationDate(todayInput());
    setValidationDate(validityInput());
    setBilling(EMPTY_ADDRESS);
    setShipping(EMPTY_ADDRESS);
    setSameAsBilling(false);
    setItems([]);
    setDiscountMode("AMOUNT");
    setDiscountInput(null);
    setOrcMode("AMOUNT");
    setOrcInput(0);
    setFreight(0);
    setInstallation(0);
    setIncludeFreight(false);
    setIncludeInstallation(false);
    setGstPercent(18);
    setAdvancePercent(30);
    setAttachments([]);
    setTerms(DEFAULT_TERMS);
    setEditingTerm(null);
    setTermDraft("");
    setRemarks("");
    /* Back to the obvious company, so a fresh quotation never inherits the
       letterhead of the one edited before it. */
    setSellingCompanyId(
      sellingCompanies.length === 1 ? sellingCompanies[0].id : "",
    );
  };

  const openCreate = () => {
    resetForm();
    setEditingId(null);
    setPageMode("create");
  };

  /* -------------------------------------------------------
     EDIT AN EXISTING QUOTATION

     The detail page's Edit Proposal button navigates here with ?edit=<id>,
     and its Send To Client with ?send=<id>. Everything the form collects is
     read back off the saved record, so the user edits what is stored rather
     than a blank form.
  ------------------------------------------------------- */

  const openForEdit = useCallback(
    async (id: string) => {
      try {
        const saved = await getQuotationApi(id);

        setOpportunityId(saved.opportunity_id ?? null);
        setCustomerTypeName(saved.customer_type || "");
        setOpportunityName(saved.opportunity_name || "");
        setOrganizationName(saved.organization_name || "");
        setContactName(saved.contact_name || "");
        setDesignation(saved.designation || "");
        setEmail(saved.email || "");
        setMobileNumber(saved.mobile_number || "");
        setAssignedToId(saved.assigned_to_id || "");
        setSellingCompanyId(saved.company_id || "");
        setQuotationDate(toInputDate(saved.quotation_date));
        setValidationDate(toInputDate(saved.validation_date));

        const address = (raw?: QuotationAddress | null) => ({
          street: raw?.street || "",
          state: raw?.state || "",
          city: raw?.city || "",
          country: raw?.country || "",
          zipCode: raw?.zip_code || "",
        });

        setBilling(address(saved.billing_address));
        setShipping(address(saved.shipping_address));
        setSameAsBilling(Boolean(saved.shipping_same_as_billing));

        setItems(
          (saved.items || []).map((item: QuotationItem, index: number) => ({
            key: `${item.sku || item.product || "line"}-${index}`,
            productId: String(item.sku || index),
            product: item.product || "",
            model: item.model || "",
            sku: item.sku || "",
            hsn: item.hsn || "",
            quantity: Number(item.quantity) || 1,
            unitPrice: Number(item.unit_price) || 0,
            discount: Number(item.discount) || 0,
            tax: Number(item.tax) || 0,
            /* The term the document was saved quoting, kept as it stands.
               An empty one falls back to the standard term. */
            warrantyTerm: item.warranty_term || "",
            listPrice: Number(item.list_price) || Number(item.unit_price) || 0,
            markedUp: Boolean(item.marked_up),
            ai: Boolean(item.ai),
          })),
        );

        setDiscountMode((saved.discount_mode as AmountMode) || "AMOUNT");
        setDiscountInput(
          saved.discount_input === undefined ? null : saved.discount_input,
        );
        setOrcMode((saved.orc_mode as AmountMode) || "AMOUNT");
        setOrcInput(saved.orc_input || 0);
        setFreight(saved.freight_charges || 0);
        setInstallation(saved.installation_lumpsum || 0);
        /* A saved charge is one that was being given; zero is not. */
        setIncludeFreight(Number(saved.freight_charges || 0) > 0);
        setIncludeInstallation(Number(saved.installation_lumpsum || 0) > 0);
        setGstPercent(
          saved.gst_percent === null || saved.gst_percent === undefined
            ? 18
            : saved.gst_percent,
        );

        setAdvancePercent(
          saved.advance_percent === null || saved.advance_percent === undefined
            ? 30
            : saved.advance_percent,
        );

        setAttachments(
          (saved.attachments || []).map((file: QuotationAttachment) => ({
            name: file.name,
            size: file.size || 0,
            type: file.type || "",
          })),
        );

        setTerms(saved.terms?.length ? saved.terms : DEFAULT_TERMS);
        setEditingTerm(null);
        setTermDraft("");
        setRemarks(saved.remarks || "");

        setEditingId(saved.id);
        setPageMode("create");
      } catch (error) {
        console.error(error);

        addToast("Unable to open this proposal.", "error");
      }
    },
    [addToast],
  );

  const editParam = searchParams.get("edit");
  const sendParam = searchParams.get("send");

  useEffect(() => {
    if (!editParam) return;

    openForEdit(editParam);

    /* Clear the parameter so a refresh, or closing the form, does not reopen
       the editor behind the user's back. */
    router.replace("/sales/quotations");
  }, [editParam, openForEdit, router]);

  const fromDetail = searchParams.get("from") === "detail";

  useEffect(() => {
    if (!sendParam) return;

    /* Read from the server rather than the list in view: the list is one
       page, and the proposal being sent need not be on it. */
    getQuotationApi(sendParam)
      .then((target) => {
        setSendTarget(target);
        setSendReturnId(fromDetail ? target.id : null);
      })
      .catch(() => addToast("This proposal could not be opened for sending.", "error"));

    router.replace("/sales/quotations");
  }, [sendParam, fromDetail, router, addToast]);

  const closeSend = () => {
    setSendTarget(null);

    if (sendReturnId) {
      router.push(`/sales/quotations/${sendReturnId}`);
      setSendReturnId(null);
    }
  };

  /** Prefills the form from the opportunity the quotation is raised against. */
  const applyOpportunity = (id: string) => {
    if (!id) {
      setOpportunityId(null);
      return;
    }

    const opportunity = opportunities.find((o) => String(o.id) === id);

    if (!opportunity) return;

    setOpportunityId(Number(opportunity.id));
    setCustomerTypeName(opportunity.customer_type_name || "");
    setOpportunityName(opportunity.title || "");
    setOrganizationName(opportunity.organization_name || "");
    setContactName(opportunity.contact_name || "");
    setDesignation(opportunity.designation || "");
    setEmail(opportunity.email || "");
    setMobileNumber(opportunity.mobile_number || "");
    setAssignedToId(opportunity.assigned_to_id || "");

    setBilling({
      street: opportunity.office_address || "",
      state: opportunity.state_name || "",
      city: opportunity.city || "",
      country: opportunity.country || "",
      zipCode: opportunity.zip_code || "",
    });

    setShipping({
      street: opportunity.shipping_address || "",
      state: opportunity.shipping_state || "",
      city: opportunity.shipping_city || "",
      country: opportunity.shipping_country || "",
      zipCode: opportunity.shipping_zip_code || "",
    });

    /* The lines the opportunity was built from come across too, so the
       quotation starts from what was actually discussed instead of an
       empty table. They stay editable, and Add Product still works. */
    const carried = (opportunity.product_items || []).map((row, index) => {
      const item = row as Record<string, unknown>;
      const num = (...keys: string[]) => {
        for (const key of keys) {
          const value = Number(item[key]);
          if (Number.isFinite(value) && value !== 0) return value;
        }
        return 0;
      };
      const text = (...keys: string[]) => {
        for (const key of keys) {
          if (item[key]) return String(item[key]);
        }
        return "";
      };

      return {
        key: `opp-${opportunity.id}-${index}`,
        productId: text("product_id", "sku") || String(index),
        product: text("product", "name"),
        model: text("model"),
        sku: text("sku"),
        hsn: text("hsn", "hsn_code"),
        quantity: num("quantity", "qty") || 1,
        unitPrice: num("unit_price", "unitPrice", "price"),
        discount: num("discount"),
        tax: num("tax", "tax_rate"),
        warrantyTerm: text("warranty_term"),
        /* A line the opportunity sold above its list price stays so. */
        listPrice: num("list_price") || num("unit_price", "unitPrice", "price"),
        markedUp: Boolean(item.marked_up),
        ai: Boolean(item.ai),
      };
    });

    setItems(carried);

    if (carried.length) {
      addToast(
        `${carried.length} product line(s) carried over from the opportunity.`,
        "success",
      );
    }
  };

  useEffect(() => {
    if (sameAsBilling) setShipping(billing);
  }, [sameAsBilling, billing]);

  /* The same list the product form offers, because the letterhead should
     match the company whose stock is being sold. */
  useEffect(() => {
    getInventoryCompaniesApi()
      .then(({ companies }) => {
        setSellingCompanies(companies);
        if (companies.length === 1) setSellingCompanyId(companies[0].id);
      })
      .catch(() => setSellingCompanies([]));
  }, []);

  /* The opportunity drawer's Create Quotation button arrives here with
     ?opportunity=<id>: open the blank form and fill it from that
     opportunity, so the quotation starts where the deal left off. */
  const opportunityParam = searchParams.get("opportunity");

  /* Applied once per arrival: the effect re-runs whenever the loaded list
     changes identity, and prefilling twice would toast twice. */
  const prefilledFrom = useRef<string | null>(null);

  useEffect(() => {
    if (!opportunityParam || !opportunities.length) return;
    if (prefilledFrom.current === opportunityParam) return;

    prefilledFrom.current = opportunityParam;

    openCreate();
    applyOpportunity(opportunityParam);

    router.replace("/sales/quotations");
    // openCreate and applyOpportunity are redefined every render; the
    // parameter and the loaded list are what should retrigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opportunityParam, opportunities, router]);

  const toPayload = (status: QuotationStatus) => ({
    opportunity_id: opportunityId,
    company_id: sellingCompanyId || undefined,
    status,

    opportunity_name: opportunityName.trim() || undefined,
    organization_name: organizationName.trim() || undefined,
    contact_name: contactName.trim() || undefined,
    designation: designation.trim() || undefined,
    email: email.trim() || undefined,
    mobile_number: mobileNumber.trim() || undefined,

    quotation_date: quotationDate ? new Date(quotationDate).toISOString() : undefined,
    validation_date: validationDate ? new Date(validationDate).toISOString() : undefined,

    billing_address: {
      street: billing.street,
      state: billing.state,
      city: billing.city,
      country: billing.country,
      zip_code: billing.zipCode,
    },
    shipping_address: {
      street: shipping.street,
      state: shipping.state,
      city: shipping.city,
      country: shipping.country,
      zip_code: shipping.zipCode,
    },
    shipping_same_as_billing: sameAsBilling,

    items: items.map<QuotationItem>((item) => ({
      product: item.product,
      model: item.model,
      sku: item.sku,
      hsn: item.hsn,
      quantity: item.quantity,
      unit_price: item.unitPrice,
      discount: item.discount,
      tax: item.tax,
      warranty_term: item.warrantyTerm,
      marked_up: Boolean(item.markedUp),
      ai: Boolean(item.ai),
    })),

    discount_mode: discountMode,
    discount_input: discountInput,
    orc_mode: orcMode,
    orc_input: orcInput,
    freight_charges: chargedFreight,
    installation_lumpsum: chargedInstallation,
    gst_percent: gstPercent,
    advance_percent: advancePercent,

    attachments,
    // A clause added and left blank is not saved as an empty bullet.
    terms: terms.filter((term) => term.label.trim()),
    remarks: remarks.trim() || undefined,

    assigned_to_id: assignedToId || undefined,
  });

  const validate = () => {
    if (!organizationName.trim()) {
      addToast("Organization Name is required.", "warning");
      return false;
    }

    if (!contactName.trim()) {
      addToast("Contact Person is required.", "warning");
      return false;
    }

    if (!items.length) {
      addToast("Add at least one product before saving the proposal.", "warning");
      return false;
    }

    /* A warranty line has to go with products on its term. */
    const warrantyProblems = warrantyLineProblems(items, (item) => item.sku);
    if (warrantyProblems.length) {
      addToast(warrantyProblems[0], "error");
      return false;
    }

    /* The contact's numbers for shape, and both addresses in full, as the
       form's asterisks say - a proposal goes to the customer, and it
       carries these addresses onto the sales order it may become. */
    const problems = [
      mobileError(mobileNumber, { field: "Mobile number" }),
      emailError(email, { field: "Email" }),
      ...addressErrors(
        { ...billing, pin: billing.zipCode },
        { label: "Billing address", required: true },
      ),
      ...(sameAsBilling
        ? []
        : addressErrors(
            { ...shipping, pin: shipping.zipCode },
            { label: "Shipping address", required: true },
          )),
    ].filter((problem): problem is string => Boolean(problem));

    if (problems.length) {
      addToast(summariseProblems(problems), "warning");
      return false;
    }

    return true;
  };

  const saveQuotation = async (event?: FormEvent) => {
    event?.preventDefault();

    if (!validate()) return;

    setSaving(true);

    try {
      /* Editing saves through the update endpoint; status is left alone
         there, because a quotation already sent must not drop back to draft
         just because someone corrected an address. */
      const created = editingId
        ? await updateQuotationApi(editingId, toPayload(QUOTATION_STATUS.DRAFT))
        : await createQuotationApi(toPayload(QUOTATION_STATUS.DRAFT));

      addToast(
        editingId
          ? `Proposal ${created.quote_number} updated.`
          : `Proposal ${created.quote_number} saved as draft.`,
        "success",
      );

      if (opportunityId && !editingId) {
        addToast(
          "Linked opportunity moved to Proposal / Price Quote.",
          "info",
        );
      }

      await fetchQuotations();
      setPageMode("list");
      setEditingId(null);
      resetForm();

      return created;
    } catch (error) {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail || "Failed to save the proposal.";

      console.error(error);
      addToast(detail, "error");

      return null;
    } finally {
      setSaving(false);
    }
  };

  /** Save as Draft, then open the send dialog on the saved record. */
  const saveAndEmail = async () => {
    if (!validate()) return;

    setSaving(true);

    try {
      /* Editing goes through update, the same as Save and as Download
         PDF. This alone called create, so pressing Email Draft while
         editing tried to raise a second proposal against the same
         opportunity and was refused - the one place in the form where
         the button did not do what the other two did. */
      const created = editingId
        ? await updateQuotationApi(editingId, toPayload(QUOTATION_STATUS.DRAFT))
        : await createQuotationApi(toPayload(QUOTATION_STATUS.DRAFT));

      addToast(
        editingId
          ? `Proposal ${created.quote_number} updated.`
          : `Proposal ${created.quote_number} saved as draft.`,
        "success",
      );

      await fetchQuotations();
      setPageMode("list");
      setEditingId(null);
      resetForm();
      setSendTarget(created);
    } catch (error) {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail || "Failed to save the proposal.";

      console.error(error);
      addToast(detail, "error");
    } finally {
      setSaving(false);
    }
  };

  /* The PDF is built on the server from the saved record, so a quotation
     being written for the first time is saved as a draft first - otherwise
     there is nothing to render. */
  const saveAndDownload = async () => {
    if (!validate()) return;

    setSaving(true);

    try {
      /* As elsewhere, an edit goes through update so a quotation already
         sent does not drop back to draft. */
      const saved = editingId
        ? await updateQuotationApi(editingId, toPayload(QUOTATION_STATUS.DRAFT))
        : await createQuotationApi(toPayload(QUOTATION_STATUS.DRAFT));

      await downloadQuotationPdfApi(
        saved.id,
        `${saved.quote_number || "Proposal"}.pdf`,
      );

      addToast(`${saved.quote_number} downloaded.`, "success");

      await fetchQuotations();

      if (!editingId) {
        setPageMode("list");
        resetForm();
      }
    } catch (error) {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail || "The proposal PDF could not be generated.";

      console.error(error);
      addToast(detail, "error");
    } finally {
      setSaving(false);
    }
  };

  /* --------------------------------------------------------------------------
     PRODUCTS
  -------------------------------------------------------------------------- */

  const filteredProducts = useMemo(() => {
    const term = productSearch.trim().toLowerCase();

    return catalog.products.filter((product) => {
      if (productCategory !== "All" && product.category !== productCategory) {
        return false;
      }

      if (!term) return true;

      return (
        product.name.toLowerCase().includes(term) ||
        product.id.toLowerCase().includes(term) ||
        productSku(product.id).toLowerCase().includes(term)
      );
    });
  }, [catalog.products, productSearch, productCategory]);

  const openProductModal = () => {
    setPicked([]);
    setProductSearch("");
    setProductCategory("All");
    setShowProductModal(true);
  };

  const togglePicked = (product: CatalogProduct) => {
    if (isAiLine(product.id)) {
      setPicked((current) => removeAiLine(current, (item) => item.sku));
      return;
    }

    setPicked((current) => {
      const existing = current.find((item) => item.productId === product.id);

      if (existing) {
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
          /* The rate that matches who is buying. A dealer line takes the
             fixed transfer price; an end customer line takes the list
             price a discount comes off. */
          unitPrice: rateFor(product, priceBasis),
          listPrice: rateFor(product, priceBasis),
          markedUp: false,
          discount: 0,
          tax: 18,
          /* The standard term, which is included in the price. A line
             always starts on the cover the customer gets anyway. A
             warranty sold as its own line carries none. */
          warrantyTerm: product.service ? "" : defaultWarrantyTerm,
        },
      ];
    });
  };

  const updatePicked = (key: string, patch: Partial<LineItem>) => {
    setPicked((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  };

  /** AI on or off for a picked panel; the first panel on AI adds the AI
      line, unless the proposal already carries one. */
  const setPickedAi = (sku: string, ai: boolean) => {
    setPicked((current) =>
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
        items,
      ),
    );
  };

  const confirmProducts = () => {
    if (!picked.length) {
      addToast("Select at least one product.", "warning");
      return;
    }

    const problems = warrantyLineProblems([...items, ...picked], (item) => item.sku);
    if (problems.length) {
      addToast(problems[0], "error");
      return;
    }

    setItems((current) => [...current, ...picked]);
    addToast(`${picked.length} product(s) added to the proposal.`, "success");

    setShowProductModal(false);
    setPicked([]);
  };

  const updateItem = (key: string, patch: Partial<LineItem>) => {
    setItems((current) =>
      current.map((item) => (item.key === key ? { ...item, ...patch } : item)),
    );
  };

  const removeItem = (key: string) => {
    setItems((current) =>
      isAiLine(current.find((item) => item.key === key)?.sku)
        ? removeAiLine(current, (item) => item.sku)
        : current.filter((item) => item.key !== key),
    );
    addToast("Product removed from the proposal.", "info");
  };

  /* --------------------------------------------------------------------------
     ROW ACTIONS
  -------------------------------------------------------------------------- */

  const changeStatus = async (
    quotation: QuotationModel,
    status: QuotationStatus,
  ) => {
    setRowMenuId(null);

    try {
      await updateQuotationStatusApi(quotation.id, status);

      addToast(
        `${quotation.quote_number} marked as ${quotationStatusLabel(status)}.`,
        "success",
      );

      await fetchQuotations();
    } catch (error) {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail || "Failed to update the proposal status.";

      console.error(error);
      addToast(detail, "error");
    }
  };

  /* A quotation as a spreadsheet row. Built here rather than at module
     level because the owner's name needs the users this page loaded. */
  const quotationColumns: ExportColumn<QuotationModel>[] = useMemo(
    () => [
      { header: "Proposal ID", value: (row) => row.quote_number || "" },
      { header: "Contact Person", value: (row) => row.contact_name || "" },
      { header: "Organization", value: (row) => row.organization_name || "" },
      { header: "Email", value: (row) => row.email || "" },
      { header: "Mobile", value: (row) => row.mobile_number || "" },
      { header: "Opportunity", value: (row) => row.opportunity_name || "" },
      { header: "Subtotal", value: (row) => row.subtotal || 0 },
      { header: "Order Value", value: (row) => row.total_payable || 0 },
      { header: "Assigned To", value: (row) => userName(row.assigned_to_id) },
      {
        header: "Date",
        value: (row) => formatDate(row.quotation_date || row.created_at),
      },
      { header: "Valid Until", value: (row) => formatDate(row.validation_date) },
      { header: "Status", value: (row) => quotationStatusLabel(row.status) },
    ],
    [userName],
  );

  /* --------------------------------------------------------------------------
     RENDER - CREATE
  -------------------------------------------------------------------------- */

  if (pageMode === "create") {
    return (
      <div className="min-h-full pb-8">
        <FormPageHeader
          title={editingId ? "Edit Proposal" : "New Proposal"}
          parentLabel="Proposal"
          currentLabel={editingId ? "Edit" : "New"}
          actions={
            <>
              <CancelButton
                onClick={() => {
                  setPageMode("list");
                  setEditingId(null);
                  resetForm();
                }}
              />

              <DraftButton
                onClick={() => saveQuotation()}
                disabled={saving}
                withIcon
              >
                {saving
                  ? "Saving..."
                  : editingId
                    ? "Save Proposal"
                    : "Save as Draft"}
              </DraftButton>

              {/* The design puts this in the header, where the other two
                  actions are. It only lived at the foot of the summary
                  panel, which is a long way to scroll for the one button
                  that moves the proposal on. Shown only when there is in
                  fact something to approve. */}
              {approvalChain.length > 0 && (
                <button
                  type="button"
                  onClick={sendForApproval}
                  disabled={requestingApproval || saving}
                  /* Why it is going where it is going, told at the moment
                     of asking rather than in a panel further down. */
                  title={
                    approvalReason
                      ? `${approvalReason} Chain: ${approvalChain.join(" \u2192 ")}.`
                      : undefined
                  }
                  className="flex h-[39px] items-center gap-2 rounded-lg bg-[#233353] px-4 text-[13px] font-medium text-white transition hover:bg-[#18243a] disabled:opacity-50"
                >
                  {requestingApproval ? (
                    <CgSpinner className="animate-spin" size={14} />
                  ) : (
                    <FiSend size={13} />
                  )}
                  {requestingApproval
                    ? "Sending..."
                    : `Send To ${approvalChain[0]} For Approval`}
                </button>
              )}
            </>
          }
        />

        <form
          id="quotation-form"
          onSubmit={saveQuotation}
          className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_372px]"
        >
          {/* ---------------- LEFT ---------------- */}

          <FormCard>
            <FormSectionBlock
              first
              icon={<FiInfo size={16} />}
              title="Customer & Opportunity Information"
            >
              {/* Opportunity ID and name read as facts in the design, so the
                  picker is inline rather than a full-height field. */}
              <div className="mb-5 grid grid-cols-1 gap-5 md:grid-cols-2">
                <InlineFact label="Opportunity ID:">
                  {/* Typed rather than scrolled: the list grows with every
                      deal, and by the hundredth you are hunting by eye. */}
                  <SearchableSelect
                    value={opportunityId ? String(opportunityId) : ""}
                    onChange={applyOpportunity}
                    placeholder="Select opportunity"
                    emptyLabel="No opportunity matches that."
                    buttonClassName="field-compact cursor-pointer rounded-md border border-transparent bg-transparent py-0.5 text-[12px] font-bold text-slate-800 transition hover:border-slate-200 focus:border-[#233353] dark:text-white"
                    options={opportunities.map((opportunity) => ({
                      id: String(opportunity.id),
                      name: `#${opportunity.id} — ${
                        opportunity.contact_name ||
                        opportunity.organization_name ||
                        opportunity.title
                      }`,
                      hint: opportunity.organization_name || undefined,
                      keywords: [
                        opportunity.title,
                        opportunity.contact_name,
                        opportunity.organization_name,
                        opportunity.email,
                      ]
                        .filter(Boolean)
                        .join(" "),
                    }))}
                  />
                </InlineFact>

                <InlineFact label="Opportunity Name:">
                  <input
                    value={opportunityName}
                    onChange={(event) => setOpportunityName(event.target.value)}
                    placeholder="—"
                    className="field-compact w-full rounded-md border border-transparent bg-transparent py-0.5 text-[12px] font-bold text-slate-800 outline-none transition hover:border-slate-200 focus:border-[#233353] dark:text-white"
                  />
                </InlineFact>
              </div>

              <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                <Field label="Organization Name" required>
                  <input
                    value={organizationName}
                    onChange={(event) => setOrganizationName(event.target.value)}
                    placeholder="Organization name"
                    className={INPUT}
                  />
                </Field>

                <Field label="Contact Person" required>
                  <div className="relative">
                    <input
                      value={contactName}
                      onChange={(event) => setContactName(event.target.value)}
                      placeholder="Contact person"
                      className={`${INPUT} pr-28`}
                    />

                    {designation && (
                      <span className="absolute right-2 top-1/2 max-w-[100px] -translate-y-1/2 truncate rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-600 dark:bg-[#0d2336] dark:text-slate-300">
                        {designation}
                      </span>
                    )}
                  </div>
                </Field>

                <Field label="Mobile Number" required>
                  <div className="flex items-center gap-2">
                    <span className="flex h-11 shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-200">
                      🇮🇳 +91 ▾
                    </span>

                    <input
                      value={mobileNumber}
                      inputMode="numeric"
                      onChange={(event) => setMobileNumber(capMobile(event.target.value))}
                      placeholder="xxxxxxxxxxx"
                      className={INPUT}
                    />
                  </div>
                </Field>

                <Field label="Email Address">
                  <input
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="Enter email address"
                    className={INPUT}
                  />
                </Field>

                <Field label="Assigned to" required>
                  <div className="relative">
                    {assignedToId && (
                      <span className="pointer-events-none absolute left-2 top-1/2 z-10 flex -translate-y-1/2 items-center gap-1.5 rounded-md bg-slate-100 px-2 py-1 text-[10px] font-semibold text-slate-700 dark:bg-[#0d2336] dark:text-slate-200">
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#233353] text-[7px] text-white">
                          {getInitials(userName(assignedToId))}
                        </span>
                        {userName(assignedToId)}
                      </span>
                    )}

                    <select
                      value={assignedToId}
                      onChange={(event) => setAssignedToId(event.target.value)}
                      className={`${INPUT} ${assignedToId ? "text-transparent" : ""}`}
                    >
                      <option value="">Select</option>

                      {users.map((user) => (
                        <option key={user.id} value={user.id}>
                          {user.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </Field>

                <div className="grid grid-cols-2 gap-5">
                  <Field label="Proposal Date">
                    <input
                      type="date"
                      value={quotationDate}
                      /* The validity follows the proposal date, which is
                         what the label beside it promises. It was fixed at
                         thirty days from today whatever the proposal was
                         dated, so backdating one left it valid for longer
                         than the offer said. */
                      onChange={(event) => {
                        const next = event.target.value;

                        setQuotationDate(next);
                        setValidationDate(validityFor(next));
                      }}
                      className={INPUT}
                    />
                  </Field>

                  <Field label="Validation Date(30 days)">
                    <input
                      type="date"
                      value={validationDate}
                      /* Still editable - thirty days is the default, not
                         a rule - but it cannot end before it begins. */
                      min={quotationDate || undefined}
                      onChange={(event) => setValidationDate(event.target.value)}
                      className={INPUT}
                    />
                  </Field>
                </div>
              </div>
            </FormSectionBlock>

            {/* ADDRESSES */}

            <FormSectionBlock icon={<FiMapPin size={16} />} title="Address Details">
              <BillingShippingHeader
                sameAsBilling={sameAsBilling}
                onToggle={setSameAsBilling}
              />

              <div className="mt-5 grid grid-cols-1 gap-6 md:grid-cols-2">
                <AddressFields
                  value={billing}
                  onChange={setBilling}
                  states={states}
                />

                <AddressFields
                  value={shipping}
                  onChange={setShipping}
                  states={states}
                  disabled={sameAsBilling}
                />
              </div>
            </FormSectionBlock>

            {/* PRODUCTS */}

            <FormSectionBlock
              icon={<ProductItemsIcon size={16} />}
              title="Products & Order Items"
              /* Inline with the heading, as the design has it - on its own
                 row it cost a full line and read as detached from the
                 table it fills. */
              action={
                <button
                  type="button"
                  onClick={openProductModal}
                  className="flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-[#233353] px-4 text-xs font-semibold text-white transition hover:bg-[#18243a]"
                >
                  <FiPlus size={13} />
                  Add Product
                </button>
              }
            >
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-[#17304a]">
                <table className="w-full min-w-[720px]">
                  <thead className="border-b border-slate-200 dark:border-[#17304a]">
                    <tr>
                      <Th>Product</Th>
                      <Th>Model / Variant</Th>
                      <Th>HSN / SAC</Th>
                      <Th>Qty</Th>
                      <Th>Discount</Th>
                      <Th>Tax</Th>
                      <Th>Warranty</Th>
                      <Th>Unit Price</Th>
                      <Th>Selling Price</Th>
                      <Th />
                    </tr>
                  </thead>

                  <tbody className="divide-y divide-slate-100 dark:divide-[#0d2336]">
                    {items.length === 0 && (
                      <tr>
                        <td
                          colSpan={10}
                          className="px-4 py-10 text-center text-xs text-slate-400"
                        >
                          No products added yet. Use Add Product to build the
                          quotation.
                        </td>
                      </tr>
                    )}

                    {items.map((item) => {
                      const editing = editingItemKey === item.key;

                      return (
                        /* The design has no pencil: clicking the row is what
                           puts its cells into edit mode. */
                        <tr
                          key={item.key}
                          onClick={() => setEditingItemKey(item.key)}
                          className={`cursor-pointer ${
                            editing
                              ? "bg-slate-50 dark:bg-[#071929]"
                              : "hover:bg-slate-50/60 dark:hover:bg-[#071929]/50"
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p className="text-xs font-bold text-slate-900 dark:text-white">
                              {item.product}
                            </p>

                            <p className="mt-0.5 text-[10px] text-slate-400">
                              SKU: {item.sku}
                            </p>
                          </td>

                          {/* The model is the product picked, or the
                              warranty term: it comes from the catalogue
                              and Masters, so it is not typed over here. */}
                          <td className="px-4 py-3">
                            <span className="text-[11px] text-slate-600 dark:text-slate-300">
                              {item.model}
                            </span>
                          </td>

                          {/* The classification the product is filed
                              under, and the seller answers for it. Change
                              it on the Product List, where it changes for
                              every document rather than this one. */}
                          <td className="px-4 py-3">
                            <span className="font-mono text-[11px] text-slate-600 dark:text-slate-300">
                              {item.hsn || "—"}
                            </span>
                          </td>

                          <td className="px-4 py-3">
                            {/* A warranty line's quantity follows the
                                products on its term, so it has no stepper. */}
                            {editing && !isWarrantyLine(item.sku) && !isAiLine(item.sku) ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() =>
                                    updateItem(item.key, {
                                      quantity: Math.max(1, item.quantity - 1),
                                    })
                                  }
                                  className={STEPPER}
                                >
                                  <FiMinus size={11} />
                                </button>

                                <span className="w-6 text-center text-[11px] font-semibold">
                                  {item.quantity}
                                </span>

                                <button
                                  type="button"
                                  onClick={() =>
                                    updateItem(item.key, {
                                      quantity: item.quantity + 1,
                                    })
                                  }
                                  className={STEPPER}
                                >
                                  <FiPlus size={11} />
                                </button>
                              </div>
                            ) : (
                              <span className="text-[11px] text-slate-600 dark:text-slate-300">
                                {item.quantity}
                              </span>
                            )}
                          </td>

                          {/* A transfer price is fixed. Nobody below the
                              CEO may discount it, so on a dealer proposal
                              the field is closed rather than left open for
                              a figure the chain would refuse. */}
                          <td className="px-4 py-3">
                            {/* Sold above the list price: no discount. */}
                            {item.markedUp ? (
                              <span className="text-[11px] text-slate-400" title="Sold above the list price - no discount">—</span>
                            ) : editing && priceBasis === PRICE_BASIS.ECP ? (
                              <span className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={formatPercent(item.discount)}
                                  onChange={(event) =>
                                    updateItem(item.key, {
                                      discount: Number(event.target.value) || 0,
                                    })
                                  }
                                  className={PERCENT_INPUT}
                                />
                                <span className="text-[10px] text-slate-400">%</span>
                              </span>
                            ) : editing ? (
                              <span
                                title="The transfer price is fixed; only the CEO may move it."
                                className="text-[11px] text-slate-400"
                              >
                                Fixed
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-600 dark:text-slate-300">
                                {formatPercent(item.discount)} %
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3">
                            {editing ? (
                              <span className="flex items-center gap-1">
                                <input
                                  type="number"
                                  min={0}
                                  max={100}
                                  value={item.tax}
                                  onChange={(event) =>
                                    updateItem(item.key, {
                                      tax: Number(event.target.value) || 0,
                                    })
                                  }
                                  className={PERCENT_INPUT}
                                />
                                <span className="text-[10px] text-slate-400">%</span>
                              </span>
                            ) : (
                              <span className="text-[11px] text-slate-600 dark:text-slate-300">
                                {item.tax} %
                              </span>
                            )}
                          </td>

                          {/* The cover quoted, and nothing about what it
                              costs: that is settled on the server from
                              Masters, so it cannot be retyped here. */}
                          <td className="px-4 py-3">
                            {isWarrantyLine(item.sku) || isAiLine(item.sku) ? (
                              <span className="text-[11px] text-slate-400">—</span>
                            ) : editing ? (
                              <select
                                value={item.warrantyTerm}
                                aria-label={`Warranty for ${item.model}`}
                                onChange={(event) =>
                                  updateItem(item.key, {
                                    warrantyTerm: event.target.value,
                                  })
                                }
                                className="h-8 w-full min-w-0 rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-800 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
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
                            ) : (
                              <span className="text-[11px] text-slate-600 dark:text-slate-300">
                                {item.warrantyTerm || "Standard"}
                              </span>
                            )}
                          </td>

                          {/* The price list decides the price. Which list
                              follows from the customer type, and the figure
                              on it is the company's — the discount is
                              the lever, and it is the one the approval
                              chain actually sees. A rate typed over the top
                              bypassed both. */}
                          <td className="px-4 py-3">
                            <span className="text-[11px] text-slate-600 dark:text-slate-300">
                              {item.unitPrice.toLocaleString("en-IN")}
                            </span>
                          </td>

                          {/* What the line actually sells at. Typing here
                              moves the discount rather than the price list,
                              so the approval chain still sees the lever it
                              is meant to see. Closed on a transfer price,
                              for the same reason the discount is. */}
                          <td className="px-4 py-3">
                            {editing && priceBasis === PRICE_BASIS.ECP ? (
                              <LineSellingPriceInput
                                unitPrice={item.unitPrice}
                                discount={item.discount}
                                listPrice={item.listPrice}
                                ariaLabel={`Selling price for ${item.model}`}
                                onPrice={(price) => updateItem(item.key, price)}
                              />
                            ) : (
                              <span className="text-[11px] text-slate-600 dark:text-slate-300">
                                {sellingPriceFor(
                                  item.unitPrice,
                                  item.discount,
                                ).toLocaleString("en-IN")}
                              </span>
                            )}
                          </td>

                          <td className="px-4 py-3">
                            <div className="flex items-center justify-end">
                              <button
                                type="button"
                                aria-label="Remove line"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  removeItem(item.key);
                                }}
                                className={`rounded-md p-1.5 text-rose-400 transition hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/20 ${
                                  editing ? "bg-rose-50 dark:bg-rose-950/20" : ""
                                }`}
                              >
                                <FiTrash2 size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* TOTALS */}

              <div className="mt-5 space-y-2.5">
                <SummaryRow label="Subtotal:" value={money(totals.subtotal)} />

                {/* The design has no summary-level Total Discount or ORC on a
                    quotation: discount is given per line, in the table's own
                    Discount column, and the totals below follow from that. */}
                {/* Both are optional on a proposal - a customer collecting
                    their own panels pays no delivery, and one with their own
                    AV contractor pays no installation. The box is always
                    there to type in; the tick decides whether what is typed
                    reaches the client. */}
                <SummaryRow
                  label="Freight Charges"
                  name="Freight Charges"
                  value={money(totals.freight)}
                  include={{
                    checked: includeFreight,
                    onChange: setIncludeFreight,
                    hint: "Tick to include the freight charges in the email draft and the PDF.",
                  }}
                  edit={{ amount: freight, onChange: setFreight }}
                />

                <SummaryRow
                  label="Installation"
                  name="Installation"
                  value={money(totals.installation)}
                  include={{
                    checked: includeInstallation,
                    onChange: setIncludeInstallation,
                    hint: "Tick to include the installation charges in the email draft and the PDF.",
                  }}
                  edit={{ amount: installation, onChange: setInstallation }}
                />

                <SummaryRow
                  label="Taxable Amount:"
                  value={money(totals.taxableAmount)}
                />

                {/* The rate carries a pencil in the design but nothing ever
                    called setGstPercent, so it was fixed at 18 with no way
                    to quote a line at 28% or an exempt supply at 0. */}
                <SummaryRow
                  label={`Estimated GST (${gstPercent}%):`}
                  name="Estimated GST"
                  value={`+${money(totals.gstAmount)}`}
                  edit={{
                    amount: gstPercent,
                    unit: "%",
                    onChange: (next) =>
                      setGstPercent(Math.min(100, Math.max(0, next))),
                  }}
                />

                <div className="border-t border-slate-200 pt-2.5 dark:border-[#17304a]">
                  <SummaryRow
                    label="Total Payable:"
                    value={money(totals.totalPayable)}
                    strong
                  />
                </div>
              </div>
            </FormSectionBlock>

            {/* TERMS */}

            <FormSectionBlock
              icon={<FiShield size={16} />}
              title="Terms, Conditions & Technical Notes"
            >
              <div className="rounded-xl bg-slate-50 p-4 dark:bg-[#0b2034]">
                <p className="mb-3 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                  Statutory &amp; Operational Clauses
                </p>

                {/* Ticked clauses print on the PDF, after the validity
                    line it works out from the proposal's validity date.
                    Each one can be reworded or removed, and new ones added. */}
                <div className="space-y-2.5">
                  {terms.map((term, index) =>
                    editingTerm === index ? (
                      <div key={`editing-${index}`} className="flex items-start gap-2.5">
                        <textarea
                          autoFocus
                          rows={2}
                          value={termDraft}
                          aria-label="Clause text"
                          placeholder="Write the clause as it should read on the proposal"
                          onFocus={(event) => {
                            // Carry on from the end of the clause, not the start.
                            const end = event.currentTarget.value.length;
                            event.currentTarget.setSelectionRange(end, end);
                          }}
                          onChange={(event) => setTermDraft(event.target.value)}
                          onKeyDown={(event) => {
                            if (event.key === "Enter" && !event.shiftKey) {
                              event.preventDefault();
                              saveTerm();
                            } else if (event.key === "Escape") {
                              cancelTerm();
                            }
                          }}
                          className="min-h-[52px] flex-1 resize-y rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-[11px] leading-relaxed text-slate-700 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-200"
                        />

                        <button
                          type="button"
                          onClick={saveTerm}
                          aria-label="Save clause"
                          title="Save (Enter)"
                          className="mt-1 rounded-md p-1.5 text-emerald-600 transition hover:bg-emerald-50 dark:hover:bg-emerald-950/30"
                        >
                          <FiCheck size={14} />
                        </button>

                        <button
                          type="button"
                          onClick={cancelTerm}
                          aria-label="Cancel editing"
                          title="Cancel (Esc)"
                          className="mt-1 rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 dark:hover:bg-[#0d2336]"
                        >
                          <FiX size={14} />
                        </button>
                      </div>
                    ) : (
                      <div key={`${index}-${term.label}`} className="group flex items-start gap-2.5">
                        <label className="flex flex-1 cursor-pointer items-start gap-2.5">
                          <input
                            type="checkbox"
                            checked={term.checked}
                            onChange={(event) =>
                              setTerms((current) =>
                                current.map((entry, i) =>
                                  i === index
                                    ? { ...entry, checked: event.target.checked }
                                    : entry,
                                ),
                              )
                            }
                            className="mt-0.5 h-3.5 w-3.5 cursor-pointer rounded border-slate-300 accent-[#233353]"
                          />

                          <span className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">
                            {term.label}
                          </span>
                        </label>

                        <button
                          type="button"
                          onClick={() => startEditingTerm(index)}
                          aria-label={`Edit clause ${index + 1}`}
                          title="Edit"
                          className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-[#233353] dark:hover:bg-[#0d2336] dark:hover:text-sky-400"
                        >
                          <FiEdit2 size={12} />
                        </button>

                        <button
                          type="button"
                          onClick={() => removeTerm(index)}
                          aria-label={`Remove clause ${index + 1}`}
                          title="Remove"
                          className="rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-950/20"
                        >
                          <FiTrash2 size={12} />
                        </button>
                      </div>
                    ),
                  )}

                  {terms.length === 0 && (
                    <p className="text-[11px] text-slate-400">
                      No clauses yet. Only the validity line will print.
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={addTerm}
                  disabled={editingTerm !== null}
                  className="mt-3 flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-3 py-1.5 text-[11px] font-semibold text-slate-600 transition hover:border-[#233353] hover:text-[#233353] disabled:cursor-not-allowed disabled:opacity-50 dark:border-[#17304a] dark:text-slate-300"
                >
                  <FiPlus size={12} />
                  Add Clause
                </button>
              </div>

              <div className="mt-5">
                <RichTextEditor
                  label="Commercial Remarks & Special Project Scope"
                  value={remarks}
                  onChange={(html) => setRemarks(html)}
                  ariaLabel="Commercial remarks"
                  minHeight={110}
                  placeholder="1. Scope excludes civil foundations..."
                />
              </div>
            </FormSectionBlock>
          </FormCard>

          {/* ---------------- RIGHT: ORDER SUMMARY ---------------- */}

          {/* Pinned exactly under the page header, whose height the
              header itself publishes. A guessed offset larger than the
              panel's natural position pushes it down straight away, which
              is where the gap above the summary came from. */}
          <div
            className="lg:sticky lg:self-start lg:top-[var(--form-header-offset,62px)]"
          >
            <FormCard>
              <FormSectionBlock
                first
                icon={<OrderSummaryIcon size={16} />}
                title="Order Summary"
              >
                <div className="rounded-xl bg-emerald-50 px-4 py-4 dark:bg-emerald-950/20">
                  <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
                    Total Payable
                  </p>

                  <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">
                    {money(totals.totalPayable)}
                  </p>
                </div>

                {/* The Pricing & Approval panel stood here. It restated
                    the discount already shown on the lines and the price
                    type already decided by the customer type, and carried a
                    second Send For Approval button beside the one in the
                    header. Who has to sign is told at the moment of asking,
                    which is where it matters. */}

                <div className="mt-5 flex items-center justify-between">
                  <p className="text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                    Payment Terms:
                  </p>

                  {/* Change this and the two figures below, the terms on the
                      PDF and the covering email all follow - they are all
                      read from this one number. */}
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      inputMode="decimal"
                      aria-label="Advance percentage"
                      value={advancePercent}
                      onChange={(event) =>
                        setAdvancePercent(
                          Math.min(
                            100,
                            Math.max(
                              0,
                              Number(event.target.value.replace(/[^\d.]/g, "")) || 0,
                            ),
                          ),
                        )
                      }
                      className="h-7 w-12 rounded-md border border-slate-200 px-1.5 text-right text-[11px] outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
                    />

                    <span className="text-[11px] text-slate-500">% advance</span>
                  </div>
                </div>

                <div className="mt-2.5 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-500">
                      {advancePercent}% Advance
                    </span>

                    <span className="text-[11px] font-semibold text-amber-600">
                      {money(totals.advanceAmount)}
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <span className="text-[11px] text-slate-500">
                      {100 - advancePercent}% Against Delivery
                    </span>

                    <span className="text-[11px] font-semibold text-blue-600">
                      {money(totals.onDeliveryAmount)}
                    </span>
                  </div>
                </div>

                <div className="mt-5 rounded-xl border border-dashed border-slate-300 p-3.5 dark:border-[#17304a]">
                  <div className="flex items-start gap-2.5">
                    <FiInfo size={14} className="mt-0.5 shrink-0 text-blue-500" />

                    <div>
                      <p className="text-[11px] font-bold text-slate-800 dark:text-white">
                        Opportunity Pipeline Stage
                      </p>

                      <p className="mt-1 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                        {opportunityId ? (
                          <>
                            Generating this proposal will automatically move
                            Opportunity{" "}
                            <span className="font-bold text-slate-700 dark:text-slate-200">
                              #{opportunityId}
                            </span>{" "}
                            to Proposal / Price Quote.
                          </>
                        ) : (
                          "Select an opportunity above to link this proposal to the pipeline."
                        )}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="mt-5 grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={saveAndDownload}
                    disabled={saving}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-200"
                  >
                    <FiDownload size={13} />
                    Download PDF
                  </button>

                  {/* A price may go to a customer whenever the person
                      selling says so. The signature the business asks for
                      is on the sales order, not on the proposal. */}
                  <button
                    type="button"
                    onClick={saveAndEmail}
                    disabled={saving}
                    className="flex h-10 items-center justify-center gap-1.5 rounded-lg bg-[#233353] text-xs font-semibold text-white transition hover:bg-[#18243a] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <FiMail size={13} />
                    Email Draft
                  </button>
                </div>

              </FormSectionBlock>
            </FormCard>
          </div>
        </form>

        {showProductModal && (
          <ProductPickerModal
            products={filteredProducts}
            categories={catalog.categories}
            notice={catalogNotice(catalog)}
            noticeIsError={Boolean(catalog.error)}
            picked={picked}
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
            warrantyTerms={warrantyTerms}
          />
        )}
      </div>
    );
  }

  /* --------------------------------------------------------------------------
     RENDER - LIST
  -------------------------------------------------------------------------- */

  return (
    <ListPage>
      <ListPageHeader
        title="Proposal"
        refreshing={refreshing}
        onRefresh={refresh}
        actions={
          <ListActionsMenu
            name="Proposals"
            rows={filtered}
            server={{ path: "/api/v1/exports/proposals", permission: "quotation.export" }}
            columns={quotationColumns}
            chart={[
              { label: "Total", value: stats.total },
              { label: "Draft", value: stats.drafts },
              { label: "Sent", value: stats.sent },
              { label: "Expired", value: stats.expired },
            ]}
          />
        }
      />

      {/* Five since Accepted came off: Total, Gross Value, Drafts,
          Sent, Expired. Left at six they sat in five-sixths of the row
          with a gap on the end. */}
      <StatGrid cols={5}>
        <StatCard
          compact
          label="Total Proposals"
          value={String(stats.total)}
          change={stats.totalChange.text}
          positive={stats.totalChange.up}
        />

        <StatCard
          compact
          label="Gross Value"
          value={compactMoney(stats.grossValue)}
          change={stats.grossValueChange.text}
          positive={stats.grossValueChange.up}
        />

        <StatCard
          compact
          label="Drafts"
          value={String(stats.drafts)}
          caption={`${compactMoney(stats.draftValue)} value`}
        />

        <StatCard
          compact
          label="Sent"
          value={String(stats.sent)}
          caption={`${compactMoney(stats.sentValue)} awaiting`}
        />

        {/* Accepted is gone with the status that fed it. What says a
            customer agreed is that a sales order exists. */}
        <StatCard compact label="Expired" value={String(stats.expired)} caption="" />
      </StatGrid>

      <div className="relative" ref={filterRef}>
        <ListToolbar
          search={search}
          onSearchChange={setSearch}
          placeholder="Search Order"
          activeFilterCount={activeFilterCount}
          onToggleFilters={() => {
            setDraftFilters(filters);
            setShowFilter((previous) => !previous);
          }}
          trailing={
            <PrimaryAction onClick={openCreate} icon={<FiPlus size={14} />}>
              Add New Proposal
            </PrimaryAction>
          }
        />

        {showFilter && (
          <FilterPopover
            value={draftFilters}
            onChange={setDraftFilters}
            customerTypes={customerTypes}
            users={users}
            states={states}
            onApply={() => {
              setFilters(draftFilters);
              setShowFilter(false);
              addToast("Proposal filters applied.", "success");
            }}
            onClear={() => {
              setDraftFilters(EMPTY_FILTERS);
              setFilters(EMPTY_FILTERS);
              setShowFilter(false);
              addToast("Filters cleared.", "info");
            }}
          />
        )}
      </div>

      {/* STATUS TABS */}

      {/* Tabs sit on the table's top edge, as folder tabs, in the design. */}
      <div>
      <div className="flex items-end gap-1 overflow-x-auto px-5">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => setStatusTab(tab.value)}
            className={`whitespace-nowrap rounded-t-lg px-3.5 py-1.5 text-[11px] font-medium transition-colors ${
              statusTab === tab.value
                ? "bg-[#233353] text-white dark:bg-[#2b4470]"
                : "bg-white text-[#474747] hover:bg-slate-50 dark:bg-[#071929] dark:text-slate-300 dark:hover:bg-[#0b2034]"
            }`}
          >
            {tab.label} ({tabCounts[tab.value] ?? 0})
          </button>
        ))}
      </div>

      <TableCard>
        {/* The rows scroll under the heading rather than past it. */}
        <div className="max-h-[calc(100vh-380px)] min-h-[260px] overflow-auto">
          <table className={`w-full min-w-[900px] ${LIST_TABLE}`}>
            <thead className="sticky top-0 z-20 border-b border-slate-200 dark:border-[#17304a]">
              <tr className="[&>th]:sticky [&>th]:top-0 [&>th]:bg-white dark:[&>th]:bg-[#071929]">
                {/* The select-all box had no bulk action behind it. */}
                <SortTh label="Proposal ID" sortKey="id" sort={sort} onSort={toggleSort} className="px-3 text-[11px] font-semibold text-slate-500" />
                {/* The organisation and where it is, and nothing else, as
                    the design has it. The contact is on the proposal itself
                    and on the opportunity beside this column; repeating it
                    here only made the row taller. */}
                <SortTh label="Organization Name" sortKey="organization" sort={sort} onSort={toggleSort} className="px-3 text-[11px] font-semibold text-slate-500" />
                <SortTh label="Opportunity" sortKey="opportunity" sort={sort} onSort={toggleSort} className="px-3 text-[11px] font-semibold text-slate-500" />
                <SortTh label="Order Value" sortKey="value" sort={sort} onSort={toggleSort} className="px-3 text-[11px] font-semibold text-slate-500" />
                <SortTh label="Assigned To" sortKey="assigned" sort={sort} onSort={toggleSort} className="px-3 text-[11px] font-semibold text-slate-500" />
                <SortTh label="Dates" sortKey="date" sort={sort} onSort={toggleSort} className="px-3 text-[11px] font-semibold text-slate-500" />
                <SortTh label="Status" sortKey="status" sort={sort} onSort={toggleSort} className="px-3 text-[11px] font-semibold text-slate-500" />
                <Th className="px-3! text-center">Actions</Th>
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-100 dark:divide-[#0d2336]/70">
              {loading && (
                <tr>
                  <td colSpan={8} className="px-4 py-16 text-center">
                    <CgSpinner className="mx-auto animate-spin text-2xl text-slate-400" />
                  </td>
                </tr>
              )}

              {!loading && paginated.length === 0 && (
                <tr>
                  <td
                    colSpan={8}
                    className="px-4 py-16 text-center text-xs text-slate-400"
                  >
                    No proposals found. Use Add New Proposal to raise one.
                  </td>
                </tr>
              )}

              {!loading &&
                paginated.map((quotation) => (
                  <tr
                    key={quotation.id}
                    /* The whole row opens the quotation, not just the action
                       menu - that is where the cursor already is. The
                       checkbox and the action cell stop the event so both
                       still work on their own. */
                    onClick={() =>
                      router.push(`/sales/quotations/${quotation.id}`)
                    }
                    className="cursor-pointer transition hover:bg-slate-50 dark:hover:bg-[#071929]/50"
                  >
                    <td className="px-3 py-4">
                      <span className="whitespace-nowrap text-[11px] font-medium text-slate-800 dark:text-slate-300">
                        #{quotation.quote_number}
                      </span>
                    </td>

                    <td className="px-3 py-4">
                      <p className="text-[12px] font-semibold text-slate-900 dark:text-white">
                        {quotation.organization_name || "—"}
                      </p>

                      <p className="flex items-center gap-1 text-[10px] text-slate-600 dark:text-slate-400">
                        <FiMapPin size={9} />
                        {quotation.state_name ||
                          quotation.billing_address?.state ||
                          "No address"}
                      </p>
                    </td>

                    <td className="px-3 py-4">
                      <p className="text-[12px] text-slate-700 dark:text-slate-300">
                        {quotation.opportunity_name ||
                          quotation.organization_name ||
                          "—"}
                      </p>

                      {quotation.opportunity_id && (
                        <p className="text-[10px] text-slate-500">
                          #{quotation.opportunity_id} ↗
                        </p>
                      )}
                    </td>

                    <td className="px-3 py-4">
                      <span className="whitespace-nowrap text-[10px] font-medium text-slate-800 dark:text-slate-200">
                        {compactMoney(quotation.total_payable)}
                      </span>
                    </td>

                    <td className="px-3 py-4">
                      <div className="inline-flex items-center gap-1.5 whitespace-nowrap rounded bg-slate-100 px-2 py-1 dark:bg-[#0b2034]">
                        <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-300 text-[8px] text-slate-700 dark:bg-[#17304a] dark:text-slate-200">
                          {getInitials(userName(quotation.assigned_to_id)).charAt(0)}
                        </span>

                        <span className="max-w-[110px] truncate text-[10px] text-slate-700 dark:text-slate-200">
                          {userName(quotation.assigned_to_id)}
                        </span>
                      </div>
                    </td>

                    <td className="px-3 py-4">
                      <span className="whitespace-nowrap text-[10px] text-slate-700 dark:text-slate-300">
                        {formatDate(quotation.quotation_date || quotation.created_at)}
                      </span>
                    </td>

                    <td className="px-3 py-4">
                      <StatusPill status={quotation.status} />
                    </td>

                    <td
                      className="px-3 py-4"
                      onClick={(event) => event.stopPropagation()}
                    >
                      <div className="flex items-center justify-center gap-1">
                        <button
                          type="button"
                          title="Send Proposal"
                          disabled={
                            !nextQuotationStatuses(quotation.status).includes(
                              QUOTATION_STATUS.SENT,
                            )
                          }
                          onClick={() => setSendTarget(quotation)}
                          className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-[#071929]"
                        >
                          <FiSend size={14} />
                        </button>

                        <div className="relative" data-row-menu>
                          <button
                            type="button"
                            title="More Actions"
                            ref={(node) => {
                              rowMenuAnchors.current[String(quotation.id)] = node;
                            }}
                            onClick={() =>
                              setRowMenuId((previous) =>
                                previous === quotation.id ? null : quotation.id,
                              )
                            }
                            className="rounded-lg p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-[#071929]"
                          >
                            <FiMoreVertical size={14} />
                          </button>

                          {/* Drawn over the page, so the last rows' menus
                              are not cut off by the scroll box. */}
                          <RowMenu
                            open={rowMenuId === quotation.id}
                            onClose={() => setRowMenuId(null)}
                            anchor={() => rowMenuAnchors.current[String(quotation.id)] ?? null}
                          >
                            <>
                              {quotation.status === QUOTATION_STATUS.DRAFT && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRowMenuId(null);
                                    openForEdit(String(quotation.id));
                                  }}
                                  className="flex w-full items-center rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#071929]"
                                >
                                  Edit Proposal
                                </button>
                              )}

                              {/* Expiry is not an action: the server lapses
                                  a proposal the day its validity date
                                  passes, so offering Mark as Expired asked
                                  somebody to do by hand what already
                                  happens - and left the Expired tab
                                  counting only the ones they remembered. */}
                              {manualStatuses(quotation.status).length === 0 && (
                                <p className="px-3 py-2 text-[11px] text-slate-400">
                                  No further actions —{" "}
                                  {quotationStatusLabel(quotation.status).toLowerCase()}{" "}
                                  is final.
                                </p>
                              )}

                              {manualStatuses(quotation.status).map(
                                (status) => (
                                  <button
                                    key={status}
                                    type="button"
                                    onClick={() => {
                                      if (status === QUOTATION_STATUS.SENT) {
                                        setRowMenuId(null);
                                        setSendTarget(quotation);
                                        return;
                                      }

                                      changeStatus(quotation, status);
                                    }}
                                    className="flex w-full items-center rounded-lg px-3 py-2 text-left text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-[#071929]"
                                  >
                                    {status === QUOTATION_STATUS.SENT
                                      ? "Send to Client"
                                      : `Mark as ${quotationStatusLabel(status)}`}
                                  </button>
                                ),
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
          pageSize={ROWS_PER_PAGE}
          totalItems={totalQuotations}
          totalPages={Math.max(1, Math.ceil(totalQuotations / ROWS_PER_PAGE))}
          onPageChange={setCurrentPage}
          noun="proposals"
        />
      </TableCard>
      </div>

      {sendTarget && (
        <SendQuotationModal
          quotation={sendTarget}
          sender={sender}
          onClose={closeSend}
          onSent={async (message) => {
            closeSend();
            addToast(message, "success");
            await fetchQuotations();
          }}
          /* The same refresh a send does. Without it the list kept the
             row as it was before the draft was written, so reopening
             the dialog in the same session read that stale copy and
             showed the defaults again - the draft was on the server the
             whole time, but only a reload could see it. */
          onSaved={async (message) => {
            closeSend();
            addToast(message, "success");
            await fetchQuotations();
          }}
          onError={(message) => addToast(message, "error")}
          onNotice={(message) => addToast(message, "info")}
        />
      )}
    </ListPage>
  );
}

/* ============================================================================
   SHARED STYLES
============================================================================ */

const INPUT =
  "h-11 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#233353] disabled:bg-slate-50 disabled:text-slate-400 dark:border-[#17304a] dark:bg-[#071929] dark:text-white";

const CELL_INPUT =
  "h-8 w-full min-w-[70px] rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-800 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";

/* A percentage is two or three characters. Letting the field fill its
   column made a 10 look like it was waiting for a paragraph, and put two
   wide boxes in the middle of a table that is otherwise read. Sized to
   the number, with the sign beside it so the unit is not lost. */
const PERCENT_INPUT =
  "h-8 w-14 rounded-md border border-slate-200 bg-white px-2 text-right text-[11px] text-slate-800 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white";

const STEPPER =
  "flex h-6 w-6 items-center justify-center rounded border border-slate-200 text-slate-500 transition hover:bg-slate-100 dark:border-[#17304a] dark:hover:bg-[#0d2336]";

/* ============================================================================
   SMALL COMPONENTS
============================================================================ */

/** Red for PDF/DOC, green for spreadsheets, as in the design. */
function fileTone(name: string) {
  return /\.(xls|xlsx|csv)$/i.test(name) ? "text-emerald-600" : "text-rose-500";
}

/** Column header with the sort chevrons used across the CRM tables. */
function SortLabel({ children }: { children: ReactNode }) {
  return (
    <span className="flex items-center gap-2">
      {children}

      <span className="flex flex-col leading-[6px] text-slate-300">
        <span>⌃</span>
        <span>⌄</span>
      </span>
    </span>
  );
}

/** Read-only "Label: value" pair used at the top of the create form. */
function InlineFact({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-[11px] text-slate-500 dark:text-slate-400">
        {label}
      </span>

      <span className="text-[12px] font-bold text-slate-800 dark:text-white">
        {children}
      </span>
    </div>
  );
}

function Field({
  label,
  required,
  children,
}: {
  label: string;
  required?: boolean;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement | null>(null);

  /* The asterisk used to be the whole of it: the control inside was
     never marked, so the form submitted with starred fields empty.
     Field wraps whatever the caller nests - a plain input here, a whole
     address block there - so rather than threading the flag through
     every one of them, it is set on the control this label belongs to.
     React does not manage `required` on these, so it does not undo it. */
  useEffect(() => {
    const control = box.current?.querySelector<HTMLInputElement>(
      "input, select, textarea",
    );

    if (control) control.required = Boolean(required);
  }, [required, children]);

  return (
    <div ref={box}>
      <label className="mb-1.5 block text-[11px] font-medium text-slate-600 dark:text-slate-300">
        {label}
        {required && <span className="text-rose-500"> *</span>}
      </label>

      {children}
    </div>
  );
}

function AddressFields({
  value,
  onChange,
  states,
  disabled,
}: {
  value: AddressState;
  onChange: (next: AddressState) => void;
  states: StateModel[];
  disabled?: boolean;
}) {
  const set = (patch: Partial<AddressState>) => onChange({ ...value, ...patch });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4">
        <Field label="Street Address" required>
          <input
            value={value.street}
            disabled={disabled}
            onChange={(event) => set({ street: event.target.value })}
            placeholder="Street Address, Building, Suite"
            className={INPUT}
          />
        </Field>

        <Field label="State / Province" required>
          <input
            value={value.state}
            disabled={disabled}
            onChange={(event) => set({ state: event.target.value })}
            placeholder="State"
            list="quotation-states"
            className={INPUT}
          />

          <datalist id="quotation-states">
            {states.map((state) => (
              <option key={state.id} value={state.name} />
            ))}
          </datalist>
        </Field>
      </div>

      <div className="grid grid-cols-3 gap-4">
        <Field label="City" required>
          <input
            value={value.city}
            disabled={disabled}
            onChange={(event) => set({ city: event.target.value })}
            placeholder="Type or select"
            className={INPUT}
          />
        </Field>

        <Field label="Country" required>
          <select
            value={value.country}
            disabled={disabled}
            onChange={(event) => set({ country: event.target.value })}
            className={INPUT}
          >
            <option value="">Select here</option>
            <option value="India">India</option>
            <option value="United States">United States</option>
            <option value="China">China</option>
            <option value="Malaysia">Malaysia</option>
            <option value="Indonesia">Indonesia</option>
          </select>
        </Field>

        <Field label="PIN / ZIP Code" required>
          <input
            value={value.zipCode}
            disabled={disabled}
            onChange={(event) =>
              set({ zipCode: capPinFor(value.country, event.target.value) })
            }
            placeholder="Pin Code"
            className={INPUT}
          />
        </Field>
      </div>
    </div>
  );
}

/**
 * One line of the quotation summary.
 *
 * The label sits in a right-aligned column and the figure in a fixed-width
 * one, so swapping the figure for its input on the pencil leaves every other
 * row exactly where it was.
 */
function SummaryRow({
  label,
  name,
  value,
  tone,
  strong,
  include,
  edit,
}: {
  label: string;
  /** Stable name for the controls; the visible label carries a live
      percentage, which would otherwise change under a screen reader. */
  name?: string;
  value: string;
  tone?: "rose";
  strong?: boolean;
  /** A charge the client can be given or not. Omit for a row that is
      always counted. Unticked, the row contributes nothing; the figure is
      kept, so ticking it back restores what was typed. */
  include?: {
    checked: boolean;
    onChange: (next: boolean) => void;
    /** Said under the row, so what the tick does is not a guess. */
    hint?: string;
  };
  /** Omit for a read-only row. */
  edit?: {
    amount: number;
    mode?: AmountMode;
    base?: number;
    /** "%" for a plain rate, where a rupee alternative makes no sense. */
    unit?: "%";
    onChange: (next: number) => void;
    onModeChange?: (next: AmountMode) => void;
  };
}) {
  /* The figure used to hide behind a pencil: the row showed a total, you
     clicked the pencil, and only then could you type. An amount that is
     meant to be filled in should be a box you can type in, so an editable
     row simply is one. */

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex w-full items-center justify-end gap-4">
        <span
        className={`flex items-center gap-1.5 text-[11px] ${
          strong
            ? "font-bold text-slate-800 dark:text-white"
            : "text-slate-500 dark:text-slate-400"
        }`}
      >
        {include && (
          <input
            type="checkbox"
            checked={include.checked}
            aria-label={`Include ${name || label}`}
            onChange={(event) => include.onChange(event.target.checked)}
            className="h-3.5 w-3.5 rounded border-slate-300 accent-[#233353]"
          />
        )}

        {label}
      </span>

        {/* Fixed width, whether it holds a figure or a box to type one in.
            The box is sized to the figure rather than to the column - a
            freight charge is six characters, not a paragraph. */}
        <div className="flex w-24 justify-end">
        {edit ? (
          edit.unit === "%" ? (
            /* A rate has no rupee alternative, so it gets a plain input
               rather than the ₹ / % selector the charges use. */
            <div className="flex w-full items-center justify-end gap-1">
              <input
                type="text"
                inputMode="decimal"
                aria-label={name || label}
                value={String(edit.amount)}
                onChange={(event) =>
                  edit.onChange(Number(event.target.value.replace(/[^\d.]/g, "")) || 0)
                }
                className="field-compact h-7 w-16 rounded-md border border-slate-200 px-2 text-right text-[11px] text-slate-800 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#051422] dark:text-white"
              />

              <span className="text-[11px] text-slate-500">%</span>
            </div>
          ) : (
            <AmountInput
              ariaLabel={name || label}
              width="w-24"
              value={edit.amount}
              mode={edit.mode}
              base={edit.base}
              onChange={edit.onChange}
              onModeChange={edit.onModeChange}
            />
          )
        ) : (
          <span
            className={`text-right text-[11px] ${
              strong
                ? "text-base font-bold text-slate-900 dark:text-white"
                : tone === "rose"
                  ? "font-semibold text-rose-500"
                  : "font-semibold text-slate-700 dark:text-slate-200"
            }`}
          >
            {value}
          </span>
        )}
        </div>
      </div>

      {/* What the tick actually does, rather than leaving it to be found
          out by sending a proposal without it. */}
      {include?.hint && (
        <p className="max-w-[320px] text-right text-[10px] leading-snug text-slate-400">
          {include.hint}
        </p>
      )}
    </div>
  );
}

/* ============================================================================
   FILTER POPOVER
============================================================================ */

function FilterPopover({
  value,
  onChange,
  customerTypes,
  users,
  states,
  onApply,
  onClear,
}: {
  value: QuotationFilters;
  onChange: (next: QuotationFilters) => void;
  customerTypes: CustomerTypeModel[];
  users: { id: string; name: string }[];
  states: StateModel[];
  onApply: () => void;
  onClear: () => void;
}) {
  const set = (patch: Partial<QuotationFilters>) => onChange({ ...value, ...patch });

  return (
    <div className="absolute right-0 top-full z-40 mt-2 w-[530px] rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-[#17304a] dark:bg-[#051422]">
      <div className="p-6">
        {/* Clear All Filter at the foot of the panel already does this -
            two buttons a few lines apart reading the same. */}
        <span className="mb-2 block text-[12px] font-semibold text-slate-600 dark:text-slate-300">
          Date Range
        </span>

        <div className="grid grid-cols-2 gap-4">
          <input
            type="date"
            value={value.dateFrom}
            max={value.dateTo || undefined}
            onChange={(event) => set({ dateFrom: event.target.value })}
            className={INPUT}
          />

          <input
            type="date"
            value={value.dateTo}
            /* To cannot be earlier than From. */
            min={value.dateFrom || undefined}
            onChange={(event) => set({ dateTo: event.target.value })}
            className={INPUT}
          />
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4">
          <Field label="Customer Type">
            <select
              value={value.customerType}
              onChange={(event) => set({ customerType: event.target.value })}
              className={INPUT}
            >
              <option value="">All Customer Types</option>

              {customerTypes.map((type) => (
                <option key={type.id} value={type.name}>
                  {type.name}
                </option>
              ))}
            </select>
          </Field>

          <Field label="Assigned To">
            <select
              value={value.assignedTo}
              onChange={(event) => set({ assignedTo: event.target.value })}
              className={INPUT}
            >
              <option value="">All Users</option>

              {users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-4">
          <Field label="Status">
            <select
              value={value.status}
              onChange={(event) => set({ status: event.target.value })}
              className={INPUT}
            >
              <option value="">All</option>

              {STATUS_TABS.filter((tab) => tab.value !== "All").map((tab) => (
                <option key={tab.value} value={tab.value}>
                  {tab.label}
                </option>
              ))}
            </select>
          </Field>

          <Field label="State">
            <select
              value={value.state}
              onChange={(event) => set({ state: event.target.value })}
              className={INPUT}
            >
              <option value="">All</option>

              {states.map((state) => (
                <option key={state.id} value={String(state.id)}>
                  {state.name}
                </option>
              ))}
            </select>
          </Field>
        </div>
      </div>

      <div className="flex items-center justify-end gap-5 border-t border-slate-200 px-6 py-4 dark:border-[#17304a]">
        <button
          type="button"
          onClick={onClear}
          className="text-xs font-semibold text-slate-600 transition hover:text-slate-900 dark:text-slate-300"
        >
          Clear All Filter
        </button>

        <button
          type="button"
          onClick={onApply}
          className="h-10 rounded-lg bg-[#233353] px-6 text-xs font-bold text-white transition hover:bg-[#18243a]"
        >
          Apply Filter
        </button>
      </div>
    </div>
  );
}

/* ============================================================================
   PRODUCT PICKER
============================================================================ */

function ProductPickerModal({
  products,
  categories,
  notice,
  noticeIsError,
  picked,
  warrantyCover,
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
  warrantyTerms,
}: {
  products: CatalogProduct[];
  /** The tabs, from what inventory holds. */
  categories: string[];
  /** Shown in place of the list while it loads, fails or is empty. */
  notice: string | null;
  noticeIsError: boolean;
  picked: LineItem[];
  /** Units of product on each warranty term, here and already on the
      proposal. A warranty item is offered only for a term that has some. */
  warrantyCover: Record<string, number>;
  /** Offered against each picked line. What a term costs is settled on
      the server, so only the choice is made here. */
  warrantyTerms: WarrantyTermOption[];
  /** Which price list to show, so the figure in the picker is the one the
      line will actually take. */
  priceBasis: PriceBasis;
  search: string;
  onSearch: (value: string) => void;
  category: string;
  onCategory: (value: string) => void;
  onToggle: (product: CatalogProduct) => void;
  onUpdate: (key: string, patch: Partial<LineItem>) => void;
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
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 p-5">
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
              const checked = picked.some((item) => item.productId === product.id);

              /* Nothing to sell, or no price to sell it at. Both read as
                 ordinary selectable rows before, so a line could be put
                 on a proposal at Rs 0.00 or against stock that is not
                 there - and the first anybody heard of it was the
                 customer's copy. An item already picked stays clickable
                 so it can be taken off again. */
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
                        ? "border-slate-400 bg-slate-50 dark:border-[#2a4straight] dark:bg-[#0b2034]"
                        : "border-slate-200 bg-white hover:bg-slate-50 dark:border-[#17304a] dark:bg-[#071929]"
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className={`mt-0.5 flex h-4 w-4 items-center justify-center rounded border text-[9px] ${
                        checked
                          ? "border-[#24395f] bg-[#24395f] text-white"
                          : unavailable
                            ? "border-slate-200 bg-slate-100 dark:border-[#17304a] dark:bg-[#0b2034]"
                            : "border-slate-300"
                      }`}
                    >
                      {checked ? "✓" : ""}
                    </span>

                    <div className="min-w-0">
                      <p className="truncate text-[11px] font-bold text-slate-800 dark:text-white">
                        {product.name}
                      </p>

                      <p className="mt-1 text-[10px] text-slate-500">
                        {/* The rate this line would actually take, which is
                            not always the list price: a dealer is bought
                            through at the transfer price. A catalogue line
                            the price list leaves blank says so — Rs 0.00
                            reads like a free product, and it reaches a
                            customer's document that way. */}
                        {rateFor(product, priceBasis) > 0 ? (
                          money(rateFor(product, priceBasis))
                        ) : (
                          <span className="font-medium text-amber-600">
                            Price not set
                          </span>
                        )}{" "}
                        · {product.service
                          ? warrantyCaption(product.id, warrantyCover)
                          : `${product.available} available`}
                        {missingDtp(product, priceBasis) && (
                          <span className="ml-1 font-medium text-amber-600">
                            · no DTP set, end customer price shown
                          </span>
                        )}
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
              <FiGrid size={13} className="text-slate-500" />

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
                      aria-label="Remove"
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
                        hidden={isWarrantyLine(item.sku) || isAiLine(item.sku)}
                        onClick={() =>
                          onUpdate(item.key, {
                            quantity: Math.max(1, item.quantity - 1),
                          })
                        }
                        className={STEPPER}
                      >
                        <FiMinus size={11} />
                      </button>

                      <span className="w-6 text-center text-[11px] font-semibold">
                        {item.quantity}
                      </span>

                      <button
                        type="button"
                        hidden={isWarrantyLine(item.sku) || isAiLine(item.sku)}
                        onClick={() =>
                          onUpdate(item.key, { quantity: item.quantity + 1 })
                        }
                        className={STEPPER}
                      >
                        <FiPlus size={11} />
                      </button>
                    </div>
                  </div>

                  <div className="mt-3 grid grid-cols-6 gap-2">
                    <div>
                      <label className="mb-1 block text-[9px] text-slate-500">
                        Unit Price (₹)
                      </label>

                      {/* From the price list, not typed. */}
                      <p className="flex h-[30px] items-center text-[11px] font-semibold text-slate-700 dark:text-slate-200">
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

                      {/* The cover quoted on this line. The price of it is
                          held against the product and applied on the
                          server, so it cannot be typed here. */}
                      {(isWarrantyLine(item.sku) || isAiLine(item.sku)) && (
                        <p className="flex h-[30px] items-center text-[11px] text-slate-400">—</p>
                      )}
                      <select
                        hidden={isWarrantyLine(item.sku) || isAiLine(item.sku)}
                        value={item.warrantyTerm}
                        onChange={(event) =>
                          onUpdate(item.key, { warrantyTerm: event.target.value })
                        }
                        aria-label={`Warranty for ${item.model}`}
                        className={CELL_INPUT}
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
                          onChange={(event) => onAi(item.sku, event.target.value === "yes")}
                          aria-label={`AI for ${item.model}`}
                          className={CELL_INPUT}
                        >
                          <option value="no">No</option>
                          <option value="yes">Yes</option>
                        </select>
                      ) : (
                        <p className="flex h-[30px] items-center text-[11px] text-slate-400">—</p>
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
                        className={CELL_INPUT}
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
                {picked.length ? money(lineTotal) : 0}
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

/* ============================================================================
   SEND QUOTATION
============================================================================ */

function SendQuotationModal({
  quotation,
  sender,
  onClose,
  onSent,
  onSaved,
  onError,
  onNotice,
}: {
  quotation: QuotationModel;
  sender: QuotationSender | null;
  onClose: () => void;
  onSent: (message: string) => void;
  /** A draft was written: close, and reload the row it was written to. */
  onSaved: (message: string) => void;
  onError: (message: string) => void;
  onNotice: (message: string) => void;
}) {
  /* A message saved from this dialog and never sent. The server writes
     the composed fields and leaves sent_at alone, so a subject with no
     sent_at is a draft; once it has actually gone out, the dialog opens
     fresh rather than on a copy of what the customer already has. */
  const draft = !quotation.sent_at && quotation.sent_subject ? quotation : null;

  const splitAddresses = (value?: string | null) =>
    (value || "")
      .split(",")
      .map((address) => address.trim())
      .filter(Boolean);

  const [to, setTo] = useState<string[]>(
    draft
      ? splitAddresses(draft.sent_to)
      : quotation.email
        ? [quotation.email]
        : [],
  );
  const [cc, setCc] = useState<string[]>(
    draft ? splitAddresses(draft.sent_cc) : [],
  );
  const [bcc, setBcc] = useState<string[]>(
    draft ? splitAddresses(draft.sent_bcc) : [],
  );
  const [showBcc, setShowBcc] = useState(Boolean(draft?.sent_bcc));

  const [subject, setSubject] = useState(
    draft?.sent_subject ||
      `Commercial & Technical Proposal [${quotation.quote_number}] — ${
        quotation.opportunity_name || quotation.organization_name || ""
      }`.trim(),
  );

  const defaultBody = useMemo(() => {
    const lines = [
      `Dear ${quotation.contact_name || "Sir/Madam"},`,
      "",
      `Please find attached the official proposal (${quotation.quote_number}) for the proposed ${
        quotation.opportunity_name || "requirement"
      }.`,
      "",
      "Key Highlights:",
      ...(quotation.items || []).map(
        (item) => `• ${item.quantity ?? 1}x ${item.model || item.product || "Item"}`,
      ),
      /* Total Payable already has GST added on top of the taxable amount,
         so it really is inclusive - but say by how much, and at what rate,
         rather than asserting a hardcoded 18%. */
      `• Total Value: ${money(quotation.total_payable)}${gstClause(quotation)}`,
      "",
      "Payment Terms:",
      ...paymentTerms(quotation).map((line) => `• ${line}`),
      "",
      quotation.validation_date
        ? `This offer is valid until ${new Date(
            quotation.validation_date,
          ).toLocaleDateString("en-IN", {
            timeZone: "Asia/Kolkata",
            day: "2-digit",
            month: "short",
            year: "numeric",
          })}.`
        : "",
      "",
      "The full proposal is attached as a PDF. Please let us know if you require any adjustments or technical clarifications.",
      "",
      "Warm regards,",
    ].filter((line, index, all) =>
      // Collapse the blank left behind when there is no validity date.
      line !== "" || all[index - 1] !== "",
    );

    return lines.join("\n");
  }, [quotation]);

  /* The saved body is the rich-text one, which is what the editor wants
     back; the plain part is derived from it on send. */
  const savedBody = draft?.sent_body || "";

  const [body, setBody] = useState(
    savedBody ? htmlToText(savedBody) : defaultBody,
  );
  const [bodyHtml, setBodyHtml] = useState(() =>
    savedBody || textToHtml(defaultBody),
  );

  const [options, setOptions] = useState<Record<SendOptionKey, boolean>>(() => {
    const saved = (draft?.send_options || {}) as Record<string, unknown>;

    return {
      track_opens: draft ? Boolean(saved.track_opens) : true,
      alert_on_download: Boolean(saved.alert_on_download),
      attach_gst_audit_trail: Boolean(saved.attach_gst_audit_trail),
      notify_lead_owner: draft ? Boolean(saved.notify_lead_owner) : true,
    };
  });

  const [sending, setSending] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);

  const toRef = useRef<HTMLInputElement | null>(null);

  /** Annexures the sender removed from this particular send.
   *
   *  A saved draft remembers which it kept, so the ones left out of
   *  that list are the ones that had been removed - otherwise an
   *  annexure dropped before saving came back attached. */
  const [dropped, setDropped] = useState<string[]>(() => {
    if (!draft) return [];

    const kept = new Set(
      ((draft.send_options as Record<string, unknown> | undefined)
        ?.attachment_keys as string[] | undefined) || [],
    );

    return (quotation.attachments || [])
      .filter((file) => file.key && !kept.has(file.key))
      .map((file) => file.name);
  });

  /** Files attached from the composer's paperclip, for this send only. */
  const [extraFiles, setExtraFiles] = useState<AttachmentState[]>([]);

  const recipients = to;

  /* The message as it stands, which both sending and saving need. */
  const composed = () => ({
    to: recipients.length ? recipients : [quotation.email || ""],
    cc,
    bcc,
    /* What the sender left in the Attached Documents list. Dropping
       one here now actually drops it from the message. */
    attachment_keys: [...(quotation.attachments || []), ...extraFiles]
      .filter((file) => !dropped.includes(file.name) && file.key)
      .map((file) => file.key as string),
    subject,
    body,
    body_html: bodyHtml,
    ...options,
  });

  /* Save as Draft used to call the same handler as Cancel: it closed
     the dialog and threw the message away, which looks exactly like a
     save. It is kept on the proposal now, so reopening the dialog
     brings back the recipients, the subject, the body, which annexures
     were left attached and which clauses were ticked. The proposal's
     status does not move - nothing has been sent. */
  const saveDraft = async () => {
    setSavingDraft(true);

    try {
      await saveQuotationEmailDraftApi(quotation.id, {
        ...composed(),
        test_only: false,
      });

      onSaved("Email draft saved. It will be here when you come back.");
    } catch (error) {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail || "The draft could not be saved.";

      console.error(error);
      onError(detail);
    } finally {
      setSavingDraft(false);
    }
  };

  const send = async (testOnly: boolean) => {
    if (!testOnly && recipients.length === 0) {
      onError("Add at least one recipient before sending.");
      return;
    }

    // Every address on the message, not just the To line. CC and BCC were
    // going out unchecked, so "fff" in CC reached the mail server and the
    // send failed there instead of here.
    const invalid = [...recipients, ...cc, ...bcc].find(
      (address) => !EMAIL_PATTERN.test(address),
    );

    if (!testOnly && invalid) {
      onError(`"${invalid}" is not a valid email address.`);
      return;
    }

    setSending(true);

    try {
      await sendQuotationApi(quotation.id, {
        ...composed(),
        test_only: testOnly,
      });

      if (testOnly) {
        onNotice("Test email sent to your own address.");
        setSending(false);
        return;
      }

      onSent(
        `${quotation.quote_number} emailed to ${recipients.join(", ")}.`,
      );
    } catch (error) {
      const detail =
        (error as { response?: { data?: { detail?: string } } })?.response?.data
          ?.detail || "The proposal could not be sent.";

      console.error(error);
      onError(detail);
      setSending(false);
    }
  };

  /* The button advertises Ctrl+Enter, so it has to actually work. */
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
        event.preventDefault();
        if (!sending) send(false);
      }

      if (event.key === "Escape") onClose();
    }

    document.addEventListener("keydown", handleKey);

    return () => document.removeEventListener("keydown", handleKey);
  });

  return (
    <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-5">
      <div className="flex max-h-[92vh] w-full max-w-[920px] flex-col overflow-hidden rounded-2xl bg-white shadow-2xl dark:bg-[#051422]">
        <div className="flex h-14 shrink-0 items-center justify-between border-b border-slate-200 px-6 dark:border-[#17304a]">
          <h2 className="text-sm font-semibold text-slate-800 dark:text-white">
            Send Proposal to Client
          </h2>

          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 transition hover:text-slate-700"
          >
            <FiX size={17} />
          </button>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-5 overflow-y-auto p-6 lg:grid-cols-[minmax(0,1fr)_240px]">
          <div>
            {/* HEADERS */}

            <div className="rounded-xl bg-slate-50 p-4 dark:bg-[#0b2034]">
              {/* Read-only: every quotation leaves through the one configured
                  SMTP account, so there is no per-user sender to choose. */}
              <HeaderRow label="FROM">
                <span
                  title={
                    sender?.email
                      ? `Sent via ${sender.email}`
                      : "Sent via the configured SMTP account"
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-medium text-slate-700 dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-200"
                >
                  <FiSend size={9} className="text-slate-400" />
                  {sender?.name || "Synergy CRM Portal"}
                </span>
              </HeaderRow>

              <HeaderRow
                label="TO"
                trailing={
                  <button
                    type="button"
                    onClick={() => toRef.current?.focus()}
                    className="whitespace-nowrap text-[11px] font-semibold text-blue-600"
                  >
                    + Add Recipient
                  </button>
                }
              >
                <ChipInput
                  inputRef={toRef}
                  values={to}
                  onChange={setTo}
                  placeholder="client@company.com"
                />
              </HeaderRow>

              <HeaderRow
                label="CC"
                trailing={
                  <button
                    type="button"
                    onClick={() => setShowBcc((previous) => !previous)}
                    className="whitespace-nowrap text-[11px] font-semibold text-blue-600"
                  >
                    + BCC
                  </button>
                }
              >
                <ChipInput values={cc} onChange={setCc} placeholder="Add CC" />
              </HeaderRow>

              {showBcc && (
                <HeaderRow label="BCC">
                  <ChipInput
                    values={bcc}
                    onChange={setBcc}
                    placeholder="Add BCC"
                  />
                </HeaderRow>
              )}

              <div className="flex items-start gap-3 pt-3">
                <span className="w-16 shrink-0 pt-2.5 text-right text-[10px] font-semibold text-slate-400">
                  SUBJECT
                </span>

                <input
                  value={subject}
                  onChange={(event) => setSubject(event.target.value)}
                  className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-[11px] text-slate-800 outline-none focus:border-[#233353] dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
                />
              </div>
            </div>

            {/* BODY */}

            <div className="mt-5">
              <RichTextEditor
                label="Message Body"
                value={bodyHtml}
                onChange={(html, text) => {
                  setBodyHtml(html);
                  setBody(text);
                }}
                onAttach={async (files) => {
                  /* Stored, not just named. These used to be listed and
                     then left behind: the message went with the proposal
                     PDF alone. */
                  const stored = await uploadAttachments(files, (file, why) =>
                    onError(`${file.name}: ${why}`),
                  );

                  if (stored.length) {
                    setExtraFiles((current) => [...current, ...stored]);
                  }
                }}
                ariaLabel="Message body"
                minHeight={260}
              />
            </div>
          </div>

          {/* SIDE PANELS */}

          <div className="space-y-5">
            {/* What the client is agreeing to pay and by when - the terms
                that go out on the PDF, shown here so the sender can see
                them without opening the attachment. */}
            <div className="rounded-xl border border-slate-200 p-4 dark:border-[#17304a]">
              <p className="mb-3 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Payment Terms
              </p>

              <div className="space-y-2">
                {paymentTerms(quotation).map((line) => (
                  <p
                    key={line}
                    className="text-[10px] leading-relaxed text-slate-600 dark:text-slate-300"
                  >
                    {line}
                  </p>
                ))}

                <div className="flex items-center justify-between border-t border-slate-100 pt-2 dark:border-[#17304a]">
                  <span className="text-[10px] font-semibold text-slate-500">
                    Total Payable
                  </span>
                  <span className="text-[11px] font-bold text-slate-800 dark:text-white">
                    {money(quotation.total_payable)}
                  </span>
                </div>

                {quotation.validation_date && (
                  <p className="text-[10px] text-slate-400">
                    Valid until{" "}
                    {new Date(quotation.validation_date).toLocaleDateString(
                      "en-IN",
                      { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric" },
                    )}
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-[#17304a]">
              <p className="mb-3 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Attached Documents &amp; Annexures
              </p>

              {/* The proposal itself always travels with the message. */}
              <div className="mb-2 flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-[#0b2034]">
                <FiFileText size={12} className="shrink-0 text-rose-500" />
                <span className="flex-1 truncate text-[10px] font-medium text-slate-700 dark:text-slate-200">
                  {quotation.quote_number || "Proposal"} (PDF)
                </span>
              </div>

              {(quotation.attachments || []).length + extraFiles.length === 0 && (
                <p className="text-[10px] text-slate-400">
                  No annexures attached to this proposal.
                </p>
              )}

              <div className="space-y-2">
                {[...(quotation.attachments || []), ...extraFiles]
                  .filter((file) => !dropped.includes(file.name))
                  .map((file, index) => (
                    <div
                      key={`${file.name}-${index}`}
                      className="flex items-center gap-2 rounded-lg bg-slate-50 px-2.5 py-2 dark:bg-[#0b2034]"
                    >
                      <FiFileText
                        size={12}
                        className={`shrink-0 ${fileTone(file.name)}`}
                      />

                      <span className="flex-1 truncate text-[10px] font-medium text-slate-700 dark:text-slate-200">
                        {file.name}
                      </span>

                      <button
                        type="button"
                        aria-label={`Remove ${file.name}`}
                        onClick={() =>
                          setDropped((current) => [...current, file.name])
                        }
                        className="shrink-0 text-slate-400 transition hover:text-rose-500"
                      >
                        <FiX size={11} />
                      </button>
                    </div>
                  ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 p-4 dark:border-[#17304a]">
              <p className="mb-3 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                Statutory &amp; Operational Clauses
              </p>

              <div className="space-y-3">
                {SEND_OPTIONS.map((option) => (
                  <label
                    key={option.key}
                    className="flex cursor-pointer items-start gap-2.5"
                  >
                    <input
                      type="checkbox"
                      checked={options[option.key]}
                      onChange={(event) =>
                        setOptions((current) => ({
                          ...current,
                          [option.key]: event.target.checked,
                        }))
                      }
                      className="mt-0.5 h-3.5 w-3.5 cursor-pointer rounded border-slate-300 accent-[#233353]"
                    />

                    <span className="text-[10px] leading-relaxed text-slate-600 dark:text-slate-300">
                      {option.label}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* FOOTER */}

        <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-6 py-4 dark:border-[#17304a]">
          <button
            type="button"
            onClick={() => send(true)}
            disabled={sending}
            className="flex items-center gap-1.5 text-xs font-semibold text-blue-600 transition hover:text-blue-700 disabled:opacity-50"
          >
            <FiSend size={13} />
            Send Test Email To Self
          </button>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onClose}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-rose-200 px-5 text-xs font-semibold text-rose-500 transition hover:bg-rose-50 dark:border-rose-900/40"
            >
              <FiX size={13} />
              Cancel
            </button>

            <button
              type="button"
              onClick={saveDraft}
              disabled={savingDraft || sending}
              className="flex h-10 items-center gap-1.5 rounded-lg border border-slate-200 px-5 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-[#17304a] dark:text-slate-200"
            >
              {savingDraft ? (
                <CgSpinner className="animate-spin" size={13} />
              ) : (
                <FiBookmark size={13} />
              )}
              {savingDraft ? "Saving..." : "Save as Draft"}
            </button>

            <button
              type="button"
              onClick={() => send(false)}
              disabled={sending}
              className="flex h-10 items-center gap-2 rounded-lg bg-[#233353] px-5 text-xs font-bold text-white transition hover:bg-[#18243a] disabled:opacity-50"
            >
              {sending ? (
                <CgSpinner className="animate-spin" size={14} />
              ) : (
                <FiSend size={13} />
              )}
              {sending ? "Sending..." : "Send Proposal Email (Ctrl+Enter)"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Recipient field from the design: each address is a removable chip, with a
 * free-text tail that commits on Enter, comma or blur.
 */
function ChipInput({
  values,
  onChange,
  placeholder,
  inputRef,
}: {
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  inputRef?: React.RefObject<HTMLInputElement | null>;
}) {
  const [draft, setDraft] = useState("");

  /* What was typed that is not an address. Kept so the field can say why
     it refused rather than silently dropping it - and so the text stays
     in the box to be corrected. */
  const [refused, setRefused] = useState<string[]>([]);

  const commit = () => {
    const entries = splitAddresses(draft);

    const addresses = entries.filter(
      (address) => EMAIL_PATTERN.test(address) && !values.includes(address),
    );

    const rejected = entries.filter((address) => !EMAIL_PATTERN.test(address));

    if (addresses.length) onChange([...values, ...addresses]);

    setRefused(rejected);

    // Anything refused stays in the box, so it can be corrected rather
    // than retyped. This is a mail field: "fff" is not a recipient, and
    // letting it become one only moves the failure to the mail server.
    setDraft(rejected.join(", "));
  };

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {values.map((address) => (
        <span
          key={address}
          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium ${
            EMAIL_PATTERN.test(address)
              ? "border-slate-200 bg-white text-slate-700 dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-200"
              : "border-rose-200 bg-rose-50 text-rose-600"
          }`}
        >
          <FiUser size={9} className="text-slate-400" />

          {address}

          <button
            type="button"
            aria-label={`Remove ${address}`}
            onClick={() => onChange(values.filter((entry) => entry !== address))}
            className="text-slate-400 transition hover:text-rose-500"
          >
            <FiX size={10} />
          </button>
        </span>
      ))}

      <input
        ref={inputRef}
        type="email"
        multiple
        value={draft}
        onChange={(event) => {
          setDraft(event.target.value);
          if (refused.length) setRefused([]);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" || event.key === ",") {
            event.preventDefault();
            commit();
            return;
          }

          if (event.key === "Backspace" && !draft && values.length) {
            onChange(values.slice(0, -1));
          }
        }}
        onBlur={commit}
        placeholder={values.length ? "" : placeholder}
        className="min-w-[140px] flex-1 bg-transparent py-1 text-[11px] text-slate-700 outline-none dark:text-slate-200"
      />

      {refused.length > 0 && (
        <p className="w-full text-[10px] font-medium text-rose-600">
          {refused.length === 1
            ? `"${refused[0]}" is not an email address.`
            : `${refused.length} of those are not email addresses.`}
        </p>
      )}
    </div>
  );
}

function HeaderRow({
  label,
  children,
  trailing,
}: {
  label: string;
  children: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-3 border-b border-slate-200 py-2.5 dark:border-[#17304a]">
      <span className="w-16 shrink-0 text-right text-[10px] font-semibold text-slate-400">
        {label}
      </span>

      <div className="min-w-0 flex-1">{children}</div>

      {trailing}
    </div>
  );
}
