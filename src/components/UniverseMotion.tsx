import { useEffect, useRef, useState } from 'react';
import {
  Aperture,
  ArrowLeft,
  ArrowRight,
  Compass,
  X,
} from '@phosphor-icons/react';
import {
  motionEnabled,
  reduceMotionQuery,
  setMotionPreference,
  useMotion,
} from '../lib/motionUtils';
import './universe-motion.css';

const revealed =
  '.section-head,.track-card,.post-card,.timeline-row,.prize,.form-panel,.explain,.empty,.list-row,.footer-main,.info-box,.fact';
const clamp = (n: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, n));

/** A single shared observer and frame queue handle every route, including dialogs and live lists. */
export function MotionControl() {
  const enabled = useMotion();

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.motion = enabled ? 'on' : 'off';
    if (!enabled) return;

    const seen = new WeakSet<Element>();
    const running = new Set<Animation>();

    const animate = (
      el: Element,
      frames: Keyframe[],
      duration: number,
      delay = 0,
      easing = 'cubic-bezier(.19,1,.22,1)',
    ) => {
      const a = el.animate(frames, {
        duration,
        delay,
        easing,
        fill: 'backwards',
      });
      running.add(a);
      a.finished.then(
        () => running.delete(a),
        () => running.delete(a),
      );
    };

    const enter = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          enter.unobserve(e.target);
          const tile = e.target.matches('.track-card,.post-card,.prize,.fact');
          const index =
            tile && e.target.parentElement
              ? Array.from(e.target.parentElement.children).indexOf(e.target) % 4
              : 0;
          animate(
            e.target,
            [
              { opacity: 0.08, transform: 'translate3d(0, 18px, 0) scale(0.975)' },
              { opacity: 1, transform: 'translate3d(0, -2px, 0) scale(1.005)', offset: 0.72 },
              { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' },
            ],
            420,
            index * 48,
            'cubic-bezier(0.22, 1, 0.36, 1)',
          );
        }
      },
      { threshold: 0.04 },
    );

    const observe = (el: Element) => {
      if (seen.has(el)) return;
      seen.add(el);
      enter.observe(el);
    };

    const scan = (node: Element) => {
      if (node.matches(revealed)) observe(node);
      node.querySelectorAll(revealed).forEach(observe);
    };

    scan(document.body);
    const added = new MutationObserver((records) => {
      for (const r of records)
        for (const n of r.addedNodes) if (n instanceof Element) scan(n);
    });
    const rootEl = document.getElementById('root');
    if (rootEl) added.observe(rootEl, { childList: true, subtree: true });

    let frame = 0,
      glintFrame = 0,
      previous: HTMLElement | null = null,
      x = 0,
      y = 0;

    const scrollUpdate = () => {
      frame = 0;
      const h = root.scrollHeight - innerHeight;
      root.style.setProperty('--traverse', String(h > 0 ? clamp(scrollY / h) : 0));
      const hero = document.querySelector<HTMLElement>('.hero');
      if (hero && scrollY < innerHeight + 150) {
        hero.style.setProperty('--drift-y', `${clamp(scrollY * 0.033, 0, 14)}px`);
      }
    };

    const scroll = () => {
      if (!frame) frame = requestAnimationFrame(scrollUpdate);
    };

    const zero = (el: HTMLElement | null) => {
      if (!el) return;
      for (const k of [
        '--field-x',
        '--field-y',
        '--tilt-x',
        '--tilt-y',
        '--glint-x',
        '--glint-y',
      ]) {
        el.style.removeProperty(k);
      }
    };

    const glint = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const el = (e.target as Element).closest<HTMLElement>(
        '.hero,.track-card,.post-card,.prize,.podium-showcase,.stage-card',
      );
      if (previous !== el) {
        zero(previous);
        previous = el;
      }
      if (!el) return;
      x = e.clientX;
      y = e.clientY;
      if (!glintFrame) {
        glintFrame = requestAnimationFrame(() => {
          glintFrame = 0;
          if (!previous || !previous.isConnected) return;
          const r = previous.getBoundingClientRect();
          const px = clamp((x - r.left) / r.width);
          const py = clamp((y - r.top) / r.height);
          const u = px - 0.5;
          const v = py - 0.5;
          previous.style.setProperty('--field-x', `${(u * 8).toFixed(2)}px`);
          previous.style.setProperty('--field-y', `${(v * 6).toFixed(2)}px`);
          previous.style.setProperty('--tilt-x', `${(-v * 3.2).toFixed(2)}deg`);
          previous.style.setProperty('--tilt-y', `${(u * 3.2).toFixed(2)}deg`);
          previous.style.setProperty('--glint-x', `${(px * 100).toFixed(1)}%`);
          previous.style.setProperty('--glint-y', `${(py * 100).toFixed(1)}%`);
        });
      }
    };

    const leave = () => {
      zero(previous);
      previous = null;
    };

    const press = (e: MouseEvent) => {
      const target = e.target as Element | null;
      if (!target) return;
      const el = target.closest<HTMLElement>('button,a,input[type=checkbox]');
      if (!el || el.matches(':disabled,.menu-scrim,.walkthrough-scrim')) return;
      animate(
        el,
        [
          { transform: 'scaleX(1.032) scaleY(0.955)' },
          { transform: 'scaleX(0.986) scaleY(1.016)', offset: 0.58 },
          { transform: 'scaleX(1) scaleY(1)' },
        ],
        260,
        0,
        'cubic-bezier(0.34, 1.56, 0.64, 1)',
      );
      window.dispatchEvent(
        new CustomEvent('ar-dot-ripple', {
          detail: { x: e.clientX || innerWidth / 2, y: e.clientY || innerHeight / 2 },
        }),
      );
    };

    const visibility = () => {
      root.dataset.motionSleep = document.hidden ? 'yes' : 'no';
    };

    visibility();
    scroll();
    window.addEventListener('scroll', scroll, { passive: true });
    window.addEventListener('resize', scroll);
    document.addEventListener('pointermove', glint, { passive: true });
    document.addEventListener('pointerleave', leave);
    document.addEventListener('click', press, true);
    document.addEventListener('visibilitychange', visibility);

    return () => {
      added.disconnect();
      enter.disconnect();
      cancelAnimationFrame(frame);
      cancelAnimationFrame(glintFrame);
      running.forEach((a) => a.cancel());
      zero(previous);
      window.removeEventListener('scroll', scroll);
      window.removeEventListener('resize', scroll);
      document.removeEventListener('pointermove', glint);
      document.removeEventListener('pointerleave', leave);
      document.removeEventListener('click', press, true);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [enabled]);

  const reduced = reduceMotionQuery().matches;

  return (
    <button
      type="button"
      className="motion-switch"
      aria-label="Site motion"
      aria-pressed={enabled}
      disabled={reduced}
      title={
        reduced
          ? 'Your reduced-motion preference is respected'
          : enabled
            ? 'Pause site motion'
            : 'Enable site motion'
      }
      onClick={() => setMotionPreference(!enabled)}
    >
      <Aperture size={12} />
      <span>MOTION {enabled ? 'ON' : 'OFF'}</span>
    </button>
  );
}

/** Staggered kinetic typography reveal preserving accessible text and zero-motion fallback. */
export function KineticWords({
  text,
  className = '',
  staggerMs = 36,
}: {
  text: string;
  className?: string;
  staggerMs?: number;
}) {
  const words = text.split(/\s+/).filter(Boolean);
  return (
    <span className={`kinetic-words ${className}`} aria-label={text}>
      {words.map((word, idx) => (
        <span
          key={`${word}-${idx}`}
          className="kinetic-word"
          aria-hidden="true"
          style={{ '--k-delay': `${idx * staggerMs}ms` } as React.CSSProperties}
        >
          {word}
          {idx < words.length - 1 ? '\u00A0' : ''}
        </span>
      ))}
    </span>
  );
}

export function SlingPortal() {
  const field = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = field.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => {
      el.dataset.visible = e.isIntersecting ? 'yes' : 'no';
    });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return (
    <>
      <div className="hero-art hero-rift" ref={field} aria-hidden="true">
        <div className="sling-plane">
          <div className="ring-aura" />
          <img className="sling-ring" src="/art/sling-ring.webp" alt="" draggable={false} />
          <div className="sling-inner" />
        </div>
        <div className="aether-dust" />
      </div>
      <div className="realm-coordinate" aria-hidden="true">
        <span />
        EARTH—616 <i>//</i> NEXUS ACTIVE
      </div>
    </>
  );
}

/** Dot matrix backdrop with pointer-eased spotlight + click ripple shockwaves. */
export function DotGridBackdrop() {
  const enabled = useMotion();
  const layer = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = layer.current;
    if (!el || !enabled) return;

    let frame = 0,
      last = 0,
      x = 0,
      y = 0,
      targetX = 0,
      targetY = 0;

    const draw = (now: number) => {
      frame = 0;
      const ease = 1 - Math.exp(-Math.min(last ? now - last : 17, 64) / 80);
      last = now;
      x += (targetX - x) * ease;
      y += (targetY - y) * ease;
      el.style.setProperty('--grid-x', `${x.toFixed(1)}px`);
      el.style.setProperty('--grid-y', `${y.toFixed(1)}px`);
      if (Math.abs(targetX - x) + Math.abs(targetY - y) > 0.3) {
        frame = requestAnimationFrame(draw);
      } else {
        last = 0;
      }
    };

    const leave = () => {
      delete el.dataset.tracking;
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    };

    const move = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse' || document.hidden) {
        leave();
        return;
      }
      targetX = e.clientX;
      targetY = e.clientY;
      if (!el.dataset.tracking) {
        x = targetX;
        y = targetY;
        el.dataset.tracking = 'yes';
      }
      if (!frame) frame = requestAnimationFrame(draw);
    };

    const onRipple = (ev: Event) => {
      if (document.hidden || el.childElementCount > 4) return;
      const detail = (ev as CustomEvent<{ x: number; y: number }>).detail;
      if (!detail) return;
      const ring = document.createElement('span');
      ring.className = 'dot-ripple';
      ring.style.left = `${detail.x}px`;
      ring.style.top = `${detail.y}px`;
      el.appendChild(ring);
      ring
        .animate(
          [
            { opacity: 0.55, transform: 'translate(-50%, -50%) scale(0.18)' },
            { opacity: 0, transform: 'translate(-50%, -50%) scale(2.4)' },
          ],
          { duration: 540, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
        )
        .finished.then(
          () => ring.remove(),
          () => ring.remove(),
        );
    };

    document.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', leave);
    window.addEventListener('blur', leave);
    document.addEventListener('visibilitychange', leave);
    window.addEventListener('ar-dot-ripple', onRipple);

    return () => {
      leave();
      document.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', leave);
      window.removeEventListener('blur', leave);
      document.removeEventListener('visibilitychange', leave);
      window.removeEventListener('ar-dot-ripple', onRipple);
    };
  }, [enabled]);

  return <div className="dot-grid-backdrop" ref={layer} aria-hidden="true" />;
}

const HOME_TOUR_STEPS = [
  {
    selector: '.hero-frame',
    code: '01 / BRIEFING',
    title: 'Command Hero & Nexus',
    body: 'Start here for participant login or the official Mission Brief with eligibility and rules.',
  },
  {
    selector: '#live-leaderboard',
    code: '02 / STANDINGS',
    title: 'Real-Time Leaderboard',
    body: 'Track live scores, rank climbs, and stage callouts pushed directly from the judging desk.',
  },
  {
    selector: '#tracks-section',
    code: '03 / TRACKS',
    title: 'Doomsday Tracks',
    body: 'Select any mission card to zoom directly into its problem statement and deliverables.',
  },
  {
    selector: '#timeline-section',
    code: '04 / SCHEDULE',
    title: 'Mission Timeline',
    body: 'Follow every sprint checkpoint from kickoff through jury demos in Indian Standard Time.',
  },
  {
    selector: '.portal-btn',
    code: '05 / PORTAL',
    title: 'Participant Workspace',
    body: 'Manage your squad dossier, access your entry pass QR, and download verified certificates.',
  },
];

function ConsoleWalkthroughActive({ onClose }: { onClose: () => void }) {
  const [stepIdx, setStepIdx] = useState(0);
  const activeTargetRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const step = HOME_TOUR_STEPS[stepIdx];
    const target = document.querySelector<HTMLElement>(step?.selector || '');

    if (activeTargetRef.current && activeTargetRef.current !== target) {
      activeTargetRef.current.classList.remove('walkthrough-target');
    }

    if (target) {
      activeTargetRef.current = target;
      target.classList.add('walkthrough-target');
      target.scrollIntoView({
        behavior: motionEnabled() ? 'smooth' : 'auto',
        block: 'center',
      });
    }

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setStepIdx((i) => (i < HOME_TOUR_STEPS.length - 1 ? i + 1 : i));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setStepIdx((i) => (i > 0 ? i - 1 : 0));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, [stepIdx, onClose]);

  useEffect(() => {
    return () => {
      if (activeTargetRef.current) {
        activeTargetRef.current.classList.remove('walkthrough-target');
        activeTargetRef.current = null;
      }
    };
  }, []);

  const step = HOME_TOUR_STEPS[stepIdx];
  const isLast = stepIdx === HOME_TOUR_STEPS.length - 1;

  return (
    <div className="walkthrough-dock" role="dialog" aria-label="Console guided tour">
      <div className="walkthrough-scrim" onClick={onClose} aria-hidden="true" />
      <div className="walkthrough-card">
        <div className="walkthrough-head">
          <span className="eyebrow">
            <Compass size={13} /> WALKTHROUGH ZOOM · {step.code}
          </span>
          <button
            type="button"
            className="icon-button"
            onClick={onClose}
            aria-label="Exit walkthrough"
          >
            <X size={16} />
          </button>
        </div>
        <h3>{step.title}</h3>
        <p>{step.body}</p>
        <div className="walkthrough-progress" aria-hidden="true">
          {HOME_TOUR_STEPS.map((s, idx) => (
            <span
              key={s.code}
              className={idx === stepIdx ? 'is-active' : idx < stepIdx ? 'is-done' : ''}
            />
          ))}
        </div>
        <div className="walkthrough-actions">
          <button
            type="button"
            className="btn"
            disabled={stepIdx === 0}
            onClick={() => setStepIdx((i) => Math.max(0, i - 1))}
          >
            <ArrowLeft size={14} /> Back
          </button>
          <button
            type="button"
            className="btn primary"
            onClick={() => {
              if (isLast) onClose();
              else setStepIdx((i) => i + 1);
            }}
          >
            {isLast ? 'Finish tour' : 'Next stop'} <ArrowRight size={14} />
          </button>
        </div>
      </div>
    </div>
  );
}

/** Guided walkthrough zoom tour across key console landmarks with Esc/keyboard controls. */
export function ConsoleWalkthrough({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return open ? <ConsoleWalkthroughActive onClose={onClose} /> : null;
}
