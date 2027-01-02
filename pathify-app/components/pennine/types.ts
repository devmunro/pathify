import type { MapStyle, Selection } from "./model";
export type PennineMapProps = {
  selection: Selection;
  mapStyle: MapStyle;
  terrain: boolean;
  focusVersion: number;
  token: string;
  showWaypoints: boolean;
  onSelectStage: (id: number | "bowes") => void;
  onMapStatus: (status: "loading" | "ready" | "preview" | "error") => void;
};
