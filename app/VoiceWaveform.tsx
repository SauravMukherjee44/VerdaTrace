import type { Ref } from "react";
import "./voice-waveform.css";

export type VoiceSignal = "idle" | "connecting" | "listening" | "speaking" | "preview";

export function VoiceWaveform({ signal = "idle", meterRef }: { signal?: VoiceSignal; meterRef?: Ref<HTMLSpanElement> }) {
  return (
    <span className="voice-waveform" data-signal={signal} ref={meterRef} aria-hidden="true">
      <i /><i /><i /><i /><i /><i /><i /><i /><i />
    </span>
  );
}
