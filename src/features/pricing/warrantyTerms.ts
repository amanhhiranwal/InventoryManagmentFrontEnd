"use client";

import { useCallback, useEffect, useState } from "react";

import api from "@/lib/axios";

/**
 * The warranty terms a line may be quoted on.
 *
 * The lengths and what each costs are a master. The Warranty on a product
 * line is a label; cover is sold as a line of its own, at the price the
 * master holds, and added from the Warranty Terms tab of the product
 * pickers. Nothing about the price is held against the product.
 */

export interface WarrantyTermOption {
  id: string;
  name: string;
  years: number;
  is_default: boolean;
  /** Rupees per unit, before GST, when sold as its own line. */
  price?: number;
}

export function useWarrantyTerms() {
  const [terms, setTerms] = useState<WarrantyTermOption[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      const { data } = await api.get("/api/v1/warranty-terms");
      setTerms(data?.data || []);
    } catch (error) {
      /* A proposal can still be written without the list; every line then
         carries no term and the server charges nothing for cover. */
      console.warn("Warranty terms unavailable.", error);
      setTerms([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const standard = terms.find((term) => term.is_default)?.name || "";

  return { terms, standard, loading };
}
