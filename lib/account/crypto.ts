import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";

let cachedKey: Buffer | null = null;

function keyBytes() {
  if (cachedKey) return cachedKey;
  const secret = process.env.ACCOUNT_ENCRYPTION_KEY?.trim() || process.env.DATABASE_URL?.trim() || "mattix-dev-only";
  cachedKey = scryptSync(secret, "mattix-account", 32);
  return cachedKey;
}

export function hashSecret(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function hashCode(value: string) {
  return createHmac("sha256", keyBytes()).update(value.replace(/\s+/g, "")).digest("hex");
}

export function codeMatches(hash: string, value: string) {
  const left = Buffer.from(hash);
  const right = Buffer.from(hashCode(value));
  return left.length === right.length && timingSafeEqual(left, right);
}

export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyBytes(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}.${tag.toString("hex")}.${encrypted.toString("hex")}`;
}

export function decryptSecret(payload: string) {
  const [ivHex, tagHex, dataHex] = payload.split(".");
  if (!ivHex || !tagHex || !dataHex) return "";
  try {
    const decipher = createDecipheriv("aes-256-gcm", keyBytes(), Buffer.from(ivHex, "hex"));
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function randomCode(length = 6) {
  return Array.from({ length }, () => String(randomInt(10))).join("");
}

export function randomRecoveryCodes(count = 8) {
  return Array.from({ length: count }, () => randomBytes(5).toString("hex"));
}
