/**
 * Rewrites third-party native callbacks into app routes Expo Router understands.
 * This keeps the Google OAuth redirect URI stable while avoiding an unmatched route.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }) {
  if (!path) {
    return path;
  }

  try {
    const normalized = path.includes("://")
      ? new URL(path)
      : new URL(path, "pathify://app");

    const pathname = normalized.pathname || "/";

    if (pathname === "/oauthredirect" || normalized.href.includes(":/oauthredirect")) {
      const query = normalized.search || "";
      return `/auth/signin${query}`;
    }

    if (pathname.startsWith("/live/")) {
      return pathname;
    }

    if (normalized.hostname === "live" && pathname) {
      return `/live${pathname}`;
    }

    return path;
  } catch {
    if (path.includes("oauthredirect")) {
      const queryIndex = path.indexOf("?");
      const query = queryIndex >= 0 ? path.slice(queryIndex) : "";
      return `/auth/signin${query}`;
    }

    if (path.includes("/live/")) {
      const liveIndex = path.indexOf("/live/");
      return path.slice(liveIndex);
    }

    return path;
  }
}
