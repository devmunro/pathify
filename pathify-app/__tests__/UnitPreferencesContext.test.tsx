import React from "react";
import { Pressable, Text } from "react-native";
import { fireEvent, render, waitFor } from "@testing-library/react-native";

import {
  UnitPreferencesProvider,
  useUnitPreferences,
} from "@/context/UnitPreferencesContext";
import type { StoredUser, UnitSystem } from "@/types/domain";

const mockUpdateUnitSystem = jest.fn<Promise<void>, [UnitSystem]>();
let mockAuthValue: {
  user: StoredUser | null;
  updateUnitSystem: (unitSystem: UnitSystem) => Promise<void>;
} = {
  user: null,
  updateUnitSystem: mockUpdateUnitSystem,
};

jest.mock("@/context/AuthContext", () => ({
  useAuth: () => mockAuthValue,
}));

function Probe() {
  const preference = useUnitPreferences();
  return (
    <>
      <Text testID="owner">{preference.ownerId ?? "signed-out"}</Text>
      <Text testID="units">{preference.unitSystem}</Text>
      <Text testID="distance">{preference.formatter.distanceMeters(1_609.344).text}</Text>
      <Pressable
        accessibilityLabel="Choose imperial"
        onPress={() => {
          void preference.setUnitSystem("imperial");
        }}
      />
    </>
  );
}

describe("UnitPreferencesProvider", () => {
  beforeEach(() => {
    mockUpdateUnitSystem.mockReset().mockResolvedValue(undefined);
    mockAuthValue = {
      user: {
        id: "owner-a",
        email: "a@example.com",
        units: "imperial",
      },
      updateUnitSystem: mockUpdateUnitSystem,
    };
  });

  it("derives the preference directly from the current owner with no cross-account carryover", () => {
    const screen = render(
      <UnitPreferencesProvider><Probe /></UnitPreferencesProvider>
    );
    expect(screen.getByTestId("owner").props.children).toBe("owner-a");
    expect(screen.getByTestId("units").props.children).toBe("imperial");
    expect(screen.getByTestId("distance").props.children).toBe("1 mi");

    mockAuthValue = {
      user: {
        id: "owner-b",
        email: "b@example.com",
      },
      updateUnitSystem: mockUpdateUnitSystem,
    };
    screen.rerender(<UnitPreferencesProvider><Probe /></UnitPreferencesProvider>);

    expect(screen.getByTestId("owner").props.children).toBe("owner-b");
    expect(screen.getByTestId("units").props.children).toBe("metric");
    expect(screen.getByTestId("distance").props.children).toBe("1.61 km");
  });

  it("delegates preference writes to the authenticated owner boundary", async () => {
    const screen = render(
      <UnitPreferencesProvider><Probe /></UnitPreferencesProvider>
    );

    fireEvent.press(screen.getByLabelText("Choose imperial"));

    await waitFor(() => {
      expect(mockUpdateUnitSystem).toHaveBeenCalledWith("imperial");
    });
  });
});
