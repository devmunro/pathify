import { combineHistory, historyItem } from "@/utils/hikeHistory";

const entry = historyItem({
  client_hike_id: "client-a", start_time: "2026-12-15T10:00:00Z", title: "   ", terrain_tags: [],
  metrics: {elapsed_time_s: 90, highest_altitude_m: 0, distance_m: 1609.344, elevation_gain_m: 12},
});

it("keeps sea-level altitude and fractional minutes and converts metres once", () => {
  expect(entry).toMatchObject({title: "Recorded hike", duration_minutes: 1.5, highest_altitude_m: 0});
  const feed = combineHistory(null, [{...entry, is_pending: true}]);
  expect(feed.total_miles).toBeCloseTo(1);
  expect(feed.total_elevation).toBe(12);
});

it("replaces a pending activity by its canonical client ID after a lost acknowledgement", () => {
  const feed = {items: [entry], total_hikes: 1, total_miles: 1, total_elevation: 12};
  expect(combineHistory(feed, [{...entry, is_pending: true}])).toEqual(feed);
});
