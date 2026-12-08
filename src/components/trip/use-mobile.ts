"use client";

import { useSyncExternalStore } from "react";

const QUERY = "(max-width: 767px)";

/** Phones follow the plan; laptops edit it. Matches Tailwind's `md` breakpoint. */
export function useIsMobile() {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(QUERY);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
