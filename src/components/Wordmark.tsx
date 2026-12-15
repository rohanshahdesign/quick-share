/** "tap." with the signal-coloured contact dot. */
export function Wordmark({ className = "" }: { className?: string }) {
  return (
    <span className={`text-[22px] font-semibold leading-none tracking-[-0.06em] ${className}`}>
      tap<span className="text-signal">.</span>
    </span>
  );
}
