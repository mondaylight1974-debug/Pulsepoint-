import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Copy, ExternalLink, Loader2, LogOut, RefreshCw } from 'lucide-react';
import { PlatformIcon } from './PlatformIcon';
import { auth } from '../lib/firebase';
import { OAUTH_VAULT_RESTORED_EVENT, syncOAuthVaultToFirestore } from '../lib/oauthVault';

export interface XOAuthStatus {
  configured: boolean;
  connected: boolean;
  mode: 'oauth2' | 'oauth1' | 'env_token' | 'none';
  username?: string;
  name?: string;
  photoReady: boolean;
  callbackUrl?: string;
  missingSecrets?: string[];
  hasLegacyApiKey?: boolean;
  lastAttempt?: {
    at: string;
    outcome: 'ok' | 'error';
    reason: string;
  } | null;
}

interface Props {
  compact?: boolean;
  onStatusChange?: (status: XOAuthStatus) => void;
}

export const ConnectXButton: React.FC<Props> = ({ compact = false, onStatusChange }) => {
  const [status, setStatus] = useState<XOAuthStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const onStatusChangeRef = useRef(onStatusChange);
  const lastStatusSigRef = useRef<string>('');

  useEffect(() => {
    onStatusChangeRef.current = onStatusChange;
  }, [onStatusChange]);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchStatus = useCallback(async (forceNotify = false) => {
    setLoading(true);
    try {
      const res = await fetch('/api/auth/x/status', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error('Could not check X connection status.');
      const data = (await res.json()) as XOAuthStatus;
      setStatus(data);
      const sig = `${data.configured}|${data.connected}|${data.mode}|${data.username || ''}|${data.photoReady}`;
      if (forceNotify || (lastStatusSigRef.current && lastStatusSigRef.current !== sig)) {
        onStatusChangeRef.current?.(data);
      }
      lastStatusSigRef.current = sig;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status check failed.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    const onVaultRestored = () => {
      void fetchStatus(true);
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
      if (event.data?.provider && event.data.provider !== 'x') return;
      if (event.data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(null);
        void syncOAuthVaultToFirestore(auth.currentUser).finally(() => {
          void fetchStatus(true);
        });
      } else if (event.data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setError(event.data?.error || 'X authorization failed.');
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [fetchStatus, stopPolling]);

  async function handleConnect(mode: 'default' | 'legacy' | 'basic' = 'default') {
    setError(null);
    setConnecting(true);
    try {
      const endpoint =
        mode === 'legacy'
          ? '/api/auth/x/url?mode=legacy'
          : mode === 'basic'
          ? '/api/auth/x/url?scopes=basic'
          : '/api/auth/x/url';
      const res = await fetch(endpoint, {
        credentials: 'include',
        cache: 'no-store',
      });
      const data = (await res.json().catch(() => ({}))) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error || 'Could not start X OAuth connection.');
      }

      const popup = window.open(data.url, 'x_oauth_popup', 'width=600,height=720');
      if (!popup) {
        setConnecting(false);
        setError('Please allow popups for this site to connect your X account.');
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
          void fetchStatus(true);
          return;
        }
        // Check every ~2s while popup is open in case COOP blocks window.opener postMessage
        if (tick % 4 === 0) {
          void fetch('/api/auth/x/status', { credentials: 'include', cache: 'no-store' })
            .then((r) => (r.ok ? r.json() : null))
            .then((data: XOAuthStatus | null) => {
              if (!data) return;
              if (data.connected) {
                stopPolling();
                popupRef.current = null;
                setConnecting(false);
                setError(null);
                setStatus(data);
                void syncOAuthVaultToFirestore(auth.currentUser);
                onStatusChangeRef.current?.(data);
              } else if (data.lastAttempt?.outcome === 'error') {
                setError(data.lastAttempt.reason);
              }
            })
            .catch(() => {});
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      setError(err instanceof Error ? err.message : 'Could not connect X.');
    }
  }

  async function handleDisconnect() {
    setError(null);
    setConnecting(true);
    try {
      const res = await fetch('/api/auth/x/disconnect', {
        method: 'POST',
        credentials: 'include',
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not disconnect X.');
      await syncOAuthVaultToFirestore(auth.currentUser);
      await fetchStatus(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Disconnect failed.');
    } finally {
      setConnecting(false);
    }
  }

  const callbackDisplay = `${window.location.origin}/auth/callback`;

  return (
    <div className={compact ? 'space-y-2' : 'bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4'}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#1D241C] text-[#F9F7F2] flex items-center justify-center shrink-0">
            <PlatformIcon platform="x" className="w-4 h-4" />
          </span>
          <div>
            <h3 className="font-display text-base font-semibold text-[#1D241C]">
              X (Twitter) Direct Publishing
            </h3>
            <p className="text-xs text-[#737B70]">
              {loading
                ? 'Checking connection...'
                : status?.connected
                ? status.username
                  ? `Connected as @${status.username}${status.photoReady ? ' · text, photos & videos ready' : ' · text ready'}`
                  : `Connected (${status.photoReady ? 'text, photos & videos ready' : 'text ready'})`
                : status?.configured
                ? 'OAuth 2.0 keys detected — click Connect X to authorize posting'
                : 'Add X_CLIENT_ID and X_CLIENT_SECRET in Settings > Secrets'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void fetchStatus()}
            disabled={loading || connecting}
            className="p-2 text-[#737B70] hover:text-[#1D241C] hover:bg-[#F3F0E8] rounded-full transition-colors"
            title="Refresh X status"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          {status?.connected && status.mode === 'oauth2' ? (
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
              {connecting ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <ExternalLink className="w-3.5 h-3.5" />
              )}
              {connecting ? 'Connecting...' : 'Connect X'}
            </button>
          )}
        </div>
      </div>

      {!compact && !status?.connected && (
        <div className="bg-[#F9F7F2] border border-[#E3DFD6] rounded-2xl p-3.5 text-xs text-[#5A6357] space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="font-semibold text-[#1D241C]">Callback URI for your X Developer app:</p>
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
          {status?.configured && (
            <div className="flex flex-wrap gap-x-4 gap-y-1">
              <button
                type="button"
                onClick={() => void handleConnect('basic')}
                disabled={connecting}
                className="text-[11px] font-semibold text-[#1D241C] hover:underline disabled:opacity-50"
              >
                X said &ldquo;Something went wrong&rdquo;? Try text-only connect
              </button>
              <button
                type="button"
                onClick={() => void handleConnect('legacy')}
                disabled={connecting}
                className="text-[11px] font-medium text-[#6F8464] hover:underline disabled:opacity-50"
              >
                Try backup callback (/api/auth/x/callback)
              </button>
            </div>
          )}
          {status?.hasLegacyApiKey && !status?.configured && (
            <p className="text-[#A6281A] pt-1">
              X disabled OAuth 1.0a for newer apps, so X_API_KEY alone can&apos;t publish. Add X_CLIENT_ID and X_CLIENT_SECRET from your X app&apos;s OAuth 2.0 keys.
            </p>
          )}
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
