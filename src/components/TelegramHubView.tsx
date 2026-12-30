import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Bell,
  CalendarClock,
  Check,
  Copy,
  Film,
  Globe,
  Link2,
  Loader2,
  RefreshCw,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  Unlink,
} from 'lucide-react';
import { APP_IMAGES } from '../lib/media';
import { PlatformIcon, TelegramMark } from './PlatformIcon';
import type { PlatformId, PublishAllReceipt, TelegramMediaItem } from '../types';

interface TelegramStatus {
  configured: boolean;
  connected: boolean;
  hasOwnerChat: boolean;
  ownerChatIsBotSelf?: boolean;
  detectedChatIds?: { chatId: string; sender: string; seenAt: string }[];
  webhookSecretSet: boolean;
  botUsername?: string;
  botName?: string;
  webhookUrl?: string;
  pendingUpdates?: number;
  lastWebhookError?: string;
  pollingActive?: boolean;
  lastPollError?: string;
  syncMode?: 'polling' | 'webhook' | 'off';
  suggestedWebhookUrl?: string;
  recentEvents?: {
    id: string;
    direction: 'in' | 'out';
    sender: string;
    text: string;
    timestamp: string;
    status: string;
  }[];
  message?: string;
  error?: string;
}

interface TelegramScheduledJob {
  id: string;
  kind: 'post' | 'reminder';
  title: string;
  caption: string;
  targetPlatforms: string[];
  mediaType: 'photo' | 'video' | null;
  scheduledFor: string;
  status: 'pending' | 'running' | 'done' | 'failed' | 'cancelled';
  createdAt: string;
  executedAt: string | null;
  summary: string | null;
}

function formatScheduledDate(iso: string): string {
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return iso;
  return (
    d.toLocaleString('en-US', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
      timeZone: 'UTC',
    }) + ' UTC'
  );
}

interface Props {
  onEditMedia?: (item: TelegramMediaItem) => void;
}

export const TelegramHubView: React.FC<Props> = ({ onEditMedia }) => {
  const [status, setStatus] = useState<TelegramStatus | null>(null);
  const [inbox, setInbox] = useState<TelegramMediaItem[]>([]);
  const [scheduledJobs, setScheduledJobs] = useState<TelegramScheduledJob[]>([]);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [testText, setTestText] = useState(
    'PulsePilot check-in: your Telegram control center is connected.'
  );
  const [busy, setBusy] = useState(false);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [receiptsById, setReceiptsById] = useState<Record<string, PublishAllReceipt[]>>({});
  const [feedback, setFeedback] = useState('');
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [webhookInput, setWebhookInput] = useState('');
  const [webhookDirty, setWebhookDirty] = useState(false);

  async function loadAll() {
    setLoading(true);
    setError('');
    try {
      const [statusRes, inboxRes, schedRes] = await Promise.all([
        fetch('/api/telegram/status', { cache: 'no-store' }),
        fetch('/api/telegram/inbox', { cache: 'no-store' }),
        fetch('/api/telegram/scheduled', { cache: 'no-store' }),
      ]);
      const [statusData, inboxData, schedData] = await Promise.all([
        statusRes.json(),
        inboxRes.json(),
        schedRes.ok ? schedRes.json() : Promise.resolve({ jobs: [] }),
      ]);
      setStatus(statusData);
      setInbox(Array.isArray(inboxData.items) ? inboxData.items : []);
      setScheduledJobs(Array.isArray(schedData.jobs) ? schedData.jobs : []);
      if (!webhookDirty) {
        setWebhookInput(statusData.webhookUrl || statusData.suggestedWebhookUrl || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not inspect Telegram status.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadAll();
  }, []);

  async function sendTestMessage() {
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      const res = await fetch('/api/telegram/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: testText }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not send message.');
      setFeedback('Message delivered to your Telegram chat.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Send failed.');
    } finally {
      setBusy(false);
    }
  }

  async function registerWebhook(overrideUrl?: string) {
    const targetUrl = (overrideUrl ?? webhookInput).trim();
    if (!targetUrl) {
      setError('Enter an HTTPS webhook URL before updating.');
      return;
    }
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      const res = await fetch('/api/telegram/set-webhook', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ webhookUrl: targetUrl }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Webhook update failed.');
      setWebhookDirty(false);
      setWebhookInput(data.webhookUrl || targetUrl);
      setFeedback(`Webhook updated to ${data.webhookUrl}`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Webhook setup failed.');
    } finally {
      setBusy(false);
    }
  }

  async function disconnectWebhook() {
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      const res = await fetch('/api/telegram/delete-webhook', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not disconnect webhook.');
      setWebhookDirty(false);
      setWebhookInput(status?.suggestedWebhookUrl || '');
      setFeedback('Webhook disconnected from your Telegram bot.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed.');
    } finally {
      setBusy(false);
    }
  }

  async function startPolling() {
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      const res = await fetch('/api/telegram/start-polling', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start live polling.');
      setFeedback('Live polling is now active — message your bot right now!');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start live polling.');
    } finally {
      setBusy(false);
    }
  }

  async function stopPolling() {
    setBusy(true);
    setFeedback('');
    setError('');
    try {
      const res = await fetch('/api/telegram/stop-polling', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not stop live polling.');
      setFeedback('Live polling paused.');
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not stop polling.');
    } finally {
      setBusy(false);
    }
  }

  async function publishMediaItem(item: TelegramMediaItem) {
    setPublishingId(item.id);
    setError('');
    setFeedback('');
    try {
      const res = await fetch('/api/social/publish-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caption: item.caption,
          platforms: item.targetPlatforms,
          fileId: item.fileId,
          mediaType: item.mediaType,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not publish media item.');
      const nextReceipts: PublishAllReceipt[] = Array.isArray(data.results) ? data.results : [];
      setReceiptsById((prev) => ({
        ...prev,
        [item.id]: nextReceipts,
      }));
      const liveCount = nextReceipts.filter((r) => r.published).length;
      if (liveCount > 0) {
        setFeedback(`Published "${item.parsedTitle}" live to ${liveCount} of ${nextReceipts.length} channel(s).`);
      } else {
        setFeedback(`No channels published live yet for "${item.parsedTitle}" — check the channel notes below.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Publish failed.');
    } finally {
      setPublishingId(null);
    }
  }

  async function removeScheduledJob(id: string) {
    setCancellingId(id);
    setError('');
    setFeedback('');
    try {
      const res = await fetch(`/api/telegram/scheduled/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Could not remove scheduled item.');
      setScheduledJobs((prev) => prev.filter((job) => job.id !== id));
      setFeedback(`Removed scheduled item #${id}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove scheduled item.');
    } finally {
      setCancellingId(null);
    }
  }

  function copyWebhook() {
    const value = webhookInput || status?.webhookUrl || status?.suggestedWebhookUrl;
    if (!value) return;
    navigator.clipboard?.writeText(value).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      <section className="relative rounded-3xl overflow-hidden bg-[#6F8464] min-h-[220px] flex items-end">
        <img
          src={APP_IMAGES.telegramControl}
          alt="Telegram mobile control center"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover opacity-55 mix-blend-multiply"
        />
        <div className="absolute inset-0 bg-gradient-to-r from-[#5D7253]/95 via-[#6F8464]/70 to-transparent" />
        <div className="relative z-10 p-7 sm:p-10 max-w-2xl text-[#F9F7F2]">
          <div className="flex items-center gap-2 text-xs text-[#E8EDE4] font-semibold tracking-wide uppercase">
            <TelegramMark className="w-4 h-4" />
            <span>Telegram Control Center</span>
          </div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-2 leading-tight">
            Send a photo or video. <span className="italic font-normal">Command in plain English.</span>
          </h1>
          <p className="text-sm text-[#F1F4EE] mt-2 leading-relaxed max-w-xl">
            Drop media into your private Telegram bot and ask to edit lighting, crop, write captions, or post across every connected platform.
          </p>
        </div>
      </section>

      {feedback && (
        <div role="status" className="px-4 py-3 bg-[#EFF3EC] border border-[#CFD9C9] text-[#3E4F37] text-sm rounded-2xl">
          {feedback}
        </div>
      )}
      {error && (
        <div role="alert" className="px-4 py-3 bg-[#FDF1EF] border border-[#F2CFC9] text-[#A6281A] text-sm rounded-2xl">
          {error}
        </div>
      )}
      {status?.ownerChatIsBotSelf && (
        <div role="alert" className="px-5 py-4 bg-[#FDF1EF] border border-[#F2CFC9] text-[#8E2216] text-sm rounded-2xl space-y-2">
          <p className="font-semibold">
            Fix required: TELEGRAM_OWNER_CHAT_ID is currently set to your bot&apos;s own ID.
          </p>
          <p className="text-xs leading-relaxed">
            Telegram never allows a bot to message itself. Send any message (like &ldquo;hi&rdquo;) to{' '}
            <span className="font-semibold">@{status.botUsername || 'your bot'}</span> — we&apos;ll reply straight in Telegram with your real numeric Chat ID and also show it below so you can paste it into{' '}
            <span className="font-semibold">AI Studio &gt; Settings &gt; Secrets &gt; TELEGRAM_OWNER_CHAT_ID</span>.
          </p>
          {status.detectedChatIds && status.detectedChatIds.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {status.detectedChatIds.map((entry) => (
                <code
                  key={entry.chatId}
                  className="px-3 py-1 bg-[#FFFEFB] border border-[#E7B7AF] rounded-full text-xs font-mono text-[#1D241C]"
                >
                  {entry.sender}: {entry.chatId}
                </code>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Status Row */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-2xl p-5">
          <p className="text-xs font-medium text-[#737B70]">Bot token</p>
          <p className="font-display text-xl font-semibold text-[#1D241C] mt-1.5">
            {loading
              ? 'Checking...'
              : status?.connected
              ? `@${status.botUsername}`
              : status?.configured
              ? 'Connection error'
              : 'Not configured'}
          </p>
          <p className="text-xs text-[#737B70] mt-1">
            Set TELEGRAM_BOT_TOKEN in Settings &gt; Secrets
          </p>
        </div>
        <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-2xl p-5">
          <p className="text-xs font-medium text-[#737B70]">Owner chat link</p>
          <p className={`font-display text-xl font-semibold mt-1.5 ${status?.ownerChatIsBotSelf ? 'text-[#A6281A]' : 'text-[#1D241C]'}`}>
            {loading
              ? 'Checking...'
              : status?.ownerChatIsBotSelf
              ? 'Wrong Chat ID (bot self)'
              : status?.hasOwnerChat
              ? 'Restricted to owner'
              : 'Needs chat ID'}
          </p>
          <p className="text-xs text-[#737B70] mt-1">
            {status?.ownerChatIsBotSelf
              ? 'Use your personal Telegram Chat ID, not the bot ID'
              : 'Set TELEGRAM_OWNER_CHAT_ID in Settings > Secrets'}
          </p>
        </div>
        <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-2xl p-5">
          <p className="text-xs font-medium text-[#737B70]">Connection mode</p>
          <p className="font-display text-xl font-semibold text-[#1D241C] mt-1.5">
            {loading
              ? 'Checking...'
              : status?.pollingActive
              ? 'Live Polling active'
              : status?.webhookUrl
              ? 'Webhook active'
              : 'Disconnected'}
          </p>
          <p className="text-xs text-[#737B70] mt-1">
            {status?.pollingActive
              ? 'Receives messages & media directly (no public URL needed)'
              : status?.webhookSecretSet
              ? 'Signature verification enabled'
              : 'Add TELEGRAM_WEBHOOK_SECRET for signing'}
          </p>
        </div>
      </div>

      {/* Telegram Media Inbox */}
      <section className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1D241C]">
              Telegram Media Inbox
            </h2>
            <p className="text-xs text-[#737B70] mt-0.5">
              Photos and videos sent to your bot arrive here with Gemini-parsed captions, edits, and target channels.
            </p>
          </div>
          <button
            onClick={loadAll}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#1D241C] bg-[#F3F0E8] hover:bg-[#E7E3D8] rounded-full transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh inbox
          </button>
        </div>

        {inbox.length === 0 ? (
          <div className="rounded-2xl bg-[#F9F7F2] border border-dashed border-[#D8D3C8] p-10 text-center">
            <Film className="w-7 h-7 text-[#869A7B] mx-auto mb-2.5" />
            <p className="text-sm font-semibold text-[#1D241C]">No Telegram media uploads yet</p>
            <p className="text-xs text-[#737B70] mt-1 max-w-md mx-auto">
              Send any photo or video to your Telegram bot with a message like{' '}
              <span className="italic text-[#1D241C]">
                &ldquo;Make this brighter and warmer, then post it on all my platforms.&rdquo;
              </span>
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
            {inbox.map((item) => {
              const mediaSrc = `/api/telegram/media/${encodeURIComponent(item.fileId)}`;
              const receipts = receiptsById[item.id] || [];
              return (
                <article
                  key={item.id}
                  className="bg-[#F9F7F2] border border-[#E3DFD6] rounded-2xl overflow-hidden flex flex-col"
                >
                  <div className="relative aspect-[4/3] bg-[#1D241C]">
                    {item.mediaType === 'video' ? (
                      <video
                        src={mediaSrc}
                        controls
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <img
                        src={mediaSrc}
                        alt={item.parsedTitle}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="p-4 flex-1 flex flex-col gap-3">
                    <div>
                      <div className="flex items-center justify-between text-[11px] text-[#737B70]">
                        <span className="uppercase font-semibold tracking-wide">
                          {item.mediaType} · {item.intent.replace('_', ' ')}
                        </span>
                        <span className="capitalize">{item.status}</span>
                      </div>
                      <h3 className="font-display text-base font-semibold text-[#1D241C] mt-1">
                        {item.parsedTitle}
                      </h3>
                      <p className="text-xs text-[#5A6357] mt-1 line-clamp-3 leading-relaxed">
                        {item.caption}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {item.targetPlatforms.map((p) => (
                        <span
                          key={p}
                          className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FFFEFB] border border-[#E3DFD6] rounded-full text-[11px] text-[#1D241C] capitalize"
                        >
                          <PlatformIcon platform={p as PlatformId} className="w-3 h-3" />
                          {p === 'x' ? 'X' : p}
                        </span>
                      ))}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 mt-auto pt-2 border-t border-[#E3DFD6]">
                      {item.mediaType === 'photo' && onEditMedia && (
                        <button
                          type="button"
                          onClick={() => onEditMedia(item)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FFFEFB] border border-[#D8D3C8] hover:border-[#869A7B] text-[#1D241C] text-xs font-semibold rounded-full transition-colors"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          Edit in Studio
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={publishingId === item.id}
                        onClick={() => publishMediaItem(item)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-xs font-semibold rounded-full transition-colors ml-auto disabled:opacity-60"
                      >
                        {publishingId === item.id ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Globe className="w-3.5 h-3.5" />
                        )}
                        Publish all
                      </button>
                    </div>

                    {receipts.length > 0 && (
                      <div className="text-[11px] space-y-1.5 bg-[#FFFEFB] rounded-xl p-2.5 border border-[#E3DFD6]">
                        {receipts.map((r) => (
                          <div key={r.platform} className="space-y-0.5">
                            <div className="flex justify-between gap-2">
                              <span className="font-semibold capitalize text-[#1D241C]">
                                {r.platform === 'x' ? 'X' : r.platform}
                              </span>
                              <span className={r.published ? 'text-[#3E6436] font-semibold' : 'text-[#A6281A] font-medium'}>
                                {r.published ? 'Published live' : 'Not posted'}
                              </span>
                            </div>
                            {r.note && (
                              <p className="text-[10px] text-[#737B70] leading-snug">{r.note}</p>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Scheduled Posts & Reminders */}
      <section className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold text-[#1D241C]">
              Scheduled posts &amp; reminders
            </h2>
            <p className="text-xs text-[#737B70] mt-0.5">
              Items you scheduled from Telegram automatically post or remind you at their due time, then send full feedback back to your chat.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#5A6357] tabular-nums">
            {scheduledJobs.filter((j) => j.status === 'pending').length} upcoming
          </span>
        </div>

        {scheduledJobs.length === 0 ? (
          <div className="rounded-2xl bg-[#F9F7F2] border border-dashed border-[#D8D3C8] p-8 text-center">
            <CalendarClock className="w-6 h-6 text-[#869A7B] mx-auto mb-2" />
            <p className="text-sm font-semibold text-[#1D241C]">Nothing scheduled yet</p>
            <p className="text-xs text-[#737B70] mt-1 max-w-md mx-auto">
              Send a video to your Telegram bot and say{' '}
              <span className="italic text-[#1D241C]">
                &ldquo;Post this tomorrow at 6pm UTC on Threads and YouTube&rdquo;
              </span>{' '}
              or{' '}
              <span className="italic text-[#1D241C]">
                &ldquo;Remind me in 2 hours to film a new reel.&rdquo;
              </span>
            </p>
          </div>
        ) : (
          <div className="divide-y divide-[#EFECE4]">
            {scheduledJobs.map((job) => (
              <div
                key={job.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="inline-flex items-center gap-1 font-semibold text-[#1D241C]">
                      {job.kind === 'reminder' ? (
                        <Bell className="w-3.5 h-3.5 text-[#869A7B]" />
                      ) : (
                        <CalendarClock className="w-3.5 h-3.5 text-[#869A7B]" />
                      )}
                      {job.kind === 'reminder'
                        ? 'Reminder'
                        : `Scheduled ${job.mediaType || 'text'} post`}
                    </span>
                    <code className="font-mono text-[11px] text-[#737B70]">#{job.id}</code>
                    <span
                      className={`text-[11px] font-semibold capitalize ${
                        job.status === 'done'
                          ? 'text-[#3E6436]'
                          : job.status === 'failed'
                          ? 'text-[#A6281A]'
                          : job.status === 'cancelled'
                          ? 'text-[#737B70]'
                          : 'text-[#5A6357]'
                      }`}
                    >
                      {job.status}
                    </span>
                  </div>
                  <p className="text-sm text-[#1D241C] line-clamp-2">{job.caption || job.title}</p>
                  <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#737B70]">
                    <span className="tabular-nums">{formatScheduledDate(job.scheduledFor)}</span>
                    {job.targetPlatforms.length > 0 && (
                      <span className="inline-flex flex-wrap items-center gap-1.5">
                        {job.targetPlatforms.map((p) => (
                          <span
                            key={p}
                            className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#F9F7F2] border border-[#E3DFD6] rounded-full text-[10px] text-[#1D241C] capitalize"
                          >
                            <PlatformIcon platform={p as PlatformId} className="w-2.5 h-2.5" />
                            {p === 'x' ? 'X' : p}
                          </span>
                        ))}
                      </span>
                    )}
                  </div>
                  {job.summary && (
                    <p className="text-[11px] text-[#5A6357]">{job.summary}</p>
                  )}
                </div>

                <button
                  type="button"
                  disabled={cancellingId === job.id}
                  onClick={() => removeScheduledJob(job.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#A6281A] bg-[#FDF1EF] hover:bg-[#F9DDD8] border border-[#F2CFC9] rounded-full transition-colors shrink-0 self-start sm:self-center disabled:opacity-50"
                >
                  {cancellingId === job.id ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Trash2 className="w-3.5 h-3.5" />
                  )}
                  {job.status === 'pending' ? 'Cancel' : 'Remove'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 space-y-6">
          <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1D241C]">Webhook connection</h2>
                <p className="text-xs text-[#737B70] mt-0.5">
                  Point Telegram to this app or any public HTTPS endpoint.
                </p>
              </div>
              <button
                onClick={() => {
                  setWebhookDirty(false);
                  loadAll();
                }}
                className="inline-flex items-center gap-1.5 text-xs text-[#5A6357] hover:text-[#1D241C]"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>

            <div className="rounded-2xl bg-[#EFF3EC] border border-[#CFD9C9] px-3.5 py-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-[#3E4F37] block">
                    Live Polling {status?.pollingActive ? '— Active' : '— Paused'}
                  </span>
                  <span className="text-[#5A6357]">
                    Works right now inside this preview without a public webhook URL.
                  </span>
                </div>
                {status?.pollingActive ? (
                  <button
                    type="button"
                    onClick={stopPolling}
                    disabled={busy}
                    className="px-3.5 py-1.5 bg-[#FFFEFB] hover:bg-[#F3F0E8] text-[#1D241C] font-semibold rounded-full border border-[#CFD9C9] transition-colors disabled:opacity-50"
                  >
                    Pause polling
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={startPolling}
                    disabled={busy || !status?.configured}
                    className="px-3.5 py-1.5 bg-[#869A7B] hover:bg-[#6F8464] text-white font-semibold rounded-full transition-colors disabled:opacity-50"
                  >
                    Enable live polling
                  </button>
                )}
              </div>
              {status?.lastPollError && (
                <p className="text-[#A6281A] font-medium">{status.lastPollError}</p>
              )}
            </div>

            {status?.webhookUrl && (
              <div className="rounded-2xl bg-[#EFF3EC] border border-[#CFD9C9] px-3.5 py-2.5 text-xs space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-[#3E4F37]">Currently active on Telegram</span>
                  {typeof status.pendingUpdates === 'number' && (
                    <span className="text-[#5A6357] tabular-nums">
                      {status.pendingUpdates} pending
                    </span>
                  )}
                </div>
                <code className="block font-mono text-[11px] text-[#1D241C] break-all">
                  {status.webhookUrl}
                </code>
              </div>
            )}

            {status?.lastWebhookError && (
              <div className="rounded-2xl bg-[#FDF1EF] border border-[#F2CFC9] px-3.5 py-2.5 text-xs text-[#A6281A]">
                <span className="font-semibold">Last Telegram delivery error:</span>{' '}
                {status.lastWebhookError}
              </div>
            )}

            <div className="space-y-2">
              <label htmlFor="tg-webhook-url" className="text-xs font-semibold text-[#1D241C] block">
                New webhook URL
              </label>
              <div className="flex items-center gap-2 bg-[#F9F7F2] border border-[#D8D3C8] focus-within:border-[#869A7B] rounded-xl px-3 py-2">
                <input
                  id="tg-webhook-url"
                  type="url"
                  value={webhookInput}
                  onChange={(e) => {
                    setWebhookDirty(true);
                    setWebhookInput(e.target.value);
                  }}
                  placeholder="https://your-domain.com/api/telegram/webhook"
                  className="text-xs font-mono text-[#1D241C] bg-transparent focus:outline-none flex-1 min-w-0"
                />
                <button
                  type="button"
                  onClick={copyWebhook}
                  className="text-[#737B70] hover:text-[#1D241C] shrink-0"
                  title="Copy URL"
                >
                  {copied ? <Check className="w-4 h-4 text-[#3E6436]" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {status?.suggestedWebhookUrl && (
                  <button
                    type="button"
                    onClick={() => {
                      setWebhookDirty(true);
                      setWebhookInput(status.suggestedWebhookUrl || '');
                    }}
                    className="text-[11px] font-semibold text-[#5A6357] hover:text-[#1D241C] bg-[#F3F0E8] hover:bg-[#E7E3D8] px-3 py-1 rounded-full transition-colors"
                  >
                    Use this app URL
                  </button>
                )}
                {webhookInput && !webhookInput.replace(/\/+$/, '').endsWith('/api/telegram/webhook') && (
                  <button
                    type="button"
                    onClick={() => {
                      setWebhookDirty(true);
                      setWebhookInput(`${webhookInput.trim().replace(/\/+$/, '')}/api/telegram/webhook`);
                    }}
                    className="text-[11px] font-semibold text-[#3E4F37] hover:text-[#1D241C] bg-[#EFF3EC] hover:bg-[#DFE7D9] px-3 py-1 rounded-full transition-colors"
                  >
                    Append /api/telegram/webhook
                  </button>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => registerWebhook()}
                disabled={busy || !status?.configured || !webhookInput.trim()}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-sm font-semibold rounded-full transition-colors disabled:opacity-50"
              >
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                {status?.webhookUrl ? 'Update webhook' : 'Register Telegram webhook'}
              </button>
              {status?.webhookUrl && (
                <button
                  type="button"
                  onClick={disconnectWebhook}
                  disabled={busy || !status?.configured}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#F3F0E8] hover:bg-[#E7E3D8] text-[#1D241C] text-sm font-semibold rounded-full transition-colors disabled:opacity-50"
                >
                  <Unlink className="w-4 h-4" />
                  Disconnect
                </button>
              )}
            </div>

            <div className="flex items-start gap-2 text-xs text-[#737B70] pt-2 border-t border-[#EFECE4]">
              <ShieldCheck className="w-4 h-4 text-[#869A7B] shrink-0 mt-0.5" />
              <span>
                Credentials stay strictly on the server inside Settings &gt; Secrets — never pasted into the browser.
              </span>
            </div>
          </div>

          <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
            <h2 className="font-display text-lg font-semibold text-[#1D241C]">Send a message to Telegram</h2>
            <textarea
              rows={3}
              value={testText}
              onChange={(e) => setTestText(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-2xl focus:outline-none focus:border-[#869A7B]"
            />
            <button
              onClick={sendTestMessage}
              disabled={busy || !status?.configured}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1D241C] hover:bg-[#2E382C] text-[#F9F7F2] text-sm font-semibold rounded-full transition-colors disabled:opacity-50"
            >
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              Send message now
            </button>
          </div>
        </div>

        <div className="lg:col-span-6 space-y-6">
          <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6">
            <h2 className="font-display text-lg font-semibold text-[#1D241C] mb-3">Natural English &amp; commands</h2>
            <div className="divide-y divide-[#EFECE4] text-sm">
              {[
                { cmd: 'Send photo/video', desc: 'Post now and get full feedback of what went live on each platform' },
                { cmd: 'Voice note', desc: 'Speak in English — PulsePilot transcribes, runs it, and replies in audio + text' },
                { cmd: 'Schedule with time', desc: '"Post this tomorrow at 6pm UTC on YouTube and Threads"' },
                { cmd: 'Set a reminder', desc: '"Remind me in 2 hours to film a new reel"' },
                { cmd: '/scheduled', desc: 'List upcoming scheduled posts and reminders in Telegram' },
                { cmd: '/cancel <id>', desc: 'Cancel any pending scheduled post or reminder' },
                { cmd: '/status', desc: 'Check Gemini AI, social channels, inbox, and scheduled queue' },
              ].map((row) => (
                <div key={row.cmd} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <code className="font-mono text-xs font-semibold text-[#6F8464]">{row.cmd}</code>
                  <span className="text-xs text-[#5A6357]">{row.desc}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6">
            <h2 className="font-display text-lg font-semibold text-[#1D241C] mb-3">Recent Telegram feed</h2>
            {!status?.recentEvents?.length ? (
              <p className="text-xs text-[#737B70] py-4">
                Messages and media uploads exchanged with your Telegram bot will appear here in real time.
              </p>
            ) : (
              <div className="divide-y divide-[#EFECE4] max-h-64 overflow-y-auto">
                {status.recentEvents.map((ev) => (
                  <div key={ev.id} className="py-3">
                    <div className="flex items-center justify-between text-xs text-[#737B70]">
                      <span className="font-semibold text-[#1D241C]">{ev.sender}</span>
                      <span className="tabular-nums">{ev.status}</span>
                    </div>
                    <p className="text-xs text-[#5A6357] mt-1 line-clamp-2">{ev.text}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </motion.div>
  );
};
