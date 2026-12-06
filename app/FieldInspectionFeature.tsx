import { ArrowUpRight, MapPinned } from "lucide-react";
import { AmbientClip } from "./AmbientClip";
import { VoiceWaveform } from "./VoiceWaveform";
import "./field-inspection-feature.css";

const inspectionPath = "/demo/earth-intelligence#voice-review";

export function FieldInspectionFeature({ variant }: { variant: "moss" | "voice" | "forest" }) {
  const fieldMedia = {
    moss: { id: "moss-island", title: "Talk through a field inspection", copy: "Ask what changed at Karnapur, dictate a field note, and hear the saved report before sending it for review." },
    voice: { id: "voice-orbit", title: "Try the live field inspection", copy: "Ask about the satellite evidence in English or Hindi. Correct an observation as you speak and hear the updated report read back." },
    forest: { id: "glasshouse", title: "Follow a satellite finding into the field", copy: "On the Karnapur pilot, check the dated imagery and official clearance before deciding what to verify on site." },
  }[variant];

  return (
    <section className="field-spotlight" data-variant={variant} aria-labelledby={`field-spotlight-${variant}`}>
      <div className="field-spotlight-copy">
        <span className="field-spotlight-label"><MapPinned size={16} /> Karnapur, Odisha</span>
        <h2 id={`field-spotlight-${variant}`}>{fieldMedia.title}</h2>
        <p>{fieldMedia.copy}</p>
        <a href={inspectionPath} className="field-spotlight-action">
          <VoiceWaveform signal="preview" />
          <span>Open live field inspection</span>
          <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </div>
      <div className="field-spotlight-visual">
        <AmbientClip
          src={`/media/atmosphere/${fieldMedia.id}.mp4`}
          poster={`/media/atmosphere/${fieldMedia.id}.webp`}
          sizes="(max-width: 760px) 100vw, 680px"
          loop={variant !== "forest"}
        />
        {variant !== "voice" && <span className="field-spotlight-caption">Illustrative scene</span>}
      </div>
    </section>
  );
}
