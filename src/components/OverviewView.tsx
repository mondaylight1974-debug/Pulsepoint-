import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Bell,
  CalendarDays,
  CheckCircle2,
  Image as ImageIcon,
  PenTool,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { APP_IMAGES } from '../lib/media';
import { formatCompactNumber, formatShortDate, isSafeImageUrl } from '../lib/platforms';
import { PlatformIcon, TelegramMark } from './PlatformIcon';
import type {
  ActivityLog,
  AppRoute,
  AutomationRule,
  PostItem,
  ReminderItem,
  SocialAccount,
} from '../types';

interface Props {
  brandName: string;
  accounts: SocialAccount[];
  posts: PostItem[];
  reminders: ReminderItem[];
  automations: AutomationRule[];
  logs: ActivityLog[];
  onNavigate: (route: AppRoute) => void;
  onSeedStarter: () => Promise<void>;
  seeding: boolean;
}

const CHART_DATA = [
  { day: 'Mon', reach: 4200 },
  { day: 'Tue', reach: 6800 },
  { day: 'Wed', reach: 5400 },
  { day: 'Thu', reach: 8900 },
  { day: 'Fri', reach: 7600 },
  { day: 'Sat', reach: 6100 },
  { day: 'Sun', reach: 9400 },
];

const QUICK_SLOTS = [
  { time: '09:30', channel: 'IG' },
  { time: '12:00', channel: 'X' },
  { time: '15:00', channel: 'YT' },
  { time: '17:30', channel: 'FB' },
  { time: '19:00', channel: 'TT' },
  { time: '20:30', channel: 'LI' },
];

export const OverviewView: React.FC<Props> = ({
  brandName,
  accounts,
  posts,
  reminders,
  automations,
  logs,
  onNavigate,
  onSeedStarter,
  seeding,
}) => {
  const [activeSlot, setActiveSlot] = useState('12:00');
  const totalFollowers = accounts.reduce((acc, a) => acc + (a.followers || 0), 0);
  const scheduledCount = posts.filter((p) => p.status === 'scheduled').length;
  const awaitingCount = posts.filter((p) => p.status === 'awaiting_approval').length;
  const pendingReminders = reminders.filter((r) => r.status === 'pending');
  const activeAutomations = automations.filter((a) => a.enabled).length;
  const upcomingPosts = posts.filter((p) => p.status !== 'archived').slice(0, 3);
  const isEmpty = accounts.length === 0 && posts.length === 0 && reminders.length === 0;

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-8"
    >
      {/* Signature Sage Olive Hero with Floating Queue Slots Card */}
      <section className="relative rounded-[24px] overflow-hidden bg-[#869A7B] text-[#FAF8F4] grid grid-cols-1 lg:grid-cols-12 min-h-[340px]">
        <div className="lg:col-span-7 p-8 sm:p-10 flex flex-col justify-center relative z-10">
          <p className="text-[11px] uppercase tracking-[0.16em] font-semibold text-[#EDF1EA]">
            {brandName} · Command overview
          </p>
          <h1 className="font-display text-3xl sm:text-4xl lg:text-[2.9rem] leading-[1.07] font-medium mt-3">
            Content worth <span className="italic font-normal">shipping</span> every day.
          </h1>
          <p className="text-sm sm:text-base text-[#F2F4EF]/90 mt-4 max-w-xl leading-relaxed">
            Send a photo or video to Telegram, ask AI to polish or edit it in plain English, and publish across your channels with zero stress.
          </p>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              onClick={() => onNavigate('studio')}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-sm font-semibold rounded-full transition-colors"
            >
              <PenTool className="w-4 h-4" />
              Create &amp; edit post
            </button>
            <button
              onClick={() => onNavigate('telegram')}
              className="inline-flex items-center gap-2 px-5 py-2.5 border border-white/45 text-white hover:bg-white/10 text-sm font-medium rounded-full transition-colors"
            >
              <TelegramMark className="w-4 h-4" />
              Telegram inbox
            </button>
            {isEmpty && (
              <button
                onClick={onSeedStarter}
                disabled={seeding}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#FFFEFB] text-[#1D241C] text-xs font-semibold rounded-full hover:bg-white transition-colors disabled:opacity-60"
              >
                <Sparkles className="w-3.5 h-3.5 text-[#DF3B2A]" />
                {seeding ? 'Loading...' : 'Load starter kit'}
              </button>
            )}
          </div>
        </div>

        <div className="lg:col-span-5 relative min-h-[240px] flex items-center justify-center p-6">
          <img
            src={APP_IMAGES.heroStudio}
            alt="Creator workspace"
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover mix-blend-multiply opacity-55"
          />
          <div className="relative z-10 w-full max-w-[320px] bg-[#FFFEFB] text-[#1D241C] rounded-2xl p-4 shadow-[0_20px_50px_rgba(29,36,28,0.22)]">
            <div className="flex items-center justify-between mb-3">
              <h2 className="font-display text-sm font-semibold">Today&apos;s windows</h2>
              <span className="text-[11px] font-medium text-[#6F8464]">
                {activeAutomations} active rules
              </span>
            </div>
            <div className="grid grid-cols-3 gap-2">
              {QUICK_SLOTS.map((s) => {
                const selected = activeSlot === s.time;
                return (
                  <button
                    key={s.time}
                    type="button"
                    onClick={() => setActiveSlot(s.time)}
                    className={`py-2 px-1 rounded-xl border text-center transition-all ${
                      selected
                        ? 'bg-[#1D241C] text-white border-[#1D241C]'
                        : 'bg-[#F9F7F2] text-[#1D241C] border-[#E3DFD6] hover:border-[#1D241C]'
                    }`}
                  >
                    <span className="block font-mono text-[11px] font-semibold tabular-nums">{s.time}</span>
                    <span className={`block text-[9px] mt-0.5 ${selected ? 'text-white/80' : 'text-[#5A6357]'}`}>{s.channel}</span>
                  </button>
                );
              })}
            </div>
            <button
              onClick={() => onNavigate('calendar')}
              className="mt-3 w-full py-2 text-xs font-semibold text-[#DF3B2A] hover:underline"
            >
              Open queue ({scheduledCount} scheduled · {awaitingCount} review) →
            </button>
          </div>
        </div>
      </section>

      {/* 4-column editorial KPI strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Audience tracked',
            value: totalFollowers > 0 ? formatCompactNumber(totalFollowers) : '0',
            sub: `${accounts.length} channels`,
            icon: Users,
          },
          {
            label: 'Scheduled drops',
            value: String(scheduledCount),
            sub: `${awaitingCount} waiting approval`,
            icon: CalendarDays,
          },
          {
            label: 'Open reminders',
            value: String(pendingReminders.length),
            sub: 'Web & Telegram alerts',
            icon: Bell,
          },
          {
            label: 'Saved posts',
            value: String(posts.length),
            sub: `${posts.filter((p) => p.aiGenerated).length} AI drafted`,
            icon: CheckCircle2,
          },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <div key={item.label} className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[#5A6357]">{item.label}</span>
                <Icon className="w-4 h-4 text-[#869A7B]" />
              </div>
              <p className="font-display text-3xl font-semibold text-[#1D241C] mt-3 tabular-nums">
                {item.value}
              </p>
              <p className="text-xs text-[#737B70] mt-1">{item.sub}</p>
            </div>
          );
        })}
      </section>

      {/* Content Gallery echoing reference's bottom 3-card row */}
      <section>
        <div className="flex items-end justify-between mb-5">
          <div>
            <p className="text-[11px] uppercase tracking-[0.16em] font-semibold text-[#6F8464]">
              Ready to ship
            </p>
            <h2 className="font-display text-2xl sm:text-3xl font-semibold text-[#1D241C] mt-1">
              Your queue, <span className="italic font-normal">visual</span> first.
            </h2>
          </div>
          <button
            onClick={() => onNavigate('calendar')}
            className="text-xs font-semibold text-[#DF3B2A] hover:underline inline-flex items-center gap-1 whitespace-nowrap"
          >
            View all posts
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {upcomingPosts.length === 0 ? (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {[
              { img: APP_IMAGES.productLaunch, title: 'Send photo to Telegram', sub: 'Reply “post to all” to queue everywhere.' },
              { img: APP_IMAGES.coffeeCreator, title: 'Edit in plain English', sub: 'Ask Gemini to brighten, warm, or crop.' },
              { img: APP_IMAGES.cityArchitecture, title: 'Approve & schedule', sub: 'Keep full control before anything goes live.' },
            ].map((demo) => (
              <div
                key={demo.title}
                onClick={() => onNavigate('studio')}
                className="group cursor-pointer"
              >
                <div className="aspect-[4/3] rounded-2xl overflow-hidden bg-[#E9EFE5]">
                  <img src={demo.img} alt={demo.title} referrerPolicy="no-referrer" className="w-full h-full object-cover sage-photo group-hover:scale-[1.04]" />
                </div>
                <h3 className="font-display text-base font-semibold text-[#1D241C] mt-3">{demo.title}</h3>
                <p className="text-xs text-[#5A6357] mt-1">{demo.sub}</p>
              </div>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {upcomingPosts.map((post) => (
              <article
                key={post.id}
                onClick={() => onNavigate('calendar')}
                className="group cursor-pointer"
              >
                <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-[#E9EFE5]">
                  {isSafeImageUrl(post.mediaUrl) ? (
                    <img
                      src={post.mediaUrl}
                      alt={post.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover sage-photo group-hover:scale-[1.04]"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[#6F8464]">
                      <ImageIcon className="w-8 h-8" />
                    </div>
                  )}
                  {post.status === 'awaiting_approval' && (
                    <span className="absolute top-3 left-3 px-2.5 py-1 text-[10px] font-semibold bg-[#DF3B2A] text-white rounded-full">
                      Needs review
                    </span>
                  )}
                </div>
                <div className="mt-3 flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#1D241C] truncate">
                    {post.title}
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#6F8464] capitalize shrink-0">
                    <PlatformIcon platform={post.platform} className="w-3 h-3" />
                    {post.platform === 'x' ? 'X' : post.platform}
                  </span>
                </div>
                <p className="text-xs text-[#5A6357] mt-1 line-clamp-2">{post.caption}</p>
                <p className="text-[11px] text-[#737B70] mt-1.5 tabular-nums">
                  {formatShortDate(post.scheduledFor)}
                </p>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* Chart + Reminders + Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#FFFEFB] border border-[#E3DFD6] rounded-2xl p-6">
          <div className="flex items-start justify-between gap-4 mb-5">
            <div>
              <h2 className="font-display text-xl font-semibold text-[#1D241C]">
                Weekly momentum
              </h2>
              <p className="text-xs text-[#5A6357] mt-0.5">
                Illustrative pacing preview across channels
              </p>
            </div>
            <button
              onClick={() => onNavigate('accounts')}
              className="text-xs font-semibold text-[#1D241C] hover:text-[#DF3B2A] transition-colors"
            >
              Manage channels →
            </button>
          </div>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={CHART_DATA} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <defs>
                  <linearGradient id="sageGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#6F8464" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#6F8464" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#ECE8DF" vertical={false} />
                <XAxis dataKey="day" tick={{ fontSize: 12, fill: '#5A6357' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 12, fill: '#5A6357' }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 12,
                    border: '1px solid #E3DFD6',
                    backgroundColor: '#FFFEFB',
                    fontSize: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="reach"
                  name="Reach"
                  stroke="#6F8464"
                  strokeWidth={2.5}
                  fill="url(#sageGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="lg:col-span-5 bg-[#FFFEFB] border border-[#E3DFD6] rounded-2xl p-6 flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="font-display text-xl font-semibold text-[#1D241C]">Activity &amp; reminders</h2>
            <button
              onClick={() => onNavigate('reminders')}
              className="text-xs font-semibold text-[#DF3B2A] hover:underline"
            >
              See all
            </button>
          </div>

          <div className="divide-y divide-[#EFECE4] flex-1">
            {pendingReminders.slice(0, 2).map((r) => (
              <div key={r.id} className="py-3 first:pt-0">
                <p className="text-sm font-medium text-[#1D241C]">{r.title}</p>
                <p className="text-xs text-[#5A6357] mt-0.5 tabular-nums">
                  Reminder · {formatShortDate(r.dueAt)}
                </p>
              </div>
            ))}
            {logs.slice(0, 3).map((l) => (
              <div key={l.id} className="py-3">
                <p className="text-xs font-semibold text-[#1D241C]">{l.action}</p>
                <p className="text-xs text-[#5A6357] mt-0.5 line-clamp-1">{l.summary}</p>
              </div>
            ))}
            {pendingReminders.length === 0 && logs.length === 0 && (
              <p className="text-xs text-[#5A6357] py-8 text-center">
                Actions from Telegram, AI Studio, and reminders will stream here live.
              </p>
            )}
          </div>

          <button
            onClick={() => onNavigate('assistant')}
            className="mt-4 w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#1D241C] text-white text-xs font-semibold rounded-full hover:bg-[#2E382C] transition-colors"
          >
            <Send className="w-3.5 h-3.5" />
            Chat with AI Strategist
          </button>
        </div>
      </section>
    </motion.div>
  );
};
