// Who owes whom: actual spending split fairly (by leg presence), and the fewest transfers to settle.
// Plus the car's real mileage from the fuel log. Pure; runs in the browser.

import type { ExpenseDTO, FuelLogDTO, TravellerDTO } from "./types";

export type Balance = { id: number; name: string; color: string; paid: number; share: number; net: number };
export type Transfer = { from: number; to: number; amount: number };

/** Who shares an expense: its explicit list, else everyone on that leg, else everyone on the trip. */
export function sharersOf(e: ExpenseDTO, travellers: TravellerDTO[]): number[] {
  const known = new Set(travellers.map((t) => t.id));
  if (e.splitAmong?.length) return e.splitAmong.filter((id) => known.has(id));
  const on = travellers.filter((t) => t.onTrip);
  return (e.legAnchorId != null ? on.filter((t) => !t.absentLegs.includes(e.legAnchorId!)) : on).map((t) => t.id);
}

export function settle(expenses: ExpenseDTO[], travellers: TravellerDTO[]) {
  const by = new Map<number, Balance>(travellers.map((t) => [t.id, { id: t.id, name: t.name, color: t.color, paid: 0, share: 0, net: 0 }]));
  let unassigned = 0;
  for (const e of expenses) {
    const payer = e.paidBy != null ? by.get(e.paidBy) : undefined;
    if (payer) payer.paid += e.amount;
    else unassigned += e.amount;
    const who = sharersOf(e, travellers);
    for (const id of who) by.get(id)!.share += e.amount / who.length;
    if (!who.length) unassigned += e.amount;
  }
  const people = [...by.values()].filter((b) => b.paid > 0 || b.share > 0);
  for (const b of people) b.net = b.paid - b.share;

  // Greedy: largest debtor pays largest creditor. At most n-1 transfers.
  const debt = people.filter((b) => b.net < -0.5).map((b) => ({ id: b.id, amt: -b.net })).sort((a, b) => b.amt - a.amt);
  const cred = people.filter((b) => b.net > 0.5).map((b) => ({ id: b.id, amt: b.net })).sort((a, b) => b.amt - a.amt);
  const transfers: Transfer[] = [];
  let i = 0;
  let j = 0;
  while (i < debt.length && j < cred.length) {
    const x = Math.min(debt[i].amt, cred[j].amt);
    if (x >= 1) transfers.push({ from: debt[i].id, to: cred[j].id, amount: Math.round(x) });
    debt[i].amt -= x;
    cred[j].amt -= x;
    if (debt[i].amt < 0.5) i++;
    if (cred[j].amt < 0.5) j++;
  }
  const total = expenses.reduce((t, e) => t + e.amount, 0);
  return { total, people: people.sort((a, b) => b.net - a.net), transfers, unassigned };
}

/**
 * Real mileage from full-tank fills with odometer readings: the km between two full fills
 * divided by the litres put in after the first one (partial top-ups in between count too).
 */
export function realMileage(logs: FuelLogDTO[]) {
  const withOdo = logs.filter((l) => l.odometerKm != null).sort((a, b) => a.odometerKm! - b.odometerKm!);
  let lastFull: number | null = null;
  let acc = 0;
  let km = 0;
  let litres = 0;
  let fills = 0;
  for (const l of withOdo) {
    acc += l.litres;
    if (!l.fullTank) continue;
    if (lastFull != null && l.odometerKm! > lastFull) {
      km += l.odometerKm! - lastFull;
      litres += acc;
      fills++;
    }
    lastFull = l.odometerKm!;
    acc = 0;
  }
  if (!fills || litres <= 0) return null;
  return { kmpl: Math.round((km / litres) * 10) / 10, km: Math.round(km), litres: Math.round(litres * 10) / 10, fills };
}
