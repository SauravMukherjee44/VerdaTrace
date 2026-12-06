import Image from "next/image";
import type { ReactNode } from "react";
import { AmbientClip } from "./AmbientClip";
import "./workspace-masthead.css";

const media = {
  case: { name: "glasshouse", motion: false },
  spatial: { name: "savanna-hills", motion: false },
  earth: { name: "moss-island", motion: true },
  workflow: { name: "voice-orbit", motion: true },
} as const;

export function WorkspaceMasthead({ product, title, context, description, children }: {
  product: keyof typeof media;
  title: string;
  context: string;
  description: string;
  children?: ReactNode;
}) {
  const asset = media[product];
  const poster = `/media/atmosphere/${asset.name}.webp`;
  const sizes = "(max-width: 600px) 86vw, (max-width: 1100px) 36vw, 520px";

  return (
    <header className="workspace-masthead" data-product={product}>
      <div className="workspace-masthead-copy">
        <span className="workspace-masthead-context">{context}</span>
        <h1>{title}</h1>
        <p>{description}</p>
        {children && <div className="workspace-masthead-actions">{children}</div>}
      </div>
      <div className="workspace-masthead-media">
        {asset.motion
          ? <AmbientClip src={`/media/atmosphere/${asset.name}.mp4`} poster={poster} sizes={sizes} loop={product === "workflow"} />
          : <Image src={poster} fill sizes={sizes} alt="" />}
        {product !== "workflow" && <span>Illustrative scene</span>}
      </div>
    </header>
  );
}
