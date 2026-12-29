import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, Star } from 'lucide-react';
import { signInWithPopup } from 'firebase/auth';
import { auth, googleProvider } from '../lib/firebase';
import { APP_IMAGES } from '../lib/media';
import { PlatformIcon, TelegramMark } from './PlatformIcon';
import type { PlatformId } from '../types';

const SHOWCASE_PLATFORMS: PlatformId[] = [
  'instagram',
  'tiktok',
  'youtube',
  'x',
  'linkedin',
  'facebook',
  'threads',
];

const HERO_SLOTS = [
  { time: '09:00', tag: 'IG REEL', status: 'queued' },
  { time: '11:30', tag: 'LINKEDIN', status: 'open' },
  { time: '12:00', tag: 'X THREAD', status: 'ready' },
  { time: '15:00', tag: 'YOUTUBE', status: 'open' },
  { time: '17:30', tag: 'FACEBOOK', status: 'ready' },
  { time: '19:00', tag: 'TIKTOK', status: 'ready' },
  { time: '20:30', tag: 'THREADS', status: 'open' },
  { time: '21:15', tag: 'TELEGRAM', status: 'live' },
];

export const AuthGate: React.FC = () => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [selectedSlot, setSelectedSlot] = useState('12:00');
  const [channelView, setChannelView] = useState('All 7 platforms');

  async function handleGoogleSignIn() {
    setBusy(true);
    setError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Sign-in could not be completed. Please try again.'
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#F9F7F2] text-[#1D241C] flex flex-col">
      {/* Crisp 3-zone Top Bar inspired by reference */}
      <header className="w-full max-w-[1380px] mx-auto px-6 sm:px-10 py-5 flex items-center justify-between gap-8">
        <span className="font-display italic text-2xl font-semibold tracking-tight text-[#1D241C] whitespace-nowrap shrink-0">
          PulsePilot
        </span>

        <nav className="hidden md:flex items-center gap-8 text-sm font-medium text-[#5A6357]">
          <a href="#studio" className="hover:text-[#1D241C] transition-colors whitespace-nowrap shrink-0">Studio</a>
          <a href="#telegram" className="hover:text-[#1D241C] transition-colors whitespace-nowrap shrink-0">Telegram</a>
          <a href="#editing" className="hover:text-[#1D241C] transition-colors whitespace-nowrap shrink-0">Photo Editing</a>
          <a href="#platforms" className="hover:text-[#1D241C] transition-colors whitespace-nowrap shrink-0">Platforms</a>
        </nav>

        <button
          onClick={handleGoogleSignIn}
          disabled={busy}
          className="px-5 py-2.5 text-xs font-semibold text-white bg-[#DF3B2A] rounded-full hover:bg-[#C83121] active:scale-[0.98] transition-all disabled:opacity-60 whitespace-nowrap shrink-0"
        >
          {busy ? 'Opening...' : 'Launch'}
        </button>
      </header>

      {/* Main Editorial Sage Hero Card */}
      <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 sm:px-8 pb-16">
        <motion.section
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
          className="relative rounded-[28px] overflow-hidden bg-[#869A7B] text-[#FAF8F4] grid grid-cols-1 lg:grid-cols-12 min-h-[520px]"
        >
          {/* Left editorial headline column */}
          <div className="lg:col-span-6 p-8 sm:p-12 lg:p-14 flex flex-col justify-center relative z-10">
            <p className="text-[11px] uppercase tracking-[0.18em] font-semibold text-[#EDF1EA] flex items-center gap-3">
              <span className="inline-block w-6 h-px bg-[#EDF1EA]/60" />
              AI Social Studio · Telegram Control
            </p>

            <h1 className="font-display text-5xl sm:text-6xl lg:text-[4.2rem] leading-[1.03] tracking-[-0.02em] font-medium mt-6">
              Social worth{' '}
              <span className="italic font-normal">posting</span> about.
            </h1>

            <p className="text-sm sm:text-base text-[#F1F3EE]/90 leading-relaxed mt-6 max-w-md">
              Send any photo or video straight to your Telegram bot in plain English. Edit visuals, write captions with Gemini AI, and publish across every social channel from one calm studio.
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3.5">
              <button
                onClick={handleGoogleSignIn}
                disabled={busy}
                className="inline-flex items-center gap-2.5 px-6 py-3.5 bg-[#DF3B2A] hover:bg-[#C83121] text-white text-sm font-semibold rounded-full active:scale-[0.98] transition-all disabled:opacity-60"
              >
                {busy ? 'Connecting...' : 'Open workspace'}
                <ArrowRight className="w-4 h-4" />
              </button>
              <a
                href="#studio"
                className="inline-flex items-center px-6 py-3.5 border border-white/45 text-white hover:bg-white/10 text-sm font-medium rounded-full transition-colors"
              >
                Explore features
              </a>
            </div>

            {error && (
              <p role="alert" className="mt-4 text-xs font-medium text-white bg-[#B3261E]/70 px-3.5 py-2 rounded-lg max-w-md">
                {error}
              </p>
            )}
          </div>

          {/* Right sage-tinted photography + floating schedule slot card */}
          <div className="lg:col-span-6 relative min-h-[340px] flex items-center justify-center p-6 sm:p-10">
            <img
              src={APP_IMAGES.heroStudio}
              alt="PulsePilot creator workspace"
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover mix-blend-multiply opacity-60"
            />
            <div className="absolute inset-0 bg-gradient-to-l from-[#6F8464]/35 via-transparent to-[#869A7B]" />

            <motion.div
              initial={{ opacity: 0, y: 20, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.65, delay: 0.14, ease: [0.16, 1, 0.3, 1] }}
              className="relative z-10 w-full max-w-[390px] bg-[#FFFEFB] text-[#1D241C] rounded-2xl p-5 sm:p-6 shadow-[0_24px_60px_rgba(29,36,28,0.22)]"
            >
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-lg font-semibold text-[#1D241C]">Today&apos;s drops</h2>
                <select
                  value={channelView}
                  onChange={(e) => setChannelView(e.target.value)}
                  className="text-xs font-medium text-[#5A6357] bg-[#F4F1EA] border border-[#E3DFD6] rounded-full px-3 py-1 focus:outline-none"
                >
                  <option>All 7 platforms</option>
                  <option>Instagram &amp; TikTok</option>
                  <option>X &amp; LinkedIn</option>
                </select>
              </div>

              <div className="grid grid-cols-4 gap-2">
                {HERO_SLOTS.map((slot) => {
                  const active = selectedSlot === slot.time;
                  return (
                    <button
                      key={slot.time}
                      type="button"
                      onClick={() => setSelectedSlot(slot.time)}
                      className={`py-2.5 px-1.5 rounded-xl border text-center transition-all ${
                        active
                          ? 'bg-[#1D241C] text-white border-[#1D241C] scale-[1.03]'
                          : slot.status === 'open'
                          ? 'bg-[#F4F1EA]/70 text-[#8A9287] border-[#E3DFD6]/80 hover:border-[#1D241C]/40'
                          : 'bg-white text-[#1D241C] border-[#D8D3C8] hover:border-[#1D241C]'
                      }`}
                    >
                      <span className="block font-mono text-xs font-semibold tabular-nums">
                        {slot.time}
                      </span>
                      <span className={`block text-[9px] font-medium mt-0.5 tracking-wide ${active ? 'text-white/80' : 'text-[#737B70]'}`}>
                        {slot.tag}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 pt-3.5 border-t border-[#ECE8DF] flex items-center justify-between text-xs text-[#5A6357]">
                <span>
                  <strong className="text-[#1D241C] font-semibold">5 slots ready</strong> · AI synced
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-[#DF3B2A]">
                  <TelegramMark className="w-3.5 h-3.5" />
                  Live bot
                </span>
              </div>
            </motion.div>
          </div>
        </motion.section>

        {/* Bottom editorial strip echoing the reference layout */}
        <section
          id="studio"
          className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-start pt-4"
        >
          <div className="lg:col-span-3 pr-2">
            <p className="text-[11px] uppercase tracking-[0.16em] font-semibold text-[#6F8464]">
              Workspace
            </p>
            <h2 className="font-display text-3xl font-semibold leading-[1.12] tracking-tight text-[#1D241C] mt-2">
              The studio, <span className="italic font-normal">calm</span> and loud.
            </h2>
            <p className="text-sm text-[#5A6357] leading-relaxed mt-3">
              Write captions, edit visuals before publishing, set smart reminders, and command every channel in plain English via Telegram.
            </p>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-3 gap-5">
            {[
              {
                img: APP_IMAGES.productLaunch,
                badge: 'Most used',
                title: 'Telegram Media Post',
                meta: 'Photo & video inbox',
                sub: 'Send media from your phone and tell the bot where to publish.',
                id: 'telegram',
              },
              {
                img: APP_IMAGES.coffeeCreator,
                badge: '',
                title: 'AI Caption Studio',
                meta: 'Gemini powered',
                sub: 'Instant hooks, brand voice tuning, and multi-platform rewrites.',
                id: 'editing',
              },
              {
                img: APP_IMAGES.cityArchitecture,
                badge: '',
                title: 'Edit Before Posting',
                meta: 'Natural English',
                sub: 'Say “warmer, brighter, 4:5 crop” and preview live before shipping.',
                id: 'platforms',
              },
            ].map((card, i) => (
              <motion.article
                id={card.id}
                key={card.title}
                initial={{ opacity: 0, y: 14 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.45, delay: i * 0.08, ease: [0.16, 1, 0.3, 1] }}
                className="group cursor-pointer"
                onClick={handleGoogleSignIn}
              >
                <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-[#E9EFE5]">
                  <img
                    src={card.img}
                    alt={card.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover sage-photo group-hover:scale-[1.04]"
                  />
                  {card.badge && (
                    <span className="absolute top-3 left-3 px-2.5 py-1 text-[10px] font-semibold bg-[#DF3B2A] text-white rounded-full">
                      {card.badge}
                    </span>
                  )}
                </div>
                <div className="mt-3 flex items-baseline justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold text-[#1D241C]">{card.title}</h3>
                  <span className="text-[11px] font-medium text-[#6F8464] shrink-0">{card.meta}</span>
                </div>
                <p className="text-xs text-[#5A6357] mt-1 leading-relaxed">{card.sub}</p>
              </motion.article>
            ))}
          </div>

          <div className="lg:col-span-2 lg:text-right flex flex-col lg:items-end justify-start pt-1">
            <span className="font-display text-5xl font-semibold text-[#1D241C] tabular-nums">
              7
            </span>
            <div className="flex items-center gap-0.5 text-[#1D241C] mt-1.5">
              {[...Array(5)].map((_, i) => (
                <Star key={i} className="w-3.5 h-3.5 fill-current text-[#1D241C]" />
              ))}
            </div>
            <p className="text-xs text-[#5A6357] mt-2 leading-relaxed">
              Connected platform tracks<br />Synced to Firebase &amp; Cloudflare
            </p>
          </div>
        </section>

        {/* Platform Marks Footer Strip */}
        <footer className="mt-14 pt-6 border-t border-[#E3DFD6] flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-5 text-xs font-medium text-[#5A6357]">
            {SHOWCASE_PLATFORMS.map((p) => (
              <span key={p} className="inline-flex items-center gap-1.5">
                <PlatformIcon platform={p} className="w-3.5 h-3.5 text-[#1D241C]" />
                <span className="capitalize">{p === 'x' ? 'X' : p}</span>
              </span>
            ))}
          </div>
          <p className="text-xs text-[#737B70]">
            PulsePilot · Powered by Gemini AI &amp; Telegram
          </p>
        </footer>
      </main>
    </div>
  );
};
