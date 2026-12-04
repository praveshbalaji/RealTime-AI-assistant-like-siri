'use client';

import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import type { AssistantState } from '@/types/jarvis';
import type { PugAnimation } from '@/lib/minnie-companion';

interface MinniePetSpriteProps {
  state?: AssistantState;
  animation?: PugAnimation;
  className?: string;
}

/**
 * MinniePetSprite — circle-free floating real-life Minnie pug cutout
 * with real-time audio amplitude lip-sync (`minnie:mouth`) matching spoken words.
 */
export function MinniePetSprite({
  state = 'idle',
  animation,
  className = 'h-36 w-36',
}: MinniePetSpriteProps) {
  const [mouthLevel, setMouthLevel] = useState(0);

  const effectiveAnim: PugAnimation =
    animation && animation !== 'idle'
      ? animation
      : state === 'listening' || state === 'thinking'
        ? 'tilt_head'
        : state === 'speaking'
          ? 'bark_soft'
          : 'idle';

  const isBarking = effectiveAnim === 'bark_loud';

  useEffect(() => {
    const handler = (ev: Event) => {
      const level = (ev as CustomEvent<number>).detail ?? 0;
      setMouthLevel(level);
    };
    window.addEventListener('minnie:mouth', handler);
    return () => {
      window.removeEventListener('minnie:mouth', handler);
    };
  }, []);

  const src =
    mouthLevel > 0.12 || isBarking
      ? '/minnie-pet-bark.png'
      : effectiveAnim === 'wave'
        ? '/minnie-pet-wave.png'
        : effectiveAnim === 'tilt_head'
          ? '/minnie-pet-tilt.png'
          : '/minnie-pet-idle.png';

  const speakingScale = state === 'speaking' && mouthLevel > 0.12 ? 1 + mouthLevel * 0.045 : 1;

  const animateProps =
    isBarking
      ? { y: [0, -8, 0, -6, 0], scale: [1, 1.05, 0.99, 1.04, 1], rotate: [0, -2, 2, -1, 0] }
      : state === 'speaking'
        ? {
            y: mouthLevel > 0.12 ? -4 : 0,
            scale: speakingScale,
            rotate: mouthLevel > 0.25 ? [-1.5, 1.5, -1] : 0,
          }
        : effectiveAnim === 'wave'
          ? { y: [0, -6, 0, -5, 0], rotate: [0, -4, 3, -3, 0], scale: [1, 1.04, 1] }
          : effectiveAnim === 'tail_wag'
            ? { y: [0, -4, 0, -4, 0], rotate: [-3.5, 3.5, -3.5, 3.5, -3.5], scale: [1, 1.025, 1] }
            : effectiveAnim === 'walk'
              ? { x: [-6, 6, -6], y: [0, -4, 0, -4, 0], rotate: [-2, 2, -2] }
              : effectiveAnim === 'tilt_head'
                ? { y: [0, -2, 0], rotate: [0, -4, 0] }
                : effectiveAnim === 'sleep'
                  ? { scaleY: [1, 0.97, 1], y: [0, 2, 0] }
                  : { y: [0, -3, 0], scale: [1, 1.012, 1] };

  const glowFilter =
    state === 'listening'
      ? 'drop-shadow(0 6px 16px rgba(245, 158, 11, 0.55))'
      : state === 'speaking' || isBarking
        ? 'drop-shadow(0 8px 18px rgba(34, 211, 238, 0.55))'
        : 'drop-shadow(0 10px 16px rgba(0, 0, 0, 0.6))';

  return (
    <motion.div
      className={`relative flex items-end justify-center select-none ${className}`}
      animate={animateProps}
      transition={{
        duration:
          state === 'speaking'
            ? 0.05
            : isBarking
              ? 0.55
              : effectiveAnim === 'wave'
                ? 0.95
                : effectiveAnim === 'tail_wag'
                  ? 0.65
                  : 3.2,
        repeat: state === 'speaking' ? 0 : Infinity,
        ease: 'easeInOut',
      }}
    >
      <div
        className="pointer-events-none absolute bottom-1 h-3 w-[68%] rounded-full bg-black/45 blur-md"
        aria-hidden="true"
      />
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt="Minnie"
        draggable={false}
        style={{ filter: glowFilter }}
        className="pointer-events-none relative h-full w-full object-contain object-bottom"
      />
    </motion.div>
  );
}
