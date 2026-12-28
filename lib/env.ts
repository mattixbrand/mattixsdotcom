import "server-only";

function read(name: string) {
  return process.env[name]?.trim() ?? "";
}

export function serverSecrets() {
  return {
    blockchainApiKey: read("BLOCKCHAIN_API_KEY"),
    alchemyApiKey: read("ALCHEMY_API_KEY"),
    bitqueryApiKey: read("BITQUERY_API_KEY"),
    etherscanApiKey: read("ETHERSCAN_API_KEY"),
    solanaRpcUrl: read("SOLANA_RPC_URL"),
    databaseUrl: read("DATABASE_URL"),
    databaseUrlUnpooled: read("DATABASE_URL_UNPOOLED"),
    neonAuthBaseUrl: read("NEON_AUTH_BASE_URL"),
    neonAuthJwksUrl: read("NEON_AUTH_JWKS_URL"),
    neonDataApiUrl: read("NEON_DATA_API_URL"),
    storageAccessKeyId: read("AWS_ACCESS_KEY_ID"),
    storageSecretAccessKey: read("AWS_SECRET_ACCESS_KEY"),
    storageEndpoint: read("AWS_ENDPOINT_URL_S3"),
    storageRegion: read("AWS_REGION"),
    billingAdminEmails: read("BILLING_ADMIN_EMAILS"),
    turnstileSecret: read("TURNSTILE_SECRET"),
    turnstileSiteKey: read("TURNSTILE_SITE_KEY") || read("NEXT_PUBLIC_TURNSTILE_SITE_KEY"),
    redisUrl: read("REDIS_URL"),
  };
}

export function isBillingAdmin(email: string) {
  const allowed = serverSecrets()
    .billingAdminEmails.split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
  return Boolean(email) && allowed.includes(email.trim().toLowerCase());
}

export function solanaRpcEndpoints() {
  const secrets = serverSecrets();
  const endpoints: Array<{ url: string; source: string }> = [];
  if (secrets.solanaRpcUrl) endpoints.push({ url: secrets.solanaRpcUrl, source: "Solana RPC" });
  if (secrets.alchemyApiKey) {
    endpoints.push({
      url: `https://solana-mainnet.g.alchemy.com/v2/${secrets.alchemyApiKey}`,
      source: "Alchemy Solana",
    });
  }
  endpoints.push({ url: "https://api.mainnet-beta.solana.com", source: "public Solana RPC" });
  return endpoints;
}

export function configuredServices() {
  const secrets = serverSecrets();
  return {
    blockchain: Boolean(secrets.blockchainApiKey),
    alchemy: Boolean(secrets.alchemyApiKey),
    bitquery: Boolean(secrets.bitqueryApiKey),
    etherscan: Boolean(secrets.etherscanApiKey),
    solanaRpc: Boolean(secrets.solanaRpcUrl || secrets.alchemyApiKey),
    neonPostgres: Boolean(secrets.databaseUrl),
    neonAuth: Boolean(secrets.neonAuthBaseUrl),
    neonDataApi: Boolean(secrets.neonDataApiUrl),
    neonStorage: Boolean(secrets.storageAccessKeyId && secrets.storageSecretAccessKey && secrets.storageEndpoint),
    redis: Boolean(secrets.redisUrl),
  };
}
