# Tap: share anything by touching phones

A mobile-first web app (PWA) for sharing between two people standing together.
Put a link, an Instagram post, photos, files, your contact card or your location
in the tray, then **hold the phones together and tap them**. They pair, and the
content goes directly from one device to the other.

This is Phase 1 (Web MVP) of the PRD: Next.js + TypeScript + Tailwind,
Supabase Realtime for signalling, WebRTC data channels for transfer.

## How the "touch phones" pairing works

Browsers can't do phone-to-phone NFC. Web NFC only reads and writes tags, and
Android Beam is gone. So Tap uses the accelerometer, the way the old Bump app did:

1. While the home screen is open, the phone listens to `devicemotion` and joins a
   "bump lobby" realtime channel.
2. Tapping two phones together gives a short, sharp spike in acceleration. The
   detector requires the phone to have been still just before the spike, so
   walking and shaking don't count (`src/lib/motion.ts`).
3. Each phone broadcasts "I bumped" to the lobby with self-echo on. Both its own
   echo and the other phone's bump pass through the same relay, so we compare
   **arrival times on our own clock** and need no clock sync between phones. Two
   bumps within 700 ms are a match. If more than one phone matches, we ask you to
   try again (`src/lib/bump.ts`).
4. The phone with the lower random id creates a single-use session and hands the
   code to the other phone. Both open the room and connect over WebRTC.

No sensor (desktop, or permission denied)? **Both tap the circle at the same
moment.** It uses the same matching. **Show QR / Scan QR** is the fallback the
PRD asks for.

### Sharing from other apps

Install the PWA (Chrome menu → *Install app*). **Tap** then appears in Android's
share sheet (Web Share Target in `src/app/manifest.ts` + `public/sw.js`). From
Instagram, Chrome, YouTube or Photos: *Share → Tap*. The item lands in your tray,
so you only have to tap phones.

## Running it

```bash
npm install
npm run dev            # http://localhost:3000
```

With no environment variables the app runs in **demo mode**: signalling uses
`BroadcastChannel`, so two tabs of the same browser can pair with each other.
Tap both orbs within about half a second, or use Show QR in one tab and open the
`/j/…` link in the other. This is enough to try the whole flow on one computer.

### Real phones (Supabase)

1. Create a Supabase project.
2. Run `supabase/migrations/0001_share_sessions.sql` in the SQL editor, or use
   `supabase db push`. It creates a `share_sessions` table that clients can't
   read directly (RLS is on and there are no policies). They can only call three
   `security definer` functions: create, join (single use) and end.
3. Copy `.env.example` to `.env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL` and
   `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
4. Deploy over HTTPS, for example on Vercel. Motion sensors, the camera, the
   clipboard and service workers all need a secure context.

Optional: set `NEXT_PUBLIC_ICE_SERVERS` to a TURN server for networks where a
direct connection fails. Without TURN, links, text, cards and locations still
get through (they are relayed over signalling), but files need the direct
channel.

## Architecture

```
Phone A ──┐                                   ┌── Phone B
          │  Supabase Realtime                │
          ├─ bump lobby (random ids only) ────┤
          ├─ room:<code> presence + SDP/ICE ──┤
          │  Postgres: share_sessions          │
          │  (code, timestamps, status)        │
          └──────── WebRTC data channel ───────┘
                 (DTLS-encrypted, direct)
```

| Path | What it is |
| --- | --- |
| `src/app/page.tsx` | Home: tray, bump orb, QR buttons |
| `src/app/s/[code]` | Shared space: incoming offers (accept/decline), progress, received items |
| `src/app/j/[code]` | Validates a scanned code (single use, 5 min), then enters the room |
| `src/app/scan` | In-app QR scanner (`BarcodeDetector`, falling back to jsQR) |
| `src/app/profile` | Contact card, with a switch for each field |
| `src/app/share` | Share-sheet landing page |
| `src/lib/room.ts` | Two-person room: presence, WebRTC, transfer protocol, relay fallback, inactivity expiry |
| `src/lib/signal.ts` | Signalling transport (Supabase, or BroadcastChannel in demo mode) |

Transfer protocol: the sender sends `offer` with metadata and a small thumbnail.
The receiver replies with `decide` (accept/decline per item). Accepted files then
stream as 64 KB chunks with backpressure, and the receiver confirms with
`received`. Both directions run at once over the same channel. If the connection
drops mid-transfer, the item is marked failed and can be retried.

## Privacy

- The browser only sees what you pick. It never gets gallery or contacts access.
- Files never touch the server. Only session codes and timestamps are stored,
  and those are cleaned up automatically.
- Nothing is saved or opened without the receiver accepting it first.
- Peer ids are random per tab, kept in `sessionStorage`, and never persisted.
- You're only discoverable in the bump lobby while the home screen is open, and
  the lobby only ever sees random ids.
- Rooms hold two people. A third device is turned away.

## Known limits (MVP)

- **Thresholds need real-device tuning.** The bump threshold (13 m/s²) and the
  700 ms window are starting values. They're set in `motion.ts` and `bump.ts`.
- **iOS:** the motion permission prompt is handled, but iOS has no Web Share
  Target. Out of scope per the PRD (Chrome on Android is the target).
- Received files are kept in memory until saved, so very large videos depend on
  the phone's RAM.
- The bump lobby is one global channel. At scale, shard it (for example by
  coarse region) and add server-side rate limiting.
- QR codes are single use. If the person who joined reloads the page, they
  rejoin with the same link and are not re-validated, but the two-person limit
  still applies.

## MVP acceptance criteria

| Criterion | Where |
| --- | --- |
| Create a session | Tap pairing or Show QR → `createSession` |
| Join by scanning a QR | `/scan` or the phone camera → `/j/[code]` |
| Both see connected status | Room header (peer, status, lock icon when direct) |
| Multiple files | Photos/Files pickers (`multiple`) |
| Text and URLs | Paste, Link/text sheet, share sheet |
| Preview and approve incoming | Offer card with thumbnails, Accept/Decline (per item or all) |
| Direct device-to-device transfer | WebRTC data channel |
| Progress and failure states | Progress bar, %, Failed/Retry |
| Both directions | Either side can add items at any time |
| Expiry and cleanup | 5-min single-use codes, 5-min inactivity, rows deleted |
