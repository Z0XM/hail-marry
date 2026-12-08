import type Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { handler } from "@/lib/api";
import { HttpError, requireUser } from "@/lib/auth/session";
import { addUsage, assertBudget, chosenModel, emptyUsage, getClient, recordAiUsage } from "@/lib/ai/client";
import { MAX_FILE_BYTES } from "@/lib/trip/bookings";

const extract = z.object({
  type: z.enum(["hotel", "ticket", "activity", "restaurant", "transport", "other"]),
  title: z.string(),
  provider: z.string().nullable(),
  confirmation_no: z.string().nullable(),
  starts_at: z.string().nullable(),
  ends_at: z.string().nullable(),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  cost: z.number().nullable(),
  cost_basis: z.enum(["total", "per_person"]),
  payment_status: z.enum(["unpaid", "paid", "pay_at_venue", "partial"]),
  paid_amount: z.number().nullable(),
  guests: z.number().nullable(),
  place_name: z.string().nullable(),
  notes: z.string().nullable(),
});

const PROMPT = `Extract the booking from this confirmation (email text, PDF or screenshot) for a trip planner.
- type: hotel stay, ticket (timed entry), activity, restaurant table, transport, or other.
- title: short, e.g. "Hotel Lake Pichola – 2 nights" or "City Palace tickets".
- starts_at / ends_at: ISO 8601 with +05:30 offset (hotel: check-in / check-out time; tickets: slot start/end). null if unknown.
- cost: number in rupees (no symbols); cost_basis per_person only if the price is clearly per person.
- payment_status: paid if it says paid/charged, pay_at_venue if "pay at hotel", partial with paid_amount if an advance was paid.
- place_name: the venue/hotel name to match against the trip's stops.
- notes: anything useful in one line (room type, meal plan, cancellation deadline). Use null for anything not stated. Never guess.`;

const ALLOWED = /^(application\/pdf|image\/(png|jpe?g|webp|gif))$/;

/** Email text or a PDF/image → a booking draft for the user to check and save. */
export const POST = handler(async (req: NextRequest) => {
  const user = await requireUser();
  await assertBudget(user);
  const form = await req.formData();
  const text = String(form.get("text") ?? "").slice(0, 30_000);
  const file = form.get("file");
  const content: Anthropic.ContentBlockParam[] = [];
  if (file instanceof File && file.size) {
    if (file.size > MAX_FILE_BYTES) throw new HttpError(413, "File is over 8 MB");
    if (!ALLOWED.test(file.type)) throw new HttpError(415, "Use a PDF, PNG, JPEG or WebP");
    const data = Buffer.from(await file.arrayBuffer()).toString("base64");
    content.push(
      file.type === "application/pdf"
        ? { type: "document", source: { type: "base64", media_type: "application/pdf", data } }
        : { type: "image", source: { type: "base64", media_type: file.type as "image/png", data } },
    );
  }
  if (text.trim()) content.push({ type: "text", text: `<confirmation>\n${text}\n</confirmation>` });
  if (!content.length) throw new HttpError(400, "Paste the confirmation text or attach a file");
  content.push({ type: "text", text: PROMPT });

  const model = await chosenModel();
  const usage = emptyUsage();
  try {
    const res = await getClient()!.messages.parse({
      model,
      max_tokens: 4000,
      output_config: { effort: "low", format: zodOutputFormat(extract) },
      messages: [{ role: "user", content }],
    });
    addUsage(usage, res.usage);
    if (!res.parsed_output) throw new HttpError(422, "Couldn't read a booking from that");
    return NextResponse.json({ booking: res.parsed_output });
  } finally {
    await recordAiUsage(user.id, model, usage);
  }
});
