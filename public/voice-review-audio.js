class ReviewMicrophone extends AudioWorkletProcessor {
  phase = 0;
  frames = new Int16Array(640);
  written = 0;

  process(inputs) {
    const samples = inputs[0]?.[0];
    if (!samples) return true;
    for (const sample of samples) {
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      this.frames[this.written++] = Math.max(-1, Math.min(1, sample)) * 32767;
      if (this.written === this.frames.length) {
        this.port.postMessage(this.frames.buffer, [this.frames.buffer]);
        this.frames = new Int16Array(640);
        this.written = 0;
      }
    }
    return true;
  }
}
registerProcessor("review-microphone", ReviewMicrophone);
