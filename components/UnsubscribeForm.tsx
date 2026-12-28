"use client";

import { useState } from "react";
import type { Dictionary } from "@/lib/i18n";

export function UnsubscribeForm({ copy, token }: { copy: Dictionary["account"]; token: string }) {
  const [status, setStatus] = useState<"idle" | "done" | "error">("idle");

  return (
    <section className="sheet account-desk">
      {status === "done" ? <p className="form-success">{copy.unsubscribed}</p> : null}
      {status === "error" ? <p className="form-error">{copy.securityError}</p> : null}
      <button
        className="button"
        type="button"
        onClick={() => {
          void fetch("/api/mail/unsubscribe", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ token }),
          }).then((response) => setStatus(response.ok ? "done" : "error"));
        }}
      >
        {copy.unsubscribeAction}
      </button>
    </section>
  );
}
