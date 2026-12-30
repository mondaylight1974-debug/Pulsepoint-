import React, { useCallback, useEffect, useState } from 'react';
import { AnimatePresence, MotionConfig } from 'framer-motion';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  Bell,
  CalendarDays,
  Home,
  LogOut,
  Menu,
  MessageSquare,
  PenTool,
  Settings,
  Share2,
  Workflow,
  X,
} from 'lucide-react';
import { auth, testFirestoreConnection } from './lib/firebase';
import { restoreOAuthVaultFromFirestore } from './lib/oauthVault';
import {
  addChatMessage,
  createAutomation,
  createPost,
  createReminder,
  createSocialAccount,
  deleteAutomation,
  deletePost,
  deleteReminder,
  deleteSocialAccount,
  getUserProfile,
  listActivityLogs,
  listAutomations,
  listChatMessages,
  listPosts,
  listReminders,
  listSocialAccounts,
  logActivity,
  seedStarterWorkspace,
  toggleAutomation,
  updatePost,
  updateReminderStatus,
  updateSocialAccountStatus,
  upsertUserProfile,
} from './lib/store';
import { AuthGate } from './components/AuthGate';
import { OverviewView } from './components/OverviewView';
import { PostStudioView } from './components/PostStudioView';
import { CalendarView } from './components/CalendarView';
import { AssistantView } from './components/AssistantView';
import { TelegramHubView } from './components/TelegramHubView';
import { RemindersView } from './components/RemindersView';
import { AutomationsView } from './components/AutomationsView';
import { AccountsView } from './components/AccountsView';
import { SettingsView } from './components/SettingsView';
import { TelegramMark } from './components/PlatformIcon';
import type {
  ActivityLog,
  AppRoute,
  AutomationRule,
  ChatMessage,
  PlatformId,
  PostItem,
  PostStatus,
  ReminderItem,
  SocialAccount,
  SuggestedAction,
  TelegramMediaItem,
  UserProfile,
} from './types';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: React.FC<{ className?: string }>;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', icon: Home },
  { id: 'studio', label: 'AI Studio', icon: PenTool },
  { id: 'calendar', label: 'Content Queue', icon: CalendarDays },
  { id: 'assistant', label: 'AI Strategist', icon: MessageSquare },
  { id: 'telegram', label: 'Telegram Hub', icon: TelegramMark },
  { id: 'reminders', label: 'Reminders', icon: Bell },
  { id: 'automations', label: 'Automations', icon: Workflow },
  { id: 'accounts', label: 'Channels', icon: Share2 },
  { id: 'settings', label: 'Settings', icon: Settings },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [route, setRoute] = useState<AppRoute>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [accounts, setAccounts] = useState<SocialAccount[]>([]);
  const [posts, setPosts] = useState<PostItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [automations, setAutomations] = useState<AutomationRule[]>([]);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [seeding, setSeeding] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [editorSeed, setEditorSeed] = useState<TelegramMediaItem | null>(null);

  useEffect(() => {
    let settled = false;
    const fallbackTimer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        setAuthReady(true);
      }
    }, 6000);

    void testFirestoreConnection().catch(() => {});
    const unsub = onAuthStateChanged(
      auth,
      (nextUser) => {
        settled = true;
        window.clearTimeout(fallbackTimer);
        setUser(nextUser);
        setAuthReady(true);
      },
      (err) => {
        console.error('Auth listener error:', err);
        settled = true;
        window.clearTimeout(fallbackTimer);
        setAuthReady(true);
      }
    );
    return () => {
      window.clearTimeout(fallbackTimer);
      unsub();
    };
  }, []);

  const refreshWorkspace = useCallback(async (uid: string) => {
    setLoadingData(true);
    try {
      const [p, acc, pst, rem, aut, msg, lg] = await Promise.all([
        getUserProfile(uid),
        listSocialAccounts(uid),
        listPosts(uid),
        listReminders(uid),
        listAutomations(uid),
        listChatMessages(uid),
        listActivityLogs(uid),
      ]);
      setProfile(p);
      setAccounts(acc);
      setPosts(pst);
      setReminders(rem);
      setAutomations(aut);
      setMessages(msg);
      setLogs(lg);
    } catch (err) {
      console.error('Failed to load workspace data:', err);
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    if (authReady && user) {
      refreshWorkspace(user.uid);
      void restoreOAuthVaultFromFirestore(user);
    }
  }, [authReady, user, refreshWorkspace]);

  async function sendTelegramRaw(text: string) {
    const res = await fetch('/api/telegram/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Telegram message could not be sent.');
    if (user) {
      await logActivity(user.uid, 'Sent Telegram message', text.slice(0, 140), 'telegram', 'telegram');
      setLogs(await listActivityLogs(user.uid));
    }
  }

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F9F7F2] flex items-center justify-center">
        <div className="text-sm font-medium text-[#5A6357]">Loading workspace...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <MotionConfig reducedMotion="user">
        <AuthGate />
      </MotionConfig>
    );
  }

  const brandName = profile?.brandName || 'PulsePilot';
  const brandVoice = profile?.brandVoice || 'Sharp, warm, clear, modern.';
  const currentNav = NAV_ITEMS.find((n) => n.id === route) || NAV_ITEMS[0];

  function handleNavigate(next: AppRoute) {
    setRoute(next);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen bg-[#F9F7F2] text-[#1D241C] flex">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:flex lg:flex-col w-60 shrink-0 bg-[#FFFEFB] border-r border-[#E3DFD6] sticky top-0 h-screen">
          <div className="px-5 py-5 border-b border-[#EFECE4]">
            <button
              onClick={() => handleNavigate('overview')}
              className="font-display italic text-2xl font-semibold tracking-tight text-[#1D241C] whitespace-nowrap"
            >
              {brandName}
            </button>
          </div>

          <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = route === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-xl transition-all whitespace-nowrap ${
                    active
                      ? 'bg-[#869A7B] text-white'
                      : 'text-[#5A6357] hover:bg-[#F3F0E8] hover:text-[#1D241C]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-[#EFECE4] space-y-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#1D241C] truncate">
                {user.displayName || profile?.displayName || 'Workspace Owner'}
              </p>
              <p className="text-[11px] text-[#737B70] truncate">{user.email}</p>
            </div>
            <button
              onClick={() => signOut(auth)}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#5A6357] hover:text-[#1D241C] hover:bg-[#F3F0E8] rounded-xl transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex">
            <div
              className="fixed inset-0 bg-[#1D241C]/45"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative z-10 w-64 max-w-[80vw] bg-[#FFFEFB] h-full flex flex-col border-r border-[#E3DFD6] p-4">
              <div className="flex items-center justify-between pb-4 border-b border-[#EFECE4]">
                <span className="font-display italic text-xl font-semibold text-[#1D241C]">{brandName}</span>
                <button
                  onClick={() => setMobileMenuOpen(false)}
                  className="p-1.5 text-[#5A6357] hover:text-[#1D241C]"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <nav className="flex-1 py-3 space-y-1 overflow-y-auto">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = route === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleNavigate(item.id)}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-xl ${
                        active ? 'bg-[#869A7B] text-white' : 'text-[#5A6357] hover:bg-[#F3F0E8]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </button>
                  );
                })}
              </nav>
              <button
                onClick={() => signOut(auth)}
                className="mt-auto inline-flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-medium text-[#5A6357] bg-[#F3F0E8] rounded-xl"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign out
              </button>
            </div>
          </div>
        )}

        {/* Main Content Area */}
        <div className="flex-1 min-w-0 flex flex-col">
          <header className="sticky top-0 z-30 h-16 bg-[#F9F7F2]/90 backdrop-blur-md border-b border-[#E3DFD6] px-5 sm:px-8 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3 min-w-0">
              <button
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden p-1.5 -ml-1.5 text-[#5A6357] hover:text-[#1D241C]"
                aria-label="Open menu"
              >
                <Menu className="w-5 h-5" />
              </button>
              <div className="flex items-center gap-2 text-sm min-w-0">
                <span className="text-[#737B70] hidden sm:inline">{brandName}</span>
                <span className="text-[#C8C3B8] hidden sm:inline">/</span>
                <span className="font-display font-semibold text-[#1D241C] truncate">{currentNav.label}</span>
              </div>
            </div>

            <button
              onClick={() => handleNavigate('studio')}
              className="inline-flex items-center gap-2 px-4 py-2 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0"
            >
              <PenTool className="w-3.5 h-3.5" />
              New post
            </button>
          </header>

          <main className="flex-1 max-w-7xl w-full mx-auto px-5 sm:px-8 py-7">
            {loadingData && posts.length === 0 && accounts.length === 0 ? (
              <div className="py-12 text-sm text-[#5A6357]">Syncing your Firebase workspace...</div>
            ) : (
              <AnimatePresence mode="wait">
                {route === 'overview' && (
                  <OverviewView
                    key="overview"
                    brandName={brandName}
                    accounts={accounts}
                    posts={posts}
                    reminders={reminders}
                    automations={automations}
                    logs={logs}
                    onNavigate={handleNavigate}
                    seeding={seeding}
                    onSeedStarter={async () => {
                      setSeeding(true);
                      try {
                        await seedStarterWorkspace(user.uid);
                        await refreshWorkspace(user.uid);
                      } finally {
                        setSeeding(false);
                      }
                    }}
                  />
                )}

                {route === 'studio' && (
                  <PostStudioView
                    key="studio"
                    brandVoice={brandVoice}
                    editorSeed={editorSeed}
                    onClearEditorSeed={() => setEditorSeed(null)}
                    onSendTelegramPreview={sendTelegramRaw}
                    onSavePost={async (input) => {
                      await createPost(user.uid, input, input.aiGenerated ? 'ai' : 'web');
                      const [nextPosts, nextLogs] = await Promise.all([
                        listPosts(user.uid),
                        listActivityLogs(user.uid),
                      ]);
                      setPosts(nextPosts);
                      setLogs(nextLogs);
                    }}
                  />
                )}

                {route === 'calendar' && (
                  <CalendarView
                    key="calendar"
                    posts={posts}
                    onUpdateStatus={async (post, status: PostStatus, publishedNote?: string) => {
                      await updatePost(user.uid, post.id, { status, ...(publishedNote ? { publishedNote } : {}) });
                      setPosts(await listPosts(user.uid));
                      setLogs(await listActivityLogs(user.uid));
                    }}
                    onDelete={async (id) => {
                      await deletePost(user.uid, id);
                      setPosts(await listPosts(user.uid));
                    }}
                    onSendTelegram={async (post) => {
                      await sendTelegramRaw(
                        `Post Preview (${post.platform.toUpperCase()})\n${post.title}\n\n${post.caption}`
                      );
                    }}
                  />
                )}

                {route === 'assistant' && (
                  <AssistantView
                    key="assistant"
                    brandName={brandName}
                    brandVoice={brandVoice}
                    accounts={accounts}
                    posts={posts}
                    reminders={reminders}
                    messages={messages}
                    onSendTelegram={sendTelegramRaw}
                    onAddChatMessage={async (role, content, actionSummary) => {
                      await addChatMessage(user.uid, role, content, 'web', actionSummary);
                      setMessages(await listChatMessages(user.uid));
                    }}
                    onExecutePost={async (action: SuggestedAction) => {
                      await createPost(
                        user.uid,
                        {
                          title: action.title || 'AI Suggested Draft',
                          caption: action.caption || 'Draft caption created by Gemini AI.',
                          platform: (action.platform as PlatformId) || 'instagram',
                          hashtags: action.hashtags || [],
                          status: 'awaiting_approval',
                          scheduledFor: action.dueAt || '',
                          aiGenerated: true,
                        },
                        'ai'
                      );
                      setPosts(await listPosts(user.uid));
                      setLogs(await listActivityLogs(user.uid));
                    }}
                    onExecuteReminder={async (action: SuggestedAction) => {
                      await createReminder(
                        user.uid,
                        {
                          title: action.title || 'Follow-up reminder',
                          message: action.caption || 'Created from AI Strategist conversation.',
                          dueAt: action.dueAt || new Date(Date.now() + 24 * 3600_000).toISOString(),
                          channel: 'both',
                          category: 'post',
                        },
                        'ai'
                      );
                      setReminders(await listReminders(user.uid));
                      setLogs(await listActivityLogs(user.uid));
                    }}
                  />
                )}

                {route === 'telegram' && (
                  <TelegramHubView
                    key="telegram"
                    onEditMedia={(item) => {
                      setEditorSeed(item);
                      handleNavigate('studio');
                    }}
                  />
                )}

                {route === 'reminders' && (
                  <RemindersView
                    key="reminders"
                    reminders={reminders}
                    onCreate={async (input) => {
                      await createReminder(user.uid, input);
                      setReminders(await listReminders(user.uid));
                      setLogs(await listActivityLogs(user.uid));
                    }}
                    onMarkDone={async (r) => {
                      await updateReminderStatus(user.uid, r.id, 'completed', r.sentToTelegram);
                      setReminders(await listReminders(user.uid));
                    }}
                    onSendTelegram={async (r) => {
                      await sendTelegramRaw(`Reminder: ${r.title}\n${r.message}`);
                      await updateReminderStatus(user.uid, r.id, 'sent', true);
                      setReminders(await listReminders(user.uid));
                    }}
                    onDelete={async (id) => {
                      await deleteReminder(user.uid, id);
                      setReminders(await listReminders(user.uid));
                    }}
                  />
                )}

                {route === 'automations' && (
                  <AutomationsView
                    key="automations"
                    automations={automations}
                    onCreate={async (input) => {
                      await createAutomation(user.uid, input);
                      setAutomations(await listAutomations(user.uid));
                    }}
                    onToggle={async (id, enabled) => {
                      await toggleAutomation(user.uid, id, enabled);
                      setAutomations(await listAutomations(user.uid));
                    }}
                    onDelete={async (id) => {
                      await deleteAutomation(user.uid, id);
                      setAutomations(await listAutomations(user.uid));
                    }}
                  />
                )}

                {route === 'accounts' && (
                  <AccountsView
                    key="accounts"
                    accounts={accounts}
                    onCreate={async (input) => {
                      await createSocialAccount(user.uid, input);
                      setAccounts(await listSocialAccounts(user.uid));
                      setLogs(await listActivityLogs(user.uid));
                    }}
                    onUpdateStatus={async (id, status) => {
                      await updateSocialAccountStatus(user.uid, id, status);
                      setAccounts(await listSocialAccounts(user.uid));
                    }}
                    onDelete={async (id) => {
                      await deleteSocialAccount(user.uid, id);
                      setAccounts(await listSocialAccounts(user.uid));
                    }}
                  />
                )}

                {route === 'settings' && (
                  <SettingsView
                    key="settings"
                    profile={profile}
                    onSaveProfile={async (input) => {
                      await upsertUserProfile(user.uid, input, !profile);
                      setProfile(await getUserProfile(user.uid));
                    }}
                  />
                )}
              </AnimatePresence>
            )}
          </main>
        </div>
      </div>
    </MotionConfig>
  );
}
