/** Shared HTTP error shape: { error: code, details? }. Never leaks stack/messages. */

export type ErrorCode =
  | "validation_error"
  | "unauthorized"
  | "forbidden"
  | "not_found"
  | "not_drawn"
  | "already_drawn"
  | "draw_impossible"
  | "event_locked"
  | "invalid_user_name"
  | "login_failed"
  | "auth_not_configured"
  | "invalid_token"
  | "rate_limited"
  | "bad_request"
  | "internal_error"
  | (string & {});

export class HttpError extends Error {
  readonly statusCode: number;
  readonly code: ErrorCode;
  readonly details?: unknown;

  constructor(statusCode: number, code: ErrorCode, details?: unknown) {
    super(code);
    this.name = "HttpError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function httpError(statusCode: number, code: ErrorCode, details?: unknown): HttpError {
  return new HttpError(statusCode, code, details);
}

export function unauthorized(details?: unknown): HttpError {
  return new HttpError(401, "unauthorized", details);
}

export function forbidden(details?: unknown): HttpError {
  return new HttpError(403, "forbidden", details);
}

export function notFound(details?: unknown): HttpError {
  return new HttpError(404, "not_found", details);
}

export function isHttpError(err: unknown): err is HttpError {
  return err instanceof HttpError;
}
