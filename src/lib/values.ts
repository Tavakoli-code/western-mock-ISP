import { HttpError } from "./http-error";

export const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function toRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

export function optionalString(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }

  return null;
}

export function requiredString(value: unknown, field: string): string {
  const parsed = optionalString(value);

  if (!parsed) {
    throw new HttpError(400, "VALIDATION_ERROR", `${field} is required`, { field });
  }

  return parsed;
}

export function optionalInteger(value: unknown, field: string): number | null {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  const parsed = Number(value);

  if (!Number.isInteger(parsed) || parsed < 0) {
    throw new HttpError(400, "VALIDATION_ERROR", `${field} must be a non-negative integer`, {
      field,
    });
  }

  return parsed;
}

export function requiredPositiveAmount(value: unknown, field: string): string {
  const parsed = requiredString(value, field).replace(/,/g, "");

  if (!/^\d+(\.\d{1,2})?$/.test(parsed) || Number(parsed) <= 0) {
    throw new HttpError(400, "VALIDATION_ERROR", `${field} must be a positive amount`, {
      field,
    });
  }

  return Number(parsed).toFixed(2);
}

export function requiredDate(value: unknown, field: string): Date {
  const raw = requiredString(value, field);
  const parsed = new Date(raw);

  if (Number.isNaN(parsed.getTime())) {
    throw new HttpError(400, "VALIDATION_ERROR", `${field} must be a valid date`, { field });
  }

  return parsed;
}

export function optionalDate(value: unknown): Date | null {
  const raw = optionalString(value);
  if (!raw) return null;

  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}
