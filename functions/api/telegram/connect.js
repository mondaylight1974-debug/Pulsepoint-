export async function onRequestPost({ request, env }) {
  const headers = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
  const fail = (message, status = 400) => Response.json({ ok: false, error: message }, { status, headers });
  if (!env.TELEGRAM_BOT_TOKEN) return fail("Telegram bot token is not configured in this environment.", 503);
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) return fail("Account authentication is not configured.", 503);

  const authorization = request.headers.get("authorization") || "";
  const accessToken = authorization.startsWith("Bearer ") ? authorization.slice(7) : "";
  if (!accessToken) return fail("Sign in to Mr Light X before connecting Telegram.", 401);

  const userResponse = await fetch(env.SUPABASE_URL.replace(/\/+$/, "") + "/auth/v1/user", {
    headers: { apikey: env.SUPABASE_ANON_KEY, authorization: "Bearer " + accessToken }
  });
  if (!userResponse.ok) return fail("Your session could not be verified. Sign in again.", 401);
  const user = await userResponse.json();

  let chatId = env.TELEGRAM_OWNER_CHAT_ID ? String(env.TELEGRAM_OWNER_CHAT_ID).trim() : "";
  let firstName = "there";

  // If the owner chat ID is already configured, use it directly. getUpdates
  // cannot be used while a Telegram webhook is active.
  if (!chatId) {
    const updatesResponse = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/getUpdates?limit=20&allowed_updates=%5B%22message%22%5D");
    const updates = await updatesResponse.json().catch(() => ({}));
    if (!updatesResponse.ok || !updates.ok) {
      const detail = String(updates.description || "").toLowerCase();
      if (detail.includes("webhook") || detail.includes("conflict")) {
        return fail("A Telegram webhook is already active, but TELEGRAM_OWNER_CHAT_ID is not configured. Add your private chat ID in Cloudflare Pages settings, then reconnect.", 409);
      }
      return fail("Telegram could not be reached. Check the bot token in Cloudflare.", 502);
    }

    const messages = (updates.result || []).filter(item =>
      item.message?.chat?.id && item.message?.from?.id &&
      item.message.chat.type === "private" &&
      String(item.message.from.id) === String(item.message.chat.id)
    );
    const start = messages.find(item => { const text = String(item.message?.text || "").trim().toLowerCase(); return text === "/start" || text.startsWith("/start ") || text.startsWith("/start@"); });
    const latest = start || messages[messages.length - 1];
    if (!latest) return fail("No private message found yet. Open your bot in Telegram, press Start, and send /start, then try again.", 409);
    chatId = String(latest.message.chat.id);
    firstName = latest.message.from.first_name || firstName;
  }

  const sendResponse = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      chat_id: chatId,
      text: "Mr Light X is connected to your Telegram conversation, " + firstName + ". This is your private notification channel. Important actions will still require your approval."
    })
  });
  const sent = await sendResponse.json().catch(() => ({}));
  if (!sendResponse.ok || !sent.ok) {
    return fail("Telegram could not send the test message. Check that the configured chat ID belongs to the private chat with your bot.", 502);
  }

  return Response.json({
    ok: true,
    connected: true,
    chatId,
    firstName,
    userEmail: user.email || null,
    message: "Telegram test message sent. Confirm that the chat ID is saved as the Cloudflare production secret TELEGRAM_OWNER_CHAT_ID."
  }, { headers });
}
