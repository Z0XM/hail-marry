"use client";

import { BedDouble, Bus, CalendarCheck, Paperclip, Plus, Ticket, Utensils, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PublicUser } from "@/lib/auth/session";
import { bookingTotal, rupees } from "@/lib/trip/costs";
import { fmtDate, fmtDateTime, istDay } from "@/lib/trip/schedule";
import type { BookingDTO, BookingType, TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { BOOKING_TYPES, PAYMENT } from "./booking-dialog";
import { useUI } from "./store";
import { useIsMobile } from "./use-mobile";

export const BOOKING_ICON: Record<BookingType, LucideIcon> = {
  hotel: BedDouble,
  ticket: Ticket,
  activity: Ticket,
  restaurant: Utensils,
  transport: Bus,
  other: CalendarCheck,
};

export function bookingWhen(b: BookingDTO) {
  if (!b.startsAt) return "No date";
  const s = Date.parse(b.startsAt);
  if (b.type === "hotel" && b.endsAt) {
    const n = istDay(Date.parse(b.endsAt)) - istDay(s);
    return `${fmtDate(s)} · ${n} night${n === 1 ? "" : "s"}`;
  }
  return fmtDateTime(s);
}

export function BookingsPanel({ bundle, user }: { bundle: TripBundle; user: PublicUser | null }) {
  const setDraft = useUI((s) => s.setBookingDraft);
  const select = useUI((s) => s.select);
  const byId = new Map(bundle.stops.map((s) => [s.id, s]));
  const mobile = useIsMobile();
  const crew = !!user && !mobile; // phones read bookings; editing happens on a laptop
  const onTrip = bundle.travellers.filter((t) => t.onTrip).length;
  const total = bundle.bookings.reduce((t, b) => t + bookingTotal(b, b.guests?.length ?? onTrip), 0);
  const paid = bundle.bookings.reduce((t, b) => t + (b.paymentStatus === "paid" ? bookingTotal(b, b.guests?.length ?? onTrip) : b.paymentStatus === "partial" ? (b.paidAmount ?? 0) : 0), 0);
  const sorted = [...bundle.bookings].sort((a, b) => (a.startsAt ? Date.parse(a.startsAt) : Infinity) - (b.startsAt ? Date.parse(b.startsAt) : Infinity));

  return (
    <div className="flex flex-1 flex-col overflow-hidden">
      {crew && (
        <div className="flex items-center gap-2 border-b border-border p-2">
          <div className="font-mono text-[11px] text-muted-foreground">
            {bundle.bookings.length ? (
              <>
                {rupees(total)} booked · <span className="text-success">{rupees(paid)} paid</span>
                {total - paid > 0 && <> · {rupees(total - paid)} due</>}
              </>
            ) : (
              "No bookings yet"
            )}
          </div>
          <Button size="xs" className="ml-auto" onClick={() => setDraft({})}>
            <Plus /> Booking
          </Button>
        </div>
      )}
      <div className="flex-1 space-y-1.5 overflow-y-auto p-2">
        {sorted.map((b) => {
          const Icon = BOOKING_ICON[b.type];
          const stop = b.stopId ? byId.get(b.stopId) : undefined;
          return (
            <button
              key={b.id}
              onClick={() => (crew ? setDraft({ id: b.id }) : stop && select({ kind: "stop", stopId: stop.id }))}
              className="flex w-full items-start gap-2.5 rounded-md border border-border bg-background/40 p-2 text-left hover:border-primary/50"
            >
              <Icon className="mt-0.5 size-4 shrink-0 text-primary" />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <span className="truncate text-sm">{b.title}</span>
                  {!b.masked && b.cost != null && <span className="ml-auto shrink-0 font-mono text-xs">{rupees(bookingTotal(b, b.guests?.length ?? onTrip))}</span>}
                </div>
                <div className="flex flex-wrap items-center gap-x-2 font-mono text-[10px] text-muted-foreground">
                  <span>{bookingWhen(b)}</span>
                  {stop && <span>· {stop.name}</span>}
                  {!b.masked && (
                    <span className={cn(b.paymentStatus === "paid" ? "text-success" : b.paymentStatus === "unpaid" ? "text-warning" : "")}>
                      · {PAYMENT[b.paymentStatus]}
                    </span>
                  )}
                  {b.files.length > 0 && (
                    <span className="inline-flex items-center gap-0.5">
                      <Paperclip className="size-3" />
                      {b.files.length}
                    </span>
                  )}
                  {b.masked && <span>· {BOOKING_TYPES[b.type]}</span>}
                </div>
              </div>
            </button>
          );
        })}
        {!bundle.bookings.length && !crew && <p className="p-4 text-center text-xs text-muted-foreground">No bookings shared.</p>}
        {!bundle.bookings.length && crew && (
          <p className="p-4 text-center text-xs text-muted-foreground">Add hotels and tickets here. Their times line up the schedule and flag clashes.</p>
        )}
      </div>
    </div>
  );
}
