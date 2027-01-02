import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { SafeAreaProvider, initialWindowMetrics } from "react-native-safe-area-context";
import Index from "@/app/index";

jest.mock("@/components/pennine/PennineMap", () => {
  const { Text } = require("react-native");
  return function MockMap({selection}:{selection:string|number}) { return <Text>Map selection: {selection}</Text>; };
});

function screen() {
  return render(<SafeAreaProvider initialMetrics={initialWindowMetrics ?? {
    frame:{x:0,y:0,width:390,height:844}, insets:{top:0,right:0,bottom:0,left:0},
  }}><Index/></SafeAreaProvider>);
}

describe("map-only home", () => {
  it("opens the entire Pennine Way without authentication",()=>{
    const result=screen();
    expect(result.getByText("Map selection: all")).toBeTruthy();
    expect(result.getByText("Edale to Kirk Yetholm")).toBeTruthy();
  });
  it("selects Bowes Loop from the stage list and resets",()=>{
    const result=screen();
    fireEvent.press(result.getByLabelText("Show or hide trail stages"));
    fireEvent.press(result.getAllByText("Bowes Loop",{exact:true}).at(-1)!);
    expect(result.getByText("Map selection: bowes")).toBeTruthy();
    fireEvent.press(result.getByLabelText("Show full Pennine Way"));
    expect(result.getByText("Map selection: all")).toBeTruthy();
  });
});
