import { AUDIO_FRAME_PREFIX, type AgentResponseChunk } from "@contracts";

// The processor stays off the UI thread and emits 20 ms PCM frames at 16 kHz.
const PCM_PROCESSOR = [
  "class ShopkeeperPCM extends AudioWorkletProcessor {",
  "  phase = 0; sum = 0; count = 0; frame = new Int16Array(320); offset = 0; energy = 0;",
  "  process(inputs) {",
  "    const samples = inputs[0]?.[0];",
  "    if (!samples) return true;",
  "    for (const sample of samples) {",
  "      this.sum += sample; this.count++; this.phase += 16000;",
  "      if (this.phase < sampleRate) continue;",
  "      const value = Math.max(-1, Math.min(1, this.sum / this.count));",
  "      this.frame[this.offset++] = value * (value < 0 ? 32768 : 32767);",
  "      this.energy += value * value;",
  "      this.phase -= sampleRate; this.sum = 0; this.count = 0;",
  "      if (this.offset !== this.frame.length) continue;",
  "      const pcm = new ArrayBuffer(641); const view = new DataView(pcm);",
  "      for (let i = 0; i < this.frame.length; i++) view.setInt16(1 + i * 2, this.frame[i], true);",
  "      this.port.postMessage({ pcm, rms: Math.sqrt(this.energy / this.frame.length) }, [pcm]);",
  "      this.offset = 0; this.energy = 0;",
  "    }",
  "    return true;",
  "  }",
  "}",
  "registerProcessor('shopkeeper-pcm', ShopkeeperPCM);",
].join("\n");

interface PcmFrame {
  pcm: ArrayBuffer;
  rms: number;
}

export type AudioMode = "off" | "ptt" | "vad";

export class AudioStreamer {
  private context: AudioContext | null = null;
  private media: MediaStream | null = null;
  private input: MediaStreamAudioSourceNode | null = null;
  private processor: AudioWorkletNode | null = null;
  private workletContext: AudioContext | null = null;
  private output: AudioBufferSourceNode | null = null;
  private captureId = 0;
  private playbackId = 0;
  private playback: Promise<void> = Promise.resolve();
  private voiceFrames = 0;
  private recording = false;
  private silenceFrames = 0;
  private preRoll: ArrayBuffer[] = [];
  private mode: AudioMode = "off";

  constructor(
    private readonly send: (frame: ArrayBuffer) => boolean,
    private readonly end: (mode: "ptt" | "vad") => void,
    private readonly interrupt: () => void,
    private readonly onDeviceLost: () => void,
  ) {}

  async unlock(): Promise<AudioContext> {
    const context = this.context ??= new AudioContext();
    await context.resume();
    return context;
  }

  async startCapture(mode: "ptt" | "vad"): Promise<boolean> {
    const id = ++this.captureId;
    let stream: MediaStream | undefined;
    try {
      const contextReady = this.unlock();
      void contextReady.catch(() => {});
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
      });
      if (id !== this.captureId) return false;
      const context = await contextReady;
      if (id !== this.captureId) return false;
      if (this.workletContext !== context) {
        const url = URL.createObjectURL(new Blob([PCM_PROCESSOR], { type: "text/javascript" }));
        try {
          await context.audioWorklet.addModule(url);
          this.workletContext = context;
        } finally {
          URL.revokeObjectURL(url);
        }
      }
      if (id !== this.captureId) return false;
      const input = context.createMediaStreamSource(stream);
      const processor = new AudioWorkletNode(context, "shopkeeper-pcm");
      processor.port.onmessage = ({ data }: MessageEvent<PcmFrame>) => this.capture(data);
      input.connect(processor);
      processor.connect(context.destination);
      for (const track of stream.getAudioTracks()) track.onended = this.onDeviceLost;
      this.media = stream;
      this.input = input;
      this.processor = processor;
      this.mode = mode;
      return true;
    } finally {
      if (stream !== this.media) stream?.getTracks().forEach((track) => track.stop());
    }
  }

  pushToTalk(pressed: boolean): void {
    if (this.mode !== "ptt" || pressed === this.recording) return;
    if (pressed) {
      this.interrupt();
      this.recording = true;
    } else {
      this.finishUtterance();
    }
  }

  stopCapture(): void {
    this.captureId++;
    this.finishUtterance();
    this.mode = "off";
    this.preRoll = [];
    this.voiceFrames = 0;
    this.input?.disconnect();
    if (this.processor) {
      this.processor.port.onmessage = null;
      this.processor.port.close();
      this.processor.disconnect();
    }
    this.media?.getTracks().forEach((track) => track.stop());
    this.input = this.processor = this.media = null;
  }

  play(
    chunk: AgentResponseChunk,
    onStart: (latencyMs: number) => void,
    onComplete: () => void,
  ): void {
    const id = this.playbackId;
    this.playback = this.playback.then(async () => {
      if (id !== this.playbackId) return;
      const context = this.context;
      if (!chunk.audio_base64 || context?.state !== "running") {
        onComplete();
        return;
      }
      try {
        const bytes = Uint8Array.from(atob(chunk.audio_base64), (value) => value.charCodeAt(0));
        const buffer = await context.decodeAudioData(bytes.buffer);
        if (id !== this.playbackId || context.state !== "running") return;
        const source = context.createBufferSource();
        source.buffer = buffer;
        source.connect(context.destination);
        this.output = source;
        await new Promise<void>((resolve, reject) => {
          source.onended = () => {
            source.disconnect();
            if (this.output === source) this.output = null;
            resolve();
          };
          try {
            source.start();
            onStart(Math.round((context.outputLatency || context.baseLatency || 0) * 1000));
          } catch (error) {
            source.disconnect();
            if (this.output === source) this.output = null;
            reject(error);
          }
        });
      } catch (error) {
        console.warn("Shopkeeper audio playback failed", error);
      }
      if (id === this.playbackId) onComplete();
    }).catch((error: unknown) => console.warn("Shopkeeper audio queue failed", error));
  }

  stopPlayback(): void {
    this.playbackId++;
    this.output?.stop();
    this.output = null;
    this.playback = Promise.resolve();
  }

  dispose(): void {
    this.stopCapture();
    this.stopPlayback();
    if (this.context) void this.context.close();
    this.context = this.workletContext = null;
  }

  private capture({ pcm, rms }: PcmFrame): void {
    new Uint8Array(pcm)[0] = AUDIO_FRAME_PREFIX;
    if (this.mode === "ptt") {
      if (this.recording) this.send(pcm);
      return;
    }
    if (this.mode !== "vad") return;
    const voiced = rms >= 0.018;
    if (!this.recording) {
      this.preRoll.push(pcm);
      if (this.preRoll.length > 10) this.preRoll.shift();
      this.voiceFrames = voiced ? this.voiceFrames + 1 : 0;
      if (this.voiceFrames < 3) return;
      this.interrupt();
      this.recording = true;
      this.preRoll.forEach(this.send);
      this.preRoll = [];
      return;
    }
    this.send(pcm);
    this.silenceFrames = voiced ? 0 : this.silenceFrames + 1;
    if (this.silenceFrames >= 30) this.finishUtterance();
  }

  private finishUtterance(): void {
    if (this.recording && this.mode !== "off") this.end(this.mode);
    this.recording = false;
    this.voiceFrames = this.silenceFrames = 0;
  }
}
