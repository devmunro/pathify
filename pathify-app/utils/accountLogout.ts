import { backgroundLocation } from "@/platform/location/backgroundLocation";
import type { BackgroundLocationAdapter } from "@/platform/location/backgroundLocation";
import {
  clearStoredSessionAfter,
} from "@/utils/authStorage";
import { assertValidAccountId } from "@/utils/accountNamespace";

type LogoutLocationController = Pick<
  BackgroundLocationAdapter,
  "isBackgroundUpdatesRunning" | "stopBackgroundUpdates"
>;

export type AccountLogoutFailureStage = "query_location_task" | "stop_location_task";

export class AccountLogoutPrivacyError extends Error {
  constructor(
    readonly stage: AccountLogoutFailureStage,
    readonly cause: unknown
  ) {
    super(
      stage === "query_location_task"
        ? "Pathify could not verify that background location tracking is stopped."
        : "Pathify could not stop background location tracking before logout."
    );
    this.name = "AccountLogoutPrivacyError";
  }
}

/**
 * Location shutdown is a privacy precondition for clearing the account token.
 * If native shutdown cannot be proven, logout fails visibly and can be retried.
 */
export async function stopBackgroundTrackingForLogout(
  location: LogoutLocationController = backgroundLocation
): Promise<void> {
  let running: boolean;
  try {
    running = await location.isBackgroundUpdatesRunning();
  } catch (error) {
    throw new AccountLogoutPrivacyError("query_location_task", error);
  }
  if (!running) return;

  try {
    await location.stopBackgroundUpdates();
    if (await location.isBackgroundUpdatesRunning()) {
      throw new Error("The background location task remained active after stop completed.");
    }
  } catch (error) {
    throw new AccountLogoutPrivacyError("stop_location_task", error);
  }
}

/** Stops sensitive native work, then clears only the captured owner's session/cache. */
export async function terminateStoredAccountSession(
  expectedOwnerId?: string,
  location: LogoutLocationController = backgroundLocation
): Promise<void> {
  const validatedExpectedOwnerId = expectedOwnerId === undefined
    ? undefined
    : assertValidAccountId(expectedOwnerId);
  await clearStoredSessionAfter(
    validatedExpectedOwnerId,
    () => stopBackgroundTrackingForLogout(location)
  );
}
