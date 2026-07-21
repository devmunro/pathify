export type RecorderCenterResult =
  | "centered"
  | "permission_denied"
  | "services_unavailable"
  | "position_unavailable";

export type RecorderPreflightGpsFailure = "permission_denied" | "unavailable";

/** Maps a failed map-location preflight into the canonical recorder GPS projection. */
export function recorderGpsFailureForCenterResult(
  result: RecorderCenterResult
): RecorderPreflightGpsFailure | null {
  switch (result) {
    case "centered":
      return null;
    case "permission_denied":
      return "permission_denied";
    case "services_unavailable":
    case "position_unavailable":
      return "unavailable";
  }
}
