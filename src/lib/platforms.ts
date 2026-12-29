import type { PlatformId } from '../types';

export interface PlatformMeta {
  id: PlatformId;
  label: string;
  shortLabel: string;
  accent: string;
  bgTint: string;
  charLimit: number;
  bestTimes: string[];
  aspectHint: string;
}

export const PLATFORMS: Record<PlatformId, PlatformMeta> = {
  instagram: {
    id: 'instagram',
    label: 'Instagram',
    shortLabel: 'IG',
    accent: '#E1306C',
    bgTint: 'rgba(225, 48, 108, 0.10)',
    charLimit: 2200,
    bestTimes: ['Tue 09:00', 'Thu 11:30', 'Sun 18:00'],
    aspectHint: '4:5 or 1:1',
  },
  tiktok: {
    id: 'tiktok',
    label: 'TikTok',
    shortLabel: 'TT',
    accent: '#0F172A',
    bgTint: 'rgba(15, 23, 42, 0.08)',
    charLimit: 2200,
    bestTimes: ['Tue 19:00', 'Wed 20:00', 'Fri 17:30'],
    aspectHint: '9:16 vertical',
  },
  youtube: {
    id: 'youtube',
    label: 'YouTube',
    shortLabel: 'YT',
    accent: '#DC2626',
    bgTint: 'rgba(220, 38, 38, 0.09)',
    charLimit: 5000,
    bestTimes: ['Thu 15:00', 'Sat 10:00', 'Sun 14:00'],
    aspectHint: '16:9 or 9:16',
  },
  x: {
    id: 'x',
    label: 'X / Twitter',
    shortLabel: 'X',
    accent: '#111827',
    bgTint: 'rgba(17, 24, 39, 0.08)',
    charLimit: 280,
    bestTimes: ['Mon 08:30', 'Wed 12:00', 'Thu 09:00'],
    aspectHint: '16:9 or text',
  },
  linkedin: {
    id: 'linkedin',
    label: 'LinkedIn',
    shortLabel: 'IN',
    accent: '#0A66C2',
    bgTint: 'rgba(10, 102, 194, 0.09)',
    charLimit: 3000,
    bestTimes: ['Tue 08:00', 'Wed 10:00', 'Thu 08:30'],
    aspectHint: '4:5 or 1.91:1',
  },
  facebook: {
    id: 'facebook',
    label: 'Facebook',
    shortLabel: 'FB',
    accent: '#1877F2',
    bgTint: 'rgba(24, 119, 242, 0.09)',
    charLimit: 2500,
    bestTimes: ['Mon 13:00', 'Wed 14:00', 'Fri 11:00'],
    aspectHint: '1:1 or 16:9',
  },
  threads: {
    id: 'threads',
    label: 'Threads',
    shortLabel: 'TH',
    accent: '#18181B',
    bgTint: 'rgba(24, 24, 27, 0.08)',
    charLimit: 500,
    bestTimes: ['Tue 09:30', 'Thu 12:30', 'Sat 10:00'],
    aspectHint: 'Text or 4:5',
  },
};

export const PLATFORM_LIST: PlatformMeta[] = Object.values(PLATFORMS);

// Format numbers cleanly with tabular discipline
export function formatCompactNumber(num: number): string {
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(1)}M`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(1)}K`;
  return String(num);
}

export function formatShortDate(iso: string): string {
  if (!iso) return 'Unscheduled';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

// Validate image URLs before rendering to block unsafe schemes
export function isSafeImageUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/')) return true;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
