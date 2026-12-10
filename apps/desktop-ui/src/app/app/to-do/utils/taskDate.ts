import { parseISO } from "date-fns/parseISO";
import { isValid } from "date-fns/isValid";
import { parse } from "date-fns/parse";
import { differenceInCalendarDays } from "date-fns/differenceInCalendarDays";

export function safeParseDate(dateString: string | undefined): Date | null {
  if (!dateString) return null;

  try {
    const isoDate = parseISO(dateString);
    if (isValid(isoDate)) return isoDate;
  } catch {
    // not ISO
  }

  try {
    const parsedDate = parse(dateString, "dd MMM yyyy, hh:mm a", new Date());
    if (isValid(parsedDate)) return parsedDate;
  } catch {
    // not that format
  }

  try {
    const datePart = dateString.split(",")[0]?.trim();
    if (datePart) {
      const parsedDate = parse(datePart, "dd MMM yyyy", new Date());
      if (isValid(parsedDate)) return parsedDate;
    }
  } catch {
    // fall through
  }

  try {
    const date = new Date(dateString);
    if (isValid(date)) return date;
  } catch {
    // not a date
  }

  return null;
}

export type DueKey = "overdue" | "today" | "tomorrow" | "inDays" | "daysAgo";

/**
 * How a due date reads on a task row, by calendar day. A task due today is not
 * overdue until the day is over; a finished task shows how long ago it was due.
 */
export function dueInfo(
  dueDate: string | null | undefined,
  completed: boolean,
  now: Date = new Date()
): { key: DueKey; days: number; date: Date } | null {
  const date = safeParseDate(dueDate ?? undefined);
  if (!date) return null;
  const days = differenceInCalendarDays(date, now);
  if (days < 0) return { key: completed ? "daysAgo" : "overdue", days: -days, date };
  if (days === 0) return { key: "today", days, date };
  if (days === 1) return { key: "tomorrow", days, date };
  return { key: "inDays", days, date };
}
