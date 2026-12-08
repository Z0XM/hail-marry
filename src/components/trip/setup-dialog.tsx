"use client";

import { useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowUp, Flag, MapPin, Plus, Trash2 } from "lucide-react";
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

type Row = { key: string; id?: number; place: PlaceSummary | null; dwellMin?: number };

const toRow = (s: StopDTO): Row => ({
  key: `s${s.id}`,
  id: s.id,
  dwellMin: s.dwellMin,
  place: { placeId: s.placeId, name: s.name, address: s.address, lat: s.lat, lng: s.lng, state: null },
});
const blank = (): Row => ({ key: crypto.randomUUID(), place: null });
const same = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) =>
  Math.abs(a.lat - b.lat) < 1e-4 && Math.abs(a.lng - b.lng) < 1e-4;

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

/** Mounted fresh each time the dialog opens, so its state starts from the saved trip. */
function SetupForm({ bundle, onClose }: { bundle: TripBundle; onClose: () => void }) {
  const flyTo = useUI((s) => s.flyTo);
  const qc = useQueryClient();
  const anchors0 = bundle.stops.filter((s) => s.kind === "anchor");
  const has = anchors0.length >= 2;
  const [name, setName] = useState(bundle.trip?.name ?? "Pune → Udaipur → Delhi → Pune");
  const [departure, setDeparture] = useState(toLocalInput(bundle.trip?.departureAt ?? null));
  const [start, setStart] = useState<Row>(() => (has ? toRow(anchors0[0]) : blank()));
  const [cities, setCities] = useState<Row[]>(() => (has ? anchors0.slice(1, -1).map(toRow) : []));
  const [end, setEnd] = useState<Row>(() => (has ? toRow(anchors0.at(-1)!) : blank()));
  const [roundTrip, setRoundTrip] = useState(has ? same(anchors0[0], anchors0.at(-1)!) : true);
  const [car, setCar] = useState<Omit<CarDTO, "id">>(() => {
    if (!bundle.car) return DEFAULT_CAR;
    const { id: _id, ...rest } = bundle.car;
    void _id;
    return rest;
  });
  const [busy, setBusy] = useState(false);

  async function save() {
    if (!start.place) return toast.error("Pick a start");
    if (!roundTrip && !end.place) return toast.error("Pick an end");
    if (cities.some((c) => !c.place)) return toast.error("Fill or remove empty cities");
    const pack = (r: Row) => ({ id: r.id, dwellMin: r.dwellMin, ...r.place!, address: r.place!.address ?? null });
    const finalEnd = roundTrip ? { ...pack(start), id: end.id !== start.id ? end.id : undefined } : pack(end);
    const anchors = [pack(start), ...cities.map(pack), finalEnd];
    setBusy(true);
    try {
      await api("/api/trip/setup", {
        method: "PUT",
        json: { name, departureAt: departure ? new Date(departure).toISOString() : null, anchors, car },
      });
      await qc.invalidateQueries({ queryKey: ["trip"] });
      toast.success(bundle.trip ? "Trip updated" : "Trip created");
      onClose();
      flyTo({ fit: anchors.map((a) => ({ lat: a.lat, lng: a.lng })) });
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
          <DialogDescription>The skeleton of the journey. Stops you add later are slotted between these.</DialogDescription>
        </DialogHeader>

        <section className="grid gap-3 sm:grid-cols-2">
          <Field label="Trip name">
            <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
          </Field>
          <Field label="Departure">
            <Input type="datetime-local" value={departure} onChange={(e) => setDeparture(e.target.value)} />
          </Field>
        </section>

        <section className="space-y-2">
          <div className="hud-label">route skeleton</div>
          <AnchorInput icon={<Flag className="size-3.5 text-primary" />} label="Start" row={start} onChange={setStart} />
          {cities.map((c, i) => (
            <AnchorInput
              key={c.key}
              icon={<MapPin className="size-3.5 text-primary" />}
              label={`City ${i + 1}`}
              row={c}
              onChange={(r) => setCities(cities.map((x) => (x.key === c.key ? r : x)))}
              actions={
                <>
                  <Button size="icon-xs" variant="ghost" disabled={i === 0} onClick={() => setCities(swap(cities, i, i - 1))} aria-label="Up">
                    <ArrowUp />
                  </Button>
                  <Button size="icon-xs" variant="ghost" disabled={i === cities.length - 1} onClick={() => setCities(swap(cities, i, i + 1))} aria-label="Down">
                    <ArrowDown />
                  </Button>
                  <Button size="icon-xs" variant="ghost" onClick={() => setCities(cities.filter((x) => x.key !== c.key))} aria-label="Remove">
                    <Trash2 className="text-destructive" />
                  </Button>
                </>
              }
            />
          ))}
          <Button size="sm" variant="outline" onClick={() => setCities([...cities, blank()])}>
            <Plus /> Add main city
          </Button>
          <label className="flex items-center gap-2 pt-1 text-sm">
            <input type="checkbox" checked={roundTrip} onChange={(e) => setRoundTrip(e.target.checked)} className="accent-[#FF6A00]" />
            Round trip (end back at the start)
          </label>
          {!roundTrip && <AnchorInput icon={<Flag className="size-3.5 text-primary" />} label="End" row={end} onChange={setEnd} />}
        </section>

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
