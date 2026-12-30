import { useEffect, useMemo, useRef } from "react";
import { useAppearance } from "../lib/appearance";
import { markBroken, speedOf, useAnimations, type Picture } from "../lib/animations";
import "../styles/animations.css";

const FRAME_SECONDS = 0.16;

// One picture, or a strip of frames played one after the other.
export function AnimationPicture({ picture, speed, onError }: { picture: Picture; speed: number; onError?: () => void }) {
  const { src, still, width, height, frames, pixelated } = picture;
  const round = +(frames * FRAME_SECONDS / speed).toFixed(3);
  // Counted from one clock, so that two that show the same are at the same frame.
  const delay = useMemo(() => -(performance.now() / 1000 % round), [round]);
  const play = frames > 1 ? { animationDelay: `${delay}s`, animationDuration: `${round}s`, animationTimingFunction: `steps(${frames})` } : { animation: "none" };
  return (
    <span className="tab-sprite" style={{ width, height }}>
      <picture>
        {still && <source media="(prefers-reduced-motion: reduce)" srcSet={still} />}
        <img src={src} alt="" draggable={false} onError={onError} style={{ width: `${frames * 100}%`, imageRendering: pixelated ? "pixelated" : "auto", ...play }} />
      </picture>
    </span>
  );
}

// The animation of each run that is on screen, for the other places that show it.
const runs = new Map<string, { animation: string; shown: number }>();

// Mounted when an agent starts working, so every run gets its own random animation. It keeps
// that one until it is turned off or deleted. `run`: what works, for the same one everywhere.
export function WorkingSprite({ run }: { run?: string }) {
  const { animationsOff, animationSpeed } = useAppearance();
  const able = useAnimations().filter(a => a.picture && !animationsOff.includes(a.id));
  const picked = useRef("");
  const same = run ? runs.get(run)?.animation : undefined;
  const now = able.find(a => a.id === same) ?? able.find(a => a.id === picked.current) ?? able[Math.floor(Math.random() * able.length)];
  if (run && now) runs.set(run, { shown: 0, ...runs.get(run), animation: now.id });
  useEffect(() => {
    if (!run) return;
    const entry = runs.get(run) ?? { animation: picked.current, shown: 0 };
    runs.set(run, { ...entry, shown: entry.shown + 1 });
    return () => {
      const left = runs.get(run);
      if (left && left.shown > 1) runs.set(run, { ...left, shown: left.shown - 1 }); else runs.delete(run);
    };
  }, [run]);
  if (!now) return <span className="tab-sprite-dot" />;
  picked.current = now.id;
  const own = now.own;
  return <AnimationPicture key={now.id} picture={now.picture!} speed={speedOf(animationSpeed)} onError={own && (() => markBroken(own.file))} />;
}
