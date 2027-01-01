"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthProvider";
import { TurnstileField } from "@/components/TurnstileField";
import { BillingWalletPay } from "@/components/BillingWalletPay";
import { billingPacks } from "@/lib/billing/catalog";
import { directDeposit } from "@/lib/billing/deposit";
import { cryptoAssets, paymentUri, type CryptoAssetId } from "@/lib/crypto";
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

function DepositDetails({
  copy,
  copied,
  onCopy,
}: {
  copy: Dictionary["billing"];
  copied: string;
  onCopy: (value: string) => Promise<void>;
}) {
  return (
    <div className="billing-deposit">
      <p>{copy.depositTitle}</p>
      <p>{copy.depositUsdc}</p>
      <p>
        {copy.depositEns}: <code>{directDeposit.ens}</code>{" "}
        <button className="text-button" type="button" onClick={() => void onCopy(directDeposit.ens)}>
          {copied === directDeposit.ens ? copy.copied : copy.copy}
        </button>
      </p>
      <p>
        {copy.depositAddress}: <code>{directDeposit.address}</code>{" "}
        <button className="text-button" type="button" onClick={() => void onCopy(directDeposit.address)}>
          {copied === directDeposit.address ? copy.copied : copy.copy}
        </button>
      </p>
      <p>
        {copy.depositAccount}: <code>{directDeposit.accountNumber}</code>{" "}
        <button className="text-button" type="button" onClick={() => void onCopy(directDeposit.accountNumber)}>
          {copied === directDeposit.accountNumber ? copy.copied : copy.copy}
        </button>
      </p>
      <p>
        {copy.depositRouting}: <code>{directDeposit.routingNumber}</code>{" "}
        <button className="text-button" type="button" onClick={() => void onCopy(directDeposit.routingNumber)}>
          {copied === directDeposit.routingNumber ? copy.copied : copy.copy}
        </button>
      </p>
      <p>
        {copy.depositBank}: {directDeposit.bankName}
      </p>
      <p>
        {copy.depositType}: {directDeposit.accountType}
      </p>
      <p>
        {copy.depositBankAddress}: {directDeposit.bankAddress}
      </p>
    </div>
  );
}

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
  const [packs, setPacks] = useState<readonly Pack[]>(billingPacks);
  const [assets, setAssets] = useState<readonly Asset[]>(cryptoAssets);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [captchaKey, setCaptchaKey] = useState(0);
  const [orders, setOrders] = useState<Invoice[]>([]);
  const [isAdmin, setIsAdmin] = useState(false);
  const [packId, setPackId] = useState("topup-5");
  const [asset, setAsset] = useState<CryptoAssetId>("eth");
  const [method, setMethod] = useState("crypto");
  const [invoice, setInvoice] = useState<Invoice | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState("");
  const [tax, setTax] = useState<TaxInfo | null>(null);
  const [turnstileToken, setTurnstileToken] = useState("");

  const loadBilling = useCallback(async (token: string) => {
    const response = await fetch("/api/billing", { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" });
    if (!response.ok) throw new Error("load");
    const body = await response.json();
    setAccount(body.account);
    if (body.packs?.length) setPacks(body.packs);
    if (body.assets?.length) setAssets(body.assets);
    setOrders(body.invoices ?? []);
    setIsAdmin(Boolean(body.isAdmin));
    setTax(body.tax ?? null);
    setLoadFailed(false);
    const open = (body.invoices as Invoice[] | undefined)?.find((item) =>
      ["pending", "verifying", "needs_review"].includes(item.status),
    );
    setInvoice(open ?? null);
  }, []);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    void user
      .getIdToken()
      .then((token) => (cancelled ? undefined : loadBilling(token)))
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [user, attempt, loadBilling]);

  useEffect(() => {
    if (error) document.getElementById("billing-error")?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [error]);

  function errorText(code: unknown, fallback: string) {
    return typeof code === "string" && code in copy.errors ? copy.errors[code as keyof typeof copy.errors] : fallback;
  }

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
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(errorText(body.error, copy.errors.invoice));
        if (body.error === "open") await loadBilling(token).catch(() => undefined);
        return;
      }
      setInvoice(body.invoice);
      setCopied("");
      setNotice(copy.invoiceCreated);
      await loadBilling(token).catch(() => undefined);
      requestAnimationFrame(() => document.getElementById("billing-invoice")?.scrollIntoView({ behavior: "smooth" }));
    } catch {
      setError(copy.errors.invoice);
    } finally {
      setTurnstileToken("");
      setCaptchaKey((value) => value + 1);
      setBusy(false);
    }
  }

  async function cancelOrder() {
    if (!user || !invoice) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/billing/invoice", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action: "cancel", invoiceId: invoice.id }),
      });
      if (!response.ok) throw new Error("cancel");
      setInvoice(null);
      setNotice(copy.orderCancelled);
      await loadBilling(token).catch(() => undefined);
    } catch {
      setError(copy.errors.invoice);
    } finally {
      setBusy(false);
    }
  }

  async function submitConfirm(txHash: string, senderAddress: string) {
    if (!user || !invoice) return;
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
      const body = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError(errorText(body.error, copy.errors.confirm));
        await loadBilling(token).catch(() => undefined);
        return;
      }
      setAccount(body.account);
      if (body.review) {
        setNotice(copy.reviewSent);
        await loadBilling(token).catch(() => undefined);
        return;
      }
      setInvoice(null);
      setNotice(copy.paid);
      await loadBilling(token).catch(() => undefined);
    } catch {
      setError(copy.errors.confirm);
    } finally {
      setBusy(false);
    }
  }

  async function confirmPayment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await submitConfirm(String(form.get("txHash") ?? "").trim(), String(form.get("senderAddress") ?? "").trim());
  }

  async function copyAddress(address: string) {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(address);
    } catch {
      setCopied("");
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
        {loadFailed && !account ? (
          <>
            <p className="form-error" role="alert">
              {copy.errors.load}
            </p>
            <button
              className="button ghost-ink"
              type="button"
              onClick={() => {
                setLoadFailed(false);
                setAttempt((value) => value + 1);
              }}
            >
              {copy.retry}
            </button>
          </>
        ) : (
          <h2>{account ? fill(copy.creditsLeft, { credits: String(account.usableCredits) }) : finance.loading}</h2>
        )}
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

      {notice ? (
        <p className="sheet form-success" role="status">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="sheet form-error" id="billing-error" role="alert">
          {error}
        </p>
      ) : null}
      {busy ? (
        <p className="sheet" role="status">
          {finance.loading}
        </p>
      ) : null}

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
              <option value="deposit">{copy.methodDeposit}</option>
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
          ) : method === "deposit" ? (
            <>
              <p>{copy.depositLead}</p>
              <DepositDetails copy={copy} copied={copied} onCopy={copyAddress} />
            </>
          ) : (
            <p>{copy.manualLead}</p>
          )}
          {method === "crypto" && selected ? <p>{fill(copy.companyAddress, { address: selected.address })}</p> : null}
          <TurnstileField action="billing" onToken={setTurnstileToken} resetKey={captchaKey} />
          {invoice ? <p>{copy.errors.open}</p> : null}
          <button className="button" type="submit" disabled={busy || Boolean(invoice)}>
            {copy.createInvoice}
          </button>
        </form>
      </section>

      {invoice ? (
        <section className="sheet billing-invoice" id="billing-invoice">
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
                  {copied === invoice.address ? copy.copied : copy.copy}
                </button>
              </p>
              {payUri ? <PayQr value={payUri} /> : null}
              {payUri ? (
                <p>
                  <a href={payUri}>{copy.openWallet}</a>
                </p>
              ) : null}
              {invoice.asset ? (
                <BillingWalletPay
                  asset={invoice.asset}
                  address={invoice.address}
                  amountUnits={invoice.amountUnits}
                  copy={copy}
                  busy={busy}
                  onPaid={submitConfirm}
                />
              ) : null}
            </>
          ) : invoice.method === "deposit" ? (
            <>
              <DepositDetails copy={copy} copied={copied} onCopy={copyAddress} />
              <p>{fill(copy.depositPay, { id: invoice.publicId, usd: invoice.usd })}</p>
            </>
          ) : (
            <p>{fill(copy.manualPay, { id: invoice.publicId, usd: invoice.usd })}</p>
          )}
          <p>{fill(copy.invoiceExpires, { date: `${new Date(invoice.expiresAt).toISOString().replace("T", " ").slice(0, 16)} UTC` })}</p>
          <form className="contact-form" onSubmit={confirmPayment}>
            <label>
              {invoice.method === "manual" || invoice.method === "deposit" ? copy.paymentReference : copy.txHash}
              <input name="txHash" required maxLength={120} />
            </label>
            <label>
              {copy.senderAddress}
              <input name="senderAddress" maxLength={120} />
            </label>
            <button className="button" type="submit" disabled={busy}>
              {invoice.method === "manual" || invoice.method === "deposit" ? copy.submitReview : copy.confirm}
            </button>
          </form>
          <p className="fine-print">
            {invoice.method === "deposit" ? copy.depositHint : invoice.method === "manual" ? copy.manualHint : copy.confirmHint}
          </p>
          {invoice.status === "needs_review" ? <p>{copy.reviewSent}</p> : null}
          {invoice.status === "pending" ? (
            <button className="text-button" type="button" disabled={busy} onClick={() => void cancelOrder()}>
              {copy.cancelOrder}
            </button>
          ) : null}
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

    </div>
  );
}
