import { Base44Error } from "./errors.js";

const REQUEST_TIMEOUT_MS = 10_000;

// Thin client for the Base44 worker API. Every request carries the worker bearer token.
// The response body is never included in errors, so nothing sensitive reaches the logs.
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
    fetchPendingSends(limit) {
      return request("GET", `/api/worker/sends/pending?limit=${encodeURIComponent(limit)}`);
    },
    reportSendResult(sendId, result) {
      return request("POST", `/api/worker/sends/${encodeURIComponent(sendId)}/result`, result);
    },
    postEvent(event) {
      return request("POST", "/api/worker/events", event);
    },
  };
}
