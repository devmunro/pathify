import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, PathifyError } from "@/utils/api";
import { clearStoredSession, readStoredSession } from "@/utils/authStorage";
import type { StoredUser } from "@/types/domain";
import { logger } from "@/utils/logger";

type AuthContextValue = {
  isHydrating: boolean;
  isAuthenticated: boolean;
  user: StoredUser | null;
  refreshSession: () => Promise<void>;
  completeLogin: () => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isHydrating, setIsHydrating] = useState(true);
  const [user, setUser] = useState<StoredUser | null>(null);

  const refreshSession = useCallback(async () => {
    const session = await readStoredSession();
    setUser(session.user);
  }, []);

  const completeLogin = useCallback(async () => {
    await refreshSession();
  }, [refreshSession]);

  const logout = useCallback(async () => {
    await clearStoredSession();
    setUser(null);
  }, []);

  useEffect(() => {
    let isMounted = true;

    const hydrate = async () => {
      try {
        const session = await readStoredSession();
        if (!session.token || !session.user) {
          if (isMounted) {
            setUser(null);
          }
          return;
        }

        if (isMounted) {
          setUser(session.user);
        }

        try {
          const validatedUser = await api.auth.validateSession();
          if (isMounted) {
            setUser(validatedUser);
          }
        } catch (error) {
          if (
            error instanceof PathifyError &&
            (error.type === "AUTH" || error.status === 401 || error.status === 403)
          ) {
            await clearStoredSession();
            if (isMounted) {
              setUser(null);
            }
            return;
          }
          logger.warn("Session validation was skipped after a non-auth failure", error);
        }
      } finally {
        if (isMounted) {
          setIsHydrating(false);
        }
      }
    };

    void hydrate();

    return () => {
      isMounted = false;
    };
  }, []);

  const value = useMemo(
    () => ({
      isHydrating,
      isAuthenticated: Boolean(user),
      user,
      refreshSession,
      completeLogin,
      logout,
    }),
    [completeLogin, isHydrating, logout, refreshSession, user]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
