import { z } from "zod";

const cat = z.enum(["fuel", "food", "stay", "tickets", "tolls", "parking", "shopping", "other"]);

export const expenseCreate = z.object({
  paidBy: z.number().int().nullable(),
  amount: z.number().positive().max(10_000_000),
  label: z.string().trim().min(1).max(160),
  category: cat.default("other"),
  legAnchorId: z.number().int().nullable().optional(),
  splitAmong: z.array(z.number().int()).max(50).nullable().optional(),
  spentAt: z.iso.datetime({ offset: true }).optional(),
});
export const expensePatch = expenseCreate.partial();

export const fuelCreate = z.object({
  litres: z.number().positive().max(500),
  amount: z.number().positive().max(1_000_000).nullable().optional(),
  odometerKm: z.number().min(0).max(5_000_000).nullable().optional(),
  fullTank: z.boolean().default(true),
  lat: z.number().min(-90).max(90).nullable().optional(),
  lng: z.number().min(-180).max(180).nullable().optional(),
  station: z.string().trim().max(120).nullable().optional(),
  paidBy: z.number().int().nullable().optional(),
  legAnchorId: z.number().int().nullable().optional(),
});
