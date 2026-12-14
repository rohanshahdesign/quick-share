const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** Cryptographically random, URL-safe token. 16 chars ≈ 92 bits. */
export function randomToken(length = 16): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = "";
  for (const b of bytes) out += ALPHABET[b % ALPHABET.length];
  return out;
}

/**
 * A random id for this tab only. It is not persisted across visits, so it
 * can't be used to recognise a device later.
 */
export function tabPeerId(): string {
  if (typeof window === "undefined") return "ssr";
  const key = "tap.peerId";
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = randomToken(12);
    sessionStorage.setItem(key, id);
  }
  return id;
}

export function isValidCode(code: string): boolean {
  return /^[A-Za-z0-9]{12,64}$/.test(code);
}
