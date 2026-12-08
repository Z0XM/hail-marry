export type LiveStatus = "driving" | "stopped" | "at_stop" | "offline" | "paused" | "never";

export type LiveMember = {
  userId: number;
  name: string;
  color: string;
  status: LiveStatus;
  /** Null when paused or never shared. Fuzzed (~2 km) on the public view if the member chose that. */
  lat: number | null;
  lng: number | null;
  fuzzed: boolean;
  accuracy: number | null;
  /** m/s */
  speed: number | null;
  heading: number | null;
  battery: number | null;
  charging: boolean | null;
  /** ms epoch of the last fix */
  at: number | null;
  /** Stop they're at, when within 300 m of one. */
  placeName: string | null;
};

export type LiveSnapshot = { members: LiveMember[]; now: number; publicLive: boolean };
