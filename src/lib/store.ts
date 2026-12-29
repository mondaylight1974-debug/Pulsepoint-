import {
  collection,
  doc,
  addDoc,
  setDoc,
  getDoc,
  getDocs,
  updateDoc,
  deleteDoc,
  query,
  where,
  limit,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { PRESET_MEDIA } from './media';
import type {
  ActivityLog,
  AutomationRule,
  ChatMessage,
  PlatformId,
  PostItem,
  PostStatus,
  ReminderCategory,
  ReminderChannel,
  ReminderItem,
  ReminderStatus,
  SocialAccount,
  UserProfile,
} from '../types';

function clamp(str: string, max: number): string {
  return String(str || '').trim().slice(0, max);
}

// ---------------------------------------------------------------------------
// User Profile
// ---------------------------------------------------------------------------
export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    return snap.exists() ? (snap.data() as UserProfile) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, `users/${uid}`);
  }
}

export async function upsertUserProfile(
  uid: string,
  input: Omit<UserProfile, 'ownerId' | 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const payload = {
    ownerId: uid,
    displayName: clamp(input.displayName || 'Creator', 100),
    brandName: clamp(input.brandName || 'PulsePilot', 80),
    brandVoice: clamp(input.brandVoice, 500),
    defaultTimezone: clamp(input.defaultTimezone || 'UTC', 64),
    telegramHandle: clamp(input.telegramHandle, 64),
    telegramNotifications: Boolean(input.telegramNotifications),
    dailyDigestTime: clamp(input.dailyDigestTime || '09:00', 16),
    updatedAt: serverTimestamp(),
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'users', uid), {
        ...payload,
        createdAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid), {
        displayName: payload.displayName,
        brandName: payload.brandName,
        brandVoice: payload.brandVoice,
        defaultTimezone: payload.defaultTimezone,
        telegramHandle: payload.telegramHandle,
        telegramNotifications: payload.telegramNotifications,
        dailyDigestTime: payload.dailyDigestTime,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, isNew ? OperationType.CREATE : OperationType.UPDATE, `users/${uid}`);
  }
}

// ---------------------------------------------------------------------------
// Activity Logs (immutable)
// ---------------------------------------------------------------------------
export async function logActivity(
  uid: string,
  action: string,
  summary: string,
  entityType: ActivityLog['entityType'],
  source: ActivityLog['source'] = 'web'
): Promise<void> {
  try {
    await addDoc(collection(db, 'activityLogs'), {
      ownerId: uid,
      action: clamp(action, 80),
      summary: clamp(summary, 400),
      entityType,
      source,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn('Activity log skipped:', err);
  }
}

export async function listActivityLogs(uid: string): Promise<ActivityLog[]> {
  try {
    const q = query(
      collection(db, 'activityLogs'),
      where('ownerId', '==', uid),
      limit(40)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ActivityLog, 'id'>) }))
      .sort((a, b) => (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'activityLogs');
  }
}

// ---------------------------------------------------------------------------
// Social Accounts
// ---------------------------------------------------------------------------
export async function listSocialAccounts(uid: string): Promise<SocialAccount[]> {
  try {
    const q = query(collection(db, 'socialAccounts'), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SocialAccount, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'socialAccounts');
  }
}

export async function createSocialAccount(
  uid: string,
  input: {
    platform: PlatformId;
    handle: string;
    displayName: string;
    status: SocialAccount['status'];
    followers: number;
    engagementRate: number;
    bestPostWindow: string;
    notes: string;
  }
): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'socialAccounts'), {
      ownerId: uid,
      platform: input.platform,
      handle: clamp(input.handle, 100),
      displayName: clamp(input.displayName, 100),
      status: input.status,
      followers: Math.max(0, Math.min(1_000_000_000, Math.round(input.followers || 0))),
      engagementRate: Math.max(0, Math.min(100, Number((input.engagementRate || 0).toFixed(2)))),
      bestPostWindow: clamp(input.bestPostWindow, 64),
      notes: clamp(input.notes, 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity(uid, 'Connected account', `Added ${input.platform} channel ${input.handle}`, 'account');
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'socialAccounts');
  }
}

export async function updateSocialAccountStatus(
  uid: string,
  accountId: string,
  status: SocialAccount['status']
): Promise<void> {
  try {
    await updateDoc(doc(db, 'socialAccounts', accountId), {
      status,
      updatedAt: serverTimestamp(),
    });
    await logActivity(uid, 'Updated account', `Set channel status to ${status}`, 'account');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `socialAccounts/${accountId}`);
  }
}

export async function deleteSocialAccount(uid: string, accountId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'socialAccounts', accountId));
    await logActivity(uid, 'Removed account', 'Removed a social channel from the workspace', 'account');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `socialAccounts/${accountId}`);
  }
}

// ---------------------------------------------------------------------------
// Posts
// ---------------------------------------------------------------------------
export async function listPosts(uid: string): Promise<PostItem[]> {
  try {
    const q = query(collection(db, 'posts'), where('ownerId', '==', uid), limit(80));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<PostItem, 'id'>) }))
      .sort((a, b) => (b.updatedAt?.toMillis?.() ?? 0) - (a.updatedAt?.toMillis?.() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'posts');
  }
}

export async function createPost(
  uid: string,
  input: {
    title: string;
    caption: string;
    platform: PlatformId;
    mediaUrl?: string;
    hashtags?: string[];
    status?: PostStatus;
    scheduledFor?: string;
    hookType?: string;
    aiGenerated?: boolean;
    publishedNote?: string;
  },
  source: ActivityLog['source'] = 'web'
): Promise<string> {
  const safeTags = (input.hashtags || [])
    .map((t) => clamp(t.replace(/^#/, ''), 48))
    .filter(Boolean)
    .slice(0, 15);

  try {
    const ref = await addDoc(collection(db, 'posts'), {
      ownerId: uid,
      title: clamp(input.title || 'Untitled post', 140),
      caption: clamp(input.caption || 'Draft caption', 3000),
      platform: input.platform,
      mediaUrl: clamp(input.mediaUrl || '', 500),
      hashtags: safeTags,
      status: input.status || 'draft',
      scheduledFor: clamp(input.scheduledFor || '', 64),
      hookType: clamp(input.hookType || 'Story opener', 64),
      aiGenerated: Boolean(input.aiGenerated),
      publishedNote: clamp(input.publishedNote || '', 500),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity(uid, 'Created post', `Saved "${clamp(input.title, 80)}" for ${input.platform}`, 'post', source);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'posts');
  }
}

export async function updatePost(
  uid: string,
  postId: string,
  patch: Partial<{
    title: string;
    caption: string;
    platform: PlatformId;
    mediaUrl: string;
    hashtags: string[];
    status: PostStatus;
    scheduledFor: string;
    hookType: string;
    publishedNote: string;
  }>
): Promise<void> {
  const safePatch: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.title !== undefined) safePatch.title = clamp(patch.title, 140);
  if (patch.caption !== undefined) safePatch.caption = clamp(patch.caption, 3000);
  if (patch.platform !== undefined) safePatch.platform = patch.platform;
  if (patch.mediaUrl !== undefined) safePatch.mediaUrl = clamp(patch.mediaUrl, 500);
  if (patch.hashtags !== undefined) {
    safePatch.hashtags = patch.hashtags
      .map((t) => clamp(t.replace(/^#/, ''), 48))
      .filter(Boolean)
      .slice(0, 15);
  }
  if (patch.status !== undefined) safePatch.status = patch.status;
  if (patch.scheduledFor !== undefined) safePatch.scheduledFor = clamp(patch.scheduledFor, 64);
  if (patch.hookType !== undefined) safePatch.hookType = clamp(patch.hookType, 64);
  if (patch.publishedNote !== undefined) safePatch.publishedNote = clamp(patch.publishedNote, 500);

  try {
    await updateDoc(doc(db, 'posts', postId), safePatch);
    await logActivity(
      uid,
      patch.status === 'published' ? 'Published post' : 'Updated post',
      patch.status ? `Moved post to ${patch.status.replace('_', ' ')}` : 'Edited post details',
      'post'
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `posts/${postId}`);
  }
}

export async function deletePost(uid: string, postId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'posts', postId));
    await logActivity(uid, 'Deleted post', 'Removed a post from the library', 'post');
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `posts/${postId}`);
  }
}

// ---------------------------------------------------------------------------
// Reminders
// ---------------------------------------------------------------------------
export async function listReminders(uid: string): Promise<ReminderItem[]> {
  try {
    const q = query(collection(db, 'reminders'), where('ownerId', '==', uid), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ReminderItem, 'id'>) }))
      .sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'reminders');
  }
}

export async function createReminder(
  uid: string,
  input: {
    title: string;
    message: string;
    dueAt: string;
    channel: ReminderChannel;
    category: ReminderCategory;
  },
  source: ActivityLog['source'] = 'web'
): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'reminders'), {
      ownerId: uid,
      title: clamp(input.title, 140),
      message: clamp(input.message, 1000),
      dueAt: clamp(input.dueAt || new Date(Date.now() + 3600_000).toISOString(), 64),
      channel: input.channel,
      category: input.category,
      status: 'pending' as ReminderStatus,
      sentToTelegram: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity(uid, 'Added reminder', `Scheduled reminder "${clamp(input.title, 80)}"`, 'reminder', source);
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'reminders');
  }
}

export async function updateReminderStatus(
  uid: string,
  reminderId: string,
  status: ReminderStatus,
  sentToTelegram = false
): Promise<void> {
  try {
    await updateDoc(doc(db, 'reminders', reminderId), {
      status,
      sentToTelegram,
      updatedAt: serverTimestamp(),
    });
    await logActivity(
      uid,
      sentToTelegram ? 'Sent Telegram reminder' : 'Updated reminder',
      `Reminder marked ${status}`,
      'reminder',
      sentToTelegram ? 'telegram' : 'web'
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reminders/${reminderId}`);
  }
}

export async function deleteReminder(uid: string, reminderId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'reminders', reminderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `reminders/${reminderId}`);
  }
}

// ---------------------------------------------------------------------------
// Automations
// ---------------------------------------------------------------------------
export async function listAutomations(uid: string): Promise<AutomationRule[]> {
  try {
    const q = query(collection(db, 'automations'), where('ownerId', '==', uid), limit(30));
    const snap = await getDocs(q);
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<AutomationRule, 'id'>) }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'automations');
  }
}

export async function createAutomation(
  uid: string,
  input: {
    name: string;
    description: string;
    trigger: string;
    action: string;
    platforms: PlatformId[];
    requireApproval: boolean;
  }
): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'automations'), {
      ownerId: uid,
      name: clamp(input.name, 120),
      description: clamp(input.description, 500),
      trigger: clamp(input.trigger, 120),
      action: clamp(input.action, 160),
      platforms: input.platforms.slice(0, 7),
      enabled: true,
      requireApproval: input.requireApproval,
      runCount: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await logActivity(uid, 'Created automation', `Added workflow "${clamp(input.name, 80)}"`, 'automation');
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'automations');
  }
}

export async function toggleAutomation(
  uid: string,
  automationId: string,
  enabled: boolean
): Promise<void> {
  try {
    await updateDoc(doc(db, 'automations', automationId), {
      enabled,
      updatedAt: serverTimestamp(),
    });
    await logActivity(uid, enabled ? 'Enabled automation' : 'Paused automation', 'Updated automation switch', 'automation');
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `automations/${automationId}`);
  }
}

export async function deleteAutomation(uid: string, automationId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'automations', automationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `automations/${automationId}`);
  }
}

// ---------------------------------------------------------------------------
// Chat History
// ---------------------------------------------------------------------------
export async function listChatMessages(uid: string): Promise<ChatMessage[]> {
  try {
    const q = query(collection(db, 'chatMessages'), where('ownerId', '==', uid), limit(60));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, 'id'>) }))
      .sort((a, b) => (a.createdAt?.toMillis?.() ?? 0) - (b.createdAt?.toMillis?.() ?? 0));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'chatMessages');
  }
}

export async function addChatMessage(
  uid: string,
  role: 'user' | 'assistant',
  content: string,
  channel: 'web' | 'telegram' = 'web',
  actionSummary = ''
): Promise<string> {
  try {
    const ref = await addDoc(collection(db, 'chatMessages'), {
      ownerId: uid,
      role,
      channel,
      content: clamp(content, 4000),
      actionSummary: clamp(actionSummary, 240),
      createdAt: serverTimestamp(),
    });
    return ref.id;
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, 'chatMessages');
  }
}

// ---------------------------------------------------------------------------
// Explicit User-Triggered Starter Workspace Seed (<= 10 docs total)
// ---------------------------------------------------------------------------
export async function seedStarterWorkspace(uid: string): Promise<void> {
  const batch = writeBatch(db);
  const now = new Date();
  const inHours = (h: number) => new Date(now.getTime() + h * 3600_000).toISOString();

  // 3 social accounts
  const accounts = [
    {
      platform: 'instagram',
      handle: '@pulsepilot.studio',
      displayName: 'PulsePilot Studio',
      status: 'connected',
      followers: 24800,
      engagementRate: 4.8,
      bestPostWindow: 'Tue & Thu · 09:30',
      notes: 'Primary visual brand showcase and Reels funnel.',
    },
    {
      platform: 'x',
      handle: '@pulsepilot_hq',
      displayName: 'PulsePilot HQ',
      status: 'connected',
      followers: 11200,
      engagementRate: 3.4,
      bestPostWindow: 'Mon & Wed · 12:00',
      notes: 'Daily creator workflows and short threads.',
    },
    {
      platform: 'tiktok',
      handle: '@pulsepilot',
      displayName: 'PulsePilot Official',
      status: 'pending',
      followers: 18400,
      engagementRate: 6.2,
      bestPostWindow: 'Fri · 18:00',
      notes: 'Short-form behind-the-scenes clips.',
    },
  ];
  for (const a of accounts) {
    batch.set(doc(collection(db, 'socialAccounts')), {
      ...a,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 3 sample posts using our generated high-res studio photography
  const posts = [
    {
      title: 'Minimal Audio Launch Teaser',
      caption: 'Sound designed for deep work mornings. Built without clutter, tuned for clarity. Full studio drop opens Thursday — drop a comment if you want early access.',
      platform: 'instagram',
      mediaUrl: PRESET_MEDIA[0].url,
      hashtags: ['productdesign', 'minimalstudio', 'launchday', 'creatorsetup'],
      status: 'awaiting_approval',
      scheduledFor: inHours(18),
      hookType: 'Curiosity teaser',
      aiGenerated: true,
      publishedNote: '',
    },
    {
      title: 'Morning Workflow Reset Thread',
      caption: 'My 15-minute social content ritual before checking email:\n1. Batch hooks for 3 days\n2. Queue visuals in the calendar\n3. Approve drafts from Telegram\nSimple beats frantic every single week.',
      platform: 'x',
      mediaUrl: PRESET_MEDIA[1].url,
      hashtags: ['contentstrategy', 'solopreneur', 'workflow'],
      status: 'scheduled',
      scheduledFor: inHours(30),
      hookType: 'Numbered framework',
      aiGenerated: true,
      publishedNote: '',
    },
    {
      title: 'Brand Consistency Note',
      caption: 'Great social presence is architectural: clean lines, recognizable rhythm, and zero panic posting at midnight. Plan the frame once, then let automation handle the timing.',
      platform: 'linkedin',
      mediaUrl: PRESET_MEDIA[2].url,
      hashtags: ['brandbuilding', 'marketingops', 'socialmedia'],
      status: 'draft',
      scheduledFor: inHours(54),
      hookType: 'Contrarian insight',
      aiGenerated: false,
      publishedNote: '',
    },
  ];
  for (const p of posts) {
    batch.set(doc(collection(db, 'posts')), {
      ...p,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 2 smart reminders
  const reminders = [
    {
      title: 'Approve Thursday launch post',
      message: 'Review the Instagram launch caption and send the Telegram approval before 9:00 AM.',
      dueAt: inHours(10),
      channel: 'both',
      category: 'post',
      status: 'pending',
      sentToTelegram: false,
    },
    {
      title: 'Reply to first-hour comments',
      message: 'Engage with early comments after the Morning Workflow Reset thread goes live.',
      dueAt: inHours(31),
      channel: 'telegram',
      category: 'engagement',
      status: 'pending',
      sentToTelegram: false,
    },
  ];
  for (const r of reminders) {
    batch.set(doc(collection(db, 'reminders')), {
      ...r,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  // 2 automation rules
  const automations = [
    {
      name: 'Morning Telegram Brief',
      description: 'Summarizes scheduled posts and pending approvals for your Telegram chat every morning.',
      trigger: 'Daily at 08:30',
      action: 'Send Telegram digest with approval prompts',
      platforms: ['instagram', 'x', 'tiktok'],
      enabled: true,
      requireApproval: true,
      runCount: 12,
    },
    {
      name: 'Cross-Platform Repurposer',
      description: 'Turns every approved Instagram draft into concise X and LinkedIn variations.',
      trigger: 'When an Instagram post is approved',
      action: 'Generate native X + LinkedIn drafts via Gemini AI',
      platforms: ['instagram', 'x', 'linkedin'],
      enabled: true,
      requireApproval: true,
      runCount: 7,
    },
  ];
  for (const rule of automations) {
    batch.set(doc(collection(db, 'automations')), {
      ...rule,
      ownerId: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
    await logActivity(uid, 'Loaded starter kit', 'Added 3 channels, 3 posts, 2 reminders, and 2 automations', 'settings');
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'starter-seed');
  }
}
