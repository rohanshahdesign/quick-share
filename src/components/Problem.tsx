import Link from "next/link";

export function Problem({ title, body }: { title: string; body: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 text-center">
      <h1 className="text-xl font-semibold">{title}</h1>
      <p className="max-w-xs text-[15px] text-mute">{body}</p>
      <Link href="/" className="mt-4 rounded-2xl bg-white px-6 py-3 font-semibold text-black">
        Back home
      </Link>
    </div>
  );
}
