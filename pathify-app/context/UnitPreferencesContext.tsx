import React, { createContext, useCallback, useContext, useMemo } from "react";

import { useAuth } from "@/context/AuthContext";
import type { UnitSystem } from "@/types/domain";
import {
  createUnitFormatter,
  normalizeUnitSystem,
  resolvePresentationLocale,
  type UnitFormatter,
} from "@/utils/unitFormatting";

type UnitPreferencesContextValue = {
  ownerId: string | null;
  unitSystem: UnitSystem;
  locale: string;
  formatter: UnitFormatter;
  setUnitSystem: (unitSystem: UnitSystem) => Promise<void>;
};

const defaultLocale = resolvePresentationLocale();
const defaultFormatter = createUnitFormatter({
  unitSystem: "metric",
  locale: defaultLocale,
});

const signedOutPreference: UnitPreferencesContextValue = {
  ownerId: null,
  unitSystem: "metric",
  locale: defaultLocale,
  formatter: defaultFormatter,
  setUnitSystem: async () => {
    throw new Error("Sign in again before changing unit preferences.");
  },
};

export const UnitPreferencesContext = createContext<UnitPreferencesContextValue>(
  signedOutPreference
);

export function UnitPreferencesProvider({ children }: { children: React.ReactNode }) {
  const { user, updateUnitSystem } = useAuth();
  const ownerId = user?.id ?? null;
  const unitSystem = normalizeUnitSystem(user?.units);
  const locale = resolvePresentationLocale();
  const formatter = useMemo(
    () => createUnitFormatter({ unitSystem, locale }),
    [locale, unitSystem]
  );
  const setUnitSystem = useCallback(async (nextUnitSystem: UnitSystem) => {
    if (!ownerId) {
      throw new Error("Sign in again before changing unit preferences.");
    }
    await updateUnitSystem(nextUnitSystem);
  }, [ownerId, updateUnitSystem]);

  const value = useMemo<UnitPreferencesContextValue>(() => ({
    ownerId,
    unitSystem,
    locale,
    formatter,
    setUnitSystem,
  }), [formatter, locale, ownerId, setUnitSystem, unitSystem]);

  return (
    <UnitPreferencesContext.Provider value={value}>
      {children}
    </UnitPreferencesContext.Provider>
  );
}

export function useUnitPreferences() {
  return useContext(UnitPreferencesContext);
}

export function useUnitFormatter() {
  return useUnitPreferences().formatter;
}
