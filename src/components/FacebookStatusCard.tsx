import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Loader2,
  LogOut,
  RefreshCw,
} from 'lucide-react';
import { PlatformIcon } from './PlatformIcon';
import { auth } from '../lib/firebase';
import { OAUTH_VAULT_RESTORED_EVENT, syncOAuthVaultToFirestore } from '../lib/oauthVault';

interface FacebookStatus {
  configured: boolean;
  connected: boolean;
  pageId?: string;
  pageName?: string;
  username?: string;
  fanCount?: number;
  link?: string;
  tokenType?: string;
  expiresAt?: string | null;
  neverExpires?: boolean;
  canReadPosts?: boolean;
  postsCheckError?: string;
  grantedScopes?: string[];
  missingScopes?: string[];
  publishReady?: boolean;
  error?: string;
  missingSecrets?: string[];
  oauthConfigured?: boolean;
  oauthConnected?: boolean;
  callbackUrl?: string;
  missingOAuthSecrets?: string[];
  lastAttempt?: {
    at: string;
    outcome: 'ok' | 'error';
    reason: string;
  } | null;
}

export const FacebookStatusCard: React.FC = () => {
  const [status, setStatus] = useState<FacebookStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [oauthError, setOauthError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [windsorFbName, setWindsorFbName] = useState<string>('');
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const [res, windsorRes] = await Promise.all([
        fetch('/api/facebook/status', { credentials: 'include', cache: 'no-store' }),
        fetch('/api/windsor/status', { cache: 'no-store' }).catch(() => null),
      ]);
      const data = (await res.json()) as FacebookStatus;
      setStatus(data);
      if (windsorRes && windsorRes.ok) {
        const w = (await windsorRes.json().catch(() => null)) as {
          accounts?: { connector: string; name: string; id: string }[];
        } | null;
        const fb = w?.accounts?.find((a) => a.connector.toLowerCase() === 'facebook_organic');
        setWindsorFbName(fb?.name || '');
      }
    } catch {
      setStatus({
        configured: true,
        connected: false,
        error: 'Could not reach Facebook status check.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
    const onVaultRestored = () => {
      void loadStatus();
    };
    window.addEventListener(OAUTH_VAULT_RESTORED_EVENT, onVaultRestored);
    return () => {
      window.removeEventListener(OAUTH_VAULT_RESTORED_EVENT, onVaultRestored);
    };
  }, [loadStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.provider && event.data.provider !== 'facebook') return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setOauthError(null);
        void syncOAuthVaultToFirestore(auth.currentUser).finally(() => {
          void loadStatus();
        });
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setOauthError(event.data?.error || 'Facebook connection failed.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [loadStatus, stopPolling]);

  async function handleConnect() {
    setOauthError(null);
    setConnecting(true);
    try {
      const res = await fetch('/api/auth/facebook/url', {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not start Facebook connection.');
      }
      const popup = window.open(data.url, 'fb_oauth_popup', 'width=600,height=740');
      if (!popup) {
        setConnecting(false);
        setOauthError('Please allow popups for this site to connect Facebook.');
        return;
      }
      popupRef.current = popup;
      stopPolling();
      let tick = 0;
      pollTimerRef.current = window.setInterval(() => {
        tick += 1;
        if (popup.closed) {
          stopPolling();
          popupRef.current = null;
          setConnecting(false);
          void loadStatus();
          return;
        }
        if (tick % 4 === 0) {
          void fetch('/api/facebook/status', { credentials: 'include', cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((d: FacebookStatus | null) => {
              if (!d) return;
              if (d.oauthConnected && d.publishReady) {
                stopPolling();
                popupRef.current = null;
                setConnecting(false);
                setOauthError(null);
                setStatus(d);
                void syncOAuthVaultToFirestore(auth.currentUser);
              } else if (d.lastAttempt?.outcome === 'error') {
                setOauthError(d.lastAttempt.reason);
              }
            })
            .catch(() => {});
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      setOauthError(err instanceof Error ? err.message : 'Could not connect Facebook.');
    }
  }

  async function handleDisconnect() {
    setOauthError(null);
    setConnecting(true);
    try {
      const res = await fetch('/api/auth/facebook/disconnect', {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Could not disconnect Facebook.');
      await syncOAuthVaultToFirestore(auth.currentUser);
      await loadStatus();
    } catch (err) {
      setOauthError(err instanceof Error ? err.message : 'Disconnect failed.');
    } finally {
      setConnecting(false);
    }
  }

  const isHealthy = Boolean((status?.connected && status?.publishReady !== false) || windsorFbName);
  const callbackDisplay =
    status?.callbackUrl || `${window.location.origin}/api/auth/facebook/callback`;

  return (
    <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#1877F2]/10 text-[#1877F2] flex items-center justify-center shrink-0">
            <PlatformIcon platform="facebook" className="w-4 h-4" />
          </span>
          <div>
            <h3 className="font-display text-base font-semibold text-[#1D241C]">
              Facebook Page Publishing
            </h3>
            <p className="text-xs text-[#737B70]">
              {loading
                ? 'Checking Facebook connection...'
                : windsorFbName
                ? `Connected via Windsor.ai (${windsorFbName}) · ready to post text, photos & videos`
                : status?.connected
                ? `${status.pageName || 'Facebook Page'}${status.tokenType ? ` · ${status.tokenType} token` : ''}${status.neverExpires ? ' · never expires' : status.expiresAt ? ` · expires ${new Date(status.expiresAt).toLocaleDateString()}` : ''}`
                : status?.error || 'Not connected'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={loading || connecting}
            className="p-2 text-[#737B70] hover:text-[#1D241C] hover:bg-[#F3F0E8] rounded-full transition-colors disabled:opacity-50"
            title="Refresh Facebook status"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {status?.oauthConnected ? (
            <button
              type="button"
              onClick={() => void handleDisconnect()}
              disabled={connecting}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#F3F0E8] hover:bg-[#E7E3D8] text-[#1D241C] text-xs font-semibold rounded-full transition-colors disabled:opacity-50"
            >
              <LogOut className="w-3.5 h-3.5" />
              Disconnect
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handleConnect()}
              disabled={connecting || loading || status?.oauthConfigured === false}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1877F2] hover:bg-[#1465D0] text-white text-xs font-semibold rounded-full transition-colors disabled:opacity-50"
            >
              {connecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ExternalLink className="w-3.5 h-3.5" />
              )}
              {connecting ? 'Connecting...' : 'Connect Facebook'}
            </button>
          )}
        </div>
      </div>

      {!loading && windsorFbName && (
        <div className="flex items-center gap-2 bg-[#F9F7F2] rounded-xl px-3 py-2 text-xs">
          <CheckCircle2 className="w-4 h-4 text-[#3E6436] shrink-0" />
          <span className="text-[#1D241C] font-medium">
            Publishing through Windsor.ai ({windsorFbName}) — direct Meta login is optional.
          </span>
        </div>
      )}

      {!loading && !windsorFbName && status?.connected && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
          <div className="flex items-center gap-2 bg-[#F9F7F2] rounded-xl px-3 py-2">
            {isHealthy ? (
              <CheckCircle2 className="w-4 h-4 text-[#3E6436] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#A6281A] shrink-0" />
            )}
            <span className="text-[#1D241C] font-medium">
              {status.missingScopes && status.missingScopes.length > 0
                ? `Missing: ${status.missingScopes.join(', ')}`
                : 'Ready to post text, photos & videos'}
            </span>
          </div>
          <div className="flex items-center gap-2 bg-[#F9F7F2] rounded-xl px-3 py-2">
            {status.canReadPosts ? (
              <CheckCircle2 className="w-4 h-4 text-[#3E6436] shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-[#B7791F] shrink-0" />
            )}
            <span className="text-[#5A6357] truncate">
              {status.canReadPosts
                ? `Page ID ${status.pageId} · post access verified`
                : status.postsCheckError || 'Could not confirm post list access'}
            </span>
          </div>
        </div>
      )}

      {!loading && !isHealthy && (
        <div className="bg-[#F9F7F2] border border-[#E3DFD6] rounded-2xl p-3.5 text-xs text-[#5A6357] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-[#1D241C]">
              Valid OAuth Redirect URI for Meta Developers:
            </p>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(callbackDisplay).catch(() => {});
                setCopiedUrl(true);
                setTimeout(() => setCopiedUrl(false), 1600);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#6F8464] hover:text-[#1D241C]"
            >
              {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedUrl ? 'Copied' : 'Copy'}
            </button>
          </div>
          <code className="block font-mono text-[11px] text-[#1D241C] break-all">
            {callbackDisplay}
          </code>
          <p className="text-[11px] text-[#737B70]">
            {status?.oauthConfigured === false
              ? 'Add META_APP_ID and META_APP_SECRET in Environment / Secrets to enable 1-click Facebook login.'
              : 'Tap Connect Facebook above and select your Facebook Page — PulsePilot saves a never-expiring Page token in your encrypted vault.'}
          </p>
        </div>
      )}

      {(oauthError || (!isHealthy && status?.lastAttempt?.outcome === 'error')) && (
        <p
          role="alert"
          className="text-xs text-[#A6281A] bg-[#FDF1EF] border border-[#F2CFC9] rounded-xl px-3 py-2"
        >
          {oauthError || status?.lastAttempt?.reason}
        </p>
      )}

      {!loading && !windsorFbName && !status?.oauthConnected && status?.error && !oauthError && (
        <div className="space-y-1.5 text-xs bg-[#FDF1EF] border border-[#F2CFC9] rounded-xl px-3 py-2.5">
          <p role="alert" className="text-[#A6281A] font-medium">
            {status.error}
          </p>
        </div>
      )}
    </div>
  );
};
