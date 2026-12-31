import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Plus, Trash2 } from 'lucide-react';
import { formatCompactNumber, PLATFORM_LIST, PLATFORMS } from '../lib/platforms';
import { PlatformIcon } from './PlatformIcon';
import { ConnectXButton } from './ConnectXButton';
import { ConnectYouTubeButton } from './ConnectYouTubeButton';
import { ConnectTikTokButton } from './ConnectTikTokButton';
import { FacebookStatusCard } from './FacebookStatusCard';
import { WindsorAccountsCard } from './WindsorAccountsCard';
import type { PlatformId, SocialAccount } from '../types';

interface Props {
  accounts: SocialAccount[];
  onCreate: (input: {
    platform: PlatformId;
    handle: string;
    displayName: string;
    status: SocialAccount['status'];
    followers: number;
    engagementRate: number;
    bestPostWindow: string;
    notes: string;
  }) => Promise<void>;
  onUpdateStatus: (id: string, status: SocialAccount['status']) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const HEATMAP_DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const HEATMAP_SLOTS = ['08:00', '12:00', '16:00', '19:00'];
const HEATMAP_LEVELS: Record<string, number> = {
  'Mon-08:00': 2, 'Mon-12:00': 3, 'Mon-16:00': 2, 'Mon-19:00': 1,
  'Tue-08:00': 3, 'Tue-12:00': 2, 'Tue-16:00': 3, 'Tue-19:00': 3,
  'Wed-08:00': 2, 'Wed-12:00': 3, 'Wed-16:00': 2, 'Wed-19:00': 3,
  'Thu-08:00': 3, 'Thu-12:00': 3, 'Thu-16:00': 2, 'Thu-19:00': 2,
  'Fri-08:00': 2, 'Fri-12:00': 2, 'Fri-16:00': 3, 'Fri-19:00': 2,
  'Sat-08:00': 1, 'Sat-12:00': 2, 'Sat-16:00': 2, 'Sat-19:00': 3,
  'Sun-08:00': 1, 'Sun-12:00': 2, 'Sun-16:00': 3, 'Sun-19:00': 3,
};

export const AccountsView: React.FC<Props> = ({
  accounts,
  onCreate,
  onUpdateStatus,
  onDelete,
}) => {
  const [platform, setPlatform] = useState<PlatformId>('instagram');
  const [handle, setHandle] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [followers, setFollowers] = useState('0');
  const [engagementRate, setEngagementRate] = useState('3.2');
  const [bestPostWindow, setBestPostWindow] = useState('Tue & Thu · 09:30');
  const [saving, setSaving] = useState(false);

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!handle.trim()) return;
    setSaving(true);
    try {
      await onCreate({
        platform,
        handle: handle.trim(),
        displayName: displayName.trim() || PLATFORMS[platform].label,
        status: 'connected',
        followers: Number(followers) || 0,
        engagementRate: Number(engagementRate) || 0,
        bestPostWindow: bestPostWindow.trim(),
        notes: 'Tracked in PulsePilot workspace.',
      });
      setHandle('');
      setDisplayName('');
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
          Social <span className="italic font-normal text-[#6F8464]">Channels</span>
        </h1>
        <p className="text-sm text-[#5A6357] mt-1">
          Manage your connected profiles, monitor audience size, and pick peak posting windows.
        </p>
      </div>

      <FacebookStatusCard />
      <ConnectYouTubeButton />
      <ConnectTikTokButton />
      <ConnectXButton />
      <WindsorAccountsCard />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleAdd} className="lg:col-span-5 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#1D241C]">Add social channel</h2>
          <div>
            <label htmlFor="acc-plat" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Platform</label>
            <select
              id="acc-plat"
              value={platform}
              onChange={(e) => setPlatform(e.target.value as PlatformId)}
              className="w-full px-3 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl"
            >
              {PLATFORM_LIST.map((p) => (
                <option key={p.id} value={p.id}>{p.label}</option>
              ))}
            </select>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-handle" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Handle</label>
              <input
                id="acc-handle"
                required
                value={handle}
                onChange={(e) => setHandle(e.target.value)}
                placeholder="@yourbrand"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl"
              />
            </div>
            <div>
              <label htmlFor="acc-name" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Display name</label>
              <input
                id="acc-name"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Brand Studio"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-foll" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Followers</label>
              <input
                id="acc-foll"
                type="number"
                min={0}
                value={followers}
                onChange={(e) => setFollowers(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl tabular-nums"
              />
            </div>
            <div>
              <label htmlFor="acc-eng" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Engagement %</label>
              <input
                id="acc-eng"
                type="number"
                min={0}
                max={100}
                step="0.1"
                value={engagementRate}
                onChange={(e) => setEngagementRate(e.target.value)}
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl tabular-nums"
              />
            </div>
          </div>
          <div>
            <label htmlFor="acc-win" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Best posting window</label>
            <input
              id="acc-win"
              value={bestPostWindow}
              onChange={(e) => setBestPostWindow(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl"
            />
          </div>
          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-sm font-semibold rounded-full transition-colors disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Adding...' : 'Add channel'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {accounts.length === 0 ? (
              <div className="sm:col-span-2 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-10 text-center">
                <p className="text-sm font-semibold text-[#1D241C]">No social channels added yet</p>
                <p className="text-xs text-[#737B70] mt-1">Add your profiles to track audience reach and posting cadence.</p>
              </div>
            ) : (
              accounts.map((acc) => (
                <div key={acc.id} className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-2xl p-5 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="w-9 h-9 rounded-xl bg-[#EFF3EC] text-[#6F8464] flex items-center justify-center">
                        <PlatformIcon platform={acc.platform} className="w-4 h-4" />
                      </span>
                      <div>
                        <h3 className="font-display text-base font-semibold text-[#1D241C]">{acc.displayName}</h3>
                        <p className="text-xs text-[#737B70]">{acc.handle}</p>
                      </div>
                    </div>
                    <button
                      onClick={() => onDelete(acc.id)}
                      className="p-2 text-[#737B70] hover:text-[#DF3B2A] hover:bg-[#FDF1EF] rounded-full"
                      title="Remove channel"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3 pt-2 border-t border-[#EFECE4]">
                    <div>
                      <p className="text-[11px] text-[#737B70]">Followers</p>
                      <p className="font-display text-xl font-semibold text-[#1D241C] tabular-nums">
                        {formatCompactNumber(acc.followers)}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-[#737B70]">Engagement</p>
                      <p className="font-display text-xl font-semibold text-[#1D241C] tabular-nums">
                        {acc.engagementRate}%
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-between text-xs pt-2 border-t border-[#EFECE4]">
                    <span className="text-[#737B70]">{acc.bestPostWindow}</span>
                    <button
                      onClick={() =>
                        onUpdateStatus(acc.id, acc.status === 'connected' ? 'paused' : 'connected')
                      }
                      className="font-semibold text-[#6F8464] hover:underline capitalize"
                    >
                      {acc.status}
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6">
            <h2 className="font-display text-lg font-semibold text-[#1D241C]">Best-time posting heatmap</h2>
            <p className="text-xs text-[#737B70] mt-0.5 mb-4">
              Recommended weekly engagement windows (deeper sage = stronger audience activity)
            </p>
            <div className="overflow-x-auto">
              <div className="grid grid-cols-8 gap-1.5 min-w-[440px]">
                <div />
                {HEATMAP_DAYS.map((d) => (
                  <div key={d} className="text-[11px] font-medium text-[#737B70] text-center pb-1">{d}</div>
                ))}
                {HEATMAP_SLOTS.map((slot) => (
                  <React.Fragment key={slot}>
                    <div className="text-[11px] text-[#737B70] font-mono tabular-nums self-center">{slot}</div>
                    {HEATMAP_DAYS.map((d) => {
                      const lvl = HEATMAP_LEVELS[`${d}-${slot}`] || 1;
                      const cls =
                        lvl === 3
                          ? 'bg-[#6F8464]'
                          : lvl === 2
                          ? 'bg-[#B4C3AB]'
                          : 'bg-[#EFECE4]';
                      return (
                        <div
                          key={`${d}-${slot}`}
                          className={`h-7 rounded-lg ${cls}`}
                          title={`${d} ${slot} — activity level ${lvl}/3`}
                        />
                      );
                    })}
                  </React.Fragment>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
};
