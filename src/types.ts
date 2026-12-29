import { Timestamp } from 'firebase/firestore';

export type PlatformId =
  | 'instagram'
  | 'tiktok'
  | 'youtube'
  | 'x'
  | 'linkedin'
  | 'facebook'
  | 'threads';

export type PostStatus =
  | 'draft'
  | 'awaiting_approval'
  | 'scheduled'
  | 'published'
  | 'archived';

export type ReminderStatus = 'pending' | 'sent' | 'completed' | 'dismissed';
export type ReminderChannel = 'telegram' | 'workspace' | 'both';
export type ReminderCategory = 'post' | 'engagement' | 'campaign' | 'review';

export interface UserProfile {
  ownerId: string;
  displayName: string;
  brandName: string;
  brandVoice: string;
  defaultTimezone: string;
  telegramHandle: string;
  telegramNotifications: boolean;
  dailyDigestTime: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface SocialAccount {
  id: string;
  ownerId: string;
  platform: PlatformId;
  handle: string;
  displayName: string;
  status: 'connected' | 'pending' | 'paused';
  followers: number;
  engagementRate: number;
  bestPostWindow: string;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface PostItem {
  id: string;
  ownerId: string;
  title: string;
  caption: string;
  platform: PlatformId;
  mediaUrl: string;
  hashtags: string[];
  status: PostStatus;
  scheduledFor: string;
  hookType: string;
  aiGenerated: boolean;
  publishedNote: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ReminderItem {
  id: string;
  ownerId: string;
  title: string;
  message: string;
  dueAt: string;
  channel: ReminderChannel;
  category: ReminderCategory;
  status: ReminderStatus;
  sentToTelegram: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AutomationRule {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  trigger: string;
  action: string;
  platforms: PlatformId[];
  enabled: boolean;
  requireApproval: boolean;
  runCount: number;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ChatMessage {
  id: string;
  ownerId: string;
  role: 'user' | 'assistant';
  channel: 'web' | 'telegram';
  content: string;
  actionSummary: string;
  createdAt?: Timestamp;
}

export interface ActivityLog {
  id: string;
  ownerId: string;
  action: string;
  summary: string;
  entityType: 'post' | 'reminder' | 'account' | 'automation' | 'telegram' | 'ai' | 'settings';
  source: 'web' | 'ai' | 'telegram';
  createdAt?: Timestamp;
}

export interface SuggestedAction {
  type: 'create_post' | 'create_reminder' | 'send_telegram';
  title?: string;
  caption?: string;
  platform?: PlatformId;
  dueAt?: string;
  hashtags?: string[];
}

export interface ImageEditSettings {
  brightness: number;
  contrast: number;
  saturation: number;
  warmth: number;
  preset: 'none' | 'sage' | 'editorial' | 'bw' | 'warm' | 'crisp';
  aspectRatio: 'original' | '1:1' | '4:5' | '16:9' | '9:16';
  overlayText: string;
}

export interface TelegramMediaItem {
  id: string;
  fileId: string;
  mediaType: 'photo' | 'video';
  caption: string;
  parsedTitle: string;
  targetPlatforms: string[];
  intent: string;
  editSettings: ImageEditSettings;
  status: 'ready' | 'approved' | 'published';
  sender: string;
  createdAt: string;
}

export interface PublishAllReceipt {
  platform: string;
  published: boolean;
  note: string;
}

export type AppRoute =
  | 'overview'
  | 'studio'
  | 'calendar'
  | 'assistant'
  | 'telegram'
  | 'reminders'
  | 'automations'
  | 'accounts'
  | 'settings';
