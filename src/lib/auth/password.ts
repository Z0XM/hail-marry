import "server-only";
import { randomBytes, randomInt, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const hash = await scrypt(password, salt, 32);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [algo, saltB64, hashB64] = stored.split("$");
  if (algo !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length);
  return timingSafeEqual(actual, expected);
}

/** Constant-time string compare for the env admin password. */
export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

const ADJ = [
  "amber", "brave", "calm", "dusty", "eager", "fast", "golden", "happy", "icy", "jolly",
  "keen", "lucky", "misty", "noble", "orange", "proud", "quick", "rapid", "sunny", "swift",
  "tidy", "urban", "vivid", "wild", "zesty", "royal", "desert", "lunar", "solar", "turbo",
];
const NOUN = [
  "falcon", "tiger", "camel", "peacock", "cobra", "lotus", "monsoon", "mango", "rocket", "comet",
  "panther", "eagle", "jeep", "highway", "chai", "dhaba", "fort", "palace", "lake", "dune",
  "rider", "pilot", "nomad", "ranger", "scout", "voyager", "compass", "beacon", "atlas", "nova",
];

/** e.g. "swift-camel-42" — easy to read out over the phone. */
export function humanPassword(): string {
  return `${ADJ[randomInt(ADJ.length)]}-${NOUN[randomInt(NOUN.length)]}-${randomInt(10, 100)}`;
}
