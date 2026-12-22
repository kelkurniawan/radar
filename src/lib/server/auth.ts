import {
  createHmac,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
  timingSafeEqual,
} from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { apiError } from "@/lib/server/http";
import {
  generateUserCode,
  normalizeBirthDate,
  normalizePhone,
  normalizeUserCode,
} from "@/lib/server/identity";
import {
  getDataDir,
  readStoreData,
  withStoreTransaction,
  type StoredUser,
} from "@/lib/server/store";
import type { PublicUser } from "@/types/auth";

export const SESSION_COOKIE_NAME = "radar_session";
export const SESSION_TTL_SECONDS = 60 * 60 * 24 * 7;

const SCRYPT_KEY_LENGTH = 64;
const SCRYPT_SALT_BYTES = 16;
const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_LENGTH = 200;
const EMAIL_MAX_LENGTH = 254;
const NAME_MIN_LENGTH = 2;
const NAME_MAX_LENGTH = 80;
const HOME_AREA_MIN_LENGTH = 2;
const HOME_AREA_MAX_LENGTH = 80;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function scryptAsync(password: string, salt: Buffer, keyLength: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, (error, derivedKey) => {
      if (error) reject(error);
      else resolve(derivedKey);
    });
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SCRYPT_SALT_BYTES);
  const derived = await scryptAsync(password, salt, SCRYPT_KEY_LENGTH);
  return `scrypt$${salt.toString("base64")}$${derived.toString("base64")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const salt = Buffer.from(parts[1], "base64");
  const expected = Buffer.from(parts[2], "base64");
  if (salt.length === 0 || expected.length === 0) return false;
  try {
    const actual = await scryptAsync(password, salt, expected.length);
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

/**
 * AUTH_SECRET from the environment wins. Without it, a random secret is generated once and kept in the
 * data directory (mode 0600) so local deploys work and sessions survive restarts. Never a hardcoded value.
 */
export async function getAuthSecret(): Promise<string> {
  const fromEnv = process.env.AUTH_SECRET?.trim();
  if (fromEnv) return fromEnv;

  const dir = getDataDir();
  const secretFile = path.join(dir, "auth-secret");
  let existing: string | null = null;
  let fileExists = false;
  try {
    const value = (await fs.readFile(secretFile, "utf8")).trim();
    fileExists = true;
    if (value.length >= 32) existing = value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  if (existing) return existing;

  const generated = randomBytes(32).toString("hex");
  await fs.mkdir(dir, { recursive: true });
  if (fileExists) {
    // Present but too short: replace it with a proper secret.
    await fs.writeFile(secretFile, `${generated}\n`, { encoding: "utf8", mode: 0o600 });
    return generated;
  }
  try {
    await fs.writeFile(secretFile, `${generated}\n`, { encoding: "utf8", mode: 0o600, flag: "wx" });
    return generated;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") {
      const raced = (await fs.readFile(secretFile, "utf8")).trim();
      if (raced.length >= 32) return raced;
    }
    throw error;
  }
}

export interface SessionPayload {
  sub: string;
  exp: number;
  userCode?: string;
  name?: string;
  email?: string;
  phone?: string;
  birthDate?: string;
  homeArea?: string;
  home?: PublicUser["home"];
  work?: PublicUser["work"];
  alertRadiusKm?: number;
}

export interface SessionProfile {
  userCode?: string;
  name: string;
  email?: string;
  phone?: string | null;
  birthDate?: string | null;
  homeArea: string;
  home?: PublicUser["home"];
  work?: PublicUser["work"];
  alertRadiusKm?: number;
}

function signPayload(payload: string, secret: string): string {
  return createHmac("sha256", secret).update(payload).digest("base64url");
}

export async function createSessionToken(
  userId: string,
  now: number = Date.now(),
  profile?: SessionProfile,
): Promise<string> {
  const payload: SessionPayload = {
    sub: userId,
    exp: Math.floor(now / 1000) + SESSION_TTL_SECONDS,
  };
  if (profile) {
    if (profile.userCode) payload.userCode = normalizeUserCode(profile.userCode, userId);
    payload.name = profile.name;
    payload.homeArea = profile.homeArea;
    if (profile.email) payload.email = profile.email;
    if (profile.phone) payload.phone = profile.phone;
    if (profile.birthDate) payload.birthDate = profile.birthDate;
    if (profile.home) payload.home = profile.home;
    if (profile.work) payload.work = profile.work;
    if (typeof profile.alertRadiusKm === "number") payload.alertRadiusKm = profile.alertRadiusKm;
  }
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const signature = signPayload(encoded, await getAuthSecret());
  return `${encoded}.${signature}`;
}

export async function verifySessionToken(
  token: string,
  now: number = Date.now(),
): Promise<SessionPayload | null> {
  if (typeof token !== "string" || token.length === 0 || token.length > 2048) return null;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return null;
  const encoded = token.slice(0, dot);
  const signature = token.slice(dot + 1);
  if (!signature) return null;

  const expected = signPayload(encoded, await getAuthSecret());
  const providedBuf = Buffer.from(signature, "utf8");
  const expectedBuf = Buffer.from(expected, "utf8");
  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const { sub, exp, userCode, name, email, phone, birthDate, homeArea, home, work, alertRadiusKm } =
    parsed as Record<string, unknown>;
  if (typeof sub !== "string" || sub.length === 0) return null;
  if (typeof exp !== "number" || !Number.isFinite(exp)) return null;
  if (exp * 1000 <= now) return null;
  const payload: SessionPayload = { sub, exp, userCode: normalizeUserCode(userCode, sub) };
  if (typeof name === "string" && name.length > 0 && name.length <= NAME_MAX_LENGTH) payload.name = name;
  if (typeof email === "string" && email.length > 0 && email.length <= EMAIL_MAX_LENGTH) {
    payload.email = email;
  }
  const sessionPhone = normalizePhone(phone);
  if (sessionPhone) payload.phone = sessionPhone;
  const sessionBirthDate = normalizeBirthDate(birthDate, new Date(now));
  if (sessionBirthDate) payload.birthDate = sessionBirthDate;
  if (
    typeof homeArea === "string" &&
    homeArea.length > 0 &&
    homeArea.length <= HOME_AREA_MAX_LENGTH
  ) {
    payload.homeArea = homeArea;
  }
  const homePlace = parseSessionPlace(home);
  if (homePlace) payload.home = homePlace;
  const workPlace = parseSessionPlace(work);
  if (workPlace) payload.work = workPlace;
  if (
    typeof alertRadiusKm === "number" &&
    Number.isFinite(alertRadiusKm) &&
    alertRadiusKm >= 1 &&
    alertRadiusKm <= 25
  ) {
    payload.alertRadiusKm = Math.round(alertRadiusKm);
  }
  return payload;
}

function parseSessionPlace(raw: unknown): PublicUser["home"] {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return null;
  const { label, lat, lng } = raw as Record<string, unknown>;
  if (typeof label !== "string" || label.trim().length === 0 || label.length > 120) return null;
  if (typeof lat !== "number" || !Number.isFinite(lat) || Math.abs(lat) > 90) return null;
  if (typeof lng !== "number" || !Number.isFinite(lng) || Math.abs(lng) > 180) return null;
  return { label: label.trim(), lat, lng };
}

export function parseCookieHeader(header: string | null | undefined): Map<string, string> {
  const cookies = new Map<string, string>();
  if (!header) return cookies;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (!name) continue;
    let value = part.slice(index + 1).trim();
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
      value = value.slice(1, -1);
    }
    try {
      cookies.set(name, decodeURIComponent(value));
    } catch {
      cookies.set(name, value);
    }
  }
  return cookies;
}

export function getSessionTokenFromRequest(request: Request): string | null {
  const token = parseCookieHeader(request.headers.get("cookie")).get(SESSION_COOKIE_NAME);
  return token && token.length > 0 ? token : null;
}

function isHttpsRequest(request: Request): boolean {
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function serializeSessionCookie(token: string, request: Request): string {
  const secure = isHttpsRequest(request) ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_TTL_SECONDS}${secure}`;
}

export function serializeClearSessionCookie(request: Request): string {
  const secure = isHttpsRequest(request) ? "; Secure" : "";
  return `${SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:00 GMT${secure}`;
}

export async function createSessionCookieHeader(
  user:
    | Pick<
        PublicUser,
        "id" | "name" | "homeArea" | "home" | "work" | "alertRadiusKm" | "userCode" | "email" | "phone" | "birthDate"
      >
    | string,
  request: Request,
  now: number = Date.now(),
): Promise<string> {
  const userId = typeof user === "string" ? user : user.id;
  const profile =
    typeof user === "string"
      ? undefined
      : {
          userCode: user.userCode,
          name: user.name,
          email: user.email,
          phone: user.phone ?? null,
          birthDate: user.birthDate ?? null,
          homeArea: user.homeArea,
          home: user.home ?? null,
          work: user.work ?? null,
          alertRadiusKm: user.alertRadiusKm ?? 5,
        };
  return serializeSessionCookie(await createSessionToken(userId, now, profile), request);
}

export function toPublicUser(user: StoredUser): PublicUser {
  return {
    id: user.id,
    userCode: user.userCode,
    name: user.name,
    email: user.email,
    phone: user.phone ?? null,
    birthDate: user.birthDate ?? null,
    homeArea: user.homeArea,
    home: user.home ?? null,
    work: user.work ?? null,
    alertRadiusKm: user.alertRadiusKm ?? 5,
    createdAt: user.createdAt,
  };
}

/** Display-only viewer rebuilt from a verified session token when the file store is unavailable (e.g. serverless). */
export function toFallbackPublicUser(payload: SessionPayload): PublicUser | null {
  if (!payload.name) return null;
  return {
    id: payload.sub,
    userCode: payload.userCode ?? normalizeUserCode(undefined, payload.sub),
    name: payload.name,
    email: payload.email ?? "",
    phone: payload.phone ?? null,
    birthDate: payload.birthDate ?? null,
    homeArea: payload.homeArea ?? "",
    home: payload.home ?? null,
    work: payload.work ?? null,
    alertRadiusKm: payload.alertRadiusKm ?? 5,
    createdAt: "",
  };
}

/** Verified session payload without touching the file store. Works on serverless where data may be ephemeral. */
export async function getSessionPayloadFromRequest(request: Request): Promise<SessionPayload | null> {
  const token = getSessionTokenFromRequest(request);
  if (!token) return null;
  return verifySessionToken(token);
}

export async function getCurrentUserFromRequest(request: Request): Promise<StoredUser | null> {
  const token = getSessionTokenFromRequest(request);
  if (!token) return null;
  const payload = await verifySessionToken(token);
  if (!payload) return null;
  const data = await readStoreData();
  return data.users.find((user) => user.id === payload.sub) ?? null;
}

type FieldResult<T> = { ok: true; value: T } | { ok: false; error: ReturnType<typeof apiError> };

function invalidField(field: string, message: string): { ok: false; error: ReturnType<typeof apiError> } {
  return { ok: false, error: apiError(400, "VALIDATION_ERROR", message, field) };
}

export function validateName(raw: unknown): FieldResult<string> {
  if (typeof raw !== "string") return invalidField("name", "Nama wajib diisi.");
  const value = raw.trim();
  if (value.length < NAME_MIN_LENGTH || value.length > NAME_MAX_LENGTH) {
    return invalidField("name", `Nama harus ${NAME_MIN_LENGTH}–${NAME_MAX_LENGTH} karakter.`);
  }
  return { ok: true, value };
}

export function validateEmail(raw: unknown): FieldResult<string> {
  if (typeof raw !== "string") return invalidField("email", "Email wajib diisi.");
  const value = raw.trim().toLowerCase();
  if (value.length > EMAIL_MAX_LENGTH || !EMAIL_PATTERN.test(value)) {
    return invalidField("email", "Masukkan alamat email yang valid.");
  }
  return { ok: true, value };
}

export function validatePassword(raw: unknown): FieldResult<string> {
  if (typeof raw !== "string") return invalidField("password", "Kata sandi wajib diisi.");
  if (raw.length < PASSWORD_MIN_LENGTH || raw.length > PASSWORD_MAX_LENGTH) {
    return invalidField(
      "password",
      `Kata sandi harus ${PASSWORD_MIN_LENGTH}–${PASSWORD_MAX_LENGTH} karakter.`,
    );
  }
  return { ok: true, value: raw };
}

export function validateHomeArea(raw: unknown): FieldResult<string> {
  if (typeof raw !== "string") return invalidField("homeArea", "Area rumah wajib diisi.");
  const value = raw.trim();
  if (value.length < HOME_AREA_MIN_LENGTH || value.length > HOME_AREA_MAX_LENGTH) {
    return invalidField("homeArea", `Area rumah harus ${HOME_AREA_MIN_LENGTH}–${HOME_AREA_MAX_LENGTH} karakter.`);
  }
  return { ok: true, value };
}

export async function signUpUser(body: Record<string, unknown>, now: Date = new Date()): Promise<PublicUser> {
  const name = validateName(body.name);
  if (!name.ok) throw name.error;
  const email = validateEmail(body.email);
  if (!email.ok) throw email.error;
  const password = validatePassword(body.password);
  if (!password.ok) throw password.error;
  const homeArea = validateHomeArea(body.homeArea);
  if (!homeArea.ok) throw homeArea.error;

  const passwordHash = await hashPassword(password.value);
  const stored = await withStoreTransaction((data) => {
    const taken = data.users.some((user) => user.email === email.value);
    if (taken) {
      throw apiError(409, "EMAIL_TAKEN", "Email ini sudah terdaftar. Silakan masuk.", "email");
    }
    let userCode = generateUserCode();
    while (data.users.some((candidate) => candidate.userCode === userCode)) {
      userCode = generateUserCode();
    }
    const user: StoredUser = {
      id: randomUUID(),
      userCode,
      name: name.value,
      email: email.value,
      passwordHash,
      homeArea: homeArea.value,
      createdAt: now.toISOString(),
    };
    data.users.push(user);
    return user;
  });
  return toPublicUser(stored);
}

function invalidCredentials() {
  return apiError(401, "INVALID_CREDENTIALS", "Email atau kata sandi tidak cocok.");
}

export async function authenticateUser(body: Record<string, unknown>): Promise<PublicUser> {
  const emailRaw = body.email;
  const passwordRaw = body.password;
  if (typeof emailRaw !== "string" || !emailRaw.trim()) {
    throw apiError(400, "VALIDATION_ERROR", "Email wajib diisi.", "email");
  }
  if (typeof passwordRaw !== "string" || passwordRaw.length === 0) {
    throw apiError(400, "VALIDATION_ERROR", "Kata sandi wajib diisi.", "password");
  }
  const email = emailRaw.trim().toLowerCase();
  if (email.length > EMAIL_MAX_LENGTH || passwordRaw.length > PASSWORD_MAX_LENGTH) {
    throw invalidCredentials();
  }
  const data = await readStoreData();
  const user = data.users.find((candidate) => candidate.email === email);
  if (!user) throw invalidCredentials();
  const valid = await verifyPassword(passwordRaw, user.passwordHash);
  if (!valid) throw invalidCredentials();
  return toPublicUser(user);
}

export interface ProfileUpdate {
  name?: string;
  email?: string;
  phone?: string | null;
  birthDate?: string | null;
  home?: PublicUser["home"];
  work?: PublicUser["work"];
  alertRadiusKm?: number;
}

/** Persists profile/personalisation on the stored user. Returns null when the store has no such user. */
export async function updateUserProfile(
  userId: string,
  update: ProfileUpdate,
): Promise<StoredUser | null> {
  return withStoreTransaction((data) => {
    const user = data.users.find((candidate) => candidate.id === userId);
    if (!user) return null;
    if (update.name !== undefined) user.name = update.name;
    if (update.email !== undefined) {
      const taken = data.users.some(
        (candidate) => candidate.id !== userId && candidate.email === update.email,
      );
      if (taken) {
        throw apiError(409, "EMAIL_TAKEN", "Email ini sudah dipakai akun lain.", "email");
      }
      user.email = update.email;
    }
    if (update.phone !== undefined) user.phone = update.phone ?? undefined;
    if (update.birthDate !== undefined) user.birthDate = update.birthDate ?? undefined;
    if (update.home !== undefined) user.home = update.home;
    if (update.work !== undefined) user.work = update.work;
    if (typeof update.alertRadiusKm === "number") user.alertRadiusKm = update.alertRadiusKm;
    return user;
  });
}

export interface PasswordAccountSummary {
  userId: string;
  email: string;
  name: string;
}

/** Looks up the account id for password reset without exposing the record. */
export async function findAccountByEmail(email: string): Promise<PasswordAccountSummary | null> {
  const data = await readStoreData();
  const user = data.users.find((candidate) => candidate.email === email);
  return user ? { userId: user.id, email: user.email, name: user.name } : null;
}
