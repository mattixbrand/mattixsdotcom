"use client";

import { useState } from "react";
import { fill, type Dictionary } from "@/lib/i18n";
import {
  connectWallet,
  errorCode,
  sendEth,
  sendSol,
  shortAddress,
  solanaProvider,
  walletConnectProjectId,
  walletOpenUrl,
  type EthereumProvider,
  type WalletKind,
} from "@/lib/web3";

const wallets: { id: WalletKind; label: string }[] = [
  { id: "metamask", label: "MetaMask" },
  { id: "trust", label: "Trust Wallet" },
  { id: "coinbase", label: "Coinbase Wallet" },
  { id: "walletconnect", label: "WalletConnect" },
];

export function BillingWalletPay({
  asset,
  address,
  amountUnits,
  copy,
  busy,
  onPaid,
}: {
  asset: string;
  address: string;
  amountUnits: string;
  copy: Dictionary["billing"];
  busy: boolean;
  onPaid: (txHash: string, senderAddress: string) => Promise<void>;
}) {
  const [kind, setKind] = useState<WalletKind | "">("");
  const [account, setAccount] = useState("");
  const [provider, setProvider] = useState<EthereumProvider | null>(null);
  const [notice, setNotice] = useState("");
  const [working, setWorking] = useState(false);

  async function connect(next: WalletKind) {
    setNotice("");
    setWorking(true);
    setKind(next);
    try {
      if (next === "walletconnect" && !walletConnectProjectId()) {
        setNotice(copy.walletConnectNeedId);
        return;
      }
      if (asset === "sol" && next !== "walletconnect") {
        const solana = solanaProvider();
        if (!solana) {
          setNotice(fill(copy.walletMissing, { label: wallets.find((item) => item.id === next)?.label ?? next }));
          return;
        }
        const connected = solana.publicKey ? { publicKey: solana.publicKey } : await solana.connect();
        setAccount(connected.publicKey.toString());
        setProvider(null);
        return;
      }
      if (asset !== "eth") {
        setNotice(copy.walletEthOnly);
        return;
      }
      const nextProvider = await connectWallet(next);
      if (!nextProvider) {
        setNotice(fill(copy.walletMissing, { label: wallets.find((item) => item.id === next)?.label ?? next }));
        return;
      }
      const accounts = (await nextProvider.request({ method: "eth_requestAccounts" })) as string[];
      setProvider(nextProvider);
      setAccount(accounts[0] ?? "");
    } catch (error) {
      setNotice(errorCode(error) === 4001 ? copy.walletRejected : copy.walletFailed);
    } finally {
      setWorking(false);
    }
  }

  async function pay() {
    if (!kind) return;
    setNotice("");
    setWorking(true);
    try {
      if (asset === "sol") {
        const result = await sendSol(amountUnits);
        if (!result) {
          setNotice(fill(copy.walletMissing, { label: "Solana" }));
          return;
        }
        await onPaid(result.hash, result.account);
        return;
      }
      if (!provider) {
        setNotice(copy.walletNeedConnect);
        return;
      }
      const result = await sendEth(provider, amountUnits, address);
      setAccount(result.account);
      await onPaid(result.hash, result.account);
    } catch (error) {
      const code = errorCode(error);
      if (code === 4001) setNotice(copy.walletRejected);
      else if (code === "low") setNotice(copy.walletLow);
      else setNotice(copy.walletFailed);
    } finally {
      setWorking(false);
    }
  }

  if (asset !== "eth" && asset !== "sol") return <p>{copy.walletBtcHint}</p>;

  return (
    <div className="billing-wallet-pay">
      <p>{copy.walletPayLead}</p>
      <div className="web3-actions">
        {wallets.map((wallet) => (
          <button
            key={wallet.id}
            className="pay-button"
            type="button"
            disabled={busy || working}
            onClick={() => void connect(wallet.id)}
          >
            {fill(copy.connectWallet, { label: wallet.label })}
          </button>
        ))}
      </div>
      {account ? <p>{fill(copy.walletConnected, { account: shortAddress(account) })}</p> : null}
      {account ? (
        <button className="button" type="button" disabled={busy || working} onClick={() => void pay()}>
          {working ? copy.walletPaying : copy.payWithWallet}
        </button>
      ) : null}
      {kind && !account ? (
        <p>
          <a href={walletOpenUrl(kind)}>{fill(copy.openWalletApp, { label: wallets.find((item) => item.id === kind)?.label ?? kind })}</a>
        </p>
      ) : null}
      {notice ? (
        <p className="fine-print" role="status">
          {notice}
        </p>
      ) : null}
    </div>
  );
}
