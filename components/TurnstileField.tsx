"use client";

import Script from "next/script";
import { useEffect, useRef, useState } from "react";

type TurnstileApi = {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      callback: (token: string) => void;
    },
  ) => string;
  reset: (widgetId: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

export function TurnstileField({
  action,
  onToken,
}: {
  action: string;
  onToken: (token: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const widgetId = useRef<string | null>(null);
  const [sitekey, setSitekey] = useState("");

  useEffect(() => {
    let cancelled = false;
    void fetch("/api/compliance")
      .then(async (response) => {
        if (!response.ok) return {};
        return (await response.json()) as { turnstileSiteKey?: string };
      })
      .then((body: { turnstileSiteKey?: string }) => {
        if (!cancelled) setSitekey(body.turnstileSiteKey ?? "");
      })
      .catch(() => {
        if (!cancelled) setSitekey("");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!sitekey || !container.current || !window.turnstile || widgetId.current) return;
    widgetId.current = window.turnstile.render(container.current, {
      sitekey,
      action,
      callback: onToken,
    });
  }, [sitekey, action, onToken]);

  if (!sitekey) return null;

  return (
    <>
      <Script
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={() => {
          if (!sitekey || !container.current || !window.turnstile || widgetId.current) return;
          widgetId.current = window.turnstile.render(container.current, {
            sitekey,
            action,
            callback: onToken,
          });
        }}
      />
      <div ref={container} />
    </>
  );
}

export function resetTurnstile() {
  return;
}
