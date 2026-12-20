export type ItemKind = "file" | "url" | "text" | "contact" | "location";

export interface ContactCard {
  name: string;
  avatar?: string; // small data URL
  phone?: string;
  email?: string;
  instagram?: string;
  linkedin?: string;
  website?: string;
  links?: { label: string; url: string }[];
}

export interface GeoPoint {
  lat: number;
  lng: number;
  accuracy?: number;
}

/** Metadata that travels over the wire. Never contains file bytes. */
export interface WireItem {
  id: string;
  kind: ItemKind;
  name: string;
  size?: number;
  mime?: string;
  /** Small JPEG data URL for images/videos, generated on the sender. */
  preview?: string;
  text?: string;
  url?: string;
  contact?: ContactCard;
  location?: GeoPoint;
}

/** An item in the local tray. Files keep their original File object. */
export interface ShareItem extends WireItem {
  file?: File;
}

export interface PeerMeta {
  peerId: string;
  name: string;
  avatar?: string;
  joinedAt: number;
}

export type SessionStatus =
  | "creating"
  | "waiting"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "transferring"
  | "completed"
  | "expired"
  | "disconnected"
  | "full"
  | "error";

export type TransferStatus =
  | "awaiting" // sender: waiting for receiver's decision
  | "pending" // receiver: needs my decision
  | "rejected"
  | "queued"
  | "transferring"
  | "done"
  | "failed";

export interface Transfer {
  item: WireItem;
  direction: "out" | "in";
  status: TransferStatus;
  progress: number; // 0..1
  /** Bytes per second while transferring. */
  rate?: number;
  /** Why it failed, in plain words, when we know. */
  note?: string;
  /** Receiver: object URL of the assembled file. */
  blobUrl?: string;
  at: number;
}
