import Link from "next/link";

export function Problem({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <h1 className="max-w-xs text-[34px] font-medium leading-[0.95] tracking-[-0.045em]">{title}</h1>
      <p className="max-w-xs text-[15px] leading-relaxed text-mute">{body}</p>
      <Link href="/" className="btn btn-primary mt-5 px-6 py-3">
        Back home
      </Link>
    </div>
  );
}
