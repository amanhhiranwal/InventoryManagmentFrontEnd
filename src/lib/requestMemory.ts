/**
 * Why screens do not wait for what is already known.
 *
 * Two things, shared by the whole app:
 *
 *  - ``rememberingAdapter`` sits under every request (lib/axios.ts). The same
 *    GET asked for twice at once is sent once, and the lists behind the
 *    dropdowns, which hardly ever change, are asked for once a minute.
 *  - ``useShowThenRefresh`` is for list screens: what the screen showed last
 *    time appears at once, and the server's answer replaces it. The server is
 *    always asked, so a list is never left out of date.
 *
 * Anything saved from this browser forgets all of it. Nothing is written to
 * disk, and everything is kept per person and per company picked.
 */

import axios, {
  AxiosError,
  type AxiosAdapter,
  type AxiosResponse,
  type InternalAxiosRequestConfig,
} from "axios";
import { useCallback, useRef } from "react";

import { useAuthStore } from "@/features/auth/store/auth.store";

import { COMPANY_HEADER, readActiveCompany } from "./activeCompany";

const DROPDOWNS_MS = 60_000;
const SCREENS_MS = 10 * 60_000;
const MAX_SCREENS = 100;

/** The masters behind the dropdowns; the user picker is checked below. */
const DROPDOWNS = new Set([
  "/api/v1/states",
  "/api/v1/customer-types",
  "/api/v1/lead-sources",
  "/api/v1/profile/companies",
  "/api/v1/leads/product-categories",
  "/api/v1/inventory/units",
]);

const inFlight = new Map<string, Promise<AxiosResponse>>();
const dropdowns = new Map<string, { at: number; response: AxiosResponse }>();
const screens = new Map<string, { at: number; answer: unknown }>();

/** Goes up with every save, so an answer asked for before one is not kept. */
let saves = 0;

function forget() {
  saves += 1;
  inFlight.clear();
  dropdowns.clear();
  screens.clear();
}

/** For the screens that manage those lists: their next read asks the server. */
export function forgetDropdowns() {
  dropdowns.clear();
}

function isDropdown(config: InternalAxiosRequestConfig): boolean {
  const path = (config.url || "").split("?")[0].replace(/\/$/, "");
  if (DROPDOWNS.has(path)) return true;
  // Everyone, for an "Assigned to" picker - not a page of the Users screen.
  const { size, search } = config.params || {};
  return path === "/api/v1/users" && !search && (size === undefined || size >= 100);
}

export function rememberingAdapter(send: AxiosAdapter): AxiosAdapter {
  return async (config) => {
    if ((config.method || "get").toLowerCase() !== "get") {
      // Reading a notification changes nothing a screen shows.
      if (config.url?.includes("/notifications")) return send(config);
      forget();
      try {
        return await send(config);
      } finally {
        forget();
      }
    }

    // Files, and requests somebody may cancel, go straight through.
    if ((config.responseType && config.responseType !== "json") || config.signal) return send(config);

    // The dropdown lists are the same whichever company is picked.
    const company = isDropdown(config) ? "" : config.headers.get(COMPANY_HEADER);
    const key = [config.headers.get("Authorization"), company, axios.getUri(config)].join(" ");

    const known = dropdowns.get(key);
    if (known && Date.now() - known.at < DROPDOWNS_MS) return { ...known.response, config };

    let request = inFlight.get(key);
    if (!request) {
      const asked = saves;
      request = send(config)
        .then((response) => {
          // Copied: axios turns the text of the one it is handed into data.
          if (asked === saves && isDropdown(config)) dropdowns.set(key, { at: Date.now(), response: { ...response } });
          return response;
        })
        .finally(() => {
          if (inFlight.get(key) === request) inFlight.delete(key);
        });
      inFlight.set(key, request);
    }

    // Each caller gets its own copy, parsed for it alone - and its own
    // error, so that its settings (skipErrorToast) are the ones applied.
    try {
      return { ...(await request), config };
    } catch (error) {
      if (!axios.isAxiosError(error)) throw error;
      const response = error.response && { ...error.response, config };
      throw new AxiosError(error.message, error.code, config, error.request, response);
    }
  };
}

/**
 * Returns ``load(key, ask, show)``: shows the last answer for this key at
 * once, asks the server, and shows its answer - unless the screen has asked
 * for something else since. A failure is thrown, for the screen to report.
 */
export function useShowThenRefresh() {
  const latest = useRef(0);

  return useCallback(async <T,>(key: unknown[], ask: () => Promise<T>, show: (answer: T) => void): Promise<void> => {
    const request = ++latest.current;
    const asked = saves;
    const userId = useAuthStore.getState().user?.id;
    const name = JSON.stringify([userId, readActiveCompany(userId)?.id, ...key]);

    const known = screens.get(name);
    if (known && Date.now() - known.at < SCREENS_MS) show(known.answer as T);

    const answer = await ask();

    if (asked === saves) {
      screens.delete(name);
      screens.set(name, { at: Date.now(), answer });
      if (screens.size > MAX_SCREENS) screens.delete(screens.keys().next().value as string);
    }
    if (request === latest.current) show(answer);
  }, []);
}
