import "dotenv/config";
import express from "express";
import crypto from "node:crypto";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const HOST = "0.0.0.0";
const IS_PROD = process.env.NODE_ENV === "production";

// Initialize shared server-side Gemini client
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { "User-Agent": "aistudio-build" } },
  });
}

// Audio transcription (gemini-3.5-transcribe) requires v1beta (SDK 3.0+ defaults to v1).
let cachedAudioAi: GoogleGenAI | null = null;
let cachedAudioAiKey = "";

function getAudioGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) return null;
  if (!cachedAudioAi || cachedAudioAiKey !== apiKey) {
    cachedAudioAi = new GoogleGenAI({
      apiKey,
      apiVersion: "v1beta",
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    cachedAudioAiKey = apiKey;
  }
  return cachedAudioAi;
}

// Keep a bounded recent Telegram event log in server memory so the dashboard can show live webhook sync.
interface TelegramEvent {
  id: string;
  direction: "in" | "out";
  sender: string;
  text: string;
  timestamp: string;
  status: string;
}

const telegramEvents: TelegramEvent[] = [];
const TELEGRAM_EVENT_LIMIT = 40;

interface ImageEditSettings {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  preset: "none" | "sage" | "editorial" | "bw" | "warm" | "crisp";
  aspectRatio: "original" | "1:1" | "4:5" | "16:9" | "9:16";
  overlayText: string;
}

interface TelegramMediaItem {
  id: string;
  fileId: string;
  mediaType: "photo" | "video";
  caption: string;
  parsedTitle: string;
  targetPlatforms: string[];
  intent: string;
  editSettings: ImageEditSettings;
  status: "ready" | "approved" | "published";
  sender: string;
  createdAt: string;
}

const telegramMediaInbox: TelegramMediaItem[] = [];
const TELEGRAM_MEDIA_LIMIT = 24;

interface TelegramScheduledJob {
  id: string;
  kind: "post" | "reminder" | "health_check" | "trends";
  chatId: string;
  title: string;
  caption: string;
  targetPlatforms: string[];
  fileId?: string;
  mediaType?: "photo" | "video";
  mediaUrl?: string;
  replyAsVoice?: boolean;
  scheduledFor: string;
  status: "pending" | "running" | "done" | "failed" | "cancelled";
  createdAt: string;
  executedAt?: string;
  summary?: string;
}

const TELEGRAM_SCHEDULE_FILE = path.join(__dirname, ".data", "telegram_schedule.json");
const TELEGRAM_SCHEDULE_LIMIT = 50;
const telegramScheduledJobs: TelegramScheduledJob[] = [];
let telegramSchedulerBusy = false;

function saveTelegramSchedule() {
  try {
    const dir = path.dirname(TELEGRAM_SCHEDULE_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const tmp = `${TELEGRAM_SCHEDULE_FILE}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(telegramScheduledJobs, null, 2), {
      encoding: "utf8",
      mode: 0o600,
    });
    fs.renameSync(tmp, TELEGRAM_SCHEDULE_FILE);
  } catch (err) {
    console.warn("[telegram schedule save]", err instanceof Error ? err.message : err);
  }
}

function loadTelegramSchedule() {
  try {
    if (!fs.existsSync(TELEGRAM_SCHEDULE_FILE)) return;
    const raw = fs.readFileSync(TELEGRAM_SCHEDULE_FILE, "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    let mutated = false;
    for (const item of parsed.slice(0, TELEGRAM_SCHEDULE_LIMIT)) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Partial<TelegramScheduledJob>;
      if (
        typeof obj.id !== "string" ||
        (obj.kind !== "post" &&
          obj.kind !== "reminder" &&
          obj.kind !== "health_check" &&
          obj.kind !== "trends") ||
        typeof obj.chatId !== "string" ||
        typeof obj.scheduledFor !== "string" ||
        !Number.isFinite(Date.parse(obj.scheduledFor))
      ) {
        continue;
      }
      let status: TelegramScheduledJob["status"] =
        obj.status === "pending" ||
        obj.status === "running" ||
        obj.status === "done" ||
        obj.status === "failed" ||
        obj.status === "cancelled"
          ? obj.status
          : "failed";
      let summary = typeof obj.summary === "string" ? obj.summary.slice(0, 500) : undefined;
      if (status === "running") {
        // Avoid accidental duplicate posts if the server restarted mid-execution
        status = "failed";
        summary = "Server restarted while this job was running — resend to retry.";
        mutated = true;
      }
      telegramScheduledJobs.push({
        id: obj.id.slice(0, 40),
        kind: obj.kind,
        chatId: obj.chatId.slice(0, 64),
        title: typeof obj.title === "string" ? obj.title.slice(0, 200) : "Scheduled item",
        caption: typeof obj.caption === "string" ? obj.caption.slice(0, 3000) : "",
        targetPlatforms: Array.isArray(obj.targetPlatforms)
          ? obj.targetPlatforms
              .filter((p): p is string => typeof p === "string")
              .slice(0, 7)
          : [],
        fileId:
          typeof obj.fileId === "string" && /^[a-zA-Z0-9_\-]{8,200}$/.test(obj.fileId)
            ? obj.fileId
            : undefined,
        mediaType: obj.mediaType === "photo" || obj.mediaType === "video" ? obj.mediaType : undefined,
        mediaUrl: typeof obj.mediaUrl === "string" && obj.mediaUrl.startsWith("https://") ? obj.mediaUrl.slice(0, 1000) : undefined,
        replyAsVoice: Boolean(obj.replyAsVoice),
        scheduledFor: obj.scheduledFor,
        status,
        createdAt: typeof obj.createdAt === "string" ? obj.createdAt : new Date().toISOString(),
        executedAt: typeof obj.executedAt === "string" ? obj.executedAt : undefined,
        summary,
      });
    }
    if (mutated) saveTelegramSchedule();
  } catch (err) {
    console.warn("[telegram schedule load]", err instanceof Error ? err.message : err);
  }
}

function enqueueTelegramJob(job: Omit<TelegramScheduledJob, "id" | "status" | "createdAt">): TelegramScheduledJob {
  const entry: TelegramScheduledJob = {
    ...job,
    id: crypto.randomBytes(4).toString("hex"),
    status: "pending",
    createdAt: new Date().toISOString(),
  };
  telegramScheduledJobs.unshift(entry);
  if (telegramScheduledJobs.length > TELEGRAM_SCHEDULE_LIMIT) {
    // Prefer pruning oldest completed/cancelled/failed entries first
    for (let i = telegramScheduledJobs.length - 1; i >= 0 && telegramScheduledJobs.length > TELEGRAM_SCHEDULE_LIMIT; i--) {
      if (telegramScheduledJobs[i].status !== "pending" && telegramScheduledJobs[i].status !== "running") {
        telegramScheduledJobs.splice(i, 1);
      }
    }
    if (telegramScheduledJobs.length > TELEGRAM_SCHEDULE_LIMIT) {
      telegramScheduledJobs.length = TELEGRAM_SCHEDULE_LIMIT;
    }
  }
  saveTelegramSchedule();
  return entry;
}

function parseFutureScheduleIso(raw?: string): string | null {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const ms = Date.parse(trimmed);
  if (!Number.isFinite(ms)) return null;
  const now = Date.now();
  const maxAhead = 90 * 24 * 60 * 60 * 1000; // 90 days
  if (ms < now + 20_000 || ms > now + maxAhead) return null;
  return new Date(ms).toISOString();
}

function parseRelativeScheduleFallback(text: string): string | null {
  if (!text) return null;
  const m = text.match(
    /\b(?:in|after)\s+(?:the\s+next\s+)?(\d{1,4})\s*(sec(?:ond)?s?|min(?:ute)?s?|hrs?|hours?|days?)\b/i
  );
  if (!m) return null;
  const qty = Number(m[1]);
  if (!Number.isFinite(qty) || qty <= 0) return null;
  const unit = m[2].toLowerCase();
  const msPerUnit = unit.startsWith("sec")
    ? 1000
    : unit.startsWith("min")
    ? 60_000
    : unit.startsWith("h")
    ? 3_600_000
    : 86_400_000;
  const target = Date.now() + qty * msPerUnit;
  const maxAhead = 90 * 24 * 60 * 60 * 1000;
  if (target < Date.now() + 20_000 || target > Date.now() + maxAhead) return null;
  return new Date(target).toISOString();
}

function formatScheduleTimeUtc(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return (
    d.toLocaleString("en-US", {
      weekday: "short",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
      timeZone: "UTC",
    }) + " UTC"
  );
}

function sanitizeTelegramJobPublic(job: TelegramScheduledJob) {
  return {
    id: job.id,
    kind: job.kind,
    title: job.title,
    caption: job.caption,
    targetPlatforms: job.targetPlatforms,
    mediaType: job.mediaType || null,
    scheduledFor: job.scheduledFor,
    status: job.status,
    createdAt: job.createdAt,
    executedAt: job.executedAt || null,
    summary: job.summary || null,
  };
}

function recordTelegramEvent(event: Omit<TelegramEvent, "id" | "timestamp">) {
  telegramEvents.unshift({
    ...event,
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
  });
  if (telegramEvents.length > TELEGRAM_EVENT_LIMIT) {
    telegramEvents.length = TELEGRAM_EVENT_LIMIT;
  }
}

function defaultEditSettings(): ImageEditSettings {
  return {
    brightness: 100,
    contrast: 100,
    saturation: 100,
    warmth: 0,
    preset: "none",
    aspectRatio: "original",
    overlayText: "",
  };
}

// Constant-time secret token check
function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

// Basic rate limiting / input hygiene helper
function cleanText(val: unknown, maxLen: number): string {
  if (typeof val !== "string") return "";
  return val.trim().slice(0, maxLen);
}

async function telegramApi(method: string, body?: Record<string, unknown>) {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    throw new Error("TELEGRAM_BOT_TOKEN is not configured in Settings > Secrets.");
  }
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as {
    ok?: boolean;
    result?: unknown;
    description?: string;
  };
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Telegram API error (${res.status})`);
  }
  return data.result;
}

// ---------------------------------------------------------------------------
// X OAuth 2.0 (PKCE) State & Token Store (anchored on globalThis)
// ---------------------------------------------------------------------------
const X_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;
const X_OAUTH_MAX_STATES = 500;
const X_OAUTH_SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const X_OAUTH_STATE_COOKIE = "x_oauth_state_nonce";
const X_OAUTH_SESSION_COOKIE = "x_oauth_session";
const X_OAUTH_CALLBACK_PATH = "/auth/callback";
const X_OAUTH_SCOPES = "tweet.read tweet.write users.read media.write offline.access";
const X_OAUTH_SCOPES_BASIC = "tweet.read tweet.write users.read offline.access";

// YouTube OAuth 2.0 (PKCE) State & Token Store (anchored on globalThis)
const YT_OAUTH_STATE_COOKIE = "yt_oauth_state_nonce";
const YT_OAUTH_CALLBACK_PATH = "/api/auth/youtube/callback";
const YT_OAUTH_SCOPES =
  "https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly";

interface YouTubeTokenConnection {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  channelId: string;
  channelTitle: string;
  connectedAt: string;
  ownerUid?: string;
}

const ytGlobalStore = globalThis as typeof globalThis & {
  __ytPendingStates?: Map<string, XPendingStateEntry>;
  __ytOwnerConn?: YouTubeTokenConnection | null;
  __ytLastOAuthAttempt?: XOAuthDiagnostic | null;
};

const ytPendingStates: Map<string, XPendingStateEntry> =
  ytGlobalStore.__ytPendingStates ?? new Map<string, XPendingStateEntry>();
ytGlobalStore.__ytPendingStates = ytPendingStates;

function getYouTubeRedirectUri(): string {
  return `${getAppBaseUrl()}${YT_OAUTH_CALLBACK_PATH}`;
}

function getOwnerYouTubeConnection(): YouTubeTokenConnection | null {
  return ytGlobalStore.__ytOwnerConn ?? null;
}

// Facebook OAuth 2.0 (Page Token Exchange) State & Connection Store (anchored on globalThis)
const FB_OAUTH_STATE_COOKIE = "fb_oauth_state_nonce";
const FB_OAUTH_CALLBACK_PATH = "/api/auth/facebook/callback";
const FB_OAUTH_SCOPES = "pages_show_list,pages_read_engagement,pages_manage_posts";

interface FacebookPageConnection {
  ownerUid?: string;
  pageId: string;
  pageName: string;
  pageAccessToken: string;
  connectedAt: string;
  neverExpires?: boolean;
}

interface FBPendingStateEntry {
  nonceHash: string;
  redirectUri: string;
  expiresAt: number;
}

const fbGlobalStore = globalThis as typeof globalThis & {
  __fbPendingStates?: Map<string, FBPendingStateEntry>;
  __fbOwnerConn?: FacebookPageConnection | null;
  __fbLastOAuthAttempt?: { at: string; outcome: "ok" | "error"; reason: string } | null;
};

const fbPendingStates: Map<string, FBPendingStateEntry> =
  fbGlobalStore.__fbPendingStates ?? new Map<string, FBPendingStateEntry>();
fbGlobalStore.__fbPendingStates = fbPendingStates;

function getFacebookRedirectUri(): string {
  return `${getAppBaseUrl()}${FB_OAUTH_CALLBACK_PATH}`;
}

function getOwnerFacebookConnection(): FacebookPageConnection | null {
  return fbGlobalStore.__fbOwnerConn ?? null;
}

function setOwnerFacebookConnection(conn: FacebookPageConnection | null) {
  fbGlobalStore.__fbOwnerConn = conn;
  persistEncryptedVaultToDisk();
}

function recordFacebookOAuthAttempt(outcome: "ok" | "error", reason: string) {
  fbGlobalStore.__fbLastOAuthAttempt = {
    at: new Date().toISOString(),
    outcome,
    reason: cleanText(reason, 280),
  };
}

function createFacebookOAuthState(redirectUri: string): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of fbPendingStates.entries()) {
    if (entry.expiresAt <= now) fbPendingStates.delete(key);
  }
  while (fbPendingStates.size >= 500) {
    const oldest = fbPendingStates.keys().next().value;
    if (!oldest) break;
    fbPendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString("hex");
  const nonce = crypto.randomBytes(32).toString("hex");
  fbPendingStates.set(state, {
    nonceHash: crypto.createHash("sha256").update(nonce, "utf8").digest("hex"),
    redirectUri,
    expiresAt: now + 10 * 60 * 1000,
  });
  return { state, nonce };
}

function consumeFacebookOAuthState(
  incomingState: string,
  cookieNonce: string
): { redirectUri: string } | null {
  const entry = fbPendingStates.get(incomingState);
  if (!entry) return null;
  fbPendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return null;
  const expected = Buffer.from(entry.nonceHash, "utf8");
  const actual = Buffer.from(
    crypto.createHash("sha256").update(cookieNonce, "utf8").digest("hex"),
    "utf8"
  );
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return null;
  }
  return { redirectUri: entry.redirectUri };
}

// TikTok OAuth 2.0 (Login Kit v2 + Content Posting API v2) State & Connection Store
const TT_OAUTH_STATE_COOKIE = "tt_oauth_state_nonce";
const TT_OAUTH_CALLBACK_PATH = "/api/auth/tiktok/callback";
const TT_OAUTH_SCOPES = "user.info.basic,video.publish,video.upload";

interface TikTokTokenConnection {
  ownerUid?: string;
  openId: string;
  username: string;
  displayName: string;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  connectedAt: string;
}

interface TTPendingStateEntry {
  nonceHash: string;
  codeVerifier: string;
  redirectUri: string;
  expiresAt: number;
}

const ttGlobalStore = globalThis as typeof globalThis & {
  __ttPendingStates?: Map<string, TTPendingStateEntry>;
  __ttOwnerConn?: TikTokTokenConnection | null;
  __ttLastOAuthAttempt?: { at: string; outcome: "ok" | "error"; reason: string } | null;
};

const ttPendingStates: Map<string, TTPendingStateEntry> =
  ttGlobalStore.__ttPendingStates ?? new Map<string, TTPendingStateEntry>();
ttGlobalStore.__ttPendingStates = ttPendingStates;

function getTikTokRedirectUri(): string {
  return `${getAppBaseUrl()}${TT_OAUTH_CALLBACK_PATH}`;
}

function getOwnerTikTokConnection(): TikTokTokenConnection | null {
  return ttGlobalStore.__ttOwnerConn ?? null;
}

function setOwnerTikTokConnection(conn: TikTokTokenConnection | null): void {
  ttGlobalStore.__ttOwnerConn = conn;
  persistEncryptedVaultToDisk();
}

function recordTikTokOAuthAttempt(outcome: "ok" | "error", reason: string): void {
  ttGlobalStore.__ttLastOAuthAttempt = {
    at: new Date().toISOString(),
    outcome,
    reason: cleanText(reason, 280),
  };
}

function createTikTokOAuthState(redirectUri: string): {
  state: string;
  nonce: string;
  codeChallenge: string;
} {
  const now = Date.now();
  for (const [key, entry] of ttPendingStates.entries()) {
    if (entry.expiresAt <= now) ttPendingStates.delete(key);
  }
  while (ttPendingStates.size >= 500) {
    const oldest = ttPendingStates.keys().next().value;
    if (!oldest) break;
    ttPendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString("hex");
  const nonce = crypto.randomBytes(32).toString("hex");
  const codeVerifier = crypto.randomBytes(32).toString("hex");
  // TikTok OAuth v2 PKCE specifies hex-encoded SHA-256 code_challenge.
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier, "utf8").digest("hex");
  ttPendingStates.set(state, {
    nonceHash: crypto.createHash("sha256").update(nonce, "utf8").digest("hex"),
    codeVerifier,
    redirectUri,
    expiresAt: now + 10 * 60 * 1000,
  });
  return { state, nonce, codeChallenge };
}

function consumeTikTokOAuthState(
  incomingState: string,
  cookieNonce: string
): { codeVerifier: string; redirectUri: string } | null {
  const entry = ttPendingStates.get(incomingState);
  if (!entry) return null;
  ttPendingStates.delete(incomingState);
  if (entry.expiresAt <= Date.now()) return null;
  const expected = Buffer.from(entry.nonceHash, "utf8");
  const actual = Buffer.from(
    crypto.createHash("sha256").update(cookieNonce, "utf8").digest("hex"),
    "utf8"
  );
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
    return null;
  }
  return { codeVerifier: entry.codeVerifier, redirectUri: entry.redirectUri };
}

async function getValidTikTokAccessToken(): Promise<string | null> {
  const conn = getOwnerTikTokConnection();
  if (!conn) return null;
  if (conn.expiresAt > Date.now() + 60_000) return conn.accessToken;
  const clientKey = process.env["TIKTOK_CLIENT_KEY"]?.trim() || "";
  const clientSecret = process.env["TIKTOK_CLIENT_SECRET"]?.trim() || "";
  if (!clientKey || !clientSecret || !conn.refreshToken) return null;
  try {
    const body = new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      grant_type: "refresh_token",
      refresh_token: conn.refreshToken,
    });
    const r = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    const json = (await r.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      open_id?: string;
    };
    if (!r.ok || !json.access_token) return null;
    const next: TikTokTokenConnection = {
      ...conn,
      accessToken: json.access_token,
      refreshToken: json.refresh_token || conn.refreshToken,
      openId: json.open_id || conn.openId,
      expiresAt: Date.now() + (typeof json.expires_in === "number" ? json.expires_in : 86400) * 1000,
    };
    setOwnerTikTokConnection(next);
    return next.accessToken;
  } catch {
    return null;
  }
}

function setOwnerYouTubeConnection(conn: YouTubeTokenConnection | null): void {
  ytGlobalStore.__ytOwnerConn = conn;
  persistEncryptedVaultToDisk();
}

function recordYouTubeOAuthAttempt(outcome: "ok" | "error", reason: string): void {
  ytGlobalStore.__ytLastOAuthAttempt = {
    at: new Date().toISOString(),
    outcome,
    reason: cleanText(reason, 260),
  };
}

function createYouTubeOAuthState(redirectUri: string): {
  state: string;
  nonce: string;
  codeChallenge: string;
} {
  const now = Date.now();
  for (const [k, v] of ytPendingStates.entries()) {
    if (v.expiresAt < now) ytPendingStates.delete(k);
  }
  while (ytPendingStates.size >= X_OAUTH_MAX_STATES) {
    const oldest = ytPendingStates.keys().next().value;
    if (!oldest) break;
    ytPendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(24).toString("base64url");
  const nonce = crypto.randomBytes(24).toString("base64url");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  const nonceHash = crypto.createHash("sha256").update(nonce).digest("hex");
  ytPendingStates.set(state, {
    nonceHash,
    codeVerifier,
    redirectUri,
    expiresAt: now + X_OAUTH_STATE_TTL_MS,
  });
  return { state, nonce, codeChallenge };
}

function consumeYouTubeOAuthState(
  state: string,
  nonce: string
): { codeVerifier: string; redirectUri: string } | null {
  const entry = ytPendingStates.get(state);
  if (!entry) return null;
  ytPendingStates.delete(state);
  if (entry.expiresAt < Date.now()) return null;
  const suppliedHash = crypto.createHash("sha256").update(nonce).digest("hex");
  const a = Buffer.from(entry.nonceHash, "hex");
  const b = Buffer.from(suppliedHash, "hex");
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { codeVerifier: entry.codeVerifier, redirectUri: entry.redirectUri };
}

async function getValidYouTubeAccessToken(): Promise<string | null> {
  const conn = getOwnerYouTubeConnection();
  if (!conn) return null;
  if (conn.expiresAt > Date.now() + 60_000) return conn.accessToken;
  const clientId = process.env["YOUTUBE_CLIENT_ID"]?.trim();
  const clientSecret = process.env["YOUTUBE_CLIENT_SECRET"]?.trim();
  if (!conn.refreshToken || !clientId || !clientSecret) return null;
  try {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: conn.refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      }),
    });
    const json = (await r.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!r.ok || !json.access_token) return null;
    setOwnerYouTubeConnection({
      ...conn,
      accessToken: json.access_token,
      refreshToken: json.refresh_token || conn.refreshToken,
      expiresAt: Date.now() + (json.expires_in || 3600) * 1000,
    });
    return json.access_token;
  } catch {
    return null;
  }
}

interface XPendingStateEntry {
  nonceHash: string;
  codeVerifier: string;
  redirectUri: string;
  expiresAt: number;
}

interface XTokenConnection {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  username: string;
  name: string;
  connectedAt: string;
  ownerUid?: string;
}

interface XOAuthDiagnostic {
  at: string;
  outcome: "ok" | "error";
  reason: string;
}

const xGlobalStore = globalThis as typeof globalThis & {
  __xOAuthPendingStates?: Map<string, XPendingStateEntry>;
  __xOAuthSessions?: Map<string, number>;
  __xOwnerConnection?: XTokenConnection | null;
  __xLastOAuthAttempt?: XOAuthDiagnostic | null;
  __oauthVaultLoaded?: boolean;
};

const xPendingStates = (xGlobalStore.__xOAuthPendingStates ??= new Map());
const xOAuthSessions = (xGlobalStore.__xOAuthSessions ??= new Map());

function recordXOAuthAttempt(outcome: "ok" | "error", reason: string) {
  xGlobalStore.__xLastOAuthAttempt = {
    at: new Date().toISOString(),
    outcome,
    reason: cleanText(reason, 280),
  };
}

function getOwnerXConnection(): XTokenConnection | null {
  return xGlobalStore.__xOwnerConnection || null;
}

function setOwnerXConnection(conn: XTokenConnection | null) {
  xGlobalStore.__xOwnerConnection = conn;
  persistEncryptedVaultToDisk();
}

// ---------------------------------------------------------------------------
// Encrypted OAuth Vault (AES-256-GCM, HKDF domain-separated keys)
// Plaintext tokens NEVER leave server.ts or touch browser/Firestore directly.
// ---------------------------------------------------------------------------
const OAUTH_VAULT_FILE = path.join(__dirname, ".data", "oauth_vault.json");
const OAUTH_CIPHER_MAX_LEN = 8192;

function getVaultEncryptionKey(provider: "youtube" | "x" | "facebook" | "tiktok"): Buffer | null {
  const master = process.env["TOKEN_ENCRYPTION_KEY"]?.trim();
  const providerSecret =
    provider === "youtube"
      ? process.env["YOUTUBE_CLIENT_SECRET"]?.trim()
      : provider === "facebook"
      ? process.env["META_APP_SECRET"]?.trim()
      : provider === "tiktok"
      ? process.env["TIKTOK_CLIENT_SECRET"]?.trim()
      : process.env["X_CLIENT_SECRET"]?.trim();
  const source = master || providerSecret;
  if (!source || source.length < 8) return null;
  const info =
    provider === "youtube"
      ? "pulsepilot-oauth-yt-v1"
      : provider === "facebook"
      ? "pulsepilot-oauth-fb-v1"
      : provider === "tiktok"
      ? "pulsepilot-oauth-tt-v1"
      : "pulsepilot-oauth-x-v1";
  return Buffer.from(crypto.hkdfSync("sha256", Buffer.from(source, "utf8"), Buffer.alloc(0), Buffer.from(info, "utf8"), 32));
}

function encryptOAuthBundle(
  provider: "youtube" | "x" | "facebook" | "tiktok",
  payload: object
): string | null {
  const key = getVaultEncryptionKey(provider);
  if (!key) return null;
  try {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
    const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
  } catch {
    return null;
  }
}

function decryptOAuthBundle<T extends Record<string, unknown>>(
  provider: "youtube" | "x" | "facebook" | "tiktok",
  blob: unknown
): T | null {
  if (typeof blob !== "string" || blob.length < 16 || blob.length > OAUTH_CIPHER_MAX_LEN) return null;
  const key = getVaultEncryptionKey(provider);
  if (!key) return null;
  const parts = blob.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const ciphertext = Buffer.from(parts[3], "base64url");
    if (iv.length !== 12 || tag.length !== 16 || ciphertext.length === 0) return null;
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
    const parsed = JSON.parse(decrypted) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    return parsed as T;
  } catch {
    return null;
  }
}

function isValidYouTubeConnPayload(p: Record<string, unknown>): p is YouTubeTokenConnection & Record<string, unknown> {
  return (
    typeof p.accessToken === "string" &&
    p.accessToken.length > 0 &&
    typeof p.refreshToken === "string" &&
    typeof p.expiresAt === "number" &&
    Number.isFinite(p.expiresAt) &&
    typeof p.channelId === "string" &&
    typeof p.channelTitle === "string" &&
    typeof p.connectedAt === "string"
  );
}

function isValidXConnPayload(p: Record<string, unknown>): p is XTokenConnection & Record<string, unknown> {
  return (
    typeof p.accessToken === "string" &&
    p.accessToken.length > 0 &&
    typeof p.refreshToken === "string" &&
    typeof p.expiresAt === "number" &&
    Number.isFinite(p.expiresAt) &&
    typeof p.username === "string" &&
    typeof p.name === "string" &&
    typeof p.connectedAt === "string"
  );
}

function isValidFacebookConnPayload(p: Record<string, unknown>): p is FacebookPageConnection & Record<string, unknown> {
  return (
    typeof p.pageId === "string" &&
    p.pageId.length > 0 &&
    typeof p.pageName === "string" &&
    typeof p.pageAccessToken === "string" &&
    p.pageAccessToken.length > 0 &&
    typeof p.connectedAt === "string"
  );
}

function isValidTikTokConnPayload(p: Record<string, unknown>): p is TikTokTokenConnection & Record<string, unknown> {
  return (
    typeof p.accessToken === "string" &&
    p.accessToken.length > 0 &&
    typeof p.refreshToken === "string" &&
    typeof p.expiresAt === "number" &&
    Number.isFinite(p.expiresAt) &&
    typeof p.openId === "string" &&
    typeof p.username === "string" &&
    typeof p.displayName === "string" &&
    typeof p.connectedAt === "string"
  );
}

function persistEncryptedVaultToDisk(): void {
  try {
    const dir = path.dirname(OAUTH_VAULT_FILE);
    const ytConn = ytGlobalStore.__ytOwnerConn ?? null;
    const xConn = xGlobalStore.__xOwnerConnection ?? null;
    const fbConn = fbGlobalStore.__fbOwnerConn ?? null;
    const ttConn = ttGlobalStore.__ttOwnerConn ?? null;
    const youtube = ytConn ? encryptOAuthBundle("youtube", ytConn) : null;
    const x = xConn ? encryptOAuthBundle("x", xConn) : null;
    const facebook = fbConn ? encryptOAuthBundle("facebook", fbConn) : null;
    const tiktok = ttConn ? encryptOAuthBundle("tiktok", ttConn) : null;
    if (!youtube && !x && !facebook && !tiktok) {
      if (fs.existsSync(OAUTH_VAULT_FILE)) fs.unlinkSync(OAUTH_VAULT_FILE);
      return;
    }
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      OAUTH_VAULT_FILE,
      JSON.stringify({ youtube, x, facebook, tiktok, updatedAt: new Date().toISOString() }),
      { encoding: "utf8", mode: 0o600 }
    );
  } catch {
    // Non-fatal on read-only or ephemeral filesystems; Firestore vault remains source of truth.
  }
}

function loadEncryptedVaultFromDiskOnce(): void {
  if (xGlobalStore.__oauthVaultLoaded) return;
  xGlobalStore.__oauthVaultLoaded = true;
  try {
    if (!fs.existsSync(OAUTH_VAULT_FILE)) return;
    const raw = fs.readFileSync(OAUTH_VAULT_FILE, "utf8");
    const parsed = JSON.parse(raw) as {
      youtube?: unknown;
      x?: unknown;
      facebook?: unknown;
      tiktok?: unknown;
    };
    if (!ytGlobalStore.__ytOwnerConn && parsed.youtube) {
      const yt = decryptOAuthBundle("youtube", parsed.youtube);
      if (yt && isValidYouTubeConnPayload(yt)) {
        ytGlobalStore.__ytOwnerConn = yt;
      }
    }
    if (!xGlobalStore.__xOwnerConnection && parsed.x) {
      const x = decryptOAuthBundle("x", parsed.x);
      if (x && isValidXConnPayload(x)) {
        xGlobalStore.__xOwnerConnection = x;
      }
    }
    if (!fbGlobalStore.__fbOwnerConn && parsed.facebook) {
      const fb = decryptOAuthBundle("facebook", parsed.facebook);
      if (fb && isValidFacebookConnPayload(fb)) {
        fbGlobalStore.__fbOwnerConn = fb;
      }
    }
    if (!ttGlobalStore.__ttOwnerConn && parsed.tiktok) {
      const tt = decryptOAuthBundle("tiktok", parsed.tiktok);
      if (tt && isValidTikTokConnPayload(tt)) {
        ttGlobalStore.__ttOwnerConn = tt;
      }
    }
  } catch {
    // Ignore corrupt/unreadable vault file safely
  }
}

loadEncryptedVaultFromDiskOnce();

let cachedFirebaseApiKey: string | null = null;
function getFirebaseWebApiKey(): string {
  if (cachedFirebaseApiKey !== null) return cachedFirebaseApiKey;
  try {
    const cfgPath = path.join(__dirname, "firebase-applet-config.json");
    const cfg = JSON.parse(fs.readFileSync(cfgPath, "utf8")) as { apiKey?: string };
    cachedFirebaseApiKey = typeof cfg.apiKey === "string" ? cfg.apiKey.trim() : "";
  } catch {
    cachedFirebaseApiKey = "";
  }
  return cachedFirebaseApiKey;
}

async function verifyFirebaseBearerToken(
  req: express.Request
): Promise<{ uid: string; email: string; emailVerified: boolean } | null> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith("Bearer ")) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;
  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) return null;
  try {
    const r = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!r.ok) return null;
    const data = (await r.json().catch(() => ({}))) as {
      users?: { localId?: string; email?: string; emailVerified?: boolean }[];
    };
    const u = data.users?.[0];
    if (!u?.localId || !u.emailVerified) return null;
    return {
      uid: u.localId,
      email: u.email || "",
      emailVerified: Boolean(u.emailVerified),
    };
  } catch {
    return null;
  }
}

function getAppBaseUrl(): string {
  const raw = process.env["APP_URL"]?.trim() || "http://localhost:3000";
  return raw.replace(/\/+$/, "");
}

function getXRedirectUri(): string {
  return `${getAppBaseUrl()}${X_OAUTH_CALLBACK_PATH}`;
}

function isAllowedXOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    return originHeader === new URL(getAppBaseUrl()).origin;
  } catch {
    return false;
  }
}

function parseRequestCookies(cookieHeader: string | undefined): Record<string, string> {
  const result: Record<string, string> = {};
  if (!cookieHeader) return result;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const rawVal = part.slice(idx + 1).trim();
    try {
      result[key] = decodeURIComponent(rawVal);
    } catch {
      result[key] = rawVal;
    }
  }
  return result;
}

function sha256Hex(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

function createXOAuthState(redirectUri: string) {
  const now = Date.now();
  for (const [k, v] of xPendingStates.entries()) {
    if (v.expiresAt <= now) xPendingStates.delete(k);
  }
  while (xPendingStates.size >= X_OAUTH_MAX_STATES) {
    const oldest = xPendingStates.keys().next().value;
    if (!oldest) break;
    xPendingStates.delete(oldest);
  }
  const state = crypto.randomBytes(32).toString("hex");
  const nonce = crypto.randomBytes(32).toString("hex");
  const codeVerifier = crypto.randomBytes(32).toString("base64url");
  const codeChallenge = crypto.createHash("sha256").update(codeVerifier).digest("base64url");
  xPendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    codeVerifier,
    redirectUri,
    expiresAt: now + X_OAUTH_STATE_TTL_MS,
  });
  return { state, nonce, codeChallenge };
}

function consumeXOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): { codeVerifier: string; redirectUri: string } | null {
  if (!incomingState || !cookieNonce) return null;
  const entry = xPendingStates.get(incomingState);
  if (!entry) return null;
  xPendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return null;
  const expectedBuf = Buffer.from(entry.nonceHash, "utf8");
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), "utf8");
  if (
    expectedBuf.length !== actualBuf.length ||
    !crypto.timingSafeEqual(expectedBuf, actualBuf)
  ) {
    return null;
  }
  return { codeVerifier: entry.codeVerifier, redirectUri: entry.redirectUri };
}

function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string,
  providerLabel = "X"
): string {
  const payload = success
    ? { type: "OAUTH_AUTH_SUCCESS", provider: providerLabel.toLowerCase() }
    : {
        type: "OAUTH_AUTH_ERROR",
        provider: providerLabel.toLowerCase(),
        error: errorMessage || `${providerLabel} authentication failed`,
      };
  const safeJson = JSON.stringify(payload).replace(/</g, "\\u003c");
  const safeProvider = providerLabel
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const safeReason = (errorMessage || `${providerLabel} authentication failed`)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  const heading = success ? `${safeProvider} connected` : `Could not connect ${safeProvider}`;
  const statusText = success
    ? "You can close this window and return to PulsePilot."
    : safeReason;
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${heading}</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #F9F7F2; color: #1D241C; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      .card { background: #FFFEFB; border: 1px solid #E3DFD6; border-radius: 20px; padding: 28px 32px; max-width: 420px; }
      h1 { font-size: 20px; margin: 0 0 8px; }
      p { font-size: 14px; color: #5A6357; margin: 0 0 18px; line-height: 1.5; }
      button { background: #1D241C; color: #F9F7F2; border: 0; border-radius: 999px; padding: 10px 20px; font-weight: 600; cursor: pointer; }
    </style>
  </head>
  <body>
    <div class="card">
      <h1>${heading}</h1>
      <p>${statusText}</p>
      <button onclick="window.close()">Close window</button>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        try {
          if (window.opener) {
            window.opener.postMessage(msg, window.location.origin);
          }
        } catch (e) {}
        try {
          window.close();
        } catch (e) {}
      })();
    </script>
  </body>
</html>`;
}

function getXCredentialState() {
  const apiKey = process.env["X_API_KEY"]?.trim() || "";
  const apiSecret = process.env["X_API_SECRET"]?.trim() || "";
  const accessToken = process.env["X_ACCESS_TOKEN"]?.trim() || "";
  const accessTokenSecret = process.env["X_ACCESS_TOKEN_SECRET"]?.trim() || "";
  const clientId = process.env["X_CLIENT_ID"]?.trim() || "";
  const clientSecret = process.env["X_CLIENT_SECRET"]?.trim() || "";
  const oauth2Conn = getOwnerXConnection();
  const hasOAuth2Configured = Boolean(clientId && clientSecret);
  const hasOAuth2Connected = Boolean(
    oauth2Conn?.accessToken && (oauth2Conn.expiresAt > Date.now() + 5_000 || oauth2Conn.refreshToken)
  );
  const hasOAuth1 = Boolean(apiKey && apiSecret && accessToken && accessTokenSecret);
  const hasOAuth2EnvToken = Boolean(accessToken && !apiSecret);

  return {
    apiKey,
    apiSecret,
    accessToken,
    accessTokenSecret,
    clientId,
    clientSecret,
    hasOAuth2Configured,
    hasOAuth2Connected,
    oauth2Conn,
    hasOAuth1,
    hasOAuth2Token: hasOAuth2EnvToken,
    hasAny: Boolean(apiKey || accessToken || hasOAuth2Configured || hasOAuth2Connected),
    publishReady: hasOAuth2Connected || hasOAuth1 || hasOAuth2EnvToken,
    photoReady: hasOAuth2Connected || hasOAuth1,
  };
}

function getIntegrationPresence() {
  const xState = getXCredentialState();
  return {
    gemini: Boolean(process.env["GEMINI_API_KEY"]?.trim()),
    telegramBot: Boolean(process.env["TELEGRAM_BOT_TOKEN"]?.trim()),
    telegramOwnerChat: Boolean(process.env["TELEGRAM_OWNER_CHAT_ID"]?.trim()),
    telegramWebhookSecret: Boolean(process.env["TELEGRAM_WEBHOOK_SECRET"]?.trim()),
    cloudflare: Boolean(
      process.env["CLOUDFLARE_API_TOKEN"]?.trim() &&
        process.env["CLOUDFLARE_ACCOUNT_ID"]?.trim()
    ),
    meta: Boolean(
      process.env["META_PAGE_ACCESS_TOKEN"]?.trim() && process.env["META_PAGE_ID"]?.trim()
    ),
    tiktok: Boolean(
      process.env["TIKTOK_CLIENT_KEY"]?.trim() && process.env["TIKTOK_CLIENT_SECRET"]?.trim()
    ),
    youtube: Boolean(
      process.env["YOUTUBE_CLIENT_ID"]?.trim() && process.env["YOUTUBE_CLIENT_SECRET"]?.trim()
    ),
    x: xState.hasAny,
    xOAuth2Configured: xState.hasOAuth2Configured,
    xOAuth2Connected: xState.hasOAuth2Connected,
    xPublishReady: xState.publishReady,
    xPhotoReady: xState.photoReady,
    linkedin: Boolean(process.env["LINKEDIN_ACCESS_TOKEN"]?.trim()),
    windsor: Boolean(process.env["WINDSOR_API_KEY"]?.trim()),
  };
}

async function getValidXOAuth2AccessToken(): Promise<string | null> {
  const conn = getOwnerXConnection();
  if (!conn) return null;
  if (conn.expiresAt > Date.now() + 60_000) {
    return conn.accessToken;
  }
  const clientId = process.env["X_CLIENT_ID"]?.trim() || "";
  const clientSecret = process.env["X_CLIENT_SECRET"]?.trim() || "";
  if (!conn.refreshToken || !clientId || !clientSecret) {
    return null;
  }
  try {
    const basicAuth = Buffer.from(
      `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`
    ).toString("base64");
    const refreshRes = await fetch("https://api.x.com/2/oauth2/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: conn.refreshToken,
      }),
    });
    const data = (await refreshRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!refreshRes.ok || !data.access_token) {
      return null;
    }
    const updated: XTokenConnection = {
      ...conn,
      accessToken: data.access_token,
      refreshToken: data.refresh_token || conn.refreshToken,
      expiresAt: Date.now() + (data.expires_in || 7200) * 1000,
    };
    setOwnerXConnection(updated);
    return updated.accessToken;
  } catch {
    return null;
  }
}

async function uploadXMediaV2(
  bearerToken: string,
  media: { buffer: Buffer; mimeType: string; filename: string },
  mediaType: "photo" | "video"
): Promise<{ mediaId?: string; error?: string }> {
  const authHeaders = { Authorization: `Bearer ${bearerToken}` };
  const isVideo = mediaType === "video";
  const resolvedMime = isVideo && !media.mimeType.startsWith("video/") ? "video/mp4" : media.mimeType;

  // 1. Initialize upload
  const initRes = await fetch("https://api.x.com/2/media/upload/initialize", {
    method: "POST",
    headers: {
      ...authHeaders,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      media_type: resolvedMime,
      total_bytes: media.buffer.byteLength,
      media_category: isVideo ? "tweet_video" : "tweet_image",
    }),
  });
  const initJson = (await initRes.json().catch(() => ({}))) as {
    data?: { id?: string };
    id?: string;
  };
  const mediaId = initJson.data?.id || initJson.id || "";
  if (!initRes.ok || !mediaId) {
    return {
      error: extractXError(initJson, `Initialize failed (HTTP ${initRes.status})`),
    };
  }

  // 2. Append in 4 MB chunks (supports both photos and videos up to 20 MB)
  const chunkSize = 4 * 1024 * 1024;
  let segmentIndex = 0;
  for (let offset = 0; offset < media.buffer.byteLength; offset += chunkSize) {
    const chunk = media.buffer.subarray(offset, Math.min(offset + chunkSize, media.buffer.byteLength));
    const form = new FormData();
    form.append("segment_index", String(segmentIndex));
    form.append(
      "media",
      new Blob([new Uint8Array(chunk)], { type: resolvedMime }),
      media.filename
    );
    const appendRes = await fetch(
      `https://api.x.com/2/media/upload/${encodeURIComponent(mediaId)}/append`,
      {
        method: "POST",
        headers: authHeaders,
        body: form,
      }
    );
    if (!appendRes.ok) {
      const appendJson = await appendRes.json().catch(() => ({}));
      return {
        error: extractXError(appendJson, `Append segment ${segmentIndex} failed (HTTP ${appendRes.status})`),
      };
    }
    segmentIndex += 1;
  }

  // 3. Finalize upload
  const finRes = await fetch(
    `https://api.x.com/2/media/upload/${encodeURIComponent(mediaId)}/finalize`,
    {
      method: "POST",
      headers: authHeaders,
    }
  );
  const finJson = (await finRes.json().catch(() => ({}))) as {
    data?: { processing_info?: { state?: string; check_after_secs?: number; error?: { message?: string } } };
    processing_info?: { state?: string; check_after_secs?: number; error?: { message?: string } };
  };
  if (!finRes.ok) {
    return {
      error: extractXError(finJson, `Finalize failed (HTTP ${finRes.status})`),
    };
  }

  // 4. Poll async video processing until X finishes transcoding
  let proc = finJson.data?.processing_info || finJson.processing_info;
  let polls = 0;
  while (proc && (proc.state === "pending" || proc.state === "in_progress") && polls < 12) {
    const waitMs = Math.min(Math.max(Number(proc.check_after_secs) || 2, 1), 6) * 1000;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    polls += 1;

    const statusRes = await fetch(
      `https://api.x.com/2/media/upload?command=STATUS&media_id=${encodeURIComponent(mediaId)}`,
      { headers: authHeaders }
    );
    const statusJson = (await statusRes.json().catch(() => ({}))) as {
      data?: { processing_info?: { state?: string; check_after_secs?: number; error?: { message?: string } } };
      processing_info?: { state?: string; check_after_secs?: number; error?: { message?: string } };
    };
    if (!statusRes.ok) {
      return {
        error: extractXError(statusJson, `Video processing status failed (HTTP ${statusRes.status})`),
      };
    }
    proc = statusJson.data?.processing_info || statusJson.processing_info;
  }

  if (proc?.state === "failed") {
    return {
      error: proc.error?.message || "X rejected the video during processing.",
    };
  }
  if (proc && proc.state !== "succeeded") {
    return {
      error: "X is still processing the video — please try again in a moment.",
    };
  }

  return { mediaId };
}

// ---------------------------------------------------------------------------
// Shared Social Publishing & Telegram Media Helpers
// ---------------------------------------------------------------------------
const TELEGRAM_FILE_ID_RE = /^[a-zA-Z0-9_\-]{8,200}$/;
const MAX_MEDIA_BYTES = 20 * 1024 * 1024; // Telegram Bot API getFile limit (20 MB)
const MAX_X_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_X_VIDEO_BYTES = 20 * 1024 * 1024;

interface PublishResult {
  platform: string;
  published: boolean;
  externalId?: string;
  note: string;
}

function rfc3986Encode(value: string): string {
  return encodeURIComponent(value).replace(/[!'()*]/g, (c) =>
    `%${c.charCodeAt(0).toString(16).toUpperCase()}`
  );
}

function buildOAuth1Header(
  method: string,
  url: string,
  extraParams: Record<string, string>,
  creds: { apiKey: string; apiSecret: string; accessToken: string; accessTokenSecret: string }
): string {
  const oauthParams: Record<string, string> = {
    oauth_consumer_key: creds.apiKey,
    oauth_nonce: crypto.randomBytes(16).toString("hex"),
    oauth_signature_method: "HMAC-SHA1",
    oauth_timestamp: Math.floor(Date.now() / 1000).toString(),
    oauth_token: creds.accessToken,
    oauth_version: "1.0",
  };

  const parsed = new URL(url);
  const baseUrl = `${parsed.protocol}//${parsed.host}${parsed.pathname}`;

  const signaturePairs: [string, string][] = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    signaturePairs.push([rfc3986Encode(k), rfc3986Encode(v)]);
  }
  for (const [k, v] of Object.entries(extraParams)) {
    signaturePairs.push([rfc3986Encode(k), rfc3986Encode(v)]);
  }
  for (const [k, v] of Object.entries(oauthParams)) {
    signaturePairs.push([rfc3986Encode(k), rfc3986Encode(v)]);
  }

  signaturePairs.sort((a, b) => (a[0] === b[0] ? a[1].localeCompare(b[1]) : a[0].localeCompare(b[0])));
  const paramString = signaturePairs.map(([k, v]) => `${k}=${v}`).join("&");
  const baseString = `${method.toUpperCase()}&${rfc3986Encode(baseUrl)}&${rfc3986Encode(paramString)}`;
  const signingKey = `${rfc3986Encode(creds.apiSecret)}&${rfc3986Encode(creds.accessTokenSecret)}`;
  const signature = crypto.createHmac("sha1", signingKey).update(baseString).digest("base64");

  const headerParams: Record<string, string> = {
    ...oauthParams,
    oauth_signature: signature,
  };

  return (
    "OAuth " +
    Object.keys(headerParams)
      .sort()
      .map((k) => `${rfc3986Encode(k)}="${rfc3986Encode(headerParams[k])}"`)
      .join(", ")
  );
}

async function downloadTelegramMedia(
  fileId: string
): Promise<{ buffer: Buffer; mimeType: string; filename: string } | null> {
  if (!TELEGRAM_FILE_ID_RE.test(fileId)) return null;
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return null;

  const info = (await telegramApi("getFile", { file_id: fileId })) as { file_path?: string };
  const filePath = typeof info?.file_path === "string" ? info.file_path.trim() : "";
  if (
    !filePath ||
    filePath.includes("..") ||
    filePath.startsWith("/") ||
    filePath.includes("://")
  ) {
    return null;
  }

  const upstream = await fetch(`https://api.telegram.org/file/bot${token}/${filePath}`);
  if (!upstream.ok) return null;

  const contentLength = Number(upstream.headers.get("content-length") || "0");
  if (contentLength > MAX_MEDIA_BYTES) {
    throw new Error("Media file exceeds the 20 MB upload limit.");
  }

  const arrayBuffer = await upstream.arrayBuffer();
  if (arrayBuffer.byteLength > MAX_MEDIA_BYTES) {
    throw new Error("Media file exceeds the 20 MB upload limit.");
  }

  const ext = path.extname(filePath).toLowerCase();
  const headerMime = (upstream.headers.get("content-type") || "").split(";")[0].trim();
  const mimeType =
    headerMime && headerMime !== "application/octet-stream"
      ? headerMime
      : ext === ".png"
      ? "image/png"
      : ext === ".webp"
      ? "image/webp"
      : ext === ".gif"
      ? "image/gif"
      : ext === ".mov"
      ? "video/quicktime"
      : ext === ".webm"
      ? "video/webm"
      : ext === ".mp4"
      ? "video/mp4"
      : "image/jpeg";

  return {
    buffer: Buffer.from(arrayBuffer),
    mimeType,
    filename: path.basename(filePath) || (mimeType.startsWith("video/") ? "upload.mp4" : "upload.jpg"),
  };
}

interface ResolvedFacebookPage {
  ok: boolean;
  pageId: string;
  pageToken: string;
  configuredToken: string;
  pageName?: string;
  username?: string;
  fanCount?: number;
  link?: string;
  autoResolved?: boolean;
  error?: string;
  errorCode?: number;
}

function redactSecrets(s: string, secrets: string[]): string {
  let out = s;
  for (const sec of secrets) {
    if (sec) out = out.split(sec).join("[redacted]");
  }
  return out;
}

async function resolveFacebookPageCredentials(): Promise<ResolvedFacebookPage | null> {
  const oauthConn = getOwnerFacebookConnection();
  const configuredToken =
    oauthConn?.pageAccessToken || process.env["META_PAGE_ACCESS_TOKEN"]?.trim() || "";
  const configuredPageId =
    oauthConn?.pageId || process.env["META_PAGE_ID"]?.trim() || "";
  const metaAppId = process.env["META_APP_ID"]?.trim() || "";
  if (!configuredToken || !configuredPageId) return null;

  // Catch common misconfiguration: META_PAGE_ID set to META_APP_ID instead of a Page ID.
  if (!oauthConn && metaAppId && configuredPageId === metaAppId) {
    try {
      const acctRes = await fetch(
        `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,category&access_token=${encodeURIComponent(configuredToken)}`
      );
      const acctJson = (await acctRes.json().catch(() => ({}))) as {
        data?: { id?: string; name?: string; access_token?: string }[];
      };
      const pages = Array.isArray(acctJson.data)
        ? acctJson.data.filter((p) => p?.id && p?.access_token)
        : [];
      if (pages.length > 0) {
        const matched = pages[0];
        return {
          ok: true,
          pageId: matched.id!,
          pageToken: matched.access_token!,
          configuredToken,
          pageName: matched.name || "",
          autoResolved: true,
        };
      }
    } catch {
      // Fall through to clear guidance below
    }
    return {
      ok: false,
      pageId: configuredPageId,
      pageToken: configuredToken,
      configuredToken,
      errorCode: 100,
      error:
        "META_PAGE_ID is currently set to your Facebook App ID, not a Page ID. Tap Connect Facebook above so PulsePilot automatically grabs your real Facebook Page ID and a never-expiring Page token.",
    };
  }

  const pageRes = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(configuredPageId)}?fields=id,name,username,fan_count,link&access_token=${encodeURIComponent(configuredToken)}`
  );
  const pageData = (await pageRes.json().catch(() => ({}))) as {
    id?: string;
    name?: string;
    username?: string;
    fan_count?: number;
    link?: string;
    error?: { message?: string; code?: number };
  };

  if (pageRes.ok && pageData.id) {
    return {
      ok: true,
      pageId: pageData.id,
      pageToken: configuredToken,
      configuredToken,
      pageName: pageData.name || "",
      username: pageData.username || "",
      fanCount: typeof pageData.fan_count === "number" ? pageData.fan_count : undefined,
      link: pageData.link || "",
      autoResolved: false,
    };
  }

  // Error 100 ("nonexisting field (username)") usually means the token is a User Access Token
  // or META_PAGE_ID points to a personal profile instead of a Page.
  if (pageData.error?.code === 100) {
    // 1. Try exchanging User token -> real Page token via /me/accounts
    const acctRes = await fetch(
      `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,category&access_token=${encodeURIComponent(configuredToken)}`
    );
    const acctJson = (await acctRes.json().catch(() => ({}))) as {
      data?: { id?: string; name?: string; access_token?: string }[];
    };
    const pages = Array.isArray(acctJson.data)
      ? acctJson.data.filter((p) => p?.id && p?.access_token)
      : [];
    if (pages.length > 0) {
      const matched = pages.find((p) => p.id === configuredPageId) || pages[0];
      return {
        ok: true,
        pageId: matched.id!,
        pageToken: matched.access_token!,
        configuredToken,
        pageName: matched.name || "",
        autoResolved: true,
      };
    }

    // 2. Fallback check: valid Page node without vanity username field
    const basicRes = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(configuredPageId)}?fields=id,name&access_token=${encodeURIComponent(configuredToken)}`
    );
    const basicJson = (await basicRes.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
    };
    if (basicRes.ok && basicJson.id) {
      // Check whether /me matches this id (which indicates a personal profile, not a Page)
      const meRes = await fetch(
        `https://graph.facebook.com/v21.0/me?fields=id,name&access_token=${encodeURIComponent(configuredToken)}`
      );
      const meJson = (await meRes.json().catch(() => ({}))) as { id?: string; name?: string };
      if (meRes.ok && meJson.id === basicJson.id && /nonexisting field \(username\)/i.test(pageData.error?.message || "")) {
        return {
          ok: false,
          pageId: configuredPageId,
          pageToken: configuredToken,
          configuredToken,
          pageName: meJson.name || basicJson.name || "",
          errorCode: 100,
          error: `That token belongs to personal profile "${meJson.name || basicJson.name || basicJson.id}" — no Facebook Page was found in /me/accounts. Grant pages_show_list + pages_manage_posts and select a Facebook Page (or link Facebook Organic in Windsor.ai).`,
        };
      }
      return {
        ok: true,
        pageId: basicJson.id,
        pageToken: configuredToken,
        configuredToken,
        pageName: basicJson.name || "",
        autoResolved: false,
      };
    }
  }

  return {
    ok: false,
    pageId: configuredPageId,
    pageToken: configuredToken,
    configuredToken,
    errorCode: pageData.error?.code,
    error: redactSecrets(
      cleanText(pageData.error?.message || `Facebook API error (HTTP ${pageRes.status})`, 260),
      [configuredToken]
    ),
  };
}

async function publishToFacebook(input: {
  caption: string;
  fileId?: string;
  mediaType?: "photo" | "video";
}): Promise<PublishResult> {
  const resolved = await resolveFacebookPageCredentials();
  if (!resolved) {
    return {
      platform: "facebook",
      published: false,
      note: "Not posted — add META_PAGE_ACCESS_TOKEN and META_PAGE_ID in Settings > Secrets.",
    };
  }
  if (!resolved.ok) {
    return {
      platform: "facebook",
      published: false,
      note: resolved.error || "Facebook credentials could not be verified.",
    };
  }
  const pageToken = resolved.pageToken;
  const pageId = resolved.pageId;

  try {
    if (input.fileId && input.mediaType === "photo") {
      const media = await downloadTelegramMedia(input.fileId);
      if (media) {
        const form = new FormData();
        form.append(
          "source",
          new Blob([new Uint8Array(media.buffer)], { type: media.mimeType }),
          media.filename
        );
        form.append("caption", input.caption);
        form.append("access_token", pageToken);

        const graphRes = await fetch(
          `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/photos`,
          { method: "POST", body: form }
        );
        const graphData = (await graphRes.json().catch(() => ({}))) as {
          id?: string;
          post_id?: string;
          error?: { message?: string };
        };
        if (!graphRes.ok || (!graphData.id && !graphData.post_id)) {
          return {
            platform: "facebook",
            published: false,
            note: graphData.error?.message || `Facebook API rejected photo (${graphRes.status}).`,
          };
        }
        return {
          platform: "facebook",
          published: true,
          externalId: graphData.post_id || graphData.id,
          note: "Published photo live to your Facebook Page.",
        };
      }
    }

    if (input.fileId && input.mediaType === "video") {
      const media = await downloadTelegramMedia(input.fileId);
      if (!media) {
        return {
          platform: "facebook",
          published: false,
          note: "Could not download the video from Telegram to upload to Facebook.",
        };
      }
      const videoMime = media.mimeType.startsWith("video/") ? media.mimeType : "video/mp4";
      const form = new FormData();
      form.append(
        "source",
        new Blob([new Uint8Array(media.buffer)], { type: videoMime }),
        media.filename
      );
      form.append("description", input.caption);
      form.append("access_token", pageToken);

      const graphRes = await fetch(
        `https://graph-video.facebook.com/v21.0/${encodeURIComponent(pageId)}/videos`,
        { method: "POST", body: form }
      );
      const graphData = (await graphRes.json().catch(() => ({}))) as {
        id?: string;
        error?: { message?: string };
      };
      if (!graphRes.ok || !graphData.id) {
        return {
          platform: "facebook",
          published: false,
          note: graphData.error?.message || `Facebook API rejected video (${graphRes.status}).`,
        };
      }
      return {
        platform: "facebook",
        published: true,
        externalId: graphData.id,
        note: "Published video live to your Facebook Page.",
      };
    }

    const graphRes = await fetch(
      `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/feed`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ message: input.caption, access_token: pageToken }),
      }
    );
    const graphData = (await graphRes.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!graphRes.ok || !graphData.id) {
      return {
        platform: "facebook",
        published: false,
        note: graphData.error?.message || `Facebook API rejected post (${graphRes.status}).`,
      };
    }
    return {
      platform: "facebook",
      published: true,
      externalId: graphData.id,
      note: "Published live to your Facebook Page.",
    };
  } catch (err) {
    return {
      platform: "facebook",
      published: false,
      note: err instanceof Error ? err.message : "Network error reaching Facebook.",
    };
  }
}

function extractXError(data: unknown, fallback: string): string {
  if (typeof data !== "object" || data === null) return fallback;
  const obj = data as {
    detail?: string;
    title?: string;
    error?: string;
    errors?: { message?: string }[];
  };
  return obj.detail || obj.errors?.[0]?.message || obj.error || obj.title || fallback;
}

async function publishToX(input: {
  caption: string;
  fileId?: string;
  mediaType?: "photo" | "video";
}): Promise<PublishResult> {
  const creds = getXCredentialState();
  const tweetText = input.caption.slice(0, 280);

  if (!creds.publishReady) {
    return {
      platform: "x",
      published: false,
      note: creds.hasOAuth2Configured
        ? "Not posted — open Accounts or Settings and click Connect X to authorize your X account."
        : "Not posted — add X_CLIENT_ID and X_CLIENT_SECRET in Settings > Secrets, then click Connect X in Accounts.",
    };
  }

  let oauth2Bearer = "";
  if (creds.hasOAuth2Connected) {
    const refreshed = await getValidXOAuth2AccessToken();
    if (!refreshed) {
      return {
        platform: "x",
        published: false,
        note: "Not posted — your X authorization expired. Click Connect X in Accounts or Settings to reconnect.",
      };
    }
    oauth2Bearer = refreshed;
  } else if (creds.hasOAuth2Token) {
    oauth2Bearer = creds.accessToken;
  }

  let mediaId = "";

  if (input.fileId && (input.mediaType === "photo" || input.mediaType === "video")) {
    const isVideo = input.mediaType === "video";
    try {
      const media = await downloadTelegramMedia(input.fileId);
      if (!media) {
        return {
          platform: "x",
          published: false,
          note: `Could not download the ${isVideo ? "video" : "photo"} from Telegram to upload to X.`,
        };
      }
      const maxBytes = isVideo ? MAX_X_VIDEO_BYTES : MAX_X_IMAGE_BYTES;
      if (media.buffer.byteLength > maxBytes) {
        return {
          platform: "x",
          published: false,
          note: `${isVideo ? "Video" : "Photo"} is larger than the ${isVideo ? "20 MB" : "5 MB"} upload limit for X.`,
        };
      }

      if (oauth2Bearer) {
        const uploaded = await uploadXMediaV2(oauth2Bearer, media, input.mediaType);
        if (!uploaded.mediaId) {
          return {
            platform: "x",
            published: false,
            note: `X ${isVideo ? "video" : "image"} upload failed: ${uploaded.error || "Check that media.write scope is granted and reconnect X."}`,
          };
        }
        mediaId = uploaded.mediaId;
      } else if (creds.hasOAuth1 && !isVideo) {
        const uploadUrl = "https://upload.twitter.com/1.1/media/upload.json";
        const mediaData = media.buffer.toString("base64");
        const uploadAuth = buildOAuth1Header(
          "POST",
          uploadUrl,
          { media_data: mediaData },
          creds
        );
        const uploadBody = new URLSearchParams({ media_data: mediaData }).toString();
        const uploadRes = await fetch(uploadUrl, {
          method: "POST",
          headers: {
            Authorization: uploadAuth,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: uploadBody,
        });
        const uploadJson = (await uploadRes.json().catch(() => ({}))) as {
          media_id_string?: string;
        };
        if (!uploadRes.ok || !uploadJson.media_id_string) {
          return {
            platform: "x",
            published: false,
            note: `X image upload failed: ${extractXError(uploadJson, `HTTP ${uploadRes.status}`)}`,
          };
        }
        mediaId = uploadJson.media_id_string;
      } else {
        return {
          platform: "x",
          published: false,
          note: "Not posted — X video upload requires connecting X via OAuth 2.0 (click Connect X in Accounts or Settings).",
        };
      }
    } catch (err) {
      return {
        platform: "x",
        published: false,
        note: `X ${isVideo ? "video" : "image"} upload error: ${err instanceof Error ? err.message : "Network error."}`,
      };
    }
  }

  try {
    const tweetUrl = "https://api.x.com/2/tweets";
    const authHeader = oauth2Bearer
      ? `Bearer ${oauth2Bearer}`
      : buildOAuth1Header("POST", tweetUrl, {}, creds);

    const payload: Record<string, unknown> = { text: tweetText };
    if (mediaId) {
      payload.media = { media_ids: [mediaId] };
    }

    const tweetRes = await fetch(tweetUrl, {
      method: "POST",
      headers: {
        Authorization: authHeader,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const tweetJson = (await tweetRes.json().catch(() => ({}))) as {
      data?: { id?: string };
    };
    if (!tweetRes.ok || !tweetJson.data?.id) {
      const rawErr = extractXError(tweetJson, `HTTP ${tweetRes.status}`);
      const friendlyErr = /credit/i.test(rawErr)
        ? "X rejected the post: your X Developer account is out of API credits. Top up credits in console.x.com / developer.x.com."
        : `X rejected tweet: ${rawErr}`;
      return {
        platform: "x",
        published: false,
        note: friendlyErr,
      };
    }

    return {
      platform: "x",
      published: true,
      externalId: tweetJson.data.id,
      note: mediaId
        ? `Published ${input.mediaType === "video" ? "video" : "photo"} live to your X account.`
        : "Published live to your X account.",
    };
  } catch (err) {
    return {
      platform: "x",
      published: false,
      note: err instanceof Error ? err.message : "Network error reaching X.",
    };
  }
}

const WINDSOR_SOCIAL_CONNECTORS = [
  "instagram",
  "threads",
  "facebook_organic",
  "linkedin_organic",
  "youtube",
  "tiktok_organic",
  "twitter",
] as const;

type WindsorAccount = { connector: string; name: string; id: string; enabled?: boolean };

const WINDSOR_STATE_FILE = path.join(__dirname, ".data", "windsor_state.json");
const disabledWindsorConnectors = new Set<string>();

function loadWindsorState() {
  try {
    if (!fs.existsSync(WINDSOR_STATE_FILE)) return;
    const raw = fs.readFileSync(WINDSOR_STATE_FILE, "utf8");
    const parsed = JSON.parse(raw) as { disabledConnectors?: unknown };
    if (Array.isArray(parsed.disabledConnectors)) {
      for (const item of parsed.disabledConnectors) {
        if (typeof item === "string" && (WINDSOR_SOCIAL_CONNECTORS as readonly string[]).includes(item.toLowerCase())) {
          disabledWindsorConnectors.add(item.toLowerCase());
        }
      }
    }
  } catch (err) {
    console.warn("[windsor state load]", err instanceof Error ? err.message : err);
  }
}

function saveWindsorState() {
  try {
    const dir = path.dirname(WINDSOR_STATE_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const tmp = `${WINDSOR_STATE_FILE}.tmp`;
    fs.writeFileSync(
      tmp,
      JSON.stringify({ disabledConnectors: Array.from(disabledWindsorConnectors) }, null, 2),
      { encoding: "utf8", mode: 0o600 }
    );
    fs.renameSync(tmp, WINDSOR_STATE_FILE);
  } catch (err) {
    console.warn("[windsor state save]", err instanceof Error ? err.message : err);
  }
}

function isWindsorConnectorDisabled(connector: string): boolean {
  return disabledWindsorConnectors.has(connector.toLowerCase().trim());
}

function setWindsorConnectorDisabled(connector: string, disabled: boolean) {
  const key = connector.toLowerCase().trim();
  if (disabled) {
    disabledWindsorConnectors.add(key);
  } else {
    disabledWindsorConnectors.delete(key);
  }
  saveWindsorState();
}

loadWindsorState();

let windsorAccountsCache: { at: number; accounts: WindsorAccount[] } | null = null;

function redactWindsorKey(s: string, apiKey: string): string {
  return apiKey ? s.split(apiKey).join("[redacted]") : s;
}

function isSafePublicHttpsUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 2048) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return undefined;
    const host = parsed.hostname.toLowerCase();
    // Never leak Telegram bot file URLs or hit loopback/private/link-local hosts
    if (
      host === "api.telegram.org" ||
      host === "localhost" ||
      host.endsWith(".local") ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "169.254.169.254" ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return undefined;
    }
    return parsed.toString();
  } catch {
    return undefined;
  }
}

const DIRECT_VIDEO_URL_RE = /\.(?:mp4|mov|webm)(?:$|[?#])/i;
const DIRECT_IMAGE_URL_RE = /\.(?:jpe?g|png|webp)(?:$|[?#])/i;

function extractDirectMediaUrlFromText(
  raw: string
): { url: string; mediaType: "photo" | "video" } | undefined {
  if (!raw) return undefined;
  const matches = raw.match(/https:\/\/[^\s<>")']+/gi);
  if (!matches) return undefined;
  for (const candidate of matches) {
    const cleaned = candidate.replace(/[.,;:!?]+$/, "");
    const safe = isSafePublicHttpsUrl(cleaned);
    if (!safe) continue;
    if (DIRECT_VIDEO_URL_RE.test(safe)) return { url: safe, mediaType: "video" };
    if (DIRECT_IMAGE_URL_RE.test(safe)) return { url: safe, mediaType: "photo" };
  }
  return undefined;
}

function inferMediaTypeFromUrl(url?: string): "photo" | "video" | undefined {
  if (!url) return undefined;
  if (DIRECT_VIDEO_URL_RE.test(url)) return "video";
  if (DIRECT_IMAGE_URL_RE.test(url)) return "photo";
  return undefined;
}

function extractTelegramFileIdFromRelativeUrl(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  const m = trimmed.match(/^\/api\/telegram\/media\/([^/?#]+)$/);
  if (!m) return undefined;
  try {
    const decoded = decodeURIComponent(m[1]);
    return TELEGRAM_FILE_ID_RE.test(decoded) ? decoded : undefined;
  } catch {
    return undefined;
  }
}

// Resolve YouTube privacy from caption; defaults to "public" per owner preference.
function resolveYouTubePrivacy(caption: string): "public" | "private" | "unlisted" {
  const lower = (caption || "").toLowerCase();
  if (/\b(as private|keep private|make .*private|upload.*private|set.*private)\b/.test(lower)) {
    return "private";
  }
  if (/\b(as unlisted|keep unlisted|make .*unlisted|upload.*unlisted|set.*unlisted)\b/.test(lower)) {
    return "unlisted";
  }
  return "public";
}

function formatYouTubePrivacyLabel(p: "public" | "private" | "unlisted"): string {
  return p === "public" ? "Public" : p === "unlisted" ? "Unlisted" : "Private";
}

// Short-lived token-free HTTPS relay so Windsor (Threads/TikTok/Instagram/YouTube)
// can fetch Telegram photos & videos without ever seeing TELEGRAM_BOT_TOKEN.
interface TelegramRelayEntry {
  fileId: string;
  mediaType: "photo" | "video";
  expiresAt: number;
}
const TELEGRAM_RELAY_TTL_MS = 15 * 60_000;
const TELEGRAM_RELAY_MAX_ENTRIES = 64;
const TELEGRAM_RELAY_TOKEN_RE = /^([A-Za-z0-9_-]{24,64})(?:\.(?:jpg|png|mp4|mov|webm))?$/;
const telegramMediaRelay = new Map<string, TelegramRelayEntry>();

function createTelegramRelayUrl(
  fileId?: string,
  mediaType?: "photo" | "video"
): string | undefined {
  if (!fileId || !TELEGRAM_FILE_ID_RE.test(fileId)) return undefined;
  const baseUrl = getAppBaseUrl();
  const safeBase = isSafePublicHttpsUrl(baseUrl);
  if (!safeBase) return undefined;
  // AI Studio dev URLs sit behind a private login proxy so Windsor cannot fetch them.
  if (safeBase.includes("ais-dev-")) return undefined;

  const now = Date.now();
  for (const [k, v] of telegramMediaRelay.entries()) {
    if (v.expiresAt <= now) telegramMediaRelay.delete(k);
  }
  while (telegramMediaRelay.size >= TELEGRAM_RELAY_MAX_ENTRIES) {
    const oldest = telegramMediaRelay.keys().next().value;
    if (!oldest) break;
    telegramMediaRelay.delete(oldest);
  }

  const token = crypto.randomBytes(24).toString("base64url");
  const resolvedType: "photo" | "video" = mediaType === "video" ? "video" : "photo";
  telegramMediaRelay.set(token, {
    fileId,
    mediaType: resolvedType,
    expiresAt: now + TELEGRAM_RELAY_TTL_MS,
  });
  const ext = resolvedType === "video" ? "mp4" : "jpg";
  return `${safeBase.replace(/\/+$/, "")}/api/media/relay/${token}.${ext}`;
}

async function fetchWindsorAccounts(
  apiKey: string,
  options?: { forceRefresh?: boolean }
): Promise<{
  accounts: WindsorAccount[];
  linkedOk: boolean;
  allOk: boolean;
  linkedError: string;
}> {
  if (!options?.forceRefresh && windsorAccountsCache && Date.now() - windsorAccountsCache.at < 60_000) {
    return { accounts: windsorAccountsCache.accounts, linkedOk: true, allOk: true, linkedError: "" };
  }

  const [linkedResult, allResult] = await Promise.all([
    fetch(
      `https://onboard.windsor.ai/api/team/co-user-linked-accounts/?api_key=${encodeURIComponent(apiKey)}`
    )
      .then(async (r) => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => null) }))
      .catch((err) => ({
        ok: false,
        status: 0,
        body: { error: err instanceof Error ? err.message : "Network error" },
      })),
    fetch(
      `https://connectors.windsor.ai/all?api_key=${encodeURIComponent(apiKey)}&fields=source,account_id,account_name&date_preset=last_30d`
    )
      .then(async (r) => ({ ok: r.ok, status: r.status, body: await r.json().catch(() => null) }))
      .catch((err) => ({
        ok: false,
        status: 0,
        body: { error: err instanceof Error ? err.message : "Network error" },
      })),
  ]);

  const accountsMap = new Map<string, WindsorAccount>();
  const pushAccount = (connector: string, id: string, name: string) => {
    const cleanConn = cleanText(connector || "social", 64);
    const cleanId = cleanText(id, 120);
    const cleanName = cleanText(name || cleanId || cleanConn, 120);
    if (!cleanId && !cleanName) return;
    const key = `${cleanConn}::${cleanId || cleanName}`.toLowerCase();
    if (!accountsMap.has(key)) {
      accountsMap.set(key, { connector: cleanConn, name: cleanName, id: cleanId });
    }
  };

  const parseAccountItems = (raw: unknown) => {
    if (!raw) return;
    const items = Array.isArray(raw)
      ? raw
      : Array.isArray((raw as { data?: unknown[] }).data)
      ? (raw as { data: unknown[] }).data
      : Array.isArray((raw as { accounts?: unknown[] }).accounts)
      ? (raw as { accounts: unknown[] }).accounts
      : [];
    for (const entry of items) {
      if (typeof entry !== "object" || entry === null) continue;
      const obj = entry as Record<string, unknown>;
      const connector = String(
        obj["ds_id"] || obj["datasource"] || obj["source"] || obj["connector"] || "social"
      );
      const id = String(obj["account_id"] || obj["id"] || obj["external_id"] || "");
      const name = String(
        obj["account_name"] || obj["name"] || obj["username"] || obj["email"] || id || connector
      );
      pushAccount(connector, id, name);
    }
  };

  if (linkedResult.ok) parseAccountItems(linkedResult.body);
  if (allResult.ok) parseAccountItems(allResult.body);

  // Per-connector fallback — Windsor's /all endpoint omits some organic social sources
  if (accountsMap.size === 0) {
    await Promise.all(
      WINDSOR_SOCIAL_CONNECTORS.map(async (connector) => {
        try {
          const r = await fetch(
            `https://connectors.windsor.ai/${encodeURIComponent(connector)}?api_key=${encodeURIComponent(apiKey)}&fields=account_id,account_name&date_preset=last_30d`
          );
          if (!r.ok) return;
          const json = await r.json().catch(() => null);
          const rows = Array.isArray(json)
            ? json
            : Array.isArray((json as { data?: unknown[] } | null)?.data)
            ? (json as { data: unknown[] }).data
            : [];
          for (const row of rows) {
            if (typeof row !== "object" || row === null) continue;
            const obj = row as Record<string, unknown>;
            pushAccount(
              connector,
              String(obj["account_id"] || obj["id"] || ""),
              String(obj["account_name"] || obj["name"] || obj["username"] || "")
            );
          }
        } catch {
          // Best-effort account discovery
        }
      })
    );
  }

  const accounts = Array.from(accountsMap.values());
  if (accounts.length > 0) {
    windsorAccountsCache = { at: Date.now(), accounts };
  }

  const linkedError =
    !linkedResult.ok && !allResult.ok
      ? redactWindsorKey(
          cleanText(
            (linkedResult.body as { error?: string; detail?: string; message?: string } | null)?.error ||
              (linkedResult.body as { detail?: string } | null)?.detail ||
              (allResult.body as { error?: string } | null)?.error ||
              `HTTP ${linkedResult.status || allResult.status}`,
            160
          ),
          apiKey
        )
      : "";

  return { accounts, linkedOk: linkedResult.ok, allOk: allResult.ok, linkedError };
}

async function executeWindsorAction(
  connector: (typeof WINDSOR_SOCIAL_CONNECTORS)[number],
  accountId: string,
  action: string,
  params: Record<string, unknown>,
  apiKey: string
): Promise<{ ok: boolean; externalId?: string; message: string }> {
  try {
    const r = await fetch(
      `https://connectors.windsor.ai/${encodeURIComponent(connector)}/actions?api_key=${encodeURIComponent(apiKey)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ account: accountId, action, params }),
      }
    );
    const json = (await r.json().catch(() => null)) as Record<string, unknown> | null;
    if (!r.ok) {
      const errText =
        (json && (json["error"] || json["detail"] || json["message"])) ||
        `HTTP ${r.status}`;
      return {
        ok: false,
        message: redactWindsorKey(cleanText(String(errText), 240), apiKey),
      };
    }
    const resultObj =
      (json?.["result"] as Record<string, unknown> | undefined) ||
      (json?.["data"] as Record<string, unknown> | undefined) ||
      json;
    const rawId =
      resultObj?.["id"] ||
      resultObj?.["post_id"] ||
      resultObj?.["video_id"] ||
      resultObj?.["media_id"] ||
      json?.["id"];
    return {
      ok: true,
      externalId: rawId ? cleanText(String(rawId), 120) : undefined,
      message: "Published via Windsor.ai.",
    };
  } catch (err) {
    return {
      ok: false,
      message: redactWindsorKey(
        err instanceof Error ? err.message : "Could not reach Windsor.ai.",
        apiKey
      ),
    };
  }
}

async function publishViaWindsor(input: {
  platform: string;
  caption: string;
  fileId?: string;
  mediaType?: "photo" | "video";
  mediaUrl?: string;
}): Promise<PublishResult | null> {
  const apiKey = process.env["WINDSOR_API_KEY"]?.trim();
  if (!apiKey) return null;

  const p = input.platform;
  const connectorMap: Record<string, (typeof WINDSOR_SOCIAL_CONNECTORS)[number]> = {
    threads: "threads",
    youtube: "youtube",
    tiktok: "tiktok_organic",
    instagram: "instagram",
    linkedin: "linkedin_organic",
    facebook: "facebook_organic",
  };
  const connector = connectorMap[p];
  if (!connector) return null;

  if (isWindsorConnectorDisabled(connector)) {
    const label = p === "tiktok" ? "TikTok" : p === "youtube" ? "YouTube" : p === "linkedin" ? "LinkedIn" : p.charAt(0).toUpperCase() + p.slice(1);
    return {
      platform: p,
      published: false,
      note: `Not posted — ${label} is disconnected in PulsePilot. Re-enable it in Channels when you want to post again.`,
    };
  }

  const { accounts } = await fetchWindsorAccounts(apiKey);
  const account = accounts.find(
    (a) => a.connector.toLowerCase() === connector && a.id
  );
  if (!account) {
    return {
      platform: p,
      published: false,
      note: `Not posted — connect your ${p.charAt(0).toUpperCase() + p.slice(1)} account inside Windsor.ai and click Refresh Windsor.`,
    };
  }

  const safeMediaUrl =
    isSafePublicHttpsUrl(input.mediaUrl) ||
    createTelegramRelayUrl(input.fileId, input.mediaType);

  if (p === "threads") {
    if (safeMediaUrl) {
      const action = input.mediaType === "video" ? "create_video_post" : "create_image_post";
      const params =
        input.mediaType === "video"
          ? { video_url: safeMediaUrl, text: input.caption.slice(0, 500) }
          : { image_url: safeMediaUrl, text: input.caption.slice(0, 500) };
      const res = await executeWindsorAction("threads", account.id, action, params, apiKey);
      return {
        platform: p,
        published: res.ok,
        externalId: res.externalId,
        note: res.ok
          ? `Live on Threads (${account.name}) via Windsor.ai.`
          : `Threads publish failed: ${res.message}`,
      };
    }
    if (input.fileId) {
      return {
        platform: p,
        published: false,
        note: "Not posted — send this from your public Render bot (https://pulsepoints.onrender.com) so Threads can safely fetch the media without exposing your Telegram token, or paste a public HTTPS link.",
      };
    }
    const res = await executeWindsorAction(
      "threads",
      account.id,
      "create_text_post",
      { text: input.caption.slice(0, 500) },
      apiKey
    );
    return {
      platform: p,
      published: res.ok,
      externalId: res.externalId,
      note: res.ok
        ? `Live text post on Threads (${account.name}) via Windsor.ai.`
        : `Threads publish failed: ${res.message}`,
    };
  }

  if (p === "youtube") {
    const privacy = resolveYouTubePrivacy(input.caption);
    const privacyLabel = formatYouTubePrivacyLabel(privacy);
    if (input.mediaType === "photo") {
      return {
        platform: p,
        published: false,
        note: "Not posted — YouTube only accepts videos (not photos). Send a video file or public video link to post.",
      };
    }
    if (!safeMediaUrl) {
      return {
        platform: p,
        published: false,
        note: `Not posted — send a video file via your public Render bot or a public HTTPS video link (will upload as ${privacyLabel}).`,
      };
    }
    const title = input.caption.split("\n")[0]?.trim().slice(0, 100) || "PulsePilot Video";
    const res = await executeWindsorAction(
      "youtube",
      account.id,
      "upload_video",
      {
        video_url: safeMediaUrl,
        title,
        description: input.caption.slice(0, 5000),
        privacy_status: privacy,
        made_for_kids: false,
      },
      apiKey
    );
    return {
      platform: p,
      published: res.ok,
      externalId: res.externalId,
      note: res.ok
        ? `Uploaded to YouTube (${account.name}) as ${privacyLabel} via Windsor.ai.`
        : `YouTube upload failed: ${res.message}`,
    };
  }

  if (p === "tiktok") {
    const captionMedia = !safeMediaUrl ? extractDirectMediaUrlFromText(input.caption) : undefined;
    const tiktokMediaUrl = safeMediaUrl || captionMedia?.url;
    const resolvedType: "photo" | "video" =
      input.mediaType ||
      captionMedia?.mediaType ||
      inferMediaTypeFromUrl(tiktokMediaUrl) ||
      "video";

    if (!tiktokMediaUrl) {
      return {
        platform: p,
        published: false,
        note: input.fileId
          ? "Not posted — send this video or photo from your public Render bot (https://pulsepoints.onrender.com) so TikTok can fetch it without exposing your Telegram token, or paste a direct public HTTPS .mp4/.jpg link."
          : "Not posted — TikTok requires a video or photo (not text only). Send a video or photo via Telegram, or include a direct public HTTPS link (.mp4/.mov/.webm or .jpg/.png/.webp).",
      };
    }

    const formatTikTokError = (msg: string): string => {
      if (/11\s+december\s+2026|reconnect|sign in to tiktok|re-?auth|unauthori|scope|permission/i.test(msg)) {
        return `TikTok publish failed: ${msg} — Open https://onboard.windsor.ai/ to reconnect TikTok Organic, then tap Refresh Windsor in PulsePilot.`;
      }
      return `TikTok publish failed: ${msg}`;
    };

    if (resolvedType === "photo") {
      const titleLine = input.caption.split("\n")[0]?.trim().slice(0, 90);
      const captionText = input.caption.trim().slice(0, 4000);
      const basePhotoParams: Record<string, unknown> = {
        photo_urls: [tiktokMediaUrl],
        ...(titleLine ? { title: titleLine } : {}),
        ...(captionText ? { caption: captionText } : {}),
        privacy_level: "PUBLIC_TO_EVERYONE",
      };
      let res = await executeWindsorAction(
        "tiktok_organic",
        account.id,
        "create_photo_post",
        basePhotoParams,
        apiKey
      );
      if (!res.ok && /privacy|private account|follower_of_creator|public_to_everyone/i.test(res.message)) {
        res = await executeWindsorAction(
          "tiktok_organic",
          account.id,
          "create_photo_post",
          { ...basePhotoParams, privacy_level: "FOLLOWER_OF_CREATOR" },
          apiKey
        );
      }
      return {
        platform: p,
        published: res.ok,
        externalId: res.externalId,
        note: res.ok
          ? `Live photo on TikTok (${account.name}) via Windsor.ai.`
          : formatTikTokError(res.message),
      };
    }

    const videoCaption = input.caption.trim().slice(0, 2200);
    const res = await executeWindsorAction(
      "tiktok_organic",
      account.id,
      "create_video_post",
      {
        video_url: tiktokMediaUrl,
        ...(videoCaption ? { caption: videoCaption } : {}),
      },
      apiKey
    );
    return {
      platform: p,
      published: res.ok,
      externalId: res.externalId,
      note: res.ok
        ? `Live video on TikTok (${account.name}) via Windsor.ai.`
        : formatTikTokError(res.message),
    };
  }

  if (p === "linkedin") {
    const res = await executeWindsorAction(
      "linkedin_organic",
      account.id,
      "create_post",
      { text: input.caption.slice(0, 3000) },
      apiKey
    );
    return {
      platform: p,
      published: res.ok,
      externalId: res.externalId,
      note: res.ok
        ? `Live on LinkedIn (${account.name}) via Windsor.ai.`
        : `LinkedIn publish failed: ${res.message}`,
    };
  }

  if (p === "instagram") {
    if (!safeMediaUrl) {
      return {
        platform: p,
        published: false,
        note: "Not posted — Instagram via Windsor needs a direct public HTTPS image or video URL.",
      };
    }
    const action = input.mediaType === "video" ? "create_video_post" : "create_image_post";
    const params =
      input.mediaType === "video"
        ? { video_url: safeMediaUrl, caption: input.caption.slice(0, 2200) }
        : { image_url: safeMediaUrl, caption: input.caption.slice(0, 2200) };
    const res = await executeWindsorAction("instagram", account.id, action, params, apiKey);
    return {
      platform: p,
      published: res.ok,
      externalId: res.externalId,
      note: res.ok
        ? `Live on Instagram (${account.name}) via Windsor.ai.`
        : `Instagram publish failed: ${res.message}`,
    };
  }

  if (p === "facebook") {
    if (safeMediaUrl && input.mediaType === "video") {
      const title = input.caption.split("\n")[0]?.trim().slice(0, 100) || "PulsePilot Video";
      const res = await executeWindsorAction(
        "facebook_organic",
        account.id,
        "create_video_post",
        {
          video_url: safeMediaUrl,
          title,
          description: input.caption.slice(0, 63206),
        },
        apiKey
      );
      return {
        platform: p,
        published: res.ok,
        externalId: res.externalId,
        note: res.ok
          ? `Live video on Facebook (${account.name}) via Windsor.ai.`
          : `Facebook publish failed: ${res.message}`,
      };
    }
    if (safeMediaUrl) {
      const res = await executeWindsorAction(
        "facebook_organic",
        account.id,
        "create_photo_post",
        {
          image_url: safeMediaUrl,
          caption: input.caption.slice(0, 63206),
        },
        apiKey
      );
      return {
        platform: p,
        published: res.ok,
        externalId: res.externalId,
        note: res.ok
          ? `Live photo on Facebook (${account.name}) via Windsor.ai.`
          : `Facebook publish failed: ${res.message}`,
      };
    }
    if (input.fileId) {
      return {
        platform: p,
        published: false,
        note: "Not posted — send this from your public Render bot (https://pulsepoints.onrender.com) so Facebook via Windsor can safely fetch the media.",
      };
    }
    const res = await executeWindsorAction(
      "facebook_organic",
      account.id,
      "create_post",
      { message: input.caption.slice(0, 63206) },
      apiKey
    );
    return {
      platform: p,
      published: res.ok,
      externalId: res.externalId,
      note: res.ok
        ? `Live on Facebook (${account.name}) via Windsor.ai.`
        : `Facebook publish failed: ${res.message}`,
    };
  }

  return null;
}

async function publishToYouTubeDirect(input: {
  caption: string;
  fileId?: string;
  mediaType?: "photo" | "video";
  mediaUrl?: string;
}): Promise<PublishResult | null> {
  const accessToken = await getValidYouTubeAccessToken();
  if (!accessToken) return null;

  const conn = getOwnerYouTubeConnection();
  let videoBuffer: Buffer | null = null;
  let mimeType = "video/mp4";

  if (input.fileId && input.mediaType === "video") {
    const downloaded = await downloadTelegramMedia(input.fileId);
    if (downloaded) {
      videoBuffer = downloaded.buffer;
      mimeType = downloaded.mimeType.startsWith("video/") ? downloaded.mimeType : "video/mp4";
    }
  } else {
    const safeUrl = isSafePublicHttpsUrl(input.mediaUrl);
    if (safeUrl && input.mediaType !== "photo") {
      try {
        const mediaRes = await fetch(safeUrl);
        if (mediaRes.ok) {
          const contentLen = Number(mediaRes.headers.get("content-length") || "0");
          if (contentLen <= 25 * 1024 * 1024) {
            const ab = await mediaRes.arrayBuffer();
            if (ab.byteLength <= 25 * 1024 * 1024) {
              videoBuffer = Buffer.from(ab);
              const ct = mediaRes.headers.get("content-type") || "";
              if (ct.startsWith("video/")) mimeType = ct.split(";")[0].trim();
            }
          }
        }
      } catch {
        // Fall through to honest error message
      }
    }
  }

  if (input.mediaType === "photo") {
    return {
      platform: "youtube",
      published: false,
      note: "Not posted — YouTube only accepts videos (not photos). Send a video file or video link to upload.",
    };
  }

  if (!videoBuffer) {
    return {
      platform: "youtube",
      published: false,
      note: "Not posted — attach a video file (from Telegram) or a public HTTPS video link (max 25 MB) to upload directly to YouTube.",
    };
  }

  const privacy = resolveYouTubePrivacy(input.caption);
  const privacyLabel = formatYouTubePrivacyLabel(privacy);

  try {
    const title = input.caption.split("\n")[0]?.trim().slice(0, 100) || "PulsePilot Video";
    const initRes = await fetch(
      "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
          "X-Upload-Content-Length": String(videoBuffer.length),
          "X-Upload-Content-Type": mimeType,
        },
        body: JSON.stringify({
          snippet: { title, description: input.caption.slice(0, 5000), categoryId: "22" },
          status: { privacyStatus: privacy, selfDeclaredMadeForKids: false },
        }),
      }
    );
    const uploadUrl = initRes.headers.get("location");
    if (!initRes.ok || !uploadUrl) {
      const errJson = (await initRes.json().catch(() => ({}))) as {
        error?: { message?: string };
      };
      return {
        platform: "youtube",
        published: false,
        note: errJson.error?.message || `YouTube upload init failed (${initRes.status}).`,
      };
    }

    const putRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": mimeType,
        "Content-Length": String(videoBuffer.length),
      },
      body: new Uint8Array(videoBuffer),
    });
    const putData = (await putRes.json().catch(() => ({}))) as {
      id?: string;
      error?: { message?: string };
    };
    if (!putRes.ok || !putData.id) {
      return {
        platform: "youtube",
        published: false,
        note: putData.error?.message || `YouTube upload failed (${putRes.status}).`,
      };
    }
    return {
      platform: "youtube",
      published: true,
      externalId: putData.id,
      note: `Uploaded directly to YouTube${conn?.channelTitle ? ` (${conn.channelTitle})` : ""} as ${privacyLabel}: https://youtu.be/${putData.id}`,
    };
  } catch (err) {
    return {
      platform: "youtube",
      published: false,
      note: err instanceof Error ? err.message : "YouTube upload failed.",
    };
  }
}

async function publishToTikTokDirect(input: {
  caption: string;
  fileId?: string;
  mediaType?: "photo" | "video";
  mediaUrl?: string;
}): Promise<PublishResult | null> {
  const conn = getOwnerTikTokConnection();
  if (!conn) return null;
  const accessToken = await getValidTikTokAccessToken();
  if (!accessToken) {
    return {
      platform: "tiktok",
      published: false,
      note: "TikTok direct session expired — open Channels and tap Connect TikTok to sign in again.",
    };
  }

  const captionMedia = !isSafePublicHttpsUrl(input.mediaUrl)
    ? extractDirectMediaUrlFromText(input.caption)
    : undefined;
  const explicitUrl = isSafePublicHttpsUrl(input.mediaUrl) || captionMedia?.url;
  const resolvedType: "photo" | "video" =
    input.mediaType ||
    captionMedia?.mediaType ||
    inferMediaTypeFromUrl(explicitUrl) ||
    "video";

  const label = conn.username ? `@${conn.username}` : conn.displayName || "TikTok";

  try {
    if (resolvedType === "photo") {
      const photoUrl = explicitUrl || createTelegramRelayUrl(input.fileId, "photo");
      if (!photoUrl) {
        return {
          platform: "tiktok",
          published: false,
          note: "Not posted directly — TikTok photo posts need a public HTTPS image link (or Render relay).",
        };
      }
      const titleLine = input.caption.split("\n")[0]?.trim().slice(0, 90) || "";
      const desc = input.caption.trim().slice(0, 4000);
      const tryPhotoInit = async (privacyLevel: "PUBLIC_TO_EVERYONE" | "SELF_ONLY") => {
        const initRes = await fetch("https://open.tiktokapis.com/v2/post/publish/content/init/", {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json; charset=UTF-8",
          },
          body: JSON.stringify({
            media_type: "PHOTO",
            post_mode: "DIRECT_POST",
            post_info: {
              ...(titleLine ? { title: titleLine } : {}),
              ...(desc ? { description: desc } : {}),
              privacy_level: privacyLevel,
              disable_comment: false,
              auto_add_music: true,
            },
            source_info: {
              source: "PULL_FROM_URL",
              photo_cover_index: 0,
              photo_images: [photoUrl],
            },
          }),
        });
        const initJson = (await initRes.json().catch(() => ({}))) as {
          data?: { publish_id?: string };
          error?: { code?: string; message?: string };
        };
        return { ok: initRes.ok && initJson.error?.code === "ok", initJson, status: initRes.status };
      };

      let privacyUsed: "PUBLIC_TO_EVERYONE" | "SELF_ONLY" = "PUBLIC_TO_EVERYONE";
      let attempt = await tryPhotoInit("PUBLIC_TO_EVERYONE");
      if (
        !attempt.ok &&
        /unaudited_client|private_accounts|privacy/i.test(
          `${attempt.initJson.error?.code || ""} ${attempt.initJson.error?.message || ""}`
        )
      ) {
        privacyUsed = "SELF_ONLY";
        attempt = await tryPhotoInit("SELF_ONLY");
      }
      if (!attempt.ok) {
        return {
          platform: "tiktok",
          published: false,
          note: `TikTok direct photo failed: ${redactSecrets(
            cleanText(attempt.initJson.error?.message || attempt.initJson.error?.code || `HTTP ${attempt.status}`, 240),
            [accessToken]
          )}`,
        };
      }
      return {
        platform: "tiktok",
        published: true,
        externalId: attempt.initJson.data?.publish_id,
        note: `Direct photo sent to TikTok (${label})${privacyUsed === "SELF_ONLY" ? " as Private draft (TikTok requires app audit for Public direct posts)." : "."}`,
      };
    }

    // Video direct upload: prefer FILE_UPLOAD for Telegram video files, PULL_FROM_URL for links
    const title = input.caption.trim().slice(0, 2200);
    if (input.fileId) {
      const media = await downloadTelegramMedia(input.fileId);
      if (media && media.buffer.length > 0) {
        const videoSize = media.buffer.length;
        const tryVideoInit = async (privacyLevel: "PUBLIC_TO_EVERYONE" | "SELF_ONLY") => {
          const initRes = await fetch("https://open.tiktokapis.com/v2/post/publish/video/init/", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${accessToken}`,
              "Content-Type": "application/json; charset=UTF-8",
            },
            body: JSON.stringify({
              post_info: {
                ...(title ? { title } : {}),
                privacy_level: privacyLevel,
                disable_duet: false,
                disable_comment: false,
                disable_stitch: false,
              },
              source_info: {
                source: "FILE_UPLOAD",
                video_size: videoSize,
                chunk_size: videoSize,
                total_chunk_count: 1,
              },
            }),
          });
          const initJson = (await initRes.json().catch(() => ({}))) as {
            data?: { publish_id?: string; upload_url?: string };
            error?: { code?: string; message?: string };
          };
          return { ok: initRes.ok && initJson.error?.code === "ok", initJson, status: initRes.status };
        };

        let privacyUsed: "PUBLIC_TO_EVERYONE" | "SELF_ONLY" = "PUBLIC_TO_EVERYONE";
        let attempt = await tryVideoInit("PUBLIC_TO_EVERYONE");
        if (
          !attempt.ok &&
          /unaudited_client|private_accounts|privacy/i.test(
            `${attempt.initJson.error?.code || ""} ${attempt.initJson.error?.message || ""}`
          )
        ) {
          privacyUsed = "SELF_ONLY";
          attempt = await tryVideoInit("SELF_ONLY");
        }
        if (!attempt.ok || !attempt.initJson.data?.upload_url) {
          return {
            platform: "tiktok",
            published: false,
            note: `TikTok direct video init failed: ${redactSecrets(
              cleanText(attempt.initJson.error?.message || attempt.initJson.error?.code || `HTTP ${attempt.status}`, 240),
              [accessToken]
            )}`,
          };
        }

        const safeMime = media.mimeType.startsWith("video/") ? media.mimeType.split(";")[0].trim() : "video/mp4";
        const uploadRes = await fetch(attempt.initJson.data.upload_url, {
          method: "PUT",
          headers: {
            "Content-Type": safeMime,
            "Content-Length": String(videoSize),
            "Content-Range": `bytes 0-${videoSize - 1}/${videoSize}`,
          },
          body: new Uint8Array(media.buffer),
        });
        if (!uploadRes.ok) {
          return {
            platform: "tiktok",
            published: false,
            note: `TikTok direct video upload failed (HTTP ${uploadRes.status}).`,
          };
        }
        return {
          platform: "tiktok",
          published: true,
          externalId: attempt.initJson.data.publish_id,
          note: `Direct video uploaded to TikTok (${label})${privacyUsed === "SELF_ONLY" ? " as Private draft (TikTok requires app audit for Public direct posts)." : "."}`,
        };
      }
    }

    if (explicitUrl) {
      const initRes = await fetch("https://open.tiktokapis.com/v2/post/publish/video/init/", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${accessToken}`,
          "Content-Type": "application/json; charset=UTF-8",
        },
        body: JSON.stringify({
          post_info: {
            ...(title ? { title } : {}),
            privacy_level: "PUBLIC_TO_EVERYONE",
            disable_duet: false,
            disable_comment: false,
            disable_stitch: false,
          },
          source_info: {
            source: "PULL_FROM_URL",
            video_url: explicitUrl,
          },
        }),
      });
      const initJson = (await initRes.json().catch(() => ({}))) as {
        data?: { publish_id?: string };
        error?: { code?: string; message?: string };
      };
      if (!initRes.ok || initJson.error?.code !== "ok") {
        return {
          platform: "tiktok",
          published: false,
          note: `TikTok direct video link failed: ${redactSecrets(
            cleanText(initJson.error?.message || initJson.error?.code || `HTTP ${initRes.status}`, 240),
            [accessToken]
          )}`,
        };
      }
      return {
        platform: "tiktok",
        published: true,
        externalId: initJson.data?.publish_id,
        note: `Direct video submitted to TikTok (${label}).`,
      };
    }

    return {
      platform: "tiktok",
      published: false,
      note: "Not posted — TikTok requires a video or photo.",
    };
  } catch (err) {
    return {
      platform: "tiktok",
      published: false,
      note: `TikTok direct publish failed: ${redactSecrets(
        err instanceof Error ? err.message : "Network error",
        [accessToken]
      )}`,
    };
  }
}

async function publishToPlatform(input: {
  platform: string;
  caption: string;
  fileId?: string;
  mediaType?: "photo" | "video";
  mediaUrl?: string;
}): Promise<PublishResult> {
  const p = input.platform.toLowerCase().trim();
  if (p === "facebook") {
    const directFb = await publishToFacebook(input);
    if (directFb.published) return directFb;
    const windsorFb = await publishViaWindsor({ ...input, platform: "facebook" });
    if (windsorFb?.published) return windsorFb;
    if (windsorFb) {
      return {
        platform: "facebook",
        published: false,
        note: `${windsorFb.note} (Direct token also failed: ${directFb.note})`,
      };
    }
    return directFb;
  }
  if (p === "x" || p === "twitter") {
    return publishToX(input);
  }
  if (p === "tiktok") {
    const directTt = await publishToTikTokDirect(input);
    if (directTt?.published) return directTt;
    const windsorTt = await publishViaWindsor({ ...input, platform: "tiktok" });
    if (windsorTt?.published) return windsorTt;
    if (directTt && windsorTt) {
      return {
        platform: "tiktok",
        published: false,
        note: `${windsorTt.note} (Direct TikTok also failed: ${directTt.note})`,
      };
    }
    if (directTt) return directTt;
    if (windsorTt) return windsorTt;
  }
  if (p === "youtube") {
    const directYt = await publishToYouTubeDirect(input);
    if (directYt?.published) return directYt;
    if (input.mediaType !== "photo") {
      const windsorYt = await publishViaWindsor({ ...input, platform: "youtube" });
      if (windsorYt?.published) return windsorYt;
      if (directYt) return directYt;
      if (windsorYt) return windsorYt;
    } else if (directYt) {
      return directYt;
    }
  }
  if (["threads", "youtube", "tiktok", "instagram", "linkedin"].includes(p)) {
    const windsorResult = await publishViaWindsor({ ...input, platform: p });
    if (windsorResult) return windsorResult;
  }
  return {
    platform: p,
    published: false,
    note: `Not posted — add ${p.toUpperCase()} API credentials in Settings > Secrets or connect it in Windsor.ai.`,
  };
}

const PLATFORM_DISPLAY_LABELS: Record<string, string> = {
  x: "X",
  facebook: "Facebook",
  instagram: "Instagram",
  tiktok: "TikTok",
  youtube: "YouTube",
  linkedin: "LinkedIn",
  threads: "Threads",
};

function formatPlatformLabel(platform: string): string {
  return PLATFORM_DISPLAY_LABELS[platform] || platform;
}

function formatPublishReceiptLines(results: PublishResult[]): string {
  return results
    .map((r) => {
      const label = formatPlatformLabel(r.platform);
      if (r.published) {
        return `- ${label}: Live${r.externalId ? ` (${r.externalId})` : ""}`;
      }
      const cleanNote = (r.note || "Failed")
        .replace(/^(?:Not posted\s*[—–-]\s*)+/i, "")
        .replace(/\s+/g, " ")
        .trim();
      return `- ${label}: ${cleanNote.slice(0, 140)}`;
    })
    .join("\n");
}

function formatTelegramPublishFeedback(input: {
  mediaType?: "photo" | "video";
  title?: string;
  caption?: string;
  results: PublishResult[];
  scheduledFor?: string;
  jobId?: string;
}): string {
  const okList = input.results.filter((r) => r.published);
  const failList = input.results.filter((r) => !r.published);
  const total = input.results.length;
  const okNames = okList.map((r) => formatPlatformLabel(r.platform)).join(", ");
  const header = input.scheduledFor
    ? `Scheduled (#${input.jobId || ""}) — ${okList.length}/${total} posted`
    : `Posted ${okList.length}/${total}`;

  const lines: string[] = [okNames ? `${header}: ${okNames}` : header];
  if (failList.length > 0) {
    lines.push("Failed:");
    lines.push(formatPublishReceiptLines(failList));
  }
  return lines.join("\n");
}

const app = express();
app.set("trust proxy", 1);
app.use(express.json({ limit: "2mb" }));

// Safe iframe-friendly headers (no X-Frame-Options: DENY)
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  next();
});

// Temporary token-free media relay so Windsor (TikTok/Threads/YouTube/Instagram)
// can fetch Telegram photos/videos safely — supports HEAD & byte-range probes.
app.get("/api/media/relay/:tokenAndExt", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Accept-Ranges", "bytes");
  const raw = typeof req.params.tokenAndExt === "string" ? req.params.tokenAndExt : "";
  const match = raw.match(TELEGRAM_RELAY_TOKEN_RE);
  if (!match) {
    res.status(404).end();
    return;
  }
  const entry = telegramMediaRelay.get(match[1]);
  if (!entry || entry.expiresAt <= Date.now()) {
    telegramMediaRelay.delete(match[1]);
    res.status(404).end();
    return;
  }
  try {
    const media = await downloadTelegramMedia(entry.fileId);
    if (!media) {
      res.status(404).end();
      return;
    }
    const safeMime =
      media.mimeType.startsWith("image/") || media.mimeType.startsWith("video/")
        ? media.mimeType.split(";")[0].trim()
        : entry.mediaType === "video"
        ? "video/mp4"
        : "image/jpeg";
    const total = media.buffer.length;
    res.setHeader("Content-Type", safeMime);

    const rangeHeader = typeof req.headers.range === "string" ? req.headers.range : "";
    if (rangeHeader) {
      const m = rangeHeader.match(/bytes=(\d*)-(\d*)/);
      if (m) {
        const start = m[1] ? Number(m[1]) : 0;
        const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
        if (Number.isFinite(start) && Number.isFinite(end) && start >= 0 && start <= end && start < total) {
          const chunk = media.buffer.subarray(start, end + 1);
          res.setHeader("Content-Range", `bytes ${start}-${end}/${total}`);
          res.setHeader("Content-Length", String(chunk.length));
          res.status(206);
          if (req.method === "HEAD") {
            res.end();
            return;
          }
          res.send(chunk);
          return;
        }
        res.setHeader("Content-Range", `bytes */${total}`);
        res.status(416).end();
        return;
      }
    }

    res.setHeader("Content-Length", String(total));
    res.status(200);
    if (req.method === "HEAD") {
      res.end();
      return;
    }
    res.send(media.buffer);
  } catch {
    res.status(502).end();
  }
});

// ---------------------------------------------------------------------------
// 1. System Status & Integrations Overview (presence flags only, never values)
// ---------------------------------------------------------------------------
// Lightweight keep-alive & scheduler tick endpoints for 24/7 external monitors (UptimeRobot / cron-job.org)
app.get("/api/ping", (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.json({ ok: true, ts: new Date().toISOString() });
  setImmediate(() => {
    void runDueTelegramJobs().catch(() => {});
  });
});

app.get("/api/cron/tick", async (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  await runDueTelegramJobs().catch(() => {});
  const pendingJobs = telegramScheduledJobs.filter((j) => j.status === "pending").length;
  res.json({ ok: true, pendingJobs, ts: new Date().toISOString() });
});

app.get("/api/system/status", (req, res) => {
  res.json({
    ok: true,
    app: "PulsePilot",
    integrations: getIntegrationPresence(),
    appUrl: process.env["APP_URL"]?.trim() || `${req.protocol}://${req.get("host")}`,
  });
});

// ---------------------------------------------------------------------------
// 1b. X OAuth 2.0 (PKCE) Popup Flow Routes
// ---------------------------------------------------------------------------
const X_STATE_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: "none" as const,
  path: "/",
};

const X_SESSION_COOKIE_BASE = {
  httpOnly: true,
  secure: true,
  sameSite: "none" as const,
  path: "/",
};

app.get("/api/auth/x/status", async (_req, res) => {
  const existingX = getOwnerXConnection();
  if (existingX && existingX.expiresAt <= Date.now() + 60_000 && existingX.refreshToken) {
    await getValidXOAuth2AccessToken();
  }
  const xState = getXCredentialState();
  const mode = xState.hasOAuth2Connected
    ? "oauth2"
    : xState.hasOAuth1
    ? "oauth1"
    : xState.hasOAuth2Token
    ? "env_token"
    : "none";
  const missingSecrets: string[] = [];
  if (!xState.clientId) missingSecrets.push("X_CLIENT_ID");
  if (!xState.clientSecret) missingSecrets.push("X_CLIENT_SECRET");

  res.json({
    configured: xState.hasOAuth2Configured,
    connected: xState.publishReady,
    mode,
    username: xState.oauth2Conn?.username || "",
    name: xState.oauth2Conn?.name || "",
    photoReady: xState.photoReady,
    callbackUrl: getXRedirectUri(),
    missingSecrets,
    hasLegacyApiKey: Boolean(xState.apiKey),
    lastAttempt: xGlobalStore.__xLastOAuthAttempt || null,
  });
});

app.get("/api/auth/x/url", (req, res) => {
  const clientId = process.env["X_CLIENT_ID"]?.trim() || "";
  const clientSecret = process.env["X_CLIENT_SECRET"]?.trim() || "";
  if (!clientId || !clientSecret) {
    res.status(400).json({
      error: "Add X_CLIENT_ID and X_CLIENT_SECRET in Settings > Secrets first.",
    });
    return;
  }

  const useLegacyCallback = req.query["mode"] === "legacy";
  const useBasicScopes = req.query["scopes"] === "basic";
  const callbackPath = useLegacyCallback ? "/api/auth/x/callback" : X_OAUTH_CALLBACK_PATH;
  const redirectUri = `${getAppBaseUrl()}${callbackPath}`;

  const { state, nonce, codeChallenge } = createXOAuthState(redirectUri);
  res.cookie(X_OAUTH_STATE_COOKIE, nonce, {
    ...X_STATE_COOKIE_BASE,
    maxAge: X_OAUTH_STATE_TTL_MS,
  });

  const params = new URLSearchParams({
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    scope: useBasicScopes ? X_OAUTH_SCOPES_BASIC : X_OAUTH_SCOPES,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  res.json({
    url: `https://x.com/i/oauth2/authorize?${params.toString()}`,
    redirectUri,
    scopes: useBasicScopes ? "basic" : "full",
  });
});

app.get(
  [X_OAUTH_CALLBACK_PATH, `${X_OAUTH_CALLBACK_PATH}/`, "/api/auth/x/callback", "/api/auth/x/callback/"],
  async (req, res) => {
  const cookies = parseRequestCookies(req.headers.cookie);
  const error = typeof req.query["error"] === "string" ? req.query["error"] : undefined;
  const errorDesc =
    typeof req.query["error_description"] === "string"
      ? req.query["error_description"]
      : undefined;
  const code = typeof req.query["code"] === "string" ? req.query["code"] : undefined;
  const state = typeof req.query["state"] === "string" ? req.query["state"] : undefined;
  const stateNonce = cookies[X_OAUTH_STATE_COOKIE];

  res.clearCookie(X_OAUTH_STATE_COOKIE, X_STATE_COOKIE_BASE);

  if (error) {
    const reason = errorDesc || `X returned error: ${error}`;
    recordXOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason));
    return;
  }

  if (!code) {
    const reason = "No authorization code returned by X.";
    recordXOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason));
    return;
  }

  if (!stateNonce) {
    const reason =
      "Your browser did not send the security cookie back (third-party cookies may be blocked in the preview iframe). Open the Development App URL directly in a browser tab or allow third-party cookies, then click Connect X again.";
    recordXOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason));
    return;
  }

  const consumed = consumeXOAuthState(state, stateNonce);
  if (!consumed) {
    const reason = "OAuth state was expired or did not match — please click Connect X again.";
    recordXOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason));
    return;
  }

  const clientId = process.env["X_CLIENT_ID"]?.trim() || "";
  const clientSecret = process.env["X_CLIENT_SECRET"]?.trim() || "";
  if (!clientId || !clientSecret) {
    const reason = "X_CLIENT_ID or X_CLIENT_SECRET is missing.";
    recordXOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason));
    return;
  }

  try {
    const basicAuth = Buffer.from(
      `${encodeURIComponent(clientId)}:${encodeURIComponent(clientSecret)}`
    ).toString("base64");
    const tokenResp = await fetch("https://api.x.com/2/oauth2/token", {
      method: "POST",
      headers: {
        Authorization: `Basic ${basicAuth}`,
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: consumed.redirectUri,
        code_verifier: consumed.codeVerifier,
      }),
    });
    const tokenData = (await tokenResp.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };

    if (!tokenResp.ok || !tokenData.access_token) {
      throw new Error(
        tokenData.error_description || tokenData.error || `Token exchange failed (HTTP ${tokenResp.status})`
      );
    }

    let username = "";
    let name = "";
    try {
      const meRes = await fetch("https://api.x.com/2/users/me", {
        headers: { Authorization: `Bearer ${tokenData.access_token}` },
      });
      if (meRes.ok) {
        const meJson = (await meRes.json().catch(() => ({}))) as {
          data?: { username?: string; name?: string };
        };
        username = meJson.data?.username || "";
        name = meJson.data?.name || "";
      }
    } catch {
      // Non-fatal profile lookup failure
    }

    setOwnerXConnection({
      accessToken: tokenData.access_token,
      refreshToken: tokenData.refresh_token || "",
      expiresAt: Date.now() + (tokenData.expires_in || 7200) * 1000,
      username,
      name,
      connectedAt: new Date().toISOString(),
    });
    recordXOAuthAttempt("ok", username ? `Connected as @${username}` : "Connected to X");

    const sessionId = crypto.randomBytes(32).toString("hex");
    xOAuthSessions.set(sessionId, Date.now() + X_OAUTH_SESSION_TTL_MS);
    res.cookie(X_OAUTH_SESSION_COOKIE, sessionId, {
      ...X_SESSION_COOKIE_BASE,
      maxAge: X_OAUTH_SESSION_TTL_MS,
    });
    res.type("html").send(renderOAuthCallbackHtml(true));
  } catch (err) {
    const reason = err instanceof Error ? err.message : "X token exchange failed";
    console.error("[X OAuth callback]", reason);
    recordXOAuthAttempt("error", reason);
    res.status(500).type("html").send(renderOAuthCallbackHtml(false, reason));
  }
});

app.post("/api/auth/x/disconnect", (req, res) => {
  if (!isAllowedXOrigin(req.headers.origin)) {
    res.status(403).json({ error: "Forbidden origin" });
    return;
  }
  const cookies = parseRequestCookies(req.headers.cookie);
  const sid = cookies[X_OAUTH_SESSION_COOKIE];
  if (sid) xOAuthSessions.delete(sid);
  setOwnerXConnection(null);
  res.clearCookie(X_OAUTH_SESSION_COOKIE, X_SESSION_COOKIE_BASE);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// 1c. YouTube OAuth 2.0 (PKCE) Popup Flow Routes
// ---------------------------------------------------------------------------
app.get("/api/auth/youtube/status", async (_req, res) => {
  const clientId = process.env["YOUTUBE_CLIENT_ID"]?.trim() || "";
  const clientSecret = process.env["YOUTUBE_CLIENT_SECRET"]?.trim() || "";
  const existingYt = getOwnerYouTubeConnection();
  if (existingYt && existingYt.expiresAt <= Date.now() + 60_000 && existingYt.refreshToken) {
    await getValidYouTubeAccessToken();
  }
  const conn = getOwnerYouTubeConnection();
  const missingSecrets: string[] = [];
  if (!clientId) missingSecrets.push("YOUTUBE_CLIENT_ID");
  if (!clientSecret) missingSecrets.push("YOUTUBE_CLIENT_SECRET");

  res.json({
    configured: Boolean(clientId && clientSecret),
    connected: Boolean(conn?.accessToken && (conn.expiresAt > Date.now() + 5_000 || conn.refreshToken)),
    channelId: conn?.channelId || "",
    channelTitle: conn?.channelTitle || "",
    callbackUrl: getYouTubeRedirectUri(),
    missingSecrets,
    lastAttempt: ytGlobalStore.__ytLastOAuthAttempt || null,
  });
});

app.get("/api/auth/youtube/url", (_req, res) => {
  const clientId = process.env["YOUTUBE_CLIENT_ID"]?.trim() || "";
  const clientSecret = process.env["YOUTUBE_CLIENT_SECRET"]?.trim() || "";
  if (!clientId || !clientSecret) {
    res.status(400).json({
      error: "Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in Settings > Secrets first.",
    });
    return;
  }

  const redirectUri = getYouTubeRedirectUri();
  const { state, nonce, codeChallenge } = createYouTubeOAuthState(redirectUri);
  res.cookie(YT_OAUTH_STATE_COOKIE, nonce, {
    ...X_STATE_COOKIE_BASE,
    maxAge: X_OAUTH_STATE_TTL_MS,
  });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: YT_OAUTH_SCOPES,
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  res.json({
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    redirectUri,
  });
});

app.get([YT_OAUTH_CALLBACK_PATH, `${YT_OAUTH_CALLBACK_PATH}/`], async (req, res) => {
  const cookies = parseRequestCookies(req.headers.cookie);
  const error = typeof req.query["error"] === "string" ? req.query["error"] : undefined;
  const code = typeof req.query["code"] === "string" ? req.query["code"] : undefined;
  const state = typeof req.query["state"] === "string" ? req.query["state"] : undefined;
  const stateNonce = cookies[YT_OAUTH_STATE_COOKIE];

  res.clearCookie(YT_OAUTH_STATE_COOKIE, X_STATE_COOKIE_BASE);

  if (error) {
    const reason = `Google returned error: ${error}`;
    recordYouTubeOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason, "YouTube"));
    return;
  }
  if (!code || !state || !stateNonce) {
    const reason = "Missing authorization code or security cookie — please click Connect YouTube again.";
    recordYouTubeOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason, "YouTube"));
    return;
  }
  const consumed = consumeYouTubeOAuthState(state, stateNonce);
  if (!consumed) {
    const reason = "YouTube OAuth session expired — please click Connect YouTube again.";
    recordYouTubeOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason, "YouTube"));
    return;
  }

  const clientId = process.env["YOUTUBE_CLIENT_ID"]?.trim() || "";
  const clientSecret = process.env["YOUTUBE_CLIENT_SECRET"]?.trim() || "";
  try {
    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: consumed.redirectUri,
        code_verifier: consumed.codeVerifier,
      }),
    });
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      error_description?: string;
      error?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(
        tokenJson.error_description || tokenJson.error || `Token exchange failed (${tokenRes.status})`
      );
    }

    let channelId = "";
    let channelTitle = "";
    try {
      const chRes = await fetch(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        { headers: { Authorization: `Bearer ${tokenJson.access_token}` } }
      );
      if (chRes.ok) {
        const chJson = (await chRes.json().catch(() => ({}))) as {
          items?: { id?: string; snippet?: { title?: string } }[];
        };
        channelId = chJson.items?.[0]?.id || "";
        channelTitle = chJson.items?.[0]?.snippet?.title || "";
      }
    } catch {
      // Non-fatal channel lookup
    }

    setOwnerYouTubeConnection({
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token || "",
      expiresAt: Date.now() + (tokenJson.expires_in || 3600) * 1000,
      channelId,
      channelTitle,
      connectedAt: new Date().toISOString(),
    });
    recordYouTubeOAuthAttempt(
      "ok",
      channelTitle ? `Connected channel: ${channelTitle}` : "Connected to YouTube"
    );
    res.type("html").send(renderOAuthCallbackHtml(true, undefined, "YouTube"));
  } catch (err) {
    const reason = err instanceof Error ? err.message : "YouTube token exchange failed";
    recordYouTubeOAuthAttempt("error", reason);
    res.status(500).type("html").send(renderOAuthCallbackHtml(false, reason, "YouTube"));
  }
});

app.post("/api/auth/youtube/disconnect", (req, res) => {
  if (!isAllowedXOrigin(req.headers.origin)) {
    res.status(403).json({ error: "Forbidden origin" });
    return;
  }
  setOwnerYouTubeConnection(null);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// 1c-bis. Encrypted OAuth Vault Sync/Restore (survives Render sleep/redeploy)
// ---------------------------------------------------------------------------
app.get("/api/auth/oauth/vault", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (req.headers.origin && !isAllowedXOrigin(req.headers.origin)) {
    res.status(403).json({ error: "Forbidden origin" });
    return;
  }
  const caller = await verifyFirebaseBearerToken(req);
  if (!caller) {
    res.status(401).json({ error: "Verified sign-in required." });
    return;
  }

  let ytConn = getOwnerYouTubeConnection();
  if (ytConn) {
    if (!ytConn.ownerUid) {
      ytConn = { ...ytConn, ownerUid: caller.uid };
      setOwnerYouTubeConnection(ytConn);
    } else if (ytConn.ownerUid !== caller.uid) {
      ytConn = null;
    }
  }

  let xConn = getOwnerXConnection();
  if (xConn) {
    if (!xConn.ownerUid) {
      xConn = { ...xConn, ownerUid: caller.uid };
      setOwnerXConnection(xConn);
    } else if (xConn.ownerUid !== caller.uid) {
      xConn = null;
    }
  }

  let fbConn = getOwnerFacebookConnection();
  if (fbConn) {
    if (!fbConn.ownerUid) {
      fbConn = { ...fbConn, ownerUid: caller.uid };
      setOwnerFacebookConnection(fbConn);
    } else if (fbConn.ownerUid !== caller.uid) {
      fbConn = null;
    }
  }

  let ttConn = getOwnerTikTokConnection();
  if (ttConn) {
    if (!ttConn.ownerUid) {
      ttConn = { ...ttConn, ownerUid: caller.uid };
      setOwnerTikTokConnection(ttConn);
    } else if (ttConn.ownerUid !== caller.uid) {
      ttConn = null;
    }
  }

  res.json({
    ok: true,
    youtube: ytConn ? encryptOAuthBundle("youtube", ytConn) : null,
    x: xConn ? encryptOAuthBundle("x", xConn) : null,
    facebook: fbConn ? encryptOAuthBundle("facebook", fbConn) : null,
    tiktok: ttConn ? encryptOAuthBundle("tiktok", ttConn) : null,
  });
});

app.post("/api/auth/oauth/restore", async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!isAllowedXOrigin(req.headers.origin)) {
    res.status(403).json({ error: "Forbidden origin" });
    return;
  }
  const caller = await verifyFirebaseBearerToken(req);
  if (!caller) {
    res.status(401).json({ error: "Verified sign-in required." });
    return;
  }

  const youtubeCipher = typeof req.body?.youtube === "string" ? req.body.youtube : "";
  const xCipher = typeof req.body?.x === "string" ? req.body.x : "";
  const facebookCipher = typeof req.body?.facebook === "string" ? req.body.facebook : "";
  const tiktokCipher = typeof req.body?.tiktok === "string" ? req.body.tiktok : "";

  const restored = { youtube: false, x: false, facebook: false, tiktok: false };
  const refreshed = { youtube: false, x: false, facebook: false, tiktok: false };
  const updatedVault: {
    youtube?: string | null;
    x?: string | null;
    facebook?: string | null;
    tiktok?: string | null;
  } = {};

  if (youtubeCipher) {
    const decodedYt = decryptOAuthBundle("youtube", youtubeCipher);
    if (decodedYt && isValidYouTubeConnPayload(decodedYt)) {
      if (!decodedYt.ownerUid || decodedYt.ownerUid === caller.uid) {
        const currentYt = getOwnerYouTubeConnection();
        const shouldRestore =
          !currentYt ||
          (!currentYt.ownerUid && decodedYt.connectedAt >= currentYt.connectedAt) ||
          (currentYt.ownerUid === caller.uid && decodedYt.connectedAt > currentYt.connectedAt);
        if (shouldRestore) {
          const nextYt: YouTubeTokenConnection = { ...decodedYt, ownerUid: caller.uid };
          setOwnerYouTubeConnection(nextYt);
          restored.youtube = true;
          if (nextYt.expiresAt <= Date.now() + 60_000 && nextYt.refreshToken) {
            const fresh = await getValidYouTubeAccessToken();
            if (fresh) {
              refreshed.youtube = true;
              const latestYt = getOwnerYouTubeConnection();
              updatedVault.youtube = latestYt ? encryptOAuthBundle("youtube", latestYt) : null;
            }
          }
          const finalYt = getOwnerYouTubeConnection();
          if (finalYt?.accessToken) {
            recordYouTubeOAuthAttempt(
              "ok",
              finalYt.channelTitle
                ? `Restored channel: ${finalYt.channelTitle}`
                : "Restored YouTube connection"
            );
          }
        }
      }
    }
  }

  if (xCipher) {
    const decodedX = decryptOAuthBundle("x", xCipher);
    if (decodedX && isValidXConnPayload(decodedX)) {
      if (!decodedX.ownerUid || decodedX.ownerUid === caller.uid) {
        const currentX = getOwnerXConnection();
        const shouldRestore =
          !currentX ||
          (!currentX.ownerUid && decodedX.connectedAt >= currentX.connectedAt) ||
          (currentX.ownerUid === caller.uid && decodedX.connectedAt > currentX.connectedAt);
        if (shouldRestore) {
          const nextX: XTokenConnection = { ...decodedX, ownerUid: caller.uid };
          setOwnerXConnection(nextX);
          restored.x = true;
          if (nextX.expiresAt <= Date.now() + 60_000 && nextX.refreshToken) {
            const fresh = await getValidXOAuth2AccessToken();
            if (fresh) {
              refreshed.x = true;
              const latestX = getOwnerXConnection();
              updatedVault.x = latestX ? encryptOAuthBundle("x", latestX) : null;
            }
          }
          const finalX = getOwnerXConnection();
          if (finalX?.accessToken) {
            recordXOAuthAttempt(
              "ok",
              finalX.username ? `Restored as @${finalX.username}` : "Restored X connection"
            );
          }
        }
      }
    }
  }

  if (facebookCipher) {
    const decodedFb = decryptOAuthBundle("facebook", facebookCipher);
    if (decodedFb && isValidFacebookConnPayload(decodedFb)) {
      if (!decodedFb.ownerUid || decodedFb.ownerUid === caller.uid) {
        const currentFb = getOwnerFacebookConnection();
        const shouldRestore =
          !currentFb ||
          (!currentFb.ownerUid && decodedFb.connectedAt >= currentFb.connectedAt) ||
          (currentFb.ownerUid === caller.uid && decodedFb.connectedAt > currentFb.connectedAt);
        if (shouldRestore) {
          const nextFb: FacebookPageConnection = { ...decodedFb, ownerUid: caller.uid };
          setOwnerFacebookConnection(nextFb);
          restored.facebook = true;
          recordFacebookOAuthAttempt(
            "ok",
            nextFb.pageName ? `Restored Page: ${nextFb.pageName}` : "Restored Facebook Page"
          );
        }
      }
    }
  }

  if (tiktokCipher) {
    const decodedTt = decryptOAuthBundle("tiktok", tiktokCipher);
    if (decodedTt && isValidTikTokConnPayload(decodedTt)) {
      if (!decodedTt.ownerUid || decodedTt.ownerUid === caller.uid) {
        const currentTt = getOwnerTikTokConnection();
        const shouldRestore =
          !currentTt ||
          (!currentTt.ownerUid && decodedTt.connectedAt >= currentTt.connectedAt) ||
          (currentTt.ownerUid === caller.uid && decodedTt.connectedAt > currentTt.connectedAt);
        if (shouldRestore) {
          const nextTt: TikTokTokenConnection = { ...decodedTt, ownerUid: caller.uid };
          setOwnerTikTokConnection(nextTt);
          restored.tiktok = true;
          if (nextTt.expiresAt <= Date.now() + 60_000 && nextTt.refreshToken) {
            const fresh = await getValidTikTokAccessToken();
            if (fresh) {
              refreshed.tiktok = true;
              const latestTt = getOwnerTikTokConnection();
              updatedVault.tiktok = latestTt ? encryptOAuthBundle("tiktok", latestTt) : null;
            }
          }
          const finalTt = getOwnerTikTokConnection();
          if (finalTt?.accessToken) {
            recordTikTokOAuthAttempt(
              "ok",
              finalTt.username ? `Restored @${finalTt.username}` : "Restored TikTok connection"
            );
          }
        }
      }
    }
  }

  const finalYt = getOwnerYouTubeConnection();
  const finalX = getOwnerXConnection();
  const finalFb = getOwnerFacebookConnection();
  const finalTt = getOwnerTikTokConnection();
  res.json({
    ok: true,
    restored,
    refreshed,
    youtubeConnected: Boolean(finalYt?.accessToken && (finalYt.expiresAt > Date.now() + 5_000 || finalYt.refreshToken)),
    xConnected: Boolean(finalX?.accessToken && (finalX.expiresAt > Date.now() + 5_000 || finalX.refreshToken)),
    facebookConnected: Boolean(finalFb?.pageAccessToken && finalFb?.pageId),
    tiktokConnected: Boolean(finalTt?.accessToken && (finalTt.expiresAt > Date.now() + 5_000 || finalTt.refreshToken)),
    updatedVault,
  });
});

// ---------------------------------------------------------------------------
// 1c-quater. TikTok OAuth 2.0 (Login Kit v2 + Direct Posting) Routes
// ---------------------------------------------------------------------------
app.get("/api/auth/tiktok/status", async (_req, res) => {
  const clientKey = process.env["TIKTOK_CLIENT_KEY"]?.trim() || "";
  const clientSecret = process.env["TIKTOK_CLIENT_SECRET"]?.trim() || "";
  const missingSecrets: string[] = [];
  if (!clientKey) missingSecrets.push("TIKTOK_CLIENT_KEY");
  if (!clientSecret) missingSecrets.push("TIKTOK_CLIENT_SECRET");
  let conn = getOwnerTikTokConnection();
  if (conn && conn.expiresAt <= Date.now() + 60_000 && conn.refreshToken) {
    await getValidTikTokAccessToken();
    conn = getOwnerTikTokConnection();
  }
  const connected = Boolean(conn?.accessToken && (conn.expiresAt > Date.now() + 5_000 || conn.refreshToken));
  res.json({
    configured: Boolean(clientKey && clientSecret),
    connected,
    username: conn?.username || undefined,
    displayName: conn?.displayName || undefined,
    callbackUrl: getTikTokRedirectUri(),
    missingSecrets,
    lastAttempt: ttGlobalStore.__ttLastOAuthAttempt || null,
  });
});

app.get("/api/auth/tiktok/url", (_req, res) => {
  const clientKey = process.env["TIKTOK_CLIENT_KEY"]?.trim() || "";
  const clientSecret = process.env["TIKTOK_CLIENT_SECRET"]?.trim() || "";
  if (!clientKey || !clientSecret) {
    res.status(400).json({
      error: "Add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in Environment / Secrets first.",
    });
    return;
  }
  const redirectUri = getTikTokRedirectUri();
  const { state, nonce, codeChallenge } = createTikTokOAuthState(redirectUri);
  res.cookie(TT_OAUTH_STATE_COOKIE, nonce, {
    ...X_STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });
  const params = new URLSearchParams({
    client_key: clientKey,
    scope: TT_OAUTH_SCOPES,
    response_type: "code",
    redirect_uri: redirectUri,
    state,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
  });
  res.json({
    url: `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`,
    redirectUri,
  });
});

app.get([TT_OAUTH_CALLBACK_PATH, `${TT_OAUTH_CALLBACK_PATH}/`], async (req, res) => {
  const cookies = parseRequestCookies(req.headers.cookie);
  const error = typeof req.query["error"] === "string" ? req.query["error"] : undefined;
  const errorDescription =
    typeof req.query["error_description"] === "string" ? req.query["error_description"] : undefined;
  const code = typeof req.query["code"] === "string" ? req.query["code"] : undefined;
  const state = typeof req.query["state"] === "string" ? req.query["state"] : undefined;
  const nonce = cookies[TT_OAUTH_STATE_COOKIE] || "";
  res.clearCookie(TT_OAUTH_STATE_COOKIE, X_STATE_COOKIE_BASE);

  if (error) {
    const reason = cleanText(errorDescription || error, 240);
    recordTikTokOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason, "TikTok"));
    return;
  }
  if (!code || !state || !nonce) {
    recordTikTokOAuthAttempt("error", "Missing OAuth authorization code or browser state cookie.");
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, "Missing TikTok authorization state.", "TikTok"));
    return;
  }
  const verified = consumeTikTokOAuthState(state, nonce);
  if (!verified) {
    recordTikTokOAuthAttempt("error", "Invalid or expired TikTok OAuth state.");
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, "Invalid or expired TikTok authorization state.", "TikTok"));
    return;
  }
  const clientKey = process.env["TIKTOK_CLIENT_KEY"]?.trim() || "";
  const clientSecret = process.env["TIKTOK_CLIENT_SECRET"]?.trim() || "";
  if (!clientKey || !clientSecret) {
    res.status(500).type("html").send(renderOAuthCallbackHtml(false, "TikTok app credentials are missing on the server.", "TikTok"));
    return;
  }
  try {
    const tokenBody = new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      code,
      grant_type: "authorization_code",
      redirect_uri: verified.redirectUri,
      code_verifier: verified.codeVerifier,
    });
    const tokenRes = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: tokenBody.toString(),
    });
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
      open_id?: string;
      error?: string;
      error_description?: string;
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      const msg = cleanText(
        tokenJson.error_description || tokenJson.error || `TikTok token exchange failed (HTTP ${tokenRes.status})`,
        240
      );
      recordTikTokOAuthAttempt("error", msg);
      res.status(400).type("html").send(renderOAuthCallbackHtml(false, msg, "TikTok"));
      return;
    }

    let username = "";
    let displayName = "TikTok Creator";
    try {
      const infoRes = await fetch(
        "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name,username",
        {
          headers: { Authorization: `Bearer ${tokenJson.access_token}` },
        }
      );
      const infoJson = (await infoRes.json().catch(() => ({}))) as {
        data?: { user?: { open_id?: string; display_name?: string; username?: string } };
      };
      if (infoRes.ok && infoJson.data?.user) {
        username = cleanText(infoJson.data.user.username || "", 80);
        displayName = cleanText(infoJson.data.user.display_name || username || "TikTok Creator", 100);
      }
    } catch {
      // Optional profile lookup failure is non-fatal
    }

    setOwnerTikTokConnection({
      openId: tokenJson.open_id || "",
      username,
      displayName,
      accessToken: tokenJson.access_token,
      refreshToken: tokenJson.refresh_token || "",
      expiresAt: Date.now() + (typeof tokenJson.expires_in === "number" ? tokenJson.expires_in : 86400) * 1000,
      connectedAt: new Date().toISOString(),
    });
    recordTikTokOAuthAttempt(
      "ok",
      username ? `Connected @${username}` : `Connected ${displayName}`
    );
    res.status(200).type("html").send(renderOAuthCallbackHtml(true, undefined, "TikTok"));
  } catch (err) {
    const msg = cleanText(
      err instanceof Error ? err.message : "Could not complete TikTok sign-in.",
      240
    );
    recordTikTokOAuthAttempt("error", msg);
    res.status(500).type("html").send(renderOAuthCallbackHtml(false, msg, "TikTok"));
  }
});

app.post("/api/auth/tiktok/disconnect", (req, res) => {
  if (!isAllowedXOrigin(req.headers.origin)) {
    res.status(403).json({ error: "Forbidden origin" });
    return;
  }
  setOwnerTikTokConnection(null);
  recordTikTokOAuthAttempt("ok", "Disconnected TikTok account.");
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// 1c-ter. Facebook OAuth 2.0 (1-click Page Token Exchange) Routes
// ---------------------------------------------------------------------------
app.get("/api/auth/facebook/url", (_req, res) => {
  const appId = process.env["META_APP_ID"]?.trim() || "";
  const appSecret = process.env["META_APP_SECRET"]?.trim() || "";
  if (!appId || !appSecret) {
    res.status(400).json({
      error: "Add META_APP_ID and META_APP_SECRET in Environment / Secrets first.",
    });
    return;
  }

  const redirectUri = getFacebookRedirectUri();
  const { state, nonce } = createFacebookOAuthState(redirectUri);
  res.cookie(FB_OAUTH_STATE_COOKIE, nonce, {
    ...X_STATE_COOKIE_BASE,
    maxAge: 10 * 60 * 1000,
  });

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: FB_OAUTH_SCOPES,
    state,
  });
  res.json({
    url: `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`,
    redirectUri,
  });
});

app.get([FB_OAUTH_CALLBACK_PATH, `${FB_OAUTH_CALLBACK_PATH}/`], async (req, res) => {
  const cookies = parseRequestCookies(req.headers.cookie);
  const error = typeof req.query["error"] === "string" ? req.query["error"] : undefined;
  const errorDesc =
    typeof req.query["error_description"] === "string"
      ? req.query["error_description"]
      : undefined;
  const code = typeof req.query["code"] === "string" ? req.query["code"] : undefined;
  const state = typeof req.query["state"] === "string" ? req.query["state"] : undefined;
  const stateNonce = cookies[FB_OAUTH_STATE_COOKIE];

  res.clearCookie(FB_OAUTH_STATE_COOKIE, X_STATE_COOKIE_BASE);

  if (error) {
    const reason = cleanText(errorDesc || `Facebook returned error: ${error}`, 260);
    recordFacebookOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason, "Facebook"));
    return;
  }
  if (!code || !state || !stateNonce) {
    const reason = "Missing authorization code or security cookie — please tap Connect Facebook again.";
    recordFacebookOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason, "Facebook"));
    return;
  }
  const consumed = consumeFacebookOAuthState(state, stateNonce);
  if (!consumed) {
    const reason = "Facebook login session expired — please tap Connect Facebook again.";
    recordFacebookOAuthAttempt("error", reason);
    res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason, "Facebook"));
    return;
  }

  const appId = process.env["META_APP_ID"]?.trim() || "";
  const appSecret = process.env["META_APP_SECRET"]?.trim() || "";
  let shortToken = "";
  let longToken = "";
  try {
    // 1. Exchange authorization code -> short-lived user token
    const tokenParams = new URLSearchParams({
      client_id: appId,
      client_secret: appSecret,
      redirect_uri: consumed.redirectUri,
      code,
    });
    const tokenRes = await fetch(
      `https://graph.facebook.com/v21.0/oauth/access_token?${tokenParams.toString()}`
    );
    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      error?: { message?: string };
    };
    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(
        cleanText(tokenJson.error?.message || `Facebook token exchange failed (${tokenRes.status})`, 240)
      );
    }
    shortToken = tokenJson.access_token;

    // 2. Upgrade short-lived user token -> long-lived user token (so Page tokens never expire)
    const exchangeParams = new URLSearchParams({
      grant_type: "fb_exchange_token",
      client_id: appId,
      client_secret: appSecret,
      fb_exchange_token: shortToken,
    });
    const longRes = await fetch(
      `https://graph.facebook.com/v21.0/oauth/access_token?${exchangeParams.toString()}`
    );
    const longJson = (await longRes.json().catch(() => ({}))) as {
      access_token?: string;
    };
    longToken = longRes.ok && longJson.access_token ? longJson.access_token : shortToken;

    // 3. Fetch Pages managed by this user (returns permanent Page Access Tokens)
    const acctRes = await fetch(
      `https://graph.facebook.com/v21.0/me/accounts?fields=id,name,access_token,category&access_token=${encodeURIComponent(longToken)}`
    );
    const acctJson = (await acctRes.json().catch(() => ({}))) as {
      data?: { id?: string; name?: string; access_token?: string }[];
      error?: { message?: string };
    };
    const pages = Array.isArray(acctJson.data)
      ? acctJson.data.filter((p) => p?.id && p?.access_token)
      : [];

    if (pages.length === 0) {
      const reason = acctJson.error?.message
        ? redactSecrets(cleanText(acctJson.error.message, 220), [shortToken, longToken])
        : "Facebook login worked, but no Facebook Page was found or selected. Please make sure you own a Facebook Page (not just a personal profile) and tick it in the permission screen.";
      recordFacebookOAuthAttempt("error", reason);
      res.status(400).type("html").send(renderOAuthCallbackHtml(false, reason, "Facebook"));
      return;
    }

    const preferredId = process.env["META_PAGE_ID"]?.trim() || "";
    const chosen = pages.find((p) => p.id === preferredId) || pages[0];

    setOwnerFacebookConnection({
      pageId: chosen.id!,
      pageName: chosen.name || "Facebook Page",
      pageAccessToken: chosen.access_token!,
      connectedAt: new Date().toISOString(),
      neverExpires: true,
    });
    recordFacebookOAuthAttempt("ok", `Connected Page: ${chosen.name || chosen.id}`);
    res.type("html").send(renderOAuthCallbackHtml(true, undefined, "Facebook"));
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "Facebook login failed.";
    const reason = redactSecrets(cleanText(rawMsg, 240), [shortToken, longToken, appSecret]);
    recordFacebookOAuthAttempt("error", reason);
    res.status(500).type("html").send(renderOAuthCallbackHtml(false, reason, "Facebook"));
  }
});

app.post("/api/auth/facebook/disconnect", (req, res) => {
  if (!isAllowedXOrigin(req.headers.origin)) {
    res.status(403).json({ error: "Forbidden origin" });
    return;
  }
  setOwnerFacebookConnection(null);
  res.json({ ok: true });
});

// ---------------------------------------------------------------------------
// 1d. Facebook Page Live Read-Only Health Check (never posts, never leaks token)
// ---------------------------------------------------------------------------
app.get("/api/facebook/status", async (_req, res) => {
  const oauthAppId = process.env["META_APP_ID"]?.trim() || "";
  const oauthAppSecret = process.env["META_APP_SECRET"]?.trim() || "";
  const oauthConfigured = Boolean(oauthAppId && oauthAppSecret);
  const missingOAuthSecrets: string[] = [];
  if (!oauthAppId) missingOAuthSecrets.push("META_APP_ID");
  if (!oauthAppSecret) missingOAuthSecrets.push("META_APP_SECRET");
  const oauthConn = getOwnerFacebookConnection();
  const oauthMeta = {
    oauthConfigured,
    oauthConnected: Boolean(oauthConn?.pageAccessToken && oauthConn?.pageId),
    callbackUrl: getFacebookRedirectUri(),
    missingOAuthSecrets,
    lastAttempt: fbGlobalStore.__fbLastOAuthAttempt || null,
  };

  const configuredToken =
    oauthConn?.pageAccessToken || process.env["META_PAGE_ACCESS_TOKEN"]?.trim() || "";
  const configuredPageId =
    oauthConn?.pageId || process.env["META_PAGE_ID"]?.trim() || "";
  if (!configuredToken || !configuredPageId) {
    const missing: string[] = [];
    if (!configuredToken) missing.push("META_PAGE_ACCESS_TOKEN");
    if (!configuredPageId) missing.push("META_PAGE_ID");
    return res.json({
      configured: false,
      connected: false,
      missingSecrets: missing,
      error: oauthConfigured
        ? "Tap Connect Facebook to link your Facebook Page in one click."
        : `Missing ${missing.join(" and ")} in Settings > Secrets.`,
      ...oauthMeta,
    });
  }

  try {
    const resolved = await resolveFacebookPageCredentials();
    if (!resolved || !resolved.ok) {
      return res.json({
        configured: true,
        connected: false,
        pageId: resolved?.pageId || configuredPageId,
        pageName: resolved?.pageName || undefined,
        error: resolved?.error || "Could not verify Facebook Page credentials.",
        errorCode: resolved?.errorCode,
        ...oauthMeta,
      });
    }

    const pageId = resolved.pageId;
    const pageToken = resolved.pageToken;
    const redactToken = (s: string) => redactSecrets(s, [configuredToken, pageToken]);

    // Check read-only post list access AND granted permissions when available
    let canReadPosts = false;
    let postsCheckError = "";
    try {
      const postsRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(pageId)}/published_posts?fields=id&limit=1&access_token=${encodeURIComponent(pageToken)}`
      );
      const postsJson = (await postsRes.json().catch(() => ({}))) as {
        data?: unknown[];
        error?: { message?: string; code?: number };
      };
      if (postsRes.ok && Array.isArray(postsJson.data)) {
        canReadPosts = true;
      } else {
        postsCheckError = redactToken(
          cleanText(postsJson.error?.message || `HTTP ${postsRes.status}`, 200)
        );
      }
    } catch {
      postsCheckError = "Could not verify published posts permission.";
    }

    let grantedScopes: string[] = [];
    let missingScopes: string[] = [];
    try {
      const debugRes = await fetch(
        `https://graph.facebook.com/v21.0/debug_token?input_token=${encodeURIComponent(pageToken)}&access_token=${encodeURIComponent(pageToken)}`
      );
      const debugJson = (await debugRes.json().catch(() => ({}))) as {
        data?: {
          is_valid?: boolean;
          type?: string;
          expires_at?: number;
          scopes?: string[];
        };
      };
      if (debugRes.ok && debugJson.data) {
        grantedScopes = Array.isArray(debugJson.data.scopes) ? debugJson.data.scopes : [];
        const required = ["pages_manage_posts", "pages_read_engagement"];
        missingScopes = required.filter((s) => !grantedScopes.includes(s));
        return res.json({
          configured: true,
          connected: Boolean(debugJson.data.is_valid !== false),
          pageId: resolved.pageId,
          pageName: resolved.pageName || "",
          username: resolved.username || "",
          fanCount: resolved.fanCount,
          link: resolved.link || "",
          autoResolved: Boolean(resolved.autoResolved || oauthMeta.oauthConnected),
          tokenType: debugJson.data.type || "",
          expiresAt:
            typeof debugJson.data.expires_at === "number" && debugJson.data.expires_at > 0
              ? new Date(debugJson.data.expires_at * 1000).toISOString()
              : null,
          neverExpires: debugJson.data.expires_at === 0,
          canReadPosts,
          postsCheckError: postsCheckError || undefined,
          grantedScopes,
          missingScopes,
          publishReady: missingScopes.length === 0,
          ...oauthMeta,
        });
      }
    } catch {
      // Fall back to basic page response
    }

    return res.json({
      configured: true,
      connected: true,
      pageId: resolved.pageId,
      pageName: resolved.pageName || "",
      username: resolved.username || "",
      fanCount: resolved.fanCount,
      link: resolved.link || "",
      autoResolved: Boolean(resolved.autoResolved || oauthMeta.oauthConnected),
      canReadPosts,
      postsCheckError: postsCheckError || undefined,
      publishReady: canReadPosts,
      ...oauthMeta,
    });
  } catch (err) {
    return res.status(502).json({
      configured: true,
      connected: false,
      pageId: configuredPageId,
      error: redactSecrets(
        err instanceof Error ? err.message : "Could not reach Facebook Graph API.",
        [configuredToken]
      ),
      ...oauthMeta,
    });
  }
});

// ---------------------------------------------------------------------------
// 2. Gemini AI Endpoints (Interactions API, gemini-helium, server-side only)
// ---------------------------------------------------------------------------
app.post("/api/ai/chat", async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error:
        "Gemini AI is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.",
    });
  }

  const message = cleanText(req.body?.message, 3000);
  if (!message) {
    return res.status(400).json({ error: "Please enter a message." });
  }

  const brandName = cleanText(req.body?.brandName, 80) || "PulsePilot";
  const brandVoice = cleanText(req.body?.brandVoice, 400) || "sharp, warm, clear, modern";
  const contextSummary = cleanText(req.body?.contextSummary, 3500);
  const history: { role: string; content: string }[] = Array.isArray(req.body?.history)
    ? req.body.history
        .slice(-8)
        .filter(
          (h: unknown): h is { role: string; content: string } =>
            typeof h === "object" &&
            h !== null &&
            typeof (h as { role?: unknown }).role === "string" &&
            typeof (h as { content?: unknown }).content === "string"
        )
    : [];

  const systemInstruction = `You are the AI social media strategist and automation brain inside ${brandName}.
Your brand voice is: ${brandVoice}.
You help the user plan content, write platform-native captions, set smart reminders, analyze what to post next, and prepare posts for Telegram approval.
Workspace snapshot:
${contextSummary || "No workspace items loaded yet."}

Keep answers crisp, practical, and directly actionable.
When the user asks to create a post, draft something, or set a reminder, include a concrete suggestedAction object in your JSON response so the UI can offer a 1-click button to save it straight to Firebase.`;

  const historyLines = history
    .map((h: { role: string; content: string }) => `${h.role === "assistant" ? "Assistant" : "User"}: ${cleanText(h.content, 600)}`)
    .join("\n");

  const prompt = historyLines
    ? `Recent conversation:\n${historyLines}\n\nLatest user message:\n${message}`
    : message;

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-3.5-flash-lite",
      input: prompt,
      system_instruction: systemInstruction,
      generation_config: { thinking_level: "minimal" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            reply: {
              type: "string",
              description: "Friendly, concise strategist response to the user.",
            },
            suggestedAction: {
              type: "object",
              properties: {
                type: {
                  type: "string",
                  enum: ["none", "create_post", "create_reminder", "send_telegram"],
                },
                title: { type: "string" },
                caption: { type: "string" },
                platform: {
                  type: "string",
                  enum: ["instagram", "tiktok", "youtube", "x", "linkedin", "facebook", "threads"],
                },
                dueAt: { type: "string" },
                hashtags: {
                  type: "array",
                  items: { type: "string" },
                },
              },
              required: ["type"],
            },
          },
          required: ["reply"],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || "";
    if (!rawText) {
      return res.status(502).json({ error: "Gemini returned an empty response." });
    }
    const parsed = JSON.parse(rawText) as {
      reply: string;
      suggestedAction?: Record<string, unknown>;
    };
    res.json({
      reply: parsed.reply,
      suggestedAction:
        parsed.suggestedAction && parsed.suggestedAction.type !== "none"
          ? parsed.suggestedAction
          : null,
    });
  } catch (err) {
    console.error("[/api/ai/chat]", err);
    const msg = err instanceof Error ? err.message : "Failed to reach Gemini AI.";
    res.status(502).json({ error: msg });
  }
});

app.post("/api/ai/compose", async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: "Gemini AI is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.",
    });
  }

  const topic = cleanText(req.body?.topic, 1200);
  const platform = cleanText(req.body?.platform, 32) || "instagram";
  const tone = cleanText(req.body?.tone, 64) || "bold and authentic";
  const goal = cleanText(req.body?.goal, 120) || "drive engagement and saves";
  const brandVoice = cleanText(req.body?.brandVoice, 400);

  if (!topic) {
    return res.status(400).json({ error: "Please provide a post topic or idea." });
  }

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: `Create a high-performing ${platform} post for this topic: "${topic}".
Tone: ${tone}.
Goal: ${goal}.
${brandVoice ? `Brand voice: ${brandVoice}.` : ""}
Return a punchy title, full ready-to-publish caption tailored natively to ${platform}, 3–6 targeted hashtags (without # prefix), the hook style used, and one recommended best posting window.`,
      system_instruction:
        "You are an elite social media creative director. Avoid clichés, spammy hashtags, and robotic filler. Write human, scroll-stopping copy.",
      generation_config: { thinking_level: "low" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            title: { type: "string" },
            caption: { type: "string" },
            hashtags: { type: "array", items: { type: "string" } },
            hookType: { type: "string" },
            bestTime: { type: "string" },
            altHooks: { type: "array", items: { type: "string" } },
          },
          required: ["title", "caption", "hashtags", "hookType", "bestTime", "altHooks"],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || "";
    if (!rawText) {
      return res.status(502).json({ error: "Gemini returned an empty draft." });
    }
    res.json(JSON.parse(rawText));
  } catch (err) {
    console.error("[/api/ai/compose]", err);
    res.status(502).json({ error: err instanceof Error ? err.message : "Failed to generate draft." });
  }
});

app.post("/api/ai/repurpose", async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: "Gemini AI is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.",
    });
  }

  const sourceText = cleanText(req.body?.sourceText, 2500);
  const platforms = Array.isArray(req.body?.platforms)
    ? req.body.platforms.filter((p: unknown): p is string => typeof p === "string").slice(0, 6)
    : ["instagram", "x", "linkedin", "tiktok"];

  if (!sourceText) {
    return res.status(400).json({ error: "Paste a source idea or caption to repurpose." });
  }

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      input: `Repurpose this core message into native posts for each platform: ${platforms.join(", ")}.
Source message:
"${sourceText}"`,
      system_instruction:
        "Adapt length, rhythm, structure, and CTA naturally for each platform without repeating the same text verbatim.",
      generation_config: { thinking_level: "low" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            variants: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  platform: {
                    type: "string",
                    enum: ["instagram", "tiktok", "youtube", "x", "linkedin", "facebook", "threads"],
                  },
                  title: { type: "string" },
                  caption: { type: "string" },
                  hashtags: { type: "array", items: { type: "string" } },
                },
                required: ["platform", "title", "caption", "hashtags"],
              },
            },
          },
          required: ["variants"],
        },
      },
    });

    const rawText = interaction.output_text?.trim() || "";
    if (!rawText) {
      return res.status(502).json({ error: "Gemini returned an empty response." });
    }
    res.json(JSON.parse(rawText));
  } catch (err) {
    console.error("[/api/ai/repurpose]", err);
    res.status(502).json({ error: err instanceof Error ? err.message : "Failed to repurpose content." });
  }
});

// ---------------------------------------------------------------------------
// 3. Telegram Control Center Endpoints (Live Polling + Webhook)
// ---------------------------------------------------------------------------
interface TelegramUpdatePayload {
  update_id?: number;
  message?: {
    chat?: { id?: number | string };
    from?: { username?: string; first_name?: string };
    text?: string;
    caption?: string;
    photo?: { file_id: string; width?: number; height?: number }[];
    video?: { file_id: string; mime_type?: string };
    document?: { file_id: string; mime_type?: string; file_name?: string };
    voice?: { file_id: string; mime_type?: string; duration?: number };
    audio?: { file_id: string; mime_type?: string; duration?: number; file_name?: string };
  };
}

const MAX_VOICE_BYTES = 10 * 1024 * 1024;

function normalizeAudioMimeType(rawMime?: string, filename?: string): string {
  const mime = (rawMime || "").toLowerCase().split(";")[0].trim();
  if (mime === "audio/mpeg" || mime === "audio/mp3") return "audio/mp3";
  if (mime === "audio/mp4" || mime === "audio/x-m4a" || mime === "audio/m4a" || mime === "audio/aac") {
    return "audio/mp4";
  }
  if (mime === "audio/wav" || mime === "audio/x-wav" || mime === "audio/wave") return "audio/wav";
  if (mime === "audio/webm") return "audio/webm";
  if (mime === "audio/ogg" || mime === "audio/opus") return "audio/ogg";
  if (mime === "audio/flac") return "audio/flac";
  const ext = path.extname(filename || "").toLowerCase();
  if (ext === ".mp3") return "audio/mp3";
  if (ext === ".m4a" || ext === ".mp4" || ext === ".aac") return "audio/mp4";
  if (ext === ".wav") return "audio/wav";
  if (ext === ".webm") return "audio/webm";
  if (ext === ".flac") return "audio/flac";
  return "audio/ogg";
}

async function transcribeTelegramVoice(
  fileId: string,
  mimeHint?: string
): Promise<{ text: string; error?: string }> {
  const audioAi = getAudioGeminiClient();
  if (!audioAi) {
    return {
      text: "",
      error: "Voice note transcription needs GEMINI_API_KEY configured in Settings > Secrets.",
    };
  }
  if (!TELEGRAM_FILE_ID_RE.test(fileId)) {
    return { text: "", error: "Invalid Telegram voice note file ID." };
  }
  try {
    const media = await downloadTelegramMedia(fileId);
    if (!media) {
      return { text: "", error: "Could not download the voice note from Telegram." };
    }
    if (media.buffer.byteLength > MAX_VOICE_BYTES) {
      return {
        text: "",
        error: "Voice note is too large (please keep voice notes under 10 MB).",
      };
    }
    const mimeType = normalizeAudioMimeType(mimeHint || media.mimeType, media.filename);
    const interaction = await audioAi.interactions.create({
      model: "gemini-3.5-transcribe",
      input: [
        {
          type: "audio",
          data: media.buffer.toString("base64"),
          mime_type: mimeType,
        },
        {
          type: "text",
          text: "Transcribe this English voice note verbatim. Return only the spoken words with clean punctuation and no extra commentary.",
        },
      ],
      store: false,
    });
    const transcript = cleanText(interaction.output_text || "", 3000);
    if (!transcript) {
      return {
        text: "",
        error: "I couldn't hear clear English speech in that voice note. Please try recording again or send a text message.",
      };
    }
    return { text: transcript };
  } catch (err) {
    console.warn("[telegram voice transcribe]", err instanceof Error ? err.message : err);
    return {
      text: "",
      error: "Sorry, I couldn't transcribe that voice note right now. Please try again or type your instruction.",
    };
  }
}

function wantsAudioReply(raw: string): boolean {
  return /\b(reply (in|with) (audio|voice)|use (?:a )?(?:voice|audio)(?: note)?|send (me )?(a )?(voice|audio)( note| reply| message)?|voice note|voice reply|audio reply|speak (it|this|to me)|read (it|this) (out|aloud)|in audio|by voice|call me)\b/i.test(
    raw
  );
}

function cleanTextForSpeech(raw: string): string {
  const cleaned = raw
    .replace(/https?:\/\/[^\s]+/gi, "")
    .replace(/\(ID:\s*[^)]+\)/gi, "")
    .replace(/#[a-f0-9]{6,10}\b/gi, "")
    .replace(/^Heard your voice note:\s*"[^"]*"\s*/i, "")
    .replace(/^\s*[-•*]\s+/gm, "")
    .replace(/[`*_~#]/g, "")
    .replace(/\n+/g, ". ")
    .replace(/\s*\.\s*\.\s*/g, ". ")
    .replace(/\s+/g, " ")
    .trim();
  if (cleaned.length <= 450) return cleaned;
  const slice = cleaned.slice(0, 445);
  const lastStop = Math.max(slice.lastIndexOf(". "), slice.lastIndexOf(" "));
  return (lastStop > 180 ? slice.slice(0, lastStop) : slice).trim() + ".";
}

async function synthesizeTelegramAudio(spokenText: string): Promise<Buffer | null> {
  const audioAi = getAudioGeminiClient();
  if (!audioAi) return null;
  const script = cleanTextForSpeech(spokenText);
  if (!script) return null;
  try {
    const interaction = await audioAi.interactions.create({
      model: "gemini-3.8-flash-lite-tts",
      input: [
        {
          type: "text",
          text: script,
          annotations: [
            {
              type: "speech_metadata",
              style: "Warm, natural, clear personal assistant speaking conversationally in English",
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [
          {
            language: "en-US",
            voice: "Kore",
          },
        ],
      },
      store: false,
    });
    const audioData = interaction.output_audio?.data;
    if (!audioData) return null;
    return Buffer.from(audioData, "base64");
  } catch (err) {
    console.warn("[telegram tts]", err instanceof Error ? err.message : err);
    return null;
  }
}

async function convertWavToOggOpus(wavBuffer: Buffer): Promise<Buffer | null> {
  const id = crypto.randomBytes(6).toString("hex");
  const tmpDir = os.tmpdir();
  const inPath = path.join(tmpDir, `pp_tts_${id}.wav`);
  const outPath = path.join(tmpDir, `pp_tts_${id}.ogg`);
  try {
    fs.writeFileSync(inPath, wavBuffer, { mode: 0o600 });
    await execFileAsync(
      "ffmpeg",
      [
        "-y",
        "-i",
        inPath,
        "-ac",
        "1",
        "-ar",
        "48000",
        "-c:a",
        "libopus",
        "-compression_level",
        "0",
        "-b:a",
        "24k",
        "-application",
        "voip",
        outPath,
      ],
      { timeout: 12_000 }
    );
    if (!fs.existsSync(outPath)) return null;
    const ogg = fs.readFileSync(outPath);
    return ogg.byteLength > 0 ? ogg : null;
  } catch (err) {
    console.warn("[telegram ffmpeg opus]", err instanceof Error ? err.message : err);
    return null;
  } finally {
    try {
      if (fs.existsSync(inPath)) fs.unlinkSync(inPath);
    } catch {
      // ignore cleanup error
    }
    try {
      if (fs.existsSync(outPath)) fs.unlinkSync(outPath);
    } catch {
      // ignore cleanup error
    }
  }
}

async function sendTelegramVoice(chatId: string, oggBuffer: Buffer): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token || !chatId || oggBuffer.byteLength === 0) return false;
  try {
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("voice", new Blob([new Uint8Array(oggBuffer)], { type: "audio/ogg" }), "pulsepilot-voice.ogg");
    const res = await fetch(`https://api.telegram.org/bot${token}/sendVoice`, {
      method: "POST",
      body: form,
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!res.ok || !data.ok) {
      console.warn("[telegram sendVoice]", data.description || `HTTP ${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[telegram sendVoice]", err instanceof Error ? err.message : err);
    return false;
  }
}

async function sendTelegramAudio(chatId: string, wavBuffer: Buffer, caption?: string): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token || !chatId || wavBuffer.byteLength === 0) return false;
  try {
    const form = new FormData();
    form.append("chat_id", chatId);
    form.append("audio", new Blob([new Uint8Array(wavBuffer)], { type: "audio/wav" }), "pulsepilot-reply.wav");
    form.append("title", "PulsePilot Reply");
    form.append("performer", "PulsePilot");
    if (caption) {
      form.append("caption", caption.slice(0, 200));
    }
    const res = await fetch(`https://api.telegram.org/bot${token}/sendAudio`, {
      method: "POST",
      body: form,
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!res.ok || !data.ok) {
      console.warn("[telegram sendAudio]", data.description || `HTTP ${res.status}`);
      return false;
    }
    return true;
  } catch (err) {
    console.warn("[telegram sendAudio]", err instanceof Error ? err.message : err);
    return false;
  }
}

async function deliverTelegramReply(input: {
  chatId: string;
  replyText: string;
  voiceOnly: boolean;
  alsoSpeak?: boolean;
  eventStatus?: string;
}): Promise<boolean> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token || !input.chatId || !input.replyText.trim()) return false;

  const trimmed = input.replyText.slice(0, 3900);

  if (input.voiceOnly) {
    // Keep Telegram showing "recording voice..." while TTS synthesizes and uploads
    void telegramApi("sendChatAction", { chat_id: input.chatId, action: "record_voice" }).catch(() => {});
    // Strictly voice-note-only reply (no caption, no text message!)
    const wavBuffer = await synthesizeTelegramAudio(trimmed);
    if (wavBuffer) {
      const oggBuffer = await convertWavToOggOpus(wavBuffer);
      const sentVoice = oggBuffer ? await sendTelegramVoice(input.chatId, oggBuffer) : false;
      const sentAudio = !sentVoice ? await sendTelegramAudio(input.chatId, wavBuffer) : false;
      if (sentVoice || sentAudio) {
        recordTelegramChatTurn("assistant", trimmed);
        recordTelegramEvent({
          direction: "out",
          sender: "PulsePilot",
          text: sentVoice ? "[Voice note sent]" : "[Audio reply sent]",
          status: input.eventStatus || "Voice reply",
        });
        return true;
      }
    }
    // Only fall back to text if voice synthesis/upload failed completely so the user is not ignored
    await telegramApi("sendMessage", { chat_id: input.chatId, text: trimmed }).catch(() => {});
    recordTelegramChatTurn("assistant", trimmed);
    recordTelegramEvent({
      direction: "out",
      sender: "PulsePilot",
      text: trimmed.slice(0, 240),
      status: "Voice fallback text",
    });
    return true;
  }

  await telegramApi("sendMessage", { chat_id: input.chatId, text: trimmed });
  recordTelegramChatTurn("assistant", trimmed);
  recordTelegramEvent({
    direction: "out",
    sender: "PulsePilot",
    text: trimmed.slice(0, 240),
    status: input.eventStatus || "Replied",
  });

  if (input.alsoSpeak) {
    void telegramApi("sendChatAction", { chat_id: input.chatId, action: "record_voice" }).catch(() => {});
    const wavBuffer = await synthesizeTelegramAudio(trimmed);
    if (wavBuffer) {
      const oggBuffer = await convertWavToOggOpus(wavBuffer);
      const sentVoice = oggBuffer ? await sendTelegramVoice(input.chatId, oggBuffer) : false;
      const sentAudio = !sentVoice ? await sendTelegramAudio(input.chatId, wavBuffer) : false;
      if (sentVoice || sentAudio) {
        recordTelegramEvent({
          direction: "out",
          sender: "PulsePilot",
          text: sentVoice ? "[Voice note sent]" : "[Audio reply sent]",
          status: "Voice reply",
        });
      }
    }
  }
  return true;
}

interface SocialHealthChannel {
  channel: string;
  ok: boolean;
  status: string;
  detail: string;
  fix?: string;
}

type SocialHealthAudit = {
  checkedAt: string;
  channels: SocialHealthChannel[];
  errors: SocialHealthChannel[];
};

const SOCIAL_HEALTH_CACHE_MS = 45_000;
let socialHealthCache: { at: number; data: SocialHealthAudit } | null = null;

async function runSocialHealthAudit(options?: { forceRefresh?: boolean }): Promise<SocialHealthAudit> {
  const forceRefresh = Boolean(options?.forceRefresh);
  if (!forceRefresh && socialHealthCache && Date.now() - socialHealthCache.at < SOCIAL_HEALTH_CACHE_MS) {
    return socialHealthCache.data;
  }

  const channels: SocialHealthChannel[] = [];
  const status = getIntegrationPresence();
  const fbConn = getOwnerFacebookConnection();
  const hasFbCreds = Boolean(
    (fbConn?.pageAccessToken && fbConn?.pageId) ||
      (process.env["META_PAGE_ACCESS_TOKEN"]?.trim() && process.env["META_PAGE_ID"]?.trim())
  );
  const windsorKey = process.env["WINDSOR_API_KEY"]?.trim();

  // Run slow network checks (Facebook Graph + Windsor.ai) in parallel
  const [fbResult, windsorResult] = await Promise.all([
    hasFbCreds
      ? resolveFacebookPageCredentials().catch((err) => ({
          ok: false as const,
          error: err instanceof Error ? err.message : "Facebook check failed.",
          pageId: "",
          pageName: undefined,
        }))
      : Promise.resolve(null),
    windsorKey
      ? fetchWindsorAccounts(windsorKey, { forceRefresh }).catch((err) => ({
          accounts: [] as WindsorAccount[],
          linkedOk: false,
          linkedError: err instanceof Error ? err.message : "Windsor.ai check failed.",
        }))
      : Promise.resolve(null),
  ]);

  // 1. Facebook
  if (!hasFbCreds) {
    channels.push({
      channel: "Facebook",
      ok: false,
      status: "Not connected",
      detail:
        process.env["META_APP_ID"]?.trim() && process.env["META_APP_SECRET"]?.trim()
          ? "OAuth keys ready — tap Connect Facebook in Channels."
          : "Missing META_APP_SECRET or Page token.",
      fix: "Open Channels and click Connect Facebook.",
    });
  } else if (fbResult?.ok) {
    channels.push({
      channel: "Facebook",
      ok: true,
      status: "Connected",
      detail: fbResult.pageName ? `Page: ${fbResult.pageName}` : `Page ID ${fbResult.pageId}`,
    });
  } else {
    channels.push({
      channel: "Facebook",
      ok: false,
      status: "Error",
      detail: fbResult?.error || "Could not validate Facebook Page token.",
      fix: "Reconnect Facebook in Channels (or check META_APP_SECRET on Render).",
    });
  }

  // 2. X (Twitter)
  if (status.xPhotoReady) {
    channels.push({
      channel: "X (Twitter)",
      ok: true,
      status: "Connected",
      detail: "Text, photos & videos ready.",
    });
  } else if (status.xPublishReady) {
    channels.push({
      channel: "X (Twitter)",
      ok: true,
      status: "Partial",
      detail: "Text-only ready — reconnect X for photo & video uploads.",
      fix: "Open Channels and click Connect X.",
    });
  } else {
    channels.push({
      channel: "X (Twitter)",
      ok: false,
      status: "Not connected",
      detail: status.xOAuth2Configured
        ? "Keys are ready — needs 1-click sign-in."
        : "Missing X_CLIENT_ID / X_CLIENT_SECRET.",
      fix: "Open Channels and click Connect X.",
    });
  }

  // 3. YouTube
  const ytConn = getOwnerYouTubeConnection();
  if (ytConn?.accessToken) {
    channels.push({
      channel: "YouTube",
      ok: true,
      status: "Connected",
      detail: ytConn.channelTitle ? `Channel: ${ytConn.channelTitle}` : "Direct YouTube OAuth ready.",
    });
  } else {
    channels.push({
      channel: "YouTube",
      ok: false,
      status: "Not connected",
      detail: status.youtube
        ? "Direct keys ready — click Connect YouTube in Channels."
        : "Missing YouTube OAuth keys.",
      fix: "Open Channels and click Connect YouTube.",
    });
  }

  // 4. Windsor.ai (Threads, TikTok, Instagram, LinkedIn)
  let windsorAccounts: WindsorAccount[] = [];
  if (windsorKey && windsorResult) {
    windsorAccounts = windsorResult.accounts;
    if (windsorResult.linkedError && !windsorResult.linkedOk) {
      channels.push({
        channel: "Windsor.ai",
        ok: false,
        status: "Error",
        detail: windsorResult.linkedError,
        fix: "Check WINDSOR_API_KEY or visit onboard.windsor.ai.",
      });
    }
  } else if (!windsorKey) {
    channels.push({
      channel: "Windsor.ai",
      ok: false,
      status: "Not configured",
      detail: "WINDSOR_API_KEY is missing.",
    });
  }

  const hasWindsor = (c: string) =>
    windsorAccounts.some((a) => a.connector.toLowerCase() === c.toLowerCase());

  // 5. Threads
  if (hasWindsor("threads")) {
    const acc = windsorAccounts.find((a) => a.connector.toLowerCase() === "threads");
    channels.push({
      channel: "Threads",
      ok: !isWindsorConnectorDisabled("threads"),
      status: isWindsorConnectorDisabled("threads") ? "Paused" : "Connected",
      detail: isWindsorConnectorDisabled("threads")
        ? "Paused in PulsePilot."
        : `${acc?.name || "Account"} via Windsor.ai`,
    });
  } else {
    channels.push({
      channel: "Threads",
      ok: false,
      status: "Not connected",
      detail: "Not linked in Windsor.ai right now.",
      fix: "Link Threads at onboard.windsor.ai.",
    });
  }

  // 6. TikTok
  const ttConn = getOwnerTikTokConnection();
  if (ttConn?.accessToken) {
    channels.push({
      channel: "TikTok",
      ok: true,
      status: "Connected",
      detail: `Direct OAuth (${ttConn.username ? `@${ttConn.username}` : ttConn.displayName})`,
    });
  } else if (hasWindsor("tiktok_organic")) {
    const disabled = isWindsorConnectorDisabled("tiktok_organic");
    channels.push({
      channel: "TikTok",
      ok: !disabled,
      status: disabled ? "Paused" : "Connected",
      detail: disabled
        ? "Paused in PulsePilot."
        : "Connected via Windsor.ai (reconnect there if linked before Dec 11, 2026).",
      fix: disabled ? "Tap Reconnect TikTok in Channels." : undefined,
    });
  } else {
    const missingTt: string[] = [];
    if (!process.env["TIKTOK_CLIENT_KEY"]?.trim()) missingTt.push("TIKTOK_CLIENT_KEY");
    if (!process.env["TIKTOK_CLIENT_SECRET"]?.trim()) missingTt.push("TIKTOK_CLIENT_SECRET");
    channels.push({
      channel: "TikTok",
      ok: false,
      status: "Not connected",
      detail: missingTt.length
        ? `Not linked in Windsor.ai; Direct TikTok missing ${missingTt.join(" & ")}.`
        : "Not linked in Windsor.ai; Direct keys ready — click Connect TikTok.",
      fix: "Link TikTok Organic at onboard.windsor.ai or add TikTok keys and click Connect TikTok.",
    });
  }

  // 7. Telegram Bot
  channels.push({
    channel: "Telegram",
    ok: Boolean(process.env["TELEGRAM_BOT_TOKEN"]?.trim() && !lastPollError),
    status: lastPollError
      ? "Error"
      : pollingActive
      ? "Connected (Live Polling)"
      : "Configured",
    detail: lastPollError || (pollingActive ? "Receiving messages 24/7 while server is awake." : "Ready via webhook or polling."),
  });

  const errors = channels.filter((c) => !c.ok);
  const result: SocialHealthAudit = { checkedAt: new Date().toISOString(), channels, errors };
  socialHealthCache = { at: Date.now(), data: result };
  return result;
}

function formatHealthReport(
  audit: { channels: SocialHealthChannel[]; errors: SocialHealthChannel[] },
  forSpeech: boolean
): string {
  const okNames = audit.channels.filter((c) => c.ok).map((c) => c.channel);
  const bad = audit.errors;
  if (forSpeech) {
    if (!bad.length) {
      return `All ${okNames.length} of your social channels are healthy and connected with no errors right now: ${okNames.join(", ")}.`;
    }
    const issueSummary = bad
      .map((c) => `${c.channel}: ${c.detail}`)
      .join(". ");
    return `Here is your social media health check. Working fine: ${okNames.length ? okNames.join(", ") : "none right now"}. Issues found on ${bad.length} channel${bad.length === 1 ? "" : "s"}. ${issueSummary}`;
  }
  const lines = [
    `Social Media Health Check (${okNames.length} OK, ${bad.length} need attention)`,
    "",
    ...audit.channels.map(
      (c) => `${c.ok ? "OK" : "ISSUE"} - ${c.channel}: ${c.detail}${c.fix ? ` Fix: ${c.fix}` : ""}`
    ),
  ];
  return lines.join("\n");
}

async function fetchWebDevTrends(topic = "website development", forSpeech = false): Promise<string> {
  const safeTopic = cleanText(topic || "website development", 120);
  const sources: Array<{ title: string; url: string; source: string; summary?: string }> = [];

  // Fetch live, real-world web dev articles & newly launched builder projects in parallel (< 2s)
  const devtoPromise = fetch("https://dev.to/api/articles?top=7&per_page=8&tag=webdev", {
    signal: AbortSignal.timeout(6000),
  })
    .then((r) => (r.ok ? r.json() : []))
    .then((rows: unknown) => {
      if (!Array.isArray(rows)) return;
      for (const row of rows.slice(0, 6)) {
        if (!row || typeof row !== "object") continue;
        const r = row as { title?: string; url?: string; description?: string };
        if (r.title && r.url) {
          sources.push({
            title: cleanText(r.title, 140),
            url: r.url,
            source: "DEV.to",
            summary: r.description ? cleanText(r.description, 160) : undefined,
          });
        }
      }
    })
    .catch(() => {});

  const hnPromise = fetch(
    "https://hn.algolia.com/api/v1/search_by_date?query=web%20OR%20react%20OR%20frontend%20OR%20nextjs%20OR%20css&tags=show_hn&hitsPerPage=6",
    { signal: AbortSignal.timeout(6000) }
  )
    .then((r) => (r.ok ? r.json() : null))
    .then((data: unknown) => {
      const hits =
        data && typeof data === "object" && Array.isArray((data as { hits?: unknown[] }).hits)
          ? (data as { hits: unknown[] }).hits
          : [];
      for (const hit of hits.slice(0, 5)) {
        if (!hit || typeof hit !== "object") continue;
        const h = hit as { title?: string; url?: string; objectID?: string };
        const url =
          h.url ||
          (h.objectID ? `https://news.ycombinator.com/item?id=${encodeURIComponent(h.objectID)}` : "");
        if (h.title && url) {
          sources.push({
            title: cleanText(h.title, 140),
            url,
            source: "Show HN",
          });
        }
      }
    })
    .catch(() => {});

  await Promise.all([devtoPromise, hnPromise]);

  if (!sources.length) {
    return "I couldn't reach the live web development feeds right now. Please try again shortly.";
  }

  const digestInput = sources
    .slice(0, 10)
    .map((s, i) => `${i + 1}. [${s.source}] ${s.title}${s.summary ? ` — ${s.summary}` : ""}`)
    .join("\n");

  const ai = getGeminiClient();
  if (ai) {
    try {
      const interaction = await ai.interactions.create({
        model: "gemini-3.5-flash-lite",
        input: `Topic focus: ${safeTopic}\n\nLive items from developers right now:\n${digestInput}`,
        system_instruction: forSpeech
          ? "You are PulsePilot giving a quick, friendly spoken update on what is trending in website development and what builders are launching right now. Summarize the most interesting items from the list in 4 to 5 natural, conversational sentences. NO markdown, NO bullet symbols, NO URLs."
          : "You are PulsePilot summarizing what is trending in website development and what builders are launching right now. Write 4 crisp, practical bullet points grounded ONLY in the live items provided (no made-up facts). End with one short takeaway for a web developer.",
        generation_config: { thinking_level: "minimal" },
        store: false,
      });
      const text = interaction.output_text?.trim() || "";
      if (text) {
        if (forSpeech) return cleanTextForSpeech(text);
        const linkLines = sources.slice(0, 4).map((s) => `- ${s.title} (${s.source}): ${s.url}`);
        return `${text}\n\nLive Links:\n${linkLines.join("\n")}`;
      }
    } catch (err) {
      console.warn("[webdev trends summarize]", err instanceof Error ? err.message : err);
    }
  }

  // Honest fallback using real fetched titles directly if Gemini is unavailable
  if (forSpeech) {
    const topTitles = sources.slice(0, 4).map((s) => s.title).join(". ");
    return cleanTextForSpeech(`Here is what developers are talking about and building right now. ${topTitles}`);
  }
  return [
    "Trending in Web Development Right Now:",
    "",
    ...sources.slice(0, 5).map((s) => `- [${s.source}] ${s.title}\n  ${s.url}`),
  ].join("\n");
}

let lastAlertedErrorKeys = new Set<string>();
let healthMonitorBusy = false;

const TELEGRAM_PREFS_FILE = path.join(__dirname, ".data", "telegram_prefs.json");
let telegramCallAlertsEnabled = true;

type RecentPublishEntry = {
  platform: string;
  at: string;
  mediaType?: "photo" | "video";
  caption?: string;
};
let recentPublishHistory: RecentPublishEntry[] = [];

function saveTelegramPrefs() {
  try {
    const dir = path.dirname(TELEGRAM_PREFS_FILE);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(
      TELEGRAM_PREFS_FILE,
      JSON.stringify(
        {
          callAlertsEnabled: telegramCallAlertsEnabled,
          lastAlertedErrorKeys: Array.from(lastAlertedErrorKeys),
          recentPublishHistory: recentPublishHistory.slice(0, 12),
        },
        null,
        2
      ),
      { encoding: "utf8", mode: 0o600 }
    );
  } catch {
    // non-fatal
  }
}

function loadTelegramPrefs() {
  try {
    if (!fs.existsSync(TELEGRAM_PREFS_FILE)) return;
    const parsed = JSON.parse(fs.readFileSync(TELEGRAM_PREFS_FILE, "utf8")) as {
      callAlertsEnabled?: boolean;
      lastAlertedErrorKeys?: unknown;
      recentPublishHistory?: unknown;
    };
    if (typeof parsed.callAlertsEnabled === "boolean") {
      telegramCallAlertsEnabled = parsed.callAlertsEnabled;
    }
    if (Array.isArray(parsed.lastAlertedErrorKeys)) {
      lastAlertedErrorKeys = new Set(
        parsed.lastAlertedErrorKeys.filter((x): x is string => typeof x === "string").slice(0, 30)
      );
    }
    if (Array.isArray(parsed.recentPublishHistory)) {
      recentPublishHistory = parsed.recentPublishHistory
        .filter(
          (x): x is RecentPublishEntry =>
            Boolean(x && typeof x === "object" && typeof (x as RecentPublishEntry).platform === "string" && typeof (x as RecentPublishEntry).at === "string")
        )
        .slice(0, 12);
    }
  } catch {
    // ignore corrupt prefs
  }
}

function setTelegramCallAlerts(enabled: boolean) {
  telegramCallAlertsEnabled = enabled;
  saveTelegramPrefs();
}

loadTelegramPrefs();

// Deduplicate identical media posts (same Telegram fileId + platform) within 5 minutes
const recentPublishedMedia = new Map<string, number>();
const MEDIA_DEDUPE_MS = 5 * 60_000;

function isDuplicateMediaPublish(fileId: string | undefined, platform: string, allowRepost: boolean): boolean {
  if (!fileId || allowRepost) return false;
  const now = Date.now();
  for (const [k, ts] of recentPublishedMedia.entries()) {
    if (now - ts > MEDIA_DEDUPE_MS) recentPublishedMedia.delete(k);
  }
  const key = `${fileId}::${platform.toLowerCase()}`;
  const prev = recentPublishedMedia.get(key);
  return Boolean(prev && now - prev < MEDIA_DEDUPE_MS);
}

function recordMediaPublished(
  fileId: string | undefined,
  platform: string,
  meta?: { mediaType?: "photo" | "video"; caption?: string }
) {
  if (fileId) {
    recentPublishedMedia.set(`${fileId}::${platform.toLowerCase()}`, Date.now());
  }
  recentPublishHistory.unshift({
    platform: platform.toLowerCase(),
    at: new Date().toISOString(),
    mediaType: meta?.mediaType,
    caption: meta?.caption ? cleanText(meta.caption, 80) : undefined,
  });
  if (recentPublishHistory.length > 12) recentPublishHistory.length = 12;
  saveTelegramPrefs();
}

async function runBackgroundHealthMonitor() {
  if (healthMonitorBusy) return;
  const appUrl = (process.env.APP_URL || "").trim();
  if (process.env.TELEGRAM_DISABLE_POLLING === "true" || appUrl.includes("ais-dev-")) return;
  const ownerChat = process.env.TELEGRAM_OWNER_CHAT_ID?.trim() || "";
  if (!ownerChat || !process.env.TELEGRAM_BOT_TOKEN?.trim()) return;

  healthMonitorBusy = true;
  try {
    const audit = await runSocialHealthAudit();
    const currentKeys = new Set(audit.errors.map((e) => `${e.channel}::${e.status}`));
    const brandNew = audit.errors.filter((e) => !lastAlertedErrorKeys.has(`${e.channel}::${e.status}`));
    lastAlertedErrorKeys = currentKeys;
    saveTelegramPrefs();
    if (brandNew.length > 0) {
      const msg = telegramCallAlertsEnabled
        ? `Alert from PulsePilot. ${brandNew.length} social media issue found. ${brandNew.map((e) => `${e.channel}: ${e.detail}`).join(". ")}`
        : [
            "Social Media Alert:",
            ...brandNew.map((e) => `- ${e.channel}: ${e.detail}${e.fix ? ` (${e.fix})` : ""}`),
          ].join("\n");
      await deliverTelegramReply({
        chatId: ownerChat,
        replyText: msg.slice(0, 3900),
        voiceOnly: telegramCallAlertsEnabled,
        eventStatus: "Health alert",
      });
    }
  } catch (err) {
    console.warn("[health monitor]", err instanceof Error ? err.message : err);
  } finally {
    healthMonitorBusy = false;
  }
}

function extractPlatformsFromText(raw: string): string[] {
  const lower = raw.toLowerCase();
  if (
    /\b(all|everywhere|every platform|all platforms|all social|my social media|all accounts|all channels)\b/.test(
      lower
    )
  ) {
    return ["instagram", "tiktok", "youtube", "x", "linkedin", "facebook", "threads"];
  }
  const found: string[] = [];
  if (/\b(facebook|fb)\b/.test(lower)) found.push("facebook");
  if (/\b(youtube|yt|shorts?)\b/.test(lower)) found.push("youtube");
  if (/\bthreads?\b/.test(lower)) found.push("threads");
  if (/\btiktok\b/.test(lower)) found.push("tiktok");
  if (/\b(instagram|ig|insta)\b/.test(lower)) found.push("instagram");
  if (/\b(twitter|x\.com|\bon x\b|\bto x\b|\band x\b|,\s*x\b|\bx\s*,)\b/.test(lower)) {
    found.push("x");
  }
  if (/\blinkedin\b/.test(lower)) found.push("linkedin");
  return found;
}

function hasExplicitHoldOrEdit(raw: string): boolean {
  return /\b(don'?t post|do not post|save only|draft only|hold it|keep in draft|wait to post|just edit|only edit)\b/i.test(
    raw
  );
}

function hasDirectPostInstruction(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed || hasExplicitHoldOrEdit(trimmed)) return false;
  // Ignore casual chat & questions about posting instead of accidentally publishing them live
  if (
    /\b(i want to (?:make|do|create) a post|going to post|about to post|tell me (?:the )?(?:social media|platforms?|where) you posted|where did you post|what happened to|which platform|did you post|have you posted|is it posted|trending|how far)\b/i.test(
      trimmed
    )
  ) {
    return false;
  }
  if (/\bcaption\s*:/i.test(trimmed)) return true;
  return /\b(post|publish|upload|share|drop|go live|put this|put it|send this|send it|blast|push live)\b/i.test(
    trimmed
  );
}

function isGenericFollowUpPhrase(raw: string): boolean {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return true;
  if (cleaned.length <= 45 && /^(post|publish|upload|share|send|go ahead|yes|ok|okay|do it|what about|also|now)\b/.test(cleaned)) {
    return !/\bcaption\s*:/i.test(raw);
  }
  return false;
}

let pollingActive = false;
let pollingAbort: AbortController | null = null;
let pollingOffset = 0;
let lastPollError = "";
let cachedBotSelfId = "";
const processedUpdateIds = new Set<number>();
const detectedChatIds: { chatId: string; sender: string; seenAt: string }[] = [];
const telegramChatHistory: { role: "user" | "assistant"; text: string }[] = [];

function recordTelegramChatTurn(role: "user" | "assistant", text: string) {
  const cleaned = cleanText(text, 600);
  if (!cleaned) return;
  telegramChatHistory.push({ role, text: cleaned });
  if (telegramChatHistory.length > 10) {
    telegramChatHistory.splice(0, telegramChatHistory.length - 10);
  }
}

function recordDetectedChatId(chatId: string, sender: string) {
  if (!chatId) return;
  const existing = detectedChatIds.findIndex((c) => c.chatId === chatId);
  if (existing >= 0) detectedChatIds.splice(existing, 1);
  detectedChatIds.unshift({ chatId, sender, seenAt: new Date().toISOString() });
  if (detectedChatIds.length > 5) detectedChatIds.length = 5;
}

function markUpdateProcessed(updateId?: number): boolean {
  if (typeof updateId !== "number") return true;
  if (processedUpdateIds.has(updateId)) return false;
  processedUpdateIds.add(updateId);
  if (processedUpdateIds.size > 500) {
    const oldest = processedUpdateIds.values().next().value;
    if (typeof oldest === "number") processedUpdateIds.delete(oldest);
  }
  return true;
}

async function processTelegramUpdate(update: TelegramUpdatePayload) {
  if (!markUpdateProcessed(update?.update_id)) return;

  const msg = update?.message;
  const chatId = msg?.chat?.id ? String(msg.chat.id) : "";
  const photos = Array.isArray(msg?.photo) ? msg.photo : [];
  const largestPhoto = photos.length ? photos[photos.length - 1] : null;
  const video = msg?.video || null;
  const docMime = (msg?.document?.mime_type || "").toLowerCase();
  const docPhoto = !largestPhoto && msg?.document?.file_id && docMime.startsWith("image/") ? msg.document : null;
  const docVideo = !video && msg?.document?.file_id && docMime.startsWith("video/") ? msg.document : null;
  const incomingPhoto = largestPhoto || docPhoto;
  const incomingVideo = video || docVideo;
  const incomingVoice = msg?.voice || msg?.audio || null;
  let text = cleanText(msg?.text || msg?.caption || "", 3000);
  const sender = msg?.from?.username || msg?.from?.first_name || "Telegram";

  if (!chatId || (!text && !incomingPhoto && !incomingVideo && !incomingVoice)) return;

  recordDetectedChatId(chatId, sender);

  const allowedOwner = process.env.TELEGRAM_OWNER_CHAT_ID?.trim() || "";
  const ownerIsBotSelf = Boolean(allowedOwner && cachedBotSelfId && allowedOwner === cachedBotSelfId);

  if (allowedOwner && chatId !== allowedOwner) {
    if (ownerIsBotSelf) {
      recordTelegramEvent({
        direction: "in",
        sender,
        text: `Setup needed — your Chat ID is ${chatId}. Replace TELEGRAM_OWNER_CHAT_ID (currently set to the bot's own ID).`,
        status: "Needs Chat ID",
      });
      await telegramApi("sendMessage", {
        chat_id: chatId,
        text: [
          `Hi ${sender}! I received your message.`,
          "",
          `Right now TELEGRAM_OWNER_CHAT_ID is set to the bot's own ID, so messages couldn't be delivered back to you.`,
          "",
          `To finish connecting, open AI Studio > Settings > Secrets and set:`,
          `TELEGRAM_OWNER_CHAT_ID = ${chatId}`,
          "",
          `Then save and message me again!`,
        ].join("\n"),
      }).catch(() => {});
      return;
    }

    recordTelegramEvent({
      direction: "in",
      sender,
      text: `Ignored message from non-owner chat ID: ${chatId}`,
      status: "Blocked",
    });
    return;
  }

  // Show immediate "typing..." or "recording voice..." feedback in Telegram before slow work starts
  void telegramApi("sendChatAction", {
    chat_id: chatId,
    action: incomingVoice ? "record_voice" : "typing",
  }).catch(() => {});

  let voiceTranscript = "";
  if (incomingVoice) {
    const transcribed = await transcribeTelegramVoice(
      incomingVoice.file_id,
      incomingVoice.mime_type
    );
    if (transcribed.error || !transcribed.text) {
      const errMsg =
        transcribed.error ||
        "I couldn't understand that voice note. Please try again.";
      recordTelegramEvent({
        direction: "in",
        sender,
        text: "[Voice note] Could not transcribe",
        status: "Voice failed",
      });
      await deliverTelegramReply({
        chatId,
        replyText: errMsg,
        voiceOnly: true,
        eventStatus: "Voice reply",
      });
      return;
    }
    voiceTranscript = transcribed.text;
    text = text ? `${text}\n${voiceTranscript}` : voiceTranscript;
  }

  const hasMedia = Boolean(incomingPhoto || incomingVideo);
  const mediaLabel = incomingPhoto
    ? "[Photo] "
    : incomingVideo
    ? "[Video] "
    : incomingVoice
    ? "[Voice] "
    : "";

  recordTelegramEvent({
    direction: "in",
    sender,
    text: `${mediaLabel}${text || "(media uploaded)"}`.slice(0, 240),
    status: incomingVoice ? "Voice transcribed" : hasMedia ? "Media received" : "Received",
  });

  recordTelegramChatTurn("user", `${mediaLabel}${text || "(media uploaded)"}`);

  let reply = "";
  const lower = text.toLowerCase();

  if (!hasMedia && (lower === "/start" || lower === "/help")) {
    reply = [
      "PulsePilot Telegram Control Center",
      "",
      "You can talk to me in plain English, send voice notes, or send any photo/video!",
      "- Voice note: Hold the mic and speak — I reply strictly with a voice note (no text).",
      "- Check errors: /errors (or ask 'check errors on my social media')",
      "- Web dev trends: /trends (or ask 'what is trending in web development')",
      "- Schedule anything: 'in 30 mins remind me to...', 'in 30 mins check my errors', or 'in 30 mins send web dev trends'",
      "- Post now: Send a photo or video + 'post this on Threads and YouTube'",
      "- /scheduled — View upcoming scheduled tasks & posts",
      "- /cancel <id> — Cancel a scheduled item",
      "- /status — Quick status overview",
    ].join("\n");
  } else if (!hasMedia && (lower === "/errors" || lower === "/health" || lower === "/check")) {
    const audit = await runSocialHealthAudit();
    reply = formatHealthReport(audit, Boolean(incomingVoice));
  } else if (!hasMedia && (lower === "/trends" || lower === "/webdev")) {
    reply = await fetchWebDevTrends("website development", Boolean(incomingVoice));
  } else if (!hasMedia && (lower === "/scheduled" || lower === "/reminders")) {
    const pending = telegramScheduledJobs.filter(
      (j) => j.status === "pending" && j.chatId === chatId
    );
    if (!pending.length) {
      reply = [
        "No upcoming scheduled posts or reminders.",
        "",
        "To schedule one, send a photo/video or message with a date or time, for example:",
        '- "Post this video tomorrow at 6pm UTC on Threads and YouTube"',
        '- "Remind me in 2 hours to record a new video"',
      ].join("\n");
    } else {
      const lines = pending
        .slice(0, 15)
        .sort((a, b) => Date.parse(a.scheduledFor) - Date.parse(b.scheduledFor))
        .map((j) => {
          const what =
            j.kind === "reminder"
              ? "Reminder"
              : j.kind === "health_check"
              ? "Social error check"
              : j.kind === "trends"
              ? "Web dev trends update"
              : `Scheduled ${j.mediaType || "text"} post (${j.targetPlatforms.map(formatPlatformLabel).join(", ")})`;
          const preview = j.caption.replace(/\s+/g, " ").trim().slice(0, 60);
          return `- #${j.id} | ${what}\n  When: ${formatScheduleTimeUtc(j.scheduledFor)}\n  Text: "${preview}${j.caption.length > 60 ? "..." : ""}"`;
        });
      reply = [
        `Upcoming scheduled items (${pending.length}):`,
        "",
        ...lines,
        "",
        "Send /cancel <id> to cancel any item.",
      ].join("\n");
    }
  } else if (!hasMedia && lower.startsWith("/cancel")) {
    const rawId = text.replace(/^\/cancel\s*/i, "").replace(/^#/, "").trim().toLowerCase();
    if (!rawId) {
      reply = "Please include the job ID, e.g. /cancel a1b2c3d4. Send /scheduled to see IDs.";
    } else {
      const target = telegramScheduledJobs.find(
        (j) => j.chatId === chatId && j.status === "pending" && j.id.toLowerCase().startsWith(rawId)
      );
      if (!target) {
        reply = `No pending scheduled item found matching "${rawId}". Send /scheduled to check your list.`;
      } else {
        target.status = "cancelled";
        target.executedAt = new Date().toISOString();
        target.summary = "Cancelled by user via Telegram.";
        saveTelegramSchedule();
        reply = `Cancelled #${target.id} (${target.kind === "reminder" ? "Reminder" : "Scheduled post"} previously set for ${formatScheduleTimeUtc(target.scheduledFor)}).`;
      }
    }
  } else if (!hasMedia && lower === "/status") {
    const status = getIntegrationPresence();
    const pendingCount = telegramScheduledJobs.filter(
      (j) => j.status === "pending" && j.chatId === chatId
    ).length;
    const xStatus = status.xPhotoReady
      ? "Connected (text, photos & videos ready)"
      : status.xPublishReady
      ? "Text-only ready (click Connect X for photo & video uploads)"
      : status.xOAuth2Configured
      ? "Keys ready — open Accounts and click Connect X"
      : "Needs X_CLIENT_ID & X_CLIENT_SECRET";
    reply = [
      "PulsePilot Status",
      `Sync Mode: ${pollingActive ? "Live Polling" : "Webhook"}`,
      `Gemini AI: ${status.gemini ? "Ready" : "Not configured"}`,
      `Windsor.ai: ${status.windsor ? "Connected (check Channels for linked accounts)" : "Not configured"}`,
      `Facebook: ${status.meta ? "Token saved (or link Facebook Organic in Windsor.ai)" : "Link Facebook Organic in Windsor.ai"}`,
      `X / Twitter: ${xStatus}`,
      `YouTube: ${getOwnerYouTubeConnection()?.accessToken ? "Connected directly + Windsor.ai" : status.windsor ? "Ready via Windsor.ai (link upload)" : status.youtube ? "Keys ready — click Connect YouTube" : "Needs keys"}`,
      `TikTok: ${getOwnerTikTokConnection()?.accessToken ? "Connected directly" : isWindsorConnectorDisabled("tiktok_organic") ? "Disconnected in PulsePilot" : status.windsor ? "Ready via Windsor.ai (videos & photos)" : status.tiktok ? "Configured" : "Needs keys"}`,
      `LinkedIn: ${status.linkedin ? "Configured" : "Link in Windsor.ai"}`,
      `Cloudflare Pages: ${status.cloudflare ? "Connected" : "Needs keys"}`,
      `Media Inbox: ${telegramMediaInbox.length} item(s)`,
      `Scheduled Queue: ${pendingCount} pending`,
      `Voice Alerts (Calls): ${telegramCallAlertsEnabled ? "ON (/calloff to mute)" : "OFF (/callon to enable)"}`,
    ].join("\n");
  } else if (!hasMedia && (lower === "/callon" || lower === "/calls on")) {
    setTelegramCallAlerts(true);
    reply = "Voice alerts turned ON. I will alert you with a Telegram voice note whenever something important happens.";
  } else if (!hasMedia && (lower === "/calloff" || lower === "/calls off")) {
    setTelegramCallAlerts(false);
    reply = "Voice alerts turned OFF. Alerts will arrive as text only.";
  } else if (hasMedia && !text.trim()) {
    // CRITICAL: Never auto-publish a bare photo/video with no caption — wait for the user's instruction!
    const savedItem: TelegramMediaItem = {
      id: crypto.randomUUID(),
      fileId: incomingPhoto?.file_id || incomingVideo?.file_id || "",
      mediaType: incomingPhoto ? "photo" : "video",
      caption: "",
      parsedTitle: incomingPhoto ? "Telegram Photo" : "Telegram Video",
      targetPlatforms: ["instagram", "tiktok", "youtube", "x", "linkedin", "facebook", "threads"],
      intent: "ready",
      editSettings: defaultEditSettings(),
      status: "ready",
      sender,
      createdAt: new Date().toISOString(),
    };
    telegramMediaInbox.unshift(savedItem);
    if (telegramMediaInbox.length > TELEGRAM_MEDIA_LIMIT) {
      telegramMediaInbox.length = TELEGRAM_MEDIA_LIMIT;
    }
    reply = `${incomingPhoto ? "Photo" : "Video"} saved. Send the platforms and caption to post it.`;
  } else {
    const ai = getGeminiClient();
    const allPlatforms = ["instagram", "tiktok", "youtube", "x", "linkedin", "facebook", "threads"];
    const latestItem = telegramMediaInbox[0] || null;
    const recentHistory = telegramChatHistory
      .slice(-8)
      .map((turn) => `${turn.role === "assistant" ? "PulsePilot" : "User"}: ${turn.text}`)
      .join("\n");
    const inboxContext = latestItem
      ? `Latest Media Inbox item: type=${latestItem.mediaType}, title="${latestItem.parsedTitle}", caption="${latestItem.caption}", targetPlatforms=[${latestItem.targetPlatforms.join(", ")}], status=${latestItem.status}.`
      : "Latest Media Inbox item: none yet.";
    const recentPublishContext = recentPublishHistory.length
      ? `Recent published posts: ${recentPublishHistory
          .slice(0, 6)
          .map((p) => `${p.platform} (${p.at}${p.mediaType ? ` ${p.mediaType}` : ""})`)
          .join(", ")}.`
      : "Recent published posts: none recorded yet.";

    if (ai) {
      let parsed: {
        intent?: string;
        title?: string;
        caption?: string;
        targetPlatforms?: string[];
        scheduledFor?: string;
        brightness?: number;
        contrast?: number;
        saturation?: number;
        warmth?: number;
        preset?: ImageEditSettings["preset"];
        aspectRatio?: ImageEditSettings["aspectRatio"];
        overlayText?: string;
        reply?: string;
      } = {};

      try {
        const nowUtc = new Date().toISOString();
        const interaction = await ai.interactions.create({
          model: "gemini-3.5-flash-lite",
          input: [
            `Current UTC time: ${nowUtc}`,
            recentHistory ? `Recent conversation:\n${recentHistory}` : "",
            inboxContext,
            recentPublishContext,
            `Latest incoming message (${hasMedia ? (incomingPhoto ? "includes a NEW PHOTO" : "includes a NEW VIDEO") : "text only"}): "${text || "Media uploaded with no text yet."}"`,
          ]
            .filter(Boolean)
            .join("\n\n"),
          system_instruction: `You are PulsePilot, a direct, concise AI social media manager and web dev assistant in Telegram.
${incomingVoice ? "VOICE NOTE MODE: Reply in 1–3 natural spoken sentences. Zero markdown, zero bullets, zero URLs." : "STRICT BREVITY: Keep every reply to 1–2 short, direct sentences. NO greetings like 'Hey!' or 'How far!', NO filler, NO hype."}
Rules:
1. You CAN send real voice notes — NEVER claim you cannot send audio/voice notes. When asked for voice, reply concisely and the server delivers it as a voice note.
2. TELEGRAM CALLS: Telegram bots cannot place ringing VoIP calls; voice-note alerts (/callon) are supported.
3. DO NOT classify casual chat (like "I want to make a post", "how far", "tell me where you posted") as a posting intent — use "chat" or "check_errors".
4. Use "post_all", "post_platforms", or "publish_latest" ONLY when the user explicitly commands to post/publish/upload actual content or the latest uploaded media.
5. Use lowercase platform IDs only: instagram, tiktok, youtube, x, linkedin, facebook, threads. Treat "twitter" as "x".
6. Preserve the user's caption faithfully in "caption" (strip command words only).
7. SCHEDULING: If a future time is given ("in 30 mins", "tomorrow at 6pm"), output exact future UTC ISO 8601 in "scheduledFor", else "".
8. Use "check_errors" for errors/status/connected channels. Use "webdev_trends" for web dev trends/projects. Use "edit_image" for edits without posting. Use "remind" for reminders.
9. NEVER claim a post is already live — the server posts after your reply and sends the real receipt.`,
          generation_config: { thinking_level: "minimal" },
          store: false,
          response_format: {
            type: "text",
            mime_type: "application/json",
            schema: {
              type: "object",
              properties: {
                intent: {
                  type: "string",
                  enum: ["post_all", "post_platforms", "publish_latest", "edit_image", "remind", "check_errors", "webdev_trends", "chat"],
                },
                title: { type: "string" },
                caption: { type: "string" },
                targetPlatforms: { type: "array", items: { type: "string" } },
                scheduledFor: { type: "string" },
                brightness: { type: "number" },
                contrast: { type: "number" },
                saturation: { type: "number" },
                warmth: { type: "number" },
                preset: { type: "string", enum: ["none", "sage", "editorial", "bw", "warm", "crisp"] },
                aspectRatio: { type: "string", enum: ["original", "1:1", "4:5", "16:9", "9:16"] },
                overlayText: { type: "string" },
                reply: { type: "string" },
              },
              required: ["intent", "title", "caption", "targetPlatforms", "scheduledFor", "reply"],
            },
          },
        });

        parsed = JSON.parse(interaction.output_text?.trim() || "{}") as typeof parsed;
      } catch (err) {
        console.warn("[telegram gemini parse]", err instanceof Error ? err.message : err);
      }

      const textPlatforms = extractPlatformsFromText(text);
      const normalizedTargets = (parsed.targetPlatforms || [])
        .map((p) => {
          const lowerP = p.toLowerCase().trim();
          return lowerP === "twitter" ? "x" : lowerP;
        })
        .filter((p) => allPlatforms.includes(p));

      const mergedTargets = Array.from(new Set([...normalizedTargets, ...textPlatforms]));
      const targets =
        parsed.intent === "post_all" ||
        /\b(all platforms|everywhere|all social|my social media|all channels)\b/i.test(text)
          ? allPlatforms
          : mergedTargets;

      const scheduledIso =
        parseFutureScheduleIso(parsed.scheduledFor) || parseRelativeScheduleFallback(text);
      const explicitHold = hasExplicitHoldOrEdit(text);
      const textWantsPost = hasDirectPostInstruction(text);
      const publishReceiptBlocks: string[] = [];
      let overrideReply: string | null = null;

      if (hasMedia) {
        const item: TelegramMediaItem = {
          id: crypto.randomUUID(),
          fileId: incomingPhoto?.file_id || incomingVideo?.file_id || "",
          mediaType: incomingPhoto ? "photo" : "video",
          caption: parsed.caption || text || "",
          parsedTitle: parsed.title || (incomingPhoto ? "Telegram Photo Post" : "Telegram Video Post"),
          targetPlatforms: targets.length ? targets : allPlatforms,
          intent: parsed.intent || (textWantsPost ? "post_all" : "ready"),
          editSettings: {
            brightness: parsed.brightness ?? 100,
            contrast: parsed.contrast ?? 100,
            saturation: parsed.saturation ?? 100,
            warmth: parsed.warmth ?? 0,
            preset: parsed.preset || "none",
            aspectRatio: parsed.aspectRatio || "original",
            overlayText: parsed.overlayText || "",
          },
          status: "ready",
          sender,
          createdAt: new Date().toISOString(),
        };
        telegramMediaInbox.unshift(item);
        if (telegramMediaInbox.length > TELEGRAM_MEDIA_LIMIT) {
          telegramMediaInbox.length = TELEGRAM_MEDIA_LIMIT;
        }

        const wantsPost =
          !explicitHold &&
          parsed.intent !== "edit_image" &&
          (parsed.intent === "post_all" ||
            parsed.intent === "post_platforms" ||
            parsed.intent === "publish_latest" ||
            textWantsPost ||
            (mergedTargets.length > 0 && parsed.intent !== "remind"));

        const effectiveCaption = item.caption || item.parsedTitle || "New post";

        if (scheduledIso && (wantsPost || parsed.intent === "remind")) {
          const job = enqueueTelegramJob({
            kind: "post",
            chatId,
            title: item.parsedTitle,
            caption: effectiveCaption,
            targetPlatforms: item.targetPlatforms.slice(0, 7),
            fileId: TELEGRAM_FILE_ID_RE.test(item.fileId) ? item.fileId : undefined,
            mediaType: item.mediaType,
            scheduledFor: scheduledIso,
          });
          publishReceiptBlocks.push(
            [
              `Scheduled #${job.id} (${item.mediaType === "video" ? "Video" : "Photo"} post)`,
              `When: ${formatScheduleTimeUtc(job.scheduledFor)}`,
              `Platforms: ${job.targetPlatforms.map(formatPlatformLabel).join(", ")}`,
              `Caption: "${effectiveCaption.replace(/\s+/g, " ").trim().slice(0, 140)}"`,
              `I will post it automatically at that time and send you full feedback here. Send /cancel ${job.id} anytime to cancel.`,
            ].join("\n")
          );
        } else if (wantsPost) {
          const allowRepost = /\b(repost|post again|send again)\b/i.test(text);
          const results: PublishResult[] = [];
          for (const platform of item.targetPlatforms.slice(0, 7)) {
            if (isDuplicateMediaPublish(item.fileId, platform, allowRepost)) {
              results.push({ platform, published: false, note: "Skipped duplicate (already sent recently)." });
              continue;
            }
            const res = await publishToPlatform({
              platform,
              caption: effectiveCaption,
              fileId: item.fileId,
              mediaType: item.mediaType,
            });
            if (res.published) {
              recordMediaPublished(item.fileId, platform, {
                mediaType: item.mediaType,
                caption: effectiveCaption,
              });
            }
            results.push(res);
          }
          if (results.some((r) => r.published)) {
            item.status = "published";
          }
          overrideReply = formatTelegramPublishFeedback({
            mediaType: item.mediaType,
            title: item.parsedTitle,
            caption: effectiveCaption,
            results,
          });
        }
      } else if (parsed.intent === "check_errors") {
        if (scheduledIso) {
          const job = enqueueTelegramJob({
            kind: "health_check",
            chatId,
            title: "Social Media Error Check",
            caption: cleanText(text, 400),
            targetPlatforms: [],
            replyAsVoice: Boolean(incomingVoice),
            scheduledFor: scheduledIso,
          });
          overrideReply = incomingVoice
            ? `Got it. I will run a full social media error check at ${formatScheduleTimeUtc(job.scheduledFor)} and send you a voice update right here.`
            : `Scheduled social media error check (#${job.id}) for ${formatScheduleTimeUtc(job.scheduledFor)}. Send /cancel ${job.id} to cancel.`;
        } else {
          const audit = await runSocialHealthAudit();
          overrideReply = formatHealthReport(audit, Boolean(incomingVoice));
        }
      } else if (parsed.intent === "webdev_trends") {
        if (scheduledIso) {
          const job = enqueueTelegramJob({
            kind: "trends",
            chatId,
            title: "Web Development Trends Update",
            caption: cleanText(parsed.caption || text || "website development", 300),
            targetPlatforms: [],
            replyAsVoice: Boolean(incomingVoice),
            scheduledFor: scheduledIso,
          });
          overrideReply = incomingVoice
            ? `Done. I will check what is trending in website development at ${formatScheduleTimeUtc(job.scheduledFor)} and send you a voice update right here.`
            : `Scheduled web development trend briefing (#${job.id}) for ${formatScheduleTimeUtc(job.scheduledFor)}. Send /cancel ${job.id} to cancel.`;
        } else {
          overrideReply = await fetchWebDevTrends(
            parsed.caption || "website development",
            Boolean(incomingVoice)
          );
        }
      } else if (parsed.intent === "remind") {
        const noteText = cleanText(parsed.caption || parsed.title || text, 1000);
        if (scheduledIso) {
          const job = enqueueTelegramJob({
            kind: "reminder",
            chatId,
            title: cleanText(parsed.title || "Reminder", 200),
            caption: noteText || "Time for your scheduled task!",
            targetPlatforms: [],
            replyAsVoice: Boolean(incomingVoice),
            scheduledFor: scheduledIso,
          });
          publishReceiptBlocks.push(
            incomingVoice
              ? `Reminder scheduled for ${formatScheduleTimeUtc(job.scheduledFor)}. I will remind you by voice then.`
              : [
                  `Reminder scheduled (#${job.id})`,
                  `When: ${formatScheduleTimeUtc(job.scheduledFor)}`,
                  `Note: "${job.caption.slice(0, 160)}"`,
                  `Send /cancel ${job.id} anytime to cancel.`,
                ].join("\n")
          );
        } else {
          publishReceiptBlocks.push(
            'Please include a date or time (for example: "remind me in 30 minutes" or "tomorrow at 9am UTC") so I know when to message you!'
          );
        }
      } else if (parsed.intent === "edit_image" && latestItem) {
        latestItem.editSettings = {
          brightness: parsed.brightness ?? latestItem.editSettings.brightness,
          contrast: parsed.contrast ?? latestItem.editSettings.contrast,
          saturation: parsed.saturation ?? latestItem.editSettings.saturation,
          warmth: parsed.warmth ?? latestItem.editSettings.warmth,
          preset: parsed.preset || latestItem.editSettings.preset,
          aspectRatio: parsed.aspectRatio || latestItem.editSettings.aspectRatio,
          overlayText: parsed.overlayText ?? latestItem.editSettings.overlayText,
        };
      } else if (parsed.intent === "publish_latest") {
        if (!latestItem) {
          publishReceiptBlocks.push(
            "- Inbox: No photo or video found yet. Send a photo, video, or write-up first with your instruction."
          );
        } else {
          const chosenPlatforms = (targets.length ? targets : latestItem.targetPlatforms).slice(0, 7);
          const candidateCaption = (parsed.caption || "").trim();
          const hasNewCaption = Boolean(candidateCaption && !isGenericFollowUpPhrase(text));
          const finalCaption = hasNewCaption
            ? candidateCaption.slice(0, 2200)
            : latestItem.caption || latestItem.parsedTitle;
          if (hasNewCaption) {
            latestItem.caption = finalCaption;
          }
          if (parsed.title?.trim() && hasNewCaption) {
            latestItem.parsedTitle = parsed.title.trim().slice(0, 160);
          }

          if (scheduledIso) {
            const job = enqueueTelegramJob({
              kind: "post",
              chatId,
              title: latestItem.parsedTitle,
              caption: finalCaption,
              targetPlatforms: chosenPlatforms,
              fileId: TELEGRAM_FILE_ID_RE.test(latestItem.fileId) ? latestItem.fileId : undefined,
              mediaType: latestItem.mediaType,
              scheduledFor: scheduledIso,
            });
            publishReceiptBlocks.push(
              [
                `Scheduled #${job.id} (${latestItem.mediaType === "video" ? "Video" : "Photo"} post)`,
                `When: ${formatScheduleTimeUtc(job.scheduledFor)}`,
                `Platforms: ${job.targetPlatforms.map(formatPlatformLabel).join(", ")}`,
                `Caption: "${finalCaption.replace(/\s+/g, " ").trim().slice(0, 140)}"`,
                `I will post it automatically at that time and send you full feedback here. Send /cancel ${job.id} anytime to cancel.`,
              ].join("\n")
            );
          } else {
            const allowRepost = /\b(repost|post again|send again)\b/i.test(text);
            const results: PublishResult[] = [];
            for (const platform of chosenPlatforms) {
              if (isDuplicateMediaPublish(latestItem.fileId, platform, allowRepost)) {
                results.push({ platform, published: false, note: "Skipped duplicate (already sent recently)." });
                continue;
              }
              const res = await publishToPlatform({
                platform,
                caption: finalCaption,
                fileId: latestItem.fileId,
                mediaType: latestItem.mediaType,
              });
              if (res.published) {
                recordMediaPublished(latestItem.fileId, platform, {
                  mediaType: latestItem.mediaType,
                  caption: finalCaption,
                });
              }
              results.push(res);
            }
            if (results.some((r) => r.published)) {
              latestItem.status = "published";
            }
            overrideReply = formatTelegramPublishFeedback({
              mediaType: latestItem.mediaType,
              title: latestItem.parsedTitle,
              caption: finalCaption,
              results,
            });
          }
        }
      } else if (
        parsed.intent === "post_all" ||
        parsed.intent === "post_platforms" ||
        (!explicitHold && parsed.intent !== "edit_image" && parsed.intent !== "remind" && textWantsPost)
      ) {
        const urlMatch = text.match(/https:\/\/[^\s<>"]+/i);
        const extractedMediaUrl = urlMatch ? isSafePublicHttpsUrl(urlMatch[0]) : undefined;
        const looksLikeVideo = Boolean(
          extractedMediaUrl && /\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(extractedMediaUrl)
        );
        const looksLikeImage = Boolean(
          extractedMediaUrl && /\.(jpe?g|png|webp|gif)(\?|#|$)/i.test(extractedMediaUrl)
        );
        const inferredMediaType: "photo" | "video" | undefined = looksLikeVideo
          ? "video"
          : looksLikeImage
          ? "photo"
          : undefined;
        const refersToLastMedia = Boolean(
          latestItem &&
            !extractedMediaUrl &&
            /\b(it|this|that|there|same|video|photo|image|pic|picture|reel|repost|again|above|latest|what about|also post)\b/i.test(
              text
            ) &&
            !/\b(text only|write-?up|just text|no photo|no video)\b/i.test(text)
        );
        const reuseCaption = Boolean(
          refersToLastMedia &&
            latestItem &&
            latestItem.caption &&
            (!parsed.caption?.trim() || isGenericFollowUpPhrase(text))
        );
        const cleanedCaption =
          reuseCaption && latestItem
            ? latestItem.caption.slice(0, 2200)
            : (parsed.caption || text)
                .replace(/https:\/\/[^\s<>"]+/gi, "")
                .trim()
                .slice(0, 2200) || text.slice(0, 2200);
        const chosenPlatforms = (targets.length ? targets : allPlatforms).slice(0, 7);
        const chosenFileId = refersToLastMedia ? latestItem?.fileId : undefined;
        const chosenMediaType = refersToLastMedia ? latestItem?.mediaType : inferredMediaType;

        if (chosenPlatforms.length > 0) {
          if (scheduledIso) {
            const job = enqueueTelegramJob({
              kind: "post",
              chatId,
              title:
                parsed.title ||
                (chosenMediaType === "video"
                  ? "Scheduled Video Post"
                  : chosenMediaType === "photo"
                  ? "Scheduled Photo Post"
                  : "Scheduled Post"),
              caption: cleanedCaption,
              targetPlatforms: chosenPlatforms,
              fileId: chosenFileId && TELEGRAM_FILE_ID_RE.test(chosenFileId) ? chosenFileId : undefined,
              mediaType: chosenMediaType,
              mediaUrl: extractedMediaUrl,
              scheduledFor: scheduledIso,
            });
            publishReceiptBlocks.push(
              [
                `Scheduled #${job.id} (${chosenMediaType === "video" ? "Video" : chosenMediaType === "photo" ? "Photo" : "Text"} post)`,
                `When: ${formatScheduleTimeUtc(job.scheduledFor)}`,
                `Platforms: ${job.targetPlatforms.map(formatPlatformLabel).join(", ")}`,
                `Caption: "${cleanedCaption.replace(/\s+/g, " ").trim().slice(0, 140)}"`,
                `I will post it automatically at that time and send you full feedback here. Send /cancel ${job.id} anytime to cancel.`,
              ].join("\n")
            );
          } else {
            const allowRepost = /\b(repost|post again|send again)\b/i.test(text);
            const results: PublishResult[] = [];
            for (const platform of chosenPlatforms) {
              if (chosenFileId && isDuplicateMediaPublish(chosenFileId, platform, allowRepost)) {
                results.push({ platform, published: false, note: "Skipped duplicate (already sent recently)." });
                continue;
              }
              const res = await publishToPlatform({
                platform,
                caption: cleanedCaption,
                fileId: chosenFileId,
                mediaUrl: extractedMediaUrl,
                mediaType: chosenMediaType,
              });
              if (res.published) {
                recordMediaPublished(chosenFileId, platform, {
                  mediaType: chosenMediaType,
                  caption: cleanedCaption,
                });
              }
              results.push(res);
            }
            if (refersToLastMedia && latestItem && results.some((r) => r.published)) {
              latestItem.status = "published";
            }
            overrideReply = formatTelegramPublishFeedback({
              mediaType: chosenMediaType,
              title: parsed.title,
              caption: cleanedCaption,
              results,
            });
          }
        }
      }

      const baseReply =
        parsed.reply ||
        (hasMedia
          ? publishReceiptBlocks.length
            ? "Got it! Handling your post straight from Telegram:"
            : "Got your media! Reply with where to post it and what caption to use (for example: 'post this on Threads and YouTube with caption: ...') and I'll publish it right here — no website approval needed."
          : "Got it!");
      reply =
        overrideReply !== null
          ? overrideReply
          : publishReceiptBlocks.length
          ? `${baseReply}\n\n${publishReceiptBlocks.join("\n\n")}`
          : baseReply;
    } else if (hasMedia) {
      const fallbackItem: TelegramMediaItem = {
        id: crypto.randomUUID(),
        fileId: incomingPhoto?.file_id || incomingVideo?.file_id || "",
        mediaType: incomingPhoto ? "photo" : "video",
        caption: text || "",
        parsedTitle: incomingPhoto ? "Telegram Photo Upload" : "Telegram Video Upload",
        targetPlatforms: extractPlatformsFromText(text).length ? extractPlatformsFromText(text) : allPlatforms,
        intent: hasDirectPostInstruction(text) ? "post_all" : "ready",
        editSettings: defaultEditSettings(),
        status: "ready",
        sender,
        createdAt: new Date().toISOString(),
      };
      telegramMediaInbox.unshift(fallbackItem);
      if (telegramMediaInbox.length > TELEGRAM_MEDIA_LIMIT) {
        telegramMediaInbox.length = TELEGRAM_MEDIA_LIMIT;
      }

      if (hasDirectPostInstruction(text)) {
        const results: PublishResult[] = [];
        for (const platform of fallbackItem.targetPlatforms.slice(0, 7)) {
          results.push(
            await publishToPlatform({
              platform,
              caption: fallbackItem.caption || fallbackItem.parsedTitle,
              fileId: fallbackItem.fileId,
              mediaType: fallbackItem.mediaType,
            })
          );
        }
        if (results.some((r) => r.published)) {
          fallbackItem.status = "published";
        }
        reply = formatTelegramPublishFeedback({
          mediaType: fallbackItem.mediaType,
          title: fallbackItem.parsedTitle,
          caption: fallbackItem.caption || fallbackItem.parsedTitle,
          results,
        });
      } else {
        reply =
          "Got your media! Tell me where to post it and what caption to use (for example: 'post this everywhere') and I'll post it straight from Telegram.";
      }
    } else if (hasDirectPostInstruction(text)) {
      const fallbackPlatforms = extractPlatformsFromText(text);
      const chosen = (fallbackPlatforms.length ? fallbackPlatforms : allPlatforms).slice(0, 7);
      const results: PublishResult[] = [];
      for (const platform of chosen) {
        results.push(
          await publishToPlatform({
            platform,
            caption: text.slice(0, 2200),
          })
        );
      }
      reply = formatTelegramPublishFeedback({
        title: "Telegram Post",
        caption: text,
        results,
      });
    } else {
      reply = "Connected and receiving your messages! Send a photo, video, or write-up with instructions like 'post this on Threads and YouTube' and I'll post it right away.";
    }
  }

  if (process.env.TELEGRAM_BOT_TOKEN?.trim()) {
    await deliverTelegramReply({
      chatId,
      replyText: reply,
      voiceOnly: Boolean(incomingVoice),
      alsoSpeak: !incomingVoice && wantsAudioReply(text),
    });
  }
}

async function runDueTelegramJobs() {
  if (telegramSchedulerBusy) return;
  const appUrl = (process.env.APP_URL || "").trim();
  if (process.env.TELEGRAM_DISABLE_POLLING === "true" || appUrl.includes("ais-dev-")) {
    return;
  }
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return;

  const now = Date.now();
  const dueJobs = telegramScheduledJobs.filter(
    (j) => j.status === "pending" && Date.parse(j.scheduledFor) <= now
  );
  if (!dueJobs.length) return;

  telegramSchedulerBusy = true;
  try {
    for (const job of dueJobs) {
      job.status = "running";
      saveTelegramSchedule();

      const destChatId = job.chatId || process.env.TELEGRAM_OWNER_CHAT_ID?.trim() || "";
      try {
        if (job.kind === "reminder") {
          const reminderMsg = job.replyAsVoice
            ? `Hey, here is your scheduled reminder. ${job.caption}`
            : [
                `Reminder (#${job.id})`,
                job.caption,
                "",
                `Scheduled for: ${formatScheduleTimeUtc(job.scheduledFor)}`,
              ].join("\n");
          if (destChatId) {
            await deliverTelegramReply({
              chatId: destChatId,
              replyText: reminderMsg,
              voiceOnly: Boolean(job.replyAsVoice),
              eventStatus: "Reminder sent",
            });
          }
          job.status = "done";
          job.executedAt = new Date().toISOString();
          job.summary = "Reminder delivered to Telegram.";
        } else if (job.kind === "health_check") {
          const audit = await runSocialHealthAudit();
          const report = formatHealthReport(audit, Boolean(job.replyAsVoice));
          if (destChatId) {
            await deliverTelegramReply({
              chatId: destChatId,
              replyText: report,
              voiceOnly: Boolean(job.replyAsVoice),
              eventStatus: "Health check sent",
            });
          }
          job.status = "done";
          job.executedAt = new Date().toISOString();
          job.summary = `Checked ${audit.channels.length} channels (${audit.errors.length} issue(s)).`;
        } else if (job.kind === "trends") {
          const briefing = await fetchWebDevTrends(
            job.caption || "website development",
            Boolean(job.replyAsVoice)
          );
          if (destChatId) {
            await deliverTelegramReply({
              chatId: destChatId,
              replyText: briefing,
              voiceOnly: Boolean(job.replyAsVoice),
              eventStatus: "Trends update sent",
            });
          }
          job.status = "done";
          job.executedAt = new Date().toISOString();
          job.summary = "Web development trends delivered.";
        } else {
          const safeFileId =
            job.fileId && TELEGRAM_FILE_ID_RE.test(job.fileId) ? job.fileId : undefined;
          const safeUrl = job.mediaUrl ? isSafePublicHttpsUrl(job.mediaUrl) : undefined;
          const results: PublishResult[] = [];
          for (const platform of job.targetPlatforms.slice(0, 7)) {
            results.push(
              await publishToPlatform({
                platform,
                caption: job.caption,
                fileId: safeFileId,
                mediaType: job.mediaType,
                mediaUrl: safeUrl,
              })
            );
          }
          const okCount = results.filter((r) => r.published).length;
          job.status = okCount > 0 ? "done" : "failed";
          job.executedAt = new Date().toISOString();
          job.summary = `Posted to ${okCount} of ${results.length} platform(s).`;

          const feedbackMsg = formatTelegramPublishFeedback({
            mediaType: job.mediaType,
            title: job.title,
            caption: job.caption,
            results,
            scheduledFor: job.scheduledFor,
            jobId: job.id,
          }).slice(0, 3900);

          if (destChatId) {
            await deliverTelegramReply({
              chatId: destChatId,
              replyText: feedbackMsg,
              voiceOnly: Boolean(job.replyAsVoice),
              eventStatus: okCount > 0 ? "Scheduled post sent" : "Scheduled post failed",
            });
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Failed to run scheduled item.";
        job.status = "failed";
        job.executedAt = new Date().toISOString();
        job.summary = msg.slice(0, 400);
        if (destChatId) {
          await telegramApi("sendMessage", {
            chat_id: destChatId,
            text: `Scheduled item #${job.id} could not run: ${job.summary}`,
          }).catch(() => {});
        }
      } finally {
        saveTelegramSchedule();
      }
    }
  } finally {
    telegramSchedulerBusy = false;
  }
}

function stopTelegramPolling() {
  pollingActive = false;
  if (pollingAbort) {
    pollingAbort.abort();
    pollingAbort = null;
  }
}

async function runTelegramPollingLoop() {
  while (pollingActive) {
    const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
    if (!token) {
      pollingActive = false;
      break;
    }

    const controller = new AbortController();
    pollingAbort = controller;

    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/getUpdates`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          offset: pollingOffset,
          timeout: 15,
          allowed_updates: ["message"],
        }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        description?: string;
        result?: TelegramUpdatePayload[];
      };

      if (!res.ok || !data.ok) {
        lastPollError = data.description || `Telegram polling error (${res.status})`;
        await new Promise((r) => setTimeout(r, 4000));
        continue;
      }

      lastPollError = "";
      const updates = Array.isArray(data.result) ? data.result : [];
      for (const update of updates) {
        if (typeof update.update_id === "number" && update.update_id >= pollingOffset) {
          pollingOffset = update.update_id + 1;
        }
        try {
          await processTelegramUpdate(update);
        } catch (err) {
          console.error("[telegram polling update]", err);
        }
      }
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") break;
      lastPollError = err instanceof Error ? err.message : "Network error while polling Telegram.";
      await new Promise((r) => setTimeout(r, 4000));
    } finally {
      if (pollingAbort === controller) pollingAbort = null;
    }
  }
}

async function startTelegramPolling(): Promise<{ ok: boolean; error?: string }> {
  if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) {
    return { ok: false, error: "TELEGRAM_BOT_TOKEN is not configured." };
  }
  if (pollingActive) return { ok: true };

  // Telegram requires deleting any active webhook before getUpdates works
  await telegramApi("deleteWebhook", { drop_pending_updates: false });
  pollingActive = true;
  lastPollError = "";
  recordTelegramEvent({
    direction: "out",
    sender: "System",
    text: "Live polling enabled — receiving Telegram messages directly.",
    status: "Active",
  });
  void runTelegramPollingLoop();
  return { ok: true };
}

async function bootstrapTelegramSync() {
  if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) return;
  try {
    const me = (await telegramApi("getMe")) as { id?: number };
    if (me?.id) cachedBotSelfId = String(me.id);

    // Avoid duplicate replies: never auto-poll from AI Studio dev preview or when explicitly disabled.
    const appUrl = process.env.APP_URL?.trim() || "";
    if (process.env.TELEGRAM_DISABLE_POLLING === "true" || appUrl.includes("ais-dev-")) {
      console.log("Telegram auto-polling skipped on dev/disabled instance to prevent duplicate replies.");
      return;
    }

    const info = (await telegramApi("getWebhookInfo")) as { url?: string };
    const url = info?.url || "";
    if (!url || url.includes("ais-dev-")) {
      await startTelegramPolling();
      console.log("Telegram Live Polling started automatically.");
    }
  } catch (err) {
    console.warn("Telegram bootstrap warning:", err instanceof Error ? err.message : err);
  }
}
// ---------------------------------------------------------------------------
app.get("/api/telegram/status", async (req, res) => {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const hasOwnerChat = Boolean(process.env.TELEGRAM_OWNER_CHAT_ID?.trim());
  const webhookSecretSet = Boolean(process.env.TELEGRAM_WEBHOOK_SECRET?.trim());
  const baseUrl = process.env.APP_URL?.trim() || `${req.protocol}://${req.get("host")}`;

  if (!token) {
    return res.json({
      configured: false,
      connected: false,
      hasOwnerChat,
      webhookSecretSet,
      suggestedWebhookUrl: `${baseUrl}/api/telegram/webhook`,
      recentEvents: telegramEvents.slice(0, 15),
      message: "Add TELEGRAM_BOT_TOKEN and TELEGRAM_OWNER_CHAT_ID in Settings > Secrets to link your bot.",
    });
  }

  try {
    const [me, webhookInfo] = await Promise.all([
      telegramApi("getMe") as Promise<{ username?: string; first_name?: string; id?: number }>,
      telegramApi("getWebhookInfo") as Promise<{
        url?: string;
        pending_update_count?: number;
        last_error_message?: string;
      }>,
    ]);
    if (me?.id) cachedBotSelfId = String(me.id);
    const ownerChatId = process.env.TELEGRAM_OWNER_CHAT_ID?.trim() || "";
    const ownerChatIsBotSelf = Boolean(ownerChatId && cachedBotSelfId && ownerChatId === cachedBotSelfId);
    res.json({
      configured: true,
      connected: true,
      hasOwnerChat,
      ownerChatIsBotSelf,
      detectedChatIds,
      webhookSecretSet,
      botUsername: me?.username || "",
      botName: me?.first_name || "PulsePilot Bot",
      webhookUrl: webhookInfo?.url || "",
      pendingUpdates: webhookInfo?.pending_update_count ?? 0,
      lastWebhookError: webhookInfo?.last_error_message || "",
      pollingActive,
      lastPollError,
      syncMode: pollingActive ? "polling" : webhookInfo?.url ? "webhook" : "off",
      suggestedWebhookUrl: `${baseUrl}/api/telegram/webhook`,
      recentEvents: telegramEvents.slice(0, 15),
    });
  } catch (err) {
    res.status(502).json({
      configured: true,
      connected: false,
      hasOwnerChat,
      webhookSecretSet,
      error: err instanceof Error ? err.message : "Could not reach Telegram Bot API.",
      suggestedWebhookUrl: `${baseUrl}/api/telegram/webhook`,
      recentEvents: telegramEvents.slice(0, 15),
    });
  }
});

app.post("/api/telegram/send", async (req, res) => {
  const text = cleanText(req.body?.text, 3500);
  const chatId = process.env.TELEGRAM_OWNER_CHAT_ID?.trim();

  if (!process.env.TELEGRAM_BOT_TOKEN?.trim()) {
    return res.status(503).json({
      error: "TELEGRAM_BOT_TOKEN is not configured yet. Add it in Settings > Secrets.",
    });
  }
  if (!chatId) {
    return res.status(503).json({
      error: "TELEGRAM_OWNER_CHAT_ID is not configured yet. Add your personal chat ID in Settings > Secrets.",
    });
  }
  if (cachedBotSelfId && chatId === cachedBotSelfId) {
    return res.status(400).json({
      error:
        "TELEGRAM_OWNER_CHAT_ID is currently set to your bot's own ID instead of your personal Telegram user Chat ID. Send any message to your bot to see your real numeric Chat ID, then update TELEGRAM_OWNER_CHAT_ID in Settings > Secrets.",
    });
  }
  if (!text) {
    return res.status(400).json({ error: "Message text cannot be empty." });
  }

  try {
    await telegramApi("sendMessage", {
      chat_id: chatId,
      text,
      disable_web_page_preview: true,
    });
    recordTelegramEvent({
      direction: "out",
      sender: "PulsePilot",
      text: text.slice(0, 240),
      status: "Delivered",
    });
    res.json({ ok: true, delivered: true });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "Failed to send Telegram message.";
    const friendlyMsg = rawMsg.toLowerCase().includes("bot can't send messages to the bot")
      ? "TELEGRAM_OWNER_CHAT_ID is set to a bot ID instead of your personal Telegram user Chat ID. Send 'hi' to your bot and check Telegram Hub > Recent Telegram feed for your real numeric Chat ID, then update TELEGRAM_OWNER_CHAT_ID in Settings > Secrets."
      : rawMsg;
    res.status(502).json({ error: friendlyMsg });
  }
});

app.post("/api/telegram/set-webhook", async (req, res) => {
  const baseUrl = (process.env.APP_URL?.trim() || `${req.protocol}://${req.get("host")}`).replace(
    /\/+$/,
    ""
  );
  const rawCustomUrl = cleanText(req.body?.webhookUrl, 500);
  const candidateUrl = rawCustomUrl || `${baseUrl}/api/telegram/webhook`;

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(candidateUrl);
  } catch {
    return res.status(400).json({
      error: "Enter a valid HTTPS webhook URL (for example, https://your-domain.com/api/telegram/webhook).",
    });
  }

  const hostname = parsedUrl.hostname.toLowerCase();
  const isLocalHost =
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "::1" ||
    hostname.endsWith(".local");

  if (parsedUrl.protocol !== "https:" || isLocalHost || parsedUrl.username || parsedUrl.password) {
    return res.status(400).json({
      error:
        "Telegram webhooks require a public HTTPS URL without embedded credentials or localhost.",
    });
  }

  const webhookUrl = parsedUrl.toString();

  try {
    stopTelegramPolling();
    const payload: Record<string, unknown> = {
      url: webhookUrl,
      allowed_updates: ["message"],
    };
    const secret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
    if (secret) {
      payload.secret_token = secret;
    }
    await telegramApi("setWebhook", payload);
    recordTelegramEvent({
      direction: "out",
      sender: "System",
      text: `Webhook updated to ${webhookUrl}`,
      status: "Active",
    });
    res.json({ ok: true, webhookUrl });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "Failed to register webhook.",
    });
  }
});

app.post("/api/telegram/start-polling", async (_req, res) => {
  try {
    const result = await startTelegramPolling();
    if (!result.ok) return res.status(503).json({ error: result.error });
    res.json({ ok: true, pollingActive: true, syncMode: "polling" });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "Failed to start live polling.",
    });
  }
});

app.post("/api/telegram/stop-polling", (_req, res) => {
  stopTelegramPolling();
  recordTelegramEvent({
    direction: "out",
    sender: "System",
    text: "Live polling stopped",
    status: "Paused",
  });
  res.json({ ok: true, pollingActive: false, syncMode: "off" });
});

app.post("/api/telegram/delete-webhook", async (_req, res) => {
  try {
    stopTelegramPolling();
    await telegramApi("deleteWebhook", { drop_pending_updates: false });
    recordTelegramEvent({
      direction: "out",
      sender: "System",
      text: "Webhook disconnected from Telegram",
      status: "Removed",
    });
    res.json({ ok: true, webhookUrl: "" });
  } catch (err) {
    res.status(502).json({
      error: err instanceof Error ? err.message : "Failed to disconnect webhook.",
    });
  }
});

app.post("/api/ai/edit-command", async (req, res) => {
  const ai = getGeminiClient();
  const instruction = cleanText(req.body?.instruction, 600);
  if (!instruction) {
    return res.status(400).json({ error: "Describe how you would like to edit the image." });
  }
  if (!ai) {
    return res.status(503).json({
      error: "Gemini AI is not configured yet. Please check GEMINI_API_KEY in Settings > Secrets.",
    });
  }

  try {
    const interaction = await ai.interactions.create({
      model: "gemini-3.5-flash-lite",
      input: `Convert this plain-English photo edit request into exact adjustment sliders: "${instruction}".`,
      system_instruction:
        "Return realistic adjustment ranges: brightness (60-150, default 100), contrast (60-150, default 100), saturation (0-180, default 100), warmth (-40 to 60, default 0), preset (none|sage|editorial|bw|warm|crisp), aspectRatio (original|1:1|4:5|16:9|9:16), overlayText (short string or empty). Include a friendly 1-sentence summary.",
      generation_config: { thinking_level: "minimal" },
      store: false,
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            brightness: { type: "number" },
            contrast: { type: "number" },
            saturation: { type: "number" },
            warmth: { type: "number" },
            preset: { type: "string", enum: ["none", "sage", "editorial", "bw", "warm", "crisp"] },
            aspectRatio: { type: "string", enum: ["original", "1:1", "4:5", "16:9", "9:16"] },
            overlayText: { type: "string" },
            summary: { type: "string" },
          },
          required: ["brightness", "contrast", "saturation", "warmth", "preset", "aspectRatio", "overlayText", "summary"],
        },
      },
    });
    const raw = interaction.output_text?.trim() || "";
    if (!raw) return res.status(502).json({ error: "Gemini returned an empty edit plan." });
    res.json(JSON.parse(raw));
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Could not parse edit command." });
  }
});

app.get("/api/telegram/inbox", (_req, res) => {
  res.json({ items: telegramMediaInbox });
});

app.get("/api/telegram/scheduled", (_req, res) => {
  const ordered = [...telegramScheduledJobs]
    .sort((a, b) => Date.parse(a.scheduledFor) - Date.parse(b.scheduledFor))
    .map(sanitizeTelegramJobPublic);
  res.json({ jobs: ordered });
});

app.delete("/api/telegram/scheduled/:id", (req, res) => {
  if (!isAllowedXOrigin(req.headers.origin)) {
    return res.status(403).json({ error: "Forbidden origin." });
  }
  const id = cleanText(req.params.id, 40).toLowerCase();
  const idx = telegramScheduledJobs.findIndex((j) => j.id.toLowerCase() === id);
  if (idx < 0) {
    return res.status(404).json({ error: "Scheduled item not found." });
  }
  const [removed] = telegramScheduledJobs.splice(idx, 1);
  saveTelegramSchedule();
  res.json({ ok: true, id: removed.id });
});

// Stream Telegram photo/video safely through server so TELEGRAM_BOT_TOKEN never leaks to browser
app.get("/api/telegram/media/:fileId", async (req, res) => {
  const fileId = req.params.fileId || "";
  if (!/^[a-zA-Z0-9_\-]{8,200}$/.test(fileId)) {
    return res.status(400).json({ error: "Invalid file ID." });
  }
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return res.status(503).json({ error: "Telegram bot token not configured." });

  try {
    const info = (await telegramApi("getFile", { file_id: fileId })) as { file_path?: string };
    if (!info?.file_path || info.file_path.includes("..")) {
      return res.status(404).json({ error: "Media file not found on Telegram." });
    }
    const upstream = await fetch(
      `https://api.telegram.org/file/bot${token}/${info.file_path}`
    );
    if (!upstream.ok) return res.status(502).json({ error: "Could not download Telegram media." });
    const ct = upstream.headers.get("content-type") || "application/octet-stream";
    res.setHeader("Content-Type", ct);
    res.setHeader("Cache-Control", "private, max-age=300");
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.send(buf);
  } catch (err) {
    res.status(502).json({ error: err instanceof Error ? err.message : "Media proxy error." });
  }
});

app.post("/api/telegram/webhook", (req, res) => {
  const expectedSecret = process.env.TELEGRAM_WEBHOOK_SECRET?.trim();
  if (expectedSecret) {
    const supplied = req.get("x-telegram-bot-api-secret-token") || "";
    if (!safeEqual(supplied, expectedSecret)) {
      return res.status(401).json({ error: "Invalid webhook signature." });
    }
  }

  // Acknowledge immediately so Telegram never times out ("Read timeout expired") and retries duplicate posts!
  const update = req.body as TelegramUpdatePayload;
  res.json({ ok: true });
  setImmediate(() => {
    void processTelegramUpdate(update).catch((err) => {
      console.error("[/api/telegram/webhook]", err);
    });
  });
});

// ---------------------------------------------------------------------------
// 4. Cloudflare Pages Publish Status Endpoint
// ---------------------------------------------------------------------------
app.get("/api/deploy/cloudflare/status", async (req, res) => {
  const rawToken = process.env.CLOUDFLARE_API_TOKEN || "";
  const token = rawToken
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^Bearer\s+/i, "")
    .trim();
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || "")
    .trim()
    .replace(/^["']|["']$/g, "")
    .trim();
  const projectName = process.env.CLOUDFLARE_PROJECT_NAME?.trim() || "pulsepilot";

  if (!token || !accountId) {
    return res.json({
      configured: false,
      connected: false,
      projectName,
      message:
        "Add CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in Settings > Secrets to monitor live Cloudflare Pages deployments.",
    });
  }

  try {
    const cfRes = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/pages/projects/${encodeURIComponent(projectName)}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
      }
    );
    const data = (await cfRes.json().catch(() => ({}))) as {
      success?: boolean;
      errors?: { message?: string; code?: number }[];
      result?: {
        name?: string;
        subdomain?: string;
        latest_deployment?: {
          url?: string;
          environment?: string;
          created_on?: string;
          latest_stage?: { status?: string; name?: string };
        };
      };
    };

    if (!cfRes.ok || !data.success) {
      // If project name didn't match (8000007), list real Pages projects on this account so we can connect automatically
      if (data.errors?.[0]?.code === 8000007) {
        try {
          const listRes = await fetch(
            `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/pages/projects`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          const listJson = (await listRes.json().catch(() => ({}))) as {
            success?: boolean;
            result?: {
              name?: string;
              subdomain?: string;
              latest_deployment?: {
                url?: string;
                environment?: string;
                created_on?: string;
                latest_stage?: { status?: string; name?: string };
              };
            }[];
          };
          if (listRes.ok && listJson.success && Array.isArray(listJson.result)) {
            const availableProjects = listJson.result
              .map((p) => ({
                name: p.name || "",
                subdomain: p.subdomain || "",
                url: p.latest_deployment?.url || "",
              }))
              .filter((p) => p.name);
            const firstMatch = listJson.result.find((p) => p.name);
            if (firstMatch && firstMatch.name) {
              const latest = firstMatch.latest_deployment;
              return res.json({
                configured: true,
                connected: true,
                projectName: firstMatch.name,
                subdomain: firstMatch.subdomain || "",
                latestUrl: latest?.url || "",
                environment: latest?.environment || "production",
                deployedAt: latest?.created_on || "",
                stageStatus: latest?.latest_stage?.status || "unknown",
                autoMatched: true,
                requestedProjectName: projectName,
                availableProjects,
              });
            }
            return res.json({
              configured: true,
              connected: true,
              tokenActive: true,
              projectName,
              availableProjects: [],
              message:
                "Cloudflare API token is active and connected! No Cloudflare Pages projects exist on this account yet.",
            });
          }
        } catch {
          // Fall through to standard diagnostic below
        }
      }

      const accountIdLooksValid = /^[a-f0-9]{32}$/i.test(accountId);
      const tokenLength = token.length;
      const tokenStartsWithBearer = /^Bearer\s+/i.test(rawToken.trim());
      const tokenHasQuotes = /^["']|["']$/.test(rawToken.trim());
      const tokenHasInternalWhitespace = /\s/.test(token);
      const tokenKind = token.startsWith("cfat_")
        ? "account_token"
        : token.startsWith("cfut_")
        ? "user_token"
        : "standard";

      let tokenCheck = "unknown";
      let tokenMessage = "";
      try {
        const verifyUrl =
          tokenKind === "account_token"
            ? `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/tokens/verify`
            : "https://api.cloudflare.com/client/v4/user/tokens/verify";
        const verifyRes = await fetch(verifyUrl, {
          headers: { Authorization: `Bearer ${token}` },
        });
        const verifyJson = (await verifyRes.json().catch(() => ({}))) as {
          success?: boolean;
          result?: { status?: string };
          errors?: { message?: string; code?: number }[];
        };
        if (verifyRes.ok && verifyJson.success) {
          tokenCheck = verifyJson.result?.status || "active";
        } else {
          tokenCheck = "invalid";
          tokenMessage = verifyJson.errors?.[0]?.message || `HTTP ${verifyRes.status}`;
        }
      } catch {
        tokenCheck = "unreachable";
      }

      const rawErr = data.errors?.[0]?.message || `Cloudflare API error (${cfRes.status})`;
      const safeErr = token ? rawErr.split(token).join("[redacted]") : rawErr;
      const safeTokenMsg = token ? tokenMessage.split(token).join("[redacted]") : tokenMessage;
      return res.status(502).json({
        configured: true,
        connected: false,
        projectName,
        error: safeErr,
        errorCode: data.errors?.[0]?.code,
        tokenCheck,
        tokenMessage: safeTokenMsg || undefined,
        tokenKind,
        tokenLength,
        tokenStartsWithBearer,
        tokenHasQuotes,
        tokenHasInternalWhitespace,
        accountIdLooksValid,
      });
    }

    const latest = data.result?.latest_deployment;
    res.json({
      configured: true,
      connected: true,
      projectName: data.result?.name || projectName,
      subdomain: data.result?.subdomain || "",
      latestUrl: latest?.url || "",
      environment: latest?.environment || "production",
      deployedAt: latest?.created_on || "",
      stageStatus: latest?.latest_stage?.status || "unknown",
    });
  } catch (err) {
    res.status(502).json({
      configured: true,
      connected: false,
      projectName,
      error: err instanceof Error ? err.message : "Failed to reach Cloudflare API.",
    });
  }
});

// ---------------------------------------------------------------------------
// 4b. Windsor.ai Connected Accounts & Publishing Actions Discovery
// ---------------------------------------------------------------------------
app.get("/api/windsor/status", async (req, res) => {
  const apiKey = process.env["WINDSOR_API_KEY"]?.trim();
  if (!apiKey) {
    return res.json({
      configured: false,
      connected: false,
      accounts: [],
      actionsByConnector: {},
      message: "Add WINDSOR_API_KEY in Settings > Secrets to inspect connected Windsor.ai accounts.",
    });
  }

  const forceRefresh = req.query["refresh"] === "1" || req.query["refresh"] === "true";

  try {
    const { accounts: initialAccounts, linkedOk, allOk, linkedError } = await fetchWindsorAccounts(
      apiKey,
      { forceRefresh }
    );
    const accountsMap = new Map<string, WindsorAccount>();
    for (const acc of initialAccounts) {
      accountsMap.set(`${acc.connector}::${acc.id || acc.name}`.toLowerCase(), acc);
    }

    const actionsByConnector: Record<string, { ok: boolean; actions: string[]; note?: string }> = {};
    const probes = await Promise.all(
      WINDSOR_SOCIAL_CONNECTORS.map(async (connector) => {
        try {
          const actionRes = await fetch(
            `https://connectors.windsor.ai/${encodeURIComponent(connector)}/actions?api_key=${encodeURIComponent(apiKey)}`
          );
          const actionJson = await actionRes.json().catch(() => null);
          if (!actionRes.ok) {
            const errMsg =
              typeof actionJson === "object" && actionJson !== null
                ? redactWindsorKey(
                    cleanText(
                      (actionJson as { error?: string; detail?: string; message?: string }).error ||
                        (actionJson as { detail?: string }).detail ||
                        (actionJson as { message?: string }).message ||
                        `HTTP ${actionRes.status}`,
                      160
                    ),
                    apiKey
                  )
                : `HTTP ${actionRes.status}`;
            return [connector, { ok: false, actions: [] as string[], note: errMsg }] as const;
          }
          const rawList = Array.isArray(actionJson)
            ? actionJson
            : Array.isArray((actionJson as { actions?: unknown[] } | null)?.actions)
            ? (actionJson as { actions: unknown[] }).actions
            : Array.isArray((actionJson as { data?: unknown[] } | null)?.data)
            ? (actionJson as { data: unknown[] }).data
            : [];
          const actionNames = rawList
            .map((a) =>
              typeof a === "string"
                ? a
                : typeof a === "object" && a !== null
                ? String((a as { name?: string; action?: string; id?: string }).name || (a as { action?: string }).action || (a as { id?: string }).id || "")
                : ""
            )
            .filter(Boolean)
            .slice(0, 20);
          return [connector, { ok: true, actions: actionNames }] as const;
        } catch (err) {
          return [
            connector,
            {
              ok: false,
              actions: [] as string[],
              note: redactWindsorKey(err instanceof Error ? err.message : "Network error", apiKey),
            },
          ] as const;
        }
      })
    );
    for (const [k, v] of probes) {
      actionsByConnector[k] = { ...v, actions: [...v.actions] };
    }

    const accounts = Array.from(accountsMap.values()).map((acc) => ({
      ...acc,
      enabled: !isWindsorConnectorDisabled(acc.connector),
    }));
    const anyActionsOk = Object.values(actionsByConnector).some((x) => x.ok);

    res.json({
      configured: true,
      connected: linkedOk || allOk || anyActionsOk,
      accounts,
      disabledConnectors: Array.from(disabledWindsorConnectors),
      actionsByConnector,
      linkedError: linkedError || undefined,
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : "Could not reach Windsor.ai API.";
    res.status(502).json({
      configured: true,
      connected: false,
      accounts: [],
      actionsByConnector: {},
      error: redactWindsorKey(rawMsg, apiKey),
    });
  }
});

app.get("/api/windsor/actions/:connector", async (req, res) => {
  const apiKey = process.env["WINDSOR_API_KEY"]?.trim();
  if (!apiKey) {
    return res.status(400).json({ error: "WINDSOR_API_KEY is not configured." });
  }
  const connector = cleanText(req.params.connector, 64).toLowerCase();
  if (!(WINDSOR_SOCIAL_CONNECTORS as readonly string[]).includes(connector)) {
    return res.status(400).json({ error: "Unsupported Windsor connector." });
  }
  const redactKey = (s: string) => (apiKey ? s.split(apiKey).join("[redacted]") : s);
  try {
    const r = await fetch(
      `https://connectors.windsor.ai/${encodeURIComponent(connector)}/actions?api_key=${encodeURIComponent(apiKey)}`
    );
    const json = await r.json().catch(() => null);
    if (!r.ok) {
      return res.status(r.status).json({
        connector,
        error: redactKey(cleanText(JSON.stringify(json), 300)),
      });
    }
    return res.json({ connector, data: json });
  } catch (err) {
    return res.status(502).json({
      connector,
      error: redactKey(err instanceof Error ? err.message : "Network error"),
    });
  }
});

app.post("/api/windsor/connectors/:connector/toggle", (req, res) => {
  if (!isAllowedXOrigin(req.headers.origin)) {
    return res.status(403).json({ error: "Forbidden origin" });
  }
  const connector = cleanText(req.params.connector, 64).toLowerCase();
  if (!(WINDSOR_SOCIAL_CONNECTORS as readonly string[]).includes(connector)) {
    return res.status(400).json({ error: "Unsupported Windsor connector." });
  }
  const body = (req.body || {}) as { enabled?: unknown; disabled?: unknown };
  let nextDisabled: boolean;
  if (typeof body.disabled === "boolean") {
    nextDisabled = body.disabled;
  } else if (typeof body.enabled === "boolean") {
    nextDisabled = !body.enabled;
  } else {
    nextDisabled = !isWindsorConnectorDisabled(connector);
  }
  setWindsorConnectorDisabled(connector, nextDisabled);
  return res.json({
    ok: true,
    connector,
    enabled: !nextDisabled,
    disabledConnectors: Array.from(disabledWindsorConnectors),
  });
});

app.get("/api/windsor/diagnose/:connector", async (req, res) => {
  const apiKey = process.env["WINDSOR_API_KEY"]?.trim();
  if (!apiKey) {
    return res.status(400).json({ error: "WINDSOR_API_KEY is not configured." });
  }
  const connector = cleanText(req.params.connector, 64).toLowerCase();
  if (!(WINDSOR_SOCIAL_CONNECTORS as readonly string[]).includes(connector)) {
    return res.status(400).json({ error: "Unsupported Windsor connector." });
  }
  const fieldsByConnector: Record<string, string> = {
    tiktok_organic: "account_id,account_name,video_id,video_create_datetime",
    youtube: "account_id,account_name,video_id",
    threads: "account_id,account_name",
    instagram: "account_id,account_name",
    facebook_organic: "account_id,account_name",
    linkedin_organic: "account_id,account_name",
    twitter: "account_id,account_name",
  };
  const fields = fieldsByConnector[connector] || "account_id,account_name";
  try {
    const r = await fetch(
      `https://connectors.windsor.ai/${encodeURIComponent(connector)}?api_key=${encodeURIComponent(apiKey)}&fields=${encodeURIComponent(fields)}&date_preset=last_30d`
    );
    const text = await r.text();
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    const obj = parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    const rows = Array.isArray(parsed)
      ? parsed
      : Array.isArray(obj?.data)
      ? (obj?.data as unknown[])
      : null;
    const errorDetail =
      obj && !rows
        ? redactWindsorKey(
            cleanText(
              String(obj.error || obj.detail || obj.message || JSON.stringify(obj)),
              400
            ),
            apiKey
          )
        : !r.ok
        ? redactWindsorKey(cleanText(text, 400), apiKey)
        : undefined;
    return res.json({
      connector,
      disabledInPulsePilot: isWindsorConnectorDisabled(connector),
      httpStatus: r.status,
      ok: r.ok && !errorDetail,
      rowCount: rows ? rows.length : 0,
      error: errorDetail || null,
    });
  } catch (err) {
    return res.status(502).json({
      connector,
      disabledInPulsePilot: isWindsorConnectorDisabled(connector),
      ok: false,
      error: redactWindsorKey(err instanceof Error ? err.message : "Network error", apiKey),
    });
  }
});

// ---------------------------------------------------------------------------
// 5. Social Platform Publishing Endpoint (real Facebook photo + X API calls)
// ---------------------------------------------------------------------------
app.post("/api/social/publish", async (req, res) => {
  const platform = cleanText(req.body?.platform, 32).toLowerCase();
  const caption = cleanText(req.body?.caption, 3000);
  const rawFileId = cleanText(req.body?.fileId, 200);
  const fileId =
    (TELEGRAM_FILE_ID_RE.test(rawFileId) ? rawFileId : undefined) ||
    extractTelegramFileIdFromRelativeUrl(req.body?.mediaUrl);
  const mediaUrl = isSafePublicHttpsUrl(req.body?.mediaUrl);
  const mediaType: "photo" | "video" | undefined =
    req.body?.mediaType === "photo" || req.body?.mediaType === "video"
      ? req.body.mediaType
      : inferMediaTypeFromUrl(mediaUrl);

  if (!platform || !caption) {
    return res.status(400).json({ error: "Platform and caption are required." });
  }

  const result = await publishToPlatform({ platform, caption, fileId, mediaType, mediaUrl });
  if (!result.published && (platform === "facebook" || platform === "x" || platform === "twitter")) {
    return res.json({
      published: false,
      queuedLocally: true,
      note: result.note,
    });
  }
  return res.json({
    published: result.published,
    externalId: result.externalId,
    queuedLocally: !result.published,
    note: result.note,
  });
});

app.post("/api/social/publish-all", async (req, res) => {
  const caption = cleanText(req.body?.caption, 3000);
  const rawFileId = cleanText(req.body?.fileId, 200);
  const fileId =
    (TELEGRAM_FILE_ID_RE.test(rawFileId) ? rawFileId : undefined) ||
    extractTelegramFileIdFromRelativeUrl(req.body?.mediaUrl);
  const mediaUrl = isSafePublicHttpsUrl(req.body?.mediaUrl);
  const mediaType: "photo" | "video" | undefined =
    req.body?.mediaType === "photo" || req.body?.mediaType === "video"
      ? req.body.mediaType
      : inferMediaTypeFromUrl(mediaUrl);
  const platforms = Array.isArray(req.body?.platforms)
    ? req.body.platforms.filter((p: unknown): p is string => typeof p === "string")
    : ["instagram", "tiktok", "youtube", "x", "linkedin", "facebook", "threads"];

  if (!caption) {
    return res.status(400).json({ error: "Caption is required to publish." });
  }

  const results: PublishResult[] = [];
  for (const raw of platforms.slice(0, 7)) {
    results.push(
      await publishToPlatform({ platform: raw, caption, fileId, mediaType, mediaUrl })
    );
  }

  res.json({ ok: true, results });
});

app.get("/api/social/health", async (req, res) => {
  try {
    const forceRefresh = req.query["refresh"] === "1" || req.query["refresh"] === "true";
    const audit = await runSocialHealthAudit({ forceRefresh });
    res.json({ ok: true, ...audit });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Could not run social health check.",
    });
  }
});

app.get("/api/trends/webdev", async (req, res) => {
  const topic = typeof req.query["topic"] === "string" ? req.query["topic"] : "website development";
  try {
    const briefing = await fetchWebDevTrends(topic, false);
    res.json({ ok: true, topic: cleanText(topic, 120), briefing });
  } catch (err) {
    res.status(500).json({
      ok: false,
      error: err instanceof Error ? err.message : "Could not fetch web development trends.",
    });
  }
});

// Unknown API routes return JSON 404
app.use("/api", (req, res) => {
  res.status(404).json({ error: "API route not found." });
});

// Mount Vite middlewares in dev, serve dist/ in production
async function start() {
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.join(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.use((req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  loadTelegramSchedule();

  app.listen(PORT, HOST, () => {
    console.log(`PulsePilot running at http://${HOST}:${PORT}`);
    void bootstrapTelegramSync();
    setTimeout(() => void runDueTelegramJobs(), 5_000);
    setInterval(() => void runDueTelegramJobs(), 15_000);
    setTimeout(() => void runBackgroundHealthMonitor(), 30_000);
    setInterval(() => void runBackgroundHealthMonitor(), 6 * 60 * 60 * 1000);
  });
}

start().catch((err) => {
  console.error("Failed to start PulsePilot server:", err);
  process.exit(1);
});
