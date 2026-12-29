import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Plus, Trash2, Workflow } from 'lucide-react';
import { PLATFORM_LIST } from '../lib/platforms';
import { PlatformIcon } from './PlatformIcon';
import type { AutomationRule, PlatformId } from '../types';

interface Props {
  automations: AutomationRule[];
  onCreate: (input: {
    name: string;
    description: string;
    trigger: string;
    action: string;
    platforms: PlatformId[];
    requireApproval: boolean;
  }) => Promise<void>;
  onToggle: (id: string, enabled: boolean) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

export const AutomationsView: React.FC<Props> = ({
  automations,
  onCreate,
  onToggle,
  onDelete,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [trigger, setTrigger] = useState('Every Monday at 09:00');
  const [action, setAction] = useState('Generate 3 post drafts and notify Telegram');
  const [platforms, setPlatforms] = useState<PlatformId[]>(['instagram', 'x']);
  const [requireApproval, setRequireApproval] = useState(true);
  const [saving, setSaving] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || platforms.length === 0) return;
    setSaving(true);
    try {
      await onCreate({ name: name.trim(), description: description.trim(), trigger, action, platforms, requireApproval });
      setName('');
      setDescription('');
    } finally {
      setSaving(false);
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      <div>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#1D241C]">
          AI <span className="italic font-normal text-[#6F8464]">Automations</span>
        </h1>
        <p className="text-sm text-[#5A6357] mt-1">
          Build repeatable workflows that draft, repurpose, and notify your Telegram chat with optional approval gates.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form onSubmit={handleSubmit} className="lg:col-span-5 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#1D241C]">Create workflow</h2>
          <div>
            <label htmlFor="auto-name" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Workflow name</label>
            <input
              id="auto-name"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Weekly Content Brief"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
            />
          </div>
          <div>
            <label htmlFor="auto-desc" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Description</label>
            <textarea
              id="auto-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="What should this workflow accomplish?"
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
            />
          </div>
          <div>
            <label htmlFor="auto-trig" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Trigger</label>
            <input
              id="auto-trig"
              value={trigger}
              onChange={(e) => setTrigger(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
            />
          </div>
          <div>
            <label htmlFor="auto-act" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Action</label>
            <input
              id="auto-act"
              value={action}
              onChange={(e) => setAction(e.target.value)}
              className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
            />
          </div>
          <div>
            <p className="text-xs font-semibold text-[#1D241C] mb-2">Channels</p>
            <div className="flex flex-wrap gap-1.5">
              {PLATFORM_LIST.map((p) => {
                const active = platforms.includes(p.id);
                return (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() =>
                      setPlatforms((prev) =>
                        active ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                      )
                    }
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-full border transition-colors ${
                      active ? 'bg-[#869A7B] text-white border-[#869A7B]' : 'bg-[#F9F7F2] text-[#5A6357] border-[#E3DFD6]'
                    }`}
                  >
                    <PlatformIcon platform={p.id} className="w-3 h-3" />
                    {p.shortLabel}
                  </button>
                );
              })}
            </div>
          </div>
          <label className="flex items-center gap-2.5 text-xs text-[#1D241C] font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={requireApproval}
              onChange={(e) => setRequireApproval(e.target.checked)}
              className="rounded border-[#D8D3C8] accent-[#869A7B]"
            />
            Require my approval before publishing
          </label>
          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-sm font-semibold rounded-full transition-colors disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            {saving ? 'Saving...' : 'Save automation'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-4">
          {automations.length === 0 ? (
            <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-12 text-center">
              <Workflow className="w-8 h-8 text-[#869A7B] mx-auto mb-3" />
              <p className="text-sm font-semibold text-[#1D241C]">No automations configured yet</p>
              <p className="text-xs text-[#737B70] mt-1">Create a workflow to automate drafting and Telegram reminders.</p>
            </div>
          ) : (
            automations.map((rule) => (
              <div key={rule.id} className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-2xl p-5 space-y-3">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <h3 className="font-display text-lg font-semibold text-[#1D241C]">{rule.name}</h3>
                    {rule.description && (
                      <p className="text-xs text-[#5A6357] mt-1">{rule.description}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => onToggle(rule.id, !rule.enabled)}
                      className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-colors ${
                        rule.enabled ? 'bg-[#869A7B] text-white' : 'bg-[#F3F0E8] text-[#5A6357]'
                      }`}
                    >
                      {rule.enabled ? 'Active' : 'Paused'}
                    </button>
                    <button
                      onClick={() => onDelete(rule.id)}
                      className="p-2 text-[#737B70] hover:text-[#DF3B2A] hover:bg-[#FDF1EF] rounded-full"
                      title="Delete automation"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
                <div className="text-xs text-[#737B70] flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-[#EFECE4]">
                  <span>Trigger: {rule.trigger}</span>
                  <span aria-hidden="true">·</span>
                  <span>{rule.requireApproval ? 'Approval required' : 'Auto-queue'}</span>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{rule.runCount} runs</span>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </motion.div>
  );
};
