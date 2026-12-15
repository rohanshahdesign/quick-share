const TONES = ["#3a3834", "#2e3a31", "#36313f", "#3f3330", "#2d3540", "#3d3a2b"];

export function Avatar({ name, src, size = 40 }: { name: string; src?: string; size?: number }) {
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) | 0;
  return (
    <div
      className="relative shrink-0 overflow-hidden rounded-full ring-1 ring-line"
      style={{ width: size, height: size, background: TONES[Math.abs(hash) % TONES.length] }}
    >
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="" className="h-full w-full object-cover" />
      ) : (
        <span className="absolute inset-0 grid place-items-center font-mono font-medium text-paper" style={{ fontSize: size * 0.34 }}>
          {initials || "?"}
        </span>
      )}
    </div>
  );
}
