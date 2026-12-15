import { useCallback, useEffect, useRef, useState } from 'react';
import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from '@google/genai';
import { requestLiveToken, saveLiveTurn } from '../api/client';
import type { AnswerInputMode, AssessmentStateResponse } from '../types/api';

const MIC_WORKLET_CODE = `
class Pcm16MicProcessor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.targetRate = 16000;
    this.sourceRate = options?.processorOptions?.sourceRate || sampleRate || 48000;
    this.ratio = this.sourceRate / this.targetRate;
    this.carry = 0;
  }

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel || channel.length === 0) return true;

    if (this.ratio <= 1.01) {
      const pcm = new Int16Array(channel.length);
      for (let i = 0; i < channel.length; i++) {
        const s = Math.max(-1, Math.min(1, channel[i]));
        pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      }
      this.port.postMessage(pcm.buffer, [pcm.buffer]);
      return true;
    }

    let pos = this.carry;
    if (pos >= channel.length) {
      this.carry = pos - channel.length;
      return true;
    }

    const outLen = Math.floor((channel.length - 1 - pos) / this.ratio) + 1;
    const pcm = new Int16Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const idx = Math.max(0, Math.min(channel.length - 1, Math.floor(pos)));
      const s = Math.max(-1, Math.min(1, channel[idx]));
      pcm[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
      pos += this.ratio;
    }
    this.carry = pos - channel.length;
    this.port.postMessage(pcm.buffer, [pcm.buffer]);
    return true;
  }
}
registerProcessor('pcm16-mic-processor', Pcm16MicProcessor);
`;

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToInt16(base64: string): Int16Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer);
}

export type LiveConnectionStatus =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'error';

export function useGeminiLiveSession(params: {
  assessmentId: string;
  initialQuestionFallback?: string | null;
  onStateSynced: (next: AssessmentStateResponse) => void;
}) {
  const { assessmentId, initialQuestionFallback, onStateSynced } = params;

  const sessionRef = useRef<Session | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micContextRef = useRef<AudioContext | null>(null);
  const playContextRef = useRef<AudioContext | null>(null);
  const workletNodeRef = useRef<AudioWorkletNode | null>(null);
  const activeAudioSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const nextPlayTimeRef = useRef(0);
  const micMutedRef = useRef(false);

  const lastAiQuestionRef = useRef<string>(initialQuestionFallback ?? '');
  const currentAiOutputRef = useRef<string>('');
  const currentUserInputRef = useRef<string>('');
  const currentInputModeRef = useRef<AnswerInputMode>('voice');
  const flushQueueRef = useRef<Promise<void>>(Promise.resolve());

  const [status, setStatus] = useState<LiveConnectionStatus>('disconnected');
  const [micMuted, setMicMuted] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [liveAiCaption, setLiveAiCaption] = useState('');
  const [liveUserCaption, setLiveUserCaption] = useState('');
  const [liveError, setLiveError] = useState<string | null>(null);
  const [micFallbackOnly, setMicFallbackOnly] = useState(false);
  const [activeVoiceName, setActiveVoiceName] = useState<string>('Kore');

  useEffect(() => {
    if (initialQuestionFallback && !lastAiQuestionRef.current) {
      lastAiQuestionRef.current = initialQuestionFallback;
    }
  }, [initialQuestionFallback]);

  const stopAllPlayback = useCallback(() => {
    for (const src of activeAudioSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // ignore stopped source
      }
    }
    activeAudioSourcesRef.current.clear();
    nextPlayTimeRef.current = 0;
    setAiSpeaking(false);
  }, []);

  const schedulePcmAudioChunk = useCallback((base64Pcm24k: string) => {
    let ctx = playContextRef.current;
    if (!ctx || ctx.state === 'closed') {
      try {
        ctx = new AudioContext({ sampleRate: 24000 });
      } catch {
        ctx = new AudioContext();
      }
      playContextRef.current = ctx;
    }
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }

    const int16 = base64ToInt16(base64Pcm24k);
    if (int16.length === 0) return;

    const float32 = new Float32Array(int16.length);
    for (let i = 0; i < int16.length; i++) {
      float32[i] = int16[i] / 32768;
    }

    const audioBuffer = ctx.createBuffer(1, float32.length, 24000);
    audioBuffer.copyToChannel(float32, 0);

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const startTime = Math.max(ctx.currentTime + 0.02, nextPlayTimeRef.current);
    nextPlayTimeRef.current = startTime + audioBuffer.duration;

    activeAudioSourcesRef.current.add(source);
    setAiSpeaking(true);

    source.onended = () => {
      activeAudioSourcesRef.current.delete(source);
      if (activeAudioSourcesRef.current.size === 0) {
        setAiSpeaking(false);
      }
    };

    source.start(startTime);
  }, []);

  const disconnect = useCallback(() => {
    stopAllPlayback();

    if (workletNodeRef.current) {
      try {
        workletNodeRef.current.disconnect();
      } catch {
        // ignore
      }
      workletNodeRef.current = null;
    }
    if (micStreamRef.current) {
      for (const track of micStreamRef.current.getTracks()) {
        track.stop();
      }
      micStreamRef.current = null;
    }
    if (micContextRef.current && micContextRef.current.state !== 'closed') {
      void micContextRef.current.close().catch(() => undefined);
      micContextRef.current = null;
    }
    if (playContextRef.current && playContextRef.current.state !== 'closed') {
      void playContextRef.current.close().catch(() => undefined);
      playContextRef.current = null;
    }
    if (sessionRef.current) {
      try {
        sessionRef.current.close();
      } catch {
        // ignore
      }
      sessionRef.current = null;
    }

    setStatus('disconnected');
    setAiSpeaking(false);
  }, [stopAllPlayback]);

  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  const flushTurnToServer = useCallback(
    (options?: {
      completeStage?: 'theory' | 'practical';
      topicAssessments?: {
        topicCode: string;
        coverageMode: 'unassessed' | 'direct' | 'indirect';
        notes: string;
      }[];
    }) => {
      // Snapshot turn buffers synchronously before queuing async save so new audio events never collide
      const studentText = currentUserInputRef.current.trim();
      const aiReplyText = currentAiOutputRef.current.trim();
      const priorQuestion = lastAiQuestionRef.current.trim();
      const modeSnapshot = currentInputModeRef.current;

      if (aiReplyText) {
        lastAiQuestionRef.current = aiReplyText;
      }
      currentUserInputRef.current = '';
      currentAiOutputRef.current = '';
      currentInputModeRef.current = 'voice';
      setLiveUserCaption('');
      setLiveAiCaption('');

      if (!studentText && !options?.completeStage) {
        return;
      }

      flushQueueRef.current = flushQueueRef.current.then(async () => {
        try {
          const updated = await saveLiveTurn(assessmentId, {
            questionText: priorQuestion || 'Live Interview Question',
            transcriptText: studentText || undefined,
            nextPendingQuestionText: options?.completeStage ? undefined : aiReplyText || undefined,
            inputMode: modeSnapshot,
            completeStage: options?.completeStage,
            topicAssessments: options?.topicAssessments,
          });

          onStateSynced(updated);

          if (options?.completeStage) {
            disconnect();
          }
        } catch (err) {
          setLiveError(
            err instanceof Error ? err.message : 'Failed to autosave live interview turn.'
          );
        }
      });
    },
    [assessmentId, onStateSynced, disconnect]
  );

  const connect = useCallback(async () => {
    if (status === 'connecting' || status === 'connected') return;
    setLiveError(null);
    setStatus('connecting');

    try {
      // Prepare playback AudioContext on user gesture synchronously before async calls
      let playCtx: AudioContext;
      try {
        playCtx = new AudioContext({ sampleRate: 24000 });
      } catch {
        playCtx = new AudioContext();
      }
      playContextRef.current = playCtx;

      // Run token request, AudioContext resume, and microphone capture in parallel
      const micPromise = navigator.mediaDevices
        .getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        })
        .then((stream) => ({ ok: true as const, stream }))
        .catch((micErr) => ({ ok: false as const, micErr }));

      const [tokenData, , micResult] = await Promise.all([
        requestLiveToken(assessmentId),
        playCtx.state === 'suspended' ? playCtx.resume() : Promise.resolve(),
        micPromise,
      ]);

      setActiveVoiceName(tokenData.voiceName);

      let micStream: MediaStream | null = null;
      if (micResult.ok) {
        micStream = micResult.stream;
        setMicFallbackOnly(false);
      } else {
        setMicFallbackOnly(true);
        setLiveError(
          `Microphone unavailable (${
            micResult.micErr instanceof Error ? micResult.micErr.message : 'permission denied'
          }). You can hear Gemini Live and type your answers below with zero penalty.`
        );
      }

      const clientAi = new GoogleGenAI({
        apiKey: tokenData.token,
        apiVersion: 'v1alpha',
      });

      const session = await clientAi.live.connect({
        model: tokenData.model,
        config: {
          responseModalities: [Modality.AUDIO],
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: tokenData.voiceName,
              },
            },
          },
        },
        callbacks: {
          onmessage: (msg: LiveServerMessage) => {
            if (msg.serverContent?.interrupted) {
              stopAllPlayback();
            }

            const parts = msg.serverContent?.modelTurn?.parts ?? [];
            for (const part of parts) {
              if (part.inlineData?.data) {
                schedulePcmAudioChunk(part.inlineData.data);
              }
            }

            if (msg.serverContent?.inputTranscription?.text) {
              currentUserInputRef.current += msg.serverContent.inputTranscription.text;
              setLiveUserCaption(currentUserInputRef.current.trim());
            }

            if (msg.serverContent?.outputTranscription?.text) {
              currentAiOutputRef.current += msg.serverContent.outputTranscription.text;
              setLiveAiCaption(currentAiOutputRef.current.trim());
            }

            if (msg.toolCall?.functionCalls) {
              for (const fc of msg.toolCall.functionCalls) {
                if (fc.name === 'complete_current_stage') {
                  const args = (fc.args ?? {}) as {
                    stageCompleted?: 'theory' | 'practical';
                    topicAssessments?: {
                      topicCode: string;
                      coverageMode: 'unassessed' | 'direct' | 'indirect';
                      notes: string;
                    }[];
                  };

                  session.sendToolResponse({
                    functionResponses: [
                      {
                        id: fc.id,
                        name: fc.name,
                        response: { ok: true },
                      },
                    ],
                  });

                  void flushTurnToServer({
                    completeStage: args.stageCompleted,
                    topicAssessments: args.topicAssessments,
                  });
                }
              }
            }

            if (msg.serverContent?.turnComplete) {
              void flushTurnToServer();
            }
          },
          onerror: (ev: ErrorEvent) => {
            setLiveError(ev.message || 'Gemini Live connection error occurred.');
            setStatus('error');
          },
          onclose: () => {
            setStatus((prev) => (prev === 'error' ? 'error' : 'disconnected'));
          },
        },
      });

      sessionRef.current = session;

      if (micStream) {
        micStreamRef.current = micStream;
        const micCtx = new AudioContext();
        micContextRef.current = micCtx;
        const blobUrl = URL.createObjectURL(
          new Blob([MIC_WORKLET_CODE], { type: 'application/javascript' })
        );
        try {
          await micCtx.audioWorklet.addModule(blobUrl);
        } finally {
          URL.revokeObjectURL(blobUrl);
        }

        const source = micCtx.createMediaStreamSource(micStream);
        const workletNode = new AudioWorkletNode(micCtx, 'pcm16-mic-processor', {
          processorOptions: { sourceRate: micCtx.sampleRate },
        });
        workletNodeRef.current = workletNode;

        workletNode.port.onmessage = (event: MessageEvent<ArrayBuffer>) => {
          if (micMutedRef.current || !sessionRef.current) return;
          const b64 = arrayBufferToBase64(event.data);
          sessionRef.current.sendRealtimeInput({
            audio: {
              data: b64,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        };

        // Connect through zero-gain sink so worklet runs without looping mic to speakers
        const silentGain = micCtx.createGain();
        silentGain.gain.value = 0;
        source.connect(workletNode);
        workletNode.connect(silentGain);
        silentGain.connect(micCtx.destination);
      }

      setStatus('connected');

      // Prompt Gemini Live to start speaking immediately
      session.sendClientContent({
        turns:
          'Greet the student briefly and ask the next single interview question based on your sprint instructions and saved transcript history.',
        turnComplete: true,
      });
    } catch (err) {
      disconnect();
      setStatus('error');
      setLiveError(
        err instanceof Error ? err.message : 'Unable to start Gemini Live voice session.'
      );
    }
  }, [
    status,
    assessmentId,
    stopAllPlayback,
    schedulePcmAudioChunk,
    flushTurnToServer,
    disconnect,
  ]);

  const toggleMicMute = useCallback(() => {
    micMutedRef.current = !micMutedRef.current;
    setMicMuted(micMutedRef.current);
  }, []);

  const sendTypedLiveMessage = useCallback((text: string) => {
    const trimmed = text.trim();
    if (!trimmed || !sessionRef.current) return;
    currentUserInputRef.current = trimmed;
    currentInputModeRef.current = 'text_fallback_after_stt_failure';
    setLiveUserCaption(trimmed);
    sessionRef.current.sendClientContent({
      turns: trimmed,
      turnComplete: true,
    });
  }, []);

  return {
    status,
    micMuted,
    aiSpeaking,
    activeVoiceName,
    liveAiCaption,
    liveUserCaption,
    liveError,
    micFallbackOnly,
    connect,
    disconnect,
    toggleMicMute,
    stopAllPlayback,
    sendTypedLiveMessage,
  };
}
