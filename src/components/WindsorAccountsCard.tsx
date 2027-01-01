import React, { useEffect, useState } from 'react';
import { RefreshCw, Layers } from 'lucide-react';

interface WindsorStatus {
  configured: boolean;
  connected: boolean;
  accounts: { connector: string; name: string; id: string; enabled?: boolean }[];
  disabledConnectors?: string[];
  actionsByConnector: Record<string, { ok: boolean; actions: string[]; note?: string }>;
  linkedError?: string;
  message?: string;
  error?: string;
}

const CAPABILITY_NOTES: Record<string, string> = {
  threads: 'Text, image & video posts via Windsor.ai',
  youtube: 'Video uploads via Windsor.ai (Public by default)',
  tiktok_organic: 'Photo & video posts via Windsor.ai',
  instagram: 'Image & video posts via Windsor.ai',
  linkedin_organic: 'Text posts live now',
  facebook_organic: 'Text, photo & video posts via Windsor.ai',
  twitter: 'Read-only in Windsor',
};

export const WindsorAccountsCard: React.FC = () => {
  const [status, setStatus] = useState<WindsorStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState<string | null>(null);
  const [toggleError, setToggleError] = useState<string | null>(null);

  async function loadWindsor(forceRefresh = false) {
    setLoading(true);
    try {
      const url = forceRefresh ? '/api/windsor/status?refresh=1' : '/api/windsor/status';
      const res = await fetch(url, { cache: 'no-store' });
      const data = (await res.json()) as WindsorStatus;
      setStatus(data);
    } catch {
      setStatus({
        configured: true,
        connected: false,
        accounts: [],
        actionsByConnector: {},
        error: 'Could not check Windsor.ai connection.',
      });
    } finally {
      setLoading(false);
    }
  }

  async function toggleConnector(connector: string, currentlyEnabled: boolean) {
    setToggling(connector);
    setToggleError(null);
    try {
      const res = await fetch(`/api/windsor/connectors/${encodeURIComponent(connector)}/toggle`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ enabled: !currentlyEnabled }),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(d.error || 'Could not update connector.');
      }
      await loadWindsor(false);
    } catch (err) {
      setToggleError(err instanceof Error ? err.message : 'Could not update connector.');
    } finally {
      setToggling(null);
    }
  }

  useEffect(() => {
    void loadWindsor(false);
  }, []);

  const linkedConnectors = new Set((status?.accounts || []).map((a) => a.connector.toLowerCase()));
  const unlinkedSupported = ['instagram', 'linkedin_organic'].filter(
    (c) => !linkedConnectors.has(c)
  );
  const actionEntries = Object.entries(status?.actionsByConnector || {});

  const activeCount = (status?.accounts || []).filter((a) => a.enabled !== false).length;

  return (
    <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#EFF3EC] text-[#6F8464] flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4" />
          </span>
          <div>
            <h3 className="font-display text-base font-semibold text-[#1D241C]">
              Windsor.ai Connected Accounts
            </h3>
            <p className="text-xs text-[#737B70]">
              {loading
                ? 'Checking Windsor.ai...'
                : status?.connected
                ? `Connected — ${activeCount} of ${status.accounts.length} account(s) active in PulsePilot`
                : status?.error || status?.linkedError || status?.message || 'Not connected'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadWindsor(true)}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#1D241C] bg-[#F3F0E8] hover:bg-[#E7E3D8] rounded-full transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Windsor
        </button>
      </div>

      {toggleError && (
        <p role="alert" className="text-xs text-[#A6281A] bg-[#FDF1EF] border border-[#F2CFC9] rounded-xl px-3 py-2">
          {toggleError}
        </p>
      )}

      {status?.accounts && status.accounts.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {status.accounts.map((acc) => {
            const isEnabled =
              acc.enabled !== false &&
              !(status.disabledConnectors || []).includes(acc.connector.toLowerCase());
            return (
              <div
                key={`${acc.connector}-${acc.id || acc.name}`}
                className={`border rounded-2xl px-4 py-3 text-xs space-y-1.5 ${
                  isEnabled
                    ? 'bg-[#F9F7F2] border-[#E3DFD6]'
                    : 'bg-[#FBF6F4] border-[#EAD5CE]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-[#1D241C] truncate">{acc.name}</p>
                  <span
                    className={`text-[10px] font-semibold shrink-0 ${
                      isEnabled ? 'text-[#3E6436]' : 'text-[#A6281A]'
                    }`}
                  >
                    {isEnabled ? 'Connected' : 'Disconnected'}
                  </span>
                </div>
                <p className="text-[11px] font-medium text-[#5A6357] capitalize">
                  {acc.connector.replace(/_/g, ' ')}
                </p>
                <p className="text-[11px] text-[#737B70] leading-snug">
                  {isEnabled
                    ? CAPABILITY_NOTES[acc.connector.toLowerCase()] || 'Connected via Windsor.ai'
                    : 'Paused in PulsePilot — nothing will be posted here until you reconnect.'}
                </p>
                <div className="pt-1">
                  <button
                    type="button"
                    disabled={toggling === acc.connector}
                    onClick={() => void toggleConnector(acc.connector, isEnabled)}
                    className={`text-[11px] font-semibold px-2.5 py-1 rounded-full transition-colors disabled:opacity-50 ${
                      isEnabled
                        ? 'text-[#A6281A] bg-[#FDF1EF] hover:bg-[#F7DDD8]'
                        : 'text-[#1D241C] bg-[#EFF3EC] hover:bg-[#DFEAD9]'
                    }`}
                  >
                    {toggling === acc.connector
                      ? 'Updating...'
                      : isEnabled
                      ? 'Disconnect'
                      : 'Reconnect'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!loading && status?.connected && unlinkedSupported.length > 0 && (
        <p className="text-xs text-[#737B70]">
          Want Instagram or LinkedIn too? Link them inside your Windsor.ai dashboard and click{' '}
          <span className="font-semibold text-[#1D241C]">Refresh Windsor</span> — PulsePilot picks them up automatically.
        </p>
      )}

      {actionEntries.length > 0 && (
        <div className="border-t border-[#EFECE4] pt-3 space-y-1.5 text-xs">
          <p className="font-semibold text-[#1D241C]">Publishing actions check</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            {actionEntries.map(([connector, info]) => (
              <div
                key={connector}
                className="flex items-center justify-between gap-2 bg-[#F9F7F2] rounded-xl px-3 py-1.5"
              >
                <span className="font-medium text-[#1D241C] capitalize">
                  {connector.replace(/_/g, ' ')}
                </span>
                <span
                  className={
                    info.ok && info.actions.length > 0
                      ? 'text-[#3E6436] font-semibold'
                      : 'text-[#737B70] truncate max-w-[180px]'
                  }
                >
                  {info.ok
                    ? info.actions.length > 0
                      ? `${info.actions.length} action(s)`
                      : 'Read-only'
                    : info.note || 'Unavailable'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
