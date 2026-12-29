import React, { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, RefreshCw, Save } from 'lucide-react';
import { CloudflareMark } from './PlatformIcon';
import { ConnectXButton } from './ConnectXButton';
import type { UserProfile } from '../types';

interface Props {
  profile: UserProfile | null;
  onSaveProfile: (input: Omit<UserProfile, 'ownerId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
}

interface SystemStatus {
  integrations?: Record<string, boolean>;
  appUrl?: string;
}

interface CfStatus {
  configured: boolean;
  connected: boolean;
  projectName?: string;
  subdomain?: string;
  latestUrl?: string;
  stageStatus?: string;
  message?: string;
  error?: string;
}

export const SettingsView: React.FC<Props> = ({ profile, onSaveProfile }) => {
  const [brandName, setBrandName] = useState(profile?.brandName || 'PulsePilot');
  const [displayName, setDisplayName] = useState(profile?.displayName || 'Creator');
  const [brandVoice, setBrandVoice] = useState(profile?.brandVoice || 'Sharp, warm, clear, modern.');
  const [defaultTimezone, setDefaultTimezone] = useState(profile?.defaultTimezone || 'UTC');
  const [telegramHandle, setTelegramHandle] = useState(profile?.telegramHandle || '');
  const [telegramNotifications, setTelegramNotifications] = useState(profile?.telegramNotifications ?? true);
  const [dailyDigestTime, setDailyDigestTime] = useState(profile?.dailyDigestTime || '09:00');
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState('');

  const [sysStatus, setSysStatus] = useState<SystemStatus | null>(null);
  const [cfStatus, setCfStatus] = useState<CfStatus | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);

  useEffect(() => {
    if (profile) {
      setBrandName(profile.brandName);
      setDisplayName(profile.displayName);
      setBrandVoice(profile.brandVoice);
      setDefaultTimezone(profile.defaultTimezone);
      setTelegramHandle(profile.telegramHandle);
      setTelegramNotifications(profile.telegramNotifications);
      setDailyDigestTime(profile.dailyDigestTime);
    }
  }, [profile]);

  const refreshIntegrations = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const [sysRes, cfRes] = await Promise.all([
        fetch('/api/system/status', { cache: 'no-store' }).then((r) => r.json()),
        fetch('/api/deploy/cloudflare/status', { cache: 'no-store' }).then((r) => r.json()),
      ]);
      setSysStatus(sysRes);
      setCfStatus(cfRes);
    } finally {
      setLoadingStatus(false);
    }
  }, []);

  useEffect(() => {
    void refreshIntegrations();
  }, [refreshIntegrations]);

  const handleXStatusChange = useCallback(() => {
    void refreshIntegrations();
  }, [refreshIntegrations]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg('');
    try {
      await onSaveProfile({
        brandName: brandName.trim() || 'PulsePilot',
        displayName: displayName.trim() || 'Creator',
        brandVoice: brandVoice.trim(),
        defaultTimezone: defaultTimezone.trim() || 'UTC',
        telegramHandle: telegramHandle.trim(),
        telegramNotifications,
        dailyDigestTime: dailyDigestTime || '09:00',
      });
      setSavedMsg('Workspace settings saved.');
    } finally {
      setSaving(false);
    }
  }

  const integrationRows = [
    { key: 'gemini', label: 'Gemini AI (Strategist & Studio)', secret: 'GEMINI_API_KEY' },
    { key: 'telegramBot', label: 'Telegram Bot Control Center', secret: 'TELEGRAM_BOT_TOKEN' },
    { key: 'telegramOwnerChat', label: 'Telegram Owner Chat Restriction', secret: 'TELEGRAM_OWNER_CHAT_ID' },
    { key: 'cloudflare', label: 'Cloudflare Pages Publish Monitor', secret: 'CLOUDFLARE_API_TOKEN' },
    { key: 'meta', label: 'Facebook / Meta Page Publishing', secret: 'META_PAGE_ACCESS_TOKEN' },
    { key: 'tiktok', label: 'TikTok Integration', secret: 'TIKTOK_CLIENT_KEY' },
    { key: 'youtube', label: 'YouTube Integration', secret: 'YOUTUBE_CLIENT_ID' },
    { key: 'xPublishReady', label: 'X / Twitter Direct Publishing (OAuth 2.0)', secret: 'X_CLIENT_ID & X_CLIENT_SECRET' },
    { key: 'linkedin', label: 'LinkedIn Integration', secret: 'LINKEDIN_ACCESS_TOKEN' },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#1D241C]">
          Workspace, Brand &amp; <span className="italic font-normal text-[#6F8464]">Cloudflare</span>
        </h1>
        <p className="text-sm text-[#5A6357] mt-1">
          Rename your system, define your AI voice, and monitor Cloudflare Pages and server integrations.
        </p>
      </div>

      {savedMsg && (
        <div role="status" className="px-4 py-3 bg-[#EFF3EC] border border-[#CFD9C9] text-[#3E4F37] text-sm rounded-2xl inline-flex items-center gap-2">
          <Check className="w-4 h-4" />
          {savedMsg}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSave} className="lg:col-span-6 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#1D241C]">Brand identity</h2>
          <div>
            <label htmlFor="set-brand" className="text-xs font-semibold text-[#1D241C] block mb-1.5">System / brand name</label>
            <input
              id="set-brand"
              value={brandName}
              onChange={(e) => setBrandName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
            />
          </div>
          <div>
            <label htmlFor="set-user" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Your display name</label>
            <input
              id="set-user"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
            />
          </div>
          <div>
            <label htmlFor="set-voice" className="text-xs font-semibold text-[#1D241C] block mb-1.5">AI brand voice instructions</label>
            <textarea
              id="set-voice"
              rows={3}
              value={brandVoice}
              onChange={(e) => setBrandVoice(e.target.value)}
              placeholder="Describe how Gemini should sound when writing for your audience..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="set-tz" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Timezone</label>
              <input
                id="set-tz"
                value={defaultTimezone}
                onChange={(e) => setDefaultTimezone(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="set-digest" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Daily digest time</label>
              <input
                id="set-digest"
                type="time"
                value={dailyDigestTime}
                onChange={(e) => setDailyDigestTime(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl tabular-nums"
              />
            </div>
          </div>
          <div>
            <label htmlFor="set-tg" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Telegram handle (optional)</label>
            <input
              id="set-tg"
              value={telegramHandle}
              onChange={(e) => setTelegramHandle(e.target.value)}
              placeholder="@yourusername"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl"
            />
          </div>
          <label className="flex items-center gap-2.5 text-xs text-[#1D241C] font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={telegramNotifications}
              onChange={(e) => setTelegramNotifications(e.target.checked)}
              className="rounded border-[#D8D3C8] accent-[#869A7B]"
            />
            Prefer Telegram notifications for approvals and reminders
          </label>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-sm font-semibold rounded-full transition-colors disabled:opacity-60"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save settings'}
          </button>
        </form>

        <div className="lg:col-span-6 space-y-6">
          <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <CloudflareMark className="w-5 h-5 text-[#DF3B2A]" />
                <h2 className="font-display text-lg font-semibold text-[#1D241C]">
                  Cloudflare Pages Publishing
                </h2>
              </div>
              <button
                onClick={refreshIntegrations}
                className="inline-flex items-center gap-1.5 text-xs text-[#5A6357] hover:text-[#1D241C]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
            <p className="text-xs text-[#5A6357] leading-relaxed">
              This project builds cleanly with <code className="font-mono bg-[#F3F0E8] px-1.5 py-0.5 rounded">npm run build</code> outputting static files to <code className="font-mono bg-[#F3F0E8] px-1.5 py-0.5 rounded">dist/</code> — ready to connect to your Cloudflare Pages repository.
            </p>
            <div className="bg-[#F9F7F2] border border-[#E3DFD6] rounded-2xl p-4 text-xs space-y-1.5">
              <div className="flex justify-between">
                <span className="text-[#737B70]">Project</span>
                <span className="font-mono font-semibold text-[#1D241C]">{cfStatus?.projectName || 'pulsepilot'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#737B70]">Connection</span>
                <span className="font-semibold text-[#1D241C]">
                  {cfStatus?.connected ? `Connected (${cfStatus.stageStatus})` : 'Needs CLOUDFLARE_API_TOKEN & ACCOUNT_ID'}
                </span>
              </div>
              {cfStatus?.latestUrl && (
                <div className="flex justify-between">
                  <span className="text-[#737B70]">Latest deployment</span>
                  <a
                    href={cfStatus.latestUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#6F8464] hover:underline truncate max-w-[200px]"
                  >
                    {cfStatus.latestUrl}
                  </a>
                </div>
              )}
            </div>
          </div>

          <ConnectXButton onStatusChange={handleXStatusChange} />

          <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6">
            <h2 className="font-display text-lg font-semibold text-[#1D241C]">Server integration readiness</h2>
            <p className="text-xs text-[#737B70] mt-0.5 mb-3">
              Presence check only — configure secrets inside Settings &gt; Secrets
            </p>
            <div className="divide-y divide-[#EFECE4] text-xs">
              {integrationRows.map((row) => {
                const ready = Boolean(sysStatus?.integrations?.[row.key]);
                return (
                  <div key={row.key} className="py-2.5 flex items-center justify-between gap-3">
                    <div>
                      <p className="font-semibold text-[#1D241C]">{row.label}</p>
                      <code className="font-mono text-[11px] text-[#737B70]">{row.secret}</code>
                    </div>
                    <span className={`font-semibold ${ready ? 'text-[#3E6436]' : 'text-[#9A9589]'}`}>
                      {ready ? 'Ready' : 'Not set'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
