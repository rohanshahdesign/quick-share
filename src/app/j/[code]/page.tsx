"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Problem } from "@/components/Problem";
import { joinSession, type JoinResult } from "@/lib/sessions";

const COPY: Record<Exclude<JoinResult, "ok">, [string, string]> = {
  not_found: ["Session not found", "This code doesn't exist. Ask them to show a new QR code."],
  expired: ["This code has expired", "QR codes only last 5 minutes. Ask them to show a new one."],
  used: ["This code was already used", "Each code works for one person only. Ask for a fresh one."],
  invalid: ["That link isn't valid", "Ask for a fresh QR code, or tap phones again."],
  error: ["Couldn't reach the server", "Check your internet connection and try again."],
};

/** Validates a scanned code before entering the room. */
export default function Join() {
  const { code } = useParams<{ code: string }>();
  const router = useRouter();
  const [result, setResult] = useState<JoinResult | null>(null);

  useEffect(() => {
    let live = true;
    joinSession(code).then((r) => {
      if (!live) return;
      if (r === "ok") router.replace(`/s/${code}`);
      else setResult(r);
    });
    return () => {
      live = false;
    };
  }, [code, router]);

  if (!result || result === "ok")
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4">
        <div className="relative h-16 w-16">
          <span className="ring ring-fast absolute inset-0 rounded-full border border-accent" />
          <span className="absolute inset-3 rounded-full bg-gradient-to-br from-accent to-accent2" />
        </div>
        <p className="text-white/80">Joining…</p>
      </div>
    );
  const [title, body] = COPY[result];
  return <Problem title={title} body={body} />;
}
