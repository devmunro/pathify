import { checkBackendReachability } from "./reachability";
import { syncManager } from "./syncManager";
import { logger } from "./logger";

export const refreshAppState = async () => {
  const isReachable = await checkBackendReachability(true);
  if (!isReachable) {
    return { isReachable: false, synced: false };
  }

  try {
    const result = await syncManager.processQueue();
    return {
      isReachable: true,
      synced: Boolean(result && result.synced > 0),
    };
  } catch (error) {
    logger.warn("App-wide refresh could not process the sync queue", error);
    return { isReachable: true, synced: false };
  }
};
