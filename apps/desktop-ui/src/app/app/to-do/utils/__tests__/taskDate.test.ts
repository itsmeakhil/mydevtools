import { dueInfo } from "../taskDate";

const now = new Date(2026, 11, 10, 15, 0);

describe("dueInfo", () => {
  it("reads by calendar day", () => {
    expect(dueInfo("2026-12-10", false, now)).toMatchObject({ key: "today", days: 0 });
    expect(dueInfo("2026-12-11", false, now)).toMatchObject({ key: "tomorrow", days: 1 });
    expect(dueInfo("2026-12-15", false, now)).toMatchObject({ key: "inDays", days: 5 });
  });

  it("marks past days overdue, or how long ago once finished", () => {
    expect(dueInfo("2026-12-08", false, now)).toMatchObject({ key: "overdue", days: 2 });
    expect(dueInfo("2026-12-08", true, now)).toMatchObject({ key: "daysAgo", days: 2 });
  });

  it("ignores a missing or broken date", () => {
    expect(dueInfo(undefined, false, now)).toBeNull();
    expect(dueInfo(null, false, now)).toBeNull();
    expect(dueInfo("not a date", false, now)).toBeNull();
  });
});
