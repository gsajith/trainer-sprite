// Tells whether a photo was drawn before, without keeping the photo (ADR 0002).
import { createHmac } from "node:crypto";

/** Too short a secret could be guessed, and the fingerprint would then be as good as a plain hash. */
export const canFingerprint = () => (process.env.PHOTO_FINGERPRINT_SECRET ?? "").length >= 32;

/** Whose earlier sprites a repeated photo finds: only the visitor's own. To share them across the site, return the same text for everyone. */
const sharedBy = (visitor: string) => visitor;

/** An HMAC, so whoever holds the same file and the database still can't tell that it was uploaded. The visitor is a browserKey. */
export const fingerprint = (photo: Buffer, visitor: string) =>
  createHmac("sha256", process.env.PHOTO_FINGERPRINT_SECRET!).update(`${sharedBy(visitor)}:`).update(photo).digest("hex");
