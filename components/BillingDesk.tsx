"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthProvider";
import { TurnstileField } from "@/components/TurnstileField";
import { paymentUri, type CryptoAssetId } from "@/lib/crypto";
import { fill, type Dictionary } from "@/lib/i18n";
import { localePath, type Locale } from "@/lib/i18n/config";

type Account = {
  credits: number;
  usableCredits: number;
  expiresAt: string;
  expired: boolean;
  plan: string;
  planExpiresAt: string | null;
  planActive: boolean;
  walletLimit: number;
};

type Pack = { id: string; kind: string; usd: number; credits: number; days: number };
type Asset = { id: CryptoAssetId; symbol: string; network: string; address: string };
type Invoice = {
  id: string;
  publicId: string;
  usd: string;
  credits: number;
  method: string;
  asset: CryptoAssetId | "";
  symbol: string;
  network: string;
  address: string;
  amount: string;
  amountUnits: string;
  status: string;
  expiresAt: string;
  taxUsd?: string;
  taxName?: string;
  subtotalUsd?: string;
  country?: string;
};

type TaxInfo = {
  country: string;
  jurisdiction: string;
  registrationStatus: string;
  taxName: string;
  collectTax: boolean;
  reason: string;
};

function PayQr({ value }: { value: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let cancelled = false;
    import("qrcode")
      .then((QRCode) =>
        QRCode.toDataURL(value, {
          margin: 1,
          width: 220,
          color: { dark: "#1b1714", light: "#fffaf3" },
        }),
      )
      .then((url) => {
        if (!cancelled) setSrc(url);
      });
    return () => {
      cancelled = true;
    };
  }, [value]);
  if (!src) return <div className="qr-skeleton" aria-hidden="true" />;
  return (
    // Generated data URL, not a remote asset.
    // eslint-disable-next-line @next/next/no-img-element
    <img className="pay-qr" src={src} alt="" width={220} height={220} />
  );
}

export function BillingDesk({
  locale,
  copy,
  finance,
}: {
  locale: Locale;
  copy: Dictionary["billing"];
  finance: Dictionary["finance"];
}) {
  const { user, ready } = useAuth();
  const [account, setAccount] = useState<Account | null>(null);
  const [packs, setPacks] = useState<Pack[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [orders, setOrders] = useState<Invoice[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [packId, setPackId] = useState("topup-5");
  const [asset, setAsset] = useState<CryptoAssetId>("eth");
  const [method, setMethod] = useState("crypto");
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [tax, setTax] = useState<TaxInfo | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");

  async function loadBilling(token: string) {
    const response = await fetch("/api/billing", { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (!response.ok) throw new Error("load");
    setAccount(body.account);
    setPacks(body.packs);
    setAssets(body.assets);
    setOrders(body.invoices ?? []);
    setIsAdmin(Boolean(body.isAdmin));
    setTax(body.tax ?? null);
    const open = (body.invoices as Invoice[] | undefined)?.find((item) =>
      ["pending", "verifying", "needs_review"].includes(item.status),
    );
    if (open) setInvoice(open);
  }

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void user.getIdToken().then(async (token) => {
      try {
        if (!cancelled) await loadBilling(token);
      } catch {
        if (!cancelled) setError(copy.errors.load);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [user, copy.errors.load]);

  async function startInvoice(event: FormEvent) {
    event.preventDefault();
    if (!user) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/billing/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ packId, asset, method, turnstileToken }),
      });
      const body = await response.json();
      if (response.status === 409) {
        setError(copy.errors.open);
        return;
      }
      if (response.status === 403) {
        setError(copy.errors.captcha);
        return;
      }
      if (!response.ok) throw new Error("invoice");
      setInvoice(body.invoice);
      await loadBilling(token);
    } catch {
      setError(copy.errors.invoice);
    } finally {
      setBusy(false);
    }
  }

  async function confirmPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !invoice) return;
    const form = new FormData(event.currentTarget);
    const txHash = String(form.get("txHash") ?? "").trim();
    const senderAddress = String(form.get("senderAddress") ?? "").trim();
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/billing/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ invoiceId: invoice.id, txHash, senderAddress }),
      });
      const body = await response.json();
      if (!response.ok) {
        const code = typeof body.error === "string" ? body.error : "confirm";
        setError(copy.errors[code as keyof typeof copy.errors] ?? copy.errors.confirm);
        await loadBilling(token);
        return;
      }
      setAccount(body.account);
      if (body.review) {
        setNotice(copy.reviewSent);
        await loadBilling(token);
        return;
      }
      setInvoice(null);
      await loadBilling(token);
    } catch {
      setError(copy.errors.confirm);
    } finally {
      setBusy(false);
    }
  }

  async function copyAddress(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  if (!ready) return <p className="sheet">{finance.loading}</p>;
  if (!user) {
    return (
      <p className="sheet">
        {copy.needSignIn} <a href={localePath(locale, "/account")}>{finance.signIn}</a>
      </p>
    );
  }

  const selected = assets.find((item) => item.id === asset);
  const payUri =
    invoice && invoice.method === "crypto" && invoice.asset
      ? paymentUri(invoice.asset, invoice.address, invoice.amount, invoice.amountUnits)
      : "";

  return (
    <div className="billing-desk">
      <section className="sheet">
        <p className="eyebrow">{copy.balance}</p>
        <h2>{account ? fill(copy.creditsLeft, { credits: String(account.usableCredits) }) : finance.loading}</h2>
        {account ? (
          <>
            <p>
              {account.expired || account.usableCredits <= 0
                ? copy.needTopUp
                : fill(copy.expires, { date: `${new Date(account.expiresAt).toISOString().replace("T", " ").slice(0, 16)} UTC` })}
            </p>
            <p>
              {account.planActive && account.planExpiresAt
                ? fill(copy.planActive, { date: `${new Date(account.planExpiresAt).toISOString().replace("T", " ").slice(0, 16)} UTC` })
                : copy.planFree}
            </p>
            <p>{fill(copy.walletLimit, { count: String(account.walletLimit) })}</p>
          </>
        ) : null}
        <p>{copy.lookupCost}</p>
        {isAdmin ? (
          <p>
            <a href={localePath(locale, "/admin/billing")}>{copy.adminLink}</a>
          </p>
        ) : null}
      </section>

      <section className="sheet">
        <h2>{copy.plans}</h2>
        <p>{copy.payLead}</p>
        {tax ? (
          <p>
            {fill(copy.taxLocation, { country: tax.country, jurisdiction: tax.jurisdiction })}{" "}
            {tax.reason === "applied"
              ? fill(copy.taxApplied, { name: tax.taxName || copy.taxNameFallback })
              : tax.reason === "pending"
                ? copy.taxPending
                : copy.taxUnregistered}
          </p>
        ) : null}
        <form className="contact-form" onSubmit={startInvoice}>
          <label>
            {copy.pack}
            <select value={packId} onChange={(event) => setPackId(event.target.value)}>
              {packs.map((pack) => (
                <option key={pack.id} value={pack.id}>
                  {pack.kind === "subscription"
                    ? fill(copy.monthPack, { usd: String(pack.usd), credits: String(pack.credits) })
                    : fill(copy.topupPack, { usd: String(pack.usd), credits: String(pack.credits) })}
                </option>
              ))}
            </select>
          </label>
          <label>
            {copy.method}
            <select value={method} onChange={(event) => setMethod(event.target.value)}>
              <option value="crypto">{copy.methodCrypto}</option>
              <option value="manual">{copy.methodManual}</option>
            </select>
          </label>
          {method === "crypto" ? (
            <label>
              {copy.asset}
              <select value={asset} onChange={(event) => setAsset(event.target.value as CryptoAssetId)}>
                {assets.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.symbol} · {item.network}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p>{copy.manualLead}</p>
          )}
          {method === "crypto" && selected ? <p>{fill(copy.companyAddress, { address: selected.address })}</p> : null}
          <TurnstileField action="billing" onToken={setTurnstileToken} />
          <button className="button" type="submit" disabled={busy}>
            {copy.createInvoice}
          </button>
        </form>
      </section>

      {invoice ? (
        <section className="sheet billing-invoice">
          <h2>{copy.invoiceTitle}</h2>
          <p>{fill(copy.orderId, { id: invoice.publicId })}</p>
          <p>{fill(copy.orderStatus, { status: invoice.status })}</p>
          {invoice.taxUsd && invoice.taxUsd !== "0.00" ? (
            <p>
              {fill(copy.taxLine, {
                name: invoice.taxName || copy.taxNameFallback,
                tax: invoice.taxUsd,
                subtotal: invoice.subtotalUsd || invoice.usd,
              })}
            </p>
          ) : (
            <p>{copy.taxNone}</p>
          )}
          {invoice.method === "crypto" ? (
            <>
              <p>{fill(copy.sendExact, { amount: invoice.amount, symbol: invoice.symbol, usd: invoice.usd })}</p>
              <p>{invoice.address}</p>
              <p>
                <button className="text-button" type="button" onClick={() => copyAddress(invoice.address)}>
                  {copied ? copy.copied : copy.copy}
                </button>
              </p>
              {payUri ? <PayQr value={payUri} /> : null}
              {payUri ? (
                <p>
                  <a href={payUri}>{copy.openWallet}</a>
                </p>
              ) : null}
            </>
          ) : (
            <p>{fill(copy.manualPay, { id: invoice.publicId, usd: invoice.usd })}</p>
          )}
          <p>{fill(copy.invoiceExpires, { date: `${new Date(invoice.expiresAt).toISOString().replace("T", " ").slice(0, 16)} UTC` })}</p>
          <form className="contact-form" onSubmit={confirmPayment}>
            <label>
              {invoice.method === "manual" ? copy.paymentReference : copy.txHash}
              <input name="txHash" required maxLength={120} />
            </label>
            <label>
              {copy.senderAddress}
              <input name="senderAddress" maxLength={120} />
            </label>
            <button className="button" type="submit" disabled={busy}>
              {invoice.method === "manual" ? copy.submitReview : copy.confirm}
            </button>
          </form>
          <p className="fine-print">{invoice.method === "manual" ? copy.manualHint : copy.confirmHint}</p>
          {invoice.status === "needs_review" ? <p>{copy.reviewSent}</p> : null}
        </section>
      ) : null}

      {orders.length > 0 ? (
        <section className="sheet">
          <h2>{copy.history}</h2>
          <ul className="finance-list">
            {orders.map((order) => (
              <li key={order.id}>
                <strong>
                  {order.publicId} · {order.status}
                </strong>
                <span>
                  ${order.usd} · {order.credits} · {order.method}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {notice ? <p className="sheet">{notice}</p> : null}
      {error ? <p className="sheet form-error">{error}</p> : null}
      {busy ? <p className="sheet">{finance.loading}</p> : null}
    </div>
  );
}
