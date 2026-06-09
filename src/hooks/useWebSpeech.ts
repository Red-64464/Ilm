'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export interface WebSpeechOptions {
  lang?: string;
  continuous?: boolean;
  interimResults?: boolean;
  onInterim?: (text: string) => void;
  onFinal?: (text: string) => void;
  onError?: (error: string) => void;
  onEnd?: () => void;
}

export function useWebSpeech(options: WebSpeechOptions = {}) {
  const { lang = 'fr-FR', continuous = false, interimResults = true } = options;
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const [listening, setListening] = useState(false);
  const recRef = useRef<InstanceType<typeof SpeechRecognition> | null>(null);
  const activeRef = useRef(false);

  const isSupported =
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  const stop = useCallback(() => {
    activeRef.current = false;
    recRef.current?.stop();
    setListening(false);
  }, []);

  const start = useCallback(() => {
    if (!isSupported) {
      optionsRef.current.onError?.('Reconnaissance vocale non supportée par ce navigateur. Utilisez Chrome ou Edge.');
      return;
    }
    const w = window as Window;
    const API = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!API) return;
    const rec = new API();
    rec.lang = lang;
    rec.continuous = continuous;
    rec.interimResults = interimResults;
    rec.maxAlternatives = 1;

    rec.onresult = (event) => {
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0]?.transcript ?? '';
        if (result.isFinal) {
          optionsRef.current.onFinal?.(text);
        } else {
          optionsRef.current.onInterim?.(text);
        }
      }
    };

    rec.onerror = (event) => {
      if (event.error === 'aborted') return;
      optionsRef.current.onError?.(`Erreur : ${event.error}`);
      setListening(false);
      activeRef.current = false;
    };

    rec.onend = () => {
      if (activeRef.current && continuous) {
        try { rec.start(); } catch { /* already started */ }
        return;
      }
      setListening(false);
      optionsRef.current.onEnd?.();
    };

    activeRef.current = true;
    rec.start();
    recRef.current = rec;
    setListening(true);
  }, [isSupported, lang, continuous, interimResults]);

  useEffect(() => () => { activeRef.current = false; recRef.current?.stop(); }, []);

  return { listening, start, stop, isSupported };
}
