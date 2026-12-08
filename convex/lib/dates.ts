/**
 * FROZEN CONTRACT (Wave 0). UTC calendar-date helpers. Loan dates are `YYYY-MM-DD` (UTC).
 * Specs: tool-lending "Date range validation", "No overlapping approved loans"; overdue-reminders.
 */
import { LIMITS } from "./validators";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DAY_MS = 24 * 60 * 60 * 1000;

export function todayUtc(nowMs: number = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function isIsoDate(s: string): boolean {
  if (!ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00.000Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

/** b - a in whole days. */
export function diffDays(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00.000Z`) - Date.parse(`${a}T00:00:00.000Z`)) / DAY_MS);
}

/** Inclusive ranges overlap when each starts on/before the other ends. */
export function overlaps(a: { startDate: string; endDate: string }, b: { startDate: string; endDate: string }): boolean {
  return a.startDate <= b.endDate && b.startDate <= a.endDate;
}

/**
 * Returns null when valid, otherwise { field, message } for INVALID_INPUT.
 * Rules: start ≥ today, end ≥ start, ≤ 30 days inclusive, start ≤ today + 90.
 */
export function validateLoanRange(
  startDate: string,
  endDate: string,
  today: string = todayUtc(),
): { field: "startDate" | "endDate"; message: string } | null {
  if (!isIsoDate(startDate)) return { field: "startDate", message: "Start date must be YYYY-MM-DD" };
  if (!isIsoDate(endDate)) return { field: "endDate", message: "End date must be YYYY-MM-DD" };
  if (startDate < today) return { field: "startDate", message: "Start date can't be in the past" };
  if (endDate < startDate) return { field: "endDate", message: "End date must be on or after the start date" };
  if (diffDays(startDate, endDate) + 1 > LIMITS.loanMaxDays)
    return { field: "endDate", message: `Loans can last at most ${LIMITS.loanMaxDays} days` };
  if (diffDays(today, startDate) > LIMITS.loanMaxLeadDays)
    return { field: "startDate", message: `Start date can be at most ${LIMITS.loanMaxLeadDays} days ahead` };
  return null;
}

type LoanDates = { status: string; startDate: string; endDate: string; returnedAt?: number };

/** Approved, unreturned, started (spec public-catalog / tool-listings). */
export function isOnLoan(loan: LoanDates, today: string = todayUtc()): boolean {
  return loan.status === "approved" && loan.returnedAt === undefined && loan.startDate <= today;
}

/** Approved, unreturned, end date before today. */
export function isOverdue(loan: LoanDates, today: string = todayUtc()): boolean {
  return loan.status === "approved" && loan.returnedAt === undefined && loan.endDate < today;
}

export function daysOverdue(endDate: string, today: string = todayUtc()): number {
  return Math.max(0, diffDays(endDate, today));
}
