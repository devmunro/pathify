import * as Crypto from "expo-crypto";
import { APP_LIMITS } from "@/constants/appLimits";
import type { OfflineCorridorBounds } from "@/utils/offlineCorridor";
import { validateOfflineCorridorBounds } from "@/utils/offlineCorridor";

export const OFFLINE_MAP_PROVIDER_PACK_NAME_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

export type OfflineMapProviderKind = "mapbox_native" | "unavailable";
export type OfflineMapProviderPackState = "inactive" | "active" | "complete" | "unknown";
export type OfflineMapProviderOperation =
  | "create"
  | "subscribe"
  | "list"
  | "status"
  | "delete"
  | "pause"
  | "resume";

export type OfflineMapProviderProgress = {
  providerPackName: string;
  state: OfflineMapProviderPackState;
  percentage: number;
  completedResourceSizeBytes: number;
  completedTileSizeBytes: number;
  completedTileCount: number;
  completedResourceCount: number;
  requiredResourceCount: number;
};

export type OfflineMapProviderPack = {
  providerPackName: string;
  progress: OfflineMapProviderProgress;
};

export type CreateOfflineMapProviderPackInput = {
  providerPackName: string;
  bounds: OfflineCorridorBounds;
  minZoom: number;
  maxZoom: number;
};

export type OfflineMapProviderEventHandlers = {
  onProgress: (progress: OfflineMapProviderProgress) => void;
  onError: (error: OfflineMapProviderError) => void;
};

export type OfflineMapProvider = {
  readonly provider: OfflineMapProviderKind;
  readonly available: boolean;
  create: (
    input: CreateOfflineMapProviderPackInput,
    handlers: OfflineMapProviderEventHandlers
  ) => Promise<void>;
  subscribe: (
    providerPackName: string,
    handlers: OfflineMapProviderEventHandlers
  ) => Promise<() => void>;
  list: () => Promise<readonly OfflineMapProviderPack[]>;
  status: (providerPackName: string) => Promise<OfflineMapProviderProgress>;
  delete: (providerPackName: string) => Promise<void>;
  pause: (providerPackName: string) => Promise<void>;
  resume: (providerPackName: string) => Promise<void>;
};

export type OfflineMapProviderErrorCode =
  | "provider_unavailable"
  | "invalid_request"
  | "pack_not_found"
  | "pack_already_exists"
  | "invalid_provider_response"
  | "provider_operation_failed";

export class OfflineMapProviderError extends Error {
  readonly code: OfflineMapProviderErrorCode;
  readonly operation: OfflineMapProviderOperation;
  readonly providerPackName: string | null;
  readonly cause: unknown;

  constructor(
    code: OfflineMapProviderErrorCode,
    operation: OfflineMapProviderOperation,
    message: string,
    providerPackName: string | null = null,
    cause?: unknown
  ) {
    super(message);
    this.name = "OfflineMapProviderError";
    this.code = code;
    this.operation = operation;
    this.providerPackName = providerPackName;
    this.cause = cause;
  }
}

export class OfflineMapProviderUnavailableError extends OfflineMapProviderError {
  constructor(operation: OfflineMapProviderOperation) {
    super(
      "provider_unavailable",
      operation,
      "Offline maps are unavailable on this platform."
    );
    this.name = "OfflineMapProviderUnavailableError";
  }
}

export class InvalidOfflineMapProviderRequestError extends OfflineMapProviderError {
  constructor(operation: OfflineMapProviderOperation, message: string, providerPackName: string | null = null) {
    super("invalid_request", operation, message, providerPackName);
    this.name = "InvalidOfflineMapProviderRequestError";
  }
}

export class OfflineMapPackNotFoundError extends OfflineMapProviderError {
  constructor(operation: OfflineMapProviderOperation, providerPackName: string) {
    super("pack_not_found", operation, "The native offline map pack does not exist.", providerPackName);
    this.name = "OfflineMapPackNotFoundError";
  }
}

export class OfflineMapPackAlreadyExistsError extends OfflineMapProviderError {
  constructor(providerPackName: string) {
    super("pack_already_exists", "create", "The native offline map pack already exists.", providerPackName);
    this.name = "OfflineMapPackAlreadyExistsError";
  }
}

export class InvalidOfflineMapProviderResponseError extends OfflineMapProviderError {
  constructor(
    operation: OfflineMapProviderOperation,
    providerPackName: string | null,
    message: string
  ) {
    super("invalid_provider_response", operation, message, providerPackName);
    this.name = "InvalidOfflineMapProviderResponseError";
  }
}

export class OfflineMapProviderOperationError extends OfflineMapProviderError {
  constructor(
    operation: OfflineMapProviderOperation,
    providerPackName: string | null,
    cause: unknown
  ) {
    super(
      "provider_operation_failed",
      operation,
      `The native offline map ${operation} operation failed.`,
      providerPackName,
      cause
    );
    this.name = "OfflineMapProviderOperationError";
  }
}

export function isOpaqueOfflineMapProviderPackName(value: unknown): value is string {
  return typeof value === "string" && OFFLINE_MAP_PROVIDER_PACK_NAME_PATTERN.test(value);
}

export function createOpaqueOfflineMapProviderPackName(): string {
  const generatedName = Crypto.randomUUID();
  const providerPackName = typeof generatedName === "string" ? generatedName.toLowerCase() : "";
  if (!isOpaqueOfflineMapProviderPackName(providerPackName)) {
    throw new InvalidOfflineMapProviderRequestError(
      "create",
      "Secure UUID generation returned an invalid offline map pack name."
    );
  }
  return providerPackName;
}

export function assertOfflineMapProviderPackName(
  providerPackName: unknown,
  operation: OfflineMapProviderOperation
): asserts providerPackName is string {
  if (!isOpaqueOfflineMapProviderPackName(providerPackName)) {
    throw new InvalidOfflineMapProviderRequestError(
      operation,
      "Offline map provider pack names must be opaque version-4 UUIDs."
    );
  }
}

export function assertOfflineMapProviderCreateInput(
  input: CreateOfflineMapProviderPackInput
): void {
  if (!input || typeof input !== "object") {
    throw new InvalidOfflineMapProviderRequestError("create", "Offline map pack input is missing.");
  }
  assertOfflineMapProviderPackName(input.providerPackName, "create");
  if (
    input.minZoom !== APP_LIMITS.offlineMaps.minZoom
    || input.maxZoom !== APP_LIMITS.offlineMaps.maxZoom
  ) {
    throw new InvalidOfflineMapProviderRequestError(
      "create",
      `Offline map packs must use zoom ${APP_LIMITS.offlineMaps.minZoom}–${APP_LIMITS.offlineMaps.maxZoom}.`,
      input.providerPackName
    );
  }
  const boundsValidation = validateOfflineCorridorBounds(input.bounds);
  if (!boundsValidation.valid) {
    throw new InvalidOfflineMapProviderRequestError(
      "create",
      boundsValidation.message,
      input.providerPackName
    );
  }
}

export function assertOfflineMapProviderHandlers(
  handlers: OfflineMapProviderEventHandlers,
  operation: "create" | "subscribe",
  providerPackName: string
): void {
  if (
    !handlers
    || typeof handlers.onProgress !== "function"
    || typeof handlers.onError !== "function"
  ) {
    throw new InvalidOfflineMapProviderRequestError(
      operation,
      "Offline map progress and error handlers are required.",
      providerPackName
    );
  }
}
