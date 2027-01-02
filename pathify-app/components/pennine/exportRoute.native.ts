import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";
import { gpxForSelection, type Selection } from "./model";
export async function exportRoute(selection: Selection) {
  if (!FileSystem.cacheDirectory || !(await Sharing.isAvailableAsync()))
    throw new Error("Route sharing is not supported on this device.");
  const file =
    FileSystem.cacheDirectory + "pathify-pennine-" + selection + ".gpx";
  await FileSystem.writeAsStringAsync(file, gpxForSelection(selection), {
    encoding: FileSystem.EncodingType.UTF8,
  });
  try {
    await Sharing.shareAsync(file, {
      mimeType: "application/gpx+xml",
      dialogTitle: "Export planning route",
    });
  } finally {
    await FileSystem.deleteAsync(file, { idempotent: true }).catch(() => {});
  }
}
