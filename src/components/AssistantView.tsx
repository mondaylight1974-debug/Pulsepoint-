import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Bell, Check, Loader2, PenTool, Send, Sparkles } from 'lucide-react';
import { TelegramMark } from './PlatformIcon';
import type { ChatMessage, PostItem, ReminderItem, SocialAccount, SuggestedAction } from '../types';

interface Props {
  brandName: string;
  brandVoice: string;
  accounts: SocialAccount[];
  posts: PostItem[];
  reminders: ReminderItem[];
  messages: ChatMessage[];
  onAddChatMessage: (
    role: 'user' | 'assistant',
    content: string,
    actionSummary?: string
  ) => Promise<void>;
  onExecutePost: (action: SuggestedAction) => Promise<void>;
  onExecuteReminder: (action: SuggestedAction) => Promise<void>;
  onSendTelegram: (text: string) => Promise<void>;
}

const STARTER_PROMPTS = [
  'What should I post across my channels this week?',
  'Draft an Instagram launch post with a strong curiosity hook',
  'Remind me to reply to comments tomorrow at 10 AM',
  'Summarize my pending approvals and upcoming schedule',
];

export const AssistantView: React.FC<Props> = ({
  brandName,
  brandVoice,
  accounts,
  posts,
  reminders,
  messages,
  onAddChatMessage,
  onExecutePost,
  onExecuteReminder,
  onSendTelegram,
}) => {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pendingAction, setPendingAction] = useState<SuggestedAction | null>(null);
  const [actionDone, setActionDone] = useState('');
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, busy]);

  function buildContextSummary(): string {
    const accSummary = accounts
      .map((a) => `${a.platform} (${a.handle}, ${a.status}, ${a.followers} followers)`)
      .join('; ');
    const postSummary = posts
      .slice(0, 8)
      .map((p) => `[${p.status}] ${p.platform}: ${p.title}`)
      .join('; ');
    const remSummary = reminders
      .filter((r) => r.status === 'pending')
      .slice(0, 6)
      .map((r) => `${r.title} (${r.dueAt})`)
      .join('; ');

    return `Channels: ${accSummary || 'none'}\nRecent Posts: ${postSummary || 'none'}\nPending Reminders: ${remSummary || 'none'}`;
  }

  async function sendMessage(textOverride?: string) {
    const text = (textOverride ?? input).trim();
    if (!text || busy) return;

    setInput('');
    setBusy(true);
    setError('');
    setPendingAction(null);
    setActionDone('');

    try {
      await onAddChatMessage('user', text);
      const history = messages.slice(-6).map((m) => ({ role: m.role, content: m.content }));
      const res = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: text,
          brandName,
          brandVoice,
          contextSummary: buildContextSummary(),
          history,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'AI could not respond right now.');

      const summary = data.suggestedAction?.type
        ? `Suggested: ${String(data.suggestedAction.type).replace('_', ' ')}`
        : '';
      await onAddChatMessage('assistant', data.reply, summary);
      if (data.suggestedAction) {
        setPendingAction(data.suggestedAction as SuggestedAction);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setBusy(false);
    }
  }

  async function runSuggestedAction(action: SuggestedAction) {
    try {
      if (action.type === 'create_post') {
        await onExecutePost(action);
        setActionDone(`Saved "${action.title || 'AI Draft'}" to your posts.`);
      } else if (action.type === 'create_reminder') {
        await onExecuteReminder(action);
        setActionDone(`Added reminder "${action.title || 'Follow-up'}".`);
      } else if (action.type === 'send_telegram') {
        await onSendTelegram(action.caption || action.title || 'Update from PulsePilot AI');
        setActionDone('Delivered message to your Telegram bot.');
      }
      setPendingAction(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not run suggested action.');
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="flex flex-col h-[calc(100vh-140px)] min-h-[540px]"
    >
      <div className="mb-4">
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#1D241C]">
          AI <span className="italic font-normal text-[#6F8464]">Strategist</span>
        </h1>
        <p className="text-sm text-[#5A6357] mt-1">
          Ask about your channels, draft posts, or create reminders synced to Firebase and Telegram.
        </p>
      </div>

      <div className="flex-1 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl flex flex-col overflow-hidden">
        <div className="flex-1 overflow-y-auto p-6 space-y-4">
          {messages.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto py-8">
              <div className="w-12 h-12 rounded-2xl bg-[#EFF3EC] text-[#6F8464] flex items-center justify-center mb-4">
                <Sparkles className="w-6 h-6" />
              </div>
              <h2 className="font-display text-xl font-semibold text-[#1D241C]">
                Your AI social media partner
              </h2>
              <p className="text-sm text-[#5A6357] mt-1.5 leading-relaxed">
                I have context on your {accounts.length} channels, {posts.length} posts, and {reminders.length} reminders. Ask me to plan, write, or remind you about anything.
              </p>
              <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
                {STARTER_PROMPTS.map((p) => (
                  <button
                    key={p}
                    onClick={() => sendMessage(p)}
                    className="text-left text-xs font-medium text-[#1D241C] bg-[#F9F7F2] hover:bg-[#EFF3EC] border border-[#E3DFD6] rounded-2xl p-3.5 transition-colors"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === 'user' ? 'justify-end' : 'justify-start'}`}
              >
                <div
                  className={`max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                    m.role === 'user'
                      ? 'bg-[#869A7B] text-white'
                      : 'bg-[#F3F0E8] text-[#1D241C]'
                  }`}
                >
                  <p className={`text-[11px] font-medium mb-1 ${m.role === 'user' ? 'text-[#E8EDE4]' : 'text-[#737B70]'}`}>
                    {m.role === 'user' ? 'You' : `${brandName} AI`}
                    {m.channel === 'telegram' ? ' · via Telegram' : ''}
                  </p>
                  {m.content}
                </div>
              </div>
            ))
          )}

          {busy && (
            <div className="flex justify-start">
              <div className="bg-[#F3F0E8] text-[#5A6357] rounded-2xl px-4 py-3 text-sm inline-flex items-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                Thinking with Gemini AI...
              </div>
            </div>
          )}

          {pendingAction && (
            <div className="max-w-lg bg-[#F9F7F2] border border-[#E3DFD6] rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#1D241C]">
                {pendingAction.type === 'create_post' && <PenTool className="w-4 h-4 text-[#6F8464]" />}
                {pendingAction.type === 'create_reminder' && <Bell className="w-4 h-4 text-[#6F8464]" />}
                {pendingAction.type === 'send_telegram' && <TelegramMark className="w-4 h-4 text-[#6F8464]" />}
                <span className="capitalize">
                  Ready to {pendingAction.type.replace('_', ' ')}
                </span>
              </div>
              {pendingAction.title && (
                <p className="text-sm font-semibold text-[#1D241C]">{pendingAction.title}</p>
              )}
              {pendingAction.caption && (
                <p className="text-xs text-[#5A6357] whitespace-pre-wrap line-clamp-4">
                  {pendingAction.caption}
                </p>
              )}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => runSuggestedAction(pendingAction)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-xs font-semibold rounded-full transition-colors"
                >
                  <Check className="w-3.5 h-3.5" />
                  Apply action
                </button>
                <button
                  onClick={() => setPendingAction(null)}
                  className="px-3 py-2 text-xs text-[#5A6357] hover:text-[#1D241C]"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          {actionDone && (
            <p className="text-xs font-semibold text-[#3E6436]">{actionDone}</p>
          )}
          {error && (
            <p role="alert" className="text-xs font-semibold text-[#A6281A]">{error}</p>
          )}
          <div ref={bottomRef} />
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            sendMessage();
          }}
          className="border-t border-[#E3DFD6] p-3.5 flex items-end gap-2.5 bg-[#F9F7F2]"
        >
          <textarea
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                sendMessage();
              }
            }}
            placeholder="Ask AI to write a post, plan your week, or set a reminder..."
            className="flex-1 resize-none px-4 py-2.5 text-sm bg-[#FFFEFB] border border-[#D8D3C8] rounded-full focus:outline-none focus:border-[#869A7B]"
          />
          <button
            type="submit"
            disabled={busy || !input.trim()}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-sm font-semibold rounded-full transition-colors disabled:opacity-50 shrink-0"
          >
            <Send className="w-4 h-4" />
            Send
          </button>
        </form>
      </div>
    </motion.div>
  );
};
