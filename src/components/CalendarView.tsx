import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Check, LayoutGrid, List, Search, Send, Trash2 } from 'lucide-react';
import { formatShortDate, isSafeImageUrl } from '../lib/platforms';
import { PlatformIcon, TelegramMark } from './PlatformIcon';
import type { PostItem, PostStatus } from '../types';

interface Props {
  posts: PostItem[];
  onUpdateStatus: (post: PostItem, status: PostStatus, publishedNote?: string) => Promise<void>;
  onDelete: (postId: string) => Promise<void>;
  onSendTelegram: (post: PostItem) => Promise<void>;
}

const TABS: { id: PostStatus | 'all'; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'awaiting_approval', label: 'Approval' },
  { id: 'scheduled', label: 'Scheduled' },
  { id: 'draft', label: 'Drafts' },
  { id: 'published', label: 'Published' },
];

export const CalendarView: React.FC<Props> = ({
  posts,
  onUpdateStatus,
  onDelete,
  onSendTelegram,
}) => {
  const [filter, setFilter] = useState<PostStatus | 'all'>('all');
  const [query, setQuery] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const filtered = posts.filter((p) => {
    if (filter !== 'all' && p.status !== filter) return false;
    if (!query.trim()) return true;
    const hay = `${p.title} ${p.caption} ${p.platform}`.toLowerCase();
    return hay.includes(query.toLowerCase());
  });

  async function publishNow(post: PostItem) {
    setBusyId(post.id);
    setNotice('');
    try {
      const res = await fetch('/api/social/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: post.platform,
          caption: post.caption,
          mediaUrl: post.mediaUrl || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Publish request failed.');
      if (data.published) {
        await onUpdateStatus(post, 'published', data.note || 'Published live.');
      }
      setNotice(data.note || (data.published ? 'Published live.' : 'Could not publish to this platform.'));
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Could not publish.');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#1D241C]">
            Content <span className="italic font-normal text-[#6F8464]">Queue</span>
          </h1>
          <p className="text-sm text-[#5A6357] mt-1">
            Review AI drafts, approve scheduled drops, send previews to Telegram, and publish to connected platforms.
          </p>
        </div>
        <div className="flex items-center gap-1 p-1 bg-[#EFECE4] rounded-full self-start">
          <button
            onClick={() => setViewMode('grid')}
            className={`p-2 rounded-full transition-colors ${viewMode === 'grid' ? 'bg-[#FFFEFB] text-[#1D241C] shadow-xs' : 'text-[#5A6357]'}`}
            aria-label="Grid view"
          >
            <LayoutGrid className="w-4 h-4" />
          </button>
          <button
            onClick={() => setViewMode('table')}
            className={`p-2 rounded-full transition-colors ${viewMode === 'table' ? 'bg-[#FFFEFB] text-[#1D241C] shadow-xs' : 'text-[#5A6357]'}`}
            aria-label="Table view"
          >
            <List className="w-4 h-4" />
          </button>
        </div>
      </div>

      {notice && (
        <div role="status" className="px-4 py-3 bg-[#1D241C] text-[#F9F7F2] text-xs font-medium rounded-2xl">
          {notice}
        </div>
      )}

      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#EFECE4] rounded-full">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => setFilter(t.id)}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors whitespace-nowrap ${
                filter === t.id ? 'bg-[#FFFEFB] text-[#1D241C] shadow-xs' : 'text-[#5A6357] hover:text-[#1D241C]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-[#737B70] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search posts or platforms..."
            className="w-full pl-10 pr-4 py-2 text-sm bg-[#FFFEFB] border border-[#E3DFD6] rounded-full focus:outline-none focus:border-[#869A7B]"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-12 text-center">
          <p className="text-sm font-semibold text-[#1D241C]">No posts match this view</p>
          <p className="text-xs text-[#737B70] mt-1">Switch filters or compose a new post in AI Content Studio.</p>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
          {filtered.map((post) => (
            <article key={post.id} className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-2xl overflow-hidden flex flex-col group">
              <div className="aspect-[16/10] bg-[#EFECE4] overflow-hidden">
                {isSafeImageUrl(post.mediaUrl) ? (
                  <img
                    src={post.mediaUrl}
                    alt={post.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover sage-photo transition-transform duration-500 group-hover:scale-105"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[#869A7B]">
                    <PlatformIcon platform={post.platform} className="w-8 h-8" />
                  </div>
                )}
              </div>
              <div className="p-5 flex-1 flex flex-col">
                <div className="flex items-center justify-between text-xs text-[#737B70]">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#1D241C] capitalize">
                    <PlatformIcon platform={post.platform} className="w-3.5 h-3.5 text-[#6F8464]" />
                    {post.platform === 'x' ? 'X' : post.platform}
                  </span>
                  <span className="capitalize">{post.status.replace('_', ' ')}</span>
                </div>
                <h3 className="font-display text-lg font-semibold text-[#1D241C] mt-2">
                  {post.title}
                </h3>
                <p className="text-sm text-[#5A6357] mt-1.5 line-clamp-3 leading-relaxed flex-1">
                  {post.caption}
                </p>
                <p className="text-xs text-[#737B70] mt-3 tabular-nums">
                  {formatShortDate(post.scheduledFor)}
                  {post.aiGenerated ? ' · AI drafted' : ''}
                </p>
                {post.publishedNote && (
                  <p className="text-xs text-[#3E6436] mt-2">{post.publishedNote}</p>
                )}

                <div className="mt-4 pt-3 border-t border-[#EFECE4] flex flex-wrap items-center gap-2">
                  {post.status === 'draft' && (
                    <button
                      onClick={() => onUpdateStatus(post, 'awaiting_approval')}
                      className="px-3.5 py-1.5 text-xs font-semibold bg-[#F3F0E8] text-[#1D241C] rounded-full hover:bg-[#E7E3D8] transition-colors"
                    >
                      Submit for approval
                    </button>
                  )}
                  {post.status === 'awaiting_approval' && (
                    <button
                      onClick={() => onUpdateStatus(post, 'scheduled')}
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold bg-[#869A7B] hover:bg-[#6F8464] text-white rounded-full transition-colors"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Approve &amp; schedule
                    </button>
                  )}
                  {post.status === 'scheduled' && (
                    <button
                      disabled={busyId === post.id}
                      onClick={() => publishNow(post)}
                      className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-semibold bg-[#DF3B2A] hover:bg-[#C83121] text-white rounded-full transition-colors disabled:opacity-50"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {busyId === post.id ? 'Publishing...' : 'Publish now'}
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      setBusyId(post.id);
                      try {
                        await onSendTelegram(post);
                        setNotice(`Sent "${post.title}" preview to Telegram.`);
                      } catch (err) {
                        setNotice(err instanceof Error ? err.message : 'Telegram send failed.');
                      } finally {
                        setBusyId(null);
                      }
                    }}
                    className="p-2 text-[#6F8464] hover:bg-[#EFF3EC] rounded-full transition-colors ml-auto"
                    title="Send preview to Telegram"
                  >
                    <TelegramMark className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => onDelete(post.id)}
                    className="p-2 text-[#737B70] hover:text-[#DF3B2A] hover:bg-[#FDF1EF] rounded-full transition-colors"
                    title="Delete post"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[640px]">
            <thead>
              <tr className="border-b border-[#E3DFD6] text-xs font-semibold text-[#737B70]">
                <th className="px-5 py-3.5">Post</th>
                <th className="px-4 py-3.5">Platform</th>
                <th className="px-4 py-3.5">Status</th>
                <th className="px-4 py-3.5">Scheduled</th>
                <th className="px-5 py-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFECE4] text-sm">
              {filtered.map((post) => (
                <tr key={post.id} className="hover:bg-[#F9F7F2] transition-colors">
                  <td className="px-5 py-3.5 font-semibold text-[#1D241C] max-w-xs truncate">
                    {post.title}
                  </td>
                  <td className="px-4 py-3.5 text-[#5A6357]">
                    <span className="inline-flex items-center gap-1.5 capitalize">
                      <PlatformIcon platform={post.platform} className="w-3.5 h-3.5 text-[#6F8464]" />
                      {post.platform === 'x' ? 'X' : post.platform}
                    </span>
                  </td>
                  <td className="px-4 py-3.5 text-[#5A6357] capitalize">
                    {post.status.replace('_', ' ')}
                  </td>
                  <td className="px-4 py-3.5 text-[#737B70] tabular-nums text-xs">
                    {formatShortDate(post.scheduledFor)}
                  </td>
                  <td className="px-5 py-3.5 text-right space-x-3">
                    {post.status === 'awaiting_approval' && (
                      <button
                        onClick={() => onUpdateStatus(post, 'scheduled')}
                        className="text-xs font-semibold text-[#6F8464] hover:underline"
                      >
                        Approve
                      </button>
                    )}
                    {post.status === 'scheduled' && (
                      <button
                        onClick={() => publishNow(post)}
                        className="text-xs font-semibold text-[#DF3B2A] hover:underline"
                      >
                        Publish
                      </button>
                    )}
                    <button
                      onClick={() => onDelete(post.id)}
                      className="text-xs text-[#737B70] hover:text-[#DF3B2A] hover:underline"
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </motion.div>
  );
};
