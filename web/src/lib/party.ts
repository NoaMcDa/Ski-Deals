/**
 * Group coordination for a trip: free dates, budget picks, votes and a shared shortlist.
 *
 * A Party has an admin who sets the title, description, date window, trip
 * length, departure airport, package suppliers and a list of price ranges.
 * Each member then:
 *
 * - marks dates as a whitelist (only these dates work) or a blacklist
 *   (every date in the window works except these),
 * - picks one or more of the admin's price ranges,
 * - votes on trip options.
 *
 * The shortlist keeps the trip options that fit every member's dates and
 * budget, ranked by votes and then price. When nothing fits everyone, the
 * options that fit the most members are shown instead, so the group still
 * gets an answer.
 *
 * Everything here is plain data and functions with no framework, so it runs
 * in the browser or on a server.
 */

import { addDays, dateRange, daysBetween, isIsoDate, type IsoDate } from "./dates";
import { SUPPLIERS_BY_ID } from "./suppliers";

export class PartyError extends Error {
  override name = "PartyError";
}

export type DateMode = "whitelist" | "blacklist";
export type Vote = "yes" | "maybe" | "no";
export type TripKind = "package" | "self-assembled";

export const VOTE_POINTS: Record<Vote, number> = { yes: 2, maybe: 1, no: 0 };

/** A per-person budget range in shekels, inclusive at both ends. */
export interface PriceRange {
  minIls: number;
  maxIls: number;
}

export function priceRange(minIls: number, maxIls: number): PriceRange {
  if (!(minIls >= 0) || !(maxIls >= minIls)) {
    throw new PartyError(`Invalid price range ${minIls}-${maxIls}`);
  }
  return { minIls, maxIls };
}

export function rangeContains(r: PriceRange, priceIls: number): boolean {
  return r.minIls <= priceIls && priceIls <= r.maxIls;
}

export function rangeLabel(r: PriceRange): string {
  const f = (n: number) => `₪${n.toLocaleString("en-US")}`;
  return `${f(r.minIls)}–${f(r.maxIls)}`;
}

const sameRange = (a: PriceRange, b: PriceRange) => a.minIls === b.minIls && a.maxIls === b.maxIls;

/** A trip the group can vote on: a package or a self-assembled trip. */
export interface TripOption {
  id: string;
  title: string;
  resort: string;
  country: string;
  start: IsoDate;
  nights: number;
  pricePerPersonIls: number;
  kind: TripKind;
  supplierId?: string;
}

/** Every calendar day the trip touches, departure and return included. */
export function tripDays(o: TripOption): IsoDate[] {
  return dateRange(o.start, addDays(o.start, o.nights));
}

/** A trip's first and last day, departure and return. The number of nights follows from them. */
export interface TripDates {
  start: IsoDate;
  end: IsoDate;
}

/** Whether the Party's dates are set: the trip fills the whole window, so there is one start date and one end date. */
export const hasExactDates = (s: Pick<PartySettings, "windowStart" | "windowEnd" | "tripNights">) =>
  daysBetween(s.windowStart, s.windowEnd) === s.tripNights;

export interface PartySettings {
  title: string;
  description: string;
  windowStart: IsoDate;
  windowEnd: IsoDate;
  /** The usual trip length: what the deals are searched for until someone picks a start and end date. */
  tripNights: number;
  /** IATA code, e.g. "TLV". */
  departureAirport: string;
  priceRanges: PriceRange[];
  /** Supplier ids from suppliers.ts. */
  packageSuppliers: string[];
  includeSelfAssembled: boolean;
  /** Countries trips may go to. Empty means any European country (France, Italy, Austria first). */
  destinationCountries: string[];
  /** Prefer lodging you can ski to and from. Missing means yes. */
  skiInSkiOut?: boolean;
  /**
   * What to do when no start date fits every member: true searches only the start dates that
   * the most members can make; missing or false searches every start date in the window.
   */
  mostPeopleDates?: boolean;
}

/** One possible start date, with the members who can and cannot make the whole trip from it. */
export interface StartOption {
  start: IsoDate;
  /** Ids of members who filled in and are free for every day of the trip. */
  free: string[];
  /** Ids of members who filled in and are busy on at least one day of it. */
  busy: string[];
}

/** Checks settings and returns a cleaned copy (airport upper-cased). */
export function validateSettings(s: PartySettings): PartySettings {
  if (!s.title.trim()) throw new PartyError("A Party needs a title");
  if (!isIsoDate(s.windowStart) || !isIsoDate(s.windowEnd)) {
    throw new PartyError("The date window needs valid dates");
  }
  if (daysBetween(s.windowStart, s.windowEnd) < 0) {
    throw new PartyError("The date window ends before it starts");
  }
  if (!Number.isInteger(s.tripNights) || s.tripNights < 1) {
    throw new PartyError("A trip needs at least one night");
  }
  if (daysBetween(s.windowStart, s.windowEnd) < s.tripNights) {
    throw new PartyError("The date window is shorter than the trip");
  }
  const airport = s.departureAirport.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(airport)) {
    throw new PartyError(`Departure airport must be a 3-letter IATA code, got "${s.departureAirport}"`);
  }
  if (s.priceRanges.length === 0) throw new PartyError("The admin must set at least one price range");
  s.priceRanges.forEach((r) => priceRange(r.minIls, r.maxIls));
  const unknown = s.packageSuppliers.filter((id) => !SUPPLIERS_BY_ID.has(id));
  if (unknown.length) throw new PartyError(`Unknown package suppliers: ${unknown.join(", ")}`);
  if (s.packageSuppliers.length === 0 && !s.includeSelfAssembled) {
    throw new PartyError("Pick at least one package supplier or allow self-assembled trips");
  }
  return {
    ...s,
    departureAirport: airport,
    priceRanges: [...s.priceRanges],
    packageSuppliers: [...s.packageSuppliers],
    destinationCountries: [...(s.destinationCountries ?? [])],
  };
}

export interface Member {
  id: string;
  name: string;
  dateMode: DateMode | null;
  markedDates: Set<IsoDate>;
  /** Indexes into settings.priceRanges. */
  priceRangePicks: Set<number>;
  /** Option id -> vote. */
  votes: Map<string, Vote>;
}

/**
 * A member's budget picks with every lower range added: someone who would pay 8,000 to 10,000
 * would also pay less. A range counts as lower when it ends at or below the dearest picked one.
 */
export function withLowerRanges(ranges: readonly PriceRange[], picks: Iterable<number>): Set<number> {
  const picked = [...picks].filter((i) => ranges[i] !== undefined);
  if (picked.length === 0) return new Set();
  const top = Math.max(...picked.map((i) => ranges[i]!.maxIls));
  return new Set(ranges.map((r, i) => (r.maxIls <= top ? i : -1)).filter((i) => i >= 0));
}

export const isComplete = (m: Member) => m.dateMode !== null && m.priceRangePicks.size > 0;

export interface ShortlistEntry {
  option: TripOption;
  /** Member ids whose dates and budget both fit. */
  fits: string[];
  /** Member ids not free on every trip day. */
  dateConflicts: string[];
  /** Member ids whose picked ranges exclude the price. */
  budgetConflicts: string[];
  votes: Record<Vote, number>;
  score: number;
  fitsEveryone: boolean;
}

export interface Shortlist {
  entries: ShortlistEntry[];
  /** False when no option fits all members and the entries are the closest ones. */
  fitsEveryone: boolean;
  /** Members who filled in dates and budget. */
  countedMembers: string[];
  pendingMembers: string[];
}

export class Party {
  settings: PartySettings;
  /** The member who created the Party. They stay admin and can't be removed or leave. */
  readonly adminId: string;
  /** Other members the admins made admins too. They can do everything the creator can. */
  readonly coAdmins = new Set<string>();
  readonly members = new Map<string, Member>();
  readonly options = new Map<string, TripOption>();
  /** Members can vote only after the admin opens voting. */
  votingOpen = false;
  locked = false;
  /** The Party's own trip length. Differs from settings.tripNights only in a copy made by `between`. */
  usualNights: number;

  constructor(adminId: string, adminName: string, settings: PartySettings) {
    this.settings = validateSettings(settings);
    this.usualNights = this.settings.tripNights;
    this.adminId = adminId;
    this.members.set(adminId, newMember(adminId, adminName));
  }

  /** Whether the member is an admin: the creator or one they (or another admin) made admin. */
  isAdmin(memberId: string): boolean {
    return memberId === this.adminId || this.coAdmins.has(memberId);
  }

  // ----- admin actions -----

  private requireAdmin(actorId: string): void {
    if (!this.isAdmin(actorId)) throw new PartyError("Only the admin can do this");
  }

  private requireOpen(): void {
    if (this.locked) throw new PartyError("The Party is locked");
  }

  /** Replace the settings. Price picks whose range no longer exists are dropped. */
  updateSettings(actorId: string, settings: PartySettings): void {
    this.requireAdmin(actorId);
    this.requireOpen();
    const next = validateSettings(settings);
    const oldRanges = this.settings.priceRanges;
    this.settings = next;
    this.usualNights = next.tripNights;
    for (const m of this.members.values()) {
      const picks = new Set<number>();
      for (const i of m.priceRangePicks) {
        const old = oldRanges[i];
        const j = old ? next.priceRanges.findIndex((r) => sameRange(r, old)) : -1;
        if (j >= 0) picks.add(j);
      }
      m.priceRangePicks = withLowerRanges(next.priceRanges, picks);
    }
  }

  addOption(actorId: string, option: TripOption): void {
    this.requireAdmin(actorId);
    this.requireOpen();
    if (this.options.has(option.id)) throw new PartyError(`Option ${option.id} already exists`);
    if (option.kind === "package") {
      if (!option.supplierId || !this.settings.packageSuppliers.includes(option.supplierId)) {
        throw new PartyError(`Supplier "${option.supplierId}" is not chosen for this Party`);
      }
    } else if (option.kind === "self-assembled") {
      if (!this.settings.includeSelfAssembled) {
        throw new PartyError("This Party does not include self-assembled trips");
      }
    } else {
      throw new PartyError(`Unknown option kind "${String(option.kind)}"`);
    }
    const countries = this.settings.destinationCountries;
    if (countries.length && !countries.includes(option.country)) {
      throw new PartyError(`${option.country} is not one of this Party's destinations`);
    }
    if (!Number.isInteger(option.nights) || option.nights < 1) {
      throw new PartyError("A trip needs at least one night");
    }
    const window = new Set(this.windowDays());
    if (!isIsoDate(option.start) || !tripDays(option).every((d) => window.has(d))) {
      throw new PartyError("Option dates fall outside the Party's date window");
    }
    this.options.set(option.id, { ...option });
  }

  removeOption(actorId: string, optionId: string): void {
    this.requireAdmin(actorId);
    this.requireOpen();
    this.options.delete(optionId);
    for (const m of this.members.values()) m.votes.delete(optionId);
  }

  /** Open voting on the trip options. */
  startVote(actorId: string): void {
    this.requireAdmin(actorId);
    this.requireOpen();
    if (this.options.size === 0) throw new PartyError("Add at least one trip option before voting");
    this.votingOpen = true;
  }

  /** Make a member an admin too, or take that back. The creator always stays admin. */
  setAdmin(actorId: string, memberId: string, admin: boolean): void {
    this.requireAdmin(actorId);
    this.member(memberId);
    if (memberId === this.adminId) throw new PartyError("The Party's creator is always an admin");
    if (admin) this.coAdmins.add(memberId);
    else this.coAdmins.delete(memberId);
  }

  /** Takes a member out of the Party, with their admin role. */
  dropMember(memberId: string): void {
    if (memberId === this.adminId) throw new PartyError("The Party's creator can't be taken out");
    this.members.delete(memberId);
    this.coAdmins.delete(memberId);
  }

  lock(actorId: string): void {
    this.requireAdmin(actorId);
    this.locked = true;
  }

  unlock(actorId: string): void {
    this.requireAdmin(actorId);
    this.locked = false;
  }

  // ----- member actions -----

  join(memberId: string, name: string): Member {
    this.requireOpen();
    const existing = this.members.get(memberId);
    if (existing) return existing;
    const m = newMember(memberId, name);
    this.members.set(memberId, m);
    return m;
  }

  private member(memberId: string): Member {
    const m = this.members.get(memberId);
    if (!m) throw new PartyError(`${memberId} is not in this Party`);
    return m;
  }

  setDates(memberId: string, mode: DateMode, dates: Iterable<IsoDate>): void {
    this.requireOpen();
    const m = this.member(memberId);
    const marked = new Set(dates);
    const window = new Set(this.windowDays());
    const outside = [...marked].filter((d) => !window.has(d)).sort();
    if (outside.length) throw new PartyError(`Dates outside the window: ${outside.join(", ")}`);
    m.dateMode = mode;
    m.markedDates = marked;
  }

  pickPriceRanges(memberId: string, indexes: Iterable<number>): void {
    this.requireOpen();
    const m = this.member(memberId);
    const picks = new Set(indexes);
    if (picks.size === 0) throw new PartyError("Pick at least one price range");
    const bad = [...picks].filter((i) => !Number.isInteger(i) || i < 0 || i >= this.settings.priceRanges.length);
    if (bad.length) throw new PartyError(`No such price range: ${bad.join(", ")}`);
    m.priceRangePicks = withLowerRanges(this.settings.priceRanges, picks);
  }

  vote(memberId: string, optionId: string, vote: Vote): void {
    this.requireOpen();
    const m = this.member(memberId);
    if (!this.votingOpen) throw new PartyError("Voting has not started");
    if (!this.options.has(optionId)) throw new PartyError(`No such option ${optionId}`);
    m.votes.set(optionId, vote);
  }

  unvote(memberId: string, optionId: string): void {
    this.requireOpen();
    this.member(memberId).votes.delete(optionId);
  }

  /**
   * A copy holding only the given members: the Party as if just they were going. The settings
   * and options are the same; only who is counted for dates, budget and group size changes.
   */
  only(memberIds: Iterable<string>): Party {
    const keep = new Set(memberIds);
    const p = new Party(this.adminId, "", this.settings);
    p.members.clear();
    for (const [id, m] of this.members) if (keep.has(id)) p.members.set(id, m);
    for (const [id, o] of this.options) p.options.set(id, o);
    for (const id of this.coAdmins) if (keep.has(id)) p.coAdmins.add(id);
    p.votingOpen = this.votingOpen;
    p.locked = this.locked;
    return p;
  }

  /** Throws unless the dates are a trip of at least one night inside the window. */
  checkTripDates({ start, end }: TripDates): void {
    if (!isIsoDate(start) || !isIsoDate(end)) throw new PartyError("Pick a start date and an end date");
    if (end <= start) throw new PartyError("The trip has to end after it starts");
    const { windowStart, windowEnd } = this.settings;
    if (start < windowStart || end > windowEnd) {
      throw new PartyError(`Pick dates between ${windowStart} and ${windowEnd}`);
    }
  }

  /** A copy for one trip from a start date to an end date: the Party as if those were its only dates. */
  between(trip: TripDates): Party {
    this.checkTripDates(trip);
    const p = this.only(this.members.keys());
    p.settings = { ...this.settings, windowStart: trip.start, windowEnd: trip.end, tripNights: daysBetween(trip.start, trip.end) };
    p.usualNights = this.usualNights;
    return p;
  }

  // ----- results -----

  windowDays(): IsoDate[] {
    return dateRange(this.settings.windowStart, this.settings.windowEnd);
  }

  /** The days in the window a member can travel, from their whitelist or blacklist. */
  freeDays(memberId: string): Set<IsoDate> {
    const m = this.member(memberId);
    const window = this.windowDays();
    if (m.dateMode === "whitelist") return new Set(window.filter((d) => m.markedDates.has(d)));
    if (m.dateMode === "blacklist") return new Set(window.filter((d) => !m.markedDates.has(d)));
    return new Set();
  }

  private completeMembers(): Member[] {
    return [...this.members.values()].filter(isComplete);
  }

  pendingMembers(): string[] {
    return [...this.members.values()].filter((m) => !isComplete(m)).map((m) => m.id);
  }

  commonFreeDays(): Set<IsoDate> {
    const members = this.completeMembers();
    if (members.length === 0) return new Set();
    const free = members.map((m) => this.freeDays(m.id));
    return new Set(this.windowDays().filter((d) => free.every((f) => f.has(d))));
  }

  /** Start dates where every member who filled in is free for the whole trip, earliest first. */
  possibleStartDates(): IsoDate[] {
    const free = this.commonFreeDays();
    const n = this.settings.tripNights;
    return [...free]
      .filter((d) => Array.from({ length: n + 1 }, (_, i) => addDays(d, i)).every((x) => free.has(x)))
      .sort();
  }

  /**
   * Every start date in the window with who can make it, among the members who filled in.
   * The dates the most members can make come first, then the earliest.
   */
  startOptions(): StartOption[] {
    const members = this.completeMembers();
    const freeById = new Map(members.map((m) => [m.id, this.freeDays(m.id)]));
    const n = this.settings.tripNights;
    const last = addDays(this.settings.windowEnd, -n);
    const out: StartOption[] = [];
    for (const start of this.windowDays()) {
      if (start > last) break;
      const days = Array.from({ length: n + 1 }, (_, i) => addDays(start, i));
      const free = members.filter((m) => days.every((d) => freeById.get(m.id)!.has(d))).map((m) => m.id);
      out.push({ start, free, busy: members.filter((m) => !free.includes(m.id)).map((m) => m.id) });
    }
    return out.sort((a, b) => b.free.length - a.free.length || a.start.localeCompare(b.start));
  }

  /**
   * The start dates the most members can make, when no date fits them all and at least one
   * member can make some date. Empty otherwise.
   */
  bestStartDates(): StartOption[] {
    if (this.possibleStartDates().length > 0) return [];
    const all = this.startOptions();
    const most = all[0]?.free.length ?? 0;
    return most > 0 ? all.filter((o) => o.free.length === most) : [];
  }

  /** Price ranges every member who filled in has picked. */
  sharedPriceRanges(): PriceRange[] {
    const members = this.completeMembers();
    if (members.length === 0) return [];
    return this.settings.priceRanges.filter((_, i) => members.every((m) => m.priceRangePicks.has(i)));
  }

  private priceFits(m: Member, price: number): boolean {
    return [...m.priceRangePicks].some((i) => {
      const r = this.settings.priceRanges[i];
      return r !== undefined && rangeContains(r, price);
    });
  }

  shortlist(limit = 5): Shortlist {
    const members = this.completeMembers();
    const freeById = new Map(members.map((m) => [m.id, this.freeDays(m.id)]));

    const entries: ShortlistEntry[] = [...this.options.values()].map((option) => {
      const days = tripDays(option);
      const dateConflicts = members.filter((m) => !days.every((d) => freeById.get(m.id)!.has(d))).map((m) => m.id);
      const budgetConflicts = members.filter((m) => !this.priceFits(m, option.pricePerPersonIls)).map((m) => m.id);
      const fits = members
        .map((m) => m.id)
        .filter((id) => !dateConflicts.includes(id) && !budgetConflicts.includes(id));
      const votes: Record<Vote, number> = { yes: 0, maybe: 0, no: 0 };
      for (const m of this.members.values()) {
        const v = m.votes.get(option.id);
        if (v) votes[v] += 1;
      }
      const score = (Object.keys(votes) as Vote[]).reduce((s, v) => s + VOTE_POINTS[v] * votes[v], 0);
      return {
        option, fits, dateConflicts, budgetConflicts, votes, score,
        fitsEveryone: dateConflicts.length === 0 && budgetConflicts.length === 0,
      };
    });

    // Most members fitting, then fewest "no" votes, then vote score, then cheapest, then earliest.
    entries.sort(
      (a, b) =>
        b.fits.length - a.fits.length ||
        a.votes.no - b.votes.no ||
        b.score - a.score ||
        a.option.pricePerPersonIls - b.option.pricePerPersonIls ||
        a.option.start.localeCompare(b.option.start),
    );

    const everyone = entries.filter((e) => e.fitsEveryone);
    let chosen: ShortlistEntry[];
    let allFit: boolean;
    if (everyone.length) {
      chosen = everyone;
      allFit = true;
    } else {
      // Nothing fits everyone: show the options that fit the most members.
      const best = entries[0]?.fits.length ?? 0;
      chosen = best > 0 ? entries.filter((e) => e.fits.length === best) : [];
      allFit = false;
    }
    return {
      entries: chosen.slice(0, limit),
      fitsEveryone: allFit && members.length > 0,
      countedMembers: members.map((m) => m.id),
      pendingMembers: this.pendingMembers(),
    };
  }
}

function newMember(id: string, name: string): Member {
  return { id, name, dateMode: null, markedDates: new Set(), priceRangePicks: new Set(), votes: new Map() };
}
