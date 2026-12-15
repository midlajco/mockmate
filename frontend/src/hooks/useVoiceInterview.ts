import { useCallback, useEffect, useRef, useState } from 'react';

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
  message?: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((ev: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function useSpeechSynthesis() {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const supported = typeof window !== 'undefined' && 'speechSynthesis' in window;

  const stopSpeaking = useCallback(() => {
    if (!supported) return;
    window.speechSynthesis.cancel();
    setIsSpeaking(false);
  }, [supported]);

  const speak = useCallback(
    (text: string) => {
      if (!supported || isMuted || !text.trim()) return;
      window.speechSynthesis.cancel();

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = 'en-US';
      utterance.rate = 0.98;
      utterance.pitch = 1;

      utterance.onstart = () => setIsSpeaking(true);
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => setIsSpeaking(false);

      window.speechSynthesis.speak(utterance);
    },
    [supported, isMuted]
  );

  useEffect(() => {
    return () => {
      if (supported) {
        window.speechSynthesis.cancel();
      }
    };
  }, [supported]);

  return {
    supported,
    isSpeaking,
    isMuted,
    setIsMuted,
    speak,
    stopSpeaking,
  };
}

export function useSpeechRecognitionWithFallback() {
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const finalBufferRef = useRef('');
  const hadErrorRef = useRef(false);

  const [isListening, setIsListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [interimText, setInterimText] = useState('');
  const [voiceRetryCount, setVoiceRetryCount] = useState<0 | 1>(0);
  const [typingUnlocked, setTypingUnlocked] = useState(false);
  const [sttError, setSttError] = useState<string | null>(null);
  const [sttFailureReason, setSttFailureReason] = useState<string | null>(null);

  const sttSupported = typeof window !== 'undefined' && getSpeechRecognitionCtor() !== null;

  const registerSttFailure = useCallback(
    (reason: string) => {
      setSttFailureReason(reason);
      if (voiceRetryCount === 0) {
        setVoiceRetryCount(1);
        setSttError(
          `Voice recognition failed (${reason}). You have 1 voice retry left — click Record to try again.`
        );
      } else {
        setTypingUnlocked(true);
        setSttError(
          `Voice recognition failed again (${reason}). Typing input is now unlocked with zero penalty.`
        );
      }
    },
    [voiceRetryCount]
  );

  const startListening = useCallback(() => {
    if (typingUnlocked) return;
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      // Browser lacks Web Speech STT -> count failure cleanly through the same 1-retry -> typing rule
      registerSttFailure('Speech recognition is not supported in this browser');
      return;
    }

    try {
      hadErrorRef.current = false;
      setSttError(null);
      finalBufferRef.current = transcript ? `${transcript.trim()} ` : '';
      setInterimText('');

      const recognition = new Ctor();
      recognition.lang = 'en-US';
      recognition.continuous = true;
      recognition.interimResults = true;

      recognition.onresult = (event) => {
        let interim = '';
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const result = event.results[i];
          const text = result[0]?.transcript ?? '';
          if (result.isFinal) {
            finalBufferRef.current += `${text} `;
          } else {
            interim += text;
          }
        }
        setTranscript(finalBufferRef.current.trim());
        setInterimText(interim.trim());
      };

      recognition.onerror = (event) => {
        hadErrorRef.current = true;
        setIsListening(false);
        registerSttFailure(event.error || 'microphone_error');
      };

      recognition.onend = () => {
        setIsListening(false);
        setInterimText('');
        // Never pretend an empty/silent capture succeeded
        if (!hadErrorRef.current && !finalBufferRef.current.trim()) {
          registerSttFailure('no-speech-captured');
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
      setIsListening(true);
    } catch (err) {
      setIsListening(false);
      registerSttFailure(err instanceof Error ? err.message : 'start_failed');
    }
  }, [typingUnlocked, transcript, registerSttFailure]);

  const stopListening = useCallback(() => {
    if (recognitionRef.current && isListening) {
      recognitionRef.current.stop();
    }
  }, [isListening]);

  const resetForNextQuestion = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore abort cleanup
      }
      recognitionRef.current = null;
    }
    finalBufferRef.current = '';
    hadErrorRef.current = false;
    setIsListening(false);
    setTranscript('');
    setInterimText('');
    setVoiceRetryCount(0);
    setTypingUnlocked(false);
    setSttError(null);
    setSttFailureReason(null);
  }, []);

  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  return {
    sttSupported,
    isListening,
    transcript,
    setTranscript,
    interimText,
    voiceRetryCount,
    typingUnlocked,
    sttError,
    sttFailureReason,
    startListening,
    stopListening,
    resetForNextQuestion,
  };
}
