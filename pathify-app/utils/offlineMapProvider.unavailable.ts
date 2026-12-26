import {
  OfflineMapProviderUnavailableError,
  type OfflineMapProvider,
  type OfflineMapProviderOperation,
} from "./offlineMapProvider.shared";

function unavailable(operation: OfflineMapProviderOperation): Promise<never> {
  return Promise.reject(new OfflineMapProviderUnavailableError(operation));
}

export function createUnavailableOfflineMapProvider(): OfflineMapProvider {
  return {
    provider: "unavailable",
    available: false,
    create: () => unavailable("create"),
    subscribe: () => unavailable("subscribe"),
    list: () => unavailable("list"),
    status: () => unavailable("status"),
    delete: () => unavailable("delete"),
    pause: () => unavailable("pause"),
    resume: () => unavailable("resume"),
  };
}
