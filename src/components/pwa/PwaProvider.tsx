"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";

export type PromptOutcome = "accepted" | "dismissed" | "unavailable";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
}

export interface PwaInstall {
  /** True once the browser has offered a native install prompt. */
  canInstall: boolean;
  /** True when running from the home screen (or an installed window). */
  isStandalone: boolean;
  /** True on iPhone/iPad Safari where only the manual share sheet flow exists. */
  isIos: boolean;
  /** Opens the deferred native prompt. Resolves to the user's choice. */
  promptInstall: () => Promise<PromptOutcome>;
}

const UNAVAILABLE: PwaInstall = {
  canInstall: false,
  isStandalone: false,
  isIos: false,
  promptInstall: async () => "unavailable",
};

export const PwaContext = createContext<PwaInstall>(UNAVAILABLE);

export function usePwaInstall(): PwaInstall {
  return useContext(PwaContext);
}

function detectIos(): boolean {
  if (typeof window === "undefined") return false;
  const ua = window.navigator.userAgent;
  if (/iPad|iPhone|iPod/.test(ua)) return true;
  // iPadOS 13+ reports a desktop Safari user agent.
  return window.navigator.platform === "MacIntel" && window.navigator.maxTouchPoints > 1;
}

function detectStandalone(): boolean {
  if (typeof window === "undefined") return false;
  const navigatorWithStandalone = window.navigator as Navigator & { standalone?: boolean };
  if (navigatorWithStandalone.standalone === true) return true;
  return window.matchMedia("(display-mode: standalone)").matches;
}

/**
 * Installability plumbing for RADAR: registers the shell service worker, tracks the
 * browser's beforeinstallprompt / appinstalled events, and exposes them through context.
 * Renders no visual output, so it can wrap the whole app without affecting layout.
 */
export function PwaProvider({ children }: { children: ReactNode }) {
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);
  const [isIos, setIsIos] = useState(false);

  useEffect(() => {
    setIsStandalone(detectStandalone());
    setIsIos(detectIos());

    const media = window.matchMedia("(display-mode: standalone)");
    const onDisplayModeChange = () => setIsStandalone(detectStandalone());
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", onDisplayModeChange);
    } else if (typeof media.addListener === "function") {
      media.addListener(onDisplayModeChange);
    }

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstallEvent(null);
      setIsStandalone(true);
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    return () => {
      if (typeof media.removeEventListener === "function") {
        media.removeEventListener("change", onDisplayModeChange);
      } else if (typeof media.removeListener === "function") {
        media.removeListener(onDisplayModeChange);
      }
      window.removeEventListener("beforeinstallprompt", onBeforeInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
    };
  }, []);

  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // Base path is empty in this app, so "/sw.js" resolves at the origin root.
    navigator.serviceWorker
      .register("/sw.js", { scope: "/", updateViaCache: "none" })
      .catch(() => {
        // No retries here on purpose: the app stays fully usable without a worker.
      });
  }, []);

  const promptInstall = useCallback(async (): Promise<PromptOutcome> => {
    if (!installEvent) return "unavailable";
    try {
      await installEvent.prompt();
      const choice = await installEvent.userChoice;
      setInstallEvent(null);
      return choice.outcome === "accepted" ? "accepted" : "dismissed";
    } catch {
      setInstallEvent(null);
      return "unavailable";
    }
  }, [installEvent]);

  const value = useMemo<PwaInstall>(
    () => ({
      canInstall: installEvent !== null,
      isStandalone,
      isIos,
      promptInstall,
    }),
    [installEvent, isStandalone, isIos, promptInstall],
  );

  return <PwaContext.Provider value={value}>{children}</PwaContext.Provider>;
}
