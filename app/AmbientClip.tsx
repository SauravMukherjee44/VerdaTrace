"use client";

import Image from "next/image";
import { Pause, Play, RotateCcw } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import "./ambient-clip.css";

type DataConnection = EventTarget & { saveData?: boolean };

export function AmbientClip({ src, poster, sizes, loop = false }: {
  src: string;
  poster: string;
  sizes: string;
  loop?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const manuallyPaused = useRef(false);
  const [playback, setPlayback] = useState<"poster" | "playing" | "paused" | "ended">("poster");

  useEffect(() => {
    const stage = container.current;
    const media = video.current;
    if (!stage || !media) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const connection = (navigator as Navigator & { connection?: DataConnection }).connection;
    let visible = false;

    const sync = () => {
      if (reducedMotion.matches || connection?.saveData) {
        media.pause();
        setPlayback("poster");
        return;
      }
      if (!visible || document.hidden) {
        media.pause();
        return;
      }
      if (manuallyPaused.current || media.ended) return;
      if (!media.getAttribute("src")) media.src = src;
      void media.play().catch(() => {});
    };

    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting && entry.intersectionRatio >= .18;
      sync();
    }, { threshold: .18 });
    observer.observe(stage);
    document.addEventListener("visibilitychange", sync);
    reducedMotion.addEventListener("change", sync);
    connection?.addEventListener("change", sync);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", sync);
      reducedMotion.removeEventListener("change", sync);
      connection?.removeEventListener("change", sync);
      media.pause();
    };
  }, [src]);

  function toggle() {
    const media = video.current;
    if (!media) return;
    if (!media.paused) {
      manuallyPaused.current = true;
      media.pause();
      return;
    }
    manuallyPaused.current = false;
    if (media.ended) media.currentTime = 0;
    void media.play().catch(() => setPlayback("poster"));
  }

  const action = playback === "playing" ? "Pause background motion" : playback === "ended" ? "Replay background motion" : "Resume background motion";
  return (
    <div ref={container} className="ambient-clip" data-playback={playback}>
      <Image src={poster} alt="" fill sizes={sizes} />
      <video
        ref={video}
        aria-hidden="true"
        muted
        playsInline
        preload="none"
        loop={loop}
        tabIndex={-1}
        onPlaying={() => setPlayback("playing")}
        onPause={() => setPlayback((prior) => prior === "playing" ? "paused" : prior)}
        onEnded={() => setPlayback("ended")}
        onError={() => setPlayback("poster")}
      />
      {playback !== "poster" && (
        <button type="button" className="ambient-clip-control" aria-label={action} title={action} onClick={toggle}>
          {playback === "playing" ? <Pause size={16} /> : playback === "ended" ? <RotateCcw size={16} /> : <Play size={16} />}
        </button>
      )}
    </div>
  );
}
