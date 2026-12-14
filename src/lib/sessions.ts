"use client";

import { DEMO_MODE, SESSION_TTL_MS } from "./config";
import { randomToken, isValidCode } from "./id";
import { supabase } from "./signal";

export interface CreatedSession {
  code: string;
  expiresAt: number;
}

export type JoinResult = "ok" | "not_found" | "expired" | "used" | "invalid" | "error";

/**
 * Creates a short-lived session. The QR / bump hand-off only ever carries the
 * random code; nothing about either person is in it.
 */
export async function createSession(): Promise<CreatedSession> {
  const code = randomToken(16);
  if (DEMO_MODE) return { code, expiresAt: Date.now() + SESSION_TTL_MS };
  const { data, error } = await supabase().rpc("create_share_session", { p_code: code });
  if (error) throw new Error(`Could not create session: ${error.message}`);
  return { code, expiresAt: new Date(data as string).getTime() };
}

/** Validates a code and marks it used, so it cannot be replayed by a third device. */
export async function joinSession(code: string): Promise<JoinResult> {
  if (!isValidCode(code)) return "invalid";
  if (DEMO_MODE) return "ok";
  const { data, error } = await supabase().rpc("join_share_session", { p_code: code });
  if (error) return "error";
  return data as JoinResult;
}

export async function endSession(code: string): Promise<void> {
  if (DEMO_MODE || !isValidCode(code)) return;
  await supabase().rpc("end_share_session", { p_code: code });
}
