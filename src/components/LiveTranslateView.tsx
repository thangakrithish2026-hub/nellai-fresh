import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Volume2 } from 'lucide-react';
import { getActiveAuthToken } from '../lib/firebase';

function float32ToPcm16Base64(float32: Float32Array): string {
  const buf = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function pcm16Base64ToFloat32(base64: string): Float32Array<ArrayBuffer> {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = bytes.byteLength / 2;
  const buffer = new ArrayBuffer(sampleCount * 4);
  const out = new Float32Array(buffer);
  for (let i = 0; i < sampleCount; i++) {
    out[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return out;
}

export default function LiveTranslateView() {
  const [targetLang, setTargetLang] = useState<'en' | 'ta'>('en');
  const [status, setStatus] = useState<'idle' | 'connecting' | 'live'>('idle');
  const [inputText, setInputText] = useState('');
  const [outputText, setOutputText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);

  const stopSession = () => {
    try {
      processorRef.current?.disconnect();
    } catch {}
    processorRef.current = null;
    try {
      streamRef.current?.getTracks().forEach((t) => t.stop());
    } catch {}
    streamRef.current = null;
    try {
      void inputCtxRef.current?.close();
    } catch {}
    inputCtxRef.current = null;
    try {
      void outputCtxRef.current?.close();
    } catch {}
    outputCtxRef.current = null;
    try {
      wsRef.current?.close();
    } catch {}
    wsRef.current = null;
    nextStartTimeRef.current = 0;
    setStatus('idle');
  };

  useEffect(() => {
    return () => stopSession();
  }, []);

  const startSession = async () => {
    setError(null);
    setInputText('');
    setOutputText('');
    setStatus('connecting');

    try {
      const idToken = await getActiveAuthToken();
      if (!idToken) throw new Error('Please sign in first.');

      const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(
        `${proto}//${location.host}/ws/translate?token=${encodeURIComponent(idToken)}&target=${targetLang}`,
      );
      wsRef.current = ws;

      const outputCtx = new AudioContext({ sampleRate: 24000 });
      outputCtxRef.current = outputCtx;
      nextStartTimeRef.current = 0;

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.error) {
            setError(msg.error);
            stopSession();
            return;
          }
          if (msg.status === 'ready') {
            setStatus('live');
          }
          if (msg.inputTranscript) {
            setInputText((prev) => (prev ? `${prev} ${msg.inputTranscript}` : msg.inputTranscript));
          }
          if (msg.outputTranscript) {
            setOutputText((prev) => (prev ? `${prev} ${msg.outputTranscript}` : msg.outputTranscript));
          }
          if (msg.audio && outputCtxRef.current) {
            const ctx = outputCtxRef.current;
            const samples = pcm16Base64ToFloat32(msg.audio);
            const buffer = ctx.createBuffer(1, samples.length, 24000);
            buffer.copyToChannel(samples, 0);
            const src = ctx.createBufferSource();
            src.buffer = buffer;
            src.connect(ctx.destination);
            const now = ctx.currentTime;
            const startAt = Math.max(now, nextStartTimeRef.current);
            src.start(startAt);
            nextStartTimeRef.current = startAt + buffer.duration;
          }
          if (msg.interrupted) {
            nextStartTimeRef.current = 0;
          }
        } catch {
          // ignore malformed frame
        }
      };

      ws.onerror = () => {
        setError('WebSocket connection failed. Please try again.');
        stopSession();
      };

      ws.onclose = () => {
        setStatus((prev) => (prev === 'idle' ? 'idle' : 'idle'));
      };

      const mediaStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = mediaStream;
      const inputCtx = new AudioContext({ sampleRate: 16000 });
      inputCtxRef.current = inputCtx;
      const source = inputCtx.createMediaStreamSource(mediaStream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;

      source.connect(processor);
      processor.connect(inputCtx.destination);

      processor.onaudioprocess = (e) => {
        if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
          const base64 = float32ToPcm16Base64(e.inputBuffer.getChannelData(0));
          wsRef.current.send(JSON.stringify({ audio: base64 }));
        }
      };
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to start microphone.');
      stopSession();
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Live Voice Translation
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Real-time speech-to-speech translation between Tamil and English at your billing counter.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-md">
          <button
            type="button"
            disabled={status !== 'idle'}
            onClick={() => setTargetLang('en')}
            className={`px-3 py-1.5 text-xs font-semibold rounded whitespace-nowrap ${
              targetLang === 'en' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Speak Tamil → Hear English
          </button>
          <button
            type="button"
            disabled={status !== 'idle'}
            onClick={() => setTargetLang('ta')}
            className={`px-3 py-1.5 text-xs font-semibold rounded whitespace-nowrap ${
              targetLang === 'ta' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Speak English → Hear Tamil
          </button>
        </div>
      </div>

      {error && (
        <div className="p-3 rounded-md bg-red-50 border border-red-200 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-lg p-6 flex flex-col items-center text-center">
        <button
          type="button"
          onClick={status === 'idle' ? startSession : stopSession}
          className={`w-20 h-20 rounded-full flex items-center justify-center transition-colors ${
            status === 'live'
              ? 'bg-red-600 hover:bg-red-700 text-white'
              : status === 'connecting'
                ? 'bg-amber-600 text-white'
                : 'bg-nellai-blue hover:bg-nellai-blue-dark text-white'
          }`}
          aria-label={status === 'idle' ? 'Start live translation' : 'Stop live translation'}
        >
          {status === 'idle' ? <Mic className="w-8 h-8" /> : <Square className="w-7 h-7" />}
        </button>

        <p className="mt-4 font-display text-base font-semibold text-slate-900">
          {status === 'idle'
            ? 'Tap microphone to start live translation'
            : status === 'connecting'
              ? 'Connecting audio stream...'
              : 'Live — speak naturally into your microphone'}
        </p>
        <p className="mt-1 text-xs text-slate-500 flex items-center gap-1.5">
          <Volume2 className="w-3.5 h-3.5" />
          16kHz mic input · 24kHz translated voice output
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="bg-white border border-slate-200 rounded-lg p-5 min-h-[180px]">
          <p className="text-xs font-semibold text-slate-500">Original Speech</p>
          <p className="mt-3 text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
            {inputText || 'Spoken words will appear here live.'}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-5 min-h-[180px]">
          <p className="text-xs font-semibold text-nellai-blue">
            Translated ({targetLang === 'ta' ? 'Tamil' : 'English'})
          </p>
          <p className="mt-3 text-sm text-slate-900 leading-relaxed whitespace-pre-wrap">
            {outputText || 'Translated speech text and audio will stream here.'}
          </p>
        </div>
      </div>
    </div>
  );
}
