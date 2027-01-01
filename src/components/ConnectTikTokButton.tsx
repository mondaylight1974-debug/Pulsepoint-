import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { PlatformIcon } from './PlatformIcon';
import { auth } from '../lib/firebase';
import { OAUTH_VAULT_RESTORED_EVENT, syncOAuthVaultToFirestore } from '../lib/oauthVault';

interface TikTokOAuthStatus {
  configured: boolean;
  connected: boolean;
  username?: string;
  displayName?: string;
  callbackUrl?: string;
  missingSecrets?: string[];
  lastAttempt?: {
    at: string;
    outcome: 'ok' | 'error';
    reason: string;
  } | null;
}

export const ConnectTikTokButton: React.FC = () => {
  const [status, setStatus] = useState<TikTokOAuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [windsorTtName, setWindsorTtName] = useState<string>('');
  const [windsorTtDisabled, setWindsorTtDisabled] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);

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
        fetch('/api/auth/tiktok/status', {
          credentials: 'include',
          cache: 'no-store',
        }),
        fetch('/api/windsor/status', { cache: 'no-store' }).catch(() => null),
      ]);
      if (!res.ok) throw new Error('Could not check TikTok status.');
      const data = (await res.json()) as TikTokOAuthStatus;
      setStatus(data);
      if (windsorRes && windsorRes.ok) {
        const w = (await windsorRes.json().catch(() => null)) as {
          accounts?: { connector: string; name: string; id: string; enabled?: boolean }[];
          disabledConnectors?: string[];
        } | null;
        const tt = w?.accounts?.find((a) => a.connector.toLowerCase() === 'tiktok_organic');
        setWindsorTtName(tt?.name || '');
        setWindsorTtDisabled(
          Boolean(
            tt &&
              (tt.enabled === false || (w?.disabledConnectors || []).includes('tiktok_organic'))
          )
        );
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
      if (event.data?.provider && event.data.provider !== 'tiktok') return;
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
        setError(event.data?.error || 'TikTok authorization failed.');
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
      const res = await fetch('/api/auth/tiktok/url', {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not start TikTok connection.');
      }
      const popup = window.open(data.url, 'tt_oauth_popup', 'width=560,height=720');
      if (!popup) {
        setConnecting(false);
        setError('Please allow popups for this site to connect TikTok.');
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
          void fetch('/api/auth/tiktok/status', { credentials: 'include', cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((d: TikTokOAuthStatus | null) => {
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
      setError(err instanceof Error ? err.message : 'Could not connect TikTok.');
    }
  }

  async function handleDisconnect() {
    setError(null);
    setConnecting(true);
    try {
      const res = await fetch('/api/auth/tiktok/disconnect', {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) throw new Error('Could not disconnect TikTok.');
      await syncOAuthVaultToFirestore(auth.currentUser);
      await fetchStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed.');
    } finally {
      setConnecting(false);
    }
  }

  const callbackDisplay =
    status?.callbackUrl || `${window.location.origin}/api/auth/tiktok/callback`;
  const accountLabel = status?.username
    ? `@${status.username}`
    : status?.displayName || '';

  return (
    <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#1D241C]/8 text-[#1D241C] flex items-center justify-center shrink-0">
            <PlatformIcon platform="tiktok" className="w-4 h-4" />
          </span>
          <div>
            <h3 className="font-display text-base font-semibold text-[#1D241C]">
              TikTok Direct Publishing
            </h3>
            <p className="text-xs text-[#737B70]">
              {loading
                ? 'Checking connection...'
                : status?.connected
                ? `Connected directly${accountLabel ? ` as ${accountLabel}` : ''} · direct videos & photos ready${windsorTtDisabled ? '' : ' (Windsor fallback active)'}`
                : windsorTtName && windsorTtDisabled
                ? `TikTok (${windsorTtName}) is disconnected in PulsePilot · nothing will be posted to TikTok`
                : windsorTtName
                ? `Working via Windsor.ai (${windsorTtName}) · add TikTok keys below for direct posting too`
                : status?.configured
                ? 'TikTok keys detected — click Connect TikTok to authorize direct posting'
                : 'Add TIKTOK_CLIENT_KEY and TIKTOK_CLIENT_SECRET in Environment / Secrets for direct TikTok login'}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchStatus()}
            disabled={loading || connecting}
            className="p-2 text-[#737B70] hover:text-[#1D241C] hover:bg-[#F3F0E8] rounded-full transition-colors"
            title="Refresh TikTok status"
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
              {connecting ? 'Connecting...' : 'Connect TikTok'}
            </button>
          )}
        </div>
      </div>

      {!status?.connected && (
        <div className="bg-[#F9F7F2] border border-[#E3DFD6] rounded-2xl p-3.5 text-xs text-[#5A6357] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-[#1D241C]">Redirect URI for TikTok Developer Portal:</p>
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
            {windsorTtName && windsorTtDisabled
              ? `TikTok (${windsorTtName}) is currently disconnected in PulsePilot. Re-enable it in Windsor.ai Connected Accounts below anytime.`
              : `Until direct TikTok keys are added, PulsePilot posts both videos and photos via Windsor.ai${windsorTtName ? ` (${windsorTtName})` : ''}.`}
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
