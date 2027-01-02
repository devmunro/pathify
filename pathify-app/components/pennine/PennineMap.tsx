import MapUnavailable from "./MapUnavailable";
import type { PennineMapProps } from "./types";
export default function PennineMap(_props: PennineMapProps) {
  return <MapUnavailable message="Mapbox is not available on this platform." />;
}
