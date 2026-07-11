import type { LogDetails, LogLevel } from "@/types/app";

const isDevLoggingEnabled = __DEV__ && process.env.NODE_ENV !== "test";
const REDACTED = "[REDACTED]";
const sensitiveKeyPattern = /authorization|capability|email|location|coordinate|latitude|longitude|(?:^|[_-])(lat|lng)(?:$|[_-])|token|url|uri|path|route|share[_-]?id|endpoint/i;
const urlPattern = /https?:\/\/\S+/gi;
const emailPattern = /\b[^\s@]+@[^\s@]+\.[^\s@]+\b/g;
const coordinatePattern = /\b-?\d{1,3}\.\d+\s*,\s*-?\d{1,3}\.\d+\b/g;
const bearerTokenPattern = /\bBearer\s+\S+/gi;
const capabilityPathPattern = /(\/live\/)[^/\s?&]+/gi;

function isCoordinateArray(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  if ((value.length === 2 || value.length === 3) && value.every((item) => typeof item === "number")) return true;
  return value.length > 0 && value.every(isCoordinateArray);
}

function redactLogValue(value: unknown): unknown {
  if (value instanceof Error) {
    return REDACTED;
  }

  if (isCoordinateArray(value)) {
    return REDACTED;
  }

  if (Array.isArray(value)) {
    return value.map(redactLogValue);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [
        key,
        sensitiveKeyPattern.test(key) ? REDACTED : redactLogValue(item),
      ])
    );
  }

  if (typeof value === "string") {
    return value
      .replace(urlPattern, REDACTED)
      .replace(emailPattern, REDACTED)
      .replace(coordinatePattern, REDACTED)
      .replace(capabilityPathPattern, `$1${REDACTED}`)
      .replace(bearerTokenPattern, REDACTED);
  }

  return value;
}

function write(level: LogLevel, message: string, ...details: LogDetails) {
  if (!isDevLoggingEnabled) {
    return;
  }

  const prefix = `[Pathify:${level.toUpperCase()}] ${redactLogValue(message)}`;
  const redactedDetails = details.map(redactLogValue);

  if (level === "debug") {
    console.log(prefix, ...redactedDetails);
    return;
  }

  if (level === "info") {
    console.info(prefix, ...redactedDetails);
    return;
  }

  if (level === "warn") {
    console.warn(prefix, ...redactedDetails);
    return;
  }

  console.error(prefix, ...redactedDetails);
}

export const logger = {
  debug(message: string, ...details: LogDetails) {
    write("debug", message, ...details);
  },
  info(message: string, ...details: LogDetails) {
    write("info", message, ...details);
  },
  warn(message: string, ...details: LogDetails) {
    write("warn", message, ...details);
  },
  error(message: string, ...details: LogDetails) {
    write("error", message, ...details);
  },
};
