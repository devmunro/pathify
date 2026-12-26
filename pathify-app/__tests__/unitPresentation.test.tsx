import React from "react";
import { render } from "@testing-library/react-native";

import { ActivityStats } from "@/components/activity/ActivityStats";
import { UnitPreferencesContext } from "@/context/UnitPreferencesContext";
import type { UnitSystem } from "@/types/domain";
import { createUnitFormatter } from "@/utils/unitFormatting";

function renderStats(unitSystem: UnitSystem) {
  const locale = "en-GB";
  const formatter = createUnitFormatter({ unitSystem, locale });
  return render(
    <UnitPreferencesContext.Provider value={{
      ownerId: "owner-1",
      unitSystem,
      locale,
      formatter,
      setUnitSystem: async () => undefined,
    }}>
      <ActivityStats stats={{
        total_hikes: 2,
        // This legacy API field is genuinely miles, despite its historical UI label.
        total_miles: 10,
        total_elevation: 304.8,
      }} />
    </UnitPreferencesContext.Provider>
  );
}

describe("owner-scoped activity presentation", () => {
  it("converts the legacy miles total to metric without changing the source value", () => {
    const screen = renderStats("metric");

    expect(screen.getByText("16.1")).toBeTruthy();
    expect(screen.getByText("KILOMETRES")).toBeTruthy();
    expect(screen.getByText("305")).toBeTruthy();
    expect(screen.getByText("ELEVATION (M)")).toBeTruthy();
  });

  it("keeps the same canonical total in imperial presentation", () => {
    const screen = renderStats("imperial");

    expect(screen.getByText("10.0")).toBeTruthy();
    expect(screen.getByText("MILES")).toBeTruthy();
    expect(screen.getByText("1,000")).toBeTruthy();
    expect(screen.getByText("ELEVATION (FT)")).toBeTruthy();
  });
});
