const BUCKET = "mr-light-x-telegram-media";
const ACCOUNTS = {
  facebook_organic: "1314292138434129",
  tiktok_organic: "_0009YXq_rAzksJNi8T73KbnfdRqk4K9JRla",
  youtube: "217459",
  threads: "41428920410032626"
};
const json = (value) => JSON.stringify(value);
function headers(env) {
  return { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" };
}
async function pendingTasks(env, chatId) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  try {
    const base = env.SUPABASE_URL.replace(/\/+$/, "");
    const url = base + "/rest/v1/telegram_task_queue?owner_chat_id=eq." + encodeURIComponent(String(chatId)) + "&status=eq.awaiting_approval&select=id,result,created_at&order=created_at.desc&limit=100";
    const r = await fetch(url, { headers: headers(env), cache: "no-store" });
    if (!r.ok) {
      console.error("Pending social approval lookup failed", r.status);
      return null;
    }
    const rows = await r.json();
    return Array.isArray(rows) ? rows : null;
  } catch (error) {
    console.error("Pending social approval lookup unavailable", String(error));
    return null;
  }
}
async function signedUrl(env, path) {
  if (!env.SUPABASE_SERVICE_ROLE_KEY || !path || !/^telegram\/[0-9]+\/[a-f0-9-]+\.(jpg|png|webp|mp4)$/i.test(path)) return null;
  const expires = Math.floor(Date.now() / 1000) + 48 * 60 * 60;
  const message = path + "\n" + expires;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(env.SUPABASE_SERVICE_ROLE_KEY), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
  let binary = "";
  for (const byte of signature) binary += String.fromCharCode(byte);
  const token = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  const base = String(env.MR_LIGHT_MEDIA_BASE_URL || "https://mr-light-x.pages.dev").replace(/\/+$/, "");
  return base + "/media/" + path.split("/").map(encodeURIComponent).join("/") + "?exp=" + expires + "&sig=" + token;
}
async function updateTask(env, chatId, id, status, result) {
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  const r = await fetch(base + "/rest/v1/telegram_task_queue?id=eq." + encodeURIComponent(id) + "&owner_chat_id=eq." + encodeURIComponent(String(chatId)) + "&status=eq.in_progress", {
    method: "PATCH", headers: { ...headers(env), prefer: "return=representation" },
    body: json({ status, result: String(result).slice(0, 6000), updated_at: new Date().toISOString() })
  });
  if (!r.ok) return false;
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) && rows.length === 1;
}
async function fetchWithTimeout(url, options = {}, timeoutMs = 20000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timer);
  }
}
async function callAction(env, connector, account, action, params) {
  const url = new URL("https://connectors.windsor.ai/" + connector + "/actions");
  url.searchParams.set("api_key", env.WINDSOR_API_KEY);
  const response = await fetchWithTimeout(url.toString(), { method: "POST", headers: { "content-type": "application/json" }, body: json({ account, action, params }) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || data.error || data.success === false || data.status === "error") throw new Error(data.error || data.message || ("Provider returned HTTP " + response.status));
  return data.result ?? data.data ?? data;
}
async function instagramAccount(env) {
  if (env.WINDSOR_INSTAGRAM_ACCOUNT_ID) return String(env.WINDSOR_INSTAGRAM_ACCOUNT_ID);
  const url = new URL("https://onboard.windsor.ai/api/common/ds-accounts");
  url.searchParams.set("datasource", "instagram");
  url.searchParams.set("api_key", env.WINDSOR_API_KEY);
  const r = await fetch(url.toString(), { cache: "no-store" });
  const d = await r.json().catch(() => []);
  const rows = Array.isArray(d) ? d : (Array.isArray(d.accounts) ? d.accounts : []);
  const row = rows.find(x => x.account_id || x.id);
  return row ? String(row.account_id || row.id) : null;
}

async function threadsAccount(env) {
  if (env.WINDSOR_THREADS_ACCOUNT_ID) return String(env.WINDSOR_THREADS_ACCOUNT_ID);
  const url = new URL("https://onboard.windsor.ai/api/common/ds-accounts");
  url.searchParams.set("datasource", "threads");
  url.searchParams.set("api_key", env.WINDSOR_API_KEY);
  const r = await fetch(url.toString(), { cache: "no-store" });
  if (!r.ok) return null;
  const d = await r.json().catch(() => []);
  const rows = Array.isArray(d) ? d : (Array.isArray(d.accounts) ? d.accounts : []);
  const row = rows.find(x => x.account_id || x.id);
  return row ? String(row.account_id || row.id) : null;
}
export async function createThreadsTextDraft(env, chatId, text) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.WINDSOR_API_KEY) return "Threads text publishing is not fully configured. Nothing was posted.";
  const body = String(text || "").trim();
  if (!body) return "Send the text you want to publish, for example: Post on Threads: Your write-up.";
  if (body.length > 500) return "Threads text posts have a 500-character limit. Please shorten the draft.";
  const account = await threadsAccount(env);
  if (!account) return "I couldn't find an authorised Threads account in Windsor.ai. Check /connect. Nothing was posted.";
  const pending = await pendingTasks(env, chatId);
  if (pending === null) return "I couldn't check pending approvals. Nothing was created.";
  if (pending.length) return "You already have a pending action. Reply APPROVED or CLEAN before creating another.";
  const draft = { kind: "mr_light_threads_text_v1", platforms: ["threads"], caption: body, account };
  const saved = await fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/telegram_task_queue", {
    method: "POST", headers: { ...headers(env), prefer: "return=representation" },
    body: json({ owner_chat_id: String(chatId), instruction: "Threads text post", task_type: "social", status: "awaiting_approval", result: json(draft) })
  });
  if (!saved.ok) return "I couldn't save the Threads approval. Nothing was published.";
  const rows = await saved.json().catch(() => []);
  if (!rows?.[0]?.id) return "I couldn't save the Threads approval. Nothing was published.";
  return "MR LIGHT X — THREADS TEXT DRAFT READY\n\n" + body + "\n\nReply APPROVED to publish this exact text, or CLEAN to discard it. Nothing has been posted yet.";
}

export async function createSocialDraft(env, chatId, instruction, media, platforms) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY || !env.WINDSOR_API_KEY || !env.GEMINI_API_KEY) {
    if (media?.storagePath) await cleanupMedia(env, media.storagePath);
    return "Social publishing is not fully configured yet. I need secure storage, Gemini and the Windsor publishing connection. Nothing was posted.";
  }
  const pending = await pendingTasks(env, chatId);
  if (pending === null) return "I couldn't check pending approvals. Nothing was created.";
  if (pending.length) {
    if (media?.storagePath) await cleanupMedia(env, media.storagePath);
    return "You already have a pending action. Reply APPROVED to publish the newest draft, or CLEAN to cancel all pending drafts before creating another.";
  }
  const isVideo = String(media?.mimeType || "").startsWith("video/");
  const allowed = [];
  const blocked = [];
  for (const platform of platforms) {
    if (platform === "tiktok") blocked.push("TikTok is connected for analytics only. TikTok is not an enabled publishing destination in this workflow.");
    else if (platform === "youtube" && !isVideo) blocked.push("YouTube: the available channel integration uploads videos, not standalone picture or Community posts.");
    else if (platform === "youtube" && isVideo) allowed.push(platform);
    else if (platform === "threads") {
      if (isVideo) blocked.push("Threads video requires the official Threads API connection; Windsor.ai does not expose a video publishing action.");
      else if (!(await threadsAccount(env))) blocked.push("Threads: no authorised Threads account was found in Windsor.ai.");
      else allowed.push(platform);
    }
    else if (platform === "instagram") {
      blocked.push("Instagram publishing is disabled at the account owner's instruction. No Instagram draft or upload will be created.");
    }
    else if (platform === "facebook") allowed.push(platform);
    else blocked.push(String(platform) + ": publishing is not implemented in this workflow.");
  }
  if (!allowed.length) {
    if (media?.storagePath) await cleanupMedia(env, media.storagePath);
    return "I received your " + (isVideo ? "video" : "picture") + ", but none of the requested platforms is ready for this media yet.\n\n" + blocked.join("\n") + "\n\nNothing was published.";
  }
  const mediaUrl = await signedUrl(env, media.storagePath);
  if (!mediaUrl) {
    await cleanupMedia(env, media.storagePath);
    return "I couldn't create a secure media link. Nothing was published.";
  }
  const captionPrompt = "Write platform-ready social media copy for this request: " + instruction + ". Platforms: " + allowed.join(", ") + ". The attached media is a " + (isVideo ? "video" : "photo") + ". Do not invent facts, prices, claims, links or guarantees. Return strict JSON with keys title (short video title), caption (main caption), description (YouTube description), tags (array of up to 8 relevant tags). Keep captions concise and natural.";
  let copy = { title: "SmartWebDev", caption: instruction || "Discover SmartWebDev.", description: instruction || "Discover SmartWebDev.", tags: ["SmartWebDev", "WebDevelopment"] };
  try {
    const parts = [{ text: captionPrompt }];
    if (media.imagePart) parts.push(media.imagePart);
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" + encodeURIComponent(env.GEMINI_API_KEY), {
      method: "POST", headers: { "content-type": "application/json" },
      body: json({ contents: [{ role: "user", parts }], generationConfig: { temperature: 0.35, responseMimeType: "application/json", maxOutputTokens: 600 } })
    });
    const d = await r.json().catch(() => ({}));
    const raw = (d.candidates?.[0]?.content?.parts || []).map(x => x.text || "").join("");
    if (r.ok && raw) copy = { ...copy, ...JSON.parse(raw) };
  } catch (e) { console.error("Social caption generation failed", String(e)); }
  const draft = { kind: "mr_light_social_v1", platforms: allowed, mediaPath: media.storagePath, mediaType: media.mimeType, caption: String(copy.caption || "").slice(0, 2200), title: String(copy.title || "SmartWebDev").slice(0, 100), description: String(copy.description || copy.caption || "").slice(0, 5000), tags: Array.isArray(copy.tags) ? copy.tags.slice(0, 8) : [], blocked };
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  let saved;
  try {
    saved = await fetch(base + "/rest/v1/telegram_task_queue", {
      method: "POST", headers: { ...headers(env), prefer: "return=representation" },
      body: json({ owner_chat_id: String(chatId), instruction: "Social upload: " + allowed.join(", "), task_type: "social", status: "awaiting_approval", result: json(draft) })
    });
  } catch (error) {
    console.error("Social approval save could not be confirmed", String(error));
    return "I couldn't confirm whether the approval draft was saved because the database connection was interrupted. Nothing was published. Please check /status and your pending approvals before sending the video again.";
  }
  if (!saved.ok) {
    await cleanupMedia(env, media.storagePath);
    return "I prepared the social post but couldn't save its approval. Nothing was published.";
  }
  const rows = await saved.json().catch(() => []);
  if (!rows?.[0]?.id) {
    await cleanupMedia(env, media.storagePath);
    return "I couldn't save the approval request. Nothing was published.";
  }
  return "MR LIGHT X — SOCIAL POST READY FOR APPROVAL\n\nPlatforms: " + allowed.join(", ") + "\nMedia: " + (isVideo ? "Video" : "Photo") + "\n\nCaption:\n" + draft.caption + (isVideo && allowed.includes("youtube") ? "\n\nYouTube title: " + draft.title + "\nVisibility: Private by default" : "") + (blocked.length ? "\n\nNot included:\n" + blocked.join("\n") : "") + "\n\nReply APPROVED to publish to the listed platforms, or CLEAN to discard all pending drafts. No platform has been changed yet.";
}
async function cleanupMedia(env, path) {
  if (!path) return;
  try {
    await fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/storage/v1/object/" + BUCKET, {
      method: "DELETE", headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" }, body: json({ prefixes: [path] })
    });
  } catch (e) { console.error("Social media cleanup failed", String(e)); }
}
async function claimTask(env, chatId, id) {
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  const r = await fetch(base + "/rest/v1/telegram_task_queue?id=eq." + encodeURIComponent(id) + "&owner_chat_id=eq." + encodeURIComponent(String(chatId)) + "&status=eq.awaiting_approval", {
    method: "PATCH", headers: { ...headers(env), prefer: "return=representation" }, body: json({ status: "in_progress", updated_at: new Date().toISOString() })
  });
  if (!r.ok) return null;
  const rows = await r.json().catch(() => []);
  return rows?.[0] || null;
}
export async function approveLatestSocialDraft(env, chatId) {
  const pending = await pendingTasks(env, chatId);
  if (!pending?.length) return null;
  let draft;
  try { draft = JSON.parse(pending[0].result); } catch { return null; }
  if (!["mr_light_social_v1", "mr_light_threads_text_v1"].includes(draft?.kind)) return null;
  const task = await claimTask(env, chatId, pending[0].id);
  if (!task) return "This social approval is already processing or is no longer pending. I won't send it twice.";
  const isTextOnly = draft.kind === "mr_light_threads_text_v1";
  const mediaUrl = isTextOnly ? null : await signedUrl(env, draft.mediaPath);
  if (!isTextOnly && !mediaUrl) {
    await updateTask(env, chatId, task.id, "failed", "No social action sent: media URL could not be prepared.");
    return "I couldn't prepare the media link. Nothing was posted; this approval is marked failed.";
  }
  const isVideo = String(draft.mediaType || "").startsWith("video/");
  const requestedPlatforms = Array.isArray(draft.platforms) ? draft.platforms : [];
  const outcomes = requestedPlatforms.includes("instagram")
    ? ["instagram: BLOCKED — Instagram publishing is disabled at the account owner's instruction."]
    : [];
  for (const platform of requestedPlatforms.filter(item => item !== "instagram")) {
    try {
      let result;
      if (platform === "instagram") {
        const account = await instagramAccount(env);
        if (!account) throw new Error("Instagram account is not connected.");
        result = await callAction(env, "instagram", account, isVideo ? "create_video_post" : "create_image_post", isVideo
          ? { video_url: mediaUrl, caption: draft.caption, share_to_feed: true }
          : { image_url: mediaUrl, caption: draft.caption });
      } else if (platform === "tiktok") {
        throw new Error("TikTok publishing is disabled in this workflow. The connection is used for analytics only.");
      } else if (platform === "youtube") {
        if (!isVideo) throw new Error("YouTube's connected upload action accepts videos, not standalone pictures.");
        result = await callAction(env, "youtube", String(env.WINDSOR_YOUTUBE_ACCOUNT_ID || ACCOUNTS.youtube), "upload_video", { video_url: mediaUrl, title: draft.title, description: draft.description, tags: draft.tags, made_for_kids: false, privacy_status: "private" });
      } else if (platform === "threads") {
        const account = draft.account || await threadsAccount(env);
        if (!account) throw new Error("No authorised Threads account was found.");
        if (isVideo) throw new Error("Threads video requires the official Threads API connection; the Windsor connector does not expose video publishing.");
        result = isTextOnly
          ? await callAction(env, "threads", account, "create_text_post", { text: draft.caption })
          : await callAction(env, "threads", account, "create_image_post", { image_url: mediaUrl, text: draft.caption });
      } else if (platform === "facebook") {
        const action = isVideo ? "create_video_post" : "create_photo_post";
        const params = isVideo ? { video_url: mediaUrl, title: draft.title, description: draft.caption } : { image_url: mediaUrl, caption: draft.caption };
        result = await callAction(env, "facebook_organic", String(env.WINDSOR_FACEBOOK_ACCOUNT_ID || ACCOUNTS.facebook_organic), action, params);
      }
      outcomes.push(platform + ": published/accepted by provider" + (result ? " — " + (typeof result === "string" ? result : JSON.stringify(result).slice(0, 400)) : ""));
    } catch (e) {
      outcomes.push(platform + ": FAILED — " + String(e.message || e));
    }
  }
  const success = outcomes.some(x => x.includes("published/accepted"));
  const status = success ? (outcomes.every(x => x.includes("published/accepted")) ? "completed" : "partial") : "failed";
  await updateTask(env, chatId, task.id, status, json({ outcomes }));
  if (draft.mediaPath) await cleanupMedia(env, draft.mediaPath);
  return "SOCIAL UPLOAD RESULTS\n\n" + outcomes.join("\n\n") + (draft.blocked?.length ? "\n\nNot supported/not connected:\n" + draft.blocked.join("\n") : "") + "\n\nI have reported each platform separately. A provider acceptance does not guarantee the platform has finished processing the media.";
}


export async function cancelLatestSocialDraft(env, chatId) {
  const pending = await pendingTasks(env, chatId);
  if (pending === null) return "I couldn't check pending social approvals. Nothing was cancelled.";
  if (!pending.length) return null;
  const item = pending.find(row => {
    try { return ["mr_light_social_v1", "mr_light_threads_text_v1"].includes(JSON.parse(row.result || "{}")?.kind); }
    catch { return false; }
  });
  if (!item) return null;
  const draft = JSON.parse(item.result || "{}");
  const task = await claimTask(env, chatId, item.id);
  if (!task) return "That social draft is already processing or is no longer pending.";
  const saved = await updateTask(env, chatId, task.id, "cancelled", json({ cancelled: true, message: "Cancelled by the account owner before publishing." }));
  if (!saved) return "I couldn't finish cancelling that social draft. Please check its status before trying again.";
  await cleanupMedia(env, draft.mediaPath);
  return "Social draft cancelled. Its stored media was cleaned up where possible. Nothing was published.";
}

export async function cancelAllPendingSocialDrafts(env, chatId) {
  const pending = await pendingTasks(env, chatId);
  if (pending === null) return "I couldn't check pending social approvals, so I did not cancel them.";
  const socialItems = pending.filter(row => {
    try { return ["mr_light_social_v1", "mr_light_threads_text_v1"].includes(JSON.parse(row.result || "{}")?.kind); }
    catch { return false; }
  });
  if (!socialItems.length) return "No multi-platform social drafts were pending.";
  let cancelled = 0;
  let failed = 0;
  for (const item of socialItems) {
    let draft = {};
    try { draft = JSON.parse(item.result || "{}"); } catch {}
    const task = await claimTask(env, chatId, item.id);
    if (!task) { failed++; continue; }
    const saved = await updateTask(env, chatId, task.id, "cancelled", json({ cancelled: true, message: "Cancelled by the account owner before publishing." }));
    if (!saved) { failed++; continue; }
    cancelled++;
    await cleanupMedia(env, draft.mediaPath);
  }
  return "Multi-platform cleanup: cancelled " + cancelled + " draft" + (cancelled === 1 ? "" : "s") + "." + (failed ? " " + failed + " could not be cancelled; check their status." : "") + " Nothing was published.";
}
