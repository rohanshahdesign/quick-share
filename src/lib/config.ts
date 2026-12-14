export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

/** Without Supabase the app signals over BroadcastChannel (same browser only). */
export const DEMO_MODE = !SUPABASE_URL || !SUPABASE_ANON_KEY;

export const SESSION_TTL_MS = 5 * 60 * 1000;
export const INACTIVITY_MS = 5 * 60 * 1000;
export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB, held in memory on receipt

export function iceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"] }];
  const extra = process.env.NEXT_PUBLIC_ICE_SERVERS;
  if (extra) {
    try {
      servers.push(...(JSON.parse(extra) as RTCIceServer[]));
    } catch {
      console.warn("NEXT_PUBLIC_ICE_SERVERS is not valid JSON; ignoring");
    }
  }
  return servers;
}
