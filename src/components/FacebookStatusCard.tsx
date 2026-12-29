import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertCircle, RefreshCw } from 'lucide-react';
import { PlatformIcon } from './PlatformIcon';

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
}

export const FacebookStatusCard: React.FC = () => {
  const [status, setStatus] = useState<FacebookStatus | null>(null);
  const [loading, setLoading] = useState(true);

  async function loadStatus() {
    setLoading(true);
    try {
      const res = await fetch('/api/facebook/status', { cache: 'no-store' });
      const data = (await res.json()) as FacebookStatus;
      setStatus(data);
    } catch {
      setStatus({
        configured: true,
        connected: false,
        error: 'Could not reach Facebook status check.',
      });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadStatus();
  }, []);

  const isHealthy = Boolean(status?.connected && status?.publishReady !== false);

  return (
    <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#1877F2]/10 text-[#1877F2] flex items-center justify-center shrink-0">
            <PlatformIcon platform="facebook" className="w-4 h-4" />
          </span>
          <div>
            <h3 className="font-display text-base font-semibold text-[#1D241C]">
              Facebook Page Live Status
            </h3>
            <p className="text-xs text-[#737B70]">
              {loading
                ? 'Checking Facebook Graph API...'
                : status?.connected
                ? `${status.pageName || 'Facebook Page'}${status.tokenType ? ` · ${status.tokenType} token` : ''}${status.neverExpires ? ' · never expires' : status.expiresAt ? ` · expires ${new Date(status.expiresAt).toLocaleDateString()}` : ''}`
                : status?.error || 'Not connected'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadStatus()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#1D241C] bg-[#F3F0E8] hover:bg-[#E7E3D8] rounded-full transition-colors disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Verify Facebook
        </button>
      </div>

      {!loading && status?.connected && (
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

      {!loading && status?.error && (
        <p role="alert" className="text-xs text-[#A6281A] bg-[#FDF1EF] border border-[#F2CFC9] rounded-xl px-3 py-2">
          {status.error}
        </p>
      )}
    </div>
  );
};
