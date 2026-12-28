"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "@/components/AuthProvider";
import type { Dictionary } from "@/lib/i18n";
import { localePath, type Locale } from "@/lib/i18n/config";

type Order = {
  id: string;
  publicId: string;
  uid: string;
  email: string;
  usd: string;
  credits: number;
  method: string;
  status: string;
  paymentReference: string;
};

type Jurisdiction = {
  code: string;
  name: string;
  registrationStatus: string;
  taxName: string;
  taxId: string;
  rateBps: number;
  collectTax: boolean;
  notes: string;
};

export function AdminBillingDesk({
  locale,
  copy,
  finance,
}: {
  locale: Locale;
  copy: Dictionary["billing"];
  finance: Dictionary["finance"];
}) {
  const { user, ready } = useAuth();
  const [orders, setOrders] = useState<Order[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [jurisdictions, setJurisdictions] = useState<Jurisdiction[]>([]);
  const [mailCounts, setMailCounts] = useState<{ account: number; contact: number; unsubscribed: number } | null>(null);

  useEffect(() => {
    if (!user || !allowed) return;
    void user.getIdToken().then(async (token) => {
      const response = await fetch("/api/mail/send", { headers: { Authorization: `Bearer ${token}` } });
      if (response.ok) setMailCounts(await response.json());
    }).catch(() => undefined);
  }, [user, allowed]);

  async function load(token: string) {
    const response = await fetch("/api/billing/admin", { headers: { Authorization: `Bearer ${token}` } });
    const body = await response.json();
    if (response.status === 403) {
      setError(copy.errors.admin);
      setAllowed(false);
      setOrders([]);
      return;
    }
    if (!response.ok) throw new Error("admin");
    setAllowed(true);
    setOrders(body.orders ?? []);
    setJurisdictions(body.jurisdictions ?? []);
  }

  useEffect(() => {
    if (!user) return;
    void user.getIdToken().then(async (token) => {
      try {
        const response = await fetch("/api/billing/admin", { headers: { Authorization: `Bearer ${token}` } });
        const body = await response.json();
        if (response.status === 403) {
          setError(body.error === "verify" ? copy.errors.verify : copy.errors.admin);
          setAllowed(false);
          setOrders([]);
          return;
        }
        if (!response.ok) throw new Error("admin");
        setAllowed(true);
        setOrders(body.orders ?? []);
        setJurisdictions(body.jurisdictions ?? []);
      } catch {
        setError(copy.errors.load);
      }
    });
  }, [user, copy.errors.admin, copy.errors.load, copy.errors.verify]);

  async function review(invoiceId: string, action: "approve" | "reject", note: string) {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/billing/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, invoiceId, note }),
      });
      if (!response.ok) throw new Error("review");
      await load(token);
    } catch {
      setError(copy.errors.confirm);
    } finally {
      setBusy(false);
    }
  }

  async function grant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!user) return;
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    setBusy(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/billing/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: "grant",
          uid: String(form.get("uid") ?? "").trim(),
          credits: Number(form.get("credits") ?? 0),
          days: Number(form.get("days") ?? 0),
          plan: String(form.get("plan") ?? ""),
          note: String(form.get("note") ?? "").trim(),
        }),
      });
      if (!response.ok) throw new Error("grant");
      formEl.reset();
    } catch {
      setError(copy.errors.confirm);
    } finally {
      setBusy(false);
    }
  }

  async function saveTax(code: string, form: FormData) {
    if (!user) return;
    setBusy(true);
    setError("");
    try {
      const token = await user.getIdToken();
      const response = await fetch("/api/billing/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          action: "tax",
          code,
          registrationStatus: String(form.get("registrationStatus") ?? ""),
          taxName: String(form.get("taxName") ?? ""),
          taxId: String(form.get("taxId") ?? ""),
          rateBps: Number(form.get("rateBps") ?? 0),
          collectTax: form.get("collectTax") === "on",
          notes: String(form.get("notes") ?? ""),
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error("tax");
      setJurisdictions(body.jurisdictions ?? []);
    } catch {
      setError(copy.errors.confirm);
    } finally {
      setBusy(false);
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

  if (!allowed) {
    return error ? <p className="sheet form-error">{error}</p> : <p className="sheet">{finance.loading}</p>;
  }

  return (
    <div className="billing-desk">
      <section className="sheet">
        <h2>{copy.adminQueue}</h2>
        {orders.length === 0 ? <p>{copy.adminEmpty}</p> : null}
        <ul className="finance-list">
          {orders.map((order) => (
            <li key={order.id}>
              <strong>
                {order.publicId} · {order.status}
              </strong>
              <span>
                {order.email || order.uid} · ${order.usd} · {order.method}
                {order.paymentReference ? ` · ${order.paymentReference}` : ""}
              </span>
              <form
                className="contact-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  const note = String(new FormData(event.currentTarget).get("note") ?? "");
                  void review(order.id, "approve", note);
                }}
              >
                <label>
                  {copy.adminNote}
                  <input name="note" required minLength={4} maxLength={200} />
                </label>
                <button className="button" type="submit" disabled={busy}>
                  {copy.adminApprove}
                </button>
                <button
                  className="button ghost-ink"
                  type="button"
                  disabled={busy}
                  onClick={(event) => {
                    const form = event.currentTarget.form;
                    const note = form ? String(new FormData(form).get("note") ?? "") : "";
                    void review(order.id, "reject", note);
                  }}
                >
                  {copy.adminReject}
                </button>
              </form>
            </li>
          ))}
        </ul>
      </section>

      <section className="sheet">
        <h2>{copy.adminGrant}</h2>
        <form className="contact-form" onSubmit={grant}>
          <label>
            {copy.adminUid}
            <input name="uid" required maxLength={128} />
          </label>
          <label>
            {copy.adminCredits}
            <input name="credits" type="number" min="0" defaultValue="0" />
          </label>
          <label>
            {copy.adminDays}
            <input name="days" type="number" min="0" defaultValue="0" />
          </label>
          <label>
            {copy.adminPlan}
            <select name="plan" defaultValue="">
              <option value="">{copy.planFree}</option>
              <option value="monthly">{copy.monthPack.replace("{usd}", "12").replace("{credits}", "200")}</option>
            </select>
          </label>
          <label>
            {copy.adminNote}
            <input name="note" required minLength={4} maxLength={200} />
          </label>
          <button className="button" type="submit" disabled={busy}>
            {copy.adminGrant}
          </button>
        </form>
      </section>

      <section className="sheet">
        <h2>{copy.adminMailTitle}</h2>
        <p>{copy.adminMailLead}</p>
        {mailCounts ? (
          <p>
            {copy.adminMailCounts
              .replace("{account}", String(mailCounts.account))
              .replace("{contact}", String(mailCounts.contact))
              .replace("{unsubscribed}", String(mailCounts.unsubscribed))}
          </p>
        ) : null}
        <form
          className="contact-form"
          onSubmit={(event) => {
            event.preventDefault();
            if (!user) return;
            const form = new FormData(event.currentTarget);
            setBusy(true);
            setError("");
            setNotice("");
            void (async () => {
              let cursor = "";
              let sent = 0;
              let total = 0;
              try {
                do {
                  const token = await user.getIdToken();
                  const response = await fetch("/api/mail/send", {
                    method: "POST",
                    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
                    body: JSON.stringify({
                      subject: String(form.get("subject") ?? ""),
                      text: String(form.get("text") ?? ""),
                      audience: String(form.get("audience") ?? "all"),
                      only: String(form.get("only") ?? ""),
                      cursor,
                    }),
                  });
                  const body = (await response.json().catch(() => ({}))) as { sent?: number; total?: number; next?: string };
                  if (!response.ok) throw new Error("mail");
                  sent += body.sent ?? 0;
                  total = body.total ?? total;
                  cursor = body.next ?? "";
                  setNotice(copy.adminMailSent.replace("{sent}", String(sent)).replace("{total}", String(total)));
                } while (cursor);
              } catch {
                setError(copy.errors.confirm);
              } finally {
                setBusy(false);
              }
            })();
          }}
        >
          <label>
            {copy.adminMailAudience}
            <select name="audience" defaultValue="all">
              <option value="all">{copy.adminMailAll}</option>
              <option value="account">{copy.adminMailAccounts}</option>
              <option value="contact">{copy.adminMailContacts}</option>
            </select>
          </label>
          <label>
            {copy.adminMailOnly}
            <input name="only" type="email" maxLength={120} />
          </label>
          <label>
            {copy.adminMailSubject}
            <input name="subject" required minLength={2} maxLength={120} />
          </label>
          <label>
            {copy.adminMailBody}
            <textarea name="text" required minLength={2} maxLength={4000} rows={5} />
          </label>
          <button className="button" type="submit" disabled={busy}>
            {copy.adminMailSend}
          </button>
        </form>
      </section>

      <section className="sheet">
        <h2>{copy.adminTaxTitle}</h2>
        <p>{copy.adminTaxLead}</p>
        {jurisdictions.map((item) => (
          <form
            className="contact-form"
            key={item.code}
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              void saveTax(item.code, form);
            }}
          >
            <h3>
              {item.name} · {item.code}
            </h3>
            <label>
              {copy.adminTaxStatus}
              <select name="registrationStatus" defaultValue={item.registrationStatus}>
                <option value="pending">{copy.adminTaxPending}</option>
                <option value="unregistered">{copy.adminTaxUnregistered}</option>
                <option value="registered">{copy.adminTaxRegistered}</option>
              </select>
            </label>
            <label>
              {copy.adminTaxName}
              <input name="taxName" defaultValue={item.taxName} maxLength={40} />
            </label>
            <label>
              {copy.adminTaxId}
              <input name="taxId" defaultValue={item.taxId} maxLength={80} />
            </label>
            <label>
              {copy.adminTaxRate}
              <input name="rateBps" type="number" min="0" max="3000" defaultValue={item.rateBps} />
            </label>
            <label>
              <input name="collectTax" type="checkbox" defaultChecked={item.collectTax} /> {copy.adminTaxCollect}
            </label>
            <label>
              {copy.adminNote}
              <input name="notes" defaultValue={item.notes} maxLength={400} />
            </label>
            <button className="button" type="submit" disabled={busy}>
              {copy.adminTaxSave}
            </button>
          </form>
        ))}
      </section>

      {notice ? <p className="sheet form-success">{notice}</p> : null}
      {error ? <p className="sheet form-error">{error}</p> : null}
    </div>
  );
}
