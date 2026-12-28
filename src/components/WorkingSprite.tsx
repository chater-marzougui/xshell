import { useRef } from "react";
import { useAppearance } from "../lib/appearance";
import { markBroken, speedOf, useAnimations, type Picture } from "../lib/animations";
import "../styles/animations.css";

const FRAME_SECONDS = 0.16;

// One picture, or a strip of frames played one after the other.
export function AnimationPicture({ picture, speed, onError }: { picture: Picture; speed: number; onError?: () => void }) {
  const { src, still, width, height, frames, pixelated } = picture;
  const play = frames > 1 ? { animationDuration: `${+(frames * FRAME_SECONDS / speed).toFixed(3)}s`, animationTimingFunction: `steps(${frames})` } : { animation: "none" };
  return (
    <span className="tab-sprite" style={{ width, height }}>
      <picture>
        {still && <source media="(prefers-reduced-motion: reduce)" srcSet={still} />}
        <img src={src} alt="" draggable={false} onError={onError} style={{ width: `${frames * 100}%`, imageRendering: pixelated ? "pixelated" : "auto", ...play }} />
      </picture>
    </span>
  );
}

// Mounted when an agent starts working, so every run gets its own random animation. It keeps
// that one until it is turned off or deleted.
export function WorkingSprite() {
  const { animationsOff, animationSpeed } = useAppearance();
  const able = useAnimations().filter(a => a.picture && !animationsOff.includes(a.id));
  const picked = useRef("");
  const now = able.find(a => a.id === picked.current) ?? able[Math.floor(Math.random() * able.length)];
  if (!now) return <span className="tab-sprite-dot" />;
  picked.current = now.id;
  const own = now.own;
  return <AnimationPicture key={now.id} picture={now.picture!} speed={speedOf(animationSpeed)} onError={own && (() => markBroken(own.file))} />;
}
