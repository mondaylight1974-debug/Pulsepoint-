import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Calendar,
  Check,
  Copy,
  Crop,
  Download,
  Globe,
  Layers,
  Loader2,
  RotateCcw,
  Save,
  Send,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from 'lucide-react';
import { PLATFORM_LIST, PLATFORMS } from '../lib/platforms';
import { PRESET_MEDIA } from '../lib/media';
import { PlatformIcon, TelegramMark } from './PlatformIcon';
import type {
  ImageEditSettings,
  PlatformId,
  PostStatus,
  PublishAllReceipt,
  TelegramMediaItem,
} from '../types';

interface Props {
  brandVoice: string;
  editorSeed?: TelegramMediaItem | null;
  onClearEditorSeed?: () => void;
  onSavePost: (input: {
    title: string;
    caption: string;
    platform: PlatformId;
    mediaUrl: string;
    hashtags: string[];
    status: PostStatus;
    scheduledFor: string;
    hookType: string;
    aiGenerated: boolean;
  }) => Promise<void>;
  onSendTelegramPreview: (text: string) => Promise<void>;
}

interface RepurposeVariant {
  platform: PlatformId;
  title: string;
  caption: string;
  hashtags: string[];
}

const DEFAULT_EDIT: ImageEditSettings = {
  brightness: 100,
  contrast: 100,
  saturation: 100,
  warmth: 0,
  preset: 'none',
  aspectRatio: 'original',
  overlayText: '',
};

const PRESET_FILTERS: { id: ImageEditSettings['preset']; label: string; css: string }[] = [
  { id: 'none', label: 'Original', css: '' },
  { id: 'sage', label: 'Sage Film', css: 'sepia(0.18) hue-rotate(48deg) saturate(0.88) contrast(1.04)' },
  { id: 'editorial', label: 'Editorial', css: 'contrast(1.1) saturate(0.82) brightness(1.02)' },
  { id: 'bw', label: 'Monochrome', css: 'grayscale(1) contrast(1.14)' },
  { id: 'warm', label: 'Sunlit Warm', css: 'sepia(0.28) saturate(1.16) brightness(1.04)' },
  { id: 'crisp', label: 'Crisp Studio', css: 'contrast(1.16) saturate(1.12) brightness(1.03)' },
];

const ASPECT_OPTIONS: { id: ImageEditSettings['aspectRatio']; label: string; css: string; ratio?: number }[] = [
  { id: 'original', label: 'Original', css: 'aspect-[4/3]' },
  { id: '1:1', label: '1:1 Square', css: 'aspect-square', ratio: 1 },
  { id: '4:5', label: '4:5 Portrait', css: 'aspect-[4/5]', ratio: 4 / 5 },
  { id: '16:9', label: '16:9 Wide', css: 'aspect-video', ratio: 16 / 9 },
  { id: '9:16', label: '9:16 Story', css: 'aspect-[9/16]', ratio: 9 / 16 },
];

function buildFilterString(edit: ImageEditSettings): string {
  const presetCss = PRESET_FILTERS.find((p) => p.id === edit.preset)?.css || '';
  const warmthFilter =
    edit.warmth > 0
      ? `sepia(${(edit.warmth / 140).toFixed(2)})`
      : edit.warmth < 0
      ? `hue-rotate(${Math.round(edit.warmth * 0.4)}deg)`
      : '';
  return [
    `brightness(${edit.brightness}%)`,
    `contrast(${edit.contrast}%)`,
    `saturate(${edit.saturation}%)`,
    warmthFilter,
    presetCss,
  ]
    .filter(Boolean)
    .join(' ');
}

export const PostStudioView: React.FC<Props> = ({
  brandVoice,
  editorSeed,
  onClearEditorSeed,
  onSavePost,
  onSendTelegramPreview,
}) => {
  const [mode, setMode] = useState<'compose' | 'editor' | 'repurpose'>('compose');
  const [platform, setPlatform] = useState<PlatformId>('instagram');
  const [topic, setTopic] = useState('');
  const [tone, setTone] = useState('bold and authentic');
  const [goal, setGoal] = useState('drive comments and saves');
  const [generating, setGenerating] = useState(false);
  const [aiError, setAiError] = useState('');

  const [title, setTitle] = useState('');
  const [caption, setCaption] = useState('');
  const [hashtags, setHashtags] = useState('');
  const [mediaUrl, setMediaUrl] = useState(PRESET_MEDIA[0].url);
  const [scheduledFor, setScheduledFor] = useState(() => {
    const d = new Date(Date.now() + 24 * 3600_000);
    return d.toISOString().slice(0, 16);
  });
  const [hookType, setHookType] = useState('Story opener');
  const [altHooks, setAltHooks] = useState<string[]>([]);
  const [bestTime, setBestTime] = useState('');
  const [aiGenerated, setAiGenerated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const [copied, setCopied] = useState(false);

  const [edit, setEdit] = useState<ImageEditSettings>(DEFAULT_EDIT);
  const [editCommand, setEditCommand] = useState('');
  const [parsingEdit, setParsingEdit] = useState(false);
  const [editSummary, setEditSummary] = useState('');
  const [exporting, setExporting] = useState(false);
  const [publishingAll, setPublishingAll] = useState(false);
  const [publishReceipts, setPublishReceipts] = useState<PublishAllReceipt[]>([]);
  const [loadedTelegramMedia, setLoadedTelegramMedia] = useState<{
    fileId: string;
    mediaType: 'photo' | 'video';
  } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [sourceText, setSourceText] = useState('');
  const [selectedTargets, setSelectedTargets] = useState<PlatformId[]>([
    'instagram',
    'x',
    'linkedin',
    'tiktok',
  ]);
  const [variants, setVariants] = useState<RepurposeVariant[]>([]);
  const [repurposing, setRepurposing] = useState(false);

  useEffect(() => {
    if (!editorSeed) return;
    if (editorSeed.fileId) {
      setLoadedTelegramMedia({
        fileId: editorSeed.fileId,
        mediaType: editorSeed.mediaType === 'video' ? 'video' : 'photo',
      });
      if (editorSeed.mediaType === 'photo') {
        setMediaUrl(`/api/telegram/media/${encodeURIComponent(editorSeed.fileId)}`);
      }
    }
    setTitle(editorSeed.parsedTitle || '');
    setCaption(editorSeed.caption || '');
    setEdit(editorSeed.editSettings || DEFAULT_EDIT);
    setMode('editor');
    setFeedback(
      `Loaded Telegram ${editorSeed.mediaType === 'video' ? 'video' : 'photo'} "${editorSeed.parsedTitle}" into AI Studio.`
    );
    onClearEditorSeed?.();
  }, [editorSeed, onClearEditorSeed]);

  const meta = PLATFORMS[platform];
  const filterString = buildFilterString(edit);
  const aspectMeta = ASPECT_OPTIONS.find((a) => a.id === edit.aspectRatio) || ASPECT_OPTIONS[0];

  async function handleGenerate() {
    if (!topic.trim()) {
      setAiError('Describe your post idea first.');
      return;
    }
    setGenerating(true);
    setAiError('');
    setFeedback('');
    try {
      const res = await fetch('/api/ai/compose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ topic, platform, tone, goal, brandVoice }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not generate draft.');
      setTitle(data.title || '');
      setCaption(data.caption || '');
      setHashtags(Array.isArray(data.hashtags) ? data.hashtags.join(', ') : '');
      setHookType(data.hookType || 'Curiosity hook');
      setBestTime(data.bestTime || '');
      setAltHooks(Array.isArray(data.altHooks) ? data.altHooks : []);
      setAiGenerated(true);
      setFeedback('Draft generated by Gemini AI. Edit freely before saving.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Generation failed.');
    } finally {
      setGenerating(false);
    }
  }

  async function handleSave(status: PostStatus) {
    if (!title.trim() || !caption.trim()) {
      setAiError('Add a title and caption before saving.');
      return;
    }
    setSaving(true);
    setAiError('');
    try {
      const tags = hashtags
        .split(/[,\s]+/)
        .map((t) => t.replace(/^#/, '').trim())
        .filter(Boolean)
        .slice(0, 15);
      await onSavePost({
        title: title.trim(),
        caption: caption.trim(),
        platform,
        mediaUrl,
        hashtags: tags,
        status,
        scheduledFor: scheduledFor ? new Date(scheduledFor).toISOString() : '',
        hookType,
        aiGenerated,
      });
      setFeedback(
        status === 'awaiting_approval'
          ? 'Sent to your approval queue.'
          : status === 'scheduled'
          ? 'Scheduled in your content queue.'
          : 'Saved as a private draft.'
      );
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Could not save post.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendPreview() {
    if (!caption.trim()) {
      setAiError('Write or generate a caption first.');
      return;
    }
    setSaving(true);
    setAiError('');
    try {
      const tagLine = hashtags
        .split(/[,\s]+/)
        .map((t) => t.replace(/^#/, '').trim())
        .filter(Boolean)
        .map((t) => `#${t}`)
        .join(' ');
      await onSendTelegramPreview(
        `Draft Preview (${meta.label})\nTitle: ${title || 'Untitled'}\n\n${caption}\n${tagLine ? `\n${tagLine}` : ''}`
      );
      setFeedback('Preview sent to your Telegram bot.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Telegram send failed.');
    } finally {
      setSaving(false);
    }
  }

  async function handlePublishAll() {
    if (!caption.trim()) {
      setAiError('Add a caption before publishing across platforms.');
      return;
    }
    setPublishingAll(true);
    setAiError('');
    setPublishReceipts([]);
    try {
      const res = await fetch('/api/social/publish-all', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          caption: caption.trim(),
          platforms: PLATFORM_LIST.map((p) => p.id),
          mediaUrl: mediaUrl && !mediaUrl.startsWith('data:') ? mediaUrl : undefined,
          fileId: loadedTelegramMedia?.fileId || undefined,
          mediaType: loadedTelegramMedia?.mediaType || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Publish-all request failed.');
      setPublishReceipts(Array.isArray(data.results) ? data.results : []);
      setFeedback('Multi-platform publish dispatched. Review each channel receipt below.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Multi-platform publish failed.');
    } finally {
      setPublishingAll(false);
    }
  }

  async function handleAiEditCommand(e: React.FormEvent) {
    e.preventDefault();
    if (!editCommand.trim()) return;
    setParsingEdit(true);
    setAiError('');
    setEditSummary('');
    try {
      const res = await fetch('/api/ai/edit-command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ instruction: editCommand }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not interpret edit command.');
      setEdit({
        brightness: typeof data.brightness === 'number' ? data.brightness : 100,
        contrast: typeof data.contrast === 'number' ? data.contrast : 100,
        saturation: typeof data.saturation === 'number' ? data.saturation : 100,
        warmth: typeof data.warmth === 'number' ? data.warmth : 0,
        preset: data.preset || 'none',
        aspectRatio: data.aspectRatio || 'original',
        overlayText: typeof data.overlayText === 'string' ? data.overlayText : '',
      });
      setEditSummary(data.summary || 'Applied your plain-English edits.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'AI edit failed.');
    } finally {
      setParsingEdit(false);
    }
  }

  function handleLocalUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setMediaUrl(reader.result);
        setFeedback(`Loaded "${file.name}" for editing.`);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleExportJpeg() {
    setExporting(true);
    setAiError('');
    try {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not load image into canvas for export.'));
        img.src = mediaUrl;
      });

      const targetRatio = aspectMeta.ratio || img.naturalWidth / img.naturalHeight;
      let sx = 0;
      let sy = 0;
      let sw = img.naturalWidth;
      let sh = img.naturalHeight;
      const naturalRatio = img.naturalWidth / img.naturalHeight;
      if (naturalRatio > targetRatio) {
        sw = Math.round(img.naturalHeight * targetRatio);
        sx = Math.round((img.naturalWidth - sw) / 2);
      } else {
        sh = Math.round(img.naturalWidth / targetRatio);
        sy = Math.round((img.naturalHeight - sh) / 2);
      }

      const maxEdge = 1600;
      const outW = sw >= sh ? Math.min(sw, maxEdge) : Math.round(Math.min(sh, maxEdge) * targetRatio);
      const outH = Math.round(outW / targetRatio);

      const canvas = document.createElement('canvas');
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');

      ctx.filter = filterString || 'none';
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
      ctx.filter = 'none';

      if (edit.overlayText.trim()) {
        const grad = ctx.createLinearGradient(0, outH * 0.62, 0, outH);
        grad.addColorStop(0, 'rgba(29,36,28,0)');
        grad.addColorStop(1, 'rgba(29,36,28,0.72)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, outH * 0.62, outW, outH * 0.38);

        const fontSize = Math.max(24, Math.round(outW * 0.052));
        ctx.font = `600 italic ${fontSize}px Fraunces, Georgia, serif`;
        ctx.fillStyle = '#F9F7F2';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(edit.overlayText.trim(), outW / 2, outH - Math.round(outH * 0.07), outW * 0.88);
      }

      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/jpeg', 0.92)
      );
      if (!blob) throw new Error('Failed to encode JPEG.');
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${(title || 'pulsepilot-post').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.jpg`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setFeedback('Exported edited JPEG ready for social upload.');
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Export failed.');
    } finally {
      setExporting(false);
    }
  }

  async function handleRepurpose() {
    if (!sourceText.trim() || selectedTargets.length === 0) {
      setAiError('Paste source content and choose at least one platform.');
      return;
    }
    setRepurposing(true);
    setAiError('');
    try {
      const res = await fetch('/api/ai/repurpose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sourceText, platforms: selectedTargets }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not repurpose content.');
      setVariants(Array.isArray(data.variants) ? data.variants : []);
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Repurposing failed.');
    } finally {
      setRepurposing(false);
    }
  }

  function copyCaption() {
    navigator.clipboard?.writeText(caption).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-semibold tracking-tight text-[#1D241C]">
            AI Content <span className="italic font-normal text-[#6F8464]">Studio</span>
          </h1>
          <p className="text-sm text-[#5A6357] mt-1">
            Write platform-native copy, edit photos with plain-English commands, and publish across all your channels.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#EFECE4] rounded-full self-start">
          {[
            { id: 'compose' as const, label: 'Single Post', icon: Sparkles },
            { id: 'editor' as const, label: 'Photo Editor', icon: SlidersHorizontal },
            { id: 'repurpose' as const, label: 'Repurpose Lab', icon: Layers },
          ].map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => setMode(tab.id)}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-full transition-all inline-flex items-center gap-1.5 whitespace-nowrap ${
                  mode === tab.id
                    ? 'bg-[#FFFEFB] text-[#1D241C] shadow-xs'
                    : 'text-[#5A6357] hover:text-[#1D241C]'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {aiError && (
        <div role="alert" className="px-4 py-3 bg-[#FDF1EF] border border-[#F2CFC9] text-[#A6281A] text-sm rounded-2xl">
          {aiError}
        </div>
      )}
      {feedback && (
        <div role="status" className="px-4 py-3 bg-[#EFF3EC] border border-[#CFD9C9] text-[#3E4F37] text-sm rounded-2xl">
          {feedback}
        </div>
      )}

      {mode === 'editor' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#1D241C]">
                  Visual preview &amp; live canvas
                </h2>
                <p className="text-xs text-[#737B70] mt-0.5">
                  Adjust tone, crop for any platform, add an editorial headline, or upload your own shot.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleLocalUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#1D241C] bg-[#F3F0E8] hover:bg-[#E7E3D8] rounded-full transition-colors"
                >
                  <Upload className="w-3.5 h-3.5" />
                  Upload photo
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEdit(DEFAULT_EDIT);
                    setEditSummary('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#5A6357] hover:text-[#1D241C] rounded-full"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset
                </button>
              </div>
            </div>

            <div className="bg-[#EFECE4] rounded-2xl p-4 flex items-center justify-center min-h-[300px]">
              <div
                className={`relative w-full max-w-lg mx-auto rounded-2xl overflow-hidden bg-[#1D241C] shadow-sm transition-all ${aspectMeta.css}`}
              >
                <img
                  src={mediaUrl}
                  alt="Editable social media visual"
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover transition-all duration-150"
                  style={{ filter: filterString }}
                />
                {edit.overlayText.trim() && (
                  <div className="absolute inset-x-0 bottom-0 pt-14 pb-5 px-5 bg-gradient-to-t from-[#1D241C]/80 via-[#1D241C]/35 to-transparent text-center">
                    <p className="font-display italic text-xl sm:text-2xl font-semibold text-[#F9F7F2] leading-tight">
                      {edit.overlayText}
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2">
              {PRESET_MEDIA.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMediaUrl(m.url)}
                  className={`relative aspect-[4/3] rounded-xl overflow-hidden border-2 transition-all ${
                    mediaUrl === m.url ? 'border-[#869A7B]' : 'border-transparent hover:border-[#C8C3B8]'
                  }`}
                  title={m.label}
                >
                  <img src={m.url} alt={m.label} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#EFECE4]">
              <button
                type="button"
                onClick={handleExportJpeg}
                disabled={exporting}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#1D241C] hover:bg-[#2E382C] text-[#F9F7F2] text-xs font-semibold rounded-full transition-colors disabled:opacity-60"
              >
                {exporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Download edited JPEG
              </button>
              <button
                type="button"
                onClick={handlePublishAll}
                disabled={publishingAll}
                className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-xs font-semibold rounded-full transition-colors disabled:opacity-60"
              >
                {publishingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                Publish to all platforms
              </button>
              <button
                type="button"
                onClick={() => handleSave('awaiting_approval')}
                disabled={saving}
                className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#F3F0E8] hover:bg-[#E7E3D8] text-[#1D241C] text-xs font-semibold rounded-full transition-colors ml-auto"
              >
                <Save className="w-3.5 h-3.5" />
                Save to queue
              </button>
            </div>

            {publishReceipts.length > 0 && (
              <div className="rounded-2xl border border-[#E3DFD6] bg-[#F9F7F2] p-4 space-y-2">
                <p className="text-xs font-semibold text-[#1D241C]">Multi-platform publish receipts</p>
                <div className="divide-y divide-[#E3DFD6] text-xs">
                  {publishReceipts.map((r) => (
                    <div key={r.platform} className="py-2 flex items-start justify-between gap-3">
                      <span className="inline-flex items-center gap-1.5 font-semibold capitalize text-[#1D241C] shrink-0">
                        <PlatformIcon platform={r.platform as PlatformId} className="w-3.5 h-3.5" />
                        {r.platform === 'x' ? 'X' : r.platform}
                      </span>
                      <span className={`text-right ${r.published ? 'text-[#3E6436] font-semibold' : 'text-[#5A6357]'}`}>
                        {r.note}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-5">
            <form onSubmit={handleAiEditCommand} className="space-y-2.5">
              <label htmlFor="ai-edit-cmd" className="text-xs font-semibold text-[#1D241C] flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-[#869A7B]" />
                Edit in plain English
              </label>
              <div className="flex gap-2">
                <input
                  id="ai-edit-cmd"
                  value={editCommand}
                  onChange={(e) => setEditCommand(e.target.value)}
                  placeholder='e.g. "brighter, sage editorial look, crop 4:5"'
                  className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-full focus:outline-none focus:border-[#869A7B]"
                />
                <button
                  type="submit"
                  disabled={parsingEdit}
                  className="px-4 py-2.5 bg-[#869A7B] hover:bg-[#6F8464] text-white text-xs font-semibold rounded-full transition-colors shrink-0 disabled:opacity-60"
                >
                  {parsingEdit ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Apply'}
                </button>
              </div>
              {editSummary && (
                <p className="text-xs text-[#3E4F37] bg-[#EFF3EC] px-3 py-2 rounded-xl">
                  {editSummary}
                </p>
              )}
            </form>

            <div>
              <p className="text-xs font-semibold text-[#1D241C] mb-2">Look presets</p>
              <div className="grid grid-cols-3 gap-2">
                {PRESET_FILTERS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => setEdit((prev) => ({ ...prev, preset: preset.id }))}
                    className={`px-3 py-2 text-xs font-semibold rounded-xl border transition-all ${
                      edit.preset === preset.id
                        ? 'bg-[#869A7B] text-white border-[#869A7B]'
                        : 'bg-[#F9F7F2] text-[#5A6357] border-[#E3DFD6] hover:border-[#869A7B]'
                    }`}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3.5 pt-2 border-t border-[#EFECE4]">
              {[
                { key: 'brightness' as const, label: 'Brightness', min: 60, max: 150, suffix: '%' },
                { key: 'contrast' as const, label: 'Contrast', min: 60, max: 150, suffix: '%' },
                { key: 'saturation' as const, label: 'Saturation', min: 0, max: 180, suffix: '%' },
                { key: 'warmth' as const, label: 'Warmth', min: -40, max: 60, suffix: '' },
              ].map((slider) => (
                <div key={slider.key}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-semibold text-[#1D241C]">{slider.label}</span>
                    <span className="font-mono text-[#737B70] tabular-nums">
                      {edit[slider.key]}
                      {slider.suffix}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    value={edit[slider.key]}
                    onChange={(e) =>
                      setEdit((prev) => ({ ...prev, [slider.key]: Number(e.target.value) }))
                    }
                    className="w-full accent-[#869A7B]"
                  />
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-[#EFECE4]">
              <p className="text-xs font-semibold text-[#1D241C] flex items-center gap-1.5 mb-2">
                <Crop className="w-3.5 h-3.5 text-[#869A7B]" />
                Crop ratio
              </p>
              <div className="flex flex-wrap gap-1.5">
                {ASPECT_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setEdit((prev) => ({ ...prev, aspectRatio: opt.id }))}
                    className={`px-3 py-1.5 text-xs font-medium rounded-full border transition-colors ${
                      edit.aspectRatio === opt.id
                        ? 'bg-[#1D241C] text-[#F9F7F2] border-[#1D241C]'
                        : 'bg-[#F9F7F2] text-[#5A6357] border-[#E3DFD6] hover:border-[#869A7B]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 pt-2 border-t border-[#EFECE4]">
              <label htmlFor="overlay-text" className="text-xs font-semibold text-[#1D241C] block">
                Editorial headline overlay
              </label>
              <input
                id="overlay-text"
                value={edit.overlayText}
                onChange={(e) => setEdit((prev) => ({ ...prev, overlayText: e.target.value }))}
                placeholder="e.g. Launching this Friday"
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
              />
            </div>

            <div className="space-y-2 pt-2 border-t border-[#EFECE4]">
              <label htmlFor="editor-caption" className="text-xs font-semibold text-[#1D241C] block">
                Post caption for publish-all
              </label>
              <textarea
                id="editor-caption"
                rows={3}
                value={caption}
                onChange={(e) => setCaption(e.target.value)}
                placeholder="Write the caption to send across every connected channel..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
              />
            </div>
          </div>
        </div>
      )}

      {mode === 'compose' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-5">
            <div>
              <label className="text-xs font-semibold text-[#1D241C] block mb-2">Target platform</label>
              <div className="flex flex-wrap gap-2">
                {PLATFORM_LIST.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPlatform(p.id)}
                    className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-full border transition-colors ${
                      platform === p.id
                        ? 'bg-[#869A7B] text-white border-[#869A7B]'
                        : 'bg-[#F9F7F2] text-[#5A6357] border-[#E3DFD6] hover:border-[#869A7B]'
                    }`}
                  >
                    <PlatformIcon platform={p.id} className="w-3.5 h-3.5" />
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="ai-topic" className="text-xs font-semibold text-[#1D241C] block mb-1.5">
                What do you want to post about?
              </label>
              <textarea
                id="ai-topic"
                rows={3}
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                placeholder="e.g. Announce our new Friday creative workshop, share 3 quick productivity tips, or tease our upcoming launch..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-2xl focus:outline-none focus:border-[#869A7B]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="ai-tone" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Tone</label>
                <select
                  id="ai-tone"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-[#D8D3C8] rounded-xl bg-[#F9F7F2] focus:outline-none focus:border-[#869A7B]"
                >
                  <option value="bold and authentic">Bold &amp; authentic</option>
                  <option value="warm and educational">Warm &amp; educational</option>
                  <option value="crisp and minimal">Crisp &amp; minimal</option>
                  <option value="storytelling and relatable">Storytelling &amp; relatable</option>
                  <option value="analytical and executive">Analytical &amp; executive</option>
                </select>
              </div>
              <div>
                <label htmlFor="ai-goal" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Goal</label>
                <select
                  id="ai-goal"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm border border-[#D8D3C8] rounded-xl bg-[#F9F7F2] focus:outline-none focus:border-[#869A7B]"
                >
                  <option value="drive comments and saves">Drive comments &amp; saves</option>
                  <option value="promote a product or offer">Promote a launch / offer</option>
                  <option value="grow followers with value">Grow followers</option>
                  <option value="drive link clicks to website">Drive website traffic</option>
                </select>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating}
              className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#869A7B] hover:bg-[#6F8464] text-white text-sm font-semibold rounded-full transition-colors disabled:opacity-60"
            >
              {generating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {generating ? 'Writing with Gemini AI...' : `Generate ${meta.label} draft`}
            </button>

            <div className="pt-4 border-t border-[#EFECE4] space-y-4">
              <div>
                <label htmlFor="draft-title" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Title</label>
                <input
                  id="draft-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Short internal title"
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="draft-caption" className="text-xs font-semibold text-[#1D241C]">Caption</label>
                  <span className="text-xs text-[#737B70] tabular-nums">
                    {caption.length} / {meta.charLimit}
                  </span>
                </div>
                <textarea
                  id="draft-caption"
                  rows={5}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  placeholder="Your final post caption..."
                  className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
                />
              </div>

              {altHooks.length > 0 && (
                <div>
                  <p className="text-xs font-semibold text-[#1D241C] mb-2">Hook Lab — click to swap opening line</p>
                  <div className="space-y-1.5">
                    {altHooks.map((hook, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => setCaption((prev) => `${hook}\n\n${prev.replace(/^.*?\n+/, '')}`)}
                        className="w-full text-left text-xs text-[#3E4F37] px-3 py-2 bg-[#F9F7F2] hover:bg-[#EFF3EC] rounded-xl border border-[#E3DFD6] transition-colors"
                      >
                        {hook}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="draft-tags" className="text-xs font-semibold text-[#1D241C] block mb-1.5">Hashtags</label>
                  <input
                    id="draft-tags"
                    value={hashtags}
                    onChange={(e) => setHashtags(e.target.value)}
                    placeholder="marketing, growth, creators"
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B]"
                  />
                </div>
                <div>
                  <label htmlFor="draft-time" className="text-xs font-semibold text-[#1D241C] block mb-1.5">
                    Schedule time {bestTime ? `· AI suggests ${bestTime}` : ''}
                  </label>
                  <input
                    id="draft-time"
                    type="datetime-local"
                    value={scheduledFor}
                    onChange={(e) => setScheduledFor(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-xl focus:outline-none focus:border-[#869A7B] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-semibold text-[#1D241C]">Visual preview asset</p>
                  <button
                    type="button"
                    onClick={() => setMode('editor')}
                    className="text-xs font-semibold text-[#6F8464] hover:underline"
                  >
                    Open in Photo Editor
                  </button>
                </div>
                <div className="grid grid-cols-4 gap-2">
                  {PRESET_MEDIA.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setMediaUrl(m.url)}
                      className={`relative aspect-[4/3] rounded-xl overflow-hidden border-2 transition-colors ${
                        mediaUrl === m.url ? 'border-[#869A7B]' : 'border-transparent hover:border-[#C8C3B8]'
                      }`}
                      title={m.label}
                    >
                      <img src={m.url} alt={m.label} referrerPolicy="no-referrer" className="w-full h-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => handleSave('draft')}
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#F3F0E8] text-[#1D241C] text-xs font-semibold rounded-full hover:bg-[#E7E3D8] transition-colors"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save draft
                </button>
                <button
                  type="button"
                  onClick={() => handleSave('awaiting_approval')}
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2.5 border border-[#D8D3C8] text-[#1D241C] text-xs font-semibold rounded-full hover:bg-[#F9F7F2] transition-colors"
                >
                  Send to approval
                </button>
                <button
                  type="button"
                  onClick={() => handleSave('scheduled')}
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#1D241C] text-[#F9F7F2] text-xs font-semibold rounded-full hover:bg-[#2E382C] transition-colors"
                >
                  <Calendar className="w-3.5 h-3.5" />
                  Schedule post
                </button>
                <button
                  type="button"
                  onClick={handlePublishAll}
                  disabled={publishingAll}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-xs font-semibold rounded-full transition-colors ml-auto"
                >
                  {publishingAll ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Globe className="w-3.5 h-3.5" />}
                  Publish all
                </button>
                <button
                  type="button"
                  onClick={handleSendPreview}
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#869A7B] hover:bg-[#6F8464] text-white text-xs font-semibold rounded-full transition-colors"
                >
                  <TelegramMark className="w-3.5 h-3.5" />
                  Send to Telegram
                </button>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 lg:sticky lg:top-24 bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#EFECE4] flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <PlatformIcon platform={platform} className="w-4 h-4 text-[#1D241C]" />
                <span className="text-sm font-semibold text-[#1D241C]">{meta.label} Preview</span>
              </div>
              <button
                type="button"
                onClick={copyCaption}
                disabled={!caption}
                className="inline-flex items-center gap-1.5 text-xs text-[#5A6357] hover:text-[#1D241C] disabled:opacity-40"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-[#3E6436]" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="relative aspect-[4/3] bg-[#EFECE4] overflow-hidden">
              <img
                src={mediaUrl}
                alt="Post visual preview"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
                style={{ filter: filterString }}
              />
              {edit.overlayText.trim() && (
                <div className="absolute inset-x-0 bottom-0 pt-10 pb-4 px-4 bg-gradient-to-t from-[#1D241C]/80 to-transparent text-center">
                  <p className="font-display italic text-lg font-semibold text-[#F9F7F2]">{edit.overlayText}</p>
                </div>
              )}
            </div>
            <div className="p-5 space-y-3">
              <p className="text-xs text-[#737B70]">
                Best times for {meta.label}: {meta.bestTimes.join(' · ')}
              </p>
              <p className="text-sm text-[#1D241C] whitespace-pre-wrap leading-relaxed min-h-[72px]">
                {caption || 'Your generated caption will preview here as it will look on your feed.'}
              </p>
              {hashtags && (
                <p className="text-xs text-[#6F8464] font-semibold">
                  {hashtags
                    .split(/[,\s]+/)
                    .map((t) => t.replace(/^#/, '').trim())
                    .filter(Boolean)
                    .map((t) => `#${t}`)
                    .join(' ')}
                </p>
              )}
              <p className="text-xs text-[#737B70] pt-2 border-t border-[#EFECE4]">
                Aspect ratio guide: {meta.aspectHint} · Hook: {hookType}
              </p>
            </div>
          </div>
        </div>
      )}

      {mode === 'repurpose' && (
        <div className="space-y-6">
          <div className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-3xl p-6 space-y-5">
            <div>
              <label htmlFor="repurpose-src" className="text-xs font-semibold text-[#1D241C] block mb-1.5">
                Paste one core idea, newsletter excerpt, or announcement
              </label>
              <textarea
                id="repurpose-src"
                rows={4}
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                placeholder="Paste a paragraph and Gemini will rewrite it natively for each platform below..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F9F7F2] border border-[#D8D3C8] rounded-2xl focus:outline-none focus:border-[#869A7B]"
              />
            </div>
            <div>
              <p className="text-xs font-semibold text-[#1D241C] mb-2">Target channels</p>
              <div className="flex flex-wrap gap-2">
                {PLATFORM_LIST.map((p) => {
                  const active = selectedTargets.includes(p.id);
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() =>
                        setSelectedTargets((prev) =>
                          active ? prev.filter((id) => id !== p.id) : [...prev, p.id]
                        )
                      }
                      className={`inline-flex items-center gap-2 px-3 py-2 text-xs font-semibold rounded-full border transition-colors ${
                        active
                          ? 'bg-[#869A7B] text-white border-[#869A7B]'
                          : 'bg-[#F9F7F2] text-[#5A6357] border-[#E3DFD6] hover:border-[#869A7B]'
                      }`}
                    >
                      <PlatformIcon platform={p.id} className="w-3.5 h-3.5" />
                      {p.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <button
              type="button"
              onClick={handleRepurpose}
              disabled={repurposing}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-sm font-semibold rounded-full transition-colors disabled:opacity-60"
            >
              {repurposing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {repurposing ? 'Adapting for platforms...' : 'Repurpose with Gemini AI'}
            </button>
          </div>

          {variants.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {variants.map((v, idx) => (
                <div key={idx} className="bg-[#FFFEFB] border border-[#E3DFD6] rounded-2xl p-5 flex flex-col">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#1D241C]">
                    <PlatformIcon platform={v.platform} className="w-4 h-4 text-[#6F8464]" />
                    <span className="capitalize">{v.platform === 'x' ? 'X' : v.platform}</span>
                  </div>
                  <h3 className="font-display text-base font-semibold text-[#1D241C] mt-2.5">{v.title}</h3>
                  <p className="text-sm text-[#5A6357] mt-2 whitespace-pre-wrap leading-relaxed flex-1">
                    {v.caption}
                  </p>
                  <button
                    type="button"
                    onClick={async () => {
                      await onSavePost({
                        title: v.title,
                        caption: v.caption,
                        platform: v.platform,
                        mediaUrl: PRESET_MEDIA[idx % PRESET_MEDIA.length].url,
                        hashtags: v.hashtags || [],
                        status: 'draft',
                        scheduledFor: '',
                        hookType: 'Repurposed adaptation',
                        aiGenerated: true,
                      });
                      setFeedback(`Saved ${v.platform} variation to your drafts.`);
                    }}
                    className="mt-4 self-start px-4 py-2 bg-[#F3F0E8] hover:bg-[#E7E3D8] text-[#1D241C] text-xs font-semibold rounded-full transition-colors"
                  >
                    Save as draft
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </motion.div>
  );
};
