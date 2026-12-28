import type { FinanceChain } from "@/lib/finance/types";
import { normalizeAddress } from "@/lib/finance/validate";

export type EntityTag = {
  chain: FinanceChain;
  address: string;
  name: string;
  kind: "exchange" | "service";
};

const tagged: EntityTag[] = [
  { chain: "eth", address: "0x28c6c06298d514db089934071355e5743bf21d60", name: "Binance", kind: "exchange" },
  { chain: "eth", address: "0x21a31ee1afc51d94c2efcca2092ad1028285549", name: "Binance", kind: "exchange" },
  { chain: "eth", address: "0xdfd5293d8e347dfe59e90efd55b2956a1343963d", name: "Binance", kind: "exchange" },
  { chain: "eth", address: "0x56eddb7aa87536c09ccc2793473599fd21a8b17f", name: "Binance", kind: "exchange" },
  { chain: "eth", address: "0x71660c4005ba85c37ccec55d0c4493e66fe775d3", name: "Coinbase", kind: "exchange" },
  { chain: "eth", address: "0x503828976d22510aad0201ac7ec88293211d23da", name: "Coinbase", kind: "exchange" },
  { chain: "eth", address: "0xddfabcdc4d8ffc6d5beaf154f18b778f892a0740", name: "Coinbase", kind: "exchange" },
  { chain: "eth", address: "0x3cd751e6b0078be393132286c442345e5dc49699", name: "Coinbase", kind: "exchange" },
  { chain: "eth", address: "0xb5d85cbf7cb3ee0d56b3bb207d5fc4b82f43f511", name: "Coinbase", kind: "exchange" },
  { chain: "eth", address: "0xeb2629a2734e272bcc07bda959863f316f4bd4cf", name: "Coinbase", kind: "exchange" },
  { chain: "eth", address: "0xa9d1e08c7793af67e9d92fe308d5697fb81d3e43", name: "Coinbase", kind: "exchange" },
  { chain: "eth", address: "0x77696bb39917c91a0c3908d577d5e322095425ca", name: "Coinbase", kind: "exchange" },
  { chain: "eth", address: "0x2910543af39aba0cd09dbb2d50200b3e800a63d2", name: "Kraken", kind: "exchange" },
  { chain: "eth", address: "0x0a869d79a7052c7f1b55a8ebabbea3420f0d1e13", name: "Kraken", kind: "exchange" },
  { chain: "eth", address: "0xe853c56864a2ebe4576a807d26fdc4a0ada51919", name: "Kraken", kind: "exchange" },
  { chain: "eth", address: "0x267be1c1d684f78cb4f6a176c4911b741e4ffdc0", name: "Kraken", kind: "exchange" },
  { chain: "eth", address: "0xfa52274dd61e1643d2205169732f29114bc240b3", name: "Kraken", kind: "exchange" },
  { chain: "eth", address: "0x53d284357ec70ce289d6d64134dfac8e511c8a3d", name: "Kraken", kind: "exchange" },
  { chain: "eth", address: "0x89e51fa8ca5d66cd220baed62ed01e8951aa7c40", name: "Kraken", kind: "exchange" },
  { chain: "eth", address: "0xc6bed363b30df7f35b601a5547fe56cd31ec63da", name: "Kraken", kind: "exchange" },
  { chain: "btc", address: "34xp4vRoCGJym3xR7yCVPFHoCNxv4Twseo", name: "Binance", kind: "exchange" },
  { chain: "btc", address: "3LYJfcfHPXYJreMsASk2jkn69LWEYKzexb", name: "Binance", kind: "exchange" },
  { chain: "btc", address: "1NDyJtNTjmwk5xPNhjgAMu4HDHigtobu1s", name: "Binance", kind: "exchange" },
  { chain: "btc", address: "bc1qm34lsc65zpw79lxes69zkqmk6ee3ewf0j77s3h", name: "Binance", kind: "exchange" },
  { chain: "sol", address: "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", name: "Binance", kind: "exchange" },
  { chain: "sol", address: "9WzDXwBbmkg8ZTbNMqUxvQRAyrZzDsGYdLVL9zYtAWWM", name: "Binance", kind: "exchange" },
];

const index = new Map(tagged.map((item) => [`${item.chain}:${normalizeAddress(item.chain, item.address)}`, item]));

export function tagAddress(chain: FinanceChain, address: string) {
  if (!address || address === "unknown") return null;
  return index.get(`${chain}:${normalizeAddress(chain, address)}`) ?? null;
}

export const whaleUsd = 10000;
