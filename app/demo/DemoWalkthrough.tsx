"use client";

import { ArrowDown, ArrowUpRight, Maximize, Play } from "lucide-react";
import { useRef, useState } from "react";
import { VoiceWaveform } from "../VoiceWaveform";

const videoUrl = "/media/demo/verdatrace-product-demo.mp4?v=voice-first-web";
const posterUrl = "/media/demo/verdatrace-demo-poster.webp?v=voice-first";

type FullscreenVideo = HTMLVideoElement & { webkitEnterFullscreen?: () => void };

export function DemoWalkthrough({ fieldInspection = false }: { fieldInspection?: boolean }) {
  const videoRef = useRef<FullscreenVideo>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);
  const [fullscreenFailed, setFullscreenFailed] = useState(false);

  function play() {
    const video = videoRef.current;
    if (!video) return;
    setStarted(true);
    void video.play().catch(() => {
      if (video.error) setFailed(true);
    });
    requestAnimationFrame(() => video.focus({ preventScroll: true }));
  }

  async function fullscreen() {
    const video = videoRef.current;
    if (!video) return;
    setFullscreenFailed(false);
    try {
      if (document.fullscreenEnabled) await video.requestFullscreen();
      else if (video.webkitEnterFullscreen) video.webkitEnterFullscreen();
      else setFullscreenFailed(true);
    } catch {
      setFullscreenFailed(true);
    }
  }

  return (
    <section className="demo-walkthrough" aria-labelledby="demo-walkthrough-title">
      <header className="demo-walkthrough-heading">
        <h1 id="demo-walkthrough-title">VerdaTrace product demo</h1>
        <p>From a clearance document to a voice-led inspection and reviewer approval.</p>
        {fieldInspection && <a className="demo-field-launch" href="/demo/earth-intelligence#voice-review"><VoiceWaveform signal="preview" /> Try the live field inspection <ArrowUpRight size={16} /></a>}
      </header>
      <div className="demo-walkthrough-stage">
        <video
          ref={videoRef}
          className="demo-walkthrough-video"
          aria-label="VerdaTrace product walkthrough video"
          aria-hidden={!started}
          controls={started}
          playsInline
          preload="metadata"
          poster={posterUrl}
          src={videoUrl}
          tabIndex={started ? 0 : -1}
          width={1600}
          height={848}
          onError={() => setFailed(true)}
        />
        {!started && (
          <button className="demo-walkthrough-play" type="button" onClick={play}>
            <span className="demo-walkthrough-play-card">
              <span className="demo-walkthrough-play-icon" aria-hidden="true"><Play size={26} fill="currentColor" /></span>
              <strong>Watch VerdaTrace</strong>
              <span>4 min 54 sec · Voice-first walkthrough</span>
            </span>
          </button>
        )}
      </div>
      {failed && (
        <p className="demo-walkthrough-fallback" role="status">
          The player could not load the walkthrough. <a href={videoUrl}>Open the MP4 directly</a>.
        </p>
      )}
      <noscript><p className="demo-walkthrough-fallback"><a href={videoUrl}>Open the walkthrough video</a></p></noscript>
      {fullscreenFailed && <p className="demo-walkthrough-fallback" role="status">Fullscreen is unavailable in this window.</p>}
      <div className="demo-walkthrough-actions">
        {started && <button className="demo-walkthrough-jump" type="button" onClick={fullscreen}><Maximize size={16} aria-hidden="true" /> Fullscreen</button>}
        <a className="demo-walkthrough-jump" href="#interactive-demos">
          Try the interactive demos <ArrowDown size={17} aria-hidden="true" />
        </a>
      </div>
    </section>
  );
}
