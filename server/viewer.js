const find = selector => document.querySelector(selector);
const panel = find("section");
const button = find("button");
const position = find("#position");
const statusLine = find("#status");
const feedback = find("#feedback");
const endpoint = "/hike/live/" + location.pathname.split("/")[2];
const options = { credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" };
let timer;
let version = 0;
let cheers = 0;

function unavailable() {
  version++;
  clearTimeout(timer);
  panel.hidden = true;
  position.removeAttribute("href");
  statusLine.textContent = "This hike is no longer available.";
}

async function refresh() {
  const request = ++version;
  clearTimeout(timer);
  try {
    const response = await fetch(endpoint, { ...options, signal: AbortSignal.timeout(12000) });
    if (request !== version) return;
    if ([401, 403, 404, 410].includes(response.status)) return unavailable();
    if (!response.ok) throw new Error();
    const hike = await response.json();
    if (request !== version) return;
    find("h1").textContent = hike.title;
    find("#distance").textContent = hike.distance_km.toFixed(2) + " km";
    find("#climb").textContent = Math.round(hike.elevation_gain_m) + " m";
    cheers = Math.max(cheers, hike.cheer_count);
    find("#count").textContent = cheers;
    panel.hidden = false;
    button.hidden = !hike.is_live;
    position.hidden = true;
    position.removeAttribute("href");
    if (!hike.is_live) {
      statusLine.textContent = "Hike complete · Location hidden";
      feedback.textContent = "";
      return;
    }
    const fix = hike.path.at(-1);
    statusLine.textContent = "Waiting for GPS";
    if (Number.isFinite(fix?.lat) && Number.isFinite(fix.lng)) {
      position.href = "https://www.openstreetmap.org/?mlat=" + fix.lat + "&mlon=" + fix.lng;
      position.hidden = false;
      statusLine.textContent = "Last GPS update · " + (Date.parse(fix.timestamp)
        ? new Date(fix.timestamp).toLocaleString() : "Time unknown");
    }
  } catch {
    statusLine.textContent = "Updates interrupted. Retrying…";
    button.hidden = true;
    position.hidden = true;
  }
  if (request === version) timer = setTimeout(refresh, 10000);
}

button.onclick = async () => {
  button.disabled = true;
  try {
    const response = await fetch(endpoint + "/cheer", {
      ...options, method: "POST", signal: AbortSignal.timeout(12000),
    });
    if ([404, 410].includes(response.status)) return refresh();
    if (response.status === 429) {
      feedback.textContent = "Give it a moment before cheering again.";
      return;
    }
    if (!response.ok) throw new Error();
    cheers = Math.max(cheers, (await response.json()).cheer_count);
    find("#count").textContent = cheers;
    feedback.textContent = "Cheer sent!";
  } catch {
    feedback.textContent = "Couldn’t confirm the cheer. Check your connection.";
  } finally {
    button.disabled = false;
  }
};
document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    version++;
    clearTimeout(timer);
  } else refresh();
});
refresh();
