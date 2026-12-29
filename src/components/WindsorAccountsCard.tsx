import React, { useEffect, useState } from 'react';
import { RefreshCw, Layers } from 'lucide-react';

interface WindsorStatus {
  configured: boolean;
  connected: boolean;
  accounts: { connector: string; name: string; id: string }[];
  actionsByConnector: Record<string, { ok: boolean; actions: string[]; note?: string }>;
  linkedError?: string;
  message?: string;
  error?: string;
}

const CAPABILITY_NOTES: Record<string, string> = {
  threads: 'Text posts live now · public image/video links supported',
  youtube: 'Video upload via public HTTPS link (saved as Private)',
  tiktok_organic: 'Video posts via public HTTPS link',
  instagram: 'Image & video posts via public HTTPS link',
  linkedin_organic: 'Text posts live now',
  facebook_organic: '15 actions available',
  twitter: 'Read-only in Windsor',
};

export const WindsorAccountsCard: React.FC = () => {
  const [status, setStatus] = useState<WindsorStatus | null>(null);
  const [loading, setLoading] = useState(true);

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

  useEffect(() => {
    void loadWindsor(false);
  }, []);

  const linkedConnectors = new Set((status?.accounts || []).map((a) => a.connector.toLowerCase()));
  const unlinkedSupported = ['instagram', 'linkedin_organic'].filter(
    (c) => !linkedConnectors.has(c)
  );
  const actionEntries = Object.entries(status?.actionsByConnector || {});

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
                ? `Connected — ${status.accounts.length} active account(s) ready in PulsePilot`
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

      {status?.accounts && status.accounts.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {status.accounts.map((acc) => (
            <div
              key={`${acc.connector}-${acc.id || acc.name}`}
              className="bg-[#F9F7F2] border border-[#E3DFD6] rounded-2xl px-4 py-3 text-xs space-y-1"
            >
              <div className="flex items-center justify-between gap-2">
                <p className="font-semibold text-[#1D241C] truncate">{acc.name}</p>
                <span className="text-[10px] font-semibold text-[#3E6436] shrink-0">Connected</span>
              </div>
              <p className="text-[11px] font-medium text-[#5A6357] capitalize">
                {acc.connector.replace(/_/g, ' ')}
              </p>
              <p className="text-[11px] text-[#737B70] leading-snug">
                {CAPABILITY_NOTES[acc.connector.toLowerCase()] || 'Connected via Windsor.ai'}
              </p>
            </div>
          ))}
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
