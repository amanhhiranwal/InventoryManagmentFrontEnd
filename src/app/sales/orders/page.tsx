"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useUIStore } from "@/lib/store/ui.store";
import {
  addressErrors,
  capCode,
  capMobile,
  capPinFor,
  emailError,
  mobileError,
  organisationErrors,
  summariseProblems,
} from "@/lib/fieldChecks";

import {
  PRICE_BASIS,
  PRODUCT_CATALOG,
  priceBasisFor,
  productSku,
  rateFor,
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
import AmountInput, {
  resolveAmount,
  type AmountMode,
} from "@/components/crm/AmountInput";
import {
  LineDiscountInput,
  LineSellingPriceInput,
} from "@/features/pricing/LinePriceInputs";
import { formatPercent, rebaseLinePrice, type LinePrice } from "@/features/pricing/lineMath";
import { useWarrantyTerms } from "@/features/pricing/warrantyTerms";
import {
  getNextOrderNumberApi,
  SALES_ORDER_STATUS,
  SALES_ORDER_STATUS_LABEL,
  SalesOrderStatus as CanonicalSalesOrderStatus,
  createSalesOrderApi,
  getOrderAssigneesApi,
  getSalesOrderApi,
  type OrderAssignee,
  getSalesOrdersPageApi,
  updateSalesOrderApi,
  nextSalesOrderStatuses,
  salesOrderStatusLabel,
  updateSalesOrderStatusApi,
} from "@/features/salesOrders/api/salesOrders.api";
import {
  getQuotationApi,
  getQuotationsApi,
} from "@/features/quotations/api/quotations.api";
import { getOpportunityApi } from "@/features/opportunities/api/opportunities.api";
import { getCustomerApi } from "@/features/customers/api/customers.api";
import {
  getPaymentTermOptionsApi,
  type PaymentTermOption,
} from "@/features/proformaInvoices/api/proformaInvoices.api";
import { sendSalesOrderForApproval } from "@/features/salesOrders/sendForApproval";
import {
  ATTACHMENT_ACCEPT,
  StoredAttachment,
  asAttachments,
  uploadAttachments,
} from "@/features/attachments/attachments.api";
import { useAttachmentPreview } from "@/features/attachments/AttachmentList";
import StatCard from "@/components/crm/StatCard";
import { FORM_FIELDS } from "@/components/crm/FormCard";
import { percentChange } from "@/components/crm/kpiChange";
import Pagination from "@/components/crm/Pagination";
import { StatusPill } from "@/components/crm/Pill";
import FormPageHeader, {
  CancelButton,
  DraftButton,
  SubmitButton,
} from "@/components/crm/FormPageHeader";
import {
  LIST_TABLE,
  ListPageHeader,
  ListToolbar,
  PrimaryAction,
  StatGrid,
} from "@/components/crm/ListPageShell";
import ListActionsMenu, {
  ExportColumn,
} from "@/components/crm/ListActions";

import {
  FiSearch,
  FiPlus,
  FiMoreVertical,
  FiX,
  FiCalendar,
  FiFolder,
  FiInfo,
  FiEdit2,
  FiTrash2,
  FiMinus,
  FiBox,
  FiMapPin,
  FiUpload,
  FiShield,
  FiFileText,
} from "react-icons/fi";
import { OrderSummaryIcon, ProductItemsIcon } from "@/components/icons/SectionIcons";
import { useCloseOnOutsideClick } from "@/components/crm/useCloseOnOutsideClick";
import { SortTh, useTableSort } from "@/components/crm/sort";
import { RowMenu } from "@/components/crm/RowMenu";
import { hasPermission } from "@/features/auth/utils/permissions";
import { useShowThenRefresh } from "@/lib/requestMemory";

/** The columns the sales order list can be ordered by. */
type OrderSortKey =
  | "id"
  | "customer"
  | "company"
  | "value"
  | "assigned"
  | "date"
  | "status";

/* =========================================================
   TYPES
========================================================= */

interface OrderItem {
  product_id: string;
  description: string;
  rate: number;
  quantity_case: number;
  quantity_kg_ltr: number;
  price: number;
  discount?: number;
  tax_rate?: number;
  tax_amount?: number;
  line_total?: number;
}

interface Order {
  _id: string;
  customer_name: string;

  /** "SO-00003", assigned by the backend. */
  order_number?: string | null;
  /** Customer details saved with the order, incl. the primary contact. */
  customer_information?: Record<string, unknown> | null;

  company_name?: string;
  customer_type?: string;
  assigned_to?: string;
  assigned_to_name?: string;
  state?: string;
  status?: string;
  order_date?: string;
  created_at?: string;

  aging_0_30?: number;
  aging_31_60?: number;
  aging_61_90?: number;
  aging_91_120?: number;
  aging_121_180?: number;
  aging_above_180?: number;

  items: OrderItem[];

  total_amount: number;
  gst_amount: number;
  grand_total: number;

  discount_amount?: number;
  payment_status?: string;
  /** The approver an order waiting for approval is with ("AVP", "CEO"...). */
  waiting_on?: string | null;
}

type StatusFilter =
  | "All Orders"
  | "Draft"
  /* Every order climbs its chain now, so this is where most of them sit
     for a while - and there was no tab for it, which left the busiest
     state reachable only by scrolling All Orders. */
  | "Pending Approval"
  | "Approved"
  | "On Hold"
  | "Released"
  | "Completed"
  | "Cancelled";

interface FilterState {
  orderDateFrom: string;
  orderDateTo: string;
  customerType: string;
  assignedTo: string;
  status: string;
  state: string;
}

interface Product {
  id: string;
  name: string;
  category: string;
  price: number;
  /** Set only when the server sent stock - the CEO, the Founder and a super
      admin see it here; nobody else is told how many there are. */
  available?: number;
  hsn?: string;
  /** A warranty term sold as its own line, not stock. */
  service?: boolean;
}

/** One line of the revenue working. Read-only by design: every figure on
    it is entered somewhere above, and two places to edit one number is how
    the two end up disagreeing. */
function RevenueLine({
  label,
  value,
  minus,
  muted,
}: {
  label: string;
  value: string;
  minus?: boolean;
  muted?: boolean;
}) {
  return (
    <div className="flex items-center justify-between py-0.5">
      <span className="text-[11px] text-slate-500 dark:text-slate-400">
        {label}
      </span>

      <span
        className={`text-[11px] ${
          muted
            ? "italic text-slate-400"
            : minus
              ? "font-medium text-rose-500"
              : "font-semibold text-slate-700 dark:text-slate-200"
        }`}
      >
        {value}
      </span>
    </div>
  );
}

interface SelectedProduct {
  id: string;
  name: string;
  category: string;
  /** HSN for goods, SAC for a service, carried from the product. */
  hsn: string;
  price: number;
  quantity: number;
  discount: number;
  tax: number;
  /** The warranty term quoted on this line, by name. What it costs is
      decided by Masters and applied on the server, never here. */
  warrantyTerm: string;
  /** The price list's figure; ``price`` is above it only when marked up. */
  listPrice?: number;
  /** Sold above the list price: ``price`` is the selling price, and the
      line takes no discount. */
  markedUp?: boolean;
  /** AI taken on this Interactive Flat Panel; charged on the AI line. */
  ai?: boolean;
}

/* =========================================================
   CONSTANTS
========================================================= */

const PAGE_SIZE = 10;

const STATUS_TABS: StatusFilter[] = [
  "All Orders",
  "Draft",
  "Pending Approval",
  "Approved",
  "On Hold",
  "Released",
  "Completed",
  "Cancelled",
];

const CUSTOMER_TYPES = [
  "Distributor",
  "OEM",
  "End Customer",
  "Dealer",
  "Corporate",
  "Other",
];

const COUNTRIES = ["India", "United States", "China", "Malaysia", "Indonesia"];

const STATES = [
  "Delhi",
  "Maharashtra",
  "Pune",
  "Karnataka",
  "Gujarat",
  "Punjab",
  "Tamil Nadu",
  "Kerala",
];

const STATUS_OPTIONS = ["All", "Active", "Inactive"];

/* Seeded into every new order's Terms & Conditions block. Kept here rather
   than printed into the markup so the user can edit or remove any of them and
   what they end up with is what gets saved. */
const DEFAULT_COMMERCIAL_TERMS = [
  "Delivery Lead Time: 15 to 20 working days from receipt of initial mobilization advance and confirmed delivery slot.",
  "Warranty & Support: Standard 3-year comprehensive on-site OEM warranty on IFP panels and Core OPS compute modules.",
];

/* Payment terms sit in their own field rather than among the bullets
   above. Accounts read this one clause on its own - it decides what the
   proforma invoice asks for - and a bullet in a list is a poor place to
   go looking for it. */
/* Only a placeholder now. The terms an order carries are derived from the
   split it is on, so a sentence typed here cannot contradict the figures
   beside it - which is exactly what it was doing: a proposal accepted at
   60/40 converted into an order still reading "30% advance". */
const DEFAULT_PAYMENT_TERMS =
  "30% advance against Proforma Invoice; 70% balance upon delivery challan verification.";

/**
 * The advance a sentence is asking for.
 *
 * The terms are one piece of text and the percentage inside it is the
 * only part that varies, so it is read back out rather than kept as a
 * second control beside it. Null when there is no percentage to read, in
 * which case the split already in hand stands - a half-typed sentence
 * must not reset the figures to zero.
 */
const advanceFromTerms = (terms: string): number | null => {
  const match = /(\d+(?:\.\d+)?)\s*%/.exec(terms || "");

  if (!match) return null;

  const value = Number(match[1]);

  return Number.isFinite(value) && value >= 0 && value <= 100 ? value : null;
};

/**
 * The same sentence with its balance made to match an advance: the figure
 * written just before the word "balance" becomes whatever the advance leaves
 * (100 less the advance). Changing the 30 in "30% advance ...; 70% balance
 * upon delivery" to 40 then leaves it reading "40% advance ...; 60% balance",
 * and the person does not have to fix the second figure by hand and risk the
 * two not adding up. Text with no such figure is returned as it was.
 */
const withBalanceFor = (terms: string, advancePercent: number): string => {
  const balance = Math.round((100 - advancePercent) * 100) / 100;

  return terms.replace(
    /(\d+(?:\.\d+)?)(\s*%\s*balance)/i,
    (_whole, _figure, rest) => `${balance}${rest}`,
  );
};

/** The sentence that matches a split. Mirrors wording_for() on the server,
    which is what writes it onto the saved order. */
const wordingFor = (advancePercent: number, options: PaymentTermOption[]) => {
  const option = options.find(
    (candidate) => Math.abs(candidate.advance_percent - advancePercent) < 0.01,
  );

  if (option) return option.label;

  const balance = 100 - advancePercent;

  return (
    `${advancePercent}% advance against Proforma Invoice; ` +
    `${balance}% balance upon delivery challan verification.`
  );
};

/* =========================================================
   HELPERS
========================================================= */

/** Single GST rate applied to the order's taxable amount. */
const ORDER_GST_PERCENT = 18;

const money = (value: number) =>
  `₹${Number(value || 0).toLocaleString("en-IN", {
    maximumFractionDigits: 0,
  })}`;

/* Backend statuses are canonical; this maps one to its display label. */
const normalizeStatus = (status?: string) => salesOrderStatusLabel(status);

/** The stored status behind a tab, for asking the server for that tab.
 *
 * "All Orders" is no filter at all. Two stored statuses share the
 * "Released" label, so that tab stays a filter over what came back
 * rather than a request - there is no single status to ask for. */
const statusForTab = (tab: StatusFilter): string | undefined => {
  if (tab === "All Orders") return undefined;

  const matches = (Object.keys(SALES_ORDER_STATUS_LABEL) as CanonicalSalesOrderStatus[])
    .filter((status) => SALES_ORDER_STATUS_LABEL[status] === tab);

  return matches.length === 1 ? matches[0] : undefined;
};

/** What the row menu may move an order to directly.
 *
 * Approving is not on the list. An order is confirmed by its approval
 * chain clearing, not by somebody picking "Mark Approved" from a menu -
 * the server refuses it there anyway, so the item only ever produced a
 * refusal. Putting an order on hold or cancelling it are decisions a
 * person makes, and those stay. */
const quickStatuses = (status?: string) =>
  nextSalesOrderStatuses(status).filter(
    (next) =>
      next !== SALES_ORDER_STATUS.CONFIRMED &&
      next !== SALES_ORDER_STATUS.PENDING_APPROVAL,
  );

const getOrderDate = (order: Order) =>
  order.order_date || order.created_at || new Date().toISOString();

const getAssignedTo = (order: Order) =>
  order.assigned_to_name || order.assigned_to || "Unassigned";

const getCustomerType = (order: Order) => order.customer_type || "Distributor";

const getState = (order: Order) => order.state || "-";

/** An order as a spreadsheet row. */
const ORDER_COLUMNS: ExportColumn<Order>[] = [
  { header: "Order ID", value: (order) => order._id },
  { header: "Customer Name", value: (order) => order.customer_name },
  { header: "Company", value: (order) => order.company_name || "" },
  { header: "Order Value", value: (order) => order.grand_total },
  { header: "Assigned To", value: (order) => getAssignedTo(order) },
  {
    header: "Order Date",
    value: (order) => new Date(getOrderDate(order)).toLocaleDateString("en-IN"),
  },
  { header: "Status", value: (order) => normalizeStatus(order.status) },
  { header: "Customer Type", value: (order) => getCustomerType(order) },
  { header: "State", value: (order) => getState(order) },
];

/** The stages the chart is drawn across, in the order an order moves.
    "All Orders" is the tab, not a stage, so it is not one of them. */
const ORDER_CHART_STAGES: Exclude<StatusFilter, "All Orders">[] = [
  "Draft",
  "Pending Approval",
  "Approved",
  "On Hold",
  "Released",
  "Completed",
  "Cancelled",
];

/* The contact's real email from the customer details saved on the order. */
const getContactEmail = (order: Order) => {
  const contact = (order.customer_information?.primary_contact || {}) as Record<
    string,
    unknown
  >;

  return typeof contact.email === "string" ? contact.email : "";
};

/* =========================================================
   COMPONENT
========================================================= */

export default function OrdersListPage() {
  const { addToast } = useUIStore();

  const router = useRouter();
  const searchParams = useSearchParams();

  /* The business coordinator reads every approved order here, to check
     and track it, but raises and moves none - those are sales' and the
     desks'. A super admin holds every permission, so is never read-only. */
  const readOnly =
    hasPermission("coordination_desk.read") && !hasPermission("order.write");

  /* =======================================================
     ORDERS LIST STATE
  ======================================================= */

  const [orders, setOrders] = useState<Order[]>([]);

  /* The buttons the row menus hang from; the panel is drawn into the
     body and needs their place on screen. */
  const rowMenuAnchors = useRef<Record<string, HTMLButtonElement | null>>({});
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const [activeTab, setActiveTab] = useState<StatusFilter>("All Orders");

  /* How many orders match, and the figures across the top - both counted
     by the server over the whole list rather than over this page. */
  const [totalOrders, setTotalOrders] = useState(0);
  const [orderSummary, setOrderSummary] = useState<Record<string, any>>({});

  const [appliedSearch, setAppliedSearch] = useState("");

  const [search, setSearch] = useState("");

  const [showFilters, setShowFilters] = useState(false);

  /* Wraps the toolbar and the popover together, so the filter button
     itself does not count as an outside click. */
  const filterRef = useCloseOnOutsideClick(showFilters, () =>
    setShowFilters(false),
  );

  const [filters, setFilters] = useState<FilterState>({
    orderDateFrom: "",
    orderDateTo: "",
    customerType: "",
    assignedTo: "",
    status: "All",
    state: "All",
  });

  const [appliedFilters, setAppliedFilters] = useState<FilterState>(filters);

  const [page, setPage] = useState(1);


  const [openMenu, setOpenMenu] = useState<string | null>(null);


  /* =======================================================
     NEW SALES ORDER STATE
  ======================================================= */

  const [showCreateOrder, setShowCreateOrder] = useState(false);

  const [showProductModal, setShowProductModal] = useState(false);

  const [productSearch, setProductSearch] = useState("");

  const [productCategory, setProductCategory] = useState("All");

  /* Loaded while the form is open, not only once the picker opens: a
     change of customer type re-prices the lines from it. */
  const catalog = useInventoryCatalog(
    showProductModal || showCreateOrder,
    "order",
  );

  /* Summary charges. These inputs previously had defaultValue={0} and were
     bound to nothing, so anything entered was discarded and never reached
     the totals or the backend. */
  const [discountMode, setDiscountMode] = useState<AmountMode>("AMOUNT");
  const [discountInput, setDiscountInput] = useState<number | null>(null);
  const [orcMode, setOrcMode] = useState<AmountMode>("AMOUNT");
  const [orcInput, setOrcInput] = useState(0);
  const [freightCharges, setFreightCharges] = useState(0);
  const [installationLumpsum, setInstallationLumpsum] = useState(0);
  const [advanceReceived, setAdvanceReceived] = useState(0);

  /* The rate was a module constant, so every order was taxed at 18% with no
     way to quote an exempt supply or a 28% line. */
  const [gstPercent, setGstPercent] = useState(ORDER_GST_PERCENT);

  /* Offered against each line as a label. Cover is priced as a line of its
     own, from Masters, so picking a term here changes no figure. */
  const { terms: warrantyTerms, standard: defaultWarrantyTerm } =
    useWarrantyTerms();

  const [rawSelected, setSelectedProducts] = useState<SelectedProduct[]>(
    [],
  );
  /* What the table and picker show, total and save: each warranty line's
     quantity follows the products on its term, so it is never typed. */
  const selectedProducts = useMemo(
    () => alignAiLine(alignWarrantyLines(rawSelected, (item) => item.id), (item) => item.id),
    [rawSelected],
  );
  /* The AI price per panel from Masters; the AI line starts at it. */
  const aiRate = useAiRate();
  const warrantyCover = useMemo(
    () => unitsOnTerm(selectedProducts, (item) => item.id),
    [selectedProducts],
  );

  const [creatingOrder, setCreatingOrder] = useState(false);

  /* Set when the detail page sent us here to edit an existing order; the
     form then saves through the update endpoint instead of creating a
     second order. */
  const [editingOrderId, setEditingOrderId] = useState<number | null>(null);

  /* The edited order's status when it was opened. A draft being edited can
     still be sent for approval; an order past Draft is only saved. */
  const [editingOrderStatus, setEditingOrderStatus] = useState("");
  const editingDraft =
    editingOrderId !== null &&
    editingOrderStatus.toUpperCase() === SALES_ORDER_STATUS.DRAFT;

  /* Stored as soon as they are chosen, so the record keeps a file rather
     than only its name - and so it can be opened again from here. */
  const [attachments, setAttachments] = useState<StoredAttachment[]>([]);
  const [uploadingCount, setUploadingCount] = useState(0);
  const [isDraggingFiles, setIsDraggingFiles] = useState(false);
  const attachmentPreview = useAttachmentPreview();

  const attachmentInputRef = useRef<HTMLInputElement | null>(null);

  /* Commercial conditions carried onto every order. Editable, but seeded
     with the standard set so a user is not made to retype them each time. */
  const [commercialTerms, setCommercialTerms] = useState<string[]>([
    ...DEFAULT_COMMERCIAL_TERMS,
  ]);

  /* Once an order has gone for approval its terms are what was approved,
     so editing it opens them locked; Edit Terms unlocks them on purpose.
     A new order and a draft are never locked. */
  const [termsLocked, setTermsLocked] = useState(false);

  /* Share of the total expected up front; drives the Advance / Balance split
     the summary shows, which used to be a fixed 30/70 printed into the
     markup with nothing behind it. */
  const [advancePercent, setAdvancePercent] = useState(30);

  /* The splits a document can be issued on, served from one place so the
     proposal, this order and the proforma invoice all word them the same
     way. Held only in a ref: nothing renders the list - it is read when a
     proposal is converted, to turn the split it was accepted on into the
     sentence this order carries. */
  const termOptionsRef = useRef<PaymentTermOption[]>([]);

  /* What it costs us to shift the goods. A cost we carry rather than a
     charge the customer is billed, so it never touches the taxable amount
     - it only comes off what the order actually earns. */
  const [shiftingCharges, setShiftingCharges] = useState(0);

  /* The reference the next order would take, read once when the form
     opens. A preview rather than a reservation - the number is allocated
     on write - so the field says "next available" beside it. */
  const [nextOrderNumber, setNextOrderNumber] = useState("");

  useEffect(() => {
    getNextOrderNumberApi()
      .then(setNextOrderNumber)
      .catch(() => setNextOrderNumber(""));
  }, []);

  const [newOrder, setNewOrder] = useState({
    // Order Information
    salesOrderId: "",
    quotationId: "",
    orderDate: "",
    poNumber: "",
    poDate: "",
    assignedTo: "",
    salesExecutive: "",
    paymentTerms: DEFAULT_PAYMENT_TERMS,
    technicalNotes: "",

    // Customer Information
    customerName: "",
    companyName: "",
    customerType: "",
    gst: "",
    pan: "",
    cin: "",
    registration: "",
    primaryContact: "",
    phone: "",
    email: "",
    designation: "",
    state: "",

    // Billing Address
    billingStreet: "",
    billingCountry: "",
    billingState: "",
    billingCity: "",
    billingPin: "",

    // Shipping Address
    shippingStreet: "",
    shippingCountry: "",
    shippingState: "",
    shippingCity: "",
    shippingPin: "",

    sameAsBilling: false,

    // Requirements
    remarks: "",
  });

  /* Which price list this order is written against, from the customer
     type carried onto it. Mirrors price_type_for() on the server, so the
     screen and the approval chain cannot describe different deals. */
  const priceBasis: PriceBasis = priceBasisFor(newOrder.customerType);

  /* =======================================================
     FETCH ORDERS
  ======================================================= */

  const showThenRefresh = useShowThenRefresh();

  const fetchOrders = useCallback(
    async (showRefresh = false) => {
      try {
        if (showRefresh) {
          setRefreshing(true);
        } else {
          setLoading(true);
        }

        const query = { page, size: PAGE_SIZE, search: appliedSearch, status: statusForTab(activeTab) };

        await showThenRefresh(["orders", query], () => getSalesOrdersPageApi(query), (answer) => {
          setOrders(answer.orders as unknown as Order[]);
          setTotalOrders(answer.total);
          setOrderSummary(answer.summary);
          setLoading(false);
        });
      } catch (error) {
        console.error(error);

        addToast("Unable to fetch sales orders.", "error");
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [addToast, page, appliedSearch, activeTab, showThenRefresh],
  );

  /* Persist a sales order status change. The previous implementation had
     no path at all for this - status never reached the backend. */
  const changeOrderStatus = useCallback(
    async (order: Order, status: CanonicalSalesOrderStatus) => {
      try {
        const updated = await updateSalesOrderStatusApi(order._id, status);

        setOrders((current) =>
          current.map((item) =>
            item._id === order._id ? (updated as unknown as Order) : item,
          ),
        );

        setOpenMenu(null);

        addToast(
          `Order moved to ${SALES_ORDER_STATUS_LABEL[status]}.`,
          "success",
        );
      } catch (error: any) {
        console.error(error);

        addToast(
          error?.response?.data?.detail || "Failed to update order status.",
          "error",
        );
      }
    },
    [addToast],
  );

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  /* =======================================================
     ASSIGNED USERS
  ======================================================= */

  const assignedUsers = useMemo(() => {
    return Array.from(new Set(orders.map(getAssignedTo).filter(Boolean)));
  }, [orders]);

  /* =======================================================
     STATUS COUNTS
  ======================================================= */

  const activeFilterCount = useMemo(
    () =>
      Object.values(appliedFilters).filter(
        (value) => value && value !== "All",
      ).length,
    [appliedFilters],
  );

  const statusCounts = useMemo(() => {
    const counts: Record<StatusFilter, number> = {
      "All Orders": 0,
      Draft: 0,
      "Pending Approval": 0,
      Approved: 0,
      "On Hold": 0,
      Released: 0,
      Completed: 0,
      Cancelled: 0,
    };

    /* Counted by the server over every order this person can see. Two
       stored statuses can share a tab label, so they are added up here
       under the label they are shown as. */
    const byStatus: Record<string, number> = orderSummary.counts || {};

    for (const [status, n] of Object.entries(byStatus)) {
      const label = normalizeStatus(status);

      if (label in counts) {
        counts[label as StatusFilter] += Number(n) || 0;
      }
    }

    counts["All Orders"] = Number(orderSummary.total?.value ?? 0);

    return counts;
  }, [orderSummary]);

  /* =======================================================
     FILTER ORDERS
  ======================================================= */

  /* The search is the server's job now, and so is the status tab where
     it maps to one stored status. What is left here are the extra
     filters in the panel, over the page that came back. */
  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      const status = normalizeStatus(order.status);

      if (activeTab !== "All Orders" && status !== activeTab) {
        return false;
      }


      if (
        appliedFilters.customerType &&
        getCustomerType(order) !== appliedFilters.customerType
      ) {
        return false;
      }

      if (
        appliedFilters.assignedTo &&
        getAssignedTo(order) !== appliedFilters.assignedTo
      ) {
        return false;
      }

      if (
        appliedFilters.state &&
        appliedFilters.state !== "All" &&
        getState(order) !== appliedFilters.state
      ) {
        return false;
      }

      if (appliedFilters.status && appliedFilters.status !== "All") {
        const active = appliedFilters.status === "Active";

        const isActive = status !== "Completed";

        if (active !== isActive) {
          return false;
        }
      }

      const date = new Date(getOrderDate(order));

      if (appliedFilters.orderDateFrom) {
        const from = new Date(`${appliedFilters.orderDateFrom}T00:00:00`);

        if (date < from) {
          return false;
        }
      }

      if (appliedFilters.orderDateTo) {
        const to = new Date(`${appliedFilters.orderDateTo}T23:59:59`);

        if (date > to) {
          return false;
        }
      }

      return true;
    });
  }, [orders, activeTab, appliedFilters]);

  /* =======================================================
     PAGINATION
  ======================================================= */

  /* The server sent one page, so there is nothing left to slice, and the
     page count is of everything that matches. */
  const totalPages = Math.max(1, Math.ceil(totalOrders / PAGE_SIZE));

  const { sort, toggleSort, sortRows } = useTableSort<OrderSortKey, Order>({
    id: (order) => order.order_number || String(order._id || ""),
    customer: (order) => (order.customer_name || "").toLowerCase(),
    company: (order) => (order.company_name || "").toLowerCase(),
    value: (order) => Number(order.grand_total) || 0,
    assigned: (order) => getAssignedTo(order).toLowerCase(),
    date: (order) => new Date(getOrderDate(order) || 0).getTime() || 0,
    status: (order) => normalizeStatus(order.status).toLowerCase(),
  });

  const paginatedOrders = sortRows(filteredOrders);

  useEffect(() => {
    const timer = setTimeout(() => setAppliedSearch(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setPage(1);
  }, [appliedSearch, activeTab, appliedFilters]);

  /* =======================================================
     KPI
  ======================================================= */

  /* The four cards, counted by the server over every order this person
     can see - the same definitions as before: how many, what they are
     worth, how many are waiting and how many are finished. */
  const kpis = useMemo(() => {
    const card = (name: string) =>
      orderSummary[name] || { value: 0, this_month: 0, last_month: 0 };

    const figure = (name: string) => Number(card(name).value ?? 0);

    return {
      totalOrders: figure("total"),
      totalOrdersChange: percentChange(
        card("total").this_month,
        card("total").last_month,
      ),
      orderValue: figure("order_value"),
      orderValueChange: percentChange(
        card("order_value").this_month,
        card("order_value").last_month,
      ),
      pendingOrders: figure("pending"),
      completedOrders: figure("completed"),
    };
  }, [orderSummary]);

  /* =======================================================
     FILTER ACTIONS
  ======================================================= */

  const applyFilters = () => {
    setAppliedFilters(filters);
    setShowFilters(false);
  };

  const clearFilters = () => {
    const empty: FilterState = {
      orderDateFrom: "",
      orderDateTo: "",
      customerType: "",
      assignedTo: "",
      status: "All",
      state: "All",
    };

    setFilters(empty);
    setAppliedFilters(empty);
    setShowFilters(false);
  };

  /* =======================================================
     FORMATTERS
  ======================================================= */

  const formatDate = (value: string) => {
    const date = new Date(value);

    if (Number.isNaN(date.getTime())) {
      return "-";
    }

    return date.toLocaleDateString("en-IN", {
      timeZone: "Asia/Kolkata",
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  };


  /* =======================================================
     CREATE ORDER HELPERS
  ======================================================= */

  /* Who this order can be assigned to: the person signed in, and everyone
     below them. Read from the server, which holds the same list against what
     is posted, each time the form opens. A new order starts on the person
     signed in unless it already names somebody (one carried over from an
     opportunity). An order being edited is never given a name here: one
     raised before Assigned To was required, with none, has to be chosen for,
     not quietly handed to whoever opened it. */
  const [assignees, setAssignees] = useState<OrderAssignee[]>([]);

  useEffect(() => {
    if (!showCreateOrder) return;

    let live = true;
    const editing = editingOrderId !== null;

    getOrderAssigneesApi()
      .then((people) => {
        if (!live) return;

        setAssignees(people);

        const me = people.find((person) => person.is_me);

        if (me && !editing) {
          setNewOrder((current) =>
            current.assignedTo.trim() ? current : { ...current, assignedTo: me.name },
          );
        }
      })
      .catch((failure) => {
        /* The API client has already said so. Assigned To stays empty, and
           the order cannot be saved without it. */
        console.error(failure);
      });

    return () => {
      live = false;
    };
  }, [showCreateOrder, editingOrderId]);

  const updateNewOrder = (
    field: keyof typeof newOrder,
    value: string | boolean,
  ) => {
    setNewOrder((current) => ({
      ...current,
      [field]: value,
    }));
  };

  /* A new customer type can mean a new price list (DTP or ECP). The lines
     are re-priced against it here, the way the server will price them on
     save, so the screen never shows one total and stores another. */
  const changeCustomerType = (value: string) => {
    const basis = priceBasisFor(value);

    const unpriced: string[] = [];

    const repriced = rawSelected.map((item) => {
      const product =
        catalog.products.find((entry) => entry.id === item.id) ||
        PRODUCT_CATALOG.find((entry) => entry.id === item.id);

      if (!product) {
        unpriced.push(item.name);
        return item;
      }

      return rebaseLinePrice(item, rateFor(product, basis));
    });

    const moved = repriced.some(
      (item, index) =>
        item.price !== rawSelected[index].price ||
        item.markedUp !== rawSelected[index].markedUp,
    );

    setSelectedProducts(repriced);
    updateNewOrder("customerType", value);

    if (moved) {
      addToast(
        `Line prices moved to the ${basis === PRICE_BASIS.ECP ? "end customer (ECP)" : "transfer (DTP)"} price list for ${value || "this customer type"}.`,
        "info",
      );
    }

    if (basis !== priceBasis && unpriced.length) {
      addToast(
        `Could not re-price ${unpriced.join(", ")} for ${value || "this customer type"}${catalog.loading ? " - products are still loading" : ""}. Check the price before sending; the order is priced from the list on save.`,
        "warning",
      );
    }
  };

  const MAX_ATTACHMENT_SIZE = 10 * 1024 * 1024;

  /* The same list the server stores (attachment_store.ALLOWED), checked
     by extension: a browser can report a JPEG's type as "" or
     "image/pjpeg", and the server decides by extension too. */
  const ALLOWED_ATTACHMENT_EXTENSIONS = ATTACHMENT_ACCEPT.split(",");

  const addAttachments = async (files: File[]) => {
    const validFiles: File[] = [];

    files.forEach((file) => {
      const extension = `.${file.name.split(".").pop() || ""}`.toLowerCase();

      if (!ALLOWED_ATTACHMENT_EXTENSIONS.includes(extension)) {
        addToast(
          `${file.name}: Only PDF, Word, Excel and image (JPG, JPEG, PNG, WEBP) files are allowed.`,
          "warning",
        );
        return;
      }

      if (file.size > MAX_ATTACHMENT_SIZE) {
        addToast(`${file.name}: File size must be 10MB or less.`, "warning");
        return;
      }

      validFiles.push(file);
    });

    if (!validFiles.length) return;

    // Up to the server now rather than at save: the file is then on the
    // record whatever happens to this tab, and can be opened from the
    // list the moment it finishes.
    setUploadingCount((count) => count + validFiles.length);

    try {
      const stored = await uploadAttachments(validFiles, (file, reason) =>
        addToast(`${file.name}: ${reason}`, "warning"),
      );

      setAttachments((current) => {
        const already = new Set(current.map((file) => file.key || file.name));

        return [
          ...current,
          ...stored.filter((file) => !already.has(file.key || file.name)),
        ];
      });
    } finally {
      setUploadingCount((count) => Math.max(0, count - validFiles.length));
    }
  };

  const handleAttachmentChange = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = Array.from(event.target.files || []);

    if (files.length > 0) {
      void addAttachments(files);
    }

    // Allows selecting the same file again after removing it.
    event.target.value = "";
  };

  const handleAttachmentDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();

    setIsDraggingFiles(false);

    const files = Array.from(event.dataTransfer.files || []);

    if (files.length > 0) {
      void addAttachments(files);
    }
  };

  const removeAttachment = (index: number) => {
    setAttachments((current) =>
      current.filter((_, fileIndex) => fileIndex !== index),
    );
  };

  const formatFileSize = (size: number) => {
    if (size < 1024) {
      return `${size} B`;
    }

    if (size < 1024 * 1024) {
      return `${(size / 1024).toFixed(1)} KB`;
    }

    return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  };

  const openCreateOrder = () => {
    const now = new Date();

    setNewOrder((current) => ({
      ...current,
      salesOrderId: "",
      /* The date input needs YYYY-MM-DD; an ISO timestamp renders blank. */
      orderDate: now.toISOString().slice(0, 10),
    }));

    setShowCreateOrder(true);
    setShowFilters(false);
    setTermsLocked(false);
    setSelectedProducts([]);
    setAttachments([]);
    setIsDraggingFiles(false);
    setDiscountMode("AMOUNT");
    setDiscountInput(null);
    setOrcMode("AMOUNT");
    setOrcInput(0);
    setFreightCharges(0);
    setInstallationLumpsum(0);
    setAdvanceReceived(0);
    setGstPercent(ORDER_GST_PERCENT);
  };

  const closeCreateOrder = () => {
    setShowCreateOrder(false);
    setEditingOrderId(null);
    setTermsLocked(false);
    setShowProductModal(false);
    setSelectedProducts([]);
    setAttachments([]);
    setIsDraggingFiles(false);
    setDiscountMode("AMOUNT");
    setDiscountInput(null);
    setOrcMode("AMOUNT");
    setOrcInput(0);
    setFreightCharges(0);
    setInstallationLumpsum(0);
    setAdvanceReceived(0);
    setGstPercent(ORDER_GST_PERCENT);
  };

  /* -------------------------------------------------------
     EDIT AN EXISTING ORDER

     The detail page's Edit Order button navigates here with ?edit=<id>.
     Everything the form collects is read back off the saved order so the
     user edits what is actually stored, not a blank form.
  ------------------------------------------------------- */

  const openOrderForEdit = useCallback(
    async (id: string) => {
      try {
        const saved = await getSalesOrderApi(id);

        const info = (saved.customer_information || {}) as Record<string, any>;
        const contact = (info.primary_contact || {}) as Record<string, any>;
        const billing = (saved.billing_address || {}) as Record<string, any>;
        const shipping = (saved.shipping_address || {}) as Record<string, any>;

        const toDateInput = (value?: string | null) =>
          value ? String(value).slice(0, 10) : "";

        setNewOrder({
          salesOrderId: saved.order_number || "",
          quotationId: saved.quotation_id || "",
          orderDate: toDateInput(saved.order_date),
          poNumber: saved.po_number || "",
          poDate: toDateInput(saved.po_date),
          assignedTo: saved.assigned_to || "",
          salesExecutive: saved.sales_executive || "",
          paymentTerms: saved.payment_terms || DEFAULT_PAYMENT_TERMS,
          technicalNotes: saved.technical_notes || "",

          customerName: saved.customer_name || "",
          companyName: saved.company_name || "",
          customerType: saved.customer_type || "",
          gst: info.gst || "",
          pan: info.pan || "",
          cin: info.cin || "",
          registration: info.registration || "",
          primaryContact: contact.name || "",
          phone: contact.phone || "",
          email: contact.email || "",
          designation: contact.designation || "",
          state: saved.state || "",

          billingStreet: billing.street || "",
          billingCountry: billing.country || "",
          billingState: billing.state || "",
          billingCity: billing.city || "",
          billingPin: billing.pin || "",

          shippingStreet: shipping.street || "",
          shippingCountry: shipping.country || "",
          shippingState: shipping.state || "",
          shippingCity: shipping.city || "",
          shippingPin: shipping.pin || "",

          sameAsBilling: false,

          remarks: saved.remarks || "",
        });

        setSelectedProducts(
          (saved.items || []).map((item: any, index: number) => {
            /* The line's category is not stored on the order - it is a
               property of the catalogue product. Looking it back up keeps
               the Product column populated without a column that would go
               stale the moment a product was recategorised. */
            const catalogued = PRODUCT_CATALOG.find(
              (product) => product.id === String(item.product_id),
            );

            return {
              id: String(item.product_id || `line-${index}`),
              name: item.model || item.description || item.item || "Product",
              category:
                item.product || catalogued?.category || item.category || "",
              hsn: item.hsn || catalogued?.hsn || "",
              /* The rate is what the server settled the line at; price is
                 only what the client last sent, and can be missing. */
              price: Number(item.rate ?? item.price) || 0,
              quantity: Number(item.quantity_case ?? item.qty) || 1,
              discount: Number(item.discount) || 0,
              tax: Number(item.tax_rate) || 0,
              warrantyTerm: item.warranty_term || "",
              listPrice: Number(item.list_price) || Number(item.rate ?? item.price) || 0,
              markedUp: Boolean(item.marked_up),
              ai: Boolean(item.ai),
            };
          }),
        );

        setDiscountMode((saved.discount_mode as AmountMode) || "AMOUNT");
        setDiscountInput(
          saved.discount_input === undefined ? null : saved.discount_input,
        );
        setOrcMode((saved.orc_mode as AmountMode) || "AMOUNT");
        setOrcInput(saved.orc_input || 0);
        setFreightCharges(saved.freight_charges || 0);
        setShiftingCharges(saved.shifting_charges || 0);
        setInstallationLumpsum(saved.installation_lumpsum || 0);
        setAdvanceReceived(saved.advance_received || 0);
        setGstPercent(
          saved.gst_percent === null || saved.gst_percent === undefined
            ? ORDER_GST_PERCENT
            : saved.gst_percent,
        );
        setAdvancePercent(
          saved.advance_percent === null || saved.advance_percent === undefined
            ? 30
            : saved.advance_percent,
        );
        setCommercialTerms(
          saved.commercial_terms?.length
            ? saved.commercial_terms
            : [...DEFAULT_COMMERCIAL_TERMS],
        );
        setTermsLocked(
          String(saved.status || "").toUpperCase() !== SALES_ORDER_STATUS.DRAFT,
        );

        /* The files already on the order. Left out, the list stays empty
           and saving sends it that way, which erases every attachment the
           order had - including the dispatch documents. */
        setAttachments(asAttachments(saved.attachments));

        setEditingOrderId(saved.id);
        setEditingOrderStatus(String(saved.status || ""));
        setShowCreateOrder(true);
        return true;
      } catch (error: any) {
        console.error(error);

        addToast(
          error?.response?.data?.detail || "Unable to open this order.",
          "error",
        );
        return false;
      }
    },
    [addToast],
  );

  /* -------------------------------------------------------
     RAISE ONE FROM WHAT CAME BEFORE

     A repeat customer's second order is mostly their first one again:
     the same company, the same addresses, the same registration numbers,
     the same terms. Re-keying all of it is how those fields end up
     disagreeing between two orders for the same customer.

     Two ways in, differing only in whether the products come too:

       ?duplicate=<id>   the whole order again, lines and all
       ?repeat=<id>      the same order's details, without its products

     Neither carries anything that identifies the original - its number,
     the customer's PO, the dates or what has been paid - because this is
     a new order, not a copy of an old one pretending to be new.
  ------------------------------------------------------- */

  const prefillFromOrder = useCallback(
    async (id: string, withProducts: boolean) => {
      if (!(await openOrderForEdit(id))) return false;

      setEditingOrderId(null);
      /* A new order's terms are open, whatever stage the copied one reached. */
      setTermsLocked(false);
      setAttachments([]);

      setNewOrder((current) => ({
        ...current,
        salesOrderId: "",
        quotationId: "",
        poNumber: "",
        poDate: "",
        orderDate: new Date().toISOString().slice(0, 10),
        remarks: "",
      }));

      if (!withProducts) {
        setSelectedProducts([]);
        /* The charges and discount were the price of those goods. */
        setFreightCharges(0);
        setShiftingCharges(0);
        setInstallationLumpsum(0);
        setOrcInput(0);
        setDiscountInput(null);
      }

      setAdvanceReceived(0);
      return true;
    },
    [openOrderForEdit],
  );

  const duplicateParam = searchParams.get("duplicate");
  const repeatParam = searchParams.get("repeat");

  /* Guards against running twice for the same order, which a re-render
     would otherwise do. The parameter is cleared at the end rather than the
     start: clearing it first re-renders, and the prefill was being thrown
     away half-finished. */
  const copyHandled = useRef("");

  useEffect(() => {
    const source = duplicateParam || repeatParam;
    const key = `${duplicateParam ? "duplicate" : "repeat"}:${source}`;

    if (!source || copyHandled.current === key) return;

    copyHandled.current = key;

    prefillFromOrder(source, Boolean(duplicateParam))
      .then((copied) => {
        if (!copied) return;
        addToast(
          duplicateParam
            ? "Copied from the previous order. Check the products and dates before saving."
            : "Details carried over from their last order. Add the products for this order.",
          "info",
        );
      })
      .finally(() => router.replace("/sales/orders"));
  }, [duplicateParam, repeatParam, prefillFromOrder, router, addToast]);

  /* A customer who has never ordered has no previous order to carry
     details across from, but the customer record holds the same facts -
     organisation, contact, address, registration numbers, type. Starting
     them on a blank form threw all of that away and asked somebody to
     re-key what the system already knew. */
  const customerParam = searchParams.get("customer");
  const customerHandled = useRef("");

  useEffect(() => {
    if (!customerParam || customerHandled.current === customerParam) return;

    customerHandled.current = customerParam;

    (async () => {
      try {
        const customer = await getCustomerApi(customerParam);

        openCreateOrder();

        /* The customer record has one address. It stands for both until
           somebody says otherwise, which is what the Same As Billing tick
           means on the form anyway. */
        setNewOrder((current) => ({
          ...current,
          customerName: customer.contact_name || customer.name || "",
          companyName: customer.name || "",
          customerType: customer.customer_type || "",
          email: customer.email || "",
          phone: customer.phone || "",
          gst: customer.gst || "",
          pan: customer.pan || "",
          /* The form calls the certificate of incorporation number "cin". */
          cin: customer.coi || "",
          state: customer.state || "",
          designation: customer.designation || "",

          billingStreet: customer.address || "",
          billingCountry: customer.country || "India",
          billingState: customer.state || "",
          billingCity: customer.city || "",
          billingPin: customer.pin_code || "",

          shippingStreet: customer.address || "",
          shippingCountry: customer.country || "India",
          shippingState: customer.state || "",
          shippingCity: customer.city || "",
          shippingPin: customer.pin_code || "",
        }));

        addToast(
          `Starting an order for ${customer.name || "this customer"}. Add the products.`,
          "info",
        );
      } catch (error) {
        console.error(error);

        addToast("Could not read that customer.", "error");
        setShowCreateOrder(true);
      } finally {
        router.replace("/sales/orders");
      }
    })();
    /* openCreateOrder is deliberately not a dependency: it is redefined
       every render, and the ref above already stops this running twice.
       Listing it would re-run the effect on every render instead. */
  }, [customerParam, router, addToast]);

  const editParam = searchParams.get("edit");

  useEffect(() => {
    if (!editParam) return;

    openOrderForEdit(editParam);

    /* Clear the parameter so a refresh, or closing the form, does not
       reopen the editor behind the user's back. */
    router.replace("/sales/orders");
  }, [editParam, openOrderForEdit, router]);

  /* Convert To Sales Order on a quotation lands here with ?quotation=QT-####.
     Opening the form with that reference already filled is what ties the new
     order back to the quotation - and through it to the opportunity. */
  /* Loaded once. The form is usable without it - an unlisted split is
     still offered rather than silently replaced with the nearest one. */
  useEffect(() => {
    getPaymentTermOptionsApi()
      .then((options) => {
        termOptionsRef.current = options;
      })
      .catch(() => {
        /* The sentence is derived without the list when it is missing. */
      });
  }, []);

  const quotationParam = searchParams.get("quotation");
  const quotationIdParam = searchParams.get("quotationId");

  /* Everything the quotation already agreed with the customer - who they
     are, where it ships, the products and the charges - is copied onto the
     form, so converting it is a review rather than retyping. The account
     details a quotation does not hold (GST, PAN, owner) come from the
     opportunity it was raised against. */
  const prefillFromQuotation = useCallback(
    async (reference: string, id: string | null) => {
      try {
        const quotation = id
          ? await getQuotationApi(id)
          : (await getQuotationsApi()).find(
              (item) => item.quote_number === reference,
            );

        if (!quotation) return;

        const opportunity = quotation.opportunity_id
          ? await getOpportunityApi(quotation.opportunity_id).catch(() => null)
          : null;

        const billing = (quotation.billing_address || {}) as Record<
          string,
          any
        >;
        const shipping = (
          quotation.shipping_same_as_billing
            ? quotation.billing_address
            : quotation.shipping_address || quotation.billing_address
        ) as Record<string, any> | null;

        /* The selects only show values from their option lists, so a
           differently-cased value is matched back to the listed one. */
        const fromList = (list: string[], value?: string | null) =>
          list.find(
            (option) =>
              option.toLowerCase() === (value || "").trim().toLowerCase(),
          ) ||
          value ||
          "";

        const customerType = fromList(
          CUSTOMER_TYPES,
          quotation.customer_type || opportunity?.customer_type_name,
        );

        const state =
          billing.state ||
          quotation.state_name ||
          opportunity?.state_name ||
          "";

        setNewOrder((current) => ({
          ...current,
          quotationId: quotation.quote_number || reference,
          assignedTo: opportunity?.assigned_to_name || current.assignedTo,

          customerName:
            quotation.contact_name || quotation.organization_name || "",
          companyName: quotation.organization_name || "",
          customerType,
          gst: opportunity?.gst_number || "",
          pan: opportunity?.pan_number || "",
          cin: opportunity?.coi_number || "",
          registration: opportunity?.gst_number ? "Registered" : "",
          primaryContact: quotation.contact_name || "",
          phone: quotation.mobile_number || "",
          email: quotation.email || "",
          designation: quotation.designation || "",
          state,

          billingStreet: billing.street || "",
          billingCountry: fromList(COUNTRIES, billing.country),
          billingState: state,
          billingCity: billing.city || "",
          billingPin: billing.zip_code || billing.pin || "",

          shippingStreet: shipping?.street || "",
          shippingCountry: fromList(COUNTRIES, shipping?.country),
          shippingState: shipping?.state || state,
          shippingCity: shipping?.city || "",
          shippingPin: shipping?.zip_code || shipping?.pin || "",

          sameAsBilling: Boolean(quotation.shipping_same_as_billing),

          remarks: quotation.remarks || current.remarks,
        }));

        setSelectedProducts(
          (quotation.items || []).map((item, index) => {
            /* Quotation lines carry the SKU and model, not the catalogue
               id; either finds the product so the line keeps its id. */
            const catalogued = PRODUCT_CATALOG.find(
              (product) =>
                productSku(product.id) === item.sku ||
                product.name === item.model,
            );

            return {
              id: catalogued?.id || item.sku || `line-${index}`,
              name: item.model || catalogued?.name || "Product",
              category: item.product || catalogued?.category || "",
              hsn: item.hsn || catalogued?.hsn || "",
              price: Number(item.unit_price) || 0,
              quantity: Number(item.quantity) || 1,
              discount: Number(item.discount) || 0,
              tax: Number(item.tax ?? quotation.gst_percent) || 0,
              /* Whatever cover the proposal quoted comes across with it. */
              warrantyTerm: item.warranty_term || "",
              /* So does a price above the list price. */
              listPrice: Number(item.list_price) || Number(item.unit_price) || 0,
              markedUp: Boolean(item.marked_up),
              ai: Boolean(item.ai),
            };
          }),
        );

        setDiscountMode((quotation.discount_mode as AmountMode) || "AMOUNT");
        setDiscountInput(
          quotation.discount_input === undefined
            ? null
            : quotation.discount_input,
        );
        setOrcMode((quotation.orc_mode as AmountMode) || "AMOUNT");
        setOrcInput(quotation.orc_input ?? quotation.orc_amount ?? 0);
        setFreightCharges(quotation.freight_charges || 0);
        setInstallationLumpsum(quotation.installation_lumpsum || 0);
        setGstPercent(
          quotation.gst_percent === null ||
            quotation.gst_percent === undefined
            ? ORDER_GST_PERCENT
            : quotation.gst_percent,
        );
        /* The split the client accepted, and the sentence that describes
           it. Previously only the number came across and the sentence was
           left at a hardcoded 30/70, so a proposal accepted at 60/40
           converted into an order that said one thing and charged
           another. */
        const quotedAdvance =
          quotation.advance_percent === null ||
          quotation.advance_percent === undefined
            ? 30
            : quotation.advance_percent;

        setAdvancePercent(quotedAdvance);

        setNewOrder((current) => ({
          ...current,
          paymentTerms: wordingFor(quotedAdvance, termOptionsRef.current),
        }));

        const agreedTerms = (quotation.terms || [])
          .filter((term) => term.checked && term.label?.trim())
          .map((term) => term.label.trim());

        if (agreedTerms.length) setCommercialTerms(agreedTerms);
      } catch (error: any) {
        console.error(error);

        addToast(
          error?.response?.data?.detail ||
            "Unable to load the proposal details.",
          "error",
        );
      }
    },
    [addToast],
  );

  useEffect(() => {
    if (!quotationParam) return;

    openCreateOrder();

    setNewOrder((current) => ({
      ...current,
      quotationId: quotationParam,
    }));

    prefillFromQuotation(quotationParam, quotationIdParam);

    router.replace("/sales/orders");
  }, [quotationParam, quotationIdParam, prefillFromQuotation, router]);

  /* =======================================================
     PRODUCT MODAL
  ======================================================= */

  const filteredProducts = useMemo(() => {
    const query = productSearch.trim().toLowerCase();

    return catalog.products.filter((product) => {
      const matchesCategory =
        productCategory === "All" || product.category === productCategory;

      const matchesSearch =
        !query ||
        product.name.toLowerCase().includes(query) ||
        product.id.toLowerCase().includes(query);

      return matchesCategory && matchesSearch;
    });
  }, [catalog.products, productSearch, productCategory]);

  const pickerNotice = catalogNotice(catalog);

  /* What the shelf holds of a picked product. Known only when the server
     sent stock, which it does for the CEO, the Founder and a super admin;
     for everyone else this is undefined and nothing about stock is shown
     or limited. */
  const heldInStock = (id: string): number | undefined =>
    catalog.stockVisible
      ? catalog.products.find((entry) => entry.id === id && !entry.service)
          ?.available
      : undefined;

  const toggleProduct = (product: Product) => {
    setSelectedProducts((current) => {
      const exists = current.some((item) => item.id === product.id);

      if (exists) {
        return current.filter((item) => item.id !== product.id);
      }

      return [
        ...current,
        {
          id: product.id,
          name: product.name,
          category: product.category,
          hsn: product.hsn || "",
          /* The rate that matches who is buying, carried from the
             proposal's customer type onto the order. */
          price: rateFor(product, priceBasis),
          listPrice: rateFor(product, priceBasis),
          markedUp: false,
          quantity: 1,
          discount: 0,
          tax: 18,
          /* The standard term, which is included in the price. A
             warranty sold as its own line carries none. */
          warrantyTerm: product.service ? "" : defaultWarrantyTerm,
        },
      ];
    });
  };

  /** Fields that hold text rather than a number, and so are not floored. */
  const TEXT_FIELDS = ["hsn", "warrantyTerm"] as const;

  const updateSelectedProduct = (
    id: string,
    field: "quantity" | "discount" | "tax" | "hsn" | "warrantyTerm",
    value: number | string,
  ) => {
    setSelectedProducts((current) =>
      current.map((item) =>
        item.id === id
          ? {
              ...item,
              /* An HSN is a code and a warranty term is a name: both are
                 kept as typed rather than floored at zero. */
              [field]: (TEXT_FIELDS as readonly string[]).includes(field)
                ? String(value)
                : Math.max(0, Number(value)),
            }
          : item,
      ),
    );
  };

  /** A typed selling price: a discount up to the list price, a markup
      (with no discount) above it. */
  const priceSelectedProduct = (id: string, line: LinePrice) => {
    setSelectedProducts((current) =>
      current.map((item) =>
        item.id === id
          ? { ...item, price: line.unitPrice, discount: line.discount, markedUp: line.markedUp }
          : item,
      ),
    );
  };

  const removeSelectedProduct = (id: string) => {
    setSelectedProducts((current) =>
      isAiLine(id)
        ? removeAiLine(current, (item) => item.id)
        : current.filter((item) => item.id !== id),
    );
  };

  /** AI on or off for a panel; the first panel on AI adds the AI line. */
  const setSelectedProductAi = (id: string, ai: boolean) => {
    setSelectedProducts((current) =>
      setLineAi(current, (item) => item.id, id, ai, () => ({
        id: AI_SKU,
        name: "AI",
        category: "AI",
        hsn: "",
        price: aiRate,
        listPrice: aiRate,
        markedUp: false,
        quantity: 1,
        discount: 0,
        tax: 18,
        warrantyTerm: "",
      })),
    );
  };

  /* =======================================================
     CREATE SALES ORDER
  ======================================================= */

  const createSalesOrder = async (asDraft = false) => {
    if (!newOrder.customerName.trim()) {
      addToast("Please enter customer name.", "warning");

      return;
    }

    /* Whoever the order is for, it is assigned to somebody: a draft too. */
    if (!newOrder.assignedTo.trim()) {
      addToast("Please choose who this order is assigned to.", "warning");

      return;
    }

    /* A new order carried over from an opportunity can arrive naming
       somebody the server will not accept (not you, nor anyone below you).
       Said here, in the user's words, rather than as a refusal after saving.
       An order already saved keeps whatever name it carries. */
    if (
      !editingOrderId &&
      assignees.length > 0 &&
      !assignees.some(
        (person) =>
          person.name.trim().toLowerCase() ===
          newOrder.assignedTo.trim().toLowerCase(),
      )
    ) {
      addToast(
        `${newOrder.assignedTo.trim()} is not someone you can assign an order to. Choose yourself or somebody below you.`,
        "warning",
      );

      return;
    }

    if (selectedProducts.length === 0) {
      addToast("Please add at least one product.", "warning");

      return;
    }

    /* A warranty line has to go with products on its term. */
    const warrantyProblems = warrantyLineProblems(selectedProducts, (item) => item.id);
    if (warrantyProblems.length) {
      addToast(warrantyProblems[0], "error");
      return;
    }

    /* What was typed is checked for shape on every save. What the form
       marks as required is asked for when the order is sent for approval:
       a draft is work in progress, and saving one half-filled is the point
       of it. An unregistered customer has no GST or PAN to check. */
    const unregistered = newOrder.registration === "Unregistered";
    const problems = [
      ...organisationErrors(
        {
          registration: newOrder.registration,
          gst: unregistered ? "" : newOrder.gst,
          pan: unregistered ? "" : newOrder.pan,
        },
        { required: !asDraft },
      ),
      mobileError(newOrder.phone, { field: "Phone" }),
      emailError(newOrder.email, { field: "Email" }),
      ...addressErrors(
        {
          street: newOrder.billingStreet,
          country: newOrder.billingCountry,
          state: newOrder.billingState,
          city: newOrder.billingCity,
          pin: newOrder.billingPin,
        },
        { label: "Billing address", required: !asDraft },
      ),
      ...(newOrder.sameAsBilling
        ? []
        : addressErrors(
            {
              street: newOrder.shippingStreet,
              country: newOrder.shippingCountry,
              state: newOrder.shippingState,
              city: newOrder.shippingCity,
              pin: newOrder.shippingPin,
            },
            { label: "Shipping address", required: !asDraft },
          )),
    ].filter((problem): problem is string => Boolean(problem));

    if (problems.length) {
      addToast(summariseProblems(problems), "warning");

      return;
    }

    try {
      setCreatingOrder(true);

      const subtotal = selectedProducts.reduce(
        (sum, item) => sum + item.price * item.quantity,
        0,
      );

      const discountAmount = selectedProducts.reduce((sum, item) => {
        const line = item.price * item.quantity;

        return sum + line * (item.discount / 100);
      }, 0);

      const taxableAmount = subtotal - discountAmount;

      const gstAmount = selectedProducts.reduce((sum, item) => {
        const line = item.price * item.quantity;

        const discounted = line - line * (item.discount / 100);

        return sum + discounted * (item.tax / 100);
      }, 0);

      const grandTotal = taxableAmount + gstAmount;

      const payload = {
        customer_name: newOrder.customerName,

        company_name: newOrder.companyName,

        customer_type: newOrder.customerType,

        assigned_to: newOrder.assignedTo,

        sales_executive: newOrder.salesExecutive,

        sales_order_id: newOrder.salesOrderId,

        quotation_id: newOrder.quotationId || undefined,

        po_number: newOrder.poNumber || undefined,

        po_date: newOrder.poDate
          ? new Date(newOrder.poDate).toISOString()
          : null,

        state: newOrder.state || newOrder.billingState,

        order_date: newOrder.orderDate || new Date().toISOString(),

        /* Always a draft. Send For Approval raises the chain below;
           what confirms the order is the chain clearing, not the button
           that started it - this used to post CONFIRMED and the order
           was approved before anybody had seen it. */
        status: SALES_ORDER_STATUS.DRAFT,

        items: selectedProducts.map((item) => ({
          product_id: item.id,

          /* Named the same way the quotation names them - family, model and
             SKU - so a line reads the same on both documents. Only the model
             used to reach the order, as description, which left the
             Model / Variant column with nothing to show. */
          product: item.category,
          model: item.name,
          sku: productSku(item.id),
          hsn: item.hsn,

          description: item.name,
          rate: item.price,
          quantity_case: item.quantity,
          quantity_kg_ltr: 0,
          price: item.price,
          discount: item.discount,
          tax_rate: item.tax,
          warranty_term: item.warrantyTerm,
          marked_up: Boolean(item.markedUp),
          ai: Boolean(item.ai),
        })),

        total_amount: subtotal,

        gst_amount: gstAmount,

        grand_total: grandTotal,

        discount_amount: discountAmount,

        /* The backend recomputes every total from the lines and these
           charges, so what is stored can never disagree with them. */
        discount_mode: discountMode,
        discount_input: discountInput,
        orc_mode: orcMode,
        orc_input: orcInput,
        freight_charges: freightCharges,
        shifting_charges: shiftingCharges,
        installation_lumpsum: installationLumpsum,
        gst_percent: gstPercent,
        advance_received: advanceReceived,

        payment_status: "Pending",

        advance_percent: advancePercent,

        /* Blank bullets are dropped rather than saved as empty list items. */
        commercial_terms: commercialTerms
          .map((term) => term.trim())
          .filter(Boolean),

        payment_terms: newOrder.paymentTerms || undefined,
        technical_notes: newOrder.technicalNotes || undefined,

        /* Already uploaded, so each one carries the key the file was
           stored under and can be opened again from the order. */
        attachments,

        customer_information: {
          customer_name: newOrder.customerName,
          organization_name: newOrder.companyName,
          customer_type: newOrder.customerType,
          gst: newOrder.gst,
          pan: newOrder.pan,
          cin: newOrder.cin,
          registration: newOrder.registration,

          primary_contact: {
            name: newOrder.customerName,
            designation: newOrder.designation,
            phone: newOrder.phone,
            email: newOrder.email,
          },
        },

        billing_address: {
          street: newOrder.billingStreet,
          country: newOrder.billingCountry,
          state: newOrder.billingState,
          city: newOrder.billingCity,
          pin: newOrder.billingPin,
        },

        shipping_address: {
          street: newOrder.shippingStreet,
          country: newOrder.shippingCountry,
          state: newOrder.shippingState,
          city: newOrder.shippingCity,
          pin: newOrder.shippingPin,
        },
      };

      /* Editing saves through the update endpoint; status is left alone
         there, because an order already past Draft must not be dragged back
         to it just because someone corrected an address. */
      const created = editingOrderId
        ? await updateSalesOrderApi(
            editingOrderId,
            (({ status: _status, ...rest }) => rest)(payload) as Parameters<
              typeof updateSalesOrderApi
            >[1],
          )
        : await createSalesOrderApi(
            payload as Parameters<typeof createSalesOrderApi>[0],
          );

      if (created) {
        /* The number is assigned by the backend, and the form closes on
           save - so say which order was just created rather than leaving
           the user to go and find it. */
        const reference = created.order_number || `SO-${created.id}`;

        /* From here the order exists. If sending it up fails, the form
           stays open on it as a draft being edited, so trying again
           updates this order rather than creating a second one. */
        if (!editingOrderId) {
          setEditingOrderId(created.id);
          setEditingOrderStatus(SALES_ORDER_STATUS.DRAFT);
        }

        /* Editing saves first and then, for a draft, raises the chain the
           same way a new order does. Before, an edited draft was only
           updated, so Send For Approval left it sitting in Draft. */
        if (asDraft || (editingOrderId && !editingDraft)) {
          addToast(
            editingOrderId
              ? `Sales order ${reference} updated.`
              : `Sales order ${reference} saved as draft.`,
            "success",
          );
        } else {
          /* The discount the chain is built from is the deepest on the
             order, not the blended share - the server works that out
             from the lines, so what matters here is that it is asked. */
          const sent = await sendSalesOrderForApproval(created, {
            discount_percent: Number(
              (subtotal ? (discountAmount / subtotal) * 100 : 0).toFixed(2),
            ),
            discount_amount: discountAmount,
            document_value: grandTotal,
          });

          addToast(
            sent.kind === "sent"
              ? `Sales order ${reference} sent to the ${sent.approval.waiting_on} for approval.`
              : `Nobody above you has to approve this. Sales order ${reference} confirmed.`,
            "success",
          );
        }

        setShowCreateOrder(false);
        setEditingOrderId(null);

        setSelectedProducts([]);

        setNewOrder({
          salesOrderId: "",
          quotationId: "",
          orderDate: "",
          poNumber: "",
          poDate: "",
          assignedTo: "",
          salesExecutive: "",
          paymentTerms: DEFAULT_PAYMENT_TERMS,
          technicalNotes: "",

          customerName: "",
          companyName: "",
          customerType: "",
          gst: "",
          pan: "",
          cin: "",
          registration: "",
          primaryContact: "",
          phone: "",
          email: "",
          designation: "",
          state: "",

          billingStreet: "",
          billingCountry: "",
          billingState: "",
          billingCity: "",
          billingPin: "",

          shippingStreet: "",
          shippingCountry: "",
          shippingState: "",
          shippingCity: "",
          shippingPin: "",

          sameAsBilling: false,
          remarks: "",
        });
        await fetchOrders(true);
      }
    } catch (error: any) {
      console.error(error);

      addToast(
        error?.response?.data?.detail || "Unable to save the sales order.",
        "error",
      );
    } finally {
      setCreatingOrder(false);
    }
  };

  /* Order Date is a real date input now, and Sales Executive is gone from
     the form, so the display helper and that field's fallback went with
     them. */
  const assignedUserDisplay = newOrder.assignedTo.trim() || "Not Assigned";

  const orderSubtotal = selectedProducts.reduce(
    (sum, item) => sum + item.price * item.quantity,
    0,
  );

  const orderLineDiscount = selectedProducts.reduce(
    (sum, item) => sum + item.price * item.quantity * (item.discount / 100),
    0,
  );

  /* A line sold above its list price takes no discount, and neither does
     the order then: a typed overall discount is cleared. */
  const anyMarkedUp = selectedProducts.some((item) => item.markedUp);
  useEffect(() => {
    if (anyMarkedUp) setDiscountInput((current) => (current ? null : current));
  }, [anyMarkedUp]);

  /* A discount typed into the summary overrides the per-line total, and can
     never exceed what is being discounted. Mirrors compute_order_totals in
     app/services/sales_order_service.py, which recomputes on save. */
  const orderDiscount = Math.max(
    0,
    Math.min(
      discountInput === null
        ? orderLineDiscount
        : resolveAmount(discountInput, discountMode, orderSubtotal),
      orderSubtotal,
    ),
  );

  const orderOrc = resolveAmount(orcInput, orcMode, orderSubtotal);

  const orderOrcPercent = orderSubtotal
    ? (orderOrc / orderSubtotal) * 100
    : 0;

  /* What the customer is billed. The ORC and the shifting charge are
     deliberately absent: neither is something the customer pays for - the
     ORC is a commission we pay out and shifting is a cost we absorb - so
     recording either one must not move the invoice. The ORC used to come
     off here, which quietly reduced the GST and the total the customer
     was shown. Mirrors compute_order_totals on the server. */
  const orderTaxableAmount =
    orderSubtotal - orderDiscount + freightCharges + installationLumpsum;

  const orderGst = (orderTaxableAmount * gstPercent) / 100;

  const orderGrandTotal = orderTaxableAmount + orderGst;

  /* What the customer pays, and what the order leaves us, are two
     different questions. Delivery and installation pass straight through,
     the GST goes to the government, and the ORC and shifting are both ours
     to carry - so they come off here, where margin is worked out, rather
     than off the customer's invoice. */
  const orderRevenue =
    orderGrandTotal -
    orderOrc -
    freightCharges -
    installationLumpsum -
    shiftingCharges -
    orderGst;

  /* An advance cannot exceed the order, so the balance never goes negative. */
  const orderAdvance = Math.max(0, Math.min(advanceReceived, orderGrandTotal));

  const orderOutstanding = orderGrandTotal - orderAdvance;

  /* The advance share is still stored and still drives the split the order
     detail page shows; the design just does not surface it on this form. */

  /* =======================================================
     NEW SALES ORDER UI
  ======================================================= */

  if (showCreateOrder) {
    return (
      <div className="min-h-full pb-8">
        {/* =================================================
          PAGE HEADER
      ================================================= */}

        <FormPageHeader
          title={editingOrderId ? "Edit Sales Order" : "New Sales Order"}
          parentLabel="Sales Order"
          currentLabel={editingOrderId ? "Edit" : "New"}
          badge={
            editingOrderId && editingOrderStatus
              ? salesOrderStatusLabel(editingOrderStatus)
              : undefined
          }
          actions={
            <>
              <CancelButton onClick={closeCreateOrder} />

              <DraftButton
                withIcon
                disabled={creatingOrder}
                onClick={() => createSalesOrder(true)}
              />

              <SubmitButton
                withIcon
                disabled={creatingOrder}
                onClick={() => createSalesOrder(false)}
              >
                {editingOrderId && !editingDraft
                  ? creatingOrder
                    ? "Saving..."
                    : "Save Changes"
                  : creatingOrder
                    ? "Sending..."
                    : "Send For Approval"}
              </SubmitButton>
            </>
          }
        />

        {/* =================================================
          MAIN GRID
      ================================================= */}

        <div>
          <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[minmax(0,1fr)_372px]">
            {/* =================================================
              LEFT CONTENT
          ================================================= */}

            <div className={`rounded-xl bg-white px-5 py-5 dark:border dark:border-[#17304a] dark:bg-[#071929] ${FORM_FIELDS}`}>
              {/* =================================================
                      ORDER INFORMATION
                  ================================================= */}

              <div>
                <div className="mb-5 flex items-center gap-2.5 border-b border-[#f3f3f3] pb-3 dark:border-[#17304a]">
                  <FiInfo size={18} className="text-[#474747] dark:text-slate-300" />

                  <h3 className="text-[15px] font-medium text-[#474747] dark:text-white">
                    Order Information
                  </h3>
                </div>

                <div className="grid grid-cols-1 gap-x-5 gap-y-4 md:grid-cols-2">
                  {/* The reference this order will take. Read from the
                      backend so the form is not a blank where the number
                      should be, and marked as a preview until it is saved -
                      the number is only allocated on write, so a colleague
                      saving first would take it. */}
                  <div className="flex items-center">
                    <span className="w-[110px] text-[11px] text-[#777777]">
                      Sales Order ID:
                    </span>

                    <span className="text-[11px] font-medium text-[#141414] dark:text-white">
                      {newOrder.salesOrderId
                        ? `#${newOrder.salesOrderId}`
                        : nextOrderNumber
                          ? `#${nextOrderNumber}`
                          : "Assigned on save"}
                    </span>
                  </div>

                  {/* Assigned To, shown as the design's name chip. Required:
                      it starts on the person signed in, and the choice is
                      themselves and the people below them. An order raised
                      before this keeps whatever name it carries, offered as
                      its own entry so it is not blanked by opening it. */}
                  <div className="flex items-center">
                    <label htmlFor="order-assigned-to" className="w-[110px] text-[11px] text-[#777777]">
                      Assigned To: <span>*</span>
                    </label>

                    <div className="flex items-center gap-1.5 rounded bg-slate-100 py-0.5 pl-1 pr-1 dark:bg-[#0b2034]">
                      <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-300 text-[8px] text-slate-600">
                        {assignedUserDisplay.charAt(0).toUpperCase()}
                      </span>

                      <select
                        id="order-assigned-to"
                        required
                        value={newOrder.assignedTo}
                        onChange={(e) =>
                          updateNewOrder("assignedTo", e.target.value)
                        }
                        className="field-compact h-6 w-[150px] rounded border-0 bg-transparent px-1 text-[11px] text-[#141414] outline-none focus:bg-white dark:text-white dark:focus:bg-[#051422]"
                      >
                        {!newOrder.assignedTo.trim() && (
                          <option value="" disabled>
                            Select
                          </option>
                        )}

                        {newOrder.assignedTo.trim() &&
                          !assignees.some((person) => person.name === newOrder.assignedTo) && (
                            <option value={newOrder.assignedTo}>{newOrder.assignedTo}</option>
                          )}

                        {assignees.map((person) => (
                          <option key={person.id} value={person.name}>
                            {person.name}
                            {person.is_me ? " (me)" : ""}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Quotation this order was raised against. Replaces the
                      Opportunity ID field, which asked for a numeric id the
                      user had no way of knowing. */}
                  <div>
                    <label className="mb-1.5 block">Proposal ID:</label>

                    <input
                      value={newOrder.quotationId}
                      onChange={(e) =>
                        updateNewOrder("quotationId", e.target.value)
                      }
                      placeholder="#QT-4822"
                      className="w-full border px-3 outline-none focus:border-slate-400 dark:bg-[#051422]"
                    />
                  </div>

                  <div className="hidden md:block" />

                  {/* Order Date. Was display-only text with no way to set it,
                      so every order was dated the moment it was saved. */}
                  <div className="md:col-span-2">
                    <label className="mb-1.5 block">
                      Order Date: <span>*</span>
                    </label>

                    <div className="flex items-center gap-1">
                      <span className="flex h-[39px] w-[39px] shrink-0 items-center justify-center rounded-lg border border-[#d1d1d1] text-[#141414] dark:border-[#17304a] dark:text-slate-300">
                        <FiCalendar size={16} />
                      </span>

                      <input
                        type="date"
                        value={newOrder.orderDate}
                        /* The order cannot be raised before the PO it is
                           raised against. */
                        min={newOrder.poDate || undefined}
                        onChange={(e) =>
                          updateNewOrder("orderDate", e.target.value)
                        }
                        className="flex-1 border px-3 outline-none focus:border-slate-400 dark:bg-[#051422]"
                      />
                    </div>
                  </div>

                  {/* The customer's own purchase order. */}
                  <div>
                    <label className="mb-1.5 block">PO Number</label>

                    <input
                      value={newOrder.poNumber}
                      onChange={(e) =>
                        updateNewOrder("poNumber", e.target.value)
                      }
                      placeholder="PO-7842"
                      className="w-full border px-3 outline-none focus:border-slate-400 dark:bg-[#051422]"
                    />
                  </div>

                  <div>
                    <label className="mb-1.5 block">PO Date</label>

                    <div className="flex items-center gap-1">
                      <span className="flex h-[39px] w-[39px] shrink-0 items-center justify-center rounded-lg border border-[#d1d1d1] text-[#141414] dark:border-[#17304a] dark:text-slate-300">
                        <FiCalendar size={16} />
                      </span>

                      <input
                        type="date"
                        value={newOrder.poDate}
                        /* The customer's purchase order is what the sales
                           order is raised against, so it cannot be dated
                           after it. A PO dated the 18th on an order
                           created on the 16th put "Customer PO Received"
                           two days into the future on the order's own
                           timeline. */
                        max={newOrder.orderDate || undefined}
                        onChange={(e) =>
                          updateNewOrder("poDate", e.target.value)
                        }
                        className="flex-1 border px-3 outline-none focus:border-slate-400 dark:bg-[#051422]"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* =================================================
                ORGANIZATION DETAILS
            ================================================= */}

              <div className="mt-8">
                <div className="mb-5 flex items-center gap-2.5 border-b border-[#f3f3f3] pb-3 dark:border-[#17304a]">
                  <FiFolder size={18} className="text-[#474747] dark:text-slate-300" />

                  <h3 className="text-[15px] font-medium text-[#474747] dark:text-white">
                    Organization Details
                  </h3>
                </div>

                {/* Customer Details */}

                <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-3">
                  {/* Registration comes first because it decides what the
                      rest of this block asks for. It used to sit under
                      GST, PAN and COI, so an unregistered customer was
                      asked for three numbers they do not have and the
                      form was filled in with NA three times. */}

                  <div className="flex items-center">
                    <span className="w-[110px] text-[11px] text-[#777777]">
                      Registration:
                    </span>

                    <select
                      value={newOrder.registration}
                      onChange={(e) =>
                        updateNewOrder("registration", e.target.value)
                      }
                      className="field-compact h-7 flex-1 max-w-[190px] rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-700 outline-none"
                    >
                      <option value="">Select</option>
                      <option value="Registered">Registered</option>
                      <option value="Unregistered">Unregistered</option>
                    </select>
                  </div>

                  {/* Customer Type */}

                  <div className="flex items-center">
                    <span className="w-[110px] text-[11px] text-[#777777]">
                      Customer Type:
                    </span>

                    <select
                      value={newOrder.customerType}
                      onChange={(e) => changeCustomerType(e.target.value)}
                      className="field-compact h-7 flex-1 max-w-[190px] rounded-md border border-slate-200 bg-white px-2 text-[11px] text-slate-700 outline-none"
                    >
                      <option value="">Select type</option>

                      {CUSTOMER_TYPES.map((type) => (
                        <option key={type} value={type}>
                          {type}
                        </option>
                      ))}
                    </select>
                  </div>

                  {/* Organization */}

                  <div className="flex items-center">
                    <span className="w-[110px] text-[11px] text-[#777777]">
                      Organization Name:
                    </span>

                    <input
                      value={newOrder.companyName}
                      onChange={(e) =>
                        updateNewOrder("companyName", e.target.value)
                      }
                      placeholder="Organization name"
                      className="field-compact h-7 flex-1 max-w-[190px] rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-slate-400"
                    />
                  </div>

                  {/* An unregistered customer has no GSTIN, no PAN on
                      the business and no certificate of incorporation, so
                      the three fields are not shown rather than filled in
                      with NA. */}
                  {newOrder.registration !== "Unregistered" && (
                    <>
                  <div className="flex items-center">
                    <span className="w-[110px] text-[11px] text-[#777777]">
                      GST:
                    </span>

                    <input
                      value={newOrder.gst}
                      onChange={(e) =>
                        updateNewOrder("gst", capCode(e.target.value, 15))
                      }
                      placeholder="GST number"
                      className="field-compact h-7 flex-1 max-w-[190px] rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-slate-400"
                    />
                  </div>

                  {/* PAN */}

                  <div className="flex items-center">
                    <span className="w-[110px] text-[11px] text-[#777777]">
                      PAN:
                    </span>

                    <input
                      value={newOrder.pan}
                      onChange={(e) =>
                        updateNewOrder("pan", capCode(e.target.value, 10))
                      }
                      placeholder={
                        newOrder.registration === "Registered"
                          ? "PAN number (required)"
                          : "PAN number"
                      }
                      className="field-compact h-7 flex-1 max-w-[190px] rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-slate-400"
                    />
                  </div>

                  {/* CIN */}

                  <div className="flex items-center">
                    <span className="w-[110px] text-[11px] text-[#777777]">
                      COI Number:
                    </span>

                    <input
                      value={newOrder.cin}
                      onChange={(e) => updateNewOrder("cin", e.target.value)}
                      placeholder="COI number"
                      className="field-compact h-7 flex-1 max-w-[190px] rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-slate-400"
                    />
                  </div>
                    </>
                  )}

                </div>

                {/* =================================================
                  PRIMARY CONTACT
              ================================================= */}

                <div className="mt-5">
                  <h4 className="text-xs font-semibold text-slate-600 border-b border-slate-100 pb-2 mb-3">
                    Primary Contact
                  </h4>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-x-10 gap-y-3">
                    {/* Customer */}

                    <div className="flex items-center">
                      <span className="w-[110px] text-[11px] text-[#777777]">
                        Customer:
                      </span>

                      <input
                        value={newOrder.customerName}
                        onChange={(e) =>
                          updateNewOrder("customerName", e.target.value)
                        }
                        placeholder="Customer name"
                        className="field-compact h-7 flex-1 max-w-[190px] rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-slate-400"
                      />
                    </div>

                    {/* Designation */}

                    <div className="flex items-center">
                      <span className="w-[110px] text-[11px] text-[#777777]">
                        Designation:
                      </span>

                      <input
                        value={newOrder.designation}
                        onChange={(e) =>
                          updateNewOrder("designation", e.target.value)
                        }
                        placeholder="Designation"
                        className="field-compact h-7 flex-1 max-w-[190px] rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-slate-400"
                      />
                    </div>

                    {/* Phone */}

                    <div className="flex items-center">
                      <span className="w-[110px] text-[11px] text-[#777777]">
                        Phone:
                      </span>

                      <input
                        value={newOrder.phone}
                        inputMode="numeric"
                        onChange={(e) =>
                          updateNewOrder("phone", capMobile(e.target.value))
                        }
                        placeholder="+91"
                        className="field-compact h-7 flex-1 max-w-[190px] rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-slate-400"
                      />
                    </div>

                    {/* Email */}

                    <div className="flex items-center">
                      <span className="w-[110px] text-[11px] text-[#777777]">
                        Email:
                      </span>

                      <input
                        type="email"
                        value={newOrder.email}
                        onChange={(e) =>
                          updateNewOrder("email", e.target.value)
                        }
                        placeholder="customer@email.com"
                        className="field-compact h-7 flex-1 max-w-[190px] rounded-md border border-slate-200 px-2 text-[11px] outline-none focus:border-slate-400"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* =================================================
                LOCATION INFORMATION
            ================================================= */}

              <div className="mt-8">
                <div className="mb-5 flex items-center gap-2.5 border-b border-[#f3f3f3] pb-3 dark:border-[#17304a]">
                  <FiMapPin size={18} className="text-[#474747] dark:text-slate-300" />

                  <h3 className="text-[15px] font-medium text-[#474747] dark:text-white">
                    Location Information
                  </h3>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
                  {/* =================================================
                    BILLING
                ================================================= */}

                  <div>
                    <div className="flex items-center border-b border-slate-100 pb-2 mb-4">
                      <h4 className="text-xs font-semibold text-slate-600">
                        Billing Address
                      </h4>
                    </div>

                    <label className="block text-[11px] text-slate-500 mb-1.5">
                      Street Address *
                    </label>

                    <input
                      value={newOrder.billingStreet}
                      onChange={(e) =>
                        updateNewOrder("billingStreet", e.target.value)
                      }
                      placeholder="Street Address, Building, Suite"
                      className="w-full h-10 rounded-md border border-slate-200 px-3 text-xs outline-none focus:border-slate-400"
                    />

                    <div className="grid grid-cols-2 gap-3 mt-4">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1.5">
                          Country *
                        </label>

                        <select
                          value={newOrder.billingCountry}
                          onChange={(e) =>
                            updateNewOrder("billingCountry", e.target.value)
                          }
                          className="w-full h-10 rounded-md border border-slate-200 px-3 text-xs bg-white outline-none"
                        >
                          <option value="">Select here</option>

                          {COUNTRIES.map((country) => (
                            <option key={country} value={country}>
                              {country}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* State / Province */}
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1.5">
                          State / Province *
                        </label>

                        <input
                          value={newOrder.billingState}
                          onChange={(e) =>
                            updateNewOrder("billingState", e.target.value)
                          }
                          placeholder="State"
                          className="w-full h-10 rounded-md border border-slate-200 px-3 text-xs outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 mt-4">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1.5">
                          City *
                        </label>

                        <input
                          value={newOrder.billingCity}
                          onChange={(e) =>
                            updateNewOrder("billingCity", e.target.value)
                          }
                          placeholder="Type or select"
                          className="w-full h-10 rounded-md border border-slate-200 px-3 text-xs outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1.5">
                          PIN / ZIP Code *
                        </label>

                        <input
                          value={newOrder.billingPin}
                          onChange={(e) =>
                            updateNewOrder(
                              "billingPin",
                              capPinFor(newOrder.billingCountry, e.target.value),
                            )
                          }
                          placeholder="Pin Code"
                          className="w-full h-10 rounded-md border border-slate-200 px-3 text-xs outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* =================================================
                    SHIPPING
                ================================================= */}

                  <div>
                    <div className="flex items-center justify-between border-b border-slate-100 pb-2 mb-4">
                      <h4 className="text-xs font-semibold text-slate-600">
                        Shipping Address
                      </h4>

                      <label className="flex items-center gap-2 text-[11px] text-slate-600">
                        <input
                          type="checkbox"
                          checked={newOrder.sameAsBilling}
                          onChange={(e) => {
                            const checked = e.target.checked;

                            setNewOrder((current) => ({
                              ...current,
                              sameAsBilling: checked,
                              shippingStreet: checked
                                ? current.billingStreet
                                : current.shippingStreet,
                              shippingCountry: checked
                                ? current.billingCountry
                                : current.shippingCountry,
                              shippingState: checked
                                ? current.billingState
                                : current.shippingState,
                              shippingCity: checked
                                ? current.billingCity
                                : current.shippingCity,
                              shippingPin: checked
                                ? current.billingPin
                                : current.shippingPin,
                            }));
                          }}
                          className="rounded"
                        />
                        Same as Billing
                      </label>
                    </div>

                    <label className="block text-[11px] text-slate-500 mb-1.5">
                      Street Address *
                    </label>

                    <input
                      value={newOrder.shippingStreet}
                      onChange={(e) =>
                        updateNewOrder("shippingStreet", e.target.value)
                      }
                      placeholder="Street Address, Building, Suite"
                      className="w-full h-10 rounded-md border border-slate-200 px-3 text-xs outline-none"
                    />

                    <div className="grid grid-cols-2 gap-3 mt-4">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1.5">
                          Country *
                        </label>

                        <select
                          value={newOrder.shippingCountry}
                          onChange={(e) =>
                            updateNewOrder("shippingCountry", e.target.value)
                          }
                          className="w-full h-10 rounded-md border border-slate-200 px-3 text-xs bg-white outline-none"
                        >
                          <option value="">Select here</option>

                          {COUNTRIES.map((country) => (
                            <option key={country} value={country}>
                              {country}
                            </option>
                          ))}
                        </select>
                      </div>

                      {/* State / Province */}
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1.5">
                          State / Province *
                        </label>

                        <input
                          value={newOrder.shippingState}
                          onChange={(e) =>
                            updateNewOrder("shippingState", e.target.value)
                          }
                          placeholder="State"
                          className="w-full h-10 rounded-md border border-slate-200 px-3 text-xs outline-none"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 mt-4">
                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1.5">
                          City *
                        </label>

                        <input
                          value={newOrder.shippingCity}
                          onChange={(e) =>
                            updateNewOrder("shippingCity", e.target.value)
                          }
                          placeholder="Type or select"
                          className="w-full h-10 rounded-md border border-slate-200 px-3 text-xs outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-slate-500 mb-1.5">
                          PIN / ZIP Code *
                        </label>

                        <input
                          value={newOrder.shippingPin}
                          onChange={(e) =>
                            updateNewOrder(
                              "shippingPin",
                              capPinFor(newOrder.shippingCountry, e.target.value),
                            )
                          }
                          placeholder="Pin Code"
                          className="w-full h-10 rounded-md border border-slate-200 px-3 text-xs outline-none"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              {/* =================================================
                PRODUCTS & ORDER ITEMS
            ================================================= */}

              <div className="mt-8">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2">
                    <ProductItemsIcon size={18} className="text-[#474747] dark:text-slate-300" />

                    <h3 className="text-[15px] font-medium text-[#474747] dark:text-white">
                      Products & Order Items
                    </h3>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowProductModal(true)}
                    className="h-9 px-4 rounded-md bg-[#24395f] text-white text-xs font-semibold flex items-center gap-2 hover:bg-[#1d304f]"
                  >
                    <FiPlus size={15} />
                    Add Product
                  </button>
                </div>

                <div className="rounded-xl border border-slate-200 overflow-hidden">
                  <table className="w-full text-left">
                    <thead>
                      <tr className="bg-white border-b border-slate-200">
                        <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                          Product
                        </th>

                        <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                          Model / Variant
                        </th>

                        <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                          HSN / SAC
                        </th>

                        <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                          Qty
                        </th>

                        {/* The CEO, the Founder and a super admin read what
                            the shelf holds beside each line; the server sends
                            nobody else a number. */}
                        {catalog.stockVisible && (
                          <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                            In Stock
                          </th>
                        )}

                        <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                          Discount
                        </th>

                        <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                          Tax
                        </th>

                        <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                          Warranty
                        </th>

                        <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                          Unit Price
                        </th>

                        <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                          Selling Price
                        </th>

                        {/* The delete column is unlabelled in the design; the
                            bin icon says what it does. */}
                        <th className="w-12 px-3 py-3" />
                      </tr>
                    </thead>

                    <tbody>
                      {selectedProducts.length === 0 ? (
                        <tr>
                          <td
                            colSpan={catalog.stockVisible ? 10 : 9}
                            className="py-12 text-center text-xs text-slate-400"
                          >
                            No products added. Click{" "}
                            <button
                              type="button"
                              onClick={() => setShowProductModal(true)}
                              className="text-[#24395f] font-semibold"
                            >
                              Add Product
                            </button>{" "}
                            to get started.
                          </td>
                        </tr>
                      ) : (
                        selectedProducts.map((item) => (
                          <tr
                            key={item.id}
                            className="border-b border-slate-100"
                          >
                            {/* The family and the SKU, as the proposal
                                shows them. This was a dropdown holding a
                                single option: nothing to pick, and it took
                                the width of a control to say one word. */}
                            <td className="px-3 py-3">
                              <p className="text-[11px] font-bold text-slate-800 dark:text-white">
                                {item.category}
                              </p>

                              <p className="mt-0.5 text-[10px] text-slate-400">
                                SKU: {productSku(item.id)}
                              </p>
                            </td>

                            <td className="px-3 py-3 text-[10px] text-slate-600 max-w-[150px]">
                              {item.name}
                            </td>

                            {/* The classification the product is filed
                                under, and the seller answers for it on a
                                tax document. Changed on the Product List,
                                where it changes everywhere at once. */}
                            <td className="px-3 py-3">
                              <span className="font-mono text-[10px] text-slate-600 dark:text-slate-300">
                                {item.hsn || "—"}
                              </span>
                            </td>

                            <td className="px-3 py-3">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  hidden={isWarrantyLine(item.id) || isAiLine(item.id)}
                                  onClick={() =>
                                    updateSelectedProduct(
                                      item.id,
                                      "quantity",
                                      item.quantity - 1,
                                    )
                                  }
                                  className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center"
                                >
                                  <FiMinus size={11} />
                                </button>

                                <span className="text-xs min-w-4 text-center">
                                  {item.quantity}
                                </span>

                                <button
                                  type="button"
                                  hidden={isWarrantyLine(item.id) || isAiLine(item.id)}
                                  onClick={() =>
                                    updateSelectedProduct(
                                      item.id,
                                      "quantity",
                                      item.quantity + 1,
                                    )
                                  }
                                  className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center"
                                >
                                  <FiPlus size={11} />
                                </button>
                              </div>
                            </td>

                            {catalog.stockVisible && (
                              <td className="px-3 py-3 text-[11px]">
                                {heldInStock(item.id) === undefined ? (
                                  <span className="text-slate-400">-</span>
                                ) : (
                                  <>
                                    <span className="font-medium text-slate-700 dark:text-slate-200">
                                      {heldInStock(item.id)}
                                    </span>

                                    {item.quantity > Number(heldInStock(item.id)) && (
                                      <p className="text-[9px] text-rose-600">
                                        short by{" "}
                                        {item.quantity - Number(heldInStock(item.id))}
                                      </p>
                                    )}
                                  </>
                                )}
                              </td>
                            )}

                            <td className="px-3 py-3">
                              {/* Sold above the list price: no discount. */}
                              {item.markedUp ? (
                                <span className="text-[11px] text-slate-400" title="Sold above the list price - no discount">—</span>
                              ) : (
                                <PercentCell
                                  value={formatPercent(item.discount)}
                                  onChange={(next) =>
                                    updateSelectedProduct(
                                      item.id,
                                      "discount",
                                      next,
                                    )
                                  }
                                />
                              )}
                            </td>

                            {/* Tax was display-only, so a line that should be
                                exempt or at 28% could not be quoted. */}
                            <td className="px-3 py-3">
                              <PercentCell
                                value={item.tax}
                                onChange={(next) =>
                                  updateSelectedProduct(item.id, "tax", next)
                                }
                              />
                            </td>

                            {/* The cover quoted, and nothing about what it
                                costs: that is held against the product and
                                applied on the server, so it cannot be
                                retyped here. */}
                            <td className="px-3 py-3">
                              {(isWarrantyLine(item.id) || isAiLine(item.id)) && (
                                <span className="text-[11px] text-slate-400">—</span>
                              )}
                              <select
                                hidden={isWarrantyLine(item.id) || isAiLine(item.id)}
                                value={item.warrantyTerm}
                                aria-label={`Warranty for ${item.name}`}
                                onChange={(event) =>
                                  updateSelectedProduct(
                                    item.id,
                                    "warrantyTerm",
                                    event.target.value,
                                  )
                                }
                                className="h-8 w-full min-w-0 rounded-md border border-slate-200 bg-white px-1.5 text-[11px] text-slate-700 outline-none focus:border-slate-400 dark:border-[#17304a] dark:bg-[#071929] dark:text-white"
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

                            <td className="px-3 py-3 text-xs text-slate-700">
                              {money(item.price)}
                            </td>

                            {/* What the line actually sells at. Typing here
                                moves the discount rather than the price list,
                                so the approval chain still sees the lever it
                                is meant to see. */}
                            <td className="px-3 py-3">
                              <LineSellingPriceInput
                                unitPrice={item.price}
                                discount={item.discount}
                                listPrice={item.listPrice}
                                ariaLabel={`Selling price for ${item.name}`}
                                onPrice={(price) => priceSelectedProduct(item.id, price)}
                              />
                            </td>

                            <td className="px-3 py-3">
                              <button
                                type="button"
                                onClick={() => removeSelectedProduct(item.id)}
                                className="text-rose-500 hover:text-rose-600"
                              >
                                <FiTrash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* =================================================
                ORDER TOTALS
            ================================================= */}

              <div className="mt-5 flex justify-end">
                <div className="w-full max-w-[420px] space-y-3">

                      <div className="flex items-center justify-between">
                        <span className="text-xs text-slate-500">
                          Subtotal:
                        </span>

                        <span className="text-xs font-semibold text-slate-800">
                          {money(orderSubtotal)}
                        </span>
                      </div>

                      {/* Discount defaults to the per-line total; entering one
                          here overrides it, in rupees or as a percentage. */}
                      {/* With a line sold above its list price the order takes
                          no overall discount; the server refuses one. */}
                      <OrderSummaryRow
                        label="Total Discount"
                        value={`-${money(orderDiscount)}`}
                        tone="rose"
                        edit={
                          anyMarkedUp
                            ? undefined
                            : {
                                amount:
                                  discountInput === null
                                    ? Math.round(orderDiscount)
                                    : discountInput,
                                mode: discountMode,
                                base: orderSubtotal,
                                onChange: setDiscountInput,
                                onModeChange: setDiscountMode,
                              }
                        }
                      />
                      {anyMarkedUp && (
                        <p className="text-right text-[10px] text-slate-400">
                          A line is sold above its list price, so the order takes no overall discount.
                        </p>
                      )}

                      {/* A commission we pay out, not a charge the customer
                          is billed, so it is recorded here and comes off the
                          revenue below rather than off the order value. The
                          figure is shown plainly: a leading minus read as
                          though it were coming off the customer's total. */}
                      <OrderSummaryRow
                        label={`ORC (${orderOrcPercent.toFixed(2)}%)`}
                        name="ORC"
                        value={money(orderOrc)}
                        hint="Recorded against margin. Does not change the order value."
                        edit={{
                          amount: orcInput,
                          mode: orcMode,
                          base: orderSubtotal,
                          onChange: setOrcInput,
                          onModeChange: setOrcMode,
                        }}
                      />

                      <OrderSummaryRow
                        label="Freight Charges"
                        value={`+${money(freightCharges)}`}
                        edit={{
                          amount: freightCharges,
                          onChange: setFreightCharges,
                        }}
                      />

                      <OrderSummaryRow
                        label="Installation"
                        value={`+${money(installationLumpsum)}`}
                        edit={{
                          amount: installationLumpsum,
                          onChange: setInstallationLumpsum,
                        }}
                      />

                      {/* A cost we carry, not a charge the customer is
                          billed, so it is outside the taxable amount and
                          only shows up against the revenue below. */}
                      <OrderSummaryRow
                        label="Shifting (our cost)"
                        name="Shifting"
                        value={money(shiftingCharges)}
                        hint="Recorded against margin. Does not change the order value."
                        edit={{
                          amount: shiftingCharges,
                          onChange: setShiftingCharges,
                        }}
                      />

                      <div className="border-t border-slate-100 pt-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs text-slate-500">
                            Taxable Amount:
                          </span>

                          <span className="text-xs font-semibold text-slate-800">
                            {money(orderTaxableAmount)}
                          </span>
                        </div>

                        <div className="mt-3">
                          {/* The rate carries a pencil in the design but was
                              a module constant, so an order could only ever
                              be taxed at 18%. */}
                          <OrderSummaryRow
                            label={`Estimated GST (${gstPercent}%)`}
                            name="Estimated GST"
                            value={money(orderGst)}
                            edit={{
                              amount: gstPercent,
                              unit: "%",
                              onChange: (next) =>
                                setGstPercent(Math.min(100, Math.max(0, next))),
                            }}
                          />
                        </div>
                      </div>

                  {/* What the customer pays. The right panel splits this into
                      the advance and the balance. */}
                  <div className="flex items-center justify-between border-t border-slate-200 pt-3 dark:border-[#17304a]">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Sales Order Value:
                    </span>

                    <span className="text-sm font-bold text-slate-900 dark:text-white">
                      {money(orderGrandTotal)}
                    </span>
                  </div>

                  {/* And what it leaves us, which is the figure the business
                      is actually measured on. Every deduction is listed
                      rather than netted into one number, because a revenue
                      figure nobody can reproduce is a figure nobody trusts.
                      Read-only here: each of these is set above, and two
                      places to edit one number is how they end up
                      disagreeing. */}
                  <div className="mt-3 rounded-xl bg-slate-50 p-3 dark:bg-[#0b2034]">
                    <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                      Revenue Calculation
                    </p>

                    <RevenueLine
                      label="Sales Order Value"
                      value={money(orderGrandTotal)}
                    />
                    <RevenueLine
                      label="Less Delivery"
                      value={`-${money(freightCharges)}`}
                      minus
                    />
                    <RevenueLine
                      label="Less Installation"
                      value={`-${money(installationLumpsum)}`}
                      minus
                    />
                    <RevenueLine
                      label="Less Shifting"
                      value={`-${money(shiftingCharges)}`}
                      minus
                    />
                    <RevenueLine
                      label={`Less GST (${gstPercent}%)`}
                      value={`-${money(orderGst)}`}
                      minus
                    />
                    {/* The ORC used to come off the taxable amount, so this
                        row only said where it had already gone. It comes off
                        here now, and shows the figure like every other
                        deduction. */}
                    <RevenueLine
                      label="Less ORC"
                      value={`-${money(orderOrc)}`}
                      minus
                    />

                    <div className="mt-2 flex items-center justify-between border-t border-slate-200 pt-2 dark:border-[#17304a]">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Total Revenue:
                      </span>

                      <span className="text-sm font-bold text-emerald-600 dark:text-emerald-400">
                        {money(orderRevenue)}
                      </span>
                    </div>
                  </div>

                  {/* What has come in against the order, and what is still
                      owed. Both were in the sidebar; the design puts them at
                      the foot of the totals where the arithmetic reads. */}
                  <OrderSummaryRow
                    label="Amount Paid"
                    value={`-${money(orderAdvance)}`}
                    tone="rose"
                    edit={{
                      amount: advanceReceived,
                      onChange: setAdvanceReceived,
                    }}
                  />

                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-500">Balance Due:</span>

                    <span className="text-xs font-semibold text-slate-800 dark:text-white">
                      {money(orderOutstanding)}
                    </span>
                  </div>
                </div>
              </div>

              {/* =================================================
                TERMS, CONDITIONS & TECHNICAL NOTES
            ================================================= */}

              <div className="mt-8">
                <div className="mb-5 flex items-center gap-2.5 border-b border-[#f3f3f3] pb-3 dark:border-[#17304a]">
                  <FiShield size={18} className="text-[#474747] dark:text-slate-300" />

                  <h3 className="text-[15px] font-medium text-[#474747] dark:text-white">
                    Terms, Conditions & Technical Notes
                  </h3>
                </div>

                <div className="rounded-xl bg-slate-50 p-4 dark:bg-[#0b2034]">
                  <div className="mb-3 flex items-center justify-between">
                    <p className="text-[11px] font-semibold text-slate-500">
                      Pre-filled Commercial Conditions
                    </p>

                    {/* Payment terms differ per order - a staged payment, a
                        retention, a different advance - so a condition can
                        be added as well as reworded or dropped. Past draft
                        the terms are locked until Edit Terms is pressed. */}
                    <div className="flex items-center gap-1.5">
                      {termsLocked && (
                        <button
                          type="button"
                          onClick={() => setTermsLocked(false)}
                          className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-50 dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-300"
                        >
                          <FiEdit2 size={11} />
                          Edit Terms
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={termsLocked}
                        onClick={() =>
                          setCommercialTerms((current) => [...current, ""])
                        }
                        className="flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-[10px] font-semibold text-slate-600 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-white dark:border-[#17304a] dark:bg-[#071929] dark:text-slate-300"
                      >
                        <FiPlus size={11} />
                        Add Term
                      </button>
                    </div>
                  </div>

                  {/* Plain bullets, as the design has them. Each is still
                      click-to-edit - the borderless field only shows its
                      outline on hover - so a condition that does not apply to
                      this order can be reworded without the row of controls
                      the design does not show. */}
                  <div className="space-y-2">
                    {commercialTerms.map((term, index) => (
                      <div key={index} className="group flex items-start gap-2">
                        <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-[#24395f]" />

                        <textarea
                          rows={1}
                          value={term}
                          readOnly={termsLocked}
                          onChange={(e) => {
                            setCommercialTerms((current) =>
                              current.map((item, i) =>
                                i === index ? e.target.value : item,
                              ),
                            );

                            /* Grow with the text so bullets sit tight
                               against each other, as they do in print. */
                            e.target.style.height = "auto";
                            e.target.style.height = `${e.target.scrollHeight}px`;
                          }}
                          ref={(node) => {
                            if (node) {
                              node.style.height = "auto";
                              node.style.height = `${node.scrollHeight}px`;
                            }
                          }}
                          placeholder="Describe the condition..."
                          className="field-compact w-full resize-none overflow-hidden rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-[11px] leading-5 text-slate-600 outline-none hover:border-slate-200 focus:border-slate-300 focus:bg-white dark:text-slate-300 dark:hover:border-[#17304a] dark:focus:bg-[#051422]"
                        />

                        <button
                          type="button"
                          aria-label={`Remove condition ${index + 1}`}
                          disabled={termsLocked}
                          onClick={() =>
                            setCommercialTerms((current) =>
                              current.filter((_, i) => i !== index),
                            )
                          }
                          className="mt-0.5 shrink-0 rounded-md p-1 text-slate-400 transition hover:bg-rose-50 hover:text-rose-500 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-slate-400 dark:hover:bg-rose-500/10"
                        >
                          <FiTrash2 size={12} />
                        </button>
                      </div>
                    ))}

                    {commercialTerms.length === 0 && (
                      <p className="py-2 text-[10px] italic text-slate-400">
                        No conditions on this order. Add Term writes one.
                      </p>
                    )}
                  </div>
                </div>

                {/* PAYMENT TERMS

                    One field. The advance is the only thing that varies in
                    the sentence, so it is read back out of what is written
                    rather than entered a second time beside it: a split and
                    a sentence kept as two controls is how an order comes to
                    say 60% and charge 30%. */}
                <div className="mt-4">
                  <p className="mb-2 text-[11px] font-medium text-slate-500">
                    Payment Terms
                  </p>

                  <textarea
                    rows={2}
                    value={newOrder.paymentTerms}
                    onChange={(event) => {
                      const field = event.target;
                      const caret = field.selectionStart;
                      const typed = field.value;
                      const advance = advanceFromTerms(typed);

                      /* Only when the advance itself was changed: the balance
                         follows it. Editing any other part of the sentence, or
                         the balance figure itself, is left exactly as typed. */
                      const text =
                        advance !== null && advance !== advancePercent
                          ? withBalanceFor(typed, advance)
                          : typed;

                      updateNewOrder("paymentTerms", text);

                      if (advance !== null) setAdvancePercent(advance);

                      /* Rewriting the text further along would otherwise send
                         the cursor to the end while they are still typing. */
                      if (text !== typed) {
                        requestAnimationFrame(() =>
                          field.setSelectionRange(caret, caret),
                        );
                      }
                    }}
                    placeholder={DEFAULT_PAYMENT_TERMS}
                    className="field-compact w-full resize-none rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-600 outline-none focus:ring-1 focus:ring-slate-300 dark:bg-[#0b2034] dark:text-slate-300"
                  />

                  <p className="mt-1.5 text-[10px] text-slate-400">
                    The advance written here is what the Proforma Invoice
                    asks for and what the summary splits on — currently{" "}
                    <b className="text-slate-500">{advancePercent}%</b>.
                  </p>
                </div>

                <div className="mt-4">
                  <p className="mb-2 text-[11px] font-medium text-slate-500">
                    Technical Scope & Deployment Notes
                  </p>

                  <textarea
                    rows={3}
                    value={newOrder.technicalNotes}
                    onChange={(e) =>
                      updateNewOrder("technicalNotes", e.target.value)
                    }
                    placeholder="Agreed scope includes unboxing, wall-mounting bracket rigging, firmware calibration and operations training."
                    className="field-compact w-full resize-none rounded-xl bg-slate-50 p-3 text-[11px] leading-5 text-slate-600 outline-none focus:ring-1 focus:ring-slate-300 dark:bg-[#0b2034] dark:text-slate-300"
                  />
                </div>
              </div>
            </div>

            {/* =================================================
              RIGHT SIDEBAR
          ================================================= */}

            {/* The summary stays put while the form scrolls: it is what
                the figures are being entered against, and on a form this
                long it was off screen for most of the filling in. It pins
                exactly under the page header, whose height the header
                publishes - a guessed offset larger than the panel's
                natural position pushes it down before anything has been
                scrolled, which is where the gap above it came from. */}
            <div className="space-y-3 lg:sticky lg:self-start lg:top-[var(--form-header-offset,62px)]">
              {/* =================================================
                ORDER SUMMARY
            ================================================= */}

              <div className={`rounded-xl bg-white px-5 py-5 dark:border dark:border-[#17304a] dark:bg-[#071929] ${FORM_FIELDS}`}>
                <div className="mb-5 flex items-center gap-2.5 border-b border-[#f3f3f3] pb-3 dark:border-[#17304a]">
                  <OrderSummaryIcon size={18} className="text-[#474747] dark:text-slate-300" />

                  <h3 className="text-[15px] font-medium text-[#474747] dark:text-white">
                    Order Summary
                  </h3>
                </div>

                <div className="rounded-lg bg-emerald-50 px-4 py-3 dark:bg-emerald-950/20">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Total Payable
                    </span>

                    <span className="text-[17px] font-bold text-slate-900 dark:text-white">
                      {money(orderGrandTotal)}
                    </span>
                  </div>
                </div>

                {/* The advance / balance split and what has been received
                    live at the foot of the totals, where the arithmetic they
                    come from is. This panel just states the figure. */}
              </div>

              {/* =================================================
                ATTACHED DOCUMENTS
            ================================================= */}

              <div className={`rounded-xl bg-white px-5 py-5 dark:border dark:border-[#17304a] dark:bg-[#071929] ${FORM_FIELDS}`}>
                <div className="mb-5 flex items-center gap-2.5 border-b border-[#f3f3f3] pb-3 dark:border-[#17304a]">
                  <FiFileText size={18} className="text-[#474747] dark:text-slate-300" />

                  <h3 className="text-[15px] font-medium text-[#474747] dark:text-white">
                    Attached Documents
                  </h3>
                </div>

                <div>
                  {/* Hidden File Input */}

                  <input
                    ref={attachmentInputRef}
                    type="file"
                    multiple
                    accept={ATTACHMENT_ACCEPT}
                    onChange={handleAttachmentChange}
                    className="hidden"
                  />

                  {/* Drag & Drop Area */}

                  <div
                    onClick={() => attachmentInputRef.current?.click()}
                    onDragOver={(event) => {
                      event.preventDefault();
                      setIsDraggingFiles(true);
                    }}
                    onDragEnter={(event) => {
                      event.preventDefault();
                      setIsDraggingFiles(true);
                    }}
                    onDragLeave={(event) => {
                      event.preventDefault();

                      if (
                        !event.currentTarget.contains(
                          event.relatedTarget as Node,
                        )
                      ) {
                        setIsDraggingFiles(false);
                      }
                    }}
                    onDrop={handleAttachmentDrop}
                    className={`
                      w-full
                      min-h-28
                      rounded-xl
                      border
                      border-dashed
                      flex
                      flex-col
                      items-center
                      justify-center
                      text-center
                      cursor-pointer
                      transition-colors
                      ${
                        isDraggingFiles
                          ? "border-[#24395f] bg-slate-50"
                          : "border-slate-300 bg-white hover:bg-slate-50"
                      }
                    `}
                  >
                    <FiUpload
                      size={18}
                      className={`mb-2 ${
                        isDraggingFiles ? "text-[#24395f]" : "text-slate-400"
                      }`}
                    />

                    <p className="text-[11px] text-slate-500">
                      {isDraggingFiles
                        ? "Drop files here"
                        : "Drop files or click to upload"}
                    </p>

                    <p className="text-[9px] text-slate-400 mt-1">
                      PDF, DOC, DOCX, XLS, XLSX, JPG, JPEG, PNG up to 10MB
                    </p>
                  </div>

                  {/* Selected Attachments */}

                  {(attachments.length > 0 || uploadingCount > 0) && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {attachments.map((file, index) => (
                        <span
                          key={`${file.key || file.name}-${index}`}
                          title={formatFileSize(file.size || 0)}
                          className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[10px] font-semibold text-slate-600 dark:border-[#17304a] dark:bg-[#0b2034] dark:text-slate-300"
                        >
                          {/* Spreadsheets get the green mark the design uses,
                              so a BOQ annexure stands out from the PDFs. */}
                          <FiFileText
                            size={11}
                            className={`shrink-0 ${
                              /\.(xlsx?|csv)$/i.test(file.name)
                                ? "text-emerald-600"
                                : "text-rose-500"
                            }`}
                          />

                          {/* Clickable the moment it has finished
                              uploading, so a wrong file is noticed here
                              rather than after the order is raised. */}
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              attachmentPreview.open(file);
                            }}
                            className="max-w-[180px] truncate hover:underline"
                          >
                            {file.name}
                          </button>

                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              removeAttachment(index);
                            }}
                            title="Remove attachment"
                            className="shrink-0 rounded p-0.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-500 dark:hover:bg-rose-950/20"
                          >
                            <FiX size={11} />
                          </button>
                        </span>
                      ))}

                      {Array.from({ length: uploadingCount }).map((_, index) => (
                        <span
                          key={`uploading-${index}`}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-slate-300 px-2.5 py-1.5 text-[10px] font-medium text-slate-400 dark:border-[#17304a]"
                        >
                          <FiFileText size={11} className="shrink-0" />
                          Uploading...
                        </span>
                      ))}
                    </div>
                  )}

                  {attachmentPreview.preview}
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* =================================================
                FIXED FOOTER
           ================================================= */}


        {/* =================================================
              ADD PRODUCT MODAL
           ================================================= */}

        {showProductModal && (
          <div className="fixed inset-0 z-[100] bg-black/60 flex items-center justify-center p-5">
            <div className="w-full max-w-[940px] h-[640px] rounded-2xl bg-white shadow-2xl overflow-hidden flex flex-col">
              {/* Modal Header */}

              <div className="h-14 flex items-center justify-between px-5 border-b border-slate-200">
                <h2 className="text-sm font-semibold text-slate-800">
                  Add Products to Order
                </h2>

                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
                  className="text-slate-400 hover:text-slate-700"
                >
                  <FiX size={17} />
                </button>
              </div>

              {/* Search */}

              <div className="px-5 pt-4">
                <div className="relative">
                  <input
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Search by product name, model or SKU..."
                    className="w-full h-10 rounded-md border border-slate-300 px-3 pr-10 text-xs outline-none focus:border-slate-400"
                  />

                  <FiSearch
                    size={15}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-600"
                  />
                </div>
              </div>

              {/* Category Tabs */}

              <div className="px-5 pt-3">
                <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
                  {catalog.categories.map((category) => (
                    <button
                      key={category}
                      type="button"
                      onClick={() => setProductCategory(category)}
                      className={`
                        whitespace-nowrap
                        px-3
                        py-2
                        text-[10px]
                        font-medium
                        ${
                          productCategory === category
                            ? "bg-[#24395f] text-white rounded-t-md"
                            : "text-slate-600 hover:bg-slate-50"
                        }
                      `}
                    >
                      {category}
                    </button>
                  ))}
                </div>
              </div>

              {/* Modal Body */}

              <div className="flex-1 grid grid-cols-[300px_minmax(0,1fr)] gap-5 px-5 py-4 overflow-hidden">
                {/* Products */}

                <div className="overflow-y-auto pr-1">
                  <div className="space-y-2">
                    {pickerNotice && (
                      <p
                        role={catalog.error ? "alert" : "status"}
                        className={`px-1 py-2 text-[11px] ${
                          catalog.error ? "text-rose-600" : "text-slate-500"
                        }`}
                      >
                        {pickerNotice}
                      </p>
                    )}

                    {filteredProducts.map((product) => {
                      const checked = selectedProducts.some(
                        (item) => item.id === product.id,
                      );

                      /* Nothing to sell, or no price to sell it at.
                         Both read as ordinary selectable rows before,
                         so a line could go on an order at Rs 0.00 or
                         against stock that is not there. An item
                         already picked stays clickable so it can be
                         taken off again.
                         The stock rule is for those who are shown stock
                         (the CEO, the Founder, a super admin). Everyone
                         else is not told how many there are, so nothing
                         can be locked on a number they cannot see: any
                         product can be picked, and production holds the
                         order until every unit has a serial number. */
                      /* A warranty item goes with products on its term. */
                      const uncovered =
                        Boolean(product.service) &&
                        coverFor(warrantyCover, product.id) <= 0;

                      const outOfStock =
                        catalog.stockVisible &&
                        !product.service &&
                        Number(product.available) <= 0;

                      const unavailable =
                        !checked &&
                        (outOfStock ||
                          rateFor(product, priceBasis) <= 0 ||
                          uncovered);

                      return (
                        <button
                          type="button"
                          key={product.id}
                          disabled={unavailable}
                          title={
                            unavailable
                              ? outOfStock
                                ? "Out of stock"
                                : rateFor(product, priceBasis) <= 0
                                  ? "This product has no price set"
                                  : `Set a product's Warranty to ${warrantyTermOfSku(product.id)} first`
                              : undefined
                          }
                          onClick={() => toggleProduct(product)}
                          className={`
                            w-full
                            text-left
                            rounded-xl
                            border
                            p-3
                            transition-colors
                            ${
                              unavailable
                                ? "cursor-not-allowed border-slate-200 bg-slate-50 opacity-60"
                                : checked
                                  ? "border-slate-400 bg-slate-50"
                                  : "border-slate-200 bg-white hover:bg-slate-50"
                            }
                          `}
                        >
                          <div className="flex items-start gap-3">
                            <span
                              className={`
                                mt-0.5
                                w-4
                                h-4
                                rounded
                                border
                                flex
                                items-center
                                justify-center
                                ${
                                  checked
                                    ? "bg-[#24395f] border-[#24395f] text-white"
                                    : unavailable
                                      ? "border-slate-200 bg-slate-100"
                                      : "border-slate-300"
                                }
                              `}
                            >
                              {checked && <span className="text-[9px]">✓</span>}
                            </span>

                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-slate-700">
                                {product.name}
                              </p>

                              <div className="flex items-center gap-2 mt-1">
                                <span className="text-[10px] text-slate-500">
                                  {/* A catalogue line the price list leaves
                                      blank says so. Rs 0.00 reads like a free
                                      product, and reaches the customer that
                                      way. */}
                                  {rateFor(product, priceBasis) > 0 ? (
                                    money(rateFor(product, priceBasis))
                                  ) : (
                                    <span className="font-medium text-amber-600">
                                      Price not set
                                    </span>
                                  )}
                                </span>

                                {(product.service || catalog.stockVisible) && (
                                  <>
                                    <span className="text-slate-300">•</span>

                                    <span className="text-[10px] text-slate-500">
                                      {product.service
                                        ? warrantyCaption(product.id, warrantyCover)
                                        : `${product.available} available`}
                                    </span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Selected Products */}

                <div className="border-l border-slate-100 pl-5 overflow-y-auto">
                  <div className="flex items-center gap-2 pb-3 border-b border-slate-200">
                    <FiBox size={17} className="text-slate-600" />

                    <h3 className="text-[15px] font-medium text-[#474747] dark:text-white">
                      Selected Products
                    </h3>
                  </div>

                  {selectedProducts.length === 0 ? (
                    <div className="h-[280px] flex flex-col items-center justify-center text-center">
                      <FiBox size={22} className="text-slate-400 mb-3" />

                      <p className="text-xs font-medium text-slate-400">
                        No Product Selected
                      </p>

                      <p className="text-[9px] text-slate-400 mt-1">
                        Select product to get started
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-3 pt-3">
                      {selectedProducts.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-xl border border-slate-200 p-4"
                        >
                          <div className="flex justify-between gap-3">
                            <p className="text-xs font-semibold text-slate-800">
                              {item.name}
                            </p>

                            <button
                              type="button"
                              onClick={() => removeSelectedProduct(item.id)}
                              className="text-rose-500"
                            >
                              <FiTrash2 size={14} />
                            </button>
                          </div>

                          <div className="flex items-center justify-between mt-3">
                            <span className="text-[10px] text-slate-500">
                              {isWarrantyLine(item.id)
                                ? `Quantity · matches the products on ${warrantyTermOfSku(item.id)}`
                                : isAiLine(item.id)
                                  ? "Quantity · matches the panels with AI"
                                  : "Quantity"}
                            </span>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                hidden={isWarrantyLine(item.id) || isAiLine(item.id)}
                                onClick={() =>
                                  updateSelectedProduct(
                                    item.id,
                                    "quantity",
                                    item.quantity - 1,
                                  )
                                }
                                className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center"
                              >
                                <FiMinus size={11} />
                              </button>

                              <span className="text-xs w-4 text-center">
                                {item.quantity}
                              </span>

                              <button
                                type="button"
                                hidden={isWarrantyLine(item.id) || isAiLine(item.id)}
                                onClick={() =>
                                  updateSelectedProduct(
                                    item.id,
                                    "quantity",
                                    item.quantity + 1,
                                  )
                                }
                                className="w-6 h-6 rounded border border-slate-200 flex items-center justify-center"
                              >
                                <FiPlus size={11} />
                              </button>
                            </div>
                          </div>

                          {/* What the shelf holds beside what is being
                              ordered - for the CEO, the Founder and a super
                              admin only. A note, not a limit: more can be
                              ordered than is on the shelf. */}
                          {heldInStock(item.id) !== undefined && (
                            <p
                              className={`mt-2 text-[10px] ${
                                item.quantity > Number(heldInStock(item.id))
                                  ? "font-medium text-amber-600"
                                  : "text-slate-500"
                              }`}
                            >
                              {heldInStock(item.id)} available · {item.quantity}{" "}
                              ordered
                              {item.quantity > Number(heldInStock(item.id)) &&
                                ` · ${item.quantity - Number(heldInStock(item.id))} more than in stock`}
                            </p>
                          )}

                          <div className="grid grid-cols-6 gap-2 mt-3">
                            <div>
                              <label className="block text-[9px] text-slate-500 mb-1">
                                Unit Price (₹)
                              </label>

                              <div className="h-9 rounded-md border border-slate-200 flex items-center px-2 text-xs">
                                {item.price.toLocaleString("en-IN")}
                              </div>
                            </div>

                            <div>
                              <label className="block text-[9px] text-slate-500 mb-1">
                                Selling Price (₹)
                              </label>

                              {/* The other way of saying the discount: type
                                  what the line sells at and the percentage
                                  follows. */}
                              <LineSellingPriceInput
                                fill
                                unitPrice={item.price}
                                discount={item.discount}
                                listPrice={item.listPrice}
                                ariaLabel={`Selling price for ${item.name}`}
                                onPrice={(price) => priceSelectedProduct(item.id, price)}
                              />
                            </div>

                            <div>
                              <label className="block text-[9px] text-slate-500 mb-1">
                                Discount
                              </label>

                              {/* Sold above the list price: no discount. */}
                              <LineDiscountInput
                                fill
                                unitPrice={item.price}
                                discount={item.discount}
                                disabled={item.markedUp}
                                ariaLabel={`Discount for ${item.name}`}
                                onChange={(discount) =>
                                  updateSelectedProduct(
                                    item.id,
                                    "discount",
                                    discount,
                                  )
                                }
                              />
                            </div>

                            <div>
                              <label className="block text-[9px] text-slate-500 mb-1">
                                Warranty
                              </label>

                              {(isWarrantyLine(item.id) || isAiLine(item.id)) && (
                                <p className="flex h-9 items-center text-xs text-slate-400">—</p>
                              )}
                              <select
                                hidden={isWarrantyLine(item.id) || isAiLine(item.id)}
                                value={item.warrantyTerm}
                                aria-label={`Warranty for ${item.name}`}
                                onChange={(e) =>
                                  updateSelectedProduct(
                                    item.id,
                                    "warrantyTerm",
                                    e.target.value,
                                  )
                                }
                                className="w-full h-9 rounded-md border border-slate-200 px-2 text-xs"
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
                              <label className="block text-[9px] text-slate-500 mb-1">
                                AI
                              </label>

                              {/* Interactive Flat Panels only. Yes adds the
                                  AI line, priced from Masters. */}
                              {takesAi(item.category) ? (
                                <select
                                  value={item.ai ? "yes" : "no"}
                                  disabled={!item.ai && aiRate <= 0}
                                  title={!item.ai && aiRate <= 0 ? "Set the AI price in Masters > Warranty Terms first" : undefined}
                                  aria-label={`AI for ${item.name}`}
                                  onChange={(e) =>
                                    setSelectedProductAi(item.id, e.target.value === "yes")
                                  }
                                  className="w-full h-9 rounded-md border border-slate-200 px-2 text-xs bg-white disabled:cursor-not-allowed disabled:bg-slate-50"
                                >
                                  <option value="no">No</option>
                                  <option value="yes">Yes</option>
                                </select>
                              ) : (
                                <p className="flex h-9 items-center text-xs text-slate-400">—</p>
                              )}
                            </div>

                            <div>
                              <label className="block text-[9px] text-slate-500 mb-1">
                                Tax (GST %)
                              </label>

                              <select
                                value={item.tax}
                                onChange={(e) =>
                                  updateSelectedProduct(
                                    item.id,
                                    "tax",
                                    Number(e.target.value),
                                  )
                                }
                                className="w-full h-9 rounded-md border border-slate-200 px-2 text-xs bg-white"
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
                  )}
                </div>
              </div>

              {/* Modal Total */}

              <div className="h-10 border-t border-slate-200 flex items-center justify-end px-5">
                <div className="flex items-center gap-5">
                  <span className="text-xs text-slate-500">Line Total</span>

                  <span className="text-xs font-semibold text-slate-700">
                    {money(orderSubtotal)}
                  </span>
                </div>
              </div>

              {/* Modal Footer */}

              <div className="flex h-16 items-center justify-end gap-2 border-t border-slate-200 bg-white px-5">
                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
                  className="h-10 px-4 rounded-md border border-slate-300 bg-white text-xs font-medium text-slate-700"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={() => setShowProductModal(false)}
                  className="h-10 px-5 rounded-md bg-[#24395f] text-white text-xs font-semibold flex items-center gap-2"
                >
                  <FiPlus size={15} />
                  Add & Proceed
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  /* =======================================================
     ORDERS LIST UI
  ======================================================= */

  return (
    <div className="space-y-5">
      {/* =================================================
          HEADER
      ================================================= */}

      <ListPageHeader
        title="Sales Order"
        refreshing={refreshing}
        onRefresh={() => fetchOrders(true)}
        actions={
          <ListActionsMenu
            name="Sales Orders"
            rows={filteredOrders}
            server={{ path: "/api/v1/exports/sales-orders", permission: "order.export" }}
            columns={ORDER_COLUMNS}
            chart={ORDER_CHART_STAGES.map((stage) => ({
              label: stage,
              value: statusCounts[stage] || 0,
            }))}
          />
        }
      />

      {/* =================================================
          KPI
      ================================================= */}

      <StatGrid>
        <StatCard
          label="Total Orders"
          value={kpis.totalOrders}
          change={kpis.totalOrdersChange.text}
          positive={kpis.totalOrdersChange.up}
        />

        <StatCard
          label="Order Value"
          value={money(kpis.orderValue)}
          change={kpis.orderValueChange.text}
          positive={kpis.orderValueChange.up}
        />

        <StatCard
          label="Pending Orders"
          value={kpis.pendingOrders}
          caption=""
        />

        <StatCard
          label="Completed Orders"
          value={kpis.completedOrders}
          caption=""
        />
      </StatGrid>

      {/* =================================================
          SEARCH / FILTER / ADD
      ================================================= */}

      <div className="relative" ref={filterRef}>
        <ListToolbar
          search={search}
          onSearchChange={setSearch}
          placeholder="Search Order"
          activeFilterCount={activeFilterCount}
          onToggleFilters={() => setShowFilters((value) => !value)}
          trailing={
            readOnly ? undefined : (
              <PrimaryAction onClick={openCreateOrder} icon={<FiPlus size={15} />}>
                Add New Order
              </PrimaryAction>
            )
          }
        />

        {/* =================================================
            FILTER POPOVER
        ================================================= */}

        {showFilters && (
          <div className="absolute right-[118px] top-[48px] z-50 w-[500px] rounded-2xl border border-slate-200 bg-white shadow-[0_8px_30px_rgba(15,23,42,0.12)] p-5">
            {/* Clear All Filter at the foot of the panel already does
                this - two buttons a few lines apart reading the same. */}
            <h3 className="mb-4 text-xs font-medium text-slate-500">Date Range</h3>

            {/* DATE */}

            <div className="grid grid-cols-2 gap-3">
              <div className="relative">
                <FiCalendar
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-10"
                  size={15}
                />

                <input
                  type="date"
                  value={filters.orderDateFrom}
                  max={filters.orderDateTo || undefined}
                  onChange={(e) =>
                    setFilters((current) => ({
                      ...current,
                      orderDateFrom: e.target.value,
                    }))
                  }
                  className="w-full h-11 rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-xs text-slate-700 outline-none"
                />
              </div>

              <div className="relative">
                <FiCalendar
                  className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-10"
                  size={15}
                />

                <input
                  type="date"
                  value={filters.orderDateTo}
                  /* To cannot be earlier than From. */
                  min={filters.orderDateFrom || undefined}
                  onChange={(e) =>
                    setFilters((current) => ({
                      ...current,
                      orderDateTo: e.target.value,
                    }))
                  }
                  className="w-full h-11 rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-xs text-slate-700 outline-none"
                />
              </div>
            </div>

            {/* CUSTOMER + ASSIGNED */}

            <div className="grid grid-cols-2 gap-3 mt-4">
              <div>
                <label className="block mb-1.5 text-[11px] font-medium text-slate-500">
                  Customer Type
                </label>

                <select
                  value={filters.customerType}
                  onChange={(e) =>
                    setFilters((current) => ({
                      ...current,
                      customerType: e.target.value,
                    }))
                  }
                  className="appearance-none w-full h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-600 outline-none"
                >
                  <option value="">All Customer Types</option>

                  {CUSTOMER_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {type}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block mb-1.5 text-[11px] font-medium text-slate-500">
                  Assigned To
                </label>

                <select
                  value={filters.assignedTo}
                  onChange={(e) =>
                    setFilters((current) => ({
                      ...current,
                      assignedTo: e.target.value,
                    }))
                  }
                  className="appearance-none w-full h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-600 outline-none"
                >
                  <option value="">All Users</option>

                  {assignedUsers.map((user) => (
                    <option key={user} value={user}>
                      {user}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* STATUS + STATE */}

            <div className="grid grid-cols-2 gap-3 mt-4">
              <div>
                <label className="block mb-1.5 text-[11px] font-medium text-slate-500">
                  Status
                </label>

                <select
                  value={filters.status}
                  onChange={(e) =>
                    setFilters((current) => ({
                      ...current,
                      status: e.target.value,
                    }))
                  }
                  className="appearance-none w-full h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-600 outline-none"
                >
                  {STATUS_OPTIONS.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block mb-1.5 text-[11px] font-medium text-slate-500">
                  State
                </label>

                <select
                  value={filters.state}
                  onChange={(e) =>
                    setFilters((current) => ({
                      ...current,
                      state: e.target.value,
                    }))
                  }
                  className="appearance-none w-full h-11 rounded-xl border border-slate-200 bg-white px-3 text-xs text-slate-600 outline-none"
                >
                  <option value="All">All</option>

                  {STATES.map((state) => (
                    <option key={state} value={state}>
                      {state}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* FOOTER */}

            <div className="border-t border-slate-100 mt-5 pt-4">
              <div className="flex items-center justify-end gap-4">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-700"
                >
                  Clear All Filter
                </button>

                <button
                  type="button"
                  onClick={applyFilters}
                  className="h-9 px-4 rounded-lg bg-[#24395f] text-white text-[11px] font-semibold"
                >
                  Apply Filter
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* =================================================
          STATUS TABS
      ================================================= */}

      {/* Tabs sit on the table's top edge, as folder tabs, in the design. */}
      <div>
      <div className="flex items-end gap-1 overflow-x-auto px-5">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`
                whitespace-nowrap
                rounded-t-lg
                px-3.5
                py-1.5
                text-[11px]
                font-medium
                transition-colors
                ${
                  activeTab === tab
                    ? "bg-[#233353] text-white dark:bg-[#2b4470]"
                    : "bg-white text-[#474747] hover:bg-slate-50 dark:bg-[#071929] dark:text-slate-300 dark:hover:bg-[#0b2034]"
                }
              `}
          >
            {tab} ({statusCounts[tab]})
          </button>
        ))}
      </div>

      {/* =================================================
          TABLE
      ================================================= */}

      <div className="overflow-hidden rounded-xl bg-white dark:border dark:border-[#17304a] dark:bg-[#071929]">
        {/* The page scrolls once; the table only scrolls sideways. */}
        <div className="min-h-[260px] overflow-x-auto">
          <table className={`w-full text-left ${LIST_TABLE}`}>
            <thead className="sticky top-0 z-20">
              <tr className="border-b border-slate-200 [&>th]:sticky [&>th]:top-0 [&>th]:bg-white dark:border-[#17304a] dark:[&>th]:bg-[#071929]">
                {/* The select-all box had no bulk action behind it. */}

                <SortTh label="Order ID" sortKey="id" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[11px] font-medium text-slate-500" />

                <SortTh label="Customer Name" sortKey="customer" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[11px] font-medium text-slate-500" />

                <SortTh label="Company" sortKey="company" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[11px] font-medium text-slate-500" />

                <SortTh label="Order Value" sortKey="value" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[11px] font-medium text-slate-500" />

                <SortTh label="Assigned To" sortKey="assigned" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[11px] font-medium text-slate-500" />

                <SortTh label="Order Date" sortKey="date" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[11px] font-medium text-slate-500" />

                <SortTh label="Status" sortKey="status" sort={sort} onSort={toggleSort} className="px-3 py-3 text-[11px] font-medium text-slate-500" />

                <th className="px-3 py-3 text-[11px] font-medium text-slate-500">
                  Actions
                </th>
              </tr>
            </thead>

            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-16 text-center text-xs text-slate-400"
                  >
                    Fetching order records...
                  </td>
                </tr>
              ) : paginatedOrders.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-16 text-center text-xs text-slate-400"
                  >
                    No sales orders found.
                  </td>
                </tr>
              ) : (
                paginatedOrders.map((order) => {
                  const status = normalizeStatus(order.status);

                  return (
                    <tr
                      key={order._id}
                      /* The whole row opens the order, not only the action
                         menu's View Order - that is where the cursor already
                         is. The checkbox and the menu cell stop the event so
                         both still work on their own. */
                      onClick={() => router.push(`/sales/orders/${order._id}`)}
                      className="cursor-pointer border-b border-slate-100 transition-colors hover:bg-slate-50 dark:border-[#17304a]/70 dark:hover:bg-[#0b2034]"
                    >
                      <td className="whitespace-nowrap px-3 py-3 text-[11px] font-medium text-slate-800 dark:text-slate-300">
                        #{order.order_number || `SO-${order._id}`}
                      </td>

                      <td className="px-3 py-3">
                        <div>
                          <p className="text-[12px] font-semibold text-slate-900 dark:text-white">
                            {order.customer_name}
                          </p>

                          {getContactEmail(order) && (
                            <p className="text-[10px] text-slate-700 [overflow-wrap:anywhere] dark:text-slate-400">
                              {getContactEmail(order)}
                            </p>
                          )}

                          <p className="flex items-center gap-1 text-[9px] text-slate-600 dark:text-slate-400">
                            <FiMapPin size={9} />
                            {getState(order)}
                          </p>
                        </div>
                      </td>

                      <td className="max-w-[150px] px-3 py-3 text-xs text-slate-700 dark:text-slate-300">
                        {order.company_name || `${order.customer_name} Corp`}
                      </td>

                      <td className="px-3 py-3 text-xs font-medium text-slate-700 dark:text-slate-200">
                        {money(order.grand_total)}
                      </td>

                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1.5 whitespace-nowrap rounded bg-slate-100 px-2 py-1 text-[10px] text-slate-700 dark:bg-[#0b2034] dark:text-slate-200">
                          <span className="flex h-4 w-4 items-center justify-center rounded-full bg-slate-300 text-[8px] dark:bg-[#17304a]">
                            {getAssignedTo(order).charAt(0)}
                          </span>

                          {getAssignedTo(order)}
                        </span>
                      </td>

                      <td className="whitespace-nowrap px-3 py-3 text-[10px] text-slate-600 dark:text-slate-300">
                        {formatDate(getOrderDate(order))}
                      </td>

                      <td className="px-3 py-3">
                        <StatusPill status={order.status} label={status} />
                        {/* The coordinator reads pending orders to see where
                            each one is: name the approver it is with. */}
                        {readOnly && order.waiting_on && (
                          <p className="mt-1 whitespace-nowrap text-[10px] text-slate-600 dark:text-slate-400">
                            Waiting on {order.waiting_on}
                          </p>
                        )}
                      </td>

                      <td
                        className="px-3 py-3 relative"
                        onClick={(event) => event.stopPropagation()}
                      >
                        <button
                          type="button"
                          ref={(node) => {
                            rowMenuAnchors.current[String(order._id)] = node;
                          }}
                          onClick={() =>
                            setOpenMenu(
                              openMenu === order._id ? null : order._id,
                            )
                          }
                          className="rounded p-1 text-slate-700 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#0b2034]"
                        >
                          <FiMoreVertical size={15} />
                        </button>

                        {/* Drawn over the page, so the last rows' menus
                            are not cut off by the scroll box. */}
                        <RowMenu
                          open={openMenu === order._id}
                          onClose={() => setOpenMenu(null)}
                          anchor={() => rowMenuAnchors.current[String(order._id)] ?? null}
                          width={170}
                        >
                            <>
                              <Link
                                href={`/sales/orders/${order._id}`}
                                className="block px-3 py-2 text-xs hover:bg-slate-50 dark:hover:bg-[#0b2034]"
                                onClick={() => setOpenMenu(null)}
                              >
                                View Order
                              </Link>

                              {!readOnly && quickStatuses(order.status).length > 0 && (
                                <div className="my-1 border-t border-slate-100 dark:border-[#17304a]" />
                              )}

                              {!readOnly && quickStatuses(order.status).map(
                                (next) => (
                                  <button
                                    key={next}
                                    type="button"
                                    onClick={() =>
                                      changeOrderStatus(order, next)
                                    }
                                    className="w-full px-3 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-[#0b2034]"
                                  >
                                    Mark {SALES_ORDER_STATUS_LABEL[next]}
                                  </button>
                                ),
                              )}
                            </>
                        </RowMenu>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* =================================================
            PAGINATION
        ================================================= */}

        <Pagination
          page={page}
          pageSize={PAGE_SIZE}
          totalItems={totalOrders}
          totalPages={totalPages}
          onPageChange={setPage}
          noun="orders"
        />
      </div>
      </div>

      {/* =================================================
          PRINT PREVIEW - withdrawn. It drew a purchase order the
          business never issues: the customer's own PO is uploaded to the
          order, and what we send them is the proforma invoice.
      ================================================= */}

    </div>
  );
}

/**
 * One line of the Sales Order summary.
 *
 * The figure sits in a fixed-width column so swapping it for its input on
 * the pencil leaves every other row exactly where it was.
 */
/** Percentage cell inside the Products & Order Items table. */
function PercentCell({
  value,
  onChange,
}: {
  value: number;
  onChange: (next: number) => void;
}) {
  return (
    <div className="flex h-8 w-[70px] items-center rounded-md border border-slate-200 px-2 focus-within:border-slate-400 dark:border-[#17304a]">
      <input
        type="text"
        inputMode="decimal"
        value={String(value)}
        onChange={(event) =>
          onChange(
            Math.min(
              100,
              Math.max(0, Number(event.target.value.replace(/[^\d.]/g, "")) || 0),
            ),
          )
        }
        className="field-compact w-full min-w-0 border-0 bg-transparent p-0 text-xs text-slate-700 outline-none dark:text-white"
      />

      <span className="ml-1 shrink-0 text-[10px] text-slate-400">%</span>
    </div>
  );
}

function OrderSummaryRow({
  label,
  name,
  value,
  tone,
  hint,
  edit,
}: {
  label: string;
  /** Stable name for the controls; the visible label carries a live
      percentage, which would otherwise change under a screen reader. */
  name?: string;
  value: string;
  tone?: "rose" | "emerald";
  /** Said under the row, for a figure whose effect is not obvious. */
  hint?: string;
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
  const [editing, setEditing] = useState(false);
  const rowRef = useRef<HTMLDivElement | null>(null);

  /* Close on a click outside the row. Relying on the control's own blur
     proved unreliable once the row scrolled out of view, and this matches
     how the menus elsewhere on these pages close. */
  useEffect(() => {
    if (!editing) return;

    function handleOutside(event: MouseEvent) {
      if (!rowRef.current?.contains(event.target as Node)) setEditing(false);
    }

    document.addEventListener("mousedown", handleOutside);

    return () => document.removeEventListener("mousedown", handleOutside);
  }, [editing]);

  const valueTone =
    tone === "rose"
      ? "text-rose-500"
      : tone === "emerald"
        ? "text-emerald-500"
        : "text-slate-800 dark:text-slate-200";

  return (
    <div ref={rowRef} className="flex flex-col gap-1">
      <div className="flex items-center justify-between gap-3">
        <span className="flex shrink-0 items-center gap-1.5 text-xs text-slate-500">
          {label}

          {edit && (
            <button
              type="button"
              aria-label={`Edit ${name || label}`}
              onClick={() => setEditing((previous) => !previous)}
              className="text-slate-400 transition hover:text-slate-700"
            >
              <FiEdit2 size={10} />
            </button>
          )}
        </span>

        <div className="flex w-32 justify-end">
          {edit && editing ? (
            edit.unit === "%" ? (
              /* A rate has no rupee alternative, so it gets a plain input
                 rather than the ₹ / % selector the charges use. */
              <div className="flex w-full items-center justify-end gap-1">
                <input
                  autoFocus
                  type="text"
                  inputMode="decimal"
                  aria-label={name || label}
                  value={String(edit.amount)}
                  onChange={(event) =>
                    edit.onChange(
                      Number(event.target.value.replace(/[^\d.]/g, "")) || 0,
                    )
                  }
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === "Escape") {
                      setEditing(false);
                    }
                  }}
                  className="field-compact h-7 w-16 rounded-md border border-slate-200 px-2 text-right text-xs text-slate-800 outline-none focus:border-slate-400 dark:border-[#17304a] dark:bg-[#051422] dark:text-white"
                />

                <span className="text-xs text-slate-500">%</span>
              </div>
            ) : (
              <AmountInput
                ariaLabel={name || label}
                width="w-full"
                autoFocus
                value={edit.amount}
                mode={edit.mode}
                base={edit.base}
                onChange={edit.onChange}
                onModeChange={edit.onModeChange}
                onDone={() => setEditing(false)}
              />
            )
          ) : (
            <span className={`text-xs font-semibold ${valueTone}`}>{value}</span>
          )}
        </div>
      </div>

      {hint && (
        <p className="text-right text-[10px] leading-snug text-slate-400">
          {hint}
        </p>
      )}
    </div>
  );
}
