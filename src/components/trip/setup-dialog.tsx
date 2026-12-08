"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Flag, MapPin, Plus, Repeat2, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/fetcher";
import type { PlaceSummary } from "@/lib/geo/types";
import type { CarDTO, StopDTO, TripBundle } from "@/lib/trip/types";
import { PlaceSearch } from "./place-search";
import { useUI } from "./store";
import { JOURNEY_COLORS } from "./use-trip";

type Row = { key: string; id?: number; place: PlaceSummary | null; dwellMin?: number };

const toRow = (s: StopDTO): Row => ({
  key: `s${s.id}`,
  id: s.id,
  dwellMin: s.dwellMin,
  place: { placeId: s.placeId, name: s.name, address: s.address, lat: s.lat, lng: s.lng, state: null },
});
const blank = (): Row => ({ key: crypto.randomUUID(), place: null });

/** datetime-local value in the browser's timezone. */
function toLocalInput(iso: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

const DEFAULT_CAR: Omit<CarDTO, "id"> = { name: "Our car", fuel: "petrol", tankLitres: 45, mileageKmpl: 14, reservePct: 20, fuelPricePerLitre: 105 };

export function SetupDialog({ bundle }: { bundle: TripBundle }) {
  const open = useUI((s) => s.setupOpen);
  const setOpen = useUI((s) => s.setSetupOpen);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        {open && <SetupForm bundle={bundle} onClose={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}

type JourneyDraft = { key: string; id?: number; name: string; departure: string; start: Row; cities: Row[]; end: Row };

const newJourney = (name: string, start?: Row | null, end?: Row | null): JourneyDraft => ({
  key: crypto.randomUUID(),
  name,
  departure: "",
  start: start ? { ...start, key: crypto.randomUUID(), id: undefined } : blank(),
  cities: [],
  end: end ? { ...end, key: crypto.randomUUID(), id: undefined } : blank(),
});

function fromBundle(bundle: TripBundle): JourneyDraft[] {
  if (!bundle.journeys.length) return [newJourney("Going"), newJourney("Return")];
  return bundle.journeys.map((j) => {
    const anchors = bundle.stops.filter((s) => s.kind === "anchor" && s.journeyId === j.id);
    return {
      key: `j${j.id}`,
      id: j.id,
      name: j.name,
      departure: toLocalInput(j.departureAt),
      start: anchors[0] ? toRow(anchors[0]) : blank(),
      cities: anchors.slice(1, -1).map(toRow),
      end: anchors.length > 1 ? toRow(anchors.at(-1)!) : blank(),
    };
  });
}

/** Mounted fresh each time the dialog opens, so its state starts from the saved trip. */
function SetupForm({ bundle, onClose }: { bundle: TripBundle; onClose: () => void }) {
  const flyTo = useUI((s) => s.flyTo);
  const qc = useQueryClient();
  const [name, setName] = useState(bundle.trip?.name ?? "Pune → Udaipur → Delhi → Pune");
  const [journeys, setJourneys] = useState<JourneyDraft[]>(() => fromBundle(bundle));
  const [car, setCar] = useState<Omit<CarDTO, "id">>(() => {
    if (!bundle.car) return DEFAULT_CAR;
    const { id: _id, ...rest } = bundle.car;
    void _id;
    return rest;
  });
  const [busy, setBusy] = useState(false);

  const patch = (key: string, p: Partial<JourneyDraft>) => setJourneys((js) => js.map((j) => (j.key === key ? { ...j, ...p } : j)));

  async function save() {
    for (const j of journeys) {
      if (!j.name.trim()) return toast.error("Every journey needs a name");
      if (!j.start.place || !j.end.place) return toast.error(`${j.name}: pick a start and an end`);
      if (j.cities.some((c) => !c.place)) return toast.error(`${j.name}: fill or remove empty cities`);
    }
    const removed = bundle.journeys.filter((bj) => !journeys.some((j) => j.id === bj.id));
    if (removed.length) {
      const lost = bundle.stops.filter((s) => s.kind !== "anchor" && removed.some((r) => r.id === s.journeyId)).length;
      if (lost && !confirm(`Removing ${removed.map((r) => r.name).join(", ")} also removes its ${lost} stop(s). You can undo afterwards. Continue?`)) return;
    }
    const pack = (r: Row) => ({ id: r.id, dwellMin: r.dwellMin, ...r.place!, address: r.place!.address ?? null });
    const payload = journeys.map((j) => ({
      id: j.id,
      name: j.name.trim(),
      departureAt: j.departure ? new Date(j.departure).toISOString() : null,
      anchors: [pack(j.start), ...j.cities.map(pack), pack(j.end)],
    }));
    setBusy(true);
    try {
      await api("/api/trip/setup", { method: "PUT", json: { name, journeys: payload, car } });
      await qc.invalidateQueries({ queryKey: ["trip"] });
      toast.success(bundle.trip ? "Trip updated" : "Trip created");
      onClose();
      flyTo({ fit: payload.flatMap((j) => j.anchors.map((a) => ({ lat: a.lat, lng: a.lng }))) });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const num = (k: keyof typeof car) => (e: React.ChangeEvent<HTMLInputElement>) => setCar({ ...car, [k]: Number(e.target.value) });

  return (
    <>
      <DialogHeader>
        <DialogTitle>Trip setup</DialogTitle>
        <DialogDescription>
          A trip is one or more journeys driven one after another, e.g. Going and Return. Each has its own start, main
          cities and end, and its own stops.
        </DialogDescription>
      </DialogHeader>

      <Field label="Trip name">
        <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
      </Field>

      {journeys.map((j, idx) => {
        const color = JOURNEY_COLORS[idx % JOURNEY_COLORS.length];
        const prev = journeys[idx - 1];
        return (
          <section key={j.key} className="space-y-2 rounded-lg border p-3" style={{ borderColor: `${color}55` }}>
            <div className="flex items-center gap-2">
              <span className="size-2.5 shrink-0 rounded-full" style={{ background: color }} />
              <Input value={j.name} onChange={(e) => patch(j.key, { name: e.target.value })} maxLength={40} className="h-7 max-w-40 font-mono text-xs uppercase tracking-wider" aria-label="Journey name" />
              <div className="ml-auto flex gap-0.5">
                {idx > 0 && (
                  <Button size="icon-xs" variant="ghost" title="Move up" onClick={() => setJourneys(swap(journeys, idx, idx - 1))}>
                    <ArrowUp />
                  </Button>
                )}
                {journeys.length > 1 && (
                  <Button size="icon-xs" variant="ghost" title="Remove journey" onClick={() => setJourneys(journeys.filter((x) => x.key !== j.key))}>
                    <Trash2 className="text-destructive" />
                  </Button>
                )}
              </div>
            </div>
            <Field label="Departure">
              <Input type="datetime-local" value={j.departure} onChange={(e) => patch(j.key, { departure: e.target.value })} />
              {idx > 0 && !j.departure && <span className="text-[11px] text-muted-foreground">Empty = leaves after {prev?.name || "the previous journey"} ends</span>}
            </Field>
            <AnchorInput icon={<Flag className="size-3.5" style={{ color }} />} label="Start" row={j.start} onChange={(r) => patch(j.key, { start: r })} />
            {j.cities.map((c, i) => (
              <AnchorInput
                key={c.key}
                icon={<MapPin className="size-3.5" style={{ color }} />}
                label={`City ${i + 1}`}
                row={c}
                onChange={(r) => patch(j.key, { cities: j.cities.map((x) => (x.key === c.key ? r : x)) })}
                actions={
                  <>
                    <Button size="icon-xs" variant="ghost" disabled={i === 0} onClick={() => patch(j.key, { cities: swap(j.cities, i, i - 1) })} aria-label="Up">
                      <ArrowUp />
                    </Button>
                    <Button size="icon-xs" variant="ghost" disabled={i === j.cities.length - 1} onClick={() => patch(j.key, { cities: swap(j.cities, i, i + 1) })} aria-label="Down">
                      <ArrowDown />
                    </Button>
                    <Button size="icon-xs" variant="ghost" onClick={() => patch(j.key, { cities: j.cities.filter((x) => x.key !== c.key) })} aria-label="Remove">
                      <Trash2 className="text-destructive" />
                    </Button>
                  </>
                }
              />
            ))}
            <AnchorInput icon={<Flag className="size-3.5" style={{ color }} />} label="End" row={j.end} onChange={(r) => patch(j.key, { end: r })} />
            <div className="flex flex-wrap gap-2">
              <Button size="xs" variant="outline" onClick={() => patch(j.key, { cities: [...j.cities, blank()] })}>
                <Plus /> Main city
              </Button>
              {prev && (
                <Button
                  size="xs"
                  variant="ghost"
                  title={`Start where ${prev.name} ends, end where it starts`}
                  onClick={() =>
                    patch(j.key, {
                      start: prev.end.place ? { ...prev.end, key: crypto.randomUUID(), id: j.start.id } : j.start,
                      end: prev.start.place ? { ...prev.start, key: crypto.randomUUID(), id: j.end.id } : j.end,
                    })
                  }
                >
                  <Repeat2 /> Reverse of {prev.name || "previous"}
                </Button>
              )}
            </div>
          </section>
        );
      })}
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          const last = journeys.at(-1);
          setJourneys([...journeys, newJourney(`Journey ${journeys.length + 1}`, last?.end.place ? last.end : null)]);
        }}
      >
        <Plus /> Add journey
      </Button>

      <section className="space-y-2">
        <div className="hud-label">car</div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Field label="Name">
            <Input value={car.name} onChange={(e) => setCar({ ...car, name: e.target.value })} />
          </Field>
          <Field label="Fuel">
            <select
              value={car.fuel}
              onChange={(e) => setCar({ ...car, fuel: e.target.value as CarDTO["fuel"] })}
              className="h-8 w-full rounded-lg border border-input bg-transparent px-2 text-sm"
            >
              <option value="petrol">Petrol</option>
              <option value="diesel">Diesel</option>
              <option value="cng">CNG</option>
              <option value="ev">EV</option>
            </select>
          </Field>
          <Field label={car.fuel === "ev" ? "Battery (kWh)" : car.fuel === "cng" ? "Tank (kg)" : "Tank (L)"}>
            <Input type="number" min={1} value={car.tankLitres} onChange={num("tankLitres")} />
          </Field>
          <Field label={car.fuel === "ev" ? "km per kWh" : car.fuel === "cng" ? "km per kg" : "Mileage (km/L)"}>
            <Input type="number" min={1} step="0.1" value={car.mileageKmpl} onChange={num("mileageKmpl")} />
          </Field>
          <Field label="Refuel at (%)">
            <Input type="number" min={5} max={50} value={car.reservePct} onChange={num("reservePct")} />
          </Field>
          <Field label="Fuel price (₹)">
            <Input type="number" min={1} step="0.5" value={car.fuelPricePerLitre} onChange={num("fuelPricePerLitre")} />
          </Field>
        </div>
      </section>

      <DialogFooter>
        <Button onClick={save} disabled={busy}>
          {busy ? "Saving…" : bundle.trip ? "Save changes" : "Create trip"}
        </Button>
      </DialogFooter>
    </>
  );
}

function swap<T>(arr: T[], i: number, j: number) {
  const next = [...arr];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="hud-label">{label}</span>
      {children}
    </label>
  );
}

function AnchorInput({
  icon,
  label,
  row,
  onChange,
  actions,
}: {
  icon: React.ReactNode;
  label: string;
  row: Row;
  onChange: (r: Row) => void;
  actions?: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-2 rounded-md border border-border p-2">
      {icon}
      <span className="w-14 shrink-0 font-mono text-[11px] text-muted-foreground">{label}</span>
      {row.place ? (
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm">{row.place.name}</div>
            {row.place.address && <div className="truncate text-[11px] text-muted-foreground">{row.place.address}</div>}
          </div>
          <Button size="xs" variant="ghost" onClick={() => onChange({ ...row, place: null })}>
            Change
          </Button>
        </div>
      ) : (
        <PlaceSearch
          className="flex-1"
          onPick={({ place, allowed }) => {
            if (!allowed) toast.warning(`${place.name} is outside the trip region`);
            onChange({ ...row, place });
          }}
        />
      )}
      {actions}
    </div>
  );
}
