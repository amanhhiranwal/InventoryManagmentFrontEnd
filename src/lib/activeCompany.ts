/**
 * The company picked in the top-right switcher.
 *
 * Kept in this browser for the person who picked it, and sent to the server
 * on every request as X-Company-Id, where leads, opportunities, proposals
 * and sales orders narrow to it (the server checks the person may pick it). Nothing picked means every
 * company the person works in, exactly as before the switcher.
 */

import { useSyncExternalStore } from "react";

export const COMPANY_HEADER = "X-Company-Id";
const KEY = "active-company";

export interface ActiveCompany {
  userId: string;
  id: string;
  name: string;
}

/** The pick of this signed-in user, or null (all their companies). */
export function readActiveCompany(userId: string | null | undefined): ActiveCompany | null {
  if (!userId || typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(KEY);
    const saved = raw ? (JSON.parse(raw) as ActiveCompany) : null;
    return saved && saved.userId === userId && saved.id ? saved : null;
  } catch {
    // Storage blocked or garbled: behave as if nothing was picked.
    return null;
  }
}

export function writeActiveCompany(value: ActiveCompany | null): void {
  if (typeof window === "undefined") return;
  try {
    if (value) window.localStorage.setItem(KEY, JSON.stringify(value));
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the pick cannot be kept, so every company stays.
  }
  listeners.forEach((changed) => changed());
}

const listeners = new Set<() => void>();

function subscribe(changed: () => void) {
  listeners.add(changed);
  // Picked in another tab.
  window.addEventListener("storage", changed);
  return () => {
    listeners.delete(changed);
    window.removeEventListener("storage", changed);
  };
}

/** The picked company's id ("" for all), redrawing when it changes. */
export function useActiveCompanyId(userId: string | null | undefined): string {
  return useSyncExternalStore(
    subscribe,
    () => readActiveCompany(userId)?.id ?? "",
    () => "",
  );
}
