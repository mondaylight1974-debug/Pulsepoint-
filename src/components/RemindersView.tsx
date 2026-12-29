import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Bell, Check, Plus, Trash2 } from 'lucide-react';
import { formatShortDate } from '../lib/platforms';
import { TelegramMark } from './PlatformIcon';
import type { ReminderCategory, ReminderChannel, ReminderItem } from '../types';

interface Props {
  reminders: ReminderItem[];
  onCreate: (input: {
    title: string;
    message: string;
    dueAt: string;
    channel: ReminderChannel;
    category: ReminderCategory;
  }) => Promise<void>;
  onMarkDone: (r: ReminderItem) => Promise<void>;
  onSendTelegram: (r: ReminderItem) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export const RemindersView: React.FC<Props> = ({
  reminders,
  onCreate,
  onMarkDone,
  onSendTelegram,
  onDelete,
}) => {
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [dueAt, setDueAt] = useState(() =>
    new Date(Date.now() + 4 * 3600_000).toISOString().slice(0, 16)
  );
  const [channel, setChannel] = useState<ReminderChannel>('both');
  const [category, setCategory] = useState<ReminderCategory>('post');
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    setNotice('');
    try {
      await onCreate({
        title: title.trim(),
        message: message.trim() || 'Follow up on this social media task.',
        dueAt: new Date(dueAt).toISOString(),
        channel,
        category,
      });
      setTitle('');
      setMessage('');
      setNotice('Reminder saved to Firebase.');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not save reminder.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#1D241C]">
          Smart <span className="italic font-normal text-[#6F8464]">Reminders</span>
        </h1>
        <p className="text-sm text-[#5A6357] mt-1">
          Never miss a launch post, reply window, or weekly review — send alerts straight to Telegram in one click.
        </p>
      </div>

      {notice && (
        <div role="status" className="px-4 py-3 bg-[#1D241C] text-[#F9F7F2] text-xs font-medium rounded-2xl">
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-semibold text-[#1D241C]">New reminder</h2>
          <div>
            <label htmlFor="rem-title" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Title</label>
            <input
              id="rem-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Post Instagram Reel teaser"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
            />
          </div>
          <div>
            <label htmlFor="rem-msg" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Note</label>
            <textarea
              id="rem-msg"
              rows={3}
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="Include links, hashtags, or reply checklist..."
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
            />
          </div>
          <div>
            <label htmlFor="rem-due" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Due time</label>
            <input
              id="rem-due"
              type="datetime-local"
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B] tabular-nums"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="rem-cat" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Category</label>
              <select
                id="rem-cat"
                value={category}
                onChange={(e) => setCategory(e.target.value as ReminderCategory)}
                className="w-full px-3 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl"
              >
                <option value="post">Posting</option>
                <option value="engagement">Engagement</option>
                <option value="campaign">Campaign</option>
                <option value="review">Analytics review</option>
              </select>
            </div>
            <div>
              <label htmlFor="rem-ch" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Delivery</label>
              <select
                id="rem-ch"
                value={channel}
                onChange={(e) => setChannel(e.target.value as ReminderChannel)}
                className="w-full px-3 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl"
              >
                <option value="both">Web &amp; Telegram</option>
                <option value="telegram">Telegram only</option>
                <option value="workspace">Workspace only</option>
              </select>
            </div>
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-sm font-semibold rounded-full transition-colors disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Saving...' : 'Add reminder'}
          </button>
        </form>

        <div className="lg:col-span-7 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl divide-y divide-[#EFECE4]">
          {reminders.length === 0 ? (
            <div className="p-12 text-center">
              <Bell className="w-8 h-8 text-[#869A7B] mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#1D241C]">No reminders scheduled</p>
              <p className="text-xs text-[#737B70] mt-1">Create one on the left or ask the AI Strategist.</p>
            </div>
          ) : (
            reminders.map((r) => (
              <div key={r.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-xs text-[#737B70]">
                    <span className="capitalize">{r.category}</span>
                    <span aria-hidden="true">·</span>
                    <span className="tabular-nums">{formatShortDate(r.dueAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{r.status}</span>
                  </div>
                  <h3 className={`font-display text-base font-semibold mt-1 ${r.status === 'completed' ? 'line-through text-[#737B70]' : 'text-[#1D241C]'}`}>
                    {r.title}
                  </h3>
                  <p className="text-xs text-[#5A6357] mt-1 leading-relaxed">{r.message}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    onClick={async () => {
                      try {
                        await onSendTelegram(r);
                        setNotice(`Sent "${r.title}" to Telegram.`);
                      } catch (err) {
                        setNotice(err instanceof Error ? err.message : 'Telegram send failed.');
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#EFF3EC] text-[#3E4F37] hover:bg-[#DFE7D9] text-xs font-semibold rounded-full transition-colors"
                    title="Push to Telegram now"
                  >
                    <TelegramMark className="w-3.5 h-3.5" />
                    Push
                  </button>
                  {r.status !== 'completed' && (
                    <button
                      onClick={() => onMarkDone(r)}
                      className="p-2 text-[#5A6357] hover:text-[#3E6436] hover:bg-[#EFF3EC] rounded-full transition-colors"
                      title="Mark complete"
                    >
                      <Check className="w-4 h-4" />
                    </button>
                  )}
                  <button
                    onClick={() => onDelete(r.id)}
                    className="p-2 text-[#737B70] hover:text-[#DF3B2A] hover:bg-[#FDF1EF] rounded-full transition-colors"
                    title="Delete reminder"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </motion.div>
  );
};
