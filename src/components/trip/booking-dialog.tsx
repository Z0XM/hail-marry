"use client";

import { FileText, Loader2, Paperclip, Sparkles, Trash2, X } from "lucide-react";
import { useRef, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { fromLocalInput, toLocalInput } from "@/lib/format";
import type { BookingDTO, BookingType, PaymentStatus, TripBundle } from "@/lib/trip/types";
import { cn } from "@/lib/utils";
import { useUI, type BookingDraft } from "./store";
import { useBookingActions } from "./use-trip";

export const BOOKING_TYPES: Record<BookingType, string> = {
  hotel: "Hotel",
  ticket: "Ticket",
  activity: "Activity",
  restaurant: "Restaurant",
  transport: "Transport",
  other: "Other",
};

export const PAYMENT: Record<PaymentStatus, string> = {
  unpaid: "Not paid",
  paid: "Paid",
  pay_at_venue: "Pay at venue",
  partial: "Part paid",
};

const DATE_LABELS: Record<BookingType, [string, string]> = {
  hotel: ["Check-in", "Check-out"],
  ticket: ["Slot / entry", "Until"],
  activity: ["Starts", "Ends"],
  restaurant: ["Table at", "Until"],
  transport: ["Departs", "Arrives"],
  other: ["Starts", "Ends"],
};

export function BookingDialog({ bundle }: { bundle: TripBundle }) {
  const draft = useUI((s) => s.bookingDraft);
  const setDraft = useUI((s) => s.setBookingDraft);
  const existing = draft?.id ? bundle.bookings.find((b) => b.id === draft.id) : undefined;
  return (
    <Dialog open={!!draft} onOpenChange={(o) => !o && setDraft(null)}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{existing ? "Edit booking" : "New booking"}</DialogTitle>
          <DialogDescription>Hotels, tickets, tables, anything booked. Times feed the schedule.</DialogDescription>
        </DialogHeader>
        {draft && <BookingForm key={draft.id ?? `new-${draft.stopId}`} bundle={bundle} draft={draft} existing={existing} onDone={() => setDraft(null)} />}
      </DialogContent>
    </Dialog>
  );
}

function BookingForm({ bundle, draft, existing, onDone }: { bundle: TripBundle; draft: BookingDraft; existing?: BookingDTO; onDone: () => void }) {
  const actions = useBookingActions();
  const [f, setF] = useState(() => ({
    type: existing?.type ?? draft.type ?? (bundle.stops.find((s) => s.id === draft.stopId)?.kind === "hotel" ? "hotel" : "ticket"),
    title: existing?.title ?? bundle.stops.find((s) => s.id === draft.stopId)?.name ?? "",
    stopId: existing?.stopId ?? draft.stopId ?? null,
    startsAt: toLocalInput(existing?.startsAt),
    endsAt: toLocalInput(existing?.endsAt),
    provider: existing?.provider ?? "",
    confirmationNo: existing?.confirmationNo ?? "",
    address: existing?.address ?? "",
    phone: existing?.phone ?? "",
    cost: existing?.cost != null ? String(existing.cost) : "",
    costBasis: existing?.costBasis ?? "total",
    paymentStatus: existing?.paymentStatus ?? "unpaid",
    paidAmount: existing?.paidAmount != null ? String(existing.paidAmount) : "",
    guests: existing?.guests ?? null,
    notes: existing?.notes ?? "",
  }));
  const [pending, setPending] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));
  const [startLabel, endLabel] = DATE_LABELS[f.type];
  const onTrip = bundle.travellers.filter((t) => t.onTrip);
  const num = (s: string) => (s.trim() === "" ? null : Number(s));

  const save = async () => {
    setBusy(true);
    try {
      const r = await actions.save(existing?.id, {
        type: f.type,
        title: f.title,
        stopId: f.stopId,
        startsAt: fromLocalInput(f.startsAt),
        endsAt: fromLocalInput(f.endsAt),
        provider: f.provider,
        confirmationNo: f.confirmationNo,
        address: f.address,
        phone: f.phone,
        cost: num(f.cost),
        costBasis: f.costBasis,
        paymentStatus: f.paymentStatus,
        paidAmount: f.paymentStatus === "partial" ? num(f.paidAmount) : null,
        guests: f.guests,
        notes: f.notes,
      });
      for (const file of pending) await actions.upload(r.id, file);
      onDone();
    } catch {
      // toast already shown
    } finally {
      setBusy(false);
    }
  };

  const stopsByJourney = bundle.journeys.map((j) => ({ j, stops: bundle.stops.filter((s) => s.journeyId === j.id) }));

  const fill = (b: Extracted, file: File | null) => {
    const q = (b.place_name ?? b.title).toLowerCase();
    const stop = bundle.stops.find((s) => s.name.length > 3 && (q.includes(s.name.toLowerCase()) || s.name.toLowerCase().includes(q)));
    setF((x) => ({
      ...x,
      type: b.type,
      title: b.title || x.title,
      stopId: x.stopId ?? stop?.id ?? null,
      startsAt: b.starts_at ? toLocalInput(b.starts_at) : x.startsAt,
      endsAt: b.ends_at ? toLocalInput(b.ends_at) : x.endsAt,
      provider: b.provider ?? x.provider,
      confirmationNo: b.confirmation_no ?? x.confirmationNo,
      address: b.address ?? x.address,
      phone: b.phone ?? x.phone,
      cost: b.cost != null ? String(b.cost) : x.cost,
      costBasis: b.cost_basis,
      paymentStatus: b.payment_status,
      paidAmount: b.paid_amount != null ? String(b.paid_amount) : x.paidAmount,
      notes: b.notes ?? x.notes,
    }));
    if (file) setPending((p) => [...p, file]);
  };

  return (
    <div className="space-y-3">
      {!existing && <ImportBox onExtract={fill} />}
      <div className="flex flex-wrap gap-1">
        {(Object.keys(BOOKING_TYPES) as BookingType[]).map((t) => (
          <button
            key={t}
            onClick={() => set("type", t)}
            className={cn("rounded-md border px-2 py-0.5 text-xs", f.type === t ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground hover:text-foreground")}
          >
            {BOOKING_TYPES[t]}
          </button>
        ))}
      </div>
      <Field label="Title">
        <Input value={f.title} onChange={(e) => set("title", e.target.value)} placeholder="Lake view haveli, City Palace entry…" maxLength={160} />
      </Field>
      <Field label="At stop">
        <select
          value={f.stopId ?? ""}
          onChange={(e) => set("stopId", e.target.value ? Number(e.target.value) : null)}
          className="h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm"
        >
          <option value="">Not linked to a stop</option>
          {stopsByJourney.map(({ j, stops }) => (
            <optgroup key={j.id} label={j.name}>
              {stops.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </Field>
      <div className="grid grid-cols-2 gap-2">
        <Field label={startLabel}>
          <Input type="datetime-local" value={f.startsAt} onChange={(e) => set("startsAt", e.target.value)} />
        </Field>
        <Field label={endLabel}>
          <Input type="datetime-local" value={f.endsAt} onChange={(e) => set("endsAt", e.target.value)} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Field label="Cost (₹)">
          <div className="flex gap-1">
            <Input type="number" min={0} value={f.cost} onChange={(e) => set("cost", e.target.value)} />
            <select value={f.costBasis} onChange={(e) => set("costBasis", e.target.value as "total" | "per_person")} className="h-8 rounded-lg border border-input bg-transparent px-1 text-xs">
              <option value="total">total</option>
              <option value="per_person">per person</option>
            </select>
          </div>
        </Field>
        <Field label="Payment">
          <div className="flex gap-1">
            <select
              value={f.paymentStatus}
              onChange={(e) => set("paymentStatus", e.target.value as PaymentStatus)}
              className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-transparent px-1 text-xs"
            >
              {(Object.keys(PAYMENT) as PaymentStatus[]).map((p) => (
                <option key={p} value={p}>
                  {PAYMENT[p]}
                </option>
              ))}
            </select>
            {f.paymentStatus === "partial" && <Input type="number" min={0} className="w-20" placeholder="paid" value={f.paidAmount} onChange={(e) => set("paidAmount", e.target.value)} />}
          </div>
        </Field>
      </div>
      {onTrip.length > 0 && (
        <Field label="Who it's for">
          <div className="flex flex-wrap gap-1">
            <button
              onClick={() => set("guests", null)}
              className={cn("rounded-md border px-2 py-0.5 text-xs", f.guests == null ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground")}
              title="Whoever is on that leg of the trip"
            >
              Everyone there
            </button>
            {onTrip.map((t) => {
              const on = f.guests?.includes(t.id) ?? false;
              return (
                <button
                  key={t.id}
                  onClick={() => {
                    const cur = f.guests ?? [];
                    const next = on ? cur.filter((g) => g !== t.id) : [...cur, t.id];
                    set("guests", next.length ? next : null);
                  }}
                  className={cn("flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs", on ? "border-primary bg-primary/15 text-primary" : "border-border text-muted-foreground")}
                >
                  <span className="size-1.5 rounded-full" style={{ background: t.color }} />
                  {t.name}
                </button>
              );
            })}
          </div>
        </Field>
      )}
      <div className="grid grid-cols-2 gap-2">
        <Field label="Provider">
          <Input value={f.provider} onChange={(e) => set("provider", e.target.value)} placeholder="Booking site / venue" />
        </Field>
        <Field label="Confirmation no.">
          <Input value={f.confirmationNo} onChange={(e) => set("confirmationNo", e.target.value)} className="font-mono" />
        </Field>
        <Field label="Phone">
          <Input value={f.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" />
        </Field>
        <Field label="Address">
          <Input value={f.address} onChange={(e) => set("address", e.target.value)} />
        </Field>
      </div>
      <Field label="Notes">
        <Textarea value={f.notes} onChange={(e) => set("notes", e.target.value)} rows={2} placeholder="Early check-in requested, parking inside…" />
      </Field>

      <Field label="Attachments (PDF or images, up to 8 MB)">
        <div className="space-y-1">
          {existing?.files.map((file) => (
            <div key={file.id} className="flex items-center gap-2 text-xs">
              <FileText className="size-3.5 text-primary" />
              <a href={`/api/files/${file.id}`} target="_blank" rel="noreferrer" className="truncate hover:underline">
                {file.name}
              </a>
              <span className="text-muted-foreground">{Math.ceil(file.size / 1024)} KB</span>
              <button className="ml-auto text-muted-foreground hover:text-destructive" onClick={() => actions.removeFile(file.id)} aria-label="Delete file">
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
          {pending.map((file, i) => (
            <div key={i} className="flex items-center gap-2 text-xs text-muted-foreground">
              <Paperclip className="size-3.5" /> <span className="truncate">{file.name}</span> <span>(uploads on save)</span>
              <button className="ml-auto hover:text-foreground" onClick={() => setPending(pending.filter((_, j) => j !== i))} aria-label="Remove">
                <X className="size-3.5" />
              </button>
            </div>
          ))}
          <input
            ref={fileRef}
            type="file"
            accept="application/pdf,image/*"
            multiple
            className="hidden"
            onChange={(e) => {
              setPending([...pending, ...Array.from(e.target.files ?? [])]);
              e.target.value = "";
            }}
          />
          <Button size="xs" variant="outline" onClick={() => fileRef.current?.click()}>
            <Paperclip /> Attach
          </Button>
        </div>
      </Field>

      <DialogFooter className="gap-2 sm:justify-between">
        {existing ? (
          confirmDelete ? (
            <div className="flex items-center gap-2 text-xs">
              <span className="text-muted-foreground">{existing.files.length ? "Delete booking and its files? Files can't be restored." : "Delete booking?"}</span>
              <Button
                size="sm"
                variant="destructive"
                onClick={async () => {
                  await actions.remove(existing.id);
                  onDone();
                }}
              >
                Delete
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
                Keep
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(true)}>
              <Trash2 className="text-destructive" /> Delete
            </Button>
          )
        ) : (
          <span />
        )}
        <Button onClick={save} disabled={busy || !f.title.trim()}>
          {busy && <Loader2 className="animate-spin" />} Save booking
        </Button>
      </DialogFooter>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <div className="hud-label">{label}</div>
      {children}
    </div>
  );
}

type Extracted = {
  type: BookingType;
  title: string;
  provider: string | null;
  confirmation_no: string | null;
  starts_at: string | null;
  ends_at: string | null;
  address: string | null;
  phone: string | null;
  cost: number | null;
  cost_basis: "total" | "per_person";
  payment_status: "unpaid" | "paid" | "pay_at_venue" | "partial";
  paid_amount: number | null;
  place_name: string | null;
  notes: string | null;
};

/** Paste a confirmation email or attach the PDF/screenshot; the AI fills the form for you to check. */
function ImportBox({ onExtract }: { onExtract: (b: Extracted, file: File | null) => void }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async () => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("text", text);
      if (file) fd.set("file", file);
      const res = await fetch("/api/ai/extract-booking", { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error ?? "Couldn't read that");
      onExtract(j.booking, file);
      setOpen(false);
      toast.success("Filled from the confirmation — check the details");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  if (!open)
    return (
      <button onClick={() => setOpen(true)} className="flex w-full items-center gap-2 rounded-md border border-dashed border-info/50 px-2.5 py-2 text-left text-xs text-info hover:bg-info/5">
        <Sparkles className="size-3.5" /> Fill from a confirmation email, PDF or screenshot
      </button>
    );
  return (
    <div className="space-y-2 rounded-md border border-info/40 p-2.5">
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Paste the confirmation email text…"
        rows={4}
        className="w-full rounded-md border border-input bg-transparent p-2 text-xs"
      />
      <div className="flex items-center gap-2">
        <label className="cursor-pointer text-xs text-muted-foreground hover:text-foreground">
          <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
          {file ? file.name : "or attach PDF / image"}
        </label>
        <Button size="sm" className="ml-auto" disabled={busy || (!text.trim() && !file)} onClick={run}>
          {busy ? "Reading…" : "Extract"}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
