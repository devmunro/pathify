import React from "react";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import {
  SafeAreaProvider,
  initialWindowMetrics,
} from "react-native-safe-area-context";
import Index from "@/app/index";
import AsyncStorage from "@react-native-async-storage/async-storage";

jest.mock("@/components/pennine/PennineMap", () => {
  const { Text } = require("react-native");
  return function MockMap({ selection }: { selection: string | number }) {
    return <Text>Map selection: {selection}</Text>;
  };
});
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ useRouter: () => ({ push: mockPush }) }));
jest.mock("@/context/AuthContext", () => ({
  useAuth: () => ({
    user: null,
    isAuthenticated: false,
    isHydrating: false,
    logout: jest.fn(),
  }),
}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

function screen() {
  return render(
    <SafeAreaProvider
      initialMetrics={
        initialWindowMetrics ?? {
          frame: { x: 0, y: 0, width: 390, height: 844 },
          insets: { top: 0, right: 0, bottom: 0, left: 0 },
        }
      }
    >
      <Index />
    </SafeAreaProvider>,
  );
}

describe("map-only home", () => {
  it("opens the entire Pennine Way with optional account access", async () => {
    const result = screen();
    expect(result.getByText("Map selection: all")).toBeTruthy();
    expect(result.getByText("Edale to Kirk Yetholm")).toBeTruthy();
    fireEvent.press(result.getByLabelText("Sign in"));
    expect(mockPush).toHaveBeenCalledWith("/auth/signin");
    await waitFor(() => expect(AsyncStorage.getItem).toHaveBeenCalled());
  });
  it("selects Bowes Loop from the stage list and resets", async () => {
    const result = screen();
    fireEvent.press(result.getByLabelText("Show or hide trail stages"));
    fireEvent.press(result.getByLabelText("Bowes Loop"));
    expect(result.getByText("Map selection: bowes")).toBeTruthy();
    await waitFor(() => expect(result.getByText("Mark complete")).toBeTruthy());
    fireEvent.press(result.getByLabelText("Show full Pennine Way"));
    expect(result.getByText("Map selection: all")).toBeTruthy();
  });
  it("finds a stage by search and saves completion locally", async () => {
    const result = screen();
    await waitFor(() =>
      expect(AsyncStorage.getItem).toHaveBeenCalledWith(
        expect.stringContaining("progress"),
      ),
    );
    fireEvent.press(result.getByLabelText("Show or hide trail stages"));
    fireEvent.changeText(result.getByLabelText("Search stages"), "High Force");
    fireEvent.press(result.getByLabelText(/Middleton-in-Teesdale to Dufton/));
    expect(result.getByText("Map selection: 10")).toBeTruthy();
    fireEvent.press(result.getByText("Mark complete"));
    expect(result.getByText("Completed")).toBeTruthy();
    await waitFor(() =>
      expect(AsyncStorage.setItem).toHaveBeenCalledWith(
        expect.stringContaining("progress"),
        expect.stringContaining('"completed":[10]'),
      ),
    );
  });
});
