"use client";

import { ArrowDown, Play } from "lucide-react";
import { useRef, useState } from "react";

const videoUrl = "/media/demo/verdatrace-product-demo.mp4?v=narration-sync";
const posterUrl = "/media/demo/verdatrace-demo-poster.webp?v=full-window";

export function DemoWalkthrough() {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState(false);

  function play() {
    const video = videoRef.current;
    if (!video) return;
    setStarted(true);
    void video.play().catch(() => {
      if (video.error) setFailed(true);
    });
    requestAnimationFrame(() => video.focus({ preventScroll: true }));
  }

  return (
    <section className="demo-walkthrough" aria-labelledby="demo-walkthrough-title">
      <header className="demo-walkthrough-heading">
        <h1 id="demo-walkthrough-title">VerdaTrace product demo</h1>
        <p>From a clearance document to a field inspection draft.</p>
      </header>
      <div className="demo-walkthrough-stage">
        <video
          ref={videoRef}
          className="demo-walkthrough-video"
          aria-label="VerdaTrace product walkthrough video"
          aria-hidden={!started}
          controls={started}
          playsInline
          preload="none"
          poster={posterUrl}
          src={videoUrl}
          tabIndex={started ? 0 : -1}
          width={1920}
          height={1206}
          onError={() => setFailed(true)}
        />
        {!started && (
          <button className="demo-walkthrough-play" type="button" onClick={play}>
            <span className="demo-walkthrough-play-card">
              <span className="demo-walkthrough-play-icon" aria-hidden="true"><Play size={26} fill="currentColor" /></span>
              <strong>Watch VerdaTrace</strong>
              <span>1 min 57 sec · Narrated walkthrough</span>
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
      <a className="demo-walkthrough-jump" href="#interactive-demos">
        Try the interactive demos <ArrowDown size={17} aria-hidden="true" />
      </a>
    </section>
  );
}
