import Link from "next/link";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2 select-none">
      <span className="relative grid size-6 place-items-center">
        <span className="absolute inset-0 rounded-full bg-primary/30 pulse-ring" />
        <span className="size-2.5 rounded-full bg-primary glow" />
      </span>
      {!compact && (
        <span className="font-mono text-sm font-semibold tracking-[0.2em]">
          TRIP<span className="text-primary">·</span>CONTROL
        </span>
      )}
    </Link>
  );
}
