const PAGE_ACCOUNT_ID = "1314292138434129";

function dbHeaders(env) {
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  return { apikey: key, authorization: "Bearer " + key, "content-type": "application/json" };
}

async function getPageAccount(env) {
  if (!env.WINDSOR_API_KEY) return { configured: false, connected: false };
  try {
    const url = new URL("https://onboard.windsor.ai/api/common/ds-accounts");
    url.searchParams.set("datasource", "facebook_organic");
    url.searchParams.set("api_key", env.WINDSOR_API_KEY);
    const response = await fetch(url.toString(), { cache: "no-store" });
    const data = await response.json().catch(() => []);
    if (!response.ok) return { configured: true, connected: false, error: "Windsor.ai could not verify the Facebook Page." };
    const accounts = Array.isArray(data) ? data : (Array.isArray(data.accounts) ? data.accounts : []);
    const wanted = String(env.WINDSOR_FACEBOOK_ACCOUNT_ID || PAGE_ACCOUNT_ID);
    const page = accounts.find(item =>
      String(item.account_id || item.id || "") === wanted ||
      String(item.account_name || item.name || "").trim().toLowerCase() === "smartwebdev"
    );
    return page
      ? { configured: true, connected: true, pageName: page.account_name || page.name || "SmartWebDev", accountId: String(page.account_id || page.id || wanted) }
      : { configured: true, connected: false, error: "SmartWebDev is not available to this Windsor.ai API key." };
  } catch (error) {
    console.error("Windsor Page verification failed", String(error));
    return { configured: true, connected: false, error: "Windsor.ai status could not be checked." };
  }
}

export async function facebookStatus(env) {
  const page = await getPageAccount(env);
  if (!page.configured) return "Windsor API: not configured. Add WINDSOR_API_KEY as a Cloudflare Pages Production secret.\nSmartWebDev Facebook Page: connected to ChatGPT's Windsor.ai connector, but not yet verified for Mr Light X.";
  return "Windsor API: configured\nSmartWebDev Facebook Page: " + (page.connected ? "connected" : "not verified") + (page.error ? "\n" + page.error : "");
}

export async function listScheduledFacebookPosts(env) {
  if (!env.WINDSOR_API_KEY) return "Facebook scheduled-post access is not configured. Add WINDSOR_API_KEY in Cloudflare Pages Production secrets.";
  const page = await getPageAccount(env);
  if (!page.connected) return page.error || "The SmartWebDev Page could not be verified in Windsor.ai.";
  const url = new URL("https://connectors.windsor.ai/facebook_organic/actions");
  url.searchParams.set("api_key", env.WINDSOR_API_KEY);
  try {
    const response = await fetch(url.toString(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        account: String(env.WINDSOR_FACEBOOK_ACCOUNT_ID || PAGE_ACCOUNT_ID),
        action: "list_scheduled_posts",
        params: { limit: 10 }
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error) {
      console.error("Windsor scheduled-post lookup failed", response.status, data.error || "Unknown error");
      return "I couldn't retrieve scheduled Facebook posts from Windsor.ai. Please try again later.";
    }
    let result = data.result ?? data.data ?? "No scheduled-post details were returned.";
    if (typeof result === "string") {
      try { result = JSON.parse(result); } catch { return "Facebook scheduled posts:\n" + result.slice(0, 3000); }
    }
    const posts = Array.isArray(result) ? result : (Array.isArray(result.posts) ? result.posts : null);
    if (posts) {
      if (!posts.length) return "There are no scheduled posts on the SmartWebDev Facebook Page.";
      return "Scheduled Facebook posts (up to 10):\n\n" + posts.map((post, index) =>
        (index + 1) + ". " + String(post.message || post.text || "(No message text)") +
        "\nScheduled: " + String(post.scheduled_publish_time || post.scheduled_time || "Time not provided") +
        (post.post_id ? "\nPost ID: " + String(post.post_id) : "")
      ).join("\n\n").slice(0, 3500);
    }
    return "Facebook scheduled posts:\n" + JSON.stringify(result).slice(0, 3000);
  } catch (error) {
    console.error("Windsor scheduled-post request failed", String(error));
    return "I couldn't reach Windsor.ai to retrieve scheduled Facebook posts.";
  }
}


const MEDIA_BUCKET = "mr-light-x-telegram-media";

export async function deleteStoredMedia(env, path) {
  if (!path || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  try {
    const response = await fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/storage/v1/object/" + MEDIA_BUCKET, {
      method: "DELETE",
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" },
      body: JSON.stringify({ prefixes: [path] })
    });
    if (!response.ok) console.error("Facebook media cleanup failed", response.status);
  } catch (error) { console.error("Facebook media cleanup unavailable", String(error)); }
}

async function signedMediaUrl(env, path) {
  const encodedPath = path.split("/").map(encodeURIComponent).join("/");
  const response = await fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/storage/v1/object/sign/" + MEDIA_BUCKET + "/" + encodedPath, {
    method: "POST",
    headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY, "content-type": "application/json" },
    body: JSON.stringify({ expiresIn: 3600 })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !(data.signedURL || data.signedUrl)) {
    console.error("Facebook media signed URL creation failed", response.status);
    return null;
  }
  const signed = data.signedURL || data.signedUrl;
  return signed.startsWith("http") ? signed : env.SUPABASE_URL.replace(/\/+$/, "") + "/storage/v1" + (signed.startsWith("/") ? signed : "/" + signed);
}

export async function createFacebookDraft(env, chatId, instruction, media = null) {
  const pendingDrafts = await getLatestPendingDrafts(env, chatId);
  if (pendingDrafts === null) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return "I couldn't check existing approvals. Nothing was created.";
  }
  if (pendingDrafts.length) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return "You already have " + pendingDrafts.length + " pending Facebook draft" + (pendingDrafts.length === 1 ? "" : "s") + ". I have not created another. Reply APPROVED to publish the newest draft, or CLEAN to cancel all pending drafts.";
  }

  if (!env.GEMINI_API_KEY) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return "Gemini is not configured in Cloudflare, so I couldn't prepare a Facebook draft.";
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return "Facebook drafts need the Mr Light X database service configuration.";
  }
  let caption = "";
  try {
    const parts = [{
      text: (instruction + (media?.mimeType.startsWith("video/") ? "\nThe attached MP4 video will accompany this post. Do not invent visual details that are not provided by the user." : "")).slice(0, 5000)
    }];
    if (media?.imagePart) parts.push(media.imagePart);
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" + encodeURIComponent(env.GEMINI_API_KEY), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: "You are Mr Light X. Write one professional Facebook Page caption for SmartWebDev based on the user's instruction and attached picture if provided. Return only the final caption. Do not add an introduction, quotation marks, labels, or explanation. Do not invent prices, guarantees, discounts, or facts." }] },
        contents: [{ role: "user", parts }],
        generationConfig: { temperature: 0.6, maxOutputTokens: 800 }
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
      return "Gemini could not prepare the Facebook draft. Please try again.";
    }
    caption = (data.candidates?.[0]?.content?.parts || []).map(part => part.text || "").join("\n").trim();
  } catch (error) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    console.error("Facebook caption generation failed", String(error));
    return "I couldn't reach Gemini to prepare the Facebook draft.";
  }
  if (!caption) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return "Gemini returned an empty Facebook draft. Please try again.";
  }

  const page = await getPageAccount(env);
  if (!page.connected) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return "Facebook draft prepared, but not published:\n\n" + caption + "\n\n" +
      (page.configured ? page.error : "Mr Light X still needs the WINDSOR_API_KEY Cloudflare Production secret. Do not send the key in Telegram.");
  }

  const storedResult = media?.storagePath
    ? JSON.stringify({ caption, mediaPath: media.storagePath, mediaType: media.mimeType, fileName: media.fileName || "" })
    : caption.slice(0, 6000);
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  try {
    const response = await fetch(base + "/rest/v1/telegram_task_queue", {
      method: "POST",
      headers: { ...dbHeaders(env), prefer: "return=representation" },
      body: JSON.stringify({
        owner_chat_id: String(chatId),
        instruction: instruction.slice(0, 6000),
        task_type: "social",
        status: "awaiting_approval",
        result: storedResult
      })
    });
    if (!response.ok) {
      if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
      console.error("Facebook approval request save failed", response.status);
      return "I prepared this Facebook draft, but couldn't save its approval request. Nothing was published.\n\n" + caption;
    }
    const rows = await response.json();
    const task = rows && rows[0];
    if (!task?.id) {
      if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
      return "I prepared the Facebook draft, but no approval ID was returned. Nothing was published.\n\n" + caption;
    }
    return "FACEBOOK POST — AWAITING YOUR APPROVAL\n\n" + caption +
      (media ? "\n\nAttached media: " + (media.mimeType.startsWith("video/") ? "MP4 video" : "Photo") : "") +
      "\n\nPage: SmartWebDev\nReply APPROVED to publish the newest pending draft, or CLEAN to cancel all pending drafts.";
  } catch (error) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    console.error("Facebook approval request unavailable", String(error));
    return "I prepared the Facebook draft, but couldn't save the approval request. Nothing was published.\n\n" + caption;
  }
}


async function getLatestPendingDrafts(env, chatId) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  const url = base + "/rest/v1/telegram_task_queue?owner_chat_id=eq." + encodeURIComponent(String(chatId)) +
    "&status=eq.awaiting_approval&select=id,result,created_at&order=created_at.desc&limit=10";
  try {
    const response = await fetch(url, { headers: dbHeaders(env), cache: "no-store" });
    if (!response.ok) return null;
    const rows = await response.json();
    return Array.isArray(rows) ? rows : null;
  } catch (error) {
    console.error("Latest Facebook draft lookup failed", String(error));
    return null;
  }
}

export async function approveLatestFacebookDraft(env, chatId) {
  const pending = await getLatestPendingDrafts(env, chatId);
  if (pending === null) return "I couldn't check your pending approval right now. Nothing was published.";
  if (pending.length === 0) return "There is no pending Facebook action to approve.";
  // A plain APPROVED always approves only the newest pending draft. Older drafts remain untouched.
  return await approveFacebookDraft(env, chatId, String(pending[0].id));
}

export async function cancelLatestFacebookDraft(env, chatId) {
  const pending = await getLatestPendingDrafts(env, chatId);
  if (pending === null) return "I couldn't check your pending approval right now.";
  if (pending.length === 0) return "There is no pending Facebook action to cancel.";
  return await cancelFacebookDraft(env, chatId, String(pending[0].id));
}

export async function cancelAllPendingFacebookDrafts(env, chatId) {
  const pending = await getLatestPendingDrafts(env, chatId);
  if (pending === null) return "I couldn't check pending approvals, so nothing was cancelled.";
  if (!pending.length) return "There are no pending social drafts to clean up.";
  let cancelled = 0;
  for (const item of pending) {
    const result = await cancelFacebookDraft(env, chatId, String(item.id));
    if (result.startsWith("Facebook draft cancelled.")) cancelled++;
  }
  return cancelled
    ? "Cleanup complete. Cancelled " + cancelled + " pending Facebook draft" + (cancelled === 1 ? "" : "s") + ". Nothing was published."
    : "I couldn't cancel the pending drafts. Nothing was published; please try CLEAN again.";
}

async function getPendingDraft(env, chatId, taskId) {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  const url = base + "/rest/v1/telegram_task_queue?id=eq." + encodeURIComponent(taskId) +
    "&owner_chat_id=eq." + encodeURIComponent(String(chatId)) +
    "&status=eq.awaiting_approval&select=id,result&limit=1";
  try {
    const response = await fetch(url, { headers: dbHeaders(env), cache: "no-store" });
    if (!response.ok) return null;
    const rows = await response.json();
    return rows && rows[0] ? rows[0] : null;
  } catch (error) {
    console.error("Facebook draft lookup failed", String(error));
    return null;
  }
}

async function updateDraft(env, taskId, chatId, status, result) {
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  const url = base + "/rest/v1/telegram_task_queue?id=eq." + encodeURIComponent(taskId) +
    "&owner_chat_id=eq." + encodeURIComponent(String(chatId)) + "&status=eq.in_progress";
  const body = JSON.stringify({ status, result: String(result || "").slice(0, 6000), updated_at: new Date().toISOString() });
  // Retry only the database write; never repeat the external Facebook action.
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, {
        method: "PATCH",
        headers: { ...dbHeaders(env), prefer: "return=representation" },
        body
      });
      if (response.ok) {
        const rows = await response.json().catch(() => []);
        if (Array.isArray(rows) && rows.length === 1) return true;
        // The write may have succeeded even if its response was lost.
        const verify = await fetch(base + "/rest/v1/telegram_task_queue?id=eq." + encodeURIComponent(taskId) +
          "&owner_chat_id=eq." + encodeURIComponent(String(chatId)) + "&select=status&limit=1",
          { headers: dbHeaders(env), cache: "no-store" });
        const current = verify.ok ? await verify.json().catch(() => []) : [];
        if (current?.[0]?.status === status) return true;
      } else {
        console.error("Facebook draft status update returned", response.status, "attempt", attempt);
      }
    } catch (error) {
      console.error("Facebook draft update failed on attempt", attempt, String(error));
    }
  }
  return false;
}

async function claimFacebookDraft(env, chatId, taskId) {
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  try {
    const response = await fetch(base + "/rest/v1/telegram_task_queue?id=eq." + encodeURIComponent(taskId) +
      "&owner_chat_id=eq." + encodeURIComponent(String(chatId)) + "&status=eq.awaiting_approval", {
      method: "PATCH",
      headers: { ...dbHeaders(env), prefer: "return=representation" },
      body: JSON.stringify({ status: "in_progress", updated_at: new Date().toISOString() })
    });
    if (!response.ok) return null;
    const rows = await response.json().catch(() => []);
    return Array.isArray(rows) && rows.length === 1 ? rows[0] : null;
  } catch (error) {
    console.error("Facebook approval claim failed", String(error));
    return null;
  }
}



export async function createFacebookActionDraft(env, chatId, action, params = {}, media = null) {
  const pendingDrafts = await getLatestPendingDrafts(env, chatId);
  if (pendingDrafts === null) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return "I couldn't check existing approvals. Nothing was created.";
  }
  if (pendingDrafts.length) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return "You already have " + pendingDrafts.length + " pending Facebook draft" + (pendingDrafts.length === 1 ? "" : "s") + ". I have not created another. Reply APPROVED to publish the newest draft, or CLEAN to cancel all pending drafts.";
  }

  const allowed = new Set(["create_post", "create_photo_post", "create_video_post", "create_reel", "create_photo_story", "create_video_story", "create_multi_photo_post", "send_message"]);
  if (!allowed.has(action)) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return "That Facebook action is not enabled in Mr Light X.";
  }
  if (action === "send_message" && (!String(params.recipient_id || "").trim() || !String(params.message || "").trim())) return "Use /fb-message RECIPIENT_ID your reply text.";
  if (action === "create_multi_photo_post" && (!Array.isArray(params.photos) || params.photos.length < 2 || params.photos.some(p => !/^https:\/\//i.test(String(p.image_url || ""))))) return "A multi-photo post needs at least two publicly accessible image URLs. Use /fb-multi URL1 URL2 optional caption.";
  if (["create_reel", "create_video_post", "create_video_story"].includes(action) && (!media || !String(media.mimeType).startsWith("video/"))) return "This Facebook action requires an attached MP4 video.";
  if (["create_photo_post", "create_photo_story"].includes(action) && (!media || !String(media.mimeType).startsWith("image/"))) return "This Facebook action requires an attached photo.";
  if (action === "create_post" && !String(params.message || params.link || "").trim()) return "A Facebook text post needs a message or link.";
  const page = await getPageAccount(env);
  if (!page.connected) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return page.error || "The SmartWebDev Page could not be verified.";
  }
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    return "Secure approval storage is not configured.";
  }
  const payload = JSON.stringify({ action, params, mediaPath: media?.storagePath || null, mediaType: media?.mimeType || null });
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  try {
    const response = await fetch(base + "/rest/v1/telegram_task_queue", {
      method: "POST",
      headers: { ...dbHeaders(env), prefer: "return=representation" },
      body: JSON.stringify({ owner_chat_id: String(chatId), instruction: "Facebook action: " + action, task_type: "social", status: "awaiting_approval", result: payload })
    });
    if (!response.ok) {
      if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
      return "I couldn't save this Facebook action for approval. Nothing was changed.";
    }
    const rows = await response.json();
    const task = rows && rows[0];
    if (!task?.id) {
      if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
      return "I couldn't create an approval ID. Nothing was changed.";
    }
    let summary = "Action: " + action.replaceAll("_", " ");
    if (action === "send_message") summary += "\nRecipient: " + params.recipient_id + "\nMessage: " + params.message;
    else if (action === "create_multi_photo_post") summary += "\nImages: " + params.photos.length + "\nCaption: " + (params.message || "(no caption)");
    else if (action === "create_reel") summary += "\nDescription: " + (params.description || "(none)");
    else if (params.scheduled_publish_time) summary += "\nScheduled for: " + params.scheduled_publish_time;
    else if (params.caption || params.description || params.message) summary += "\nText: " + (params.caption || params.description || params.message);
    if (media) summary += "\nAttached media: " + (media.mimeType.startsWith("video/") ? "MP4 video" : "Photo");
    return "FACEBOOK ACTION — AWAITING YOUR APPROVAL\n\n" + summary + "\n\nReply APPROVED to publish the newest pending draft, or CLEAN to cancel all pending drafts.";
  } catch (error) {
    if (media?.storagePath) await deleteStoredMedia(env, media.storagePath);
    console.error("Facebook action draft failed", String(error));
    return "I couldn't save this Facebook action. Nothing was changed.";
  }
}

export async function findRecentFacebookPhoto(env) {
  if (!env.WINDSOR_API_KEY) return { error: "Facebook post lookup is not configured in Mr Light X." };
  const accountId = String(env.WINDSOR_FACEBOOK_ACCOUNT_ID || PAGE_ACCOUNT_ID);
  const url = new URL("https://connectors.windsor.ai/facebook_organic");
  url.searchParams.set("api_key", env.WINDSOR_API_KEY);
  url.searchParams.set("fields", "account_id,post_id,post_message,post_created_time,full_picture,permalink_url");
  url.searchParams.set("date_preset", "last_30dT");
  url.searchParams.set("select_accounts", accountId);
  try {
    const response = await fetch(url.toString(), { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.error) {
      console.error("Recent Facebook photo lookup failed", response.status, payload.error || "Unknown error");
      return { error: "I couldn't retrieve recent SmartWebDev Facebook posts. Please try again later." };
    }
    const rows = Array.isArray(payload.data) ? payload.data : (Array.isArray(payload) ? payload : []);
    const photos = rows.filter(post => { const idParts = String(post.post_id || "").split("_"); const picture = String(post.full_picture || ""); return idParts.length === 2 && idParts.every(part => part.length > 0 && [...part].every(ch => ch >= "0" && ch <= "9")) && (picture.startsWith("https://") || picture.startsWith("http://")); })
      .sort((a, b) => Date.parse(b.post_created_time || 0) - Date.parse(a.post_created_time || 0));
    if (!photos.length) return { error: "I couldn't find a recent photo post on SmartWebDev from the last 30 days." };
    return { post: photos[0] };
  } catch (error) {
    console.error("Recent Facebook photo lookup unavailable", String(error));
    return { error: "I couldn't check recent Facebook photos right now." };
  }
}
export async function findFacebookPosts(env, options = {}) {
  if (!env.WINDSOR_API_KEY) return { error: "Facebook post lookup is not configured in Mr Light X." };
  const accountId = String(env.WINDSOR_FACEBOOK_ACCOUNT_ID || PAGE_ACCOUNT_ID);
  const url = new URL("https://connectors.windsor.ai/facebook_organic");
  url.searchParams.set("api_key", env.WINDSOR_API_KEY);
  url.searchParams.set("fields", "account_id,post_id,post_message,post_created_time,full_picture,permalink_url");
  if (options.dateFrom || options.dateTo) {
    if (options.dateFrom) url.searchParams.set("date_from", options.dateFrom);
    if (options.dateTo) url.searchParams.set("date_to", options.dateTo);
  } else {
    // Search a wider window so "latest post" is less likely to miss an older,
    // still-current Page post when the Page has been quiet.
    url.searchParams.set("date_preset", "last_90dT");
  }
  if (options.dateTo) url.searchParams.set("date_to", options.dateTo);
  url.searchParams.set("select_accounts", accountId);
  try {
    const response = await fetch(url.toString(), { cache: "no-store" });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || payload.error) {
      console.error("Facebook post lookup failed", response.status, payload.error || "Unknown error");
      return { error: "I couldn't retrieve SmartWebDev Facebook posts right now. Please try again later." };
    }
    let posts = Array.isArray(payload.data) ? payload.data : (Array.isArray(payload) ? payload : []);
    posts = posts.filter(post => {
      const id = String(post.post_id || "");
      const parts = id.split("_");
      return parts.length === 2 && parts.every(part => /^\d+$/.test(part));
    }).sort((a,b) => {
      const aTime = Date.parse(a.post_created_time || "");
      const bTime = Date.parse(b.post_created_time || "");
      return (Number.isFinite(bTime) ? bTime : 0) - (Number.isFinite(aTime) ? aTime : 0);
    });
    if (options.date) posts = posts.filter(post => String(post.post_created_time || "").slice(0,10) === options.date);
    return { posts: posts.slice(0, Math.max(1, Math.min(Number(options.limit) || 10, 20))) };
  } catch (error) {
    console.error("Facebook post lookup unavailable", String(error));
    return { error: "I couldn't check SmartWebDev Facebook posts right now." };
  }
}

export async function createFacebookManagementDraft(env, chatId, operation, postId, message = "", details = null) {
  const pendingDrafts = await getLatestPendingDrafts(env, chatId);
  if (pendingDrafts === null) {
    return "I couldn't check existing approvals. Nothing was created.";
  }
  if (pendingDrafts.length) {
    return "A Facebook action is already waiting for approval. Choose its exact ID:\n" + pendingDrafts.map(item => "• " + item.id).join("\n") + "\nApprove with /approve ID or cancel with /cancel ID. I have not created another draft.";
  }

  if (!["delete_post", "update_post"].includes(operation)) return "That Facebook management action is not supported.";
  if (!/^\d+_\d+$/.test(String(postId || ""))) return "I need the Facebook post ID in PAGE_ID_POST_ID format. Use /fb-delete PAGE_ID_POST_ID.";
  if (operation === "update_post" && !String(message || "").trim()) return "Please include the complete replacement caption. Example: /fb-edit PAGE_ID_POST_ID Your corrected caption.";
  const page = await getPageAccount(env);
  const base = env.SUPABASE_URL.replace(new RegExp("/+$"), "");
  const payload = JSON.stringify({ operation, postId: String(postId), message: String(message || "").trim() });
  try {
    const response = await fetch(base + "/rest/v1/telegram_task_queue", {
      method: "POST",
      headers: { ...dbHeaders(env), prefer: "return=representation" },
      body: JSON.stringify({ owner_chat_id: String(chatId), instruction: operation + " " + postId, task_type: "social", status: "awaiting_approval", result: payload })
    });
    if (!response.ok) return "I couldn't save this Facebook change for approval. Nothing was changed.";
    const rows = await response.json();
    const task = rows && rows[0];
    if (!task?.id) return "I couldn't create an approval ID. Nothing was changed.";
    const summary = operation === "delete_post"
      ? "Permanently delete Facebook post " + postId +
        (details ? "\nPhoto post: " + String(details.message || "(No caption)") +
          "\nPublished: " + String(details.createdAt || "Date unavailable") +
          (details.permalink ? "\nPost: " + String(details.permalink) : "") : "")
      : "Replace the caption on Facebook post " + postId + " with:\n\n" + String(message).trim();
    return "FACEBOOK CHANGE — AWAITING YOUR APPROVAL\n\n" + summary + "\n\nReply APPROVED to confirm.\nReply CANCEL to discard.";
  } catch (error) {
    console.error("Facebook management draft failed", String(error));
    return "I couldn't save this Facebook change for approval. Nothing was changed.";
  }
}

export async function approveFacebookDraft(env, chatId, taskId) {
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) return "Use /approve followed by the full approval ID shown in the draft preview.";
  if (!env.WINDSOR_API_KEY) return "Facebook publishing is not configured in Mr Light X. Add WINDSOR_API_KEY as a Cloudflare Pages Production secret. Never send the key in Telegram.";
  const page = await getPageAccount(env);
  if (!page.connected) return page.error || "The SmartWebDev Page could not be verified in Windsor.ai.";
  const pending = await getPendingDraft(env, chatId, taskId);
  if (!pending?.result) return "I couldn't find an active Facebook draft with that ID. It may already have been handled or cancelled.";

  let draft = { caption: pending.result, mediaPath: null, mediaType: null };
  try {
    const parsed = JSON.parse(pending.result);
    if (parsed && typeof parsed === "object" && (typeof parsed.caption === "string" || typeof parsed.operation === "string" || typeof parsed.action === "string")) draft = parsed;
  } catch {}

  // Atomically claim the approval before any external Facebook request.
  // Duplicate approval messages cannot pass this status transition.
  const claimed = await claimFacebookDraft(env, chatId, taskId);
  if (!claimed) return "This approval is already being processed or is no longer pending. I did not send another Facebook action.";

  let action = draft.action || "create_post";
  let params = draft.action ? { ...(draft.params || {}) } : { message: draft.caption };
  if (draft.operation === "delete_post") {
    action = "delete_post";
    params = { post_id: draft.postId };
  } else if (draft.operation === "update_post") {
    action = "update_post";
    params = { post_id: draft.postId, message: draft.message };
  } else if (draft.mediaPath) {
    const mediaUrl = await signedMediaUrl(env, draft.mediaPath);
    if (!mediaUrl) {
      await updateDraft(env, taskId, chatId, "failed", "No Facebook action was sent because a secure media link could not be created. Create a new draft if you still want to publish.");
      return "I couldn't prepare a secure media link. No Facebook action was sent, and this approval is marked failed. Create a new draft if you still want to publish.";
    }
    if (draft.action) {
      const mediaKey = String(draft.mediaType || "").startsWith("video/") ? "video_url" : "image_url";
      params[mediaKey] = mediaUrl;
    } else if (String(draft.mediaType || "").startsWith("video/")) {
      action = "create_video_post";
      params = { video_url: mediaUrl, title: "SmartWebDev", description: draft.caption };
    } else {
      action = "create_photo_post";
      params = { image_url: mediaUrl, caption: draft.caption };
    }
  }

  const url = new URL("https://connectors.windsor.ai/facebook_organic/actions");
  url.searchParams.set("api_key", env.WINDSOR_API_KEY);
  try {
    const response = await fetch(url.toString(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        account: String(env.WINDSOR_FACEBOOK_ACCOUNT_ID || PAGE_ACCOUNT_ID),
        action,
        params
      })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.error || data.success === false || data.status === "error") {
      console.error("Windsor Facebook action failed", response.status, data.error || data.message || "Action was not confirmed");
      await updateDraft(env, taskId, chatId, "failed", "Windsor.ai rejected the action: " + (data.error || data.message || "No confirmation returned."));
      return "Windsor.ai did not confirm this Facebook action. The approval is marked failed to prevent duplicate attempts. Check Facebook before creating another request. " + (data.error || data.message || "Please try again later.");
    }
    const actionSummary = draft.operation === "delete_post"
      ? "Facebook post " + draft.postId + " deletion confirmed by Windsor.ai."
      : draft.operation === "update_post"
        ? "Facebook post " + draft.postId + " caption update confirmed by Windsor.ai."
        : "Facebook action completed on SmartWebDev.";
    const facebookResult = data.result ?? data.data ?? data;
    const completionRecord = JSON.stringify({
      outcome: "facebook_action_confirmed",
      action,
      actionSummary,
      facebookResult
    });
    const stored = await updateDraft(env, taskId, chatId, "completed", completionRecord);
    if (draft.mediaPath) await deleteStoredMedia(env, draft.mediaPath);
    if (!stored) {
      return actionSummary + " However, I couldn't update the task status in the database. Do not approve this request again.";
    }
    if (draft.operation === "delete_post") return actionSummary + " " + (data.result || "");
    if (draft.operation === "update_post") return actionSummary + " " + (data.result || "");
    if (draft.action) return "Facebook action completed: " + draft.action.replaceAll("_", " ") + ". " + (data.result || "");
    const mediaLabel = draft.mediaPath ? (String(draft.mediaType).startsWith("video/") ? "video" : "photo") + " post" : "post";
    return "Facebook " + mediaLabel + " published to SmartWebDev. " + (data.result || "");
  } catch (error) {
    console.error("Windsor Facebook publish request failed", String(error));
    await updateDraft(env, taskId, chatId, "failed", "Windsor request outcome is uncertain. Check Facebook before retrying; do not approve this task again.");
    return "I couldn't confirm the result from Windsor.ai. The approval is marked failed to prevent duplicate attempts. Please check the Facebook Page before creating another request.";
  }
}

export async function cancelFacebookDraft(env, chatId, taskId) {
  if (!/^[0-9a-f-]{36}$/i.test(taskId)) return "Use /cancel followed by the full approval ID shown in the draft preview.";
  const pending = await getPendingDraft(env, chatId, taskId);
  if (!pending) return "I couldn't find an active Facebook draft with that ID.";
  let mediaPath = null;
  try {
    const parsed = JSON.parse(pending.result);
    if (parsed && typeof parsed.mediaPath === "string") mediaPath = parsed.mediaPath;
  } catch {}
  const base = env.SUPABASE_URL.replace(/\/+$/, "");
  try {
    const response = await fetch(base + "/rest/v1/telegram_task_queue?id=eq." + encodeURIComponent(taskId) +
      "&owner_chat_id=eq." + encodeURIComponent(String(chatId)) + "&status=eq.awaiting_approval", {
      method: "PATCH", headers: { ...dbHeaders(env), prefer: "return=representation" },
      body: JSON.stringify({ status: "cancelled", result: "Cancelled by the owner in Telegram.", updated_at: new Date().toISOString() })
    });
    if (!response.ok) return "I couldn't cancel the draft right now.";
    const rows = await response.json().catch(() => []);
    const updated = Array.isArray(rows) && rows.length === 1;
    if (updated && mediaPath) await deleteStoredMedia(env, mediaPath);
    return updated ? "Facebook draft cancelled. Nothing was published." : "This draft is already being processed or is no longer pending, so it was not cancelled.";
  } catch (error) {
    console.error("Facebook draft cancellation failed", String(error));
    return "I couldn't cancel the draft right now.";
  }
}
