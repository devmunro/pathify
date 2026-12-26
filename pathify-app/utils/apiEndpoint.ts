const FORBIDDEN_ENDPOINT_CHARACTER = /[\\?#\u0000-\u001f\u007f\s]/u;
const FORBIDDEN_DECODED_CHARACTER = /[\\/?#\u0000-\u001f\u007f\s]/u;

/**
 * Accepts only an API-relative path. Query/fragment text, scheme-relative URLs,
 * path traversal, encoded separators, controls, and malformed escapes are
 * rejected before a command can cross the durable outbox boundary.
 */
export function isSafeApiRelativeEndpoint(value: unknown): value is string {
  if (
    typeof value !== "string"
    || value.length < 2
    || value.length > 2048
    || value.trim() !== value
    || !value.startsWith("/")
    || value.startsWith("//")
    || FORBIDDEN_ENDPOINT_CHARACTER.test(value)
  ) {
    return false;
  }

  const segments = value.slice(1).split("/");
  if (segments.some((segment) => segment.length === 0)) return false;
  return segments.every((segment) => {
    let decoded: string;
    try {
      decoded = decodeURIComponent(segment);
    } catch {
      return false;
    }
    return decoded.length > 0
      && decoded !== "."
      && decoded !== ".."
      && !FORBIDDEN_DECODED_CHARACTER.test(decoded);
  });
}

export function assertSafeApiRelativeEndpoint(value: unknown): asserts value is string {
  if (!isSafeApiRelativeEndpoint(value)) {
    throw new Error("A safe API-relative endpoint path is required.");
  }
}
