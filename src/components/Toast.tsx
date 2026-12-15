"use client";

import { createStore, useStore } from "@/lib/store";

const toastStore = createStore<{ id: number; text: string } | null>(null);
let n = 0;

export function toast(text: string) {
  const id = ++n;
  toastStore.set({ id, text });
  setTimeout(() => {
    if (toastStore.get()?.id === id) toastStore.set(null);
  }, 3200);
}

export function Toaster() {
  const t = useStore(toastStore, null);
  if (!t) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-6" role="status" aria-live="polite">
      <div key={t.id} className="pop rounded-full bg-paper px-4 py-2 text-[13.5px] font-medium text-ink shadow-2xl">{t.text}</div>
    </div>
  );
}
