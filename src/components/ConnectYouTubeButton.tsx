import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { PlatformIcon } from './PlatformIcon';
import { auth } from '../lib/firebase';
import { OAUTH_VAULT_RESTORED_EVENT, syncOAuthVaultToFirestore } from '../lib/oauthVault';

interface YouTubeOAuthStatus {
  configured: boolean;
  connected: boolean;
  channelId?: string;
  channelTitle?: string;
  callbackUrl?: string;
  missingSecrets?: string[];
  lastAttempt?: {
    at: string;
    outcome: 'ok' | 'error';
    reason: string;
  } | null;
}

export const ConnectYouTubeButton: React.FC = () => {
  const [status, setStatus] = useState<YouTubeOAuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const [windsorYtName, setWindsorYtName] = useState<string>('');

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchStatus = useCallback(async () => {
    setLoading(true);
    try {
      const [res, windsorRes] = await Promise.all([
        fetch('/api/auth/youtube/status', {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch('/api/windsor/status', { cache: 'no-store' }).catch(() => null),
      ]);
      if (!res.ok) throw new Error('Could not check YouTube status.');
      const data = (await res.json()) as YouTubeOAuthStatus;
      setStatus(data);
      if (windsorRes && windsorRes.ok) {
        const w = (await windsorRes.json().catch(() => null)) as {
          accounts?: { connector: string; name: string; id: string }[];
        } | null;
        const yt = w?.accounts?.find((a) => a.connector.toLowerCase() === 'youtube');
        setWindsorYtName(yt?.name || '');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status check failed.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    const onVaultRestored = () => {
      void fetchStatus();
    };
    window.addEventListener(OAUTH_VAULT_RESTORED_EVENT, onVaultRestored);
    return () => {
      window.removeEventListener(OAUTH_VAULT_RESTORED_EVENT, onVaultRestored);
    };
  }, [fetchStatus]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (event.origin !== window.location.origin) return;
      if (!popupRef.current || event.source !== popupRef.current) return;
      if (event.data?.provider && event.data.provider !== 'youtube') return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(null);
        void syncOAuthVaultToFirestore(auth.currentUser).finally(() => {
          void fetchStatus();
        });
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(event.data?.error || 'YouTube authorization failed.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [fetchStatus, stopPolling]);

  async function handleConnect() {
    setError(null);
    setConnecting(true);
    try {
      const res = await fetch('/api/auth/youtube/url', {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not start YouTube connection.');
      }
      const popup = window.open(data.url, 'yt_oauth_popup', 'width=560,height=700');
      if (!popup) {
        setConnecting(false);
        setError('Please allow popups for this site to connect YouTube.');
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
          void fetchStatus();
          return;
        }
        if (tick % 4 === 0) {
          void fetch('/api/auth/youtube/status', { credentials: 'include', cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((d: YouTubeOAuthStatus | null) => {
              if (!d) return;
              if (d.connected) {
                stopPolling();
                popupRef.current = null;
                setConnecting(false);
                setError(null);
                setStatus(d);
                void syncOAuthVaultToFirestore(auth.currentUser);
              } else if (d.lastAttempt?.outcome === 'error') {
                setError(d.lastAttempt.reason);
              }
            })
            .catch(() => {});
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      setError(err instanceof Error ? err.message : 'Could not connect YouTube.');
    }
  }

  async function handleDisconnect() {
    setError(null);
    setConnecting(true);
    try {
      const res = await fetch('/api/auth/youtube/disconnect', {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Could not disconnect YouTube.');
      await syncOAuthVaultToFirestore(auth.currentUser);
      await fetchStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed.');
    } finally {
      setConnecting(false);
    }
  }

  const callbackDisplay = status?.callbackUrl || `${window.location.origin}/api/auth/youtube/callback`;

  return (
    <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#FF0000]/10 text-[#CC0000] flex items-center justify-center shrink-0">
            <PlatformIcon platform="youtube" className="w-4 h-4" />
          </span>
          <div>
            <h3 className="font-display text-base font-semibold text-[#1D241C]">
              YouTube Publishing
            </h3>
            <p className="text-xs text-[#737B70]">
              {loading
                ? 'Checking connection...'
                : status?.connected
                ? `Connected directly${status.channelTitle ? ` as ${status.channelTitle}` : ''} · Telegram & link uploads ready`
                : windsorYtName
                ? `Working now via Windsor.ai (${windsorYtName}) · direct Google sign-in is optional`
                : status?.configured
                ? 'YouTube keys detected — click Connect YouTube to authorize direct uploads'
                : 'Add YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET in Settings > Secrets'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchStatus()}
            disabled={loading || connecting}
            className="p-2 text-[#737B70] hover:text-[#1D241C] hover:bg-[#F3F0E8] rounded-full transition-colors"
            title="Refresh YouTube status"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          {status?.connected ? (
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
              disabled={connecting || loading || !status?.configured}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#1D241C] hover:bg-[#2E382C] text-[#F9F7F2] text-xs font-semibold rounded-full transition-colors disabled:opacity-50"
            >
              {connecting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ExternalLink className="w-3.5 h-3.5" />}
              {connecting ? 'Connecting...' : 'Connect YouTube'}
            </button>
          )}
        </div>
      </div>

      {!status?.connected && (
        <div className="bg-[#F9F7F2] border border-[#E3DFD6] rounded-2xl p-3.5 text-xs text-[#5A6357] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-[#1D241C]">Authorized Redirect URI for Google Cloud Console:</p>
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
            Until authorized directly, YouTube is already available through your connected Windsor.ai account below.
          </p>
        </div>
      )}

      {(error || (!status?.connected && status?.lastAttempt?.outcome === 'error')) && (
        <p role="alert" className="text-xs text-[#A6281A] bg-[#FDF1EF] border border-[#F2CFC9] rounded-xl px-3 py-2">
          {error || status?.lastAttempt?.reason}
        </p>
      )}
    </div>
  );
};
