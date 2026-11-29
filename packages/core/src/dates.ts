/** "YYYY-MM-DD" of `now` in the branch's timezone (token numbers reset at local midnight). */
export function localDateString(timezone: string, now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

/** The value to store in a Postgres DATE column for the branch's current local day. */
export function serviceDateFor(timezone: string, now = new Date()): Date {
  return new Date(`${localDateString(timezone, now)}T00:00:00.000Z`);
}
