import { dueAt, isDue, GRACE_MS, type Schedule } from "@/lib/terminal/schedules"

/** A Tuesday, 09:00 local. */
const TUE_9 = new Date(2026, 11, 1, 9, 0, 0, 0).getTime()
const base: Schedule = { id: "s", projectId: "p", name: "Morning", command: "claude", at: "09:00" }

describe("dueAt", () => {
  it("is today's time of day, in the machine's own timezone", () => {
    expect(dueAt("09:00", TUE_9 + 3_600_000)).toBe(TUE_9)
    expect(dueAt(" 9:00 ", TUE_9)).toBe(TUE_9)
  })
  it("refuses anything that isn't a time", () => {
    for (const bad of ["", "9", "25:00", "09:60", "09:0", "nine", "09:00:00", "0900"]) expect(dueAt(bad, TUE_9)).toBeNull()
  })
})

describe("isDue", () => {
  it("fires at its minute and stays fired until the next day", () => {
    expect(isDue(base, TUE_9)).toBe(true)
    expect(isDue(base, TUE_9 - 1)).toBe(false) // a minute early is not due
    expect(isDue({ ...base, lastRun: TUE_9 }, TUE_9 + 60_000)).toBe(false)
    // Yesterday's run doesn't count for today.
    expect(isDue({ ...base, lastRun: TUE_9 - 86_400_000 }, TUE_9)).toBe(true)
  })

  it("fires late, but not hours late", () => {
    expect(isDue(base, TUE_9 + GRACE_MS - 1)).toBe(true)
    // The machine slept through it: opening the app at night must not replay the morning.
    expect(isDue(base, TUE_9 + GRACE_MS)).toBe(false)
  })

  it("honours the weekdays picked, and no days means every day", () => {
    expect(isDue({ ...base, days: [2] }, TUE_9)).toBe(true) // Tuesday
    expect(isDue({ ...base, days: [1, 3] }, TUE_9)).toBe(false)
    expect(isDue({ ...base, days: [] }, TUE_9)).toBe(true)
  })

  it("counts an interval from the last run, so a sleeping machine owes one run, not many", () => {
    const every = { ...base, at: "", every: 30 }
    expect(isDue(every, TUE_9)).toBe(true) // never run: the next tick fires it
    expect(isDue({ ...every, lastRun: TUE_9 }, TUE_9 + 29 * 60_000)).toBe(false)
    expect(isDue({ ...every, lastRun: TUE_9 }, TUE_9 + 30 * 60_000)).toBe(true)
    // Three hours asleep is still one run owed; the grace window is for times of day only.
    expect(isDue({ ...every, lastRun: TUE_9 }, TUE_9 + 3 * 3_600_000)).toBe(true)
    expect(isDue({ ...every, off: true, lastRun: TUE_9 }, TUE_9 + 3 * 3_600_000)).toBe(false)
    // An interval ignores the time of day and the weekdays.
    expect(isDue({ ...every, at: "nonsense", days: [1], lastRun: TUE_9 }, TUE_9 + 31 * 60_000)).toBe(true)
  })

  it("never fires when switched off or set to a time that makes no sense", () => {
    expect(isDue({ ...base, off: true }, TUE_9)).toBe(false)
    expect(isDue({ ...base, at: "later" }, TUE_9)).toBe(false)
  })
})
