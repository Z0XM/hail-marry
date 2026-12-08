import { z } from "zod";

const date = z.iso
  .datetime({ offset: true })
  .nullable()
  .optional()
  .transform((v) => (v === undefined ? undefined : v ? new Date(v) : null));
const str = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v === "" ? null : v));
const money = z.number().min(0).max(10_000_000).nullable().optional();

export const bookingCreate = z.object({
  stopId: z.number().int().nullable().optional(),
  type: z.enum(["hotel", "ticket", "activity", "restaurant", "transport", "other"]),
  title: z.string().trim().min(1).max(160),
  provider: str(120),
  confirmationNo: str(80),
  startsAt: date,
  endsAt: date,
  address: str(300),
  phone: str(40),
  cost: money,
  costBasis: z.enum(["total", "per_person"]).optional(),
  paymentStatus: z.enum(["unpaid", "paid", "pay_at_venue", "partial"]).optional(),
  paidAmount: money,
  guests: z.array(z.number().int()).max(50).nullable().optional(),
  notes: str(2000),
});

export const bookingPatch = bookingCreate.partial();
