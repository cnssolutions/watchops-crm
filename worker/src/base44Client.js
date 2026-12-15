import { Base44Error } from "./errors.js";

const REQUEST_TIMEOUT_MS = 10_000;
// Matches the CRM's pending route limit (1 to 200 items per request).
export const MAX_PAGE_SIZE = 200;

// Public-routes prefix: these routes are called by the worker, not by a signed-in user.
const BASE_PATH = "/api/public-routes/worker";

// Thin client for the CRM worker API. Every request carries the worker bearer token.
// Error messages never include response bodies, so nothing sensitive reaches the logs.
export function createBase44Client({ baseUrl, token, fetchImpl = fetch }) {
  async function request(method, path, body) {
    const response = await fetchImpl(`${baseUrl}${path}`, {
      method,
      headers: {
        authorization: `Bearer ${token}`,
        accept: "application/json",
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    if (!response.ok) {
      throw new Base44Error(response.status, path);
    }
    return response.json();
  }

  return {
    // Returns { data, next_cursor, has_more }. Pass the previous next_cursor to get the next page.
    fetchPendingPage({ limit, cursor }) {
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
        throw new RangeError(`limit must be an integer from 1 to ${MAX_PAGE_SIZE}`);
      }
      const params = new URLSearchParams({ limit: String(limit) });
      if (cursor) params.set("cursor", cursor);
      return request("GET", `${BASE_PATH}/sends/pending?${params.toString()}`);
    },
    reportSendResult(sendId, result) {
      return request("POST", `${BASE_PATH}/sends/${encodeURIComponent(sendId)}/result`, result);
    },
    postEvent(event) {
      return request("POST", `${BASE_PATH}/events`, event);
    },
  };
}
