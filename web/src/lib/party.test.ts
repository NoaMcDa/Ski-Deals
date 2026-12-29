import { beforeEach, describe, expect, it } from "vitest";
import { addDays, dateRange, daysBetween } from "./dates";
import {
  Party, PartyError, priceRange, validateSettings,
  type PartySettings, type TripKind, type TripOption,
} from "./party";

const D = (day: number) => `2027-02-${String(day).padStart(2, "0")}`;
const days = (from: number, to: number) => dateRange(D(from), D(to));

const RANGES = [priceRange(3000, 4500), priceRange(4500, 6000), priceRange(6000, 8000)];

function settings(over: Partial<PartySettings> = {}): PartySettings {
  return {
    title: "Ski vacation",
    description: "A week in the Alps",
    windowStart: D(1),
    windowEnd: D(28),
    tripNights: 6,
    departureAirport: "tlv",
    priceRanges: [...RANGES],
    packageSuppliers: ["skideal", "clubmed", "sunweb"],
    includeSelfAssembled: true,
    destinationCountries: [],
    ...over,
  };
}

function option(id: string, startDay: number, price: number, kind: TripKind = "package",
                supplierId = "skideal", country = "France"): TripOption {
  return {
    id, title: `Trip ${id}`, resort: "Val Thorens", country, start: D(startDay), nights: 6,
    pricePerPersonIls: price, kind, supplierId: kind === "package" ? supplierId : undefined,
  };
}

let party: Party;
beforeEach(() => {
  party = new Party("admin", "Dana", settings());
  party.join("ben", "Ben");
  party.join("gal", "Gal");
});

function fillEveryone() {
  party.setDates("admin", "blacklist", []);
  party.setDates("ben", "whitelist", days(1, 14));
  party.setDates("gal", "blacklist", [D(1), D(2)]);
  party.pickPriceRanges("admin", [0, 1]);
  party.pickPriceRanges("ben", [0, 1]);
  party.pickPriceRanges("gal", [1]);
}

const ids = (p: Party) => p.shortlist().entries.map((e) => e.option.id);

describe("settings", () => {
  it("normalises the airport and rejects bad values", () => {
    expect(validateSettings(settings()).departureAirport).toBe("TLV");
    expect(() => validateSettings(settings({ departureAirport: "Tel Aviv" }))).toThrow(PartyError);
    expect(() => validateSettings(settings({ packageSuppliers: ["nope"] }))).toThrow(PartyError);
    expect(() => validateSettings(settings({ priceRanges: [] }))).toThrow(PartyError);
    expect(() => validateSettings(settings({ packageSuppliers: [], includeSelfAssembled: false }))).toThrow(PartyError);
    expect(() => validateSettings(settings({ windowEnd: D(4) }))).toThrow(PartyError);
    expect(() => priceRange(5000, 4000)).toThrow(PartyError);
  });

  it("only the admin edits settings, and dropped ranges clear picks", () => {
    party.pickPriceRanges("ben", [0, 2]);
    expect(() => party.updateSettings("ben", settings())).toThrow(PartyError);
    party.updateSettings("admin", settings({ priceRanges: [RANGES[2]!, RANGES[1]!] }));
    // Picking the dearest range brought the two below it. RANGES[0] is gone; RANGES[2] is now index 0, RANGES[1] index 1.
    expect([...party.members.get("ben")!.priceRangePicks].sort()).toEqual([0, 1]);
  });

  it("options must match suppliers, destinations and window", () => {
    party.addOption("admin", option("a", 3, 4000));
    expect(() => party.addOption("admin", option("b", 3, 4000, "package", "ucpa"))).toThrow(PartyError);
    expect(() => party.addOption("admin", option("c", 25, 4000))).toThrow(PartyError);
    expect(() => party.addOption("ben", option("d", 3, 4000))).toThrow(PartyError);
    party.addOption("admin", option("e", 3, 4000, "self-assembled", "", "Austria"));

    party.updateSettings("admin", settings({ destinationCountries: ["France", "Italy"] }));
    expect(() => party.addOption("admin", option("f", 3, 4000, "package", "skideal", "Austria"))).toThrow(PartyError);
    party.addOption("admin", option("g", 3, 4000, "package", "skideal", "Italy"));
  });
});

describe("a trip from a start date to an end date", () => {
  it("takes options of any length inside the window", () => {
    party.addOption("admin", { ...option("long", 3, 4000), nights: 11 });
    party.addOption("admin", { ...option("short", 3, 4000), nights: 3 });
    expect(() => party.addOption("admin", { ...option("none", 3, 4000), nights: 0 })).toThrow(PartyError);
    expect(() => party.addOption("admin", { ...option("over", 20, 4000), nights: 11 })).toThrow(PartyError);
  });

  it("gives the Party as if those were its only dates, and leaves the Party alone", () => {
    fillEveryone();
    const trip = party.between({ start: D(3), end: D(14) });
    expect(trip.settings.tripNights).toBe(11);
    expect(trip.possibleStartDates()).toEqual([D(3)]);
    // Gal can't go on the 2nd.
    expect(party.between({ start: D(2), end: D(6) }).startOptions()).toEqual([{ start: D(2), free: ["admin", "ben"], busy: ["gal"] }]);
    expect(party.settings).toMatchObject({ windowStart: D(1), windowEnd: D(28), tripNights: 6 });
  });

  it("refuses dates that are missing, backwards or outside the window", () => {
    for (const [start, end] of [["", D(5)], [D(5), D(5)], [D(9), D(5)], ["2027-01-31", D(5)], [D(20), "2027-03-01"]] as const) {
      expect(() => party.between({ start, end })).toThrow(PartyError);
    }
  });
});

describe("dates", () => {
  it("does date sums across months, the same the second time, and refuses a day that does not exist", () => {
    for (let i = 0; i < 2; i++) {
      expect(addDays("2027-02-27", 2)).toBe("2027-03-01");
      expect(addDays("2027-03-01", -1)).toBe("2027-02-28");
      expect(daysBetween("2027-02-01", "2027-04-30")).toBe(88);
      expect(() => addDays("2027-02-30", 1)).toThrow(RangeError);
    }
  });

  it("whitelist and blacklist give free days", () => {
    party.setDates("ben", "whitelist", days(5, 14));
    party.setDates("gal", "blacklist", days(1, 7));
    expect([...party.freeDays("ben")]).toEqual(days(5, 14));
    expect([...party.freeDays("gal")]).toEqual(days(8, 28));
  });

  it("rejects dates outside the window", () => {
    expect(() => party.setDates("ben", "whitelist", ["2027-03-05"])).toThrow(PartyError);
  });

  it("possible start dates need the whole trip free", () => {
    for (const m of ["admin", "ben", "gal"]) party.pickPriceRanges(m, [0]);
    party.setDates("admin", "blacklist", []);
    party.setDates("ben", "whitelist", days(5, 14));
    party.setDates("gal", "blacklist", days(1, 7));
    // Common free days are 8..14; a 6-night trip needs 7 days, so only Feb 8 works.
    expect(party.possibleStartDates()).toEqual([D(8)]);
  });

  it("pending members are not counted", () => {
    party.setDates("ben", "whitelist", [D(10)]);
    party.pickPriceRanges("ben", [1]);
    expect(new Set(party.pendingMembers())).toEqual(new Set(["admin", "gal"]));
    expect(party.sharedPriceRanges()).toEqual([RANGES[0], RANGES[1]]); // Ben's range and the one below it
  });
});

describe("budget", () => {
  it("a picked range brings every lower range with it", () => {
    party.pickPriceRanges("gal", [1]);
    expect([...party.members.get("gal")!.priceRangePicks].sort()).toEqual([0, 1]);
    party.pickPriceRanges("gal", [2]);
    expect([...party.members.get("gal")!.priceRangePicks].sort()).toEqual([0, 1, 2]);
    party.pickPriceRanges("gal", [0]);
    expect([...party.members.get("gal")!.priceRangePicks]).toEqual([0]);
  });

  it("shared ranges are those everyone would pay", () => {
    for (const m of ["admin", "ben", "gal"]) party.setDates(m, "blacklist", []);
    party.pickPriceRanges("admin", [0, 1]);
    party.pickPriceRanges("ben", [1, 2]);
    party.pickPriceRanges("gal", [1]);
    // Admin and Gal stop at the middle range; Ben goes one higher. Everyone would pay the lower two.
    expect(party.sharedPriceRanges()).toEqual([RANGES[0], RANGES[1]]);
    expect(() => party.pickPriceRanges("gal", [7])).toThrow(PartyError);
    expect(() => party.pickPriceRanges("gal", [])).toThrow(PartyError);
  });
});

describe("votes and shortlist", () => {
  it("voting needs the admin to open it, and unvote removes a vote", () => {
    party.addOption("admin", option("a", 3, 5000));
    expect(() => party.vote("ben", "a", "yes")).toThrow(PartyError);
    expect(() => party.startVote("ben")).toThrow(PartyError);
    party.startVote("admin");
    party.vote("ben", "a", "yes");
    party.unvote("ben", "a");
    expect(party.members.get("ben")!.votes.size).toBe(0);
  });

  it("keeps options that fit everyone, ranked by votes", () => {
    fillEveryone();
    party.addOption("admin", option("cheap", 3, 4600));
    party.addOption("admin", option("liked", 4, 5500, "package", "clubmed"));
    party.addOption("admin", option("too-late", 10, 5000)); // Ben not free past the 14th
    party.addOption("admin", option("too-dear", 3, 7000)); // above everyone's top range
    party.startVote("admin");
    for (const m of ["admin", "ben", "gal"]) party.vote(m, "liked", "yes");
    party.vote("ben", "cheap", "maybe");

    const sl = party.shortlist();
    expect(sl.fitsEveryone).toBe(true);
    expect(ids(party)).toEqual(["liked", "cheap"]);
    expect(sl.entries[0]!.votes.yes).toBe(3);
  });

  it("a 'no' vote outranks a higher score", () => {
    fillEveryone();
    party.addOption("admin", option("a", 3, 5000));
    party.addOption("admin", option("b", 4, 5000));
    party.startVote("admin");
    party.vote("admin", "a", "yes");
    party.vote("ben", "a", "yes");
    party.vote("gal", "a", "no");
    party.vote("admin", "b", "maybe");
    expect(ids(party)).toEqual(["b", "a"]);
  });

  it("with no overlap, falls back to options fitting the most members", () => {
    fillEveryone();
    party.addOption("admin", option("late", 10, 5000)); // fits admin and gal
    party.addOption("admin", option("cheap", 1, 3500)); // fits admin and ben; Gal is away on the 1st and 2nd
    party.addOption("admin", option("pricey", 10, 7500)); // fits nobody
    const sl = party.shortlist();
    expect(sl.fitsEveryone).toBe(false);
    expect(new Set(ids(party))).toEqual(new Set(["late", "cheap"]));
    const late = sl.entries.find((e) => e.option.id === "late")!;
    expect(late.dateConflicts).toEqual(["ben"]);
    expect(late.budgetConflicts).toEqual([]);
  });

  it("removing an option clears its votes, and locking freezes the Party", () => {
    fillEveryone();
    party.addOption("admin", option("a", 3, 5000));
    party.startVote("admin");
    party.vote("ben", "a", "yes");
    party.removeOption("admin", "a");
    expect(party.members.get("ben")!.votes.size).toBe(0);
    expect(() => party.vote("ben", "a", "yes")).toThrow(PartyError);
    party.lock("admin");
    expect(() => party.setDates("ben", "blacklist", [])).toThrow(PartyError);
    expect(() => party.lock("ben")).toThrow(PartyError);
  });
});

describe("when no date fits everyone", () => {
  function clash() {
    // 6 nights need 7 free days. Dana: 1-10, Ben: 8-20, Gal: 5-16. No week fits all three.
    party.setDates("admin", "whitelist", days(1, 10));
    party.setDates("ben", "whitelist", days(8, 20));
    party.setDates("gal", "whitelist", days(5, 16));
    for (const id of ["admin", "ben", "gal"]) party.pickPriceRanges(id, [1]);
  }

  it("finds the start dates the most members can make, and who would miss each", () => {
    clash();
    expect(party.possibleStartDates()).toEqual([]);
    const best = party.bestStartDates();
    // Ben and Gal share 8-16: starts on the 8th, 9th and 10th. Dana and Gal share only 5-10: six days, too short.
    expect(best.map((o) => o.start)).toEqual([D(8), D(9), D(10)]);
    expect(best[0]).toEqual({ start: D(8), free: ["ben", "gal"], busy: ["admin"] });
    // Every start in the window is listed, best first.
    expect(party.startOptions()).toHaveLength(22);
    expect(party.startOptions()[3]!.free.length).toBe(1);
  });

  it("narrows to some members: dates, budget and size follow only them, and the Party is untouched", () => {
    clash();
    party.pickPriceRanges("gal", [1, 2]);
    const two = party.only(["gal", "ben", "nobody"]);
    expect([...two.members.keys()]).toEqual(["ben", "gal"]);
    expect(two.possibleStartDates()).toEqual([D(8), D(9), D(10)]);
    expect(two.bestStartDates()).toEqual([]);
    // A pick counts for the cheaper ranges too, so the two share the first two ranges.
    expect(two.sharedPriceRanges()).toEqual([RANGES[0], RANGES[1]]);
    expect(two.adminId).toBe("admin");
    expect(party.members.size).toBe(3);
    expect(party.possibleStartDates()).toEqual([]);
  });

  it("has nothing to offer when a date fits everyone, or nobody filled in", () => {
    expect(party.bestStartDates()).toEqual([]);
    fillEveryone();
    expect(party.possibleStartDates().length).toBeGreaterThan(0);
    expect(party.bestStartDates()).toEqual([]);
  });

  it("keeps the admin's choice in the settings", () => {
    clash();
    party.updateSettings("admin", settings({ mostPeopleDates: true }));
    expect(party.settings.mostPeopleDates).toBe(true);
  });
});
