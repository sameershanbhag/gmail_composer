import crypto from "node:crypto";
import { eq } from "drizzle-orm";
import { nanoid } from "nanoid";
import { db } from "@/lib/db/client";
import { sessions, tenants, users, type User } from "@/lib/db/schema";

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 30; // 30 days

// --- password hashing (scrypt, timing-safe) --------------------------------
export function hashPassword(pw: string): string {
  const salt = crypto.randomBytes(16);
  const hash = crypto.scryptSync(pw, salt, 64);
  return `scrypt$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(pw: string, stored: string | null): boolean {
  if (!stored) return false;
  const [scheme, saltB64, hashB64] = stored.split("$");
  if (scheme !== "scrypt" || !saltB64 || !hashB64) return false;
  const expected = Buffer.from(hashB64, "base64");
  const actual = crypto.scryptSync(pw, Buffer.from(saltB64, "base64"), expected.length);
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

// --- users / sessions ------------------------------------------------------
async function findUserByEmail(email: string): Promise<User | undefined> {
  const [u] = await db
    .select()
    .from(users)
    .where(eq(users.email, email))
    .limit(1);
  return u;
}

async function createSession(userId: string, tenantId: string): Promise<string> {
  const token = crypto.randomBytes(32).toString("base64url");
  await db.insert(sessions).values({
    id: token,
    userId,
    tenantId,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

export interface SessionInfo {
  token: string;
  userId: string;
  tenantId: string;
  email: string;
  name: string | null;
}

export async function getSessionInfo(token: string): Promise<SessionInfo | null> {
  const [s] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.id, token))
    .limit(1);
  if (!s || s.expiresAt < Date.now()) return null;
  const [u] = await db.select().from(users).where(eq(users.id, s.userId)).limit(1);
  if (!u) return null;
  return {
    token,
    userId: u.id,
    tenantId: s.tenantId,
    email: u.email,
    name: u.name ?? null,
  };
}

export async function deleteSession(token: string): Promise<void> {
  await db.delete(sessions).where(eq(sessions.id, token));
}

// --- sign up / sign in -----------------------------------------------------
export type AuthResult = { token: string } | { error: string };

export async function signUp(input: {
  email: string;
  password: string;
  name?: string;
}): Promise<AuthResult> {
  const email = input.email.trim().toLowerCase();
  if (!email.includes("@") || email.length < 3) {
    return { error: "Enter a valid email address." };
  }
  if (input.password.length < 8) {
    return { error: "Password must be at least 8 characters." };
  }
  if (await findUserByEmail(email)) {
    return { error: "An account with that email already exists." };
  }
  const tenantId = nanoid();
  await db
    .insert(tenants)
    .values({ id: tenantId, name: input.name?.trim() || email, plan: "free" });
  const userId = nanoid();
  await db.insert(users).values({
    id: userId,
    tenantId,
    email,
    passwordHash: hashPassword(input.password),
    name: input.name?.trim() || null,
    role: "owner",
  });
  return { token: await createSession(userId, tenantId) };
}

export async function signIn(input: {
  email: string;
  password: string;
}): Promise<AuthResult> {
  const u = await findUserByEmail(input.email.trim().toLowerCase());
  if (!u || !verifyPassword(input.password, u.passwordHash)) {
    return { error: "Invalid email or password." };
  }
  return { token: await createSession(u.id, u.tenantId) };
}
