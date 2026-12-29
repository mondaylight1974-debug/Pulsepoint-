export async function onRequestGet({ env }) {
  const checks = {
    supabase: Boolean(env.SUPABASE_URL && env.SUPABASE_ANON_KEY),
    gemini: Boolean(env.GEMINI_API_KEY && env.GEMINI_API_KEY.trim()),
    telegramBot: Boolean(env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_BOT_TOKEN.trim()),
    telegramChat: Boolean(env.TELEGRAM_OWNER_CHAT_ID && env.TELEGRAM_OWNER_CHAT_ID.trim()),
    conversationMemory: Boolean(env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY && env.SUPABASE_SERVICE_ROLE_KEY.trim()),
    windsorApi: Boolean(env.WINDSOR_API_KEY && env.WINDSOR_API_KEY.trim())
  };
  return Response.json({
    ok: checks.supabase,
    app: "Mr Light X",
    environment: "production",
    integrations: checks,
    note: "Only configuration presence is reported; secret values are never returned."
  }, { headers: { "cache-control": "no-store" } });
}
