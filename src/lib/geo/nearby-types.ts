export type NearbyKind = "fuel" | "food" | "washroom" | "parking" | "atm" | "hospital" | "police" | "hotel" | "cafe";

export const NEARBY: Record<NearbyKind, { label: string; types: string[]; text: string }> = {
  fuel: { label: "Petrol", types: ["gas_station"], text: "petrol pump" },
  food: { label: "Food", types: ["restaurant"], text: "restaurant" },
  washroom: { label: "Washroom", types: ["public_bathroom"], text: "clean washroom toilet" },
  parking: { label: "Parking", types: ["parking"], text: "parking" },
  atm: { label: "ATM", types: ["atm"], text: "ATM" },
  hospital: { label: "Hospital", types: ["hospital"], text: "hospital" },
  police: { label: "Police", types: ["police"], text: "police station" },
  hotel: { label: "Hotel", types: ["lodging"], text: "hotel" },
  cafe: { label: "Café", types: ["cafe"], text: "cafe" },
};

export type NearbyPlace = {
  placeId: string;
  name: string;
  address: string | null;
  lat: number;
  lng: number;
  rating: number | null;
  ratings: number | null;
  openNow: boolean | null;
  /** Parking info from Google, when known (e.g. "free lot", "paid street"). */
  parking: string[];
  phone: string | null;
};
