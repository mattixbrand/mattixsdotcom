"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { signOutAccount } from "@/lib/account/sign-out";
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
} from "firebase/firestore";
import { useAuth } from "@/components/AuthProvider";
import { getFirebaseAuth, getFirebaseDb } from "@/lib/firebase/client";
import { answerAnalyst, investigationReport, type PortfolioSnapshot, type WalletIntel } from "@/lib/finance/intel";
import { financeChains, type AddressLookup, type FinanceAlert, type FinanceNote, type FinanceWallet } from "@/lib/finance/types";
import { validateWatchTarget } from "@/lib/finance/validate";
import { fill, type Dictionary } from "@/lib/i18n";
import { localePath, type Locale } from "@/lib/i18n/config";

type Explain = { net: number; headline: string; counterparties: string[] };
type CreditAccount = { usableCredits: number; expiresAt: string; expired: boolean; walletLimit: number };
type MarketRow = {
  symbol: string;
  priceUsd: number | null;
  change24h: number | null;
  volume24h: number | null;
  high24h: number | null;
  low24h: number | null;
};
type ModuleId = "overview" | "flow" | "watch" | "investigate" | "ai" | "market" | "reports" | "api";

function download(name: string, body: string, type: string) {
  const blob = new Blob([body], { type });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}

export function FinanceApp({ locale, copy }: { locale: Locale; copy: Dictionary["finance"] }) {
  const { user, ready } = useAuth();
  const [wallets, setWallets] = useState<FinanceWallet[]>([]);
  const [alerts, setAlerts] = useState<FinanceAlert[]>([]);
  const [notes, setNotes] = useState<FinanceNote[]>([]);
  const [selected, setSelected] = useState<FinanceWallet | null>(null);
  const [lookup, setLookup] = useState<AddressLookup | null>(null);
  const [intel, setIntel] = useState<WalletIntel | null>(null);
  const [explain, setExplain] = useState<Explain | null>(null);
  const [portfolio, setPortfolio] = useState<PortfolioSnapshot | null>(null);
  const [markets, setMarkets] = useState<MarketRow[]>([]);
  const [module, setModule] = useState<ModuleId>("overview");
  const [answer, setAnswer] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [credits, setCredits] = useState<CreditAccount | null>(null);

  useEffect(() => {
    if (!user) return;
    const db = getFirebaseDb();
    const profile = doc(db, "users", user.uid);
    const displayName = (user.displayName || user.email || "Mattix user").slice(0, 80);
    const email = user.email || `${user.uid}@users.mattixs.com`;
    void getDoc(profile).then((snap) => {
      if (!snap.exists()) {
        return setDoc(profile, {
          uid: user.uid,
          displayName,
          email,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      return updateDoc(profile, { displayName, email, updatedAt: serverTimestamp() });
    });

    const unsubWallets = onSnapshot(query(collection(db, "users", user.uid, "wallets")), (snap) => {
      setWallets(snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<FinanceWallet, "id">) })));
    });
    const unsubAlerts = onSnapshot(query(collection(db, "users", user.uid, "alerts")), (snap) => {
      setAlerts(snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<FinanceAlert, "id">) })));
    });
    const unsubNotes = onSnapshot(query(collection(db, "users", user.uid, "notes")), (snap) => {
      setNotes(snap.docs.map((item) => ({ id: item.id, ...(item.data() as Omit<FinanceNote, "id">) })));
    });
    void user.getIdToken().then(async (token) => {
      const response = await fetch("/api/billing", { headers: { Authorization: `Bearer ${token}` } });
      if (!response.ok) return;
      const body = await response.json();
      setCredits(body.account);
    });
    void fetch("/api/finance/market")
      .then((response) => response.json())
      .then((body) => setMarkets(body.markets ?? []))
      .catch(() => setMarkets([]));

    return () => {
      unsubWallets();
      unsubAlerts();
      unsubNotes();
    };
  }, [user]);

  const triggered = useMemo(() => {
    if (!intel) return [];
    return alerts.filter((alert) => {
      if (!alert.enabled || alert.walletId !== selected?.id) return false;
      if (alert.kind === "balance") return (intel.lookup.usd ?? 0) >= alert.thresholdUsd;
      if (alert.kind === "inflow") return intel.txs.some((tx) => tx.direction === "in" && (tx.usd ?? 0) >= alert.thresholdUsd);
      if (alert.kind === "outflow") return intel.txs.some((tx) => tx.direction === "out" && (tx.usd ?? 0) >= alert.thresholdUsd);
      if (alert.kind === "whale") return intel.whales.some((tx) => (tx.usd ?? 0) >= alert.thresholdUsd);
      if (alert.kind === "exchange") return intel.exchangeHits.some((tx) => (tx.usd ?? 0) >= alert.thresholdUsd);
      return intel.risk.some((item) => item.level === "high");
    });
  }, [alerts, intel, selected]);

  async function addWallet(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    setError("");
    const target = event.currentTarget;
    const form = new FormData(target);
    const parsed = validateWatchTarget({
      chain: form.get("chain"),
      address: form.get("address"),
      label: form.get("label"),
    });
    if (!parsed.ok) {
      setError(copy.errors[parsed.error as keyof typeof copy.errors]);
      return;
    }
    if (credits && wallets.length >= credits.walletLimit) {
      setError(copy.errors.walletLimit);
      return;
    }
    await addDoc(collection(getFirebaseDb(), "users", user.uid, "wallets"), {
      uid: user.uid,
      ...parsed.value,
      createdAt: serverTimestamp(),
    });
    target.reset();
  }

  async function inspect(wallet: FinanceWallet) {
    if (!user) return;
    setSelected(wallet);
    setBusy(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/finance/lookup", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ chain: wallet.chain, address: wallet.address }),
      });
      const body = await response.json();
      if (response.status === 402) {
        setError(copy.errors.credits);
        if (body.account) setCredits(body.account);
        return;
      }
      if (!response.ok) throw new Error("lookup");
      setLookup(body.lookup);
      setExplain(body.explain);
      setIntel(body.intel);
      if (body.account) setCredits(body.account);
    } catch {
      setError(copy.errors.lookup);
    } finally {
      setBusy(false);
    }
  }

  async function refreshPortfolio() {
    if (!user || wallets.length === 0) return;
    setBusy(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/finance/portfolio", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          wallets: wallets.map((wallet) => ({ chain: wallet.chain, address: wallet.address, label: wallet.label })),
        }),
      });
      const body = await response.json();
      if (response.status === 402) {
        setError(copy.errors.credits);
        if (body.account) setCredits(body.account);
        if (body.portfolio) setPortfolio(body.portfolio);
        return;
      }
      if (!response.ok) throw new Error("portfolio");
      setPortfolio(body.portfolio);
      if (body.account) setCredits(body.account);
    } catch {
      setError(copy.errors.lookup);
    } finally {
      setBusy(false);
    }
  }

  async function addAlert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user || !selected) return;
    const target = event.currentTarget;
    const form = new FormData(target);
    const thresholdUsd = Number(form.get("thresholdUsd"));
    const kind = String(form.get("kind") ?? "balance") as FinanceAlert["kind"];
    if (!Number.isFinite(thresholdUsd) || thresholdUsd <= 0) {
      setError(copy.errors.threshold);
      return;
    }
    await addDoc(collection(getFirebaseDb(), "users", user.uid, "alerts"), {
      uid: user.uid,
      walletId: selected.id,
      kind,
      thresholdUsd,
      enabled: true,
      createdAt: serverTimestamp(),
    });
    target.reset();
  }

  async function addNote(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const target = event.currentTarget;
    const form = new FormData(target);
    const title = String(form.get("title") ?? "").trim();
    const body = String(form.get("body") ?? "").trim();
    if (title.length < 2 || body.length < 2) {
      setError(copy.errors.note);
      return;
    }
    await addDoc(collection(getFirebaseDb(), "users", user.uid, "notes"), {
      uid: user.uid,
      title: title.slice(0, 80),
      body: body.slice(0, 2000),
      address: selected?.address ?? "",
      createdAt: serverTimestamp(),
    });
    target.reset();
  }

  function askAnalyst(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = String(new FormData(event.currentTarget).get("question") ?? "");
    setAnswer(answerAnalyst(question, portfolio, intel));
  }

  if (!ready) return <p className="sheet">{copy.loading}</p>;
  if (!user) {
    return (
      <p className="sheet">
        {copy.needSignIn} <a href={localePath(locale, "/finance")}>{copy.signIn}</a>
      </p>
    );
  }

  const modules: Array<{ id: ModuleId; label: string }> = [
    { id: "overview", label: copy.navOverview },
    { id: "flow", label: copy.navFlow },
    { id: "watch", label: copy.navWatch },
    { id: "investigate", label: copy.navInvestigate },
    { id: "ai", label: copy.navAi },
    { id: "market", label: copy.navMarket },
    { id: "reports", label: copy.navReports },
    { id: "api", label: copy.navApi },
  ];
  const flowRows = intel?.txs ?? portfolio?.wallets.flatMap((item) => item.txs) ?? [];
  const exchangeRows = intel?.exchangeHits ?? portfolio?.wallets.flatMap((item) => item.exchangeHits) ?? [];
  const whaleRows = intel?.whales ?? portfolio?.wallets.flatMap((item) => item.whales) ?? [];
  const riskRows = intel?.risk ?? portfolio?.wallets.flatMap((item) => item.risk) ?? [];
  const reportText = intel ? investigationReport(intel, notes.filter((note) => !selected || note.address === selected.address)) : "";

  return (
    <div className="finance-app">
      <section className="sheet finance-toolbar">
        <div>
          <p className="eyebrow">{copy.signedIn}</p>
          <h2>{user.email}</h2>
        </div>
        <div className="account-actions">
          <a className="button ghost-ink" href={localePath(locale, "/billing")}>
            {credits
              ? `${copy.topUp} · ${copy.credits}: ${credits.usableCredits} · ${wallets.length}/${credits.walletLimit}`
              : copy.topUp}
          </a>
          <button
            className="button"
            type="button"
            onClick={() => {
              void user.getIdToken().then((token) => signOutAccount(getFirebaseAuth(), token));
            }}
          >
            {copy.signOut}
          </button>
        </div>
      </section>
      {credits && (credits.expired || credits.usableCredits <= 0) ? (
        <p className="sheet form-error">
          {copy.errors.credits} <a href={localePath(locale, "/billing")}>{copy.topUp}</a>
        </p>
      ) : null}

      <nav className="sheet finance-modules" aria-label={copy.appTitle}>
        {modules.map((item) => (
          <button
            key={item.id}
            className={module === item.id ? "button" : "button ghost-ink"}
            type="button"
            onClick={() => setModule(item.id)}
          >
            {item.label}
          </button>
        ))}
      </nav>

      <section className="sheet finance-grid">
        <form className="contact-form" onSubmit={addWallet}>
          <h2>{copy.watchTitle}</h2>
          <label>
            {copy.label}
            <input name="label" required minLength={2} maxLength={40} />
          </label>
          <label>
            {copy.chain}
            <select name="chain" defaultValue="eth">
              {financeChains.map((chain) => (
                <option key={chain} value={chain}>
                  {chain.toUpperCase()}
                </option>
              ))}
            </select>
          </label>
          <label>
            {copy.address}
            <input name="address" required maxLength={80} />
          </label>
          <button className="button" type="submit">
            {copy.addWallet}
          </button>
        </form>

        <div>
          <h2>{copy.wallets}</h2>
          {wallets.length === 0 ? <p>{copy.emptyWallets}</p> : null}
          <ul className="finance-list">
            {wallets.map((wallet) => (
              <li key={wallet.id}>
                <button type="button" onClick={() => inspect(wallet)}>
                  <strong>{wallet.label}</strong>
                  <span>
                    {wallet.chain.toUpperCase()} · {wallet.address}
                  </span>
                </button>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => deleteDoc(doc(getFirebaseDb(), "users", user.uid, "wallets", wallet.id))}
                >
                  {copy.remove}
                </button>
              </li>
            ))}
          </ul>
          <p>{copy.portfolioCost}</p>
          <button className="button" type="button" onClick={() => void refreshPortfolio()} disabled={busy || wallets.length === 0}>
            {copy.refreshPortfolio}
          </button>
        </div>
      </section>

      {error ? <p className="sheet form-error">{error}</p> : null}
      {busy ? <p className="sheet">{copy.loading}</p> : null}

      {module === "overview" ? (
        <section className="sheet">
          <h2>{copy.totalAssets}</h2>
          {portfolio ? (
            <>
              <p className="finance-total">${portfolio.totalUsd.toFixed(2)}</p>
              <p>
                {copy.cashFlow}: ${portfolio.inflowUsd.toFixed(2)} in · ${portfolio.outflowUsd.toFixed(2)} out
              </p>
              <p>
                {copy.netFlow}: ${portfolio.netFlowUsd.toFixed(2)}
              </p>
              <h3>{copy.allocation}</h3>
              <ul className="finance-list">
                {portfolio.allocation.map((item) => (
                  <li key={item.symbol}>
                    <strong>
                      {item.symbol} · {(item.share * 100).toFixed(1)}%
                    </strong>
                    <span>${item.usd.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
              <h3>{copy.networkExposure}</h3>
              <ul className="finance-list">
                {portfolio.networks.map((item) => (
                  <li key={item.chain}>
                    <strong>
                      {item.chain.toUpperCase()} · {item.wallets}
                    </strong>
                    <span>${item.usd.toFixed(2)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>{copy.emptyIntel}</p>
          )}
        </section>
      ) : null}

      {module === "flow" ? (
        <section className="sheet">
          <h2>{copy.moneyFlow}</h2>
          {flowRows.length === 0 ? <p>{copy.emptyIntel}</p> : null}
          <ul className="finance-list">
            {flowRows.map((tx) => (
              <li key={`${tx.hash}-${tx.direction}-${tx.counterparty}`}>
                <strong>
                  {tx.direction} {tx.amount.toFixed(6)} {tx.symbol}
                  {tx.usd !== null ? ` · $${tx.usd.toFixed(2)}` : ""}
                </strong>
                <span>
                  {tx.counterparty}
                  {tx.entity ? ` · ${tx.entity}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {module === "watch" ? (
        <section className="sheet finance-grid">
          <div>
            <h2>{copy.exchangeMonitor}</h2>
            {exchangeRows.length === 0 ? <p>{copy.noExchange}</p> : null}
            <ul className="finance-list">
              {exchangeRows.map((tx) => (
                <li key={`ex-${tx.hash}-${tx.counterparty}`}>
                  <strong>
                    {tx.entity} · {tx.direction}
                  </strong>
                  <span>
                    {tx.amount.toFixed(6)} {tx.symbol} · {tx.counterparty}
                  </span>
                </li>
              ))}
            </ul>
            <h2>{copy.whaleMonitor}</h2>
            {whaleRows.length === 0 ? <p>{copy.noWhale}</p> : null}
            <ul className="finance-list">
              {whaleRows.map((tx) => (
                <li key={`wh-${tx.hash}-${tx.counterparty}`}>
                  <strong>
                    {tx.direction} ${ (tx.usd ?? 0).toFixed(2) }
                  </strong>
                  <span>{tx.counterparty}</span>
                </li>
              ))}
            </ul>
          </div>
          <div>
            <h2>{copy.riskAnalysis}</h2>
            <ul className="finance-list">
              {riskRows.map((item, index) => (
                <li key={`${item.id}-${index}`}>
                  <strong>
                    {item.level} · {item.title}
                  </strong>
                  <span>{item.detail}</span>
                </li>
              ))}
            </ul>
            {selected ? (
              <form className="contact-form" onSubmit={addAlert}>
                <h2>{copy.alerts}</h2>
                <label>
                  {copy.alertKind}
                  <select name="kind" defaultValue="balance">
                    <option value="balance">{copy.kindBalance}</option>
                    <option value="inflow">{copy.kindInflow}</option>
                    <option value="outflow">{copy.kindOutflow}</option>
                    <option value="whale">{copy.kindWhale}</option>
                    <option value="exchange">{copy.kindExchange}</option>
                    <option value="risk">{copy.kindRisk}</option>
                  </select>
                </label>
                <label>
                  {copy.threshold}
                  <input name="thresholdUsd" type="number" min="1" step="1" required />
                </label>
                <button className="button" type="submit">
                  {copy.addAlert}
                </button>
              </form>
            ) : (
              <p>{copy.emptyIntel}</p>
            )}
            {triggered.length > 0 ? <p className="form-error">{copy.alertHit}</p> : null}
          </div>
        </section>
      ) : null}

      {module === "investigate" ? (
        <section className="sheet finance-grid">
          <div>
            <h2>{copy.walletIntel}</h2>
            {intel && lookup ? (
              <>
                <p className="eyebrow">{lookup.source}</p>
                <h3>
                  {lookup.balance.toFixed(6)} {lookup.symbol}
                </h3>
                <p>{lookup.usd !== null ? `$${lookup.usd.toFixed(2)}` : copy.noPrice}</p>
                <p>{explain?.headline}</p>
                <p>{fill(copy.interactions, { count: String(intel.interactions), parties: String(intel.uniqueCounterparties) })}</p>
                <ul className="finance-list">
                  {intel.txs.map((tx) => (
                    <li key={`${tx.hash}-${tx.direction}-${tx.counterparty}`}>
                      <strong>
                        {tx.direction} {tx.amount.toFixed(6)} {tx.symbol}
                      </strong>
                      <span>
                        {tx.counterparty}
                        {tx.entity ? ` · ${tx.entity}` : ""}
                      </span>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p>{copy.emptyIntel}</p>
            )}
          </div>
          <div>
            <form className="contact-form" onSubmit={addNote}>
              <h2>{copy.notes}</h2>
              <label>
                {copy.noteTitle}
                <input name="title" required minLength={2} maxLength={80} />
              </label>
              <label>
                {copy.noteBody}
                <textarea name="body" required minLength={2} maxLength={2000} />
              </label>
              <button className="button" type="submit">
                {copy.addNote}
              </button>
            </form>
            <ul className="finance-list">
              {notes.map((note) => (
                <li key={note.id}>
                  <strong>{note.title}</strong>
                  <span>{note.body}</span>
                </li>
              ))}
            </ul>
            {reportText ? (
              <>
                <h2>{copy.investigate}</h2>
                <pre className="finance-report">{reportText}</pre>
                <button className="button" type="button" onClick={() => download("mattix-investigation.txt", reportText, "text/plain")}>
                  {copy.downloadReport}
                </button>
              </>
            ) : null}
          </div>
        </section>
      ) : null}

      {module === "ai" ? (
        <section className="sheet">
          <h2>{copy.analyst}</h2>
          <p>{copy.analystLead}</p>
          <form className="contact-form" onSubmit={askAnalyst}>
            <label>
              {copy.ask}
              <input name="question" required maxLength={200} />
            </label>
            <button className="button" type="submit">
              {copy.ask}
            </button>
          </form>
          {answer ? <p>{answer}</p> : null}
        </section>
      ) : null}

      {module === "market" ? (
        <section className="sheet">
          <h2>{copy.marketTitle}</h2>
          <ul className="finance-list">
            {markets.map((item) => (
              <li key={item.symbol}>
                <strong>
                  {item.symbol} · {item.priceUsd !== null ? `$${item.priceUsd.toFixed(2)}` : copy.noPrice}
                </strong>
                <span>
                  {item.change24h !== null ? `${item.change24h.toFixed(2)}%` : "—"} · vol {item.volume24h ?? "—"} · {item.low24h ?? "—"}–
                  {item.high24h ?? "—"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {module === "reports" ? (
        <section className="sheet">
          <h2>{copy.reports}</h2>
          <p>
            <button
              className="button"
              type="button"
              disabled={!portfolio}
              onClick={() =>
                download(
                  "mattix-portfolio.csv",
                  ["symbol,usd,share", ...(portfolio?.allocation.map((item) => `${item.symbol},${item.usd},${item.share}`) ?? [])].join("\n"),
                  "text/csv",
                )
              }
            >
              {copy.exportPortfolio}
            </button>
          </p>
          <p>
            <button
              className="button"
              type="button"
              disabled={flowRows.length === 0}
              onClick={() =>
                download(
                  "mattix-transactions.csv",
                  [
                    "hash,direction,amount,symbol,usd,counterparty,entity",
                    ...flowRows.map(
                      (tx) => `${tx.hash},${tx.direction},${tx.amount},${tx.symbol},${tx.usd ?? ""},${tx.counterparty},${tx.entity ?? ""}`,
                    ),
                  ].join("\n"),
                  "text/csv",
                )
              }
            >
              {copy.exportTxs}
            </button>
          </p>
        </section>
      ) : null}

      {module === "api" ? (
        <section className="sheet">
          <h2>{copy.apiTitle}</h2>
          <p>{copy.apiLead}</p>
          <pre className="finance-report">{`POST /api/v1/lookup
Authorization: Bearer <Firebase ID token>
Content-Type: application/json

{ "chain": "eth", "address": "0x..." }`}</pre>
        </section>
      ) : null}
    </div>
  );
}
