/**
 * Market reference data and ticker resolution.
 *
 * Single home for the GSE listing, the alias maps that turn what the user typed
 * into what an upstream API expects, and the asset-class labels/colours used by
 * both the Investments page and the dashboard.
 */

export const GSE_STOCKS: { ticker: string; name: string }[] = [
  { ticker: "AADS",      name: "AngloGold Ashanti Depositary Shares" },
  { ticker: "ACCESS",    name: "Access Bank Ghana" },
  { ticker: "ADB",       name: "Agricultural Development Bank" },
  { ticker: "AGA",       name: "AngloGold Ashanti Limited" },
  { ticker: "ALLGH",     name: "Atlantic Lithium Ltd" },
  { ticker: "ALW",       name: "Aluworks Limited" },
  { ticker: "ASG",       name: "Asante Gold Corp" },
  { ticker: "BOPP",      name: "Benso Oil Palm Plantation" },
  { ticker: "CAL",       name: "CalBank Plc" },
  { ticker: "CLYD",      name: "Clydestone Ghana Limited" },
  { ticker: "CMLT",      name: "Camelot Ghana Limited" },
  { ticker: "CPC",       name: "Cocoa Processing Company" },
  { ticker: "DASPHARMA", name: "Dannex Ayrton Starwin Plc" },
  { ticker: "DIGICUT",   name: "Digicut Production & Advertising" },
  { ticker: "EGH",       name: "Ecobank Ghana Limited" },
  { ticker: "EGL",       name: "Enterprise Group Limited" },
  { ticker: "ETI",       name: "Ecobank Transnational Inc." },
  { ticker: "FAB",       name: "First Atlantic Bank" },
  { ticker: "FML",       name: "Fan Milk Plc" },
  { ticker: "GCB",       name: "GCB Bank Limited" },
  { ticker: "GGBL",      name: "Guinness Ghana Breweries" },
  { ticker: "GLD",       name: "NewGold ETF" },
  { ticker: "GOIL",      name: "Ghana Oil Company Limited" },
  { ticker: "HORDS",     name: "Hords Limited" },
  { ticker: "IIL",       name: "Intravenous Infusions Limited" },
  { ticker: "KASA",      name: "KASA" },
  { ticker: "MAC",       name: "Mega African Capital Limited" },
  { ticker: "MMH",       name: "Meridian-Marshall Holdings" },
  { ticker: "MTNGH",     name: "MTN Ghana" },
  { ticker: "PBC",       name: "Produce Buying Company" },
  { ticker: "RBGH",      name: "Republic Bank Ghana Limited" },
  { ticker: "SAMBA",     name: "Samba Foods Limited" },
  { ticker: "SCB",       name: "Standard Chartered Bank Ghana" },
  { ticker: "SCBPREF",   name: "Stanchart Preferential Shares" },
  { ticker: "SIC",       name: "SIC Insurance Company" },
  { ticker: "SOGEGH",    name: "Societe Generale Ghana" },
  { ticker: "TBL",       name: "Trust Bank Gambia Limited" },
  { ticker: "TLW",       name: "Tullow Oil Plc" },
  { ticker: "TOTAL",     name: "TotalEnergies Marketing Ghana" },
  { ticker: "UNIL",      name: "Unilever Ghana Limited" },
  { ticker: "ZEN",       name: "Zen Petroleum Limited" },
];

/** What the user might type → the canonical GSE API name. */
const GSE_ALIASES: Record<string, string> = {
  accessbank: "ACCESS", access_bank: "ACCESS",
  calbank: "CAL", cal_bank: "CAL",
  mtn: "MTNGH", mtnghana: "MTNGH",
  ecobank: "EGH", ecobankghana: "EGH",
  stanchart: "SCB", standardchartered: "SCB",
  gcbbank: "GCB", ghanaoil: "GOIL",
  republic: "RBGH", republicbank: "RBGH",
  guinness: "GGBL", fanmilk: "FML",
  totalenergies: "TOTAL", anglogold: "AADS",
  kasaholdings: "KASA", kasa: "KASA",
  zenpetroleum: "ZEN", zen: "ZEN",
};

export function resolveGseTicker(raw: string): string {
  const lower = (raw ?? "").toLowerCase().replace(/[^a-z0-9_]/g, "");
  const cleaned = lower.replace(/_/g, "");
  return GSE_ALIASES[cleaned] ?? GSE_ALIASES[lower] ?? cleaned.toUpperCase();
}

/** Crypto ticker → CoinGecko id. */
const CRYPTO_IDS: Record<string, string> = {
  btc: "bitcoin", eth: "ethereum", sol: "solana",
  bnb: "binancecoin", xrp: "ripple", ada: "cardano",
  doge: "dogecoin", dot: "polkadot", avax: "avalanche-2",
  matic: "matic-network", pol: "matic-network",
  link: "chainlink", uni: "uniswap", atom: "cosmos",
  ltc: "litecoin", near: "near", apt: "aptos",
  arb: "arbitrum", op: "optimism", sui: "sui",
  pepe: "pepe", shib: "shiba-inu", ton: "the-open-network",
  trx: "tron", xlm: "stellar", usdt: "tether", usdc: "usd-coin",
};

export function resolveCryptoId(ticker: string): string {
  const t = (ticker ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  return CRYPTO_IDS[t] ?? t;
}

export const ASSET_CLASS_LABELS: Record<string, string> = {
  local_stock: "Local Stock",
  foreign_stock: "Foreign Stock",
  crypto: "Crypto",
  fund: "Fund / Other",
};

/** Plural forms, for dashboard groupings. */
export const ASSET_CLASS_LABELS_PLURAL: Record<string, string> = {
  local_stock: "Local Stocks",
  foreign_stock: "Foreign Stocks",
  crypto: "Crypto",
  fund: "Funds",
};

export const ASSET_CLASS_COLORS: Record<string, string> = {
  local_stock: "#06b6d4",
  foreign_stock: "#8b5cf6",
  crypto: "#f59e0b",
  fund: "#10b981",
};
