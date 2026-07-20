// Centralised timezone handling for the dashboard's "today" / daily
// aggregation logic. Everything here is anchored to Africa/Cairo so
// that "today" always means "today in Cairo", regardless of what
// timezone the Node process or the OS happens to be running in.

export const CAIRO_TIMEZONE = "Africa/Cairo";

// Returns the current UTC offset for Cairo at the given instant, as a
// string like "+02:00". Computed dynamically (not hardcoded) so this
// stays correct even if Egypt's DST rules change again in the future.
function getCairoOffset(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CAIRO_TIMEZONE,
    timeZoneName: "longOffset",
  }).formatToParts(date);

  const tzPart =
    parts.find((p) => p.type === "timeZoneName")?.value || "GMT+00:00";
  return tzPart.replace("GMT", "") || "+00:00";
}

// Returns { year, month, day } as zero-padded strings, representing
// the given instant's calendar date in Cairo — not the server's local
// timezone and not UTC.
function cairoDateParts(date) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: CAIRO_TIMEZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);

  const get = (type) => parts.find((p) => p.type === type).value;
  return { year: get("year"), month: get("month"), day: get("day") };
}

// The Date instance corresponding to 00:00:00 *Cairo time* on the day
// that `date` falls on in Cairo. Replaces the old `d.setHours(0,0,0,0)`
// approach, which zeroed the hours in the server's local timezone —
// fine if the server happens to run in Cairo time, wrong otherwise
// (e.g. a UTC-based container/host).
export function startOfDayCairo(date = new Date()) {
  const { year, month, day } = cairoDateParts(date);
  return new Date(`${year}-${month}-${day}T00:00:00${getCairoOffset(date)}`);
}

// "YYYY-MM-DD" for the given instant's Cairo calendar date. Use this
// instead of `date.toISOString().slice(0, 10)` when building chart
// buckets — toISOString() is always UTC and can land a Cairo-evening
// timestamp on the wrong day.
export function cairoDateString(date) {
  const { year, month, day } = cairoDateParts(date);
  return `${year}-${month}-${day}`;
}
