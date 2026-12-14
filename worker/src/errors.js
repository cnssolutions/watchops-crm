// Thrown when the worker's configuration is missing or invalid.
export class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

// Thrown by a provider when a send failed and may succeed later (rate limit, timeout, 5xx).
export class TransientSendError extends Error {
  constructor(message) {
    super(message);
    this.name = "TransientSendError";
  }
}

// Thrown by a provider when a send failed and must not be retried (invalid address, rejected content).
export class PermanentSendError extends Error {
  constructor(message) {
    super(message);
    this.name = "PermanentSendError";
  }
}

// Thrown when a call to the Base44 API fails. The message never includes the response body.
export class Base44Error extends Error {
  constructor(status, path) {
    super(`Base44 API returned ${status} for ${path}`);
    this.name = "Base44Error";
    this.status = status;
  }
}
