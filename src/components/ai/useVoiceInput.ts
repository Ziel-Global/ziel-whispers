import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

interface SpeechRecognitionEventLike {
  results: ArrayLike<{ 0: { transcript: string } }>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/**
 * Browser Web Speech API hook with explicit start/stop, editable transcript output,
 * and non-destructive fallback when unsupported (UX-05).
 */
export function useVoiceInput() {
  const [isRecording, setIsRecording] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const abort = useCallback(() => {
    if (recognitionRef.current) {
      try {
        recognitionRef.current.abort();
      } catch {
        // ignore abort errors
      }
      recognitionRef.current = null;
    }
    setIsRecording(false);
  }, []);

  useEffect(() => abort, [abort]);

  const toggleRecording = useCallback((onTranscript: (text: string) => void) => {
    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      toast.info("Voice input is unavailable in this browser. Please type your command.");
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore stop errors
      }
      return;
    }

    try {
      const recognition = new Ctor();
      recognitionRef.current = recognition;
      recognition.lang = "en-GB";
      recognition.interimResults = false;
      recognition.continuous = false;

      setIsRecording(true);
      toast.info("Listening… speak your command.");

      recognition.onresult = (event) => {
        const transcript = Array.from(event.results)
          .map((item) => item[0]?.transcript || "")
          .join(" ")
          .trim();
        if (transcript) {
          onTranscript(transcript);
          toast.success("Transcript added. Review and edit before sending.");
        }
      };

      recognition.onerror = () => {
        toast.error("Voice input could not be completed. Please type your command.");
      };

      recognition.onend = () => {
        recognitionRef.current = null;
        setIsRecording(false);
      };

      recognition.start();
    } catch {
      recognitionRef.current = null;
      setIsRecording(false);
      toast.info("Voice input is unavailable. Please type your command.");
    }
  }, []);

  return { isRecording, toggleRecording, abort };
}
