import { gpxForSelection, type Selection } from "./model";
export async function exportRoute(selection: Selection) {
  const blob = new Blob([gpxForSelection(selection)], {
    type: "application/gpx+xml",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "pathify-pennine-" + selection + ".gpx";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
