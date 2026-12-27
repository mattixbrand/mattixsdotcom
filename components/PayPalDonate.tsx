"use client";

import { useEffect } from "react";

const sdkSrc = "https://www.paypalobjects.com/donate/sdk/donate-sdk.js";
const hostedButtonId = "XF6LQZ3U4426C";

type PayPalDonation = {
  Donation: {
    Button: (options: {
      env: string;
      hosted_button_id: string;
      image: { src: string; alt: string; title: string };
    }) => { render: (selector: string) => void };
  };
};

function paypalApi() {
  return (window as Window & { PayPal?: PayPalDonation }).PayPal;
}

function renderButton() {
  const api = paypalApi();
  const host = document.getElementById("donate-button");
  if (!api || !host) return;
  host.replaceChildren();
  api.Donation.Button({
    env: "production",
    hosted_button_id: hostedButtonId,
    image: {
      src: "https://www.paypalobjects.com/en_US/i/btn/btn_donateCC_LG.gif",
      alt: "Donate with PayPal button",
      title: "PayPal - The safer, easier way to pay online!",
    },
  }).render("#donate-button");
}

export function PayPalDonate() {
  useEffect(() => {
    if (paypalApi()) {
      renderButton();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>(`script[src="${sdkSrc}"]`);
    const script = existing ?? document.createElement("script");
    if (!existing) {
      script.src = sdkSrc;
      script.charset = "UTF-8";
      script.async = true;
      document.body.appendChild(script);
    }
    script.addEventListener("load", renderButton);
    return () => script.removeEventListener("load", renderButton);
  }, []);

  return (
    <div id="donate-button-container" className="nav-donate">
      <div id="donate-button">
        <a href={`https://www.paypal.com/donate/?hosted_button_id=${hostedButtonId}`} target="_blank" rel="noreferrer">
          <img
            src="https://www.paypalobjects.com/en_US/i/btn/btn_donateCC_LG.gif"
            alt="Donate with PayPal button"
            title="PayPal - The safer, easier way to pay online!"
          />
        </a>
      </div>
    </div>
  );
}
