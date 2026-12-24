const WIRES = [
  'M60 40 V360',
  'M60 90 H150 M174 90 H396',
  'M60 170 H150 M174 170 H270 V130 H396',
  'M60 250 H150 M174 250 H396',
  'M60 330 H150 M174 330 H270 V290 H396',
  'M270 330 H396',
];
/** Circuit breakers stand open across the gap in each wire. */
const BREAKERS = [90, 170, 250, 330];
/** Lamps: a circle with a cross, as on any wiring plan. */
const LAMPS = [90, 130, 250];
const SOCKETS = [290, 330];

/** A single-line wiring plan with current running through it: the trade both apps serve. Login page only. */
export function Circuit({ className }: { className?: string }) {
  return (
    <svg aria-hidden viewBox="40 20 400 360" fill="none" strokeWidth={1.5} className={className}>
      <g className="stroke-sidebar-muted/50">
        {WIRES.map((d) => (
          <path key={d} d={d} />
        ))}
        {BREAKERS.map((y) => (
          <path key={y} d={`M150 ${String(y)} L172 ${String(y - 10)}`} />
        ))}
      </g>
      <g className="stroke-primary" strokeWidth={2.5} strokeLinecap="round">
        {WIRES.map((d, i) => (
          <path
            key={d}
            d={d}
            pathLength={100}
            className="current"
            style={{ animationDelay: `${String(i * 0.25)}s` }}
          />
        ))}
      </g>
      <g className="fill-sidebar stroke-sidebar-foreground">
        <rect x={48} y={28} width={24} height={24} />
        {LAMPS.map((y) => (
          <g key={y}>
            <circle cx={410} cy={y} r={14} />
            <path d={`M400 ${String(y - 10)} l20 20 M420 ${String(y - 10)} l-20 20`} />
          </g>
        ))}
        {SOCKETS.map((y) => (
          <path key={y} d={`M396 ${String(y - 12)} v24 a12 12 0 0 0 0 -24 M408 ${String(y)} h12`} />
        ))}
      </g>
    </svg>
  );
}
