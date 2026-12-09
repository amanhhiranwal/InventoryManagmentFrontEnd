"use client";

/* The customer and sales order of a "Customer Sales Order Requirement", on
 * Add Purchase Requisition.
 *
 * Both are searchable lists from the server: the customers who have placed
 * orders this person may see, and those orders (one customer's once chosen).
 * Picking an order hands back its products, which fill the form's items. */

import { useEffect, useState } from "react";

import SearchableSelect from "@/components/ui/SearchableSelect";

import {
  salesCustomerOptionsApi,
  salesOrderOptionsApi,
  type SalesOrderOption,
} from "../api/procurement.api";

/** The server's answer for what is typed, a moment after typing stops.
 *  ``null`` while it has not answered, or has failed. */
function useOptions<T>(load: () => Promise<T[]>, deps: unknown[]) {
  const [rows, setRows] = useState<T[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let current = true;
    const timer = setTimeout(() => {
      load()
        .then((answer) => {
          if (!current) return;
          setRows(answer);
          setFailed(false);
        })
        .catch(() => {
          if (!current) return;
          setRows(null);
          setFailed(true);
        });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
    // The caller says what the answer depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { rows, failed };
}

const emptyText = (rows: unknown[] | null, failed: boolean, nothing: string) =>
  failed ? "Could not be loaded. Close and try again." : rows === null ? "Searching..." : nothing;

export default function SalesOrderFields({
  idPrefix,
  value,
  customer,
  current,
  onPick,
  onCustomer,
  fieldClass,
  labelClass,
}: {
  idPrefix: string;
  /** The chosen order's id, as a string ("" for none). */
  value: string;
  customer: string;
  /** The order already on a saved requisition, kept selectable. */
  current?: { id: number; number?: string | null } | null;
  /** An order was picked: its id, customer and products. */
  onPick: (order: SalesOrderOption) => void;
  /** A customer was picked (or cleared) without an order. */
  onCustomer: (name: string) => void;
  fieldClass: string;
  labelClass: string;
}) {
  const [customerSearch, setCustomerSearch] = useState("");
  const [orderSearch, setOrderSearch] = useState("");
  const [picked, setPicked] = useState<SalesOrderOption | null>(null);

  const customers = useOptions(() => salesCustomerOptionsApi(customerSearch.trim()), [customerSearch]);
  const orders = useOptions(
    () => salesOrderOptionsApi(orderSearch.trim(), customer || undefined),
    [orderSearch, customer],
  );

  const orderOptions = (orders.rows || []).map((o) => ({
    id: String(o.id),
    name: o.order_number,
    hint: `${o.customer_name}, ${o.lines.length} item${o.lines.length === 1 ? "" : "s"}`,
  }));
  /* The chosen order stays named when a search no longer returns it. */
  if (value && !orderOptions.some((o) => o.id === value)) {
    const number = picked && String(picked.id) === value ? picked.order_number : current?.number;
    if (number) orderOptions.unshift({ id: value, name: number, hint: customer });
  }

  const customerOptions = (customers.rows || []).map((c) => ({
    id: c.name,
    name: c.name,
    hint: `${c.orders} order${c.orders === 1 ? "" : "s"}`,
  }));
  if (customer && !customerOptions.some((c) => c.id === customer)) {
    customerOptions.unshift({ id: customer, name: customer, hint: "" });
  }

  const trigger = `${fieldClass} h-[39px] border-[#d1d1d1] text-[13px] text-[#141414] dark:border-[#17304a] dark:text-white`;

  return (
    <>
      <div>
        <label className={labelClass} htmlFor={`${idPrefix}-customer`}>Customer</label>
        <SearchableSelect
          id={`${idPrefix}-customer`}
          value={customer}
          onChange={onCustomer}
          onSearch={setCustomerSearch}
          options={customerOptions}
          placeholder="Select customer"
          emptyLabel={emptyText(customers.rows, customers.failed, "No customer with an order by that name.")}
          buttonClassName={trigger}
        />
      </div>
      <div>
        <label className={labelClass} htmlFor={`${idPrefix}-so`}>Sales Order *</label>
        <SearchableSelect
          id={`${idPrefix}-so`}
          value={value}
          onChange={(id) => {
            const order = orders.rows?.find((o) => String(o.id) === id);
            if (!order) return;
            setPicked(order);
            onPick(order);
          }}
          onSearch={setOrderSearch}
          options={orderOptions}
          placeholder="Select sales order"
          emptyLabel={emptyText(orders.rows, orders.failed, "No sales order matches.")}
          buttonClassName={trigger}
        />
      </div>
    </>
  );
}
