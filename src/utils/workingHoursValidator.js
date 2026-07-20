export const DAYS_OF_WEEK = [
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
  "Sunday",
];

// 24-hour "HH:mm" format, e.g. "09:00", "23:30"
export const TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

/**
 * Validates a full workingHours array as submitted from the dashboard's
 * Profile tab. Returns null when valid, or a human-readable error
 * string when not. Used by both the controller (clean 400 responses)
 * and the Mongoose schema (defense in depth against direct DB writes).
 */
export function validateWorkingHours(workingHours) {
  if (!Array.isArray(workingHours)) {
    return "workingHours must be an array";
  }

  if (workingHours.length !== 7) {
    return "workingHours must contain exactly 7 entries (one per day)";
  }

  const seenDays = new Set();

  for (const entry of workingHours) {
    if (!entry || typeof entry !== "object") {
      return "Each working hours entry must be an object";
    }

    const { day, open, close, isOpen } = entry;

    if (!DAYS_OF_WEEK.includes(day)) {
      return `Invalid day "${day}". Must be one of: ${DAYS_OF_WEEK.join(", ")}`;
    }

    if (seenDays.has(day)) {
      return `Duplicate entry for "${day}"`;
    }
    seenDays.add(day);

    if (typeof isOpen !== "boolean") {
      return `"isOpen" for ${day} must be true or false`;
    }

    // Only enforce time format when the restaurant is actually open that
    // day — a closed day doesn't need valid open/close times.
    if (isOpen) {
      if (typeof open !== "string" || !TIME_REGEX.test(open)) {
        return `"open" time for ${day} must be in 24-hour HH:mm format (e.g. "09:00")`;
      }
      if (typeof close !== "string" || !TIME_REGEX.test(close)) {
        return `"close" time for ${day} must be in 24-hour HH:mm format (e.g. "23:00")`;
      }
      if (open === close) {
        return `"open" and "close" time for ${day} cannot be identical`;
      }
      // Note: close < open (e.g. 18:00 -> 02:00) is allowed on purpose —
      // that's a legitimate overnight schedule, not an error.
    }
  }

  if (seenDays.size !== 7) {
    const missing = DAYS_OF_WEEK.filter((d) => !seenDays.has(d));
    return `Missing entries for: ${missing.join(", ")}`;
  }

  return null;
}
