import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, PathifyError } from "@/utils/api";
import { persistUserForOwner, readStoredSession } from "@/utils/authStorage";
import type { StoredUser, UnitSystem } from "@/types/domain";
import { logger } from "@/utils/logger";
import { terminateStoredAccountSession } from "@/utils/accountLogout";

type AuthContextValue = {
  isHydrating: boolean;
  isAuthenticated: boolean;
  user: StoredUser | null;
  refreshSession: () => Promise<void>;
  completeLogin: () => Promise<void>;
  updateUnitSystem: (unitSystem: UnitSystem) => Promise<void>;
  logout: () => Promise<void>;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [isHydrating, setIsHydrating] = useState(true);
  const [user, setUser] = useState<StoredUser | null>(null);
  const activeUserRef = useRef<StoredUser | null>(null);
  activeUserRef.current = user;

  const refreshSession = useCallback(async () => {
    const session = await readStoredSession();
    setUser(session.user);
  }, []);

  const completeLogin = useCallback(async () => {
    await refreshSession();
  }, [refreshSession]);

  const updateUnitSystem = useCallback(async (unitSystem: UnitSystem) => {
    const expectedOwnerId = activeUserRef.current?.id;
    if (!expectedOwnerId) {
      throw new PathifyError("Sign in again before changing unit preferences.", 401, "AUTH");
    }

    const updatedUser = await api.users.updateUnits(unitSystem, expectedOwnerId);
    if (
      updatedUser.id !== expectedOwnerId
      || activeUserRef.current?.id !== expectedOwnerId
    ) {
      throw new PathifyError(
        "The authenticated account changed while the preference was being saved.",
        409,
        "ACCOUNT_CHANGED"
      );
    }

    await persistUserForOwner(updatedUser, expectedOwnerId);
    if (activeUserRef.current?.id !== expectedOwnerId) {
      throw new PathifyError(
        "The authenticated account changed while the preference was being saved.",
        409,
        "ACCOUNT_CHANGED"
      );
    }
    setUser(updatedUser);
  }, []);

  const logout = useCallback(async () => {
    await terminateStoredAccountSession(user?.id);
    setUser(null);
  }, [user?.id]);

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
            await terminateStoredAccountSession(session.user.id);
            if (isMounted) {
              setUser(null);
            }
            return;
          }
          logger.warn("Session validation was skipped after a non-auth failure", error);
        }
      } catch (error) {
        logger.error("Stored session could not be hydrated or terminated safely", error);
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
      updateUnitSystem,
      logout,
    }),
    [completeLogin, isHydrating, logout, refreshSession, updateUnitSystem, user]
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
