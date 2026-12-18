// Built cleanly by scripts/build-server.mjs for tsx-free Node.js production execution.
var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// server/db/pool.ts
var pool_exports = {};
__export(pool_exports, {
  closePool: () => closePool,
  getPool: () => getPool,
  isPostgresConfigured: () => isPostgresConfigured,
  isProductionMode: () => isProductionMode,
  pgQuery: () => pgQuery,
  pingPostgres: () => pingPostgres,
  setPoolForTest: () => setPoolForTest,
  withTransaction: () => withTransaction
});
import { Pool } from "pg";
function isPostgresConfigured() {
  if (process.env.DATABASE_URL?.trim()) return true;
  if (process.env.PGHOST?.trim() && process.env.PGDATABASE?.trim() && process.env.PGUSER?.trim()) {
    return true;
  }
  return false;
}
function isProductionMode() {
  return process.env.NODE_ENV === "production";
}
function buildPoolConfig() {
  const max = Math.max(2, Math.min(50, Number(process.env.PGPOOL_MAX) || 15));
  const sslMode = (process.env.PGSSLMODE || "disable").toLowerCase();
  const ssl = sslMode === "require" || sslMode === "verify-full" ? { rejectUnauthorized: sslMode === "verify-full" } : false;
  if (process.env.DATABASE_URL?.trim()) {
    return {
      connectionString: process.env.DATABASE_URL.trim(),
      max,
      idleTimeoutMillis: 3e4,
      connectionTimeoutMillis: 5e3,
      ssl
    };
  }
  return {
    host: process.env.PGHOST?.trim() || "127.0.0.1",
    port: Number(process.env.PGPORT) || 5432,
    user: process.env.PGUSER?.trim() || "markethub",
    password: process.env.PGPASSWORD ?? "",
    database: process.env.PGDATABASE?.trim() || "rwandamarkethub",
    max,
    idleTimeoutMillis: 3e4,
    connectionTimeoutMillis: 5e3,
    ssl
  };
}
function getPool() {
  if (!poolInstance) {
    try {
      poolInstance = new Pool(buildPoolConfig());
      poolInstance.on("error", (err) => {
        console.error("[PostgresPool] Unexpected idle client error:", err.message);
      });
    } catch (err) {
      console.warn("[AI Studio] PostgreSQL not connected \u2014 mock pool active:", err instanceof Error ? err.message : err);
      poolInstance = {
        query: async () => ({ rows: [], rowCount: 0 }),
        connect: async () => ({
          query: async () => ({ rows: [], rowCount: 0 }),
          release: () => void 0
        }),
        end: async () => void 0,
        on: () => void 0
      };
    }
  }
  return poolInstance;
}
async function pgQuery(text, params = []) {
  try {
    return await getPool().query(text, params);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Database query failure";
    throw new Error(`Database error: ${message}`, { cause: err });
  }
}
async function withTransaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    try {
      await client.query("ROLLBACK");
    } catch (rollbackErr) {
      console.error("[PostgresPool] Rollback failed:", rollbackErr);
    }
    throw err;
  } finally {
    client.release();
  }
}
async function pingPostgres() {
  if (!isPostgresConfigured()) {
    return { ok: false, error: "PostgreSQL connection parameters are not configured." };
  }
  const start = Date.now();
  try {
    await getPool().query("SELECT 1 AS ok");
    return { ok: true, latencyMs: Date.now() - start };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "PostgreSQL connection failed"
    };
  }
}
async function closePool() {
  if (poolInstance) {
    await poolInstance.end();
    poolInstance = null;
  }
}
function setPoolForTest(mockPool) {
  poolInstance = mockPool;
}
var poolInstance;
var init_pool = __esm({
  "server/db/pool.ts"() {
    poolInstance = null;
  }
});

// server/domain.ts
import dns from "node:dns/promises";
import net from "node:net";
function convertCurrency(amount, fromCurrency, toCurrency, currencies) {
  if (!Number.isFinite(amount)) {
    throw new Error("Amount must be a finite number.");
  }
  if (fromCurrency === toCurrency) {
    const target = currencies.find((c) => c.code === toCurrency);
    const decimals = target?.decimalPlaces ?? 0;
    return Number(amount.toFixed(decimals));
  }
  const fromInfo = currencies.find((c) => c.code === fromCurrency);
  const toInfo = currencies.find((c) => c.code === toCurrency);
  if (!fromInfo || !toInfo) {
    throw new Error(`Unsupported currency conversion: ${fromCurrency} -> ${toCurrency}`);
  }
  const amountInRwf = amount / fromInfo.rateFromRwf;
  const converted = amountInRwf * toInfo.rateFromRwf;
  return Number(converted.toFixed(toInfo.decimalPlaces));
}
function validateGtin(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/[^0-9]/g, "");
  if (![8, 12, 13, 14].includes(digits.length)) return null;
  if (/^0+$/.test(digits)) return null;
  const body = digits.slice(0, -1);
  const expectedCheck = Number(digits[digits.length - 1]);
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    const num = Number(body[body.length - 1 - i]);
    sum += i % 2 === 0 ? num * 3 : num;
  }
  const computedCheck = (10 - sum % 10) % 10;
  return computedCheck === expectedCheck ? digits : null;
}
function normalizeBrandName(rawBrand, rawTitle = "") {
  const combined = `${rawBrand} ${rawTitle}`.toLowerCase();
  for (const [alias, canonical] of Object.entries(BRAND_ALIASES)) {
    if (new RegExp(`\\b${alias.replace(/[-]/g, "[-\\s]?")}\\b`, "i").test(combined)) {
      const explicitBrand = KNOWN_BRANDS.find((b) => new RegExp(`\\b${b}\\b`, "i").test(combined));
      return explicitBrand || canonical;
    }
  }
  const direct = KNOWN_BRANDS.find((b) => new RegExp(`\\b${b}\\b`, "i").test(combined));
  return direct ?? rawBrand.trim().toLowerCase();
}
function normalizeManufacturerName(rawManufacturer = "", rawBrand = "", rawTitle = "") {
  const explicit = rawManufacturer.trim().toLowerCase().replace(/[^a-z0-9\s]/g, " ").replace(/\s+/g, " ").trim();
  if (explicit) {
    for (const [brand2, mfr] of Object.entries(BRAND_TO_MANUFACTURER)) {
      if (explicit === brand2 || explicit.includes(mfr) || explicit.includes(brand2)) {
        return mfr;
      }
    }
    return explicit;
  }
  const brand = normalizeBrandName(rawBrand, rawTitle);
  return BRAND_TO_MANUFACTURER[brand] ?? brand;
}
function normalizeColorValue(raw) {
  if (!raw) return null;
  const lower = raw.toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
  if (!lower) return null;
  const keys = Object.keys(COLOR_ALIASES).sort((a, b) => b.length - a.length);
  for (const key of keys) {
    if (new RegExp(`\\b${key}\\b`, "i").test(lower)) {
      return COLOR_ALIASES[key];
    }
  }
  return null;
}
function extractPackagingInfo(rawText) {
  const lower = rawText.toLowerCase();
  let packCount = null;
  const packPatterns = [
    /\b(?:pack\s*of|set\s*of|box\s*of|case\s*of|carton\s*of)\s*(\d{1,3})\b/i,
    /\b(\d{1,3})\s*[-]?\s*(?:pack|pk|pcs|pieces|units|count|ct)\b/i,
    /\b(\d{1,3})\s*x\s*\d+(?:\.\d+)?\s*(?:g|kg|ml|l|oz)\b/i
  ];
  for (const rx of packPatterns) {
    const m = lower.match(rx);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n >= 1 && n <= 500) {
        packCount = n;
        break;
      }
    }
  }
  if (packCount === null) {
    if (/\btwin\s*pack\b|\bdouble\s*pack\b|\bduo\s*pack\b/i.test(lower)) packCount = 2;
    else if (/\btriple\s*pack\b/i.test(lower)) packCount = 3;
    else if (/\bsingle\s*(?:pack|unit)\b/i.test(lower)) packCount = 1;
  }
  let packaging = null;
  for (const term of PACKAGING_CONTAINER_TERMS) {
    if (new RegExp(`\\b${term}\\b`, "i").test(lower)) {
      packaging = term;
      break;
    }
  }
  return { packaging, packCount };
}
function extractSizeLabel(rawText) {
  const lower = rawText.toLowerCase();
  const mmMatch = lower.match(/\b(\d{2,3})\s*mm\b/);
  if (mmMatch) return `${mmMatch[1]}mm`;
  const dimMatch = lower.match(/\b(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*(cm|mm|m|in)\b/);
  if (dimMatch) return `${dimMatch[1]}x${dimMatch[2]}${dimMatch[3]}`;
  const shoeMatch = lower.match(/\b(eu|us|uk)\s*(\d{1,2}(?:\.5)?)\b/);
  if (shoeMatch) return `${shoeMatch[1].toUpperCase()}-${shoeMatch[2]}`;
  const apparelExplicit = lower.match(/\bsize\s*[:\-]?\s*(xxs|xs|s|m|l|xl|xxl|xxxl|2xl|3xl)\b/);
  if (apparelExplicit) return apparelExplicit[1].toUpperCase();
  return null;
}
function extractModelNumber(rawText) {
  const hyphenated = rawText.match(/\b([A-Z]{1,4}-[A-Z0-9]{3,10}(?:-[A-Z0-9]{1,6})?|[0-9]{3}-[0-9]{5,7})\b/i);
  if (hyphenated) {
    const candidate = hyphenated[1].toUpperCase();
    if (!/^\d+(?:GB|TB|MB|WH|ML|KG|MM|CM|IN)$/i.test(candidate)) {
      return candidate;
    }
  }
  const explicit = rawText.match(/\b(?:model|sku|part\s*no\.?|mpn)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/]{3,18})\b/i);
  if (explicit) {
    return explicit[1].toUpperCase();
  }
  return null;
}
function extractGtinFromText(rawText) {
  const labeled = rawText.match(/\b(?:gtin|ean|upc|barcode)\s*[:#\-]?\s*([0-9\-\s]{8,18})\b/i);
  if (labeled) {
    const valid = validateGtin(labeled[1]);
    if (valid) return valid;
  }
  const standalone = rawText.match(/\b(\d{12,14})\b/g);
  if (standalone) {
    for (const token of standalone) {
      const valid = validateGtin(token);
      if (valid) return valid;
    }
  }
  return null;
}
function normalizeProductTitle(rawTitle) {
  const gtin = extractGtinFromText(rawTitle);
  const modelNumber = extractModelNumber(rawTitle);
  const color = normalizeColorValue(rawTitle);
  const { packaging, packCount } = extractPackagingInfo(rawTitle);
  const sizeLabel = extractSizeLabel(rawTitle);
  const lowerRaw = rawTitle.toLowerCase();
  let conditionHint = null;
  if (/\b(refurbished|renewed|reconditioned|certified\s+pre[- ]?owned)\b/i.test(lowerRaw)) {
    conditionHint = "refurbished";
  } else if (/\b(used|second[- ]?hand|pre[- ]?owned|open[- ]?box)\b/i.test(lowerRaw)) {
    conditionHint = "used";
  }
  let connectivityVariant = null;
  if (/\b5g\b/i.test(lowerRaw)) connectivityVariant = "5g";
  else if (/\b4g\b|\blte\b/i.test(lowerRaw)) connectivityVariant = "4g";
  else if (/\bwi[- ]?fi\s*\+\s*cellular\b|\bcellular\b/i.test(lowerRaw)) connectivityVariant = "cellular";
  else if (/\bwi[- ]?fi\s*only\b/i.test(lowerRaw)) connectivityVariant = "wifi-only";
  const cleaned = lowerRaw.replace(/hewlett[\s-]+packard/gi, "hp").replace(/(\d+(?:\.\d+)?)\s*(gb|tb|mb|mah|wh|w|kg|g|oz|lb|ml|cl|l|inch|"|in)\b/gi, "$1$2").replace(/(\d+(?:\.\d+)?)"/g, "$1inch").replace(/[^a-z0-9\s.]/g, " ").replace(/\s+/g, " ").trim();
  let storageGb = null;
  const tbMatch = cleaned.match(/\b(\d+(?:\.\d+)?)tb\b/);
  const gbMatches = [...cleaned.matchAll(/\b(\d+)gb\b/g)].map((m) => Number(m[1]));
  const explicitRamMatch = cleaned.match(/\b(\d+)gb\s*(?:ram|memory|ddr\d*|lpddr\d*|unified)\b/);
  const explicitRam = explicitRamMatch ? Number(explicitRamMatch[1]) : null;
  if (tbMatch) {
    storageGb = Math.round(Number(tbMatch[1]) * 1024);
  } else if (gbMatches.length >= 2) {
    storageGb = Math.max(...gbMatches);
  } else if (gbMatches.length === 1) {
    const val = gbMatches[0];
    if (explicitRam !== null && val === explicitRam) {
      storageGb = null;
    } else if (val >= 64) {
      storageGb = val;
    }
  }
  let ramGb = explicitRam;
  if (ramGb === null && gbMatches.length >= 2) {
    const smallest = Math.min(...gbMatches);
    if (smallest <= 64) ramGb = smallest;
  } else if (ramGb === null && gbMatches.length === 1 && gbMatches[0] <= 32 && tbMatch) {
    ramGb = gbMatches[0];
  }
  let screenInches = null;
  const screenMatch = cleaned.match(/\b(\d{1,2}(?:\.\d)?)(?:inch|in)\b/);
  if (screenMatch) {
    screenInches = Number(screenMatch[1]);
  }
  let weightGrams = null;
  const kgMatch = cleaned.match(/\b(\d+(?:\.\d+)?)kg\b/);
  const gramMatches = [...cleaned.matchAll(/\b(\d+(?:\.\d+)?)(g|gm|grams?)\b/g)].filter((m) => {
    const val = Number(m[1]);
    const unit = m[2];
    if (unit === "g" && Number.isInteger(val) && val >= 2 && val <= 5) {
      return false;
    }
    return true;
  });
  const lbMatch = cleaned.match(/\b(\d+(?:\.\d+)?)lb\b/);
  const ozMatch = cleaned.match(/\b(\d+(?:\.\d+)?)oz\b/);
  if (kgMatch) weightGrams = Math.round(Number(kgMatch[1]) * 1e3);
  else if (gramMatches.length > 0) weightGrams = Math.round(Number(gramMatches[0][1]));
  else if (lbMatch) weightGrams = Math.round(Number(lbMatch[1]) * 453.592);
  else if (ozMatch) weightGrams = Math.round(Number(ozMatch[1]) * 28.3495);
  let volumeMl = null;
  const lMatch = cleaned.match(/\b(\d+(?:\.\d+)?)l\b/);
  const clMatch = cleaned.match(/\b(\d+(?:\.\d+)?)cl\b/);
  const mlMatch = cleaned.match(/\b(\d+)ml\b/);
  if (lMatch) volumeMl = Math.round(Number(lMatch[1]) * 1e3);
  else if (clMatch) volumeMl = Math.round(Number(clMatch[1]) * 10);
  else if (mlMatch) volumeMl = Number(mlMatch[1]);
  const tokens = cleaned.split(" ").filter((t) => t.length > 1 && !STOP_WORDS.has(t));
  const brand = normalizeBrandName("", rawTitle);
  const manufacturer = normalizeManufacturerName("", brand, rawTitle);
  const modelVariants = VARIANT_MARKERS.filter((m) => tokens.includes(m));
  const modelCodes = tokens.filter(
    (t) => /[a-z]/.test(t) && /\d/.test(t) && !/^\d+(?:\.\d+)?(gb|tb|w|wh|g|kg|oz|lb|ml|cl|l|inch|in|mm|cm|hz|mp|mah)$/.test(t) && !/^[45]g$/.test(t)
  );
  const fingerprintParts = [
    brand || "generic",
    modelNumber ? modelNumber.toLowerCase() : modelCodes[0] || "",
    modelVariants.sort().join("-"),
    storageGb ? `${storageGb}gb` : "",
    ramGb ? `${ramGb}gbram` : "",
    screenInches ? `${screenInches}in` : "",
    sizeLabel ? sizeLabel.toLowerCase() : "",
    weightGrams ? `${weightGrams}g` : "",
    volumeMl ? `${volumeMl}ml` : "",
    packCount && packCount > 1 ? `x${packCount}` : "",
    packaging || "",
    color || "",
    connectivityVariant || ""
  ].filter(Boolean);
  return {
    normalizedTitle: cleaned,
    brand,
    manufacturer,
    gtin,
    modelNumber,
    storageGb,
    ramGb,
    screenInches,
    sizeLabel,
    weightGrams,
    volumeMl,
    color,
    packaging,
    packCount,
    connectivityVariant,
    conditionHint,
    modelVariants,
    modelCodes,
    variantFingerprint: fingerprintParts.join("|"),
    tokens
  };
}
function computeImageSimilarity(imageUrlA, imageUrlB) {
  if (!imageUrlA || !imageUrlB) return null;
  const cleanName = (url) => {
    try {
      const parsed = new URL(url, "https://rwandamarkethub.rw");
      const base = parsed.pathname.split("/").pop() ?? "";
      return base.toLowerCase().replace(/\.[a-z0-9]+$/i, "").replace(/-\d{3,4}x\d{3,4}/g, "").replace(/[^a-z0-9]+/g, " ").trim().split(" ").filter((t) => t.length > 1 && !/^\d{10,}$/.test(t));
    } catch {
      return [];
    }
  };
  const tokensA = new Set(cleanName(imageUrlA));
  const tokensB = new Set(cleanName(imageUrlB));
  if (tokensA.size === 0 || tokensB.size === 0) return null;
  const overlap = [...tokensA].filter((t) => tokensB.has(t)).length;
  const union = (/* @__PURE__ */ new Set([...tokensA, ...tokensB])).size;
  return Number((overlap / union).toFixed(2));
}
function mergeTitleWithMeta(title, meta) {
  const specsSuffix = meta?.specs ? Object.entries(meta.specs).map(([k, v]) => `${k} ${v}`).join(" ") : "";
  const combinedTitle = [title, specsSuffix].filter(Boolean).join(" ");
  const parsed = normalizeProductTitle(combinedTitle);
  const brand = meta?.brand ? normalizeBrandName(meta.brand, combinedTitle) : parsed.brand;
  const manufacturer = meta?.manufacturer ? normalizeManufacturerName(meta.manufacturer, brand, combinedTitle) : parsed.manufacturer || normalizeManufacturerName("", brand, combinedTitle);
  const gtin = validateGtin(meta?.gtin) ?? parsed.gtin;
  const modelNumber = meta?.modelNumber?.trim().toUpperCase() || parsed.modelNumber;
  const color = normalizeColorValue(meta?.color) ?? parsed.color;
  const sizeLabel = meta?.sizeLabel?.trim().toUpperCase() || parsed.sizeLabel;
  const pkgFromMeta = meta?.packaging ? extractPackagingInfo(meta.packaging) : { packaging: null, packCount: null };
  const packaging = pkgFromMeta.packaging ?? (meta?.packaging ? meta.packaging.trim().toLowerCase() : parsed.packaging);
  const packCount = meta?.packCount ?? pkgFromMeta.packCount ?? parsed.packCount;
  const conditionHint = meta?.condition ?? parsed.conditionHint;
  return {
    ...parsed,
    brand,
    manufacturer,
    gtin,
    modelNumber,
    color,
    sizeLabel,
    packaging,
    packCount,
    conditionHint
  };
}
function normalizeModelSku(code) {
  return code.toUpperCase().replace(/\/(DS|SS|DUAL|GLOBAL)$/i, "").replace(/[^A-Z0-9]/g, "");
}
function computeProductMatchScore(titleA, titleB, options = {}) {
  const specA = mergeTitleWithMeta(titleA, options.metaA);
  const specB = mergeTitleWithMeta(titleB, options.metaB);
  const imageSimilarity = computeImageSimilarity(options.imageUrlA, options.imageUrlB);
  const reject = (confidence2, mismatchReason, diffAttr) => ({
    compatible: false,
    confidence: confidence2,
    shouldGroup: false,
    needsHumanReview: false,
    imageSimilarity,
    mismatchReason,
    matchedAttributes: [],
    differingAttributes: [diffAttr],
    gtinMatched: false
  });
  let gtinMatched = false;
  if (specA.gtin && specB.gtin) {
    if (specA.gtin !== specB.gtin) {
      return reject(0.05, `GTIN/EAN/UPC mismatch (${specA.gtin} vs ${specB.gtin})`, "gtin");
    }
    gtinMatched = true;
  }
  if (specA.brand && specB.brand && specA.brand !== specB.brand) {
    return reject(0, `Brand mismatch (${specA.brand} vs ${specB.brand})`, "brand");
  }
  if (specA.manufacturer && specB.manufacturer && specA.manufacturer !== specB.manufacturer) {
    return reject(0, `Manufacturer mismatch (${specA.manufacturer} vs ${specB.manufacturer})`, "manufacturer");
  }
  if (specA.modelNumber && specB.modelNumber) {
    const skuA = normalizeModelSku(specA.modelNumber);
    const skuB = normalizeModelSku(specB.modelNumber);
    if (skuA !== skuB && !skuA.startsWith(skuB) && !skuB.startsWith(skuA)) {
      return reject(0.1, `Model number mismatch (${specA.modelNumber} vs ${specB.modelNumber})`, "modelNumber");
    }
  }
  if (specA.storageGb !== null && specB.storageGb !== null && specA.storageGb !== specB.storageGb) {
    return reject(
      0.15,
      `Storage capacity mismatch (${specA.storageGb}GB vs ${specB.storageGb}GB)`,
      "storage"
    );
  }
  if (specA.ramGb !== null && specB.ramGb !== null && specA.ramGb !== specB.ramGb) {
    return reject(0.2, `Memory mismatch (${specA.ramGb}GB vs ${specB.ramGb}GB)`, "ram");
  }
  if (specA.screenInches !== null && specB.screenInches !== null && specA.screenInches !== specB.screenInches) {
    return reject(
      0.2,
      `Screen size mismatch (${specA.screenInches}" vs ${specB.screenInches}")`,
      "screenSize"
    );
  }
  if (specA.sizeLabel && specB.sizeLabel && specA.sizeLabel !== specB.sizeLabel) {
    return reject(0.2, `Size mismatch (${specA.sizeLabel} vs ${specB.sizeLabel})`, "size");
  }
  if (specA.weightGrams !== null && specB.weightGrams !== null && specA.weightGrams !== specB.weightGrams) {
    return reject(
      0.2,
      `Weight/pack size mismatch (${specA.weightGrams}g vs ${specB.weightGrams}g)`,
      "weight"
    );
  }
  if (specA.volumeMl !== null && specB.volumeMl !== null && specA.volumeMl !== specB.volumeMl) {
    return reject(0.2, `Volume size mismatch (${specA.volumeMl}ml vs ${specB.volumeMl}ml)`, "volume");
  }
  const countA = specA.packCount ?? 1;
  const countB = specB.packCount ?? 1;
  if ((specA.packCount !== null || specB.packCount !== null) && countA !== countB) {
    return reject(
      0.18,
      `Packaging quantity mismatch (pack of ${countA} vs pack of ${countB})`,
      "packaging"
    );
  }
  if (specA.packaging && specB.packaging && specA.packaging !== specB.packaging) {
    return reject(
      0.22,
      `Packaging format mismatch (${specA.packaging} vs ${specB.packaging})`,
      "packaging"
    );
  }
  if (specA.color && specB.color && specA.color !== specB.color) {
    return reject(0.28, `Colour variant mismatch (${specA.color} vs ${specB.color})`, "color");
  }
  const variantsA = [...specA.modelVariants].sort().join(",");
  const variantsB = [...specB.modelVariants].sort().join(",");
  if (variantsA !== variantsB) {
    return reject(
      0.25,
      `Model tier mismatch (${variantsA || "standard"} vs ${variantsB || "standard"})`,
      "variant"
    );
  }
  if (specA.connectivityVariant && specB.connectivityVariant && specA.connectivityVariant !== specB.connectivityVariant) {
    return reject(
      0.25,
      `Connectivity variant mismatch (${specA.connectivityVariant.toUpperCase()} vs ${specB.connectivityVariant.toUpperCase()})`,
      "connectivity"
    );
  }
  if (specA.conditionHint && specB.conditionHint && specA.conditionHint !== specB.conditionHint) {
    return reject(
      0.3,
      `Condition mismatch (${specA.conditionHint} vs ${specB.conditionHint})`,
      "condition"
    );
  }
  if (specA.conditionHint && specA.conditionHint !== "new" && !specB.conditionHint || specB.conditionHint && specB.conditionHint !== "new" && !specA.conditionHint) {
    return reject(
      0.32,
      `Condition mismatch (${specA.conditionHint ?? "new"} vs ${specB.conditionHint ?? "new"})`,
      "condition"
    );
  }
  if (specA.modelCodes.length > 0 && specB.modelCodes.length > 0) {
    const overlap = specA.modelCodes.some((c) => specB.modelCodes.includes(c));
    if (!overlap) {
      return reject(
        0.1,
        `Model code mismatch (${specA.modelCodes.join(",")} vs ${specB.modelCodes.join(",")})`,
        "modelCode"
      );
    }
  }
  const setA = new Set(specA.tokens);
  const setB = new Set(specB.tokens);
  const intersection = [...setA].filter((t) => setB.has(t)).length;
  const union = (/* @__PURE__ */ new Set([...setA, ...setB])).size;
  const jaccard = union === 0 ? 0 : intersection / union;
  const matchedAttributes = [];
  const differingAttributes = [];
  let bonus = 0;
  if (gtinMatched) {
    bonus += 0.35;
    matchedAttributes.push(`GTIN (${specA.gtin})`);
  }
  if (specA.brand && specA.brand === specB.brand) {
    bonus += 0.12;
    matchedAttributes.push(`Brand (${specA.brand})`);
  }
  if (specA.manufacturer && specA.manufacturer === specB.manufacturer) {
    matchedAttributes.push(`Manufacturer (${specA.manufacturer})`);
  }
  if (specA.modelNumber && specB.modelNumber) {
    bonus += 0.15;
    matchedAttributes.push(`Model (${specA.modelNumber})`);
  }
  if (specA.storageGb !== null && specA.storageGb === specB.storageGb) {
    bonus += 0.12;
    matchedAttributes.push(`Storage (${specA.storageGb}GB)`);
  } else if (specA.storageGb !== null || specB.storageGb !== null) {
    differingAttributes.push("storage_unspecified_on_one_side");
  }
  if (specA.ramGb !== null && specA.ramGb === specB.ramGb) {
    bonus += 0.08;
    matchedAttributes.push(`RAM (${specA.ramGb}GB)`);
  }
  if (specA.color && specB.color && specA.color === specB.color) {
    bonus += 0.05;
    matchedAttributes.push(`Colour (${specA.color})`);
  } else if (specA.color !== specB.color) {
    differingAttributes.push("colour_unspecified_on_one_side");
  }
  if (specA.weightGrams !== null && specA.weightGrams === specB.weightGrams) {
    bonus += 0.06;
    matchedAttributes.push(`Weight (${specA.weightGrams}g)`);
  }
  if (specA.sizeLabel && specA.sizeLabel === specB.sizeLabel) {
    bonus += 0.06;
    matchedAttributes.push(`Size (${specA.sizeLabel})`);
  }
  if (specA.modelCodes.some((c) => specB.modelCodes.includes(c))) {
    bonus += 0.14;
    matchedAttributes.push(`Model Code (${specA.modelCodes.filter((c) => specB.modelCodes.includes(c)).join(", ")})`);
  }
  if (imageSimilarity !== null && imageSimilarity >= 0.5) {
    bonus += 0.06;
    matchedAttributes.push(`Visual Similarity (${Math.round(imageSimilarity * 100)}%)`);
  }
  const confidence = Number(Math.min(0.99, jaccard + bonus).toFixed(2));
  const shouldGroup = gtinMatched ? confidence >= 0.6 : confidence >= 0.68;
  const needsHumanReview = !gtinMatched && confidence >= 0.48 && confidence < 0.78;
  return {
    compatible: true,
    confidence,
    shouldGroup,
    needsHumanReview,
    imageSimilarity,
    mismatchReason: null,
    matchedAttributes,
    differingAttributes,
    gtinMatched
  };
}
function canonicalizeProductUrl(rawUrl) {
  try {
    const parsed = new URL(rawUrl.trim());
    for (const key of [...parsed.searchParams.keys()]) {
      if (key.startsWith("utm_") || key === "fbclid" || key === "gclid" || key === "ref") {
        parsed.searchParams.delete(key);
      }
    }
    parsed.hash = "";
    return `${parsed.origin.toLowerCase()}${parsed.pathname.replace(/\/+$/, "")}${parsed.search}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}
function detectDuplicateListing(candidate, existingListings) {
  if (candidate.externalListingId) {
    const byExt = existingListings.find(
      (l) => l.marketplaceId === candidate.marketplaceId && l.externalListingId === candidate.externalListingId
    );
    if (byExt) return byExt;
  }
  const candUrl = canonicalizeProductUrl(candidate.productUrl);
  const byUrl = existingListings.find((l) => canonicalizeProductUrl(l.productUrl) === candUrl);
  if (byUrl) return byUrl;
  const normSeller = candidate.sellerName.trim().toLowerCase();
  const normTitle = normalizeProductTitle(candidate.rawTitle).normalizedTitle;
  return existingListings.find(
    (l) => l.sellerName.trim().toLowerCase() === normSeller && normalizeProductTitle(l.rawTitle).normalizedTitle === normTitle
  ) ?? null;
}
function isListingAvailableInCountry(listing, countryCode) {
  if (!countryCode) return true;
  if (listing.sellerCountryCode === countryCode || listing.countryCode === countryCode) {
    return true;
  }
  return Array.isArray(listing.availableCountries) && listing.availableCountries.includes(countryCode);
}
function computePriceAnalytics(listings, targetCurrency, currencies, targetCountryCode) {
  const activeListings = listings.filter(
    (l) => l.isApproved && l.availability !== "unavailable" && l.availability !== "out_of_stock"
  );
  if (activeListings.length === 0) {
    return {
      cheapestListingId: null,
      cheapestPrice: null,
      averagePrice: null,
      highestPrice: null,
      priceSpreadPercent: 0,
      outlierListingIds: [],
      targetCurrency,
      localOfferCount: 0,
      deliverableOfferCount: 0
    };
  }
  const converted = activeListings.map((l) => ({
    id: l.id,
    price: convertCurrency(l.currentPrice, l.currencyCode, targetCurrency, currencies)
  }));
  converted.sort((a, b) => a.price - b.price);
  const cheapest = converted[0];
  const highest = converted[converted.length - 1];
  const sum = converted.reduce((acc, item) => acc + item.price, 0);
  const decimals = currencies.find((c) => c.code === targetCurrency)?.decimalPlaces ?? 0;
  const averagePrice = Number((sum / converted.length).toFixed(decimals));
  const priceSpreadPercent = cheapest.price > 0 ? Number(((highest.price - cheapest.price) / cheapest.price * 100).toFixed(1)) : 0;
  const outlierListingIds = converted.length >= 2 ? converted.filter((item) => item.price > averagePrice * 1.3).map((item) => item.id) : [];
  const localOfferCount = targetCountryCode ? activeListings.filter((l) => (l.sellerCountryCode || l.countryCode) === targetCountryCode).length : activeListings.length;
  const deliverableOfferCount = targetCountryCode ? activeListings.filter((l) => isListingAvailableInCountry(l, targetCountryCode)).length : activeListings.length;
  return {
    cheapestListingId: cheapest.id,
    cheapestPrice: cheapest.price,
    averagePrice,
    highestPrice: highest.price,
    priceSpreadPercent,
    outlierListingIds,
    targetCurrency,
    localOfferCount,
    deliverableOfferCount
  };
}
function splitCsvLine(line) {
  const result = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}
function parseCsvListings(csvText) {
  const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter((l) => l.length > 0);
  if (lines.length < 2) {
    return { rows: [], errors: ["CSV must contain a header row and at least one product row."] };
  }
  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const idx = (name) => headers.indexOf(name);
  if (idx("title") === -1 || idx("price") === -1) {
    return {
      rows: [],
      errors: ['Missing required CSV columns: "title" and "price" are mandatory.']
    };
  }
  const rows = [];
  const errors = [];
  const allowedCurrencies = ["RWF", "USD", "KES", "UGX", "TZS", "BIF", "CDF"];
  const allowedConditions = ["new", "refurbished", "used"];
  const allowedListingTypes = [
    "local_stock",
    "cross_border",
    "international_import",
    "authorized_feed"
  ];
  for (let lineIdx = 1; lineIdx < lines.length; lineIdx++) {
    const cols = splitCsvLine(lines[lineIdx]);
    const title = cols[idx("title")] ?? "";
    const priceRaw = cols[idx("price")] ?? "";
    const price = Number(priceRaw.replace(/,/g, ""));
    if (!title || title.length < 3) {
      errors.push(`Row ${lineIdx + 1}: Product title must be at least 3 characters.`);
      continue;
    }
    if (!Number.isFinite(price) || price <= 0) {
      errors.push(`Row ${lineIdx + 1}: Invalid price "${priceRaw}".`);
      continue;
    }
    const rawCurrency = (cols[idx("currency")] ?? "RWF").toUpperCase();
    const currencyCode = allowedCurrencies.includes(rawCurrency) ? rawCurrency : "RWF";
    const rawCond = (cols[idx("condition")] ?? "new").toLowerCase();
    const condition = allowedConditions.includes(rawCond) ? rawCond : "new";
    const rawStock = Number(cols[idx("stock")] ?? "10");
    const stockQuantity = Number.isFinite(rawStock) && rawStock >= 0 ? Math.floor(rawStock) : 10;
    const rawUrl = cols[idx("url")] ?? "https://rwandamarkethub.rw";
    const urlCheck = validateSafeExternalUrl(rawUrl, { allowLocalhost: false });
    if (!urlCheck.valid) {
      errors.push(`Row ${lineIdx + 1}: Invalid URL (${urlCheck.reason}).`);
      continue;
    }
    const rawListingType = (cols[idx("listing_type")] ?? "").toLowerCase();
    const listingType = allowedListingTypes.includes(rawListingType) ? rawListingType : void 0;
    const rawAvailCountries = cols[idx("available_countries")] ?? "";
    const availableCountries = rawAvailCountries ? rawAvailCountries.split(/[;|]/).map((c) => c.trim().toUpperCase()).filter((c) => c.length >= 2 && c.length <= 3) : void 0;
    const rawDelivery = cols[idx("delivery_destinations")] ?? "";
    const deliveryDestinations = rawDelivery ? rawDelivery.split(/[;|]/).map((d) => d.trim()).filter(Boolean) : void 0;
    rows.push({
      title,
      brand: cols[idx("brand")] || "Generic",
      categorySlug: cols[idx("category")] || "electronics",
      price,
      currencyCode,
      condition,
      stockQuantity,
      productUrl: rawUrl,
      description: cols[idx("description")] || `${title} verified vendor listing.`,
      listingType,
      availableCountries,
      deliveryDestinations
    });
  }
  return { rows, errors };
}
function isPrivateOrReservedIp(ip) {
  const clean = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (clean.startsWith("::ffff:")) {
    return isPrivateOrReservedIp(clean.slice("::ffff:".length));
  }
  if (clean === "::1" || clean === "::" || clean.startsWith("fc") || clean.startsWith("fd") || clean.startsWith("fe80:")) {
    return true;
  }
  if (net.isIPv4(clean)) {
    const [a, b] = clean.split(".").map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }
  return false;
}
function isPrivateOrLoopbackHost(hostname) {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "localhost" || lower === "127.0.0.1" || lower === "0.0.0.0" || lower === "::1" || lower.endsWith(".local") || lower.endsWith(".internal") || lower.endsWith(".localhost")) {
    return true;
  }
  if (isPrivateOrReservedIp(lower)) return true;
  if (/^(0x[0-9a-f]+|0[0-7]+|\d+)$/i.test(lower)) {
    return true;
  }
  return false;
}
function validateSafeExternalUrl(rawUrl, options = {}) {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { valid: false, reason: "Only http and https URLs are permitted." };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, reason: "Embedded URL credentials are not permitted." };
    }
    if (!options.allowLocalhost && isPrivateOrLoopbackHost(parsed.hostname)) {
      return { valid: false, reason: "Private, loopback, and metadata addresses are blocked." };
    }
    if (options.allowedHosts && options.allowedHosts.length > 0) {
      const host = parsed.hostname.toLowerCase();
      const allowed = options.allowedHosts.some(
        (h) => host === h.toLowerCase() || host.endsWith(`.${h.toLowerCase()}`)
      );
      if (!allowed) {
        return { valid: false, reason: `Host "${host}" is not in connector allowlist.` };
      }
    }
    return { valid: true, parsed };
  } catch {
    return { valid: false, reason: "Malformed URL." };
  }
}
async function resolveAndValidateExternalUrl(rawUrl, options = {}) {
  const syntactic = validateSafeExternalUrl(rawUrl, options);
  if (!syntactic.valid || !syntactic.parsed) return syntactic;
  if (options.allowLocalhost) return syntactic;
  const host = syntactic.parsed.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      return { valid: false, reason: "Target IP address resolves to a private or reserved network." };
    }
    return syntactic;
  }
  try {
    const addresses = await dns.lookup(host, { all: true });
    for (const addr of addresses) {
      if (isPrivateOrReservedIp(addr.address)) {
        return {
          valid: false,
          reason: `DNS resolution blocked: "${host}" resolves to non-public address ${addr.address}.`
        };
      }
    }
  } catch {
  }
  return syntactic;
}
async function safeFetchExternal(rawUrl, init = {}, options = {}) {
  const maxRedirects = options.maxRedirects ?? 3;
  let currentUrl = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const check = await resolveAndValidateExternalUrl(currentUrl, options);
    if (!check.valid) {
      throw new Error(`SSRF check blocked outbound request: ${check.reason}`);
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), init.timeoutMs ?? 8e3);
    try {
      const resp = await fetch(currentUrl, {
        ...init,
        redirect: "manual",
        signal: init.signal ?? controller.signal
      });
      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get("location");
        if (!location) {
          throw new Error(`HTTP ${resp.status} redirect missing Location header.`);
        }
        if (hop === maxRedirects) {
          throw new Error(`Too many HTTP redirects (>${maxRedirects}).`);
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }
      return resp;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error("Exceeded maximum safe redirect hops.");
}
var KNOWN_BRANDS, BRAND_ALIASES, BRAND_TO_MANUFACTURER, VARIANT_MARKERS, COLOR_ALIASES, PACKAGING_CONTAINER_TERMS, STOP_WORDS;
var init_domain = __esm({
  "server/domain.ts"() {
    KNOWN_BRANDS = [
      "samsung",
      "apple",
      "sony",
      "lg",
      "lenovo",
      "hp",
      "dell",
      "ecoflow",
      "starlink",
      "logitech",
      "kivu",
      "xiaomi",
      "tecno",
      "infinix",
      "hisense",
      "anker",
      "ugreen",
      "garmin",
      "huawei",
      "nokia",
      "google",
      "asus",
      "acer",
      "canon",
      "nikon",
      "jbl",
      "bose",
      "philips",
      "inyange"
    ];
    BRAND_ALIASES = {
      "hewlett packard": "hp",
      "hewlett-packard": "hp",
      macbook: "apple",
      iphone: "apple",
      ipad: "apple",
      airpods: "apple",
      galaxy: "samsung",
      redmi: "xiaomi",
      poco: "xiaomi",
      thinkpad: "lenovo",
      ideapad: "lenovo",
      bravia: "sony",
      kivu: "kivu",
      pixel: "google",
      elitebook: "hp",
      pavilion: "hp",
      inspiron: "dell",
      latitude: "dell",
      xps: "dell"
    };
    BRAND_TO_MANUFACTURER = {
      samsung: "samsung electronics",
      apple: "apple inc",
      sony: "sony corporation",
      lg: "lg electronics",
      lenovo: "lenovo group",
      hp: "hp inc",
      dell: "dell technologies",
      ecoflow: "ecoflow technology",
      starlink: "spacex starlink",
      logitech: "logitech international",
      xiaomi: "xiaomi corporation",
      tecno: "transsion holdings",
      infinix: "transsion holdings",
      hisense: "hisense group",
      google: "google llc",
      huawei: "huawei technologies",
      kivu: "kivu roasters",
      anker: "anker innovations",
      ugreen: "ugreen group",
      jbl: "harman international"
    };
    VARIANT_MARKERS = [
      "ultra",
      "pro",
      "max",
      "plus",
      "mini",
      "lite",
      "fe",
      "air",
      "se",
      "fold",
      "flip",
      "slim"
    ];
    COLOR_ALIASES = {
      "titanium black": "black",
      "phantom black": "black",
      "space black": "black",
      "obsidian black": "black",
      "midnight black": "black",
      "matte black": "black",
      midnight: "black",
      obsidian: "black",
      onyx: "black",
      black: "black",
      noir: "black",
      "titanium gray": "gray",
      "titanium grey": "gray",
      "space gray": "gray",
      "space grey": "gray",
      graphite: "gray",
      charcoal: "gray",
      slate: "gray",
      gray: "gray",
      grey: "gray",
      "titanium silver": "silver",
      starlight: "silver",
      platinum: "silver",
      silver: "silver",
      "titanium violet": "violet",
      violet: "violet",
      purple: "violet",
      lavender: "violet",
      "titanium yellow": "yellow",
      yellow: "yellow",
      amber: "yellow",
      "titanium blue": "blue",
      navy: "blue",
      cobalt: "blue",
      sapphire: "blue",
      blue: "blue",
      bleu: "blue",
      "titanium green": "green",
      emerald: "green",
      olive: "green",
      mint: "green",
      green: "green",
      gold: "gold",
      champagne: "gold",
      bronze: "gold",
      white: "white",
      ivory: "white",
      pearl: "white",
      blanc: "white",
      red: "red",
      crimson: "red",
      pink: "pink",
      rose: "pink",
      orange: "orange",
      titanium: "titanium"
    };
    PACKAGING_CONTAINER_TERMS = [
      "tin",
      "pouch",
      "sachet",
      "bottle",
      "jar",
      "carton",
      "canister",
      "drum",
      "bag",
      "bundle",
      "kit"
    ];
    STOP_WORDS = /* @__PURE__ */ new Set([
      "smartphone",
      "phone",
      "laptop",
      "computer",
      "new",
      "original",
      "sealed",
      "official",
      "rwanda",
      "kigali",
      "kenya",
      "nairobi",
      "uganda",
      "kampala",
      "tanzania",
      "dar",
      "burundi",
      "bujumbura",
      "drc",
      "goma",
      "kinshasa",
      "with",
      "and",
      "for",
      "the",
      "edition",
      "authorized",
      "feed",
      "warranty",
      "direct",
      "import"
    ]);
  }
});

// server/imports/shipping-verifier.ts
function evaluateRwandaShipping(input) {
  const destinationCountry = input.destinationCountry ?? "RW";
  const now = input.lastVerifiedAt ?? (/* @__PURE__ */ new Date()).toISOString();
  const quantity = Math.max(1, Math.floor(input.quantity ?? 1));
  const minQty = input.freeShippingMinQuantity ?? 1;
  const minOrderUsd = input.freeShippingMinOrderUsd ?? null;
  const supplierOrderUsd = Math.max(0, input.supplierPriceUsd ?? 0) * quantity;
  const shippingCurrency = input.shippingCurrency ?? "USD";
  const carrierOrMethod = (input.carrierOrMethod ?? "").trim() || "Supplier Standard Shipping";
  if (input.variantAvailable === false || input.shipsToDestination === false) {
    return {
      status: "SHIPPING_UNAVAILABLE",
      freeShippingEligible: false,
      reason: input.deliveryRestrictions?.trim() || `Supplier does not ship this product or selected variant to ${destinationCountry}.`,
      shippingOption: {
        destinationCountry,
        shipsToDestination: false,
        shippingVerified: input.shippingVerified,
        shippingCost: null,
        shippingCurrency,
        freeShippingEligible: false,
        freeShippingCondition: null,
        freeShippingMinOrderUsd: minOrderUsd,
        freeShippingMinQuantity: input.freeShippingMinQuantity ?? null,
        deliveryRestrictions: input.deliveryRestrictions ?? null,
        rwandaShippingStatus: "SHIPPING_UNAVAILABLE",
        estimatedDeliveryMinDays: null,
        estimatedDeliveryMaxDays: null,
        carrierOrMethod: "Unavailable for destination",
        isFastDelivery: false,
        lastVerifiedAt: now
      }
    };
  }
  if (!input.shippingVerified || input.shippingCost === null || !Number.isFinite(input.shippingCost) || input.shippingCost < 0) {
    return {
      status: "SHIPPING_UNVERIFIED",
      freeShippingEligible: false,
      reason: "Shipping cost or destination eligibility for Rwanda has not been verified by the supplier. Never advertise as free shipping.",
      shippingOption: {
        destinationCountry,
        shipsToDestination: input.shipsToDestination ?? true,
        shippingVerified: false,
        shippingCost: null,
        shippingCurrency,
        freeShippingEligible: false,
        freeShippingCondition: input.freeShippingCondition ?? null,
        freeShippingMinOrderUsd: minOrderUsd,
        freeShippingMinQuantity: input.freeShippingMinQuantity ?? null,
        deliveryRestrictions: input.deliveryRestrictions ?? null,
        rwandaShippingStatus: "SHIPPING_UNVERIFIED",
        estimatedDeliveryMinDays: input.estimatedDeliveryMinDays ?? null,
        estimatedDeliveryMaxDays: input.estimatedDeliveryMaxDays ?? null,
        carrierOrMethod: carrierOrMethod || "Unverified shipping method",
        isFastDelivery: false,
        lastVerifiedAt: now
      }
    };
  }
  const meetsMinQty = quantity >= minQty;
  const meetsMinOrder = minOrderUsd === null || minOrderUsd <= 0 || supplierOrderUsd >= minOrderUsd;
  const zeroFreight = Number(input.shippingCost) === 0;
  const freeDeclared = Boolean(input.freeShippingEligible);
  const deliveryMin = input.estimatedDeliveryMinDays ?? null;
  const deliveryMax = input.estimatedDeliveryMaxDays ?? null;
  const isFast = deliveryMax !== null && deliveryMax <= 12;
  if (destinationCountry === "RW" && input.shipsToDestination === true && zeroFreight && freeDeclared && meetsMinQty && meetsMinOrder) {
    return {
      status: "FREE_TO_RWANDA",
      freeShippingEligible: true,
      reason: input.freeShippingCondition?.trim() || "Verified $0.00 shipping to Rwanda for selected variant and quantity.",
      shippingOption: {
        destinationCountry,
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: 0,
        shippingCurrency,
        freeShippingEligible: true,
        freeShippingCondition: input.freeShippingCondition?.trim() || "Verified free shipping to Rwanda",
        freeShippingMinOrderUsd: minOrderUsd,
        freeShippingMinQuantity: input.freeShippingMinQuantity ?? null,
        deliveryRestrictions: input.deliveryRestrictions ?? null,
        rwandaShippingStatus: "FREE_TO_RWANDA",
        estimatedDeliveryMinDays: deliveryMin,
        estimatedDeliveryMaxDays: deliveryMax,
        carrierOrMethod,
        isFastDelivery: isFast,
        lastVerifiedAt: now
      }
    };
  }
  if (Number(input.shippingCost) > 0) {
    const thresholdNote = freeDeclared && (!meetsMinQty || !meetsMinOrder) ? `Free shipping requires${!meetsMinQty ? ` min qty ${minQty}` : ""}${!meetsMinOrder ? ` min order $${minOrderUsd}` : ""}; paid rate applies.` : "Verified paid shipping to Rwanda.";
    return {
      status: "PAID_SHIPPING",
      freeShippingEligible: false,
      reason: thresholdNote,
      shippingOption: {
        destinationCountry,
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: Number(input.shippingCost.toFixed(2)),
        shippingCurrency,
        freeShippingEligible: false,
        freeShippingCondition: input.freeShippingCondition ?? thresholdNote,
        freeShippingMinOrderUsd: minOrderUsd,
        freeShippingMinQuantity: input.freeShippingMinQuantity ?? null,
        deliveryRestrictions: input.deliveryRestrictions ?? null,
        rwandaShippingStatus: "PAID_SHIPPING",
        estimatedDeliveryMinDays: deliveryMin,
        estimatedDeliveryMaxDays: deliveryMax,
        carrierOrMethod,
        isFastDelivery: isFast,
        lastVerifiedAt: now
      }
    };
  }
  return {
    status: "SHIPPING_UNVERIFIED",
    freeShippingEligible: false,
    reason: !meetsMinQty ? `Free shipping requires minimum quantity ${minQty}; fallback freight cost unverified.` : !meetsMinOrder ? `Free shipping requires minimum order $${minOrderUsd} USD; fallback freight cost unverified.` : "Zero-cost shipping is missing explicit supplier free-shipping verification for Rwanda.",
    shippingOption: {
      destinationCountry,
      shipsToDestination: true,
      shippingVerified: false,
      shippingCost: null,
      shippingCurrency,
      freeShippingEligible: false,
      freeShippingCondition: input.freeShippingCondition ?? null,
      freeShippingMinOrderUsd: minOrderUsd,
      freeShippingMinQuantity: input.freeShippingMinQuantity ?? null,
      deliveryRestrictions: input.deliveryRestrictions ?? null,
      rwandaShippingStatus: "SHIPPING_UNVERIFIED",
      estimatedDeliveryMinDays: deliveryMin,
      estimatedDeliveryMaxDays: deliveryMax,
      carrierOrMethod,
      isFastDelivery: false,
      lastVerifiedAt: now
    }
  };
}
var init_shipping_verifier = __esm({
  "server/imports/shipping-verifier.ts"() {
  }
});

// server/imports/aliexpress-adapter.ts
import crypto from "node:crypto";
function inspectSupplierCredentials(appKeyEnvVar, appSecretEnvVar, trackingIdEnvVar, isDemo = false) {
  if (isDemo) {
    return {
      appKeyEnvVar: "",
      appSecretEnvVar: "",
      trackingIdEnvVar: "",
      appKeyConfigured: true,
      appSecretConfigured: true,
      trackingIdConfigured: true,
      allCredentialsConfigured: true,
      missingEnvVars: []
    };
  }
  const keyName = appKeyEnvVar.trim();
  const secretName = appSecretEnvVar.trim();
  const trackingName = trackingIdEnvVar.trim();
  const appKeyConfigured = !keyName || Boolean(process.env[keyName]?.trim());
  const appSecretConfigured = !secretName || Boolean(process.env[secretName]?.trim());
  const trackingIdConfigured = !trackingName || Boolean(process.env[trackingName]?.trim());
  const missingEnvVars = [];
  if (keyName && !appKeyConfigured) missingEnvVars.push(keyName);
  if (secretName && !appSecretConfigured) missingEnvVars.push(secretName);
  if (trackingName && !trackingIdConfigured) missingEnvVars.push(trackingName);
  return {
    appKeyEnvVar: keyName,
    appSecretEnvVar: secretName,
    trackingIdEnvVar: trackingName,
    appKeyConfigured,
    appSecretConfigured,
    trackingIdConfigured,
    allCredentialsConfigured: missingEnvVars.length === 0,
    missingEnvVars
  };
}
function inspectAliExpressAutonomousCredentials() {
  return inspectSupplierCredentials(
    "ALIEXPRESS_APP_KEY",
    "ALIEXPRESS_APP_SECRET",
    "ALIEXPRESS_TRACKING_ID",
    false
  );
}
function signAliExpressIopRequest(params, appSecret) {
  const sortedKeys = Object.keys(params).filter((k) => k !== "sign" && params[k] !== void 0 && params[k] !== "").sort();
  const canonical = sortedKeys.map((k) => `${k}${params[k]}`).join("");
  return crypto.createHmac("sha256", appSecret).update(canonical, "utf8").digest("hex").toUpperCase();
}
function parsePriceNumber(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw ?? "").replace(/[^0-9.]/g, "");
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}
function parseDeliveryWindowDays(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return { min: null, max: null };
  const rangeMatch = text.match(/(\d{1,3})\s*[-–to]+\s*(\d{1,3})/i);
  if (rangeMatch) {
    const a = Number(rangeMatch[1]);
    const b = Number(rangeMatch[2]);
    if (Number.isFinite(a) && Number.isFinite(b) && a > 0 && b >= a) {
      return { min: a, max: b };
    }
  }
  const singleMatch = text.match(/(\d{1,3})/);
  if (singleMatch) {
    const d = Number(singleMatch[1]);
    if (Number.isFinite(d) && d > 0) {
      return { min: d, max: d };
    }
  }
  return { min: null, max: null };
}
function stripUnsafeText(value, maxLen = 1500) {
  return String(value ?? "").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, " ").replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, maxLen);
}
function parseImagesList(item, primary) {
  const urls = [];
  if (primary && validateSafeExternalUrl(primary, { allowLocalhost: false }).valid) {
    urls.push(primary);
  }
  const smallImages = item.product_small_image_urls;
  const rawList = Array.isArray(smallImages) ? smallImages : Array.isArray(smallImages?.string) ? smallImages.string : [];
  for (const raw of rawList) {
    const candidate = String(raw ?? "").trim();
    if (!candidate || urls.includes(candidate)) continue;
    if (validateSafeExternalUrl(candidate, { allowLocalhost: false }).valid) {
      urls.push(candidate);
    }
  }
  return urls;
}
function parseProductStatusAvailability(item) {
  const statusRaw = String(item.product_status ?? item.status ?? "").toLowerCase();
  if (statusRaw.includes("offline") || statusRaw.includes("unavailable") || statusRaw.includes("delete")) {
    return "unavailable";
  }
  const stockRaw = item.available_stock ?? item.stock ?? item.total_available_stock;
  if (stockRaw !== void 0 && stockRaw !== null) {
    const stockNum = Number(stockRaw);
    if (Number.isFinite(stockNum)) {
      if (stockNum <= 0) return "out_of_stock";
      if (stockNum <= 5) return "low_stock";
    }
  }
  return "in_stock";
}
function parseProductVariants(item, fallbackPrice) {
  const rawSkus = item.sku_info_list ?? item.variants;
  if (!Array.isArray(rawSkus)) return [];
  const out = [];
  for (let i = 0; i < rawSkus.length; i++) {
    const entry = rawSkus[i];
    if (!entry || typeof entry !== "object") continue;
    const rec = entry;
    const sku = stripUnsafeText(rec.sku_id ?? rec.sku ?? `SKU-${i + 1}`, 80);
    const label = stripUnsafeText(rec.sku_property ?? rec.label ?? rec.title ?? sku, 120);
    const price = parsePriceNumber(rec.sku_sale_price ?? rec.price ?? fallbackPrice);
    const stockRaw = rec.sku_available_stock ?? rec.stockQuantity;
    const stockQuantity = stockRaw !== void 0 && stockRaw !== null && Number.isFinite(Number(stockRaw)) ? Math.max(0, Math.round(Number(stockRaw))) : null;
    if (!label) continue;
    out.push({
      sku,
      color: rec.color ? stripUnsafeText(rec.color, 60) : !rec.size ? label : void 0,
      size: rec.size ? stripUnsafeText(rec.size, 60) : void 0,
      supplierPrice: price > 0 ? price : fallbackPrice,
      stockQuantity: stockQuantity ?? void 0,
      imageUrl: rec.sku_image && validateSafeExternalUrl(String(rec.sku_image), { allowLocalhost: false }).valid ? String(rec.sku_image) : void 0
    });
  }
  return out;
}
function parseAliExpressProductQueryEnvelope(rawJson, requestedPageNo = 1, requestedPageSize = 20) {
  if (!rawJson || typeof rawJson !== "object") {
    return { products: [], totalRecordCount: null, currentPageNo: null, currentRecordCount: 0, hasMorePages: false };
  }
  const root = rawJson;
  const resp = root.aliexpress_affiliate_product_query_response ?? root.aliexpress_affiliate_hotproduct_query_response ?? root.aliexpress_affiliate_productdetail_get_response ?? root;
  const respResult = resp.resp_result ?? resp;
  const result = respResult.result ?? resp.result ?? respResult;
  const productsNode = result.products;
  const list = Array.isArray(productsNode) ? productsNode : Array.isArray(productsNode?.product) ? productsNode.product : [];
  const parsed = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry;
    const externalProductId = String(item.product_id ?? "").trim();
    const title = stripUnsafeText(item.product_title ?? "", 240);
    const productUrl = String(item.product_detail_url ?? "").trim();
    const affiliateUrl = String(item.promotion_link ?? productUrl).trim();
    const imageUrl = String(item.product_main_image_url ?? "").trim();
    const price = parsePriceNumber(
      item.target_sale_price ?? item.app_sale_price ?? item.target_original_price ?? item.original_price
    );
    const currencyRaw = String(
      item.target_sale_price_currency ?? item.original_price_currency ?? "USD"
    ).trim().toUpperCase();
    if (!externalProductId || !title || price <= 0) continue;
    if (!validateSafeExternalUrl(productUrl, { allowLocalhost: false }).valid) continue;
    if (!validateSafeExternalUrl(affiliateUrl, { allowLocalhost: false }).valid) continue;
    const safeImage = validateSafeExternalUrl(imageUrl, { allowLocalhost: false }).valid ? imageUrl : "";
    const images = parseImagesList(item, safeImage);
    const ratingVal = Number(item.evaluate_rate ? String(item.evaluate_rate).replace("%", "") : NaN);
    const rating = Number.isFinite(ratingVal) && ratingVal > 0 ? Math.min(5, Math.round((ratingVal > 5 ? ratingVal / 100 * 5 : ratingVal) * 10) / 10) : null;
    const reviewVal = Number(item.evaluate_count ?? item.review_count ?? NaN);
    const reviewCount = Number.isFinite(reviewVal) && reviewVal >= 0 ? Math.round(reviewVal) : null;
    const volumeVal = Number(item.lastest_volume ?? item.sale_count ?? NaN);
    const stockRaw = item.available_stock ?? item.stock ?? item.total_available_stock;
    const stockQuantity = stockRaw !== void 0 && stockRaw !== null && Number.isFinite(Number(stockRaw)) ? Math.max(0, Math.round(Number(stockRaw))) : null;
    const sellerNameRaw = stripUnsafeText(item.shop_name ?? item.shop_title ?? item.seller_name ?? "", 120);
    const skuRaw = stripUnsafeText(item.sku_id ?? item.product_sku ?? "", 80);
    const gtinRaw = stripUnsafeText(item.gtin ?? item.ean ?? item.upc ?? "", 40);
    const catIdRaw = stripUnsafeText(item.second_level_category_id ?? item.first_level_category_id ?? "", 40);
    const commRaw = item.commission_rate ?? item.hot_product_commission_rate;
    const commVal = commRaw !== void 0 && commRaw !== null ? Number(String(commRaw).replace("%", "").trim()) : NaN;
    const affiliateCommissionRate = Number.isFinite(commVal) && commVal >= 0 && commVal <= 100 ? Number(commVal.toFixed(2)) : null;
    const hasPromotionLink = Boolean(
      item.promotion_link && String(item.promotion_link).trim() && validateSafeExternalUrl(String(item.promotion_link).trim(), { allowLocalhost: false }).valid
    );
    parsed.push({
      externalProductId,
      sku: skuRaw || null,
      gtin: gtinRaw || null,
      title,
      description: stripUnsafeText(
        item.product_description ?? item.second_level_category_name ?? title,
        1500
      ),
      imageUrl: safeImage,
      images,
      originalPrice: price,
      originalCurrency: /^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : "USD",
      productUrl,
      affiliateUrl,
      sellerName: sellerNameRaw || null,
      rating,
      reviewCount,
      orderVolume: Number.isFinite(volumeVal) && volumeVal >= 0 ? Math.round(volumeVal) : null,
      categoryIdHint: catIdRaw || null,
      categoryNameHint: stripUnsafeText(
        item.second_level_category_name ?? item.first_level_category_name ?? "",
        120
      ),
      availability: parseProductStatusAvailability(item),
      stockQuantity,
      affiliateCommissionRate,
      hasPromotionLink,
      variants: parseProductVariants(item, price)
    });
  }
  const totalRaw = result.total_record_count ?? result.total_results;
  const totalRecordCount = totalRaw !== void 0 && totalRaw !== null && Number.isFinite(Number(totalRaw)) ? Math.max(0, Math.round(Number(totalRaw))) : null;
  const pageNoRaw = result.current_page_no ?? result.page_no;
  const currentPageNo = pageNoRaw !== void 0 && pageNoRaw !== null && Number.isFinite(Number(pageNoRaw)) ? Math.max(1, Math.round(Number(pageNoRaw))) : requestedPageNo;
  const currCountRaw = result.current_record_count;
  const currentRecordCount = currCountRaw !== void 0 && currCountRaw !== null && Number.isFinite(Number(currCountRaw)) ? Math.max(0, Math.round(Number(currCountRaw))) : list.length;
  const hasMorePages = totalRecordCount !== null ? currentPageNo * requestedPageSize < totalRecordCount && list.length > 0 : list.length >= requestedPageSize && requestedPageSize > 0;
  return {
    products: parsed,
    totalRecordCount,
    currentPageNo,
    currentRecordCount,
    hasMorePages
  };
}
function parseAliExpressProductQueryResponse(rawJson) {
  return parseAliExpressProductQueryEnvelope(rawJson).products;
}
function buildRwandaShippingEvidence(input) {
  const {
    option,
    minOrderAmountUsd = option.freeShippingMinOrderUsd ?? null,
    minQuantity = null,
    variantEligible = true,
    restrictions = null,
    verificationSource = "aliexpress_shipping_api"
  } = input;
  let reason = "Verified $0 free shipping to Rwanda.";
  if (!option.shipsToDestination) {
    reason = `Product does not ship to ${option.destinationCountry}.`;
  } else if (!option.shippingVerified || option.shippingCost === null) {
    reason = `Shipping cost to ${option.destinationCountry} could not be verified from supplier response.`;
  } else if (!variantEligible) {
    reason = "Selected product variant does not qualify for free shipping to Rwanda.";
  } else if (!option.freeShippingEligible || option.shippingCost > 0) {
    reason = `Paid shipping (${option.shippingCurrency} ${option.shippingCost.toFixed(2)}) required for ${option.destinationCountry}.`;
  } else if (minOrderAmountUsd && minOrderAmountUsd > 0) {
    reason = `Free shipping to ${option.destinationCountry} requires minimum order ${option.shippingCurrency} ${minOrderAmountUsd}.`;
  }
  return {
    destinationCountry: option.destinationCountry,
    shipsToRwanda: option.shipsToDestination,
    shippingVerified: option.shippingVerified,
    freeShippingEligible: Boolean(
      option.shipsToDestination && option.shippingVerified && option.freeShippingEligible && option.shippingCost === 0 && variantEligible
    ),
    shippingCost: option.shippingCost,
    shippingCurrency: option.shippingCurrency,
    shippingMethod: option.carrierOrMethod,
    minOrderAmountUsd,
    minQuantity,
    variantEligible,
    estimatedDeliveryMinDays: option.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays: option.estimatedDeliveryMaxDays,
    restrictions,
    verificationSource,
    checkedAt: option.lastVerifiedAt,
    reason
  };
}
function parseAliExpressShippingResponse(rawJson, destinationCountry, now = (/* @__PURE__ */ new Date()).toISOString()) {
  if (!rawJson || typeof rawJson !== "object") {
    return {
      destinationCountry,
      shipsToDestination: false,
      shippingVerified: false,
      shippingCost: null,
      shippingCurrency: "USD",
      freeShippingEligible: false,
      freeShippingCondition: null,
      freeShippingMinOrderUsd: null,
      estimatedDeliveryMinDays: null,
      estimatedDeliveryMaxDays: null,
      carrierOrMethod: "Unavailable",
      isFastDelivery: false,
      lastVerifiedAt: now
    };
  }
  const root = rawJson;
  const resp = root.aliexpress_affiliate_product_shipping_get_response ?? root;
  const respResult = resp.resp_result ?? resp;
  const result = respResult.result ?? resp.result ?? respResult;
  const explicitDest = String(result.ship_to_country ?? result.destination_country ?? "").trim().toUpperCase();
  if (explicitDest && explicitDest !== destinationCountry.toUpperCase()) {
    return {
      destinationCountry,
      shipsToDestination: false,
      shippingVerified: false,
      shippingCost: null,
      shippingCurrency: "USD",
      freeShippingEligible: false,
      freeShippingCondition: `Shipping response returned destination ${explicitDest} instead of ${destinationCountry}`,
      freeShippingMinOrderUsd: null,
      estimatedDeliveryMinDays: null,
      estimatedDeliveryMaxDays: null,
      carrierOrMethod: "Destination mismatch",
      isFastDelivery: false,
      lastVerifiedAt: now
    };
  }
  const freightList = Array.isArray(result.ae_freight_Result_list) ? result.ae_freight_Result_list : Array.isArray(result.ae_freight_result_list) ? result.ae_freight_result_list : Array.isArray(result.freight_list) ? result.freight_list : Array.isArray(result.shipping_options) ? result.shipping_options : result.freight !== void 0 || result.freight_value !== void 0 || result.delivery_days !== void 0 || result.estimated_delivery_time !== void 0 || result.service_name !== void 0 || result.shipping_method !== void 0 ? [result] : [];
  if (freightList.length === 0) {
    return {
      destinationCountry,
      shipsToDestination: false,
      shippingVerified: true,
      shippingCost: null,
      shippingCurrency: "USD",
      freeShippingEligible: false,
      freeShippingCondition: null,
      freeShippingMinOrderUsd: null,
      estimatedDeliveryMinDays: null,
      estimatedDeliveryMaxDays: null,
      carrierOrMethod: "Does not ship to selected destination",
      isFastDelivery: false,
      lastVerifiedAt: now
    };
  }
  const candidates = freightList.filter((x) => Boolean(x && typeof x === "object")).map((entry) => {
    const entryDest = String(entry.ship_to_country ?? entry.destination_country ?? "").trim().toUpperCase();
    if (entryDest && entryDest !== destinationCountry.toUpperCase()) {
      return null;
    }
    const freightObj = entry.freight && typeof entry.freight === "object" ? entry.freight : null;
    const costRaw = freightObj?.amount ?? entry.freight_value ?? entry.freight ?? entry.shipping_cost ?? entry.freight_amount;
    const cost = costRaw !== void 0 && costRaw !== null && String(costRaw).trim() !== "" ? parsePriceNumber(costRaw) : null;
    const currencyRaw = String(freightObj?.currency ?? entry.currency ?? "USD").trim().toUpperCase();
    const freeFlag = entry.free_shipping === true || String(entry.free_shipping ?? "").toLowerCase() === "true" || cost !== null && cost === 0;
    const minOrderRaw = entry.min_order_amount ?? entry.free_shipping_min_order_usd;
    const minOrderUsd = minOrderRaw !== void 0 && minOrderRaw !== null && Number.isFinite(Number(minOrderRaw)) ? Number(minOrderRaw) : null;
    const minQtyRaw = entry.min_order_quantity ?? entry.min_quantity;
    const minQuantity = minQtyRaw !== void 0 && minQtyRaw !== null && Number.isFinite(Number(minQtyRaw)) ? Math.max(1, Math.round(Number(minQtyRaw))) : null;
    const restrictions = stripUnsafeText(entry.restrictions ?? entry.delivery_restrictions ?? "", 200) || null;
    const delivery = parseDeliveryWindowDays(
      entry.estimated_delivery ?? entry.delivery_days ?? entry.estimated_delivery_time
    );
    const carrier = stripUnsafeText(
      entry.service_name ?? entry.shipping_method ?? entry.company ?? "AliExpress Standard Shipping",
      120
    );
    return {
      cost,
      currency: /^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : "USD",
      freeFlag,
      minOrderUsd,
      minQuantity,
      restrictions,
      delivery,
      carrier
    };
  }).filter((c) => c !== null).sort((a, b) => (a.cost ?? Number.MAX_SAFE_INTEGER) - (b.cost ?? Number.MAX_SAFE_INTEGER));
  if (candidates.length === 0) {
    return {
      destinationCountry,
      shipsToDestination: false,
      shippingVerified: false,
      shippingCost: null,
      shippingCurrency: "USD",
      freeShippingEligible: false,
      freeShippingCondition: `No shipping method explicitly matched destination ${destinationCountry}`,
      freeShippingMinOrderUsd: null,
      estimatedDeliveryMinDays: null,
      estimatedDeliveryMaxDays: null,
      carrierOrMethod: "Unavailable for destination",
      isFastDelivery: false,
      lastVerifiedAt: now
    };
  }
  const best = candidates[0];
  const verifiedCost = best.cost !== null;
  const freeEligible = verifiedCost && best.freeFlag && best.cost === 0;
  const isFast = best.delivery.max !== null && best.delivery.max <= 12;
  return {
    destinationCountry,
    shipsToDestination: true,
    shippingVerified: verifiedCost,
    shippingCost: best.cost,
    shippingCurrency: best.currency,
    freeShippingEligible: freeEligible,
    freeShippingCondition: freeEligible ? `Verified free shipping to ${destinationCountry} via AliExpress API` : null,
    freeShippingMinOrderUsd: best.minOrderUsd,
    freeShippingMinQuantity: best.minQuantity,
    deliveryRestrictions: best.restrictions,
    rwandaShippingStatus: !verifiedCost ? "SHIPPING_UNVERIFIED" : freeEligible ? "FREE_TO_RWANDA" : "PAID_SHIPPING",
    estimatedDeliveryMinDays: best.delivery.min,
    estimatedDeliveryMaxDays: best.delivery.max,
    carrierOrMethod: best.carrier,
    isFastDelivery: isFast,
    lastVerifiedAt: now
  };
}
function redactSecretFromMessage(message, secrets) {
  let out = message;
  for (const s of secrets) {
    if (s && s.length >= 6) {
      out = out.split(s).join("[REDACTED]");
    }
  }
  return out;
}
function classifyAliExpressError(code, msg, httpStatus) {
  const lcCode = code.toLowerCase();
  const lcMsg = msg.toLowerCase();
  const rateLimited = httpStatus === 429 || lcCode.includes("limit") || lcCode.includes("quota") || lcCode.includes("call-limit") || lcCode === "20003" || lcMsg.includes("rate limit") || lcMsg.includes("quota") || lcMsg.includes("frequency limit") || lcMsg.includes("too many requests");
  const authError = httpStatus === 401 || lcCode.includes("invalidappkey") || lcCode.includes("invalidsignature") || lcCode.includes("incompletesignature") || lcCode.includes("signature") || lcCode.includes("invalidtimestamp") || lcCode.includes("appkey") || lcMsg.includes("invalid signature") || lcMsg.includes("incomplete signature") || lcMsg.includes("invalid appkey") || lcMsg.includes("invalid app_key") || lcMsg.includes("invalid timestamp");
  const methodUnavailable = httpStatus === 404 || lcCode.includes("invalidmethod") || lcCode.includes("methodnotfound") || lcCode.includes("invalid-method") || lcCode.includes("method-not-found") || lcMsg.includes("invalid method") || lcMsg.includes("method not found") || lcMsg.includes("does not exist") || lcMsg.includes("api not exist") || lcMsg.includes("method unavailable");
  const permissionDenied = !authError && !rateLimited && (httpStatus === 403 || lcCode.includes("permission") || lcCode.includes("insufficient") || lcCode.includes("unauthorized") || lcCode.includes("forbidden") || lcCode.includes("apipermission") || lcCode.includes("not_authorized") || lcCode === "403" || lcMsg.includes("permission") || lcMsg.includes("not authorized") || lcMsg.includes("not subscribed") || lcMsg.includes("access denied") || lcMsg.includes("insufficient permissions"));
  return { rateLimited, authError, permissionDenied, methodUnavailable };
}
async function callAliExpressIopGateway(input) {
  const fetchFn = input.fetchImpl ?? safeFetchExternal;
  const maxAttempts = Math.min(3, Math.max(1, input.maxAttempts ?? 2));
  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const allParams = {
      app_key: input.appKey,
      format: "json",
      method: input.method,
      sign_method: "sha256",
      timestamp: String(Date.now()),
      v: "2.0",
      ...input.methodParams
    };
    allParams.sign = signAliExpressIopRequest(allParams, input.appSecret);
    const body = new URLSearchParams(allParams).toString();
    const resp = await fetchFn(
      ALIEXPRESS_OFFICIAL_GATEWAY,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
          Accept: "application/json"
        },
        body,
        timeoutMs: 9500
      },
      { allowLocalhost: false, maxRedirects: 1 }
    );
    const quotaHeader = resp.headers?.get?.("x-ratelimit-remaining") ?? resp.headers?.get?.("x-quota-remaining");
    const quotaRemaining = quotaHeader !== null && quotaHeader !== void 0 && Number.isFinite(Number(quotaHeader)) ? Number(quotaHeader) : null;
    if (resp.status === 429) {
      const retryErr = new Error("AliExpress API rate limit (HTTP 429) reached.");
      retryErr.httpStatus = 429;
      retryErr.rateLimited = true;
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400 * attempt));
        lastError = retryErr;
        continue;
      }
      throw retryErr;
    }
    if (!resp.ok) {
      const httpErr = new Error(
        `AliExpress Open Platform gateway returned HTTP ${resp.status}.`
      );
      httpErr.httpStatus = resp.status;
      const cls = classifyAliExpressError("", `HTTP ${resp.status}`, resp.status);
      httpErr.authError = cls.authError;
      httpErr.permissionDenied = cls.permissionDenied;
      httpErr.methodUnavailable = cls.methodUnavailable;
      if (resp.status >= 500 && attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 350 * attempt));
        lastError = httpErr;
        continue;
      }
      throw httpErr;
    }
    const json = await resp.json();
    const secretsToRedact = [input.appSecret, input.appKey, allParams.sign];
    if (json.error_response && typeof json.error_response === "object") {
      const errObj = json.error_response;
      const code = String(errObj.sub_code || errObj.code || "unknown");
      const rawMsg = String(errObj.sub_msg || errObj.msg || "Authorization or parameter error");
      const msg = redactSecretFromMessage(rawMsg, secretsToRedact);
      const apiErr = new Error(`AliExpress API error (${code}): ${msg}`);
      const cls = classifyAliExpressError(code, msg, resp.status);
      apiErr.httpStatus = resp.status;
      apiErr.apiCode = code;
      apiErr.apiMessage = msg;
      apiErr.rateLimited = cls.rateLimited;
      apiErr.authError = cls.authError;
      apiErr.permissionDenied = cls.permissionDenied;
      apiErr.methodUnavailable = cls.methodUnavailable;
      throw apiErr;
    }
    const responseKey = `${input.method.replace(/\./g, "_")}_response`;
    const envObj = json[responseKey];
    const respResult = envObj?.resp_result;
    if (respResult && respResult.resp_code !== void 0 && respResult.resp_code !== null) {
      const respCodeNum = Number(respResult.resp_code);
      if (Number.isFinite(respCodeNum) && respCodeNum !== 200) {
        const code = String(respResult.resp_code);
        const rawMsg = String(respResult.resp_msg || "AliExpress Affiliate API returned a non-200 resp_code");
        const msg = redactSecretFromMessage(rawMsg, secretsToRedact);
        const apiErr = new Error(`AliExpress API resp_code ${code}: ${msg}`);
        const cls = classifyAliExpressError(code, msg, respCodeNum === 429 ? 429 : respCodeNum === 403 ? 403 : resp.status);
        apiErr.httpStatus = resp.status;
        apiErr.apiCode = code;
        apiErr.apiMessage = msg;
        apiErr.rateLimited = cls.rateLimited;
        apiErr.authError = cls.authError;
        apiErr.permissionDenied = cls.permissionDenied;
        apiErr.methodUnavailable = cls.methodUnavailable;
        throw apiErr;
      }
    }
    return { json, quotaRemaining, httpStatus: resp.status };
  }
  throw lastError ?? new Error("AliExpress Open Platform gateway call failed.");
}
async function fetchAliExpressAffiliateCategories(fetchImpl) {
  const creds = inspectAliExpressAutonomousCredentials();
  if (!creds.allCredentialsConfigured) {
    return {
      ok: false,
      categories: [],
      missingEnvVars: creds.missingEnvVars,
      httpStatus: null,
      apiCode: null,
      authError: true,
      permissionDenied: false,
      methodUnavailable: false,
      rateLimited: false,
      message: `Missing AliExpress Affiliate credentials (${creds.missingEnvVars.join(", ")}).`
    };
  }
  const appKey = process.env[creds.appKeyEnvVar].trim();
  const appSecret = process.env[creds.appSecretEnvVar].trim();
  const trackingId = process.env[creds.trackingIdEnvVar]?.trim();
  try {
    const { json, httpStatus } = await callAliExpressIopGateway({
      method: "aliexpress.affiliate.category.get",
      methodParams: trackingId ? { app_signature: trackingId } : {},
      appKey,
      appSecret,
      fetchImpl,
      maxAttempts: 1
    });
    const resp = json.aliexpress_affiliate_category_get_response ?? json;
    const respResult = resp.resp_result ?? resp;
    const result = respResult.result ?? resp.result ?? respResult;
    const catsNode = result.categories;
    const rawList = Array.isArray(catsNode) ? catsNode : Array.isArray(catsNode?.category) ? catsNode.category : [];
    const categories = rawList.filter((x) => Boolean(x && typeof x === "object")).map((c) => ({
      categoryId: String(c.category_id ?? "").trim(),
      categoryName: stripUnsafeText(c.category_name ?? "", 120),
      parentCategoryId: c.parent_category_id ? String(c.parent_category_id).trim() : null
    })).filter((c) => c.categoryId && c.categoryName);
    return {
      ok: true,
      categories,
      missingEnvVars: [],
      httpStatus,
      apiCode: null,
      authError: false,
      permissionDenied: false,
      methodUnavailable: false,
      rateLimited: false,
      message: `Fetched ${categories.length} official AliExpress affiliate category nodes.`
    };
  } catch (err) {
    const gErr = err;
    return {
      ok: false,
      categories: [],
      missingEnvVars: [],
      httpStatus: gErr.httpStatus ?? null,
      apiCode: gErr.apiCode ?? null,
      authError: Boolean(gErr.authError),
      permissionDenied: Boolean(gErr.permissionDenied),
      methodUnavailable: Boolean(gErr.methodUnavailable),
      rateLimited: Boolean(gErr.rateLimited),
      message: err instanceof Error ? err.message : "Failed to fetch AliExpress categories."
    };
  }
}
async function generateAliExpressAffiliateLink(input) {
  const creds = inspectAliExpressAutonomousCredentials();
  const validSources = input.sourceUrls.map((u) => u.trim()).filter((u) => Boolean(u) && validateSafeExternalUrl(u, { allowLocalhost: false }).valid);
  if (!creds.allCredentialsConfigured || validSources.length === 0) {
    return { ok: false, links: /* @__PURE__ */ new Map(), quotaRemaining: null, apiCallsMade: 0 };
  }
  const appKey = process.env[creds.appKeyEnvVar].trim();
  const appSecret = process.env[creds.appSecretEnvVar].trim();
  const trackingId = (input.trackingId ?? process.env[creds.trackingIdEnvVar]).trim();
  const { json, quotaRemaining } = await callAliExpressIopGateway({
    method: "aliexpress.affiliate.link.generate",
    methodParams: {
      promotion_link_type: "0",
      source_values: validSources.slice(0, 50).join(","),
      tracking_id: trackingId
    },
    appKey,
    appSecret,
    fetchImpl: input.fetchImpl
  });
  const resp = json.aliexpress_affiliate_link_generate_response ?? json;
  const respResult = resp.resp_result ?? resp;
  const result = respResult.result ?? respResult;
  const promoNode = result.promotion_links;
  const rawList = Array.isArray(promoNode) ? promoNode : Array.isArray(promoNode?.promotion_link) ? promoNode.promotion_link : [];
  const links = /* @__PURE__ */ new Map();
  for (const item of rawList) {
    if (!item || typeof item !== "object") continue;
    const rec = item;
    const src = String(rec.source_value ?? "").trim();
    const promo = String(rec.promotion_link ?? "").trim();
    if (src && promo && validateSafeExternalUrl(promo, { allowLocalhost: false }).valid) {
      links.set(src, promo);
    }
  }
  return { ok: links.size > 0, links, quotaRemaining, apiCallsMade: 1 };
}
async function fetchAliExpressProductDetail(input) {
  const creds = inspectAliExpressAutonomousCredentials();
  const ids = input.productIds.map((id) => id.trim()).filter(Boolean).slice(0, 50);
  if (!creds.allCredentialsConfigured || ids.length === 0) {
    return {
      ok: false,
      products: [],
      quotaRemaining: null,
      apiCallsMade: 0,
      rateLimited: false,
      message: creds.allCredentialsConfigured ? "No product IDs supplied." : `Missing credentials (${creds.missingEnvVars.join(", ")}).`
    };
  }
  const appKey = process.env[creds.appKeyEnvVar].trim();
  const appSecret = process.env[creds.appSecretEnvVar].trim();
  const trackingId = process.env[creds.trackingIdEnvVar].trim();
  try {
    const { json, quotaRemaining } = await callAliExpressIopGateway({
      method: "aliexpress.affiliate.productdetail.get",
      methodParams: {
        product_ids: ids.join(","),
        target_currency: input.targetCurrency ?? "USD",
        target_language: "EN",
        country: input.country ?? "RW",
        tracking_id: trackingId
      },
      appKey,
      appSecret,
      fetchImpl: input.fetchImpl
    });
    const products = parseAliExpressProductQueryResponse(json);
    return {
      ok: true,
      products,
      quotaRemaining,
      apiCallsMade: 1,
      rateLimited: false,
      message: `Fetched live detail for ${products.length} AliExpress product(s).`
    };
  } catch (err) {
    const rateLimited = Boolean(err?.rateLimited);
    return {
      ok: false,
      products: [],
      quotaRemaining: null,
      apiCallsMade: 1,
      rateLimited,
      message: err instanceof Error ? err.message : "AliExpress productdetail.get failed."
    };
  }
}
async function queryAliExpressProductShipping(input) {
  const creds = inspectAliExpressAutonomousCredentials();
  const destinationCountry = input.destinationCountry ?? "RW";
  const now = (/* @__PURE__ */ new Date()).toISOString();
  if (!creds.allCredentialsConfigured) {
    return {
      shippingOption: {
        destinationCountry,
        shipsToDestination: true,
        shippingVerified: false,
        shippingCost: null,
        shippingCurrency: "USD",
        freeShippingEligible: false,
        freeShippingCondition: "AliExpress API credentials missing; Rwanda shipping unverified.",
        freeShippingMinOrderUsd: null,
        rwandaShippingStatus: "SHIPPING_UNVERIFIED",
        estimatedDeliveryMinDays: null,
        estimatedDeliveryMaxDays: null,
        carrierOrMethod: "Unverified (credentials missing)",
        isFastDelivery: false,
        lastVerifiedAt: now
      },
      quotaRemaining: null,
      apiCallsMade: 0,
      rateLimited: false,
      methodUnavailable: false,
      shippingApiStatus: "missing_credentials",
      apiErrorCode: null,
      errorMessage: "Credentials missing"
    };
  }
  const appKey = process.env[creds.appKeyEnvVar].trim();
  const appSecret = process.env[creds.appSecretEnvVar].trim();
  const params = {
    product_id: input.productId,
    ship_to_country: destinationCountry,
    target_currency: input.targetCurrency ?? "USD",
    target_language: "EN",
    quantity: String(Math.max(1, input.quantity ?? 1))
  };
  if (input.skuId?.trim()) {
    params.sku_id = input.skuId.trim();
  }
  try {
    const shipResp = await callAliExpressIopGateway({
      method: "aliexpress.affiliate.product.shipping.get",
      methodParams: params,
      appKey,
      appSecret,
      fetchImpl: input.fetchImpl,
      maxAttempts: 1
    });
    const parsedOption = parseAliExpressShippingResponse(shipResp.json, destinationCountry, now);
    return {
      shippingOption: parsedOption,
      quotaRemaining: shipResp.quotaRemaining,
      apiCallsMade: 1,
      rateLimited: false,
      methodUnavailable: false,
      shippingApiStatus: "verified",
      apiErrorCode: null,
      errorMessage: null
    };
  } catch (err) {
    const gErr = err;
    const rateLimited = Boolean(gErr?.rateLimited);
    const methodUnavailable = Boolean(gErr?.methodUnavailable || gErr?.permissionDenied);
    const reasonText = err instanceof Error ? err.message : "Shipping API unavailable or returned an unverified response.";
    return {
      shippingOption: {
        destinationCountry,
        // Preserve unknown destination eligibility so evaluateRwandaShipping keeps SHIPPING_UNVERIFIED instead of SHIPPING_UNAVAILABLE
        shipsToDestination: true,
        shippingVerified: false,
        shippingCost: null,
        shippingCurrency: "USD",
        freeShippingEligible: false,
        freeShippingCondition: methodUnavailable ? `Shipping API method unavailable (${gErr?.apiCode || gErr?.httpStatus || "permission"}); Rwanda shipping unverified.` : "Supplier shipping API response unverified; never claim free shipping.",
        freeShippingMinOrderUsd: null,
        rwandaShippingStatus: "SHIPPING_UNVERIFIED",
        estimatedDeliveryMinDays: null,
        estimatedDeliveryMaxDays: null,
        carrierOrMethod: methodUnavailable ? "Shipping API unavailable (Unverified)" : "Unverified shipping response",
        isFastDelivery: false,
        lastVerifiedAt: now
      },
      quotaRemaining: null,
      apiCallsMade: 1,
      rateLimited,
      methodUnavailable,
      shippingApiStatus: methodUnavailable ? "method_unavailable" : "error",
      apiErrorCode: gErr?.apiCode ?? null,
      errorMessage: reasonText
    };
  }
}
async function verifyExternalAssetReachable(rawUrl, fetchImpl) {
  const urlCheck = validateSafeExternalUrl(rawUrl, { allowLocalhost: false });
  if (!urlCheck.valid) {
    return { reachable: false, status: null, reason: urlCheck.reason || "Unsafe external URL" };
  }
  const fetchFn = fetchImpl ?? safeFetchExternal;
  try {
    const res = await fetchFn(rawUrl, { method: "HEAD", timeoutMs: 5e3 }, { allowLocalhost: false, maxRedirects: 2 });
    if (res.ok) {
      return { reachable: true, status: res.status, reason: "OK" };
    }
    if (res.status === 404 || res.status === 410) {
      return { reachable: false, status: res.status, reason: `HTTP ${res.status}` };
    }
    return { reachable: true, status: res.status, reason: `HTTP ${res.status}` };
  } catch (err) {
    return {
      reachable: false,
      status: null,
      reason: err instanceof Error ? err.message : "Network check failed"
    };
  }
}
async function discoverAliExpressProductsForCategory(input) {
  const creds = inspectAliExpressAutonomousCredentials();
  if (!creds.allCredentialsConfigured) {
    return {
      ok: false,
      status: "missing_credentials",
      missingEnvVars: creds.missingEnvVars,
      candidates: [],
      quotaRemaining: null,
      apiCallsMade: 0,
      rateLimited: false,
      retryAfterSeconds: null,
      message: `AliExpress Official Affiliate API credentials are not configured (${creds.missingEnvVars.join(", ")}). Apply at ${ALIEXPRESS_PORTAL_URL} and ${ALIEXPRESS_OPEN_PLATFORM_URL}. Autonomous discovery halted without fabricating data.`
    };
  }
  if (input.remainingApiBudget !== void 0 && input.remainingApiBudget <= 0) {
    return {
      ok: false,
      status: "rate_limited",
      missingEnvVars: [],
      candidates: [],
      quotaRemaining: 0,
      apiCallsMade: 0,
      rateLimited: true,
      retryAfterSeconds: 3600,
      message: "Daily AliExpress API request quota reached; halting further API calls cleanly."
    };
  }
  const destinationCountry = input.destinationCountry ?? "RW";
  const appKey = process.env[creds.appKeyEnvVar].trim();
  const appSecret = process.env[creds.appSecretEnvVar].trim();
  const trackingId = process.env[creds.trackingIdEnvVar].trim();
  const startPage = Math.max(1, input.pageNo ?? 1);
  const pageSize = Math.min(50, Math.max(1, input.pageSize ?? 20));
  const maxProducts = Math.max(1, input.maxProducts ?? pageSize);
  const maxPages = Math.min(10, Math.max(1, input.maxPages ?? Math.ceil(maxProducts / pageSize)));
  let quotaRemaining = null;
  let apiCallsMade = 0;
  let pagesFetched = 0;
  let totalRecordCount = null;
  let hasMorePages = false;
  const seenIds = /* @__PURE__ */ new Set();
  const parsedProducts = [];
  try {
    for (let pageOffset = 0; pageOffset < maxPages; pageOffset++) {
      if (parsedProducts.length >= maxProducts) break;
      if (input.remainingApiBudget !== void 0 && apiCallsMade >= input.remainingApiBudget) break;
      const currentPage = startPage + pageOffset;
      const queryParams = {
        category_ids: input.aliexpressCategoryId,
        ship_to_country: destinationCountry,
        target_currency: "USD",
        target_language: "EN",
        tracking_id: trackingId,
        sort: "LAST_VOLUME_DESC",
        page_no: String(currentPage),
        page_size: String(pageSize)
      };
      if (input.keywords?.trim()) {
        queryParams.keywords = input.keywords.trim();
      }
      if (input.minSupplierPriceUsd !== void 0 && input.minSupplierPriceUsd !== null && input.minSupplierPriceUsd > 0) {
        queryParams.min_sale_price = String(Math.round(input.minSupplierPriceUsd * 100));
      }
      if (input.maxSupplierPriceUsd !== void 0 && input.maxSupplierPriceUsd !== null && input.maxSupplierPriceUsd > 0) {
        queryParams.max_sale_price = String(Math.round(input.maxSupplierPriceUsd * 100));
      }
      const queryResp = await callAliExpressIopGateway({
        method: "aliexpress.affiliate.product.query",
        methodParams: queryParams,
        appKey,
        appSecret,
        fetchImpl: input.fetchImpl
      });
      apiCallsMade += 1;
      pagesFetched += 1;
      if (queryResp.quotaRemaining !== null) quotaRemaining = queryResp.quotaRemaining;
      const envelope = parseAliExpressProductQueryEnvelope(queryResp.json, currentPage, pageSize);
      if (envelope.totalRecordCount !== null) totalRecordCount = envelope.totalRecordCount;
      hasMorePages = envelope.hasMorePages;
      let addedOnPage = 0;
      for (const product of envelope.products) {
        if (seenIds.has(product.externalProductId)) continue;
        seenIds.add(product.externalProductId);
        parsedProducts.push(product);
        addedOnPage += 1;
        if (parsedProducts.length >= maxProducts) break;
      }
      if (!envelope.hasMorePages || addedOnPage === 0) break;
    }
    const urlsNeedingLinks = parsedProducts.filter((p) => !p.hasPromotionLink).map((p) => p.productUrl);
    if (urlsNeedingLinks.length > 0 && (input.remainingApiBudget === void 0 || apiCallsMade < input.remainingApiBudget)) {
      try {
        const gen = await generateAliExpressAffiliateLink({
          sourceUrls: urlsNeedingLinks,
          trackingId,
          fetchImpl: input.fetchImpl
        });
        apiCallsMade += gen.apiCallsMade;
        if (gen.quotaRemaining !== null) quotaRemaining = gen.quotaRemaining;
        for (const p of parsedProducts) {
          const generatedUrl = gen.links.get(p.productUrl);
          if (generatedUrl) {
            p.affiliateUrl = generatedUrl;
            p.hasPromotionLink = true;
          }
        }
      } catch {
      }
    }
    const candidates = [];
    const now = (/* @__PURE__ */ new Date()).toISOString();
    let shippingMethodUnavailableNote = null;
    for (const product of parsedProducts) {
      if (input.remainingApiBudget !== void 0 && apiCallsMade >= input.remainingApiBudget) {
        break;
      }
      let shippingOption;
      let verificationSource = "aliexpress_shipping_api";
      if (shippingMethodUnavailableNote) {
        verificationSource = "aliexpress_product_api";
        shippingOption = {
          destinationCountry,
          shipsToDestination: true,
          shippingVerified: false,
          shippingCost: null,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: shippingMethodUnavailableNote,
          freeShippingMinOrderUsd: null,
          rwandaShippingStatus: "SHIPPING_UNVERIFIED",
          estimatedDeliveryMinDays: null,
          estimatedDeliveryMaxDays: null,
          carrierOrMethod: "Shipping API unavailable (Unverified)",
          isFastDelivery: false,
          lastVerifiedAt: now
        };
      } else {
        const primarySku = product.variants.find((v) => v.available !== false && v.sku)?.sku ?? product.sku ?? null;
        const shipRes = await queryAliExpressProductShipping({
          productId: product.externalProductId,
          destinationCountry,
          skuId: primarySku,
          targetCurrency: "USD",
          quantity: 1,
          fetchImpl: input.fetchImpl
        });
        apiCallsMade += shipRes.apiCallsMade;
        if (shipRes.quotaRemaining !== null) {
          quotaRemaining = shipRes.quotaRemaining;
        }
        if (shipRes.rateLimited) {
          const rateErr = new Error("AliExpress API rate limit (HTTP 429) reached.");
          rateErr.rateLimited = true;
          throw rateErr;
        }
        shippingOption = shipRes.shippingOption;
        if (shipRes.methodUnavailable) {
          verificationSource = "aliexpress_product_api";
          const isSkuSpecific = Boolean(shipRes.apiErrorCode?.toLowerCase().includes("sku"));
          if (!isSkuSpecific) {
            shippingMethodUnavailableNote = shippingOption.freeShippingCondition || `aliexpress.affiliate.product.shipping.get unavailable (${shipRes.apiErrorCode || "permission/unavailable"}); shipping unverified.`;
          }
        }
      }
      const hasAvailableVariant = product.variants.length === 0 || product.variants.some((v) => v.available !== false);
      const shippingEvidence = buildRwandaShippingEvidence({
        option: shippingOption,
        minOrderAmountUsd: shippingOption.freeShippingMinOrderUsd,
        minQuantity: shippingOption.freeShippingMinQuantity ?? null,
        variantEligible: shippingOption.shippingVerified ? shippingOption.shipsToDestination && hasAvailableVariant : hasAvailableVariant,
        restrictions: shippingOption.deliveryRestrictions ?? null,
        verificationSource
      });
      candidates.push({
        product,
        shippingOption,
        shippingEvidence,
        categoryIdHint: product.categoryIdHint,
        categoryNameHint: product.categoryNameHint
      });
    }
    return {
      ok: true,
      status: "completed",
      missingEnvVars: [],
      candidates,
      quotaRemaining,
      apiCallsMade,
      rateLimited: false,
      retryAfterSeconds: null,
      pagination: {
        pagesFetched,
        totalRecordCount,
        hasMorePages
      },
      message: shippingMethodUnavailableNote ? `Discovered ${candidates.length} candidate(s) across ${pagesFetched} page(s) in category ${input.aliexpressCategoryId}; shipping endpoint unavailable (${shippingMethodUnavailableNote}) so items remain SHIPPING_UNVERIFIED.` : `Discovered ${candidates.length} candidate(s) across ${pagesFetched} page(s) in category ${input.aliexpressCategoryId} for ${destinationCountry}.`
    };
  } catch (err) {
    const isRateLimited = Boolean(err?.rateLimited);
    return {
      ok: false,
      status: isRateLimited ? "rate_limited" : "failed",
      missingEnvVars: [],
      candidates: [],
      quotaRemaining,
      apiCallsMade,
      rateLimited: isRateLimited,
      retryAfterSeconds: isRateLimited ? 120 : null,
      pagination: {
        pagesFetched,
        totalRecordCount,
        hasMorePages
      },
      message: err instanceof Error ? err.message : "AliExpress autonomous category discovery failed."
    };
  }
}
async function syncAliExpressProductsForCountry(input) {
  const creds = inspectSupplierCredentials(
    input.supplier.credentialConfig.appKeyEnvVar,
    input.supplier.credentialConfig.appSecretEnvVar,
    input.supplier.credentialConfig.trackingIdEnvVar,
    input.supplier.isDemo
  );
  if (!creds.allCredentialsConfigured) {
    return {
      ok: false,
      status: "missing_credentials",
      missingEnvVars: creds.missingEnvVars,
      products: [],
      message: `AliExpress Official Affiliate API credentials are not configured. Set server environment variables (${creds.missingEnvVars.join(", ")}) after obtaining approval at ${ALIEXPRESS_PORTAL_URL} and ${ALIEXPRESS_OPEN_PLATFORM_URL}. Live sync halted without simulating data.`
    };
  }
  const appKey = process.env[creds.appKeyEnvVar].trim();
  const appSecret = process.env[creds.appSecretEnvVar].trim();
  const trackingId = process.env[creds.trackingIdEnvVar].trim();
  try {
    const queryJson = (await callAliExpressIopGateway({
      method: "aliexpress.affiliate.product.query",
      methodParams: {
        keywords: input.keywords || "electronics",
        ship_to_country: input.destinationCountry,
        target_currency: "USD",
        target_language: "EN",
        tracking_id: trackingId,
        page_no: "1",
        page_size: String(Math.min(20, Math.max(1, input.maxProducts ?? 10)))
      },
      appKey,
      appSecret
    })).json;
    const parsedProducts = parseAliExpressProductQueryResponse(queryJson);
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const imported = [];
    for (const p of parsedProducts) {
      const shipRes = await queryAliExpressProductShipping({
        productId: p.externalProductId,
        destinationCountry: input.destinationCountry,
        skuId: p.variants.find((v) => v.available !== false && v.sku)?.sku ?? p.sku ?? null,
        targetCurrency: "USD",
        quantity: 1
      });
      const shippingOption = shipRes.shippingOption;
      if (!shippingOption.shipsToDestination) {
        continue;
      }
      imported.push({
        id: `intl-ae-${p.externalProductId}`,
        externalProductId: p.externalProductId,
        supplierId: input.supplier.id,
        supplierName: input.supplier.name,
        isDemo: false,
        title: p.title,
        description: p.description,
        imageUrl: p.imageUrl,
        categoryId: input.categoryId,
        categorySlug: input.categorySlug,
        categoryName: input.categoryName,
        originalPrice: p.originalPrice,
        originalCurrency: p.originalCurrency,
        productUrl: p.productUrl,
        affiliateUrl: p.affiliateUrl,
        availability: p.availability,
        rating: p.rating,
        orderVolume: p.orderVolume,
        lastVerifiedAt: now,
        shippingOptions: {
          [input.destinationCountry]: shippingOption
        }
      });
    }
    return {
      ok: true,
      status: "completed",
      missingEnvVars: [],
      products: imported,
      message: `Synced ${imported.length} destination-verified product(s) from AliExpress Open Platform for ${input.destinationCountry}.`
    };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      missingEnvVars: [],
      products: [],
      message: err instanceof Error ? err.message : "AliExpress Open Platform sync failed."
    };
  }
}
function runAliExpressAdapterSelfTest(destinationCountry) {
  const sampleSig = signAliExpressIopRequest(
    {
      app_key: "DEMO_KEY_FORMAT_CHECK",
      method: "aliexpress.affiliate.product.query",
      ship_to_country: destinationCountry,
      timestamp: "1700000000000"
    },
    "DEMO_SECRET_NOT_FOR_LIVE_USE"
  );
  const sampleProductResp = {
    aliexpress_affiliate_product_query_response: {
      resp_result: {
        result: {
          products: {
            product: [
              {
                product_id: "1005009999999999",
                product_title: `DEMO AliExpress IOP Parser Test Item (${destinationCountry})`,
                product_detail_url: "https://www.aliexpress.com/item/1005009999999999.html",
                promotion_link: "https://s.click.aliexpress.com/e/_demoParserCheck",
                product_main_image_url: "https://ae01.alicdn.com/kf/demo-check.jpg",
                target_sale_price: "42.50",
                target_sale_price_currency: "USD",
                evaluate_rate: "96.0%",
                lastest_volume: 120
              }
            ]
          }
        }
      }
    }
  };
  const sampleShippingResp = {
    aliexpress_affiliate_product_shipping_get_response: {
      resp_result: {
        result: {
          freight_list: [
            {
              service_name: "AliExpress Standard Shipping",
              free_shipping: true,
              freight: { amount: "0.00", currency: "USD" },
              estimated_delivery: "12-18"
            }
          ]
        }
      }
    }
  };
  const products = parseAliExpressProductQueryResponse(sampleProductResp);
  const verifiedShipping = parseAliExpressShippingResponse(sampleShippingResp, destinationCountry);
  const passed = sampleSig.length === 64 && products.length === 1 && verifiedShipping.shipsToDestination && verifiedShipping.freeShippingEligible;
  return {
    passed,
    signatureSampleLength: sampleSig.length,
    parsedProductCount: products.length,
    verifiedShipping,
    message: passed ? `AliExpress IOP adapter parser and HMAC-SHA256 signer verified cleanly for ${destinationCountry} (DEMO dry-run only; live sync still requires official AliExpress credentials).` : "AliExpress IOP adapter self-test failed."
  };
}
async function testAliExpressGatewayConnection(input) {
  const isLiveVerification = input.fetchImpl === void 0;
  const creds = inspectAliExpressAutonomousCredentials();
  if (!creds.allCredentialsConfigured) {
    return {
      passed: false,
      authorized: false,
      credentialsConfigured: false,
      isLiveVerification,
      diagnosticState: "missing_credentials",
      productQueryVerified: false,
      affiliateLinkVerified: false,
      rwandaShippingVerified: false,
      rateLimited: false,
      sampleProductId: null,
      sampleShippingStatus: null,
      productsPublishedDuringTest: 0,
      missingEnvVars: creds.missingEnvVars,
      responseStatus: null,
      supportedMethods: [],
      unavailableMethods: [],
      missingPermissions: [...creds.missingEnvVars],
      methodChecks: ALIEXPRESS_OFFICIAL_METHODS.map((m) => ({
        method: m,
        required: m === "aliexpress.affiliate.product.query" || m === "aliexpress.affiliate.category.get",
        supported: false,
        status: "not_probed",
        httpStatus: null,
        apiCode: null,
        message: `Not probed \u2014 missing server env var(s): ${creds.missingEnvVars.join(", ")}.`
      })),
      message: `AliExpress Affiliate API credentials missing (${creds.missingEnvVars.join(", ")}). Live API test aborted without simulation.`
    };
  }
  const appKey = process.env[creds.appKeyEnvVar].trim();
  const appSecret = process.env[creds.appSecretEnvVar].trim();
  const trackingId = process.env[creds.trackingIdEnvVar].trim();
  const methodChecks = [];
  const supportedMethods = [];
  const unavailableMethods = [];
  const missingPermissions = [];
  let authorized = false;
  let rateLimited = false;
  let authFailed = false;
  let lastResponseStatus = null;
  let sampleProduct = null;
  let affiliateLinkVerified = false;
  let rwandaShippingVerified = false;
  let sampleShippingStatus = null;
  const probeStatusFromError = (gErr) => {
    if (gErr.authError) return "auth_failed";
    if (gErr.rateLimited) return "rate_limited";
    if (gErr.methodUnavailable) return "unavailable";
    if (gErr.permissionDenied) return "permission_denied";
    return "error";
  };
  const catCheck = await fetchAliExpressAffiliateCategories(input.fetchImpl);
  lastResponseStatus = catCheck.httpStatus ?? lastResponseStatus;
  if (catCheck.ok) {
    authorized = true;
    supportedMethods.push("aliexpress.affiliate.category.get");
    methodChecks.push({
      method: "aliexpress.affiliate.category.get",
      required: true,
      supported: true,
      status: "supported",
      httpStatus: catCheck.httpStatus,
      apiCode: null,
      message: `Returned ${catCheck.categories.length} category node(s).`
    });
  } else {
    const status = catCheck.authError ? "auth_failed" : catCheck.rateLimited ? "rate_limited" : catCheck.methodUnavailable ? "unavailable" : catCheck.permissionDenied ? "permission_denied" : "error";
    if (catCheck.authError) {
      authFailed = true;
      missingPermissions.push("api_authorization (check ALIEXPRESS_APP_KEY / ALIEXPRESS_APP_SECRET)");
    } else if (catCheck.rateLimited) {
      rateLimited = true;
      authorized = true;
    } else if (catCheck.methodUnavailable || catCheck.permissionDenied) {
      authorized = true;
      unavailableMethods.push({
        method: "aliexpress.affiliate.category.get",
        code: catCheck.apiCode,
        httpStatus: catCheck.httpStatus,
        message: catCheck.message
      });
      if (catCheck.permissionDenied) {
        missingPermissions.push("aliexpress.affiliate.category.get");
      }
    }
    methodChecks.push({
      method: "aliexpress.affiliate.category.get",
      required: true,
      supported: false,
      status,
      httpStatus: catCheck.httpStatus,
      apiCode: catCheck.apiCode,
      message: catCheck.message
    });
  }
  try {
    const queryResp = await callAliExpressIopGateway({
      method: "aliexpress.affiliate.product.query",
      methodParams: {
        keywords: "usb charger",
        ship_to_country: input.destinationCountry,
        target_currency: "USD",
        target_language: "EN",
        tracking_id: trackingId,
        page_no: "1",
        page_size: "1"
      },
      appKey,
      appSecret,
      fetchImpl: input.fetchImpl,
      maxAttempts: 1
    });
    lastResponseStatus = queryResp.httpStatus;
    authorized = true;
    const parsed = parseAliExpressProductQueryResponse(queryResp.json);
    sampleProduct = parsed[0] ?? null;
    supportedMethods.push("aliexpress.affiliate.product.query");
    methodChecks.push({
      method: "aliexpress.affiliate.product.query",
      required: true,
      supported: true,
      status: "supported",
      httpStatus: queryResp.httpStatus,
      apiCode: null,
      message: `Search endpoint responded HTTP ${queryResp.httpStatus} (${parsed.length} product sample returned; not published).`
    });
  } catch (err) {
    const gErr = err;
    lastResponseStatus = gErr.httpStatus ?? lastResponseStatus;
    const status = probeStatusFromError(gErr);
    if (gErr.authError) {
      authFailed = true;
      authorized = false;
      if (!missingPermissions.some((p) => p.startsWith("api_authorization"))) {
        missingPermissions.push("api_authorization");
      }
    } else if (gErr.rateLimited) {
      rateLimited = true;
    } else if (gErr.permissionDenied || gErr.methodUnavailable) {
      authorized = true;
      unavailableMethods.push({
        method: "aliexpress.affiliate.product.query",
        code: gErr.apiCode ?? null,
        httpStatus: gErr.httpStatus ?? null,
        message: gErr.message
      });
      if (gErr.permissionDenied) {
        missingPermissions.push("aliexpress.affiliate.product.query");
      }
    }
    methodChecks.push({
      method: "aliexpress.affiliate.product.query",
      required: true,
      supported: false,
      status,
      httpStatus: gErr.httpStatus ?? null,
      apiCode: gErr.apiCode ?? null,
      message: err instanceof Error ? err.message : "product.query check failed."
    });
  }
  if (sampleProduct && !rateLimited && !authFailed) {
    try {
      const detailResp = await callAliExpressIopGateway({
        method: "aliexpress.affiliate.productdetail.get",
        methodParams: {
          product_ids: sampleProduct.externalProductId,
          target_currency: "USD",
          target_language: "EN",
          country: input.destinationCountry,
          tracking_id: trackingId
        },
        appKey,
        appSecret,
        fetchImpl: input.fetchImpl,
        maxAttempts: 1
      });
      lastResponseStatus = detailResp.httpStatus;
      const detailParsed = parseAliExpressProductQueryResponse(detailResp.json);
      supportedMethods.push("aliexpress.affiliate.productdetail.get");
      methodChecks.push({
        method: "aliexpress.affiliate.productdetail.get",
        required: false,
        supported: true,
        status: "supported",
        httpStatus: detailResp.httpStatus,
        apiCode: null,
        message: `Detail endpoint responded HTTP ${detailResp.httpStatus} (${detailParsed.length} item returned; not published).`
      });
    } catch (err) {
      const gErr = err;
      lastResponseStatus = gErr.httpStatus ?? lastResponseStatus;
      const status = probeStatusFromError(gErr);
      if (gErr.rateLimited) rateLimited = true;
      if (gErr.permissionDenied || gErr.methodUnavailable) {
        unavailableMethods.push({
          method: "aliexpress.affiliate.productdetail.get",
          code: gErr.apiCode ?? null,
          httpStatus: gErr.httpStatus ?? null,
          message: gErr.message
        });
        if (gErr.permissionDenied) missingPermissions.push("aliexpress.affiliate.productdetail.get");
      }
      methodChecks.push({
        method: "aliexpress.affiliate.productdetail.get",
        required: false,
        supported: false,
        status,
        httpStatus: gErr.httpStatus ?? null,
        apiCode: gErr.apiCode ?? null,
        message: err instanceof Error ? err.message : "productdetail.get check failed."
      });
    }
  } else {
    methodChecks.push({
      method: "aliexpress.affiliate.productdetail.get",
      required: false,
      supported: false,
      status: "not_probed",
      httpStatus: null,
      apiCode: null,
      message: authFailed ? "Not probed (authentication failed)." : rateLimited ? "Not probed (rate limit reached)." : "Not probed (product.query returned no sample product ID)."
    });
  }
  if (sampleProduct && !rateLimited && !authFailed) {
    try {
      const linkRes = await generateAliExpressAffiliateLink({
        sourceUrls: [sampleProduct.productUrl],
        trackingId,
        fetchImpl: input.fetchImpl
      });
      if (linkRes.ok && linkRes.links.get(sampleProduct.productUrl)) {
        affiliateLinkVerified = true;
        supportedMethods.push("aliexpress.affiliate.link.generate");
        methodChecks.push({
          method: "aliexpress.affiliate.link.generate",
          required: false,
          supported: true,
          status: "supported",
          httpStatus: 200,
          apiCode: null,
          message: "Affiliate tracking link generated and URL-validated cleanly."
        });
      } else {
        methodChecks.push({
          method: "aliexpress.affiliate.link.generate",
          required: false,
          supported: false,
          status: "error",
          httpStatus: 200,
          apiCode: null,
          message: "link.generate responded without returning a promotion_link for the sample product URL."
        });
      }
    } catch (err) {
      const gErr = err;
      lastResponseStatus = gErr.httpStatus ?? lastResponseStatus;
      const status = probeStatusFromError(gErr);
      if (gErr.rateLimited) rateLimited = true;
      if (gErr.permissionDenied || gErr.methodUnavailable) {
        unavailableMethods.push({
          method: "aliexpress.affiliate.link.generate",
          code: gErr.apiCode ?? null,
          httpStatus: gErr.httpStatus ?? null,
          message: gErr.message
        });
        if (gErr.permissionDenied) missingPermissions.push("aliexpress.affiliate.link.generate");
      }
      methodChecks.push({
        method: "aliexpress.affiliate.link.generate",
        required: false,
        supported: false,
        status,
        httpStatus: gErr.httpStatus ?? null,
        apiCode: gErr.apiCode ?? null,
        message: err instanceof Error ? err.message : "link.generate check failed."
      });
    }
  } else {
    methodChecks.push({
      method: "aliexpress.affiliate.link.generate",
      required: false,
      supported: false,
      status: "not_probed",
      httpStatus: null,
      apiCode: null,
      message: authFailed ? "Not probed (authentication failed)." : rateLimited ? "Not probed (rate limit reached)." : "Not probed (product.query returned no sample product URL)."
    });
  }
  if (sampleProduct && !rateLimited && !authFailed) {
    const primarySku = sampleProduct.variants.find((v) => v.available !== false && v.sku)?.sku ?? sampleProduct.sku ?? null;
    try {
      const shipResp = await callAliExpressIopGateway({
        method: "aliexpress.affiliate.product.shipping.get",
        methodParams: {
          product_id: sampleProduct.externalProductId,
          ship_to_country: input.destinationCountry,
          target_currency: "USD",
          target_language: "EN",
          quantity: "1",
          ...primarySku ? { sku_id: primarySku } : {}
        },
        appKey,
        appSecret,
        fetchImpl: input.fetchImpl,
        maxAttempts: 1
      });
      lastResponseStatus = shipResp.httpStatus;
      const parsedShip = parseAliExpressShippingResponse(shipResp.json, input.destinationCountry);
      rwandaShippingVerified = parsedShip.shippingVerified;
      sampleShippingStatus = parsedShip.rwandaShippingStatus ?? (parsedShip.shippingVerified ? !parsedShip.shipsToDestination ? "SHIPPING_UNAVAILABLE" : parsedShip.freeShippingEligible ? "FREE_TO_RWANDA" : "PAID_SHIPPING" : "SHIPPING_UNVERIFIED");
      if (parsedShip.shippingVerified) {
        supportedMethods.push("aliexpress.affiliate.product.shipping.get");
      }
      methodChecks.push({
        method: "aliexpress.affiliate.product.shipping.get",
        required: false,
        supported: parsedShip.shippingVerified,
        status: parsedShip.shippingVerified ? "supported" : "error",
        httpStatus: shipResp.httpStatus,
        apiCode: null,
        message: parsedShip.shippingVerified ? `Shipping verified for ${input.destinationCountry}: status=${sampleShippingStatus} (${parsedShip.carrierOrMethod}).` : `Shipping endpoint responded HTTP ${shipResp.httpStatus}, but cost/eligibility could not be verified for ${input.destinationCountry} (SHIPPING_UNVERIFIED).`
      });
    } catch (err) {
      const gErr = err;
      lastResponseStatus = gErr.httpStatus ?? lastResponseStatus;
      const status = probeStatusFromError(gErr);
      if (gErr.rateLimited) rateLimited = true;
      sampleShippingStatus = "SHIPPING_UNVERIFIED";
      if (gErr.permissionDenied || gErr.methodUnavailable) {
        unavailableMethods.push({
          method: "aliexpress.affiliate.product.shipping.get",
          code: gErr.apiCode ?? null,
          httpStatus: gErr.httpStatus ?? null,
          message: err instanceof Error ? err.message : "Shipping endpoint unavailable."
        });
        if (gErr.permissionDenied) missingPermissions.push("aliexpress.affiliate.product.shipping.get");
      }
      methodChecks.push({
        method: "aliexpress.affiliate.product.shipping.get",
        required: false,
        supported: false,
        status,
        httpStatus: gErr.httpStatus ?? null,
        apiCode: gErr.apiCode ?? null,
        message: err instanceof Error ? `${err.message} (Items preserve SHIPPING_UNVERIFIED without inventing free shipping.)` : "Shipping endpoint unavailable."
      });
    }
  } else {
    sampleShippingStatus = "SHIPPING_UNVERIFIED";
    methodChecks.push({
      method: "aliexpress.affiliate.product.shipping.get",
      required: false,
      supported: false,
      status: "not_probed",
      httpStatus: null,
      apiCode: null,
      message: authFailed ? "Not probed (authentication failed)." : rateLimited ? "Not probed (rate limit reached)." : "Not probed (product.query returned no sample product ID; unverified shipping preserves SHIPPING_UNVERIFIED)."
    });
  }
  const productQueryVerified = supportedMethods.includes("aliexpress.affiliate.product.query");
  const passed = authorized && productQueryVerified && !authFailed;
  const hasPermissionGap = methodChecks.some((m) => m.status === "permission_denied");
  const hasUnavailableGap = methodChecks.some((m) => m.status === "unavailable");
  let diagnosticState;
  if (authFailed || !authorized) {
    diagnosticState = "auth_failed";
  } else if (rateLimited && !productQueryVerified) {
    diagnosticState = "rate_limited";
  } else if (!productQueryVerified && hasPermissionGap) {
    diagnosticState = "permission_denied";
  } else if (!productQueryVerified && hasUnavailableGap) {
    diagnosticState = "method_unavailable";
  } else if (!productQueryVerified) {
    diagnosticState = "error";
  } else if (unavailableMethods.length > 0 || rateLimited || !rwandaShippingVerified || !affiliateLinkVerified) {
    diagnosticState = "partial";
  } else {
    diagnosticState = "verified";
  }
  const modeLabel = isLiveVerification ? "LIVE API" : "MOCKED TRANSPORT";
  const message = diagnosticState === "auth_failed" ? `[${modeLabel}] AliExpress API authorization failed (HTTP ${lastResponseStatus ?? "error"}). Verify ALIEXPRESS_APP_KEY and ALIEXPRESS_APP_SECRET.` : diagnosticState === "rate_limited" ? `[${modeLabel}] AliExpress API rate limit exceeded. Pause requests and retry after quota resets.` : diagnosticState === "permission_denied" ? `[${modeLabel}] Authenticated, but missing API permission for required method(s): ${missingPermissions.join(", ")}.` : diagnosticState === "method_unavailable" ? `[${modeLabel}] Authenticated, but required method aliexpress.affiliate.product.query is unavailable on this gateway/tier.` : diagnosticState === "partial" ? `[${modeLabel}] Product query verified; supported=[${supportedMethods.join(", ")}]; unavailable/unverified=[${methodChecks.filter((m) => !m.supported && m.status !== "not_probed").map((m) => `${m.method}:${m.status}`).join(", ")}] (SHIPPING_UNVERIFIED preserved; 0 products published).` : diagnosticState === "verified" ? `[${modeLabel}] All 5 AliExpress Affiliate API methods verified for ${input.destinationCountry} (0 products published).` : `[${modeLabel}] AliExpress connection check encountered an error (HTTP ${lastResponseStatus ?? "error"}).`;
  return {
    passed,
    authorized,
    credentialsConfigured: true,
    isLiveVerification,
    diagnosticState,
    productQueryVerified,
    affiliateLinkVerified,
    rwandaShippingVerified,
    rateLimited,
    sampleProductId: sampleProduct?.externalProductId ?? null,
    sampleShippingStatus,
    productsPublishedDuringTest: 0,
    missingEnvVars: [],
    responseStatus: lastResponseStatus,
    supportedMethods,
    unavailableMethods,
    missingPermissions,
    methodChecks,
    message
  };
}
var ALIEXPRESS_OFFICIAL_GATEWAY, ALIEXPRESS_PORTAL_URL, ALIEXPRESS_OPEN_PLATFORM_URL, ALIEXPRESS_OFFICIAL_METHODS;
var init_aliexpress_adapter = __esm({
  "server/imports/aliexpress-adapter.ts"() {
    init_domain();
    ALIEXPRESS_OFFICIAL_GATEWAY = "https://api-sg.aliexpress.com/sync";
    ALIEXPRESS_PORTAL_URL = "https://portals.aliexpress.com/";
    ALIEXPRESS_OPEN_PLATFORM_URL = "https://openservice.aliexpress.com/";
    ALIEXPRESS_OFFICIAL_METHODS = [
      "aliexpress.affiliate.product.query",
      "aliexpress.affiliate.productdetail.get",
      "aliexpress.affiliate.link.generate",
      "aliexpress.affiliate.product.shipping.get",
      "aliexpress.affiliate.category.get"
    ];
  }
});

// server/connectors/regional-registry.ts
function buildRegionalConnectors(now = (/* @__PURE__ */ new Date()).toISOString()) {
  return [
    // =========================================================================
    // RWANDA (RW) — Primary Launch Market
    // =========================================================================
    {
      id: "con-vendor-portal",
      slug: "kigali-vendor-portal",
      name: "Rwanda & Regional Verified Stores (Vendor Portal & CSV)",
      baseUrl: "https://rwandamarkethub.rw",
      endpointUrl: "/api/vendor/import-csv",
      countryCode: "RW",
      accessMode: "vendor_portal",
      status: "active",
      statusNote: "Existing direct vendor onboarding, manual catalog listing, and bulk CSV/JSON feed infrastructure active.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 60,
      maxProductsPerScan: 500,
      maxRequestsPerMinute: 60,
      autoRetry: false,
      maxRetries: 1,
      retryBackoffSeconds: 15,
      isEnabled: true,
      isDemoSource: false,
      authConfig: { type: "none", configured: true },
      extractionConfig: { format: "vendor_portal" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "First-party Rwanda MarketHub vendor portal and CSV/JSON upload pipeline.",
        hasOfficialApi: true,
        officialApiNote: "First-party authenticated vendor endpoints (/api/vendor/products, /api/vendor/import-csv).",
        hasAffiliateProgram: false,
        affiliateProgramNote: "Direct merchant subscription and optional checkout commission model.",
        hasMerchantFeeds: true,
        merchantFeedsNote: "Supports merchant CSV uploads and authorized JSON product feeds.",
        writtenPermissionRequired: false,
        automatedCollectionPermitted: true,
        imagesAndDescriptionsPolicy: "permitted",
        referralUrlsPolicy: "permitted",
        authorizationStatus: "authorized",
        recommendedIntegrationPath: "Active first-party Vendor Portal & Bulk CSV Import.",
        lastReviewedAt: now
      },
      lastScanAt: now,
      lastSuccessAt: now,
      lastTestedAt: now,
      lastTestPassed: true,
      lastError: null,
      consecutiveFailures: 0
    },
    {
      id: "con-partner-feed",
      slug: "rwanda-partner-feed",
      name: "DEMO: Rwanda Authorized Partner JSON Feed",
      baseUrl: "https://feeds.rwandamarkethub.rw",
      endpointUrl: "/api/feeds/demo-rwanda-partner",
      countryCode: "RW",
      accessMode: "authorized_feed",
      status: "active",
      statusNote: "DEMO partner JSON feed active for pipeline verification, deduplication, and price-delta testing.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 360,
      maxProductsPerScan: 100,
      maxRequestsPerMinute: 30,
      autoRetry: true,
      maxRetries: 3,
      retryBackoffSeconds: 15,
      isEnabled: true,
      isDemoSource: true,
      authConfig: { type: "none", configured: true },
      extractionConfig: { format: "json_feed", itemsPath: "items" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Internal DEMO fixture endpoint for validating ingestion workflows without external scraping.",
        hasOfficialApi: true,
        officialApiNote: "Local structured JSON test endpoint (/api/feeds/demo-rwanda-partner).",
        hasAffiliateProgram: false,
        affiliateProgramNote: "Demo verification feed only.",
        hasMerchantFeeds: true,
        merchantFeedsNote: "Structured JSON partner schema reference.",
        writtenPermissionRequired: false,
        automatedCollectionPermitted: true,
        imagesAndDescriptionsPolicy: "permitted",
        referralUrlsPolicy: "permitted",
        authorizationStatus: "demo_only",
        recommendedIntegrationPath: "DEMO feed for testing; replace with signed partner feed endpoints in production.",
        lastReviewedAt: now
      },
      lastScanAt: now,
      lastSuccessAt: now,
      lastTestedAt: now,
      lastTestPassed: true,
      lastError: null,
      consecutiveFailures: 0
    },
    {
      id: "con-rw-independent",
      slug: "rwanda-independent-retailers",
      name: "Independent Rwanda Retailers (Shopify / WooCommerce / Feeds)",
      baseUrl: "https://rwandamarkethub.rw/partners/rw",
      endpointUrl: "",
      countryCode: "RW",
      accessMode: "merchant_feed",
      status: "paused",
      statusNote: "Ready for authorized Rwandan merchant Shopify, WooCommerce, XML, JSON, or CSV feed URLs.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 360,
      maxProductsPerScan: 300,
      maxRequestsPerMinute: 20,
      autoRetry: true,
      maxRetries: 3,
      retryBackoffSeconds: 15,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "RW_RETAILER_FEED_TOKEN", configured: false },
      extractionConfig: { format: "merchant_feed" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Supports Kigali & nationwide independent retailers opting in via signed merchant feed onboarding.",
        hasOfficialApi: true,
        officialApiNote: "Connects to retailer Shopify /products.json, WooCommerce Store API, or custom JSON/XML feeds.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "Direct merchant referral or verified checkout partnership.",
        hasMerchantFeeds: true,
        merchantFeedsNote: "Merchants submit JSON, XML, CSV, Shopify, or WooCommerce catalog URLs.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: true,
        imagesAndDescriptionsPolicy: "with_permission",
        referralUrlsPolicy: "permitted",
        authorizationStatus: "awaiting_authorization",
        recommendedIntegrationPath: "Onboard individual Kigali retailers via Shopify/WooCommerce Store API or CSV/XML feed.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: null,
      consecutiveFailures: 0
    },
    {
      id: "con-gurisha",
      slug: "gurisha-rwanda",
      name: "Gurisha Marketplace",
      baseUrl: "https://gurisha.rw",
      endpointUrl: "",
      countryCode: "RW",
      accessMode: "authorized_feed",
      status: "unavailable",
      statusNote: "Awaiting authorised access: no open public product API verified on gurisha.rw; requires written partner feed agreement.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 1440,
      maxProductsPerScan: 150,
      maxRequestsPerMinute: 6,
      autoRetry: true,
      maxRetries: 3,
      retryBackoffSeconds: 30,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "GURISHA_PARTNER_TOKEN", configured: false },
      extractionConfig: { format: "json_feed", itemsPath: "items" },
      compliance: {
        operationalStatus: "limited",
        operationalNote: "Rwanda marketplace brand; public catalog endpoint was unreachable/unverified during technical review.",
        hasOfficialApi: false,
        officialApiNote: "No documented public REST API for third-party aggregators.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "No public self-service affiliate network verified.",
        hasMerchantFeeds: false,
        merchantFeedsNote: "Requires direct merchant partnership or private JSON/CSV export.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: false,
        imagesAndDescriptionsPolicy: "with_permission",
        referralUrlsPolicy: "with_permission",
        authorizationStatus: "awaiting_authorization",
        recommendedIntegrationPath: "Request written partner agreement and structured JSON/CSV feed from Gurisha.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: "Awaiting authorised partner feed URL and written access confirmation.",
      consecutiveFailures: 0
    },
    {
      id: "con-vubavuba",
      slug: "vuba-vuba",
      name: "Vuba Vuba",
      baseUrl: "https://vubavuba.rw",
      endpointUrl: "",
      countryCode: "RW",
      accessMode: "official_api",
      status: "unavailable",
      statusNote: "Awaiting authorised access: operational delivery & retail platform; requires official partner API credentials.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 720,
      maxProductsPerScan: 200,
      maxRequestsPerMinute: 10,
      autoRetry: true,
      maxRetries: 3,
      retryBackoffSeconds: 20,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "header_env", headerName: "X-API-Key", envVarName: "VUBAVUBA_API_KEY", configured: false },
      extractionConfig: { format: "official_api_json", itemsPath: "data.products" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Active Rwandan on-demand grocery, retail, and delivery platform (app-first catalog).",
        hasOfficialApi: false,
        officialApiNote: "No open public API; B2B partner API integration requires direct business agreement.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "No public affiliate program documented.",
        hasMerchantFeeds: false,
        merchantFeedsNote: "Catalog served via authenticated mobile/partner endpoints only.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: false,
        imagesAndDescriptionsPolicy: "with_permission",
        referralUrlsPolicy: "with_permission",
        authorizationStatus: "awaiting_authorization",
        recommendedIntegrationPath: "Establish official B2B API partnership with Vuba Vuba before enabling sync.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: "Official partner API endpoint and VUBAVUBA_API_KEY not configured.",
      consecutiveFailures: 0
    },
    {
      id: "con-carisoko",
      slug: "carisoko-rwanda",
      name: "Carisoko Rwanda",
      baseUrl: "https://carisoko.com",
      endpointUrl: "",
      countryCode: "RW",
      accessMode: "authorized_feed",
      status: "unavailable",
      statusNote: "Restricted: protected by HTTP 403 anti-bot challenge. Anti-bot bypass is strictly prohibited; requires written partner feed.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 1440,
      maxProductsPerScan: 100,
      maxRequestsPerMinute: 5,
      autoRetry: true,
      maxRetries: 2,
      retryBackoffSeconds: 30,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "CARISOKO_PARTNER_TOKEN", configured: false },
      extractionConfig: { format: "json_feed", itemsPath: "items" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Operational Rwandan online classifieds and automotive marketplace.",
        hasOfficialApi: false,
        officialApiNote: "No public developer API available.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "Classifieds listing model without a public affiliate feed.",
        hasMerchantFeeds: false,
        merchantFeedsNote: "No public XML/JSON feed exposed; protected by anti-bot controls (HTTP 403).",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: false,
        imagesAndDescriptionsPolicy: "restricted",
        referralUrlsPolicy: "with_permission",
        authorizationStatus: "restricted",
        recommendedIntegrationPath: "Do not scrape. Request written data-sharing permission and partner feed from Carisoko.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: "HTTP 403 anti-bot protection respected; awaiting written partner authorization.",
      consecutiveFailures: 0
    },
    {
      id: "con-kikuu",
      slug: "kikuu-rwanda",
      name: "Kikuu Rwanda",
      baseUrl: "https://www.kikuu.com",
      endpointUrl: "",
      countryCode: "RW",
      accessMode: "authorized_feed",
      status: "unavailable",
      statusNote: 'Restricted: kikuu.com/robots.txt declares "User-agent: * Disallow: /". Requires official partner API or feed.',
      robotsTxtRespected: true,
      scanIntervalMinutes: 1440,
      maxProductsPerScan: 100,
      maxRequestsPerMinute: 6,
      autoRetry: true,
      maxRetries: 2,
      retryBackoffSeconds: 30,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "KIKUU_PARTNER_TOKEN", configured: false },
      extractionConfig: { format: "json_feed", itemsPath: "items" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Cross-border mobile shopping platform active in East Africa.",
        hasOfficialApi: false,
        officialApiNote: "No open public API; partner integration required.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "No public affiliate XML/JSON feed verified.",
        hasMerchantFeeds: false,
        merchantFeedsNote: "Automated crawling disallowed via robots.txt (Disallow: /).",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: false,
        imagesAndDescriptionsPolicy: "restricted",
        referralUrlsPolicy: "with_permission",
        authorizationStatus: "restricted",
        recommendedIntegrationPath: "Respect robots.txt; only activate with an authorized Kikuu partner feed.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: "robots.txt Disallow: / for automated agents without partner API access.",
      consecutiveFailures: 0
    },
    // =========================================================================
    // KENYA (KE)
    // =========================================================================
    {
      id: "con-ke-jumia",
      slug: "jumia-kenya",
      name: "Jumia Kenya",
      baseUrl: "https://www.jumia.co.ke",
      endpointUrl: "",
      countryCode: "KE",
      accessMode: "xml_feed",
      status: "unavailable",
      statusNote: "Awaiting Jumia KOL Affiliate feed or OAuth2 Vendor API authorization. Direct scraping blocked by robots.txt & WAF.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 720,
      maxProductsPerScan: 500,
      maxRequestsPerMinute: 10,
      autoRetry: true,
      maxRetries: 3,
      retryBackoffSeconds: 20,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "JUMIA_KE_AFFILIATE_TOKEN", configured: false },
      extractionConfig: { format: "xml_feed" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Fully operational flagship Kenyan e-commerce marketplace (jumia.co.ke).",
        hasOfficialApi: true,
        officialApiNote: "OAuth2 Vendor API exists for registered sellers; no open public consumer catalog API.",
        hasAffiliateProgram: true,
        affiliateProgramNote: "Jumia KOL Affiliate Program (kol.jumia.com) provides tracking deeplinks & 7-day attribution.",
        hasMerchantFeeds: true,
        merchantFeedsNote: "Approved KOL/affiliate partners can request structured XML/CSV product feeds.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: false,
        imagesAndDescriptionsPolicy: "with_permission",
        referralUrlsPolicy: "affiliate_only",
        authorizationStatus: "awaiting_authorization",
        recommendedIntegrationPath: "Enroll in Jumia KOL Affiliate Program (kol.jumia.com) and configure authorized XML/CSV feed URL.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: "Awaiting Jumia KOL Affiliate XML/CSV feed URL and JUMIA_KE_AFFILIATE_TOKEN.",
      consecutiveFailures: 0
    },
    {
      id: "con-ke-kilimall",
      slug: "kilimall-kenya",
      name: "Kilimall Kenya",
      baseUrl: "https://www.kilimall.co.ke",
      endpointUrl: "",
      countryCode: "KE",
      accessMode: "authorized_feed",
      status: "unavailable",
      statusNote: "Awaiting partner feed authorization: Kilimall affiliate dashboard uses manual links without an open public catalog API.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 720,
      maxProductsPerScan: 300,
      maxRequestsPerMinute: 8,
      autoRetry: true,
      maxRetries: 3,
      retryBackoffSeconds: 20,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "header_env", headerName: "X-Partner-Key", envVarName: "KILIMALL_KE_FEED_KEY", configured: false },
      extractionConfig: { format: "json_feed", itemsPath: "items" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Operational Kenyan marketplace (kilimall.co.ke) with Seller Center (seller.kilimall.ke).",
        hasOfficialApi: false,
        officialApiNote: "No open self-service public REST API for third-party price comparison platforms.",
        hasAffiliateProgram: true,
        affiliateProgramNote: "Web-dashboard Affiliate Program supporting manual referral links and promotional banners.",
        hasMerchantFeeds: false,
        merchantFeedsNote: "Private XML/CSV partner feeds require bespoke written arrangement via Kilimall affiliate/merchant support.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: false,
        imagesAndDescriptionsPolicy: "with_permission",
        referralUrlsPolicy: "affiliate_only",
        authorizationStatus: "awaiting_authorization",
        recommendedIntegrationPath: "Request written affiliate feed access from Kilimall or onboard Kenyan sellers directly via CSV/Shopify.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: "Awaiting written Kilimall partner feed URL and KILIMALL_KE_FEED_KEY.",
      consecutiveFailures: 0
    },
    {
      id: "con-ke-jiji",
      slug: "jiji-kenya",
      name: "Jiji Kenya",
      baseUrl: "https://jiji.co.ke",
      endpointUrl: "",
      countryCode: "KE",
      accessMode: "official_api",
      status: "unavailable",
      statusNote: "Restricted: classifieds Terms of Use prohibit automated scraping and user-data harvesting without written enterprise authorization.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 1440,
      maxProductsPerScan: 200,
      maxRequestsPerMinute: 5,
      autoRetry: false,
      maxRetries: 1,
      retryBackoffSeconds: 30,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "JIJI_KE_PARTNER_TOKEN", configured: false },
      extractionConfig: { format: "official_api_json", itemsPath: "data.listings" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Operational P2P/B2C classifieds marketplace in Kenya (jiji.co.ke).",
        hasOfficialApi: false,
        officialApiNote: "No open public developer API; programmatic access restricted to authorized enterprise partners.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "Classifieds ad-boost model; no public commission affiliate network.",
        hasMerchantFeeds: false,
        merchantFeedsNote: "No public product feed; seller personal data protected under Kenya Data Protection Act.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: false,
        imagesAndDescriptionsPolicy: "restricted",
        referralUrlsPolicy: "with_permission",
        authorizationStatus: "restricted",
        recommendedIntegrationPath: "Never scrape Jiji. Require written corporate data-sharing agreement or onboard Jiji merchants directly.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: "Automated collection prohibited by Terms of Use; requires written enterprise authorization.",
      consecutiveFailures: 0
    },
    {
      id: "con-ke-independent",
      slug: "kenya-independent-retailers",
      name: "Independent Kenyan Retailers (Shopify / WooCommerce / Feeds)",
      baseUrl: "https://rwandamarkethub.rw/partners/ke",
      endpointUrl: "",
      countryCode: "KE",
      accessMode: "shopify_integration",
      status: "paused",
      statusNote: "Ready for authorised Kenyan Shopify, WooCommerce, XML, JSON, or CSV retailer feeds (Nairobi & Mombasa).",
      robotsTxtRespected: true,
      scanIntervalMinutes: 360,
      maxProductsPerScan: 400,
      maxRequestsPerMinute: 20,
      autoRetry: true,
      maxRetries: 3,
      retryBackoffSeconds: 15,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "KE_RETAILER_FEED_TOKEN", configured: false },
      extractionConfig: { format: "shopify_json" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Direct integration channel for authorized Kenyan electronics, solar, and retail storefronts.",
        hasOfficialApi: true,
        officialApiNote: "Supports Shopify /products.json, WooCommerce Store API, and merchant XML/JSON/CSV feeds.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "Direct referral URLs or cross-border merchant agreements.",
        hasMerchantFeeds: true,
        merchantFeedsNote: "Merchants provide authorized storefront feed URLs with explicit consent.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: true,
        imagesAndDescriptionsPolicy: "with_permission",
        referralUrlsPolicy: "permitted",
        authorizationStatus: "awaiting_authorization",
        recommendedIntegrationPath: "Configure signed Kenyan retailer Shopify/WooCommerce endpoint, test with sample data, then enable.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: null,
      consecutiveFailures: 0
    },
    // =========================================================================
    // UGANDA (UG)
    // =========================================================================
    {
      id: "con-ug-jiji",
      slug: "jiji-uganda",
      name: "Jiji Uganda",
      baseUrl: "https://jiji.ug",
      endpointUrl: "",
      countryCode: "UG",
      accessMode: "official_api",
      status: "unavailable",
      statusNote: "Restricted: classifieds Terms of Use prohibit automated scraping without written authorization.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 1440,
      maxProductsPerScan: 200,
      maxRequestsPerMinute: 5,
      autoRetry: false,
      maxRetries: 1,
      retryBackoffSeconds: 30,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "JIJI_UG_PARTNER_TOKEN", configured: false },
      extractionConfig: { format: "official_api_json", itemsPath: "data.listings" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Operational P2P/B2C classifieds marketplace in Uganda (jiji.ug).",
        hasOfficialApi: false,
        officialApiNote: "No open public API available.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "No public affiliate network; listing promotion model only.",
        hasMerchantFeeds: false,
        merchantFeedsNote: "No public product feeds; Uganda Data Protection and Privacy Act applies to seller info.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: false,
        imagesAndDescriptionsPolicy: "restricted",
        referralUrlsPolicy: "with_permission",
        authorizationStatus: "restricted",
        recommendedIntegrationPath: "Require written enterprise agreement or onboard Kampala merchants directly via Vendor Portal.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: "Automated scraping prohibited; awaiting written enterprise agreement.",
      consecutiveFailures: 0
    },
    {
      id: "con-ug-jumia",
      slug: "jumia-uganda",
      name: "Jumia Uganda (Authorised Integration Only)",
      baseUrl: "https://www.jumia.ug",
      endpointUrl: "",
      countryCode: "UG",
      accessMode: "xml_feed",
      status: "unavailable",
      statusNote: "Conditional target: activate ONLY if an active authorised Jumia Uganda KOL affiliate feed or Vendor API is provisioned.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 720,
      maxProductsPerScan: 400,
      maxRequestsPerMinute: 10,
      autoRetry: true,
      maxRetries: 3,
      retryBackoffSeconds: 20,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "JUMIA_UG_AFFILIATE_TOKEN", configured: false },
      extractionConfig: { format: "xml_feed" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Operational Jumia Uganda marketplace (jumia.ug); strict robots.txt & WAF controls.",
        hasOfficialApi: true,
        officialApiNote: "OAuth2 Vendor API for registered merchants only; no open public catalog API.",
        hasAffiliateProgram: true,
        affiliateProgramNote: "Covered under Jumia KOL Affiliate Program subject to Uganda country approval.",
        hasMerchantFeeds: true,
        merchantFeedsNote: "Authorized XML/CSV affiliate feed available only after partner onboarding.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: false,
        imagesAndDescriptionsPolicy: "with_permission",
        referralUrlsPolicy: "affiliate_only",
        authorizationStatus: "awaiting_authorization",
        recommendedIntegrationPath: "Keep disabled unless an active Jumia Uganda KOL XML/CSV feed or Vendor API token is authorized.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: "Inactive until active Jumia Uganda KOL feed or authorized API credentials are provisioned.",
      consecutiveFailures: 0
    },
    {
      id: "con-ug-independent",
      slug: "uganda-independent-retailers",
      name: "Independent Ugandan Retailers (WooCommerce / Shopify / Feeds)",
      baseUrl: "https://rwandamarkethub.rw/partners/ug",
      endpointUrl: "",
      countryCode: "UG",
      accessMode: "woocommerce_integration",
      status: "paused",
      statusNote: "Ready for authorised Ugandan WooCommerce, Shopify, XML, JSON, or CSV merchant feeds (Kampala & Entebbe).",
      robotsTxtRespected: true,
      scanIntervalMinutes: 360,
      maxProductsPerScan: 300,
      maxRequestsPerMinute: 20,
      autoRetry: true,
      maxRetries: 3,
      retryBackoffSeconds: 15,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "UG_RETAILER_FEED_TOKEN", configured: false },
      extractionConfig: { format: "woocommerce_store" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Direct onboarding pipeline for independent Ugandan retailers using WooCommerce, Shopify, or CSV/XML feeds.",
        hasOfficialApi: true,
        officialApiNote: "WooCommerce Store API (/wp-json/wc/store/v1/products) and Shopify /products.json supported.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "Direct merchant listing or referral arrangement.",
        hasMerchantFeeds: true,
        merchantFeedsNote: "Supports merchant-submitted JSON, XML, CSV, and WooCommerce endpoints.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: true,
        imagesAndDescriptionsPolicy: "with_permission",
        referralUrlsPolicy: "permitted",
        authorizationStatus: "awaiting_authorization",
        recommendedIntegrationPath: "Register authorized Kampala retailer WooCommerce/Shopify URL, run dry-run test, then activate.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: null,
      consecutiveFailures: 0
    },
    // =========================================================================
    // TANZANIA (TZ)
    // =========================================================================
    {
      id: "con-tz-jiji",
      slug: "jiji-tanzania",
      name: "Jiji Tanzania",
      baseUrl: "https://jiji.co.tz",
      endpointUrl: "",
      countryCode: "TZ",
      accessMode: "official_api",
      status: "unavailable",
      statusNote: "Restricted: classifieds Terms of Use prohibit automated scraping without written enterprise permission.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 1440,
      maxProductsPerScan: 200,
      maxRequestsPerMinute: 5,
      autoRetry: false,
      maxRetries: 1,
      retryBackoffSeconds: 30,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "JIJI_TZ_PARTNER_TOKEN", configured: false },
      extractionConfig: { format: "official_api_json", itemsPath: "data.listings" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Operational classifieds platform in Tanzania (jiji.co.tz).",
        hasOfficialApi: false,
        officialApiNote: "No open public API for third-party aggregators.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "No public affiliate program.",
        hasMerchantFeeds: false,
        merchantFeedsNote: "No open merchant product feeds; Tanzania Personal Data Protection Act applies.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: false,
        imagesAndDescriptionsPolicy: "restricted",
        referralUrlsPolicy: "with_permission",
        authorizationStatus: "restricted",
        recommendedIntegrationPath: "Do not scrape. Require written partnership authorization or onboard Kariakoo/Dar merchants directly.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: "Automated scraping prohibited; awaiting written enterprise authorization.",
      consecutiveFailures: 0
    },
    {
      id: "con-tz-independent",
      slug: "tanzania-independent-retailers",
      name: "Independent Tanzanian Retailers (XML / JSON / CSV Feeds)",
      baseUrl: "https://rwandamarkethub.rw/partners/tz",
      endpointUrl: "",
      countryCode: "TZ",
      accessMode: "merchant_feed",
      status: "paused",
      statusNote: "Ready for authorised Tanzanian merchant XML, JSON, CSV, Shopify, or WooCommerce product feeds (Dar es Salaam & Arusha).",
      robotsTxtRespected: true,
      scanIntervalMinutes: 360,
      maxProductsPerScan: 300,
      maxRequestsPerMinute: 20,
      autoRetry: true,
      maxRetries: 3,
      retryBackoffSeconds: 15,
      isEnabled: false,
      isDemoSource: false,
      authConfig: { type: "bearer_env", envVarName: "TZ_RETAILER_FEED_TOKEN", configured: false },
      extractionConfig: { format: "xml_feed" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Direct onboarding pipeline for independent Tanzanian electronics and industrial suppliers.",
        hasOfficialApi: true,
        officialApiNote: "Supports merchant XML, JSON, CSV, Shopify, and WooCommerce feeds.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "Direct merchant referral or verified listing agreement.",
        hasMerchantFeeds: true,
        merchantFeedsNote: "Merchants provide signed catalog feed endpoints.",
        writtenPermissionRequired: true,
        automatedCollectionPermitted: true,
        imagesAndDescriptionsPolicy: "with_permission",
        referralUrlsPolicy: "permitted",
        authorizationStatus: "awaiting_authorization",
        recommendedIntegrationPath: "Onboard Dar es Salaam & Arusha wholesalers via XML/CSV feed or Vendor Portal.",
        lastReviewedAt: now
      },
      lastScanAt: null,
      lastSuccessAt: null,
      lastTestedAt: null,
      lastTestPassed: false,
      lastError: null,
      consecutiveFailures: 0
    },
    // =========================================================================
    // BURUNDI (BI) & DRC (CD) — Direct Merchant Partnerships & Vendor Uploads
    // =========================================================================
    {
      id: "con-bi-merchants",
      slug: "burundi-direct-merchants",
      name: "Burundi Direct Merchant Partnerships & Uploads",
      baseUrl: "https://rwandamarkethub.rw/partners/bi",
      endpointUrl: "/api/vendor/import-csv",
      countryCode: "BI",
      accessMode: "vendor_portal",
      status: "active",
      statusNote: "Prioritised direct merchant onboarding, CSV bulk uploads, and merchant-submitted feeds for Bujumbura & Gitega.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 120,
      maxProductsPerScan: 300,
      maxRequestsPerMinute: 30,
      autoRetry: false,
      maxRetries: 1,
      retryBackoffSeconds: 15,
      isEnabled: true,
      isDemoSource: false,
      authConfig: { type: "none", configured: true },
      extractionConfig: { format: "vendor_portal" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Direct merchant upload & partnership channel tailored for Burundi (BIF & USD listings).",
        hasOfficialApi: true,
        officialApiNote: "First-party Rwanda MarketHub vendor portal and CSV/JSON ingestion.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "Direct verified merchant partnership model.",
        hasMerchantFeeds: true,
        merchantFeedsNote: "Supports CSV bulk import and merchant-submitted feeds.",
        writtenPermissionRequired: false,
        automatedCollectionPermitted: true,
        imagesAndDescriptionsPolicy: "permitted",
        referralUrlsPolicy: "permitted",
        authorizationStatus: "authorized",
        recommendedIntegrationPath: "Prioritise direct merchant partnerships and vendor CSV/JSON uploads in Bujumbura.",
        lastReviewedAt: now
      },
      lastScanAt: now,
      lastSuccessAt: now,
      lastTestedAt: now,
      lastTestPassed: true,
      lastError: null,
      consecutiveFailures: 0
    },
    {
      id: "con-cd-merchants",
      slug: "drc-direct-merchants",
      name: "DRC Direct Merchant Partnerships & Uploads",
      baseUrl: "https://rwandamarkethub.rw/partners/cd",
      endpointUrl: "/api/vendor/import-csv",
      countryCode: "CD",
      accessMode: "vendor_portal",
      status: "active",
      statusNote: "Prioritised direct merchant onboarding, CSV uploads, and dual CDF/USD catalog feeds for Goma, Bukavu, Lubumbashi & Kinshasa.",
      robotsTxtRespected: true,
      scanIntervalMinutes: 120,
      maxProductsPerScan: 300,
      maxRequestsPerMinute: 30,
      autoRetry: false,
      maxRetries: 1,
      retryBackoffSeconds: 15,
      isEnabled: true,
      isDemoSource: false,
      authConfig: { type: "none", configured: true },
      extractionConfig: { format: "vendor_portal" },
      compliance: {
        operationalStatus: "operational",
        operationalNote: "Direct merchant upload & partnership channel tailored for DRC (CDF & USD dual-currency support).",
        hasOfficialApi: true,
        officialApiNote: "First-party Rwanda MarketHub vendor portal and CSV/JSON ingestion.",
        hasAffiliateProgram: false,
        affiliateProgramNote: "Direct verified merchant partnership model.",
        hasMerchantFeeds: true,
        merchantFeedsNote: "Supports CSV bulk import and merchant-submitted feeds.",
        writtenPermissionRequired: false,
        automatedCollectionPermitted: true,
        imagesAndDescriptionsPolicy: "permitted",
        referralUrlsPolicy: "permitted",
        authorizationStatus: "authorized",
        recommendedIntegrationPath: "Prioritise direct merchant partnerships and vendor CSV/JSON uploads across Goma, Bukavu & Kinshasa.",
        lastReviewedAt: now
      },
      lastScanAt: now,
      lastSuccessAt: now,
      lastTestedAt: now,
      lastTestPassed: true,
      lastError: null,
      consecutiveFailures: 0
    }
  ];
}
var init_regional_registry = __esm({
  "server/connectors/regional-registry.ts"() {
  }
});

// database/seed.ts
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
function buildCoreReferenceData() {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const countries = [
    {
      code: "RW",
      name: "Rwanda",
      defaultCurrency: "RWF",
      supportedCurrencies: ["RWF", "USD"],
      isEnabled: true,
      launchPhase: "Phase 1 (Primary Launch Market)",
      dialCode: "+250",
      sortOrder: 1,
      taxConfig: {
        vatRatePercent: 18,
        importDutyPercent: 25,
        clearingFeeUsd: 15,
        taxLabel: "RRA VAT"
      },
      deliveryNotes: "Same-day courier in Kigali; 24\u201348h intercity to Rubavu, Musanze, Huye, and Rusizi."
    },
    {
      code: "KE",
      name: "Kenya",
      defaultCurrency: "KES",
      supportedCurrencies: ["KES", "USD"],
      isEnabled: true,
      launchPhase: "East Africa Expansion",
      dialCode: "+254",
      sortOrder: 2,
      taxConfig: {
        vatRatePercent: 16,
        importDutyPercent: 25,
        clearingFeeUsd: 18,
        taxLabel: "KRA VAT"
      },
      deliveryNotes: "Domestic dispatch across Nairobi & Mombasa; EAC corridor transit 2\u20134 days to Kigali & Kampala."
    },
    {
      code: "UG",
      name: "Uganda",
      defaultCurrency: "UGX",
      supportedCurrencies: ["UGX", "USD"],
      isEnabled: true,
      launchPhase: "East Africa Expansion",
      dialCode: "+256",
      sortOrder: 3,
      taxConfig: {
        vatRatePercent: 18,
        importDutyPercent: 25,
        clearingFeeUsd: 14,
        taxLabel: "URA VAT"
      },
      deliveryNotes: "Kampala metro courier and Northern Corridor freight via Gatuna / Cyanika border posts."
    },
    {
      code: "TZ",
      name: "Tanzania",
      defaultCurrency: "TZS",
      supportedCurrencies: ["TZS", "USD"],
      isEnabled: true,
      launchPhase: "East Africa Expansion",
      dialCode: "+255",
      sortOrder: 4,
      taxConfig: {
        vatRatePercent: 18,
        importDutyPercent: 25,
        clearingFeeUsd: 20,
        taxLabel: "TRA VAT"
      },
      deliveryNotes: "Dar es Salaam port hub & Arusha regional dispatch via Rusumo One-Stop Border Post."
    },
    {
      code: "BI",
      name: "Burundi",
      defaultCurrency: "BIF",
      supportedCurrencies: ["BIF", "USD"],
      isEnabled: true,
      launchPhase: "Great Lakes Expansion",
      dialCode: "+257",
      sortOrder: 5,
      taxConfig: {
        vatRatePercent: 18,
        importDutyPercent: 25,
        clearingFeeUsd: 16,
        taxLabel: "OBR TVA"
      },
      deliveryNotes: "Bujumbura & Gitega local delivery plus cross-border corridor via Nemba / Ruhwa."
    },
    {
      code: "CD",
      name: "Democratic Republic of Congo",
      defaultCurrency: "CDF",
      supportedCurrencies: ["CDF", "USD"],
      isEnabled: true,
      launchPhase: "Great Lakes Expansion",
      dialCode: "+243",
      sortOrder: 6,
      taxConfig: {
        vatRatePercent: 16,
        importDutyPercent: 20,
        clearingFeeUsd: 22,
        taxLabel: "DGI TVA"
      },
      deliveryNotes: "Supports dual CDF & USD pricing across Goma, Bukavu, Lubumbashi, and Kinshasa via Rubavu/Ruzizi hubs."
    }
  ];
  const currencies = [
    { code: "RWF", name: "Rwandan Franc", symbol: "RWF", decimalPlaces: 0, rateFromRwf: 1, source: "Bootstrap Reference Base", updatedAt: now },
    { code: "USD", name: "US Dollar", symbol: "$", decimalPlaces: 2, rateFromRwf: 1 / 1380, source: "Bootstrap Reference (Sync Provider)", updatedAt: now },
    { code: "KES", name: "Kenyan Shilling", symbol: "KES", decimalPlaces: 2, rateFromRwf: 129 / 1380, source: "Bootstrap Reference (Sync Provider)", updatedAt: now },
    { code: "UGX", name: "Ugandan Shilling", symbol: "UGX", decimalPlaces: 0, rateFromRwf: 3680 / 1380, source: "Bootstrap Reference (Sync Provider)", updatedAt: now },
    { code: "TZS", name: "Tanzanian Shilling", symbol: "TZS", decimalPlaces: 0, rateFromRwf: 2640 / 1380, source: "Bootstrap Reference (Sync Provider)", updatedAt: now },
    { code: "BIF", name: "Burundian Franc", symbol: "BIF", decimalPlaces: 0, rateFromRwf: 2920 / 1380, source: "Bootstrap Reference (Sync Provider)", updatedAt: now },
    { code: "CDF", name: "Congolese Franc", symbol: "CDF", decimalPlaces: 0, rateFromRwf: 2850 / 1380, source: "Bootstrap Reference (Sync Provider)", updatedAt: now }
  ];
  const fxProviderConfig = {
    id: "primary-fx",
    providerName: process.env.FX_PROVIDER_NAME || "Open Exchange Rates (Configurable)",
    endpointUrl: process.env.FX_PROVIDER_URL || "https://open.er-api.com/v6/latest/USD",
    baseCurrency: "USD",
    refreshIntervalMinutes: Number(process.env.FX_REFRESH_MINUTES || 360),
    authHeaderEnv: process.env.FX_PROVIDER_AUTH_ENV || void 0,
    isEnabled: process.env.FX_PROVIDER_ENABLED !== "false",
    lastSyncAt: null,
    lastStatus: "configured",
    lastError: null
  };
  const deliveryDestinations = [
    {
      id: "dst-rw-kigali",
      countryCode: "RW",
      cityOrZone: "Kigali City (Gasabo, Kicukiro, Nyarugenge)",
      regionType: "domestic",
      baseShippingFee: 2500,
      currencyCode: "RWF",
      estimatedDaysMin: 0,
      estimatedDaysMax: 1,
      carrierName: "Kigali Express Rider",
      cashOnDelivery: true,
      isActive: true
    },
    {
      id: "dst-rw-rubavu",
      countryCode: "RW",
      cityOrZone: "Rubavu & Western Corridor",
      regionType: "domestic",
      baseShippingFee: 5e3,
      currencyCode: "RWF",
      estimatedDaysMin: 1,
      estimatedDaysMax: 2,
      carrierName: "Rwanda Intercity Parcel",
      cashOnDelivery: true,
      isActive: true
    },
    {
      id: "dst-ke-nairobi",
      countryCode: "KE",
      cityOrZone: "Nairobi Metro & Westlands",
      regionType: "domestic",
      baseShippingFee: 450,
      currencyCode: "KES",
      estimatedDaysMin: 0,
      estimatedDaysMax: 1,
      carrierName: "Nairobi Same-Day Dispatch",
      cashOnDelivery: true,
      isActive: true
    },
    {
      id: "dst-ke-mombasa",
      countryCode: "KE",
      cityOrZone: "Mombasa Port & Coast Hub",
      regionType: "cross_border",
      baseShippingFee: 1100,
      currencyCode: "KES",
      estimatedDaysMin: 1,
      estimatedDaysMax: 3,
      carrierName: "Coast Corridor Express",
      cashOnDelivery: false,
      isActive: true
    },
    {
      id: "dst-ug-kampala",
      countryCode: "UG",
      cityOrZone: "Kampala Central & Entebbe",
      regionType: "domestic",
      baseShippingFee: 15e3,
      currencyCode: "UGX",
      estimatedDaysMin: 0,
      estimatedDaysMax: 2,
      carrierName: "Kampala Metro Courier",
      cashOnDelivery: true,
      isActive: true
    },
    {
      id: "dst-tz-dar",
      countryCode: "TZ",
      cityOrZone: "Dar es Salaam & Kariakoo Hub",
      regionType: "domestic",
      baseShippingFee: 12e3,
      currencyCode: "TZS",
      estimatedDaysMin: 1,
      estimatedDaysMax: 2,
      carrierName: "Tanzania Coastal Logistics",
      cashOnDelivery: true,
      isActive: true
    },
    {
      id: "dst-bi-bujumbura",
      countryCode: "BI",
      cityOrZone: "Bujumbura Mairie",
      regionType: "domestic",
      baseShippingFee: 18e3,
      currencyCode: "BIF",
      estimatedDaysMin: 1,
      estimatedDaysMax: 2,
      carrierName: "Tanganyika Courier",
      cashOnDelivery: true,
      isActive: true
    },
    {
      id: "dst-cd-goma",
      countryCode: "CD",
      cityOrZone: "Goma & Nord-Kivu Border Hub",
      regionType: "cross_border",
      baseShippingFee: 28e3,
      currencyCode: "CDF",
      estimatedDaysMin: 1,
      estimatedDaysMax: 2,
      carrierName: "Great Lakes Border Express",
      cashOnDelivery: false,
      isActive: true
    },
    {
      id: "dst-cd-kinshasa",
      countryCode: "CD",
      cityOrZone: "Kinshasa Metro Air Cargo",
      regionType: "domestic",
      baseShippingFee: 25,
      currencyCode: "USD",
      estimatedDaysMin: 2,
      estimatedDaysMax: 5,
      carrierName: "Congo Air Freight",
      cashOnDelivery: false,
      isActive: true
    }
  ];
  const categories = [
    { id: "cat-smartphones", slug: "smartphones", name: "Smartphones & Tablets", sortOrder: 1 },
    { id: "cat-laptops", slug: "laptops", name: "Laptops & Computing", sortOrder: 2 },
    { id: "cat-audio", slug: "audio", name: "Audio & Accessories", sortOrder: 3 },
    { id: "cat-energy", slug: "solar-energy", name: "Solar & Backup Power", sortOrder: 4 },
    { id: "cat-coffee", slug: "rwanda-origin", name: "Rwanda Origin & Food", sortOrder: 5 },
    { id: "cat-appliances", slug: "home-appliances", name: "Home & Display Tech", sortOrder: 6 },
    { id: "cat-fashion", slug: "fashion-clothing", name: "Fashion & Clothing", sortOrder: 7 },
    { id: "cat-shoes", slug: "shoes-accessories", name: "Shoes & Bags", sortOrder: 8 },
    { id: "cat-beauty", slug: "beauty-personal-care", name: "Beauty & Personal Care", sortOrder: 9 },
    { id: "cat-baby", slug: "baby-childrens-products", name: "Baby & Children's Products", sortOrder: 10 },
    { id: "cat-sports", slug: "sports-outdoor", name: "Sports & Outdoor", sortOrder: 11 },
    { id: "cat-automotive", slug: "automotive-accessories", name: "Automotive Accessories", sortOrder: 12 },
    { id: "cat-tools", slug: "tools-hardware", name: "Tools & Hardware", sortOrder: 13 },
    { id: "cat-toys", slug: "toys-hobbies", name: "Toys & Hobbies", sortOrder: 14 },
    { id: "cat-office", slug: "office-supplies", name: "Office Supplies", sortOrder: 15 },
    { id: "cat-pets", slug: "pet-supplies", name: "Pet Supplies", sortOrder: 16 }
  ];
  const subscriptionPlans = [
    {
      id: "plan-free-trial",
      name: "Free Trial",
      targetAudience: "30-day East Africa merchant evaluation",
      monthlyPriceRwf: 0,
      maxListings: 20,
      csvBulkImport: true,
      marketIntelAccess: true,
      commissionRatePercent: 4.5,
      tier: "free_trial",
      listingVisibility: "standard",
      trialDays: 30,
      feedIntegrationsEnabled: true,
      maxVariantsPerProduct: 5,
      isActive: true
    },
    {
      id: "plan-basic",
      name: "Basic",
      targetAudience: "For independent local shops & verified stores",
      monthlyPriceRwf: 18e3,
      maxListings: 75,
      csvBulkImport: true,
      marketIntelAccess: false,
      commissionRatePercent: 4,
      tier: "basic",
      listingVisibility: "standard",
      trialDays: 0,
      feedIntegrationsEnabled: false,
      maxVariantsPerProduct: 10,
      isActive: true
    },
    {
      id: "plan-professional",
      name: "Professional",
      targetAudience: "For multi-channel East African retailers",
      monthlyPriceRwf: 48e3,
      maxListings: 500,
      csvBulkImport: true,
      marketIntelAccess: true,
      commissionRatePercent: 3,
      tier: "professional",
      listingVisibility: "priority",
      trialDays: 0,
      feedIntegrationsEnabled: true,
      maxVariantsPerProduct: 25,
      isActive: true
    },
    {
      id: "plan-enterprise",
      name: "Enterprise",
      targetAudience: "For cross-border distributors & retail chains",
      monthlyPriceRwf: 12e4,
      maxListings: 5e3,
      csvBulkImport: true,
      marketIntelAccess: true,
      commissionRatePercent: 1.8,
      tier: "enterprise",
      listingVisibility: "featured",
      trialDays: 0,
      feedIntegrationsEnabled: true,
      maxVariantsPerProduct: 100,
      isActive: true
    }
  ];
  const businessIntelligencePlans = [
    {
      id: "bi-free-preview",
      slug: "bi-free-preview",
      name: "Market Explorer",
      targetAudience: "Public market overview & live price comparisons",
      monthlyPriceRwf: 0,
      monthlyPriceUsd: 0,
      reportsEnabled: false,
      csvExportEnabled: false,
      apiExportEnabled: false,
      maxCountries: 1,
      historyWindowDays: 14,
      features: [
        "10-pillar market intelligence overview",
        "14-day public trend window",
        "Data quality & freshness badges"
      ],
      isActive: true
    },
    {
      id: "bi-analyst-pro",
      slug: "bi-analyst-pro",
      name: "East Africa Retail Analyst",
      targetAudience: "For brand managers, procurement teams, and market researchers",
      monthlyPriceRwf: 85e3,
      monthlyPriceUsd: 62,
      reportsEnabled: true,
      csvExportEnabled: true,
      apiExportEnabled: false,
      maxCountries: 6,
      historyWindowDays: 180,
      features: [
        "All 8 executive business reports",
        "Unlimited CSV report downloads",
        "6 East African country comparisons",
        "180-day historical price movement",
        "Import arbitrage & shortage alerts"
      ],
      isActive: true
    },
    {
      id: "bi-enterprise-intel",
      slug: "bi-enterprise-intel",
      name: "Enterprise Market Intelligence",
      targetAudience: "For retail chains, distributors, banks, and regional trade bodies",
      monthlyPriceRwf: 24e4,
      monthlyPriceUsd: 175,
      reportsEnabled: true,
      csvExportEnabled: true,
      apiExportEnabled: true,
      maxCountries: 20,
      historyWindowDays: 365,
      features: [
        "All 8 executive business reports",
        "Unlimited CSV & structured JSON exports",
        "Full EAC + Great Lakes historical archive",
        "Seller pricing dispersion & rank benchmarks",
        "Dedicated regional analyst support"
      ],
      isActive: true
    }
  ];
  const connectors = buildRegionalConnectors(now);
  const settings = {
    platformName: "Rwanda MarketHub",
    tagline: "Every Marketplace. One Search.",
    defaultCommissionPercent: 3.5,
    sponsoredPlacementEnabled: true,
    internalCheckoutEnabled: true,
    schedulerEnabled: false,
    activeAdBannerText: "Multi-country East & Central Africa discovery active \u2014 compare local store prices, indicative FX rates, and cross-border delivery."
  };
  return {
    countries,
    currencies,
    fxProviderConfig,
    deliveryDestinations,
    categories,
    subscriptionPlans,
    businessIntelligencePlans,
    connectors,
    settings
  };
}
function isDirectSeedRun() {
  if (true) {
    return false;
  }
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return fs.realpathSync(path.resolve(entry)) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return path.resolve(entry) === path.resolve(fileURLToPath(import.meta.url));
  }
}
var init_seed = __esm({
  "database/seed.ts"() {
    init_regional_registry();
    if (isDirectSeedRun()) {
      (async () => {
        await import("dotenv/config");
        const { closePool: closePool2, isPostgresConfigured: isPostgresConfigured2, withTransaction: withTransaction2 } = await Promise.resolve().then(() => (init_pool(), pool_exports));
        if (!isPostgresConfigured2()) {
          throw new Error("PostgreSQL environment variables must be configured to run database/seed.ts.");
        }
        const {
          countries,
          currencies,
          fxProviderConfig,
          deliveryDestinations,
          categories,
          subscriptionPlans,
          businessIntelligencePlans,
          connectors,
          settings
        } = buildCoreReferenceData();
        await withTransaction2(async (client) => {
          for (const role of [
            { slug: "super_admin", name: "Super Admin", description: "Full platform governance" },
            { slug: "admin", name: "Administrator", description: "Country-scoped marketplace & vendor moderation" },
            { slug: "vendor", name: "Vendor", description: "Verified merchant storefront" },
            { slug: "customer", name: "Customer", description: "Buyer watchlist and alerts" },
            { slug: "market_researcher", name: "Market Researcher", description: "Intelligence analyst" }
          ]) {
            await client.query(
              `INSERT INTO roles (slug, name, description) VALUES ($1, $2, $3)
           ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name`,
              [role.slug, role.name, role.description]
            );
          }
          for (const curr of currencies) {
            await client.query(
              `INSERT INTO currencies (code, name, symbol, decimal_places, is_active)
           VALUES ($1, $2, $3, $4, TRUE)
           ON CONFLICT (code) DO UPDATE SET name = EXCLUDED.name, symbol = EXCLUDED.symbol, decimal_places = EXCLUDED.decimal_places`,
              [curr.code, curr.name, curr.symbol, curr.decimalPlaces]
            );
            await client.query(
              `INSERT INTO exchange_rates (base_currency, quote_currency, rate, source, fetched_at)
           VALUES ('RWF', $1, $2, $3, NOW())
           ON CONFLICT (base_currency, quote_currency) DO UPDATE SET rate = EXCLUDED.rate, source = EXCLUDED.source, fetched_at = NOW()`,
              [curr.code, curr.rateFromRwf, curr.source]
            );
          }
          for (const c of countries) {
            await client.query(
              `INSERT INTO countries (
             code, name, default_currency, is_enabled, launch_phase,
             supported_currencies, vat_rate_percent, import_duty_percent, clearing_fee_usd,
             tax_label, delivery_notes, dial_code, sort_order
           ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (code) DO UPDATE SET
             name = EXCLUDED.name,
             default_currency = EXCLUDED.default_currency,
             supported_currencies = EXCLUDED.supported_currencies,
             vat_rate_percent = EXCLUDED.vat_rate_percent,
             import_duty_percent = EXCLUDED.import_duty_percent,
             clearing_fee_usd = EXCLUDED.clearing_fee_usd,
             tax_label = EXCLUDED.tax_label,
             delivery_notes = EXCLUDED.delivery_notes,
             dial_code = EXCLUDED.dial_code,
             sort_order = EXCLUDED.sort_order`,
              [
                c.code,
                c.name,
                c.defaultCurrency,
                c.isEnabled,
                c.launchPhase,
                JSON.stringify(c.supportedCurrencies),
                c.taxConfig.vatRatePercent,
                c.taxConfig.importDutyPercent,
                c.taxConfig.clearingFeeUsd,
                c.taxConfig.taxLabel,
                c.deliveryNotes,
                c.dialCode,
                c.sortOrder
              ]
            );
            for (const sc of c.supportedCurrencies) {
              await client.query(
                `INSERT INTO country_currencies (country_code, currency_code, is_default, is_active)
             VALUES ($1, $2, $3, TRUE)
             ON CONFLICT (country_code, currency_code) DO UPDATE SET is_default = EXCLUDED.is_default`,
                [c.code, sc, sc === c.defaultCurrency]
              );
            }
          }
          for (const d of deliveryDestinations) {
            await client.query(
              `INSERT INTO delivery_destinations (
             external_id, country_code, city_or_zone, region_type, base_shipping_fee,
             currency_code, estimated_days_min, estimated_days_max, carrier_name, cash_on_delivery, is_active
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT (country_code, city_or_zone) DO UPDATE SET
             base_shipping_fee = EXCLUDED.base_shipping_fee,
             currency_code = EXCLUDED.currency_code,
             carrier_name = EXCLUDED.carrier_name`,
              [
                d.id,
                d.countryCode,
                d.cityOrZone,
                d.regionType,
                d.baseShippingFee,
                d.currencyCode,
                d.estimatedDaysMin,
                d.estimatedDaysMax,
                d.carrierName,
                d.cashOnDelivery,
                d.isActive
              ]
            );
          }
          await client.query(
            `INSERT INTO fx_provider_configs (
           id, provider_name, endpoint_url, base_currency, refresh_interval_minutes,
           auth_header_env, is_enabled, last_status
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (id) DO NOTHING`,
            [
              fxProviderConfig.id,
              fxProviderConfig.providerName,
              fxProviderConfig.endpointUrl,
              fxProviderConfig.baseCurrency,
              fxProviderConfig.refreshIntervalMinutes,
              fxProviderConfig.authHeaderEnv ?? null,
              fxProviderConfig.isEnabled,
              fxProviderConfig.lastStatus
            ]
          );
          for (const cat of categories) {
            await client.query(
              `INSERT INTO product_categories (external_id, slug, name, sort_order)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, external_id = COALESCE(product_categories.external_id, EXCLUDED.external_id)`,
              [cat.id, cat.slug, cat.name, cat.sortOrder]
            );
          }
          for (const plan of subscriptionPlans) {
            await client.query(
              `INSERT INTO subscription_plans (
             id, name, target_audience, monthly_price_rwf, max_listings, csv_bulk_import,
             market_intel_access, commission_rate_percent, tier, listing_visibility,
             trial_days, feed_integrations_enabled, max_variants_per_product, is_active
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             target_audience = EXCLUDED.target_audience,
             monthly_price_rwf = EXCLUDED.monthly_price_rwf,
             max_listings = EXCLUDED.max_listings,
             csv_bulk_import = EXCLUDED.csv_bulk_import,
             market_intel_access = EXCLUDED.market_intel_access,
             commission_rate_percent = EXCLUDED.commission_rate_percent,
             tier = EXCLUDED.tier,
             listing_visibility = EXCLUDED.listing_visibility,
             trial_days = EXCLUDED.trial_days,
             feed_integrations_enabled = EXCLUDED.feed_integrations_enabled,
             max_variants_per_product = EXCLUDED.max_variants_per_product,
             is_active = EXCLUDED.is_active`,
              [
                plan.id,
                plan.name,
                plan.targetAudience,
                plan.monthlyPriceRwf,
                plan.maxListings,
                plan.csvBulkImport,
                plan.marketIntelAccess,
                plan.commissionRatePercent,
                plan.tier ?? "basic",
                plan.listingVisibility ?? "standard",
                plan.trialDays ?? 0,
                Boolean(plan.feedIntegrationsEnabled),
                plan.maxVariantsPerProduct ?? 10,
                plan.isActive !== false
              ]
            );
          }
          for (const biPlan of businessIntelligencePlans) {
            await client.query(
              `INSERT INTO business_intelligence_plans (
             id, slug, name, target_audience, monthly_price_rwf, monthly_price_usd,
             reports_enabled, csv_export_enabled, api_export_enabled,
             max_countries, history_window_days, features_json, is_active
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13)
           ON CONFLICT (id) DO UPDATE SET
             name = EXCLUDED.name,
             target_audience = EXCLUDED.target_audience,
             monthly_price_rwf = EXCLUDED.monthly_price_rwf,
             monthly_price_usd = EXCLUDED.monthly_price_usd,
             reports_enabled = EXCLUDED.reports_enabled,
             csv_export_enabled = EXCLUDED.csv_export_enabled,
             api_export_enabled = EXCLUDED.api_export_enabled,
             max_countries = EXCLUDED.max_countries,
             history_window_days = EXCLUDED.history_window_days,
             features_json = EXCLUDED.features_json,
             is_active = EXCLUDED.is_active`,
              [
                biPlan.id,
                biPlan.slug,
                biPlan.name,
                biPlan.targetAudience,
                biPlan.monthlyPriceRwf,
                biPlan.monthlyPriceUsd,
                biPlan.reportsEnabled,
                biPlan.csvExportEnabled,
                biPlan.apiExportEnabled,
                biPlan.maxCountries,
                biPlan.historyWindowDays,
                JSON.stringify(biPlan.features),
                biPlan.isActive
              ]
            );
          }
          for (const con of connectors) {
            const mktRes = await client.query(
              `INSERT INTO marketplaces (slug, name, base_url, country_code, access_mode, status, status_note, robots_txt_respected)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name, base_url = EXCLUDED.base_url
           RETURNING id`,
              [
                con.slug,
                con.name,
                con.baseUrl,
                con.countryCode,
                con.accessMode,
                con.status,
                con.statusNote,
                con.robotsTxtRespected
              ]
            );
            const marketplaceId = mktRes.rows[0].id;
            await client.query(
              `INSERT INTO marketplace_connectors (
             external_id, marketplace_id, connector_key, endpoint_url, scan_interval_minutes,
             max_products_per_scan, max_requests_per_minute, auto_retry, max_retries, retry_backoff_seconds,
             is_enabled, is_demo_source, last_health_status, auth_config_json, extraction_config_json,
             compliance_json, last_tested_at, last_test_passed, last_error, consecutive_failures
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb, $17, $18, $19, $20)
           ON CONFLICT (connector_key) DO NOTHING`,
              [
                con.id,
                marketplaceId,
                con.slug,
                con.endpointUrl,
                con.scanIntervalMinutes,
                con.maxProductsPerScan,
                con.maxRequestsPerMinute,
                con.autoRetry,
                con.maxRetries ?? 3,
                con.retryBackoffSeconds ?? 15,
                con.isEnabled,
                Boolean(con.isDemoSource),
                con.status,
                JSON.stringify(con.authConfig),
                JSON.stringify(con.extractionConfig),
                con.compliance ? JSON.stringify(con.compliance) : null,
                con.lastTestedAt ?? null,
                Boolean(con.lastTestPassed),
                con.lastError,
                con.consecutiveFailures
              ]
            );
          }
          await client.query(
            `INSERT INTO system_settings (setting_key, setting_value)
         VALUES ('platform_settings', $1::jsonb)
         ON CONFLICT (setting_key) DO NOTHING`,
            [JSON.stringify(settings)]
          );
        });
        const { seedInternationalTablesInPostgres: seedInternationalTablesInPostgres2 } = await Promise.resolve().then(() => (init_catalog_source(), catalog_source_exports));
        await seedInternationalTablesInPostgres2();
        await closePool2();
        console.log("[Seed] Multi-country PostgreSQL reference data & international DEMO catalog seeded cleanly.");
      })().catch(async (err) => {
        console.error("[Seed] Failed:", err);
        const { closePool: closePool2 } = await Promise.resolve().then(() => (init_pool(), pool_exports));
        await closePool2();
        process.exit(1);
      });
    }
  }
});

// server/auth.ts
import crypto2 from "node:crypto";
function isProductionRuntime() {
  return process.env.NODE_ENV === "production";
}
function areDemoAccountsEnabled() {
  if (isProductionRuntime()) return false;
  return process.env.ALLOW_DEMO_ACCOUNTS !== "false";
}
function hashPassword(password) {
  const salt = crypto2.randomBytes(16).toString("hex");
  const derived = crypto2.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}
function toPublicUser(user) {
  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    countryCode: user.countryCode,
    preferredCurrency: user.preferredCurrency,
    countryScopes: user.countryScopes,
    isActive: user.isActive,
    createdAt: user.createdAt
  };
}
var EPHEMERAL_DEV_SECRET, LoginBruteForceGuard, loginGuard;
var init_auth = __esm({
  "server/auth.ts"() {
    EPHEMERAL_DEV_SECRET = crypto2.randomBytes(32).toString("hex");
    LoginBruteForceGuard = class {
      constructor(maxFailuresBeforeLock = 5, baseLockMs = 6e4) {
        this.records = /* @__PURE__ */ new Map();
        this.maxFailuresBeforeLock = maxFailuresBeforeLock;
        this.baseLockMs = baseLockMs;
      }
      checkAllowed(key, now = Date.now()) {
        const rec = this.records.get(key);
        if (!rec) return { allowed: true, retryAfterSeconds: 0 };
        if (rec.lockedUntil > now) {
          return {
            allowed: false,
            retryAfterSeconds: Math.max(1, Math.ceil((rec.lockedUntil - now) / 1e3))
          };
        }
        return { allowed: true, retryAfterSeconds: 0 };
      }
      recordFailure(key, now = Date.now()) {
        const rec = this.records.get(key);
        if (!rec || now - rec.lastAttemptAt > 15 * 6e4) {
          this.records.set(key, { failures: 1, lockedUntil: 0, lastAttemptAt: now });
          return;
        }
        const failures = rec.failures + 1;
        let lockedUntil = 0;
        if (failures >= this.maxFailuresBeforeLock) {
          const exponent = Math.min(4, failures - this.maxFailuresBeforeLock);
          lockedUntil = now + this.baseLockMs * Math.pow(2, exponent);
        }
        this.records.set(key, { failures, lockedUntil, lastAttemptAt: now });
      }
      recordSuccess(key) {
        this.records.delete(key);
      }
    };
    loginGuard = new LoginBruteForceGuard(5, 6e4);
  }
});

// server/connectors/parsers.ts
function defaultCurrencyForCountry(countryCode) {
  switch (String(countryCode || "RW").toUpperCase()) {
    case "KE":
      return "KES";
    case "UG":
      return "UGX";
    case "TZ":
      return "TZS";
    case "BI":
      return "BIF";
    case "CD":
      return "CDF";
    default:
      return "RWF";
  }
}
function normalizeCurrency(raw, fallback) {
  const val = String(raw ?? "").trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(val)) {
    return val;
  }
  const match = val.match(/\b(RWF|USD|KES|UGX|TZS|BIF|CDF|EUR|GBP)\b/);
  if (match) {
    return match[1];
  }
  return fallback;
}
function parseNumericPrice(raw) {
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : 0;
  const cleaned = String(raw ?? "").replace(/[^\d.,-]/g, "").replace(/,(?=\d{3}(\D|$))/g, "").replace(/,/g, ".");
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}
function normalizeAvailability(raw) {
  const val = String(raw ?? "").toLowerCase();
  if (val.includes("outofstock") || val.includes("out_of_stock") || val.includes("out of stock") || val.includes("discontinued") || val === "false" || val === "0") {
    return "out_of_stock";
  }
  if (val.includes("limited") || val.includes("low") || val.includes("preorder") || val.includes("backorder")) {
    return "low_stock";
  }
  return "in_stock";
}
function normalizeCondition(raw) {
  const val = String(raw ?? "").toLowerCase();
  if (val.includes("refurb") || val.includes("renewed")) return "refurbished";
  if (val.includes("used") || val.includes("pre-owned") || val.includes("second")) return "used";
  return "new";
}
function stripHtml(raw) {
  return raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim().slice(0, 500);
}
function decodeXmlEntities(raw) {
  return raw.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_m, dec) => {
    const cp = Number(dec);
    return Number.isFinite(cp) && cp > 0 && cp <= 1114111 ? String.fromCodePoint(cp) : "";
  }).trim();
}
function extractXmlTagValue(block, tagNames) {
  for (const tag of tagNames) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const regex = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, "i");
    const match = block.match(regex);
    if (match && match[1] !== void 0) {
      const val = decodeXmlEntities(match[1].trim());
      if (val) return val;
    }
  }
  return "";
}
function extractXmlAtomLink(block) {
  const match = block.match(/<link[^>]*\bhref=["']([^"']+)["'][^>]*\/?>/i);
  return match?.[1] ? decodeXmlEntities(match[1]) : "";
}
function sanitizeOptionalImageUrl(raw) {
  const candidate = typeof raw === "string" ? raw.trim() : "";
  if (!candidate) return void 0;
  const check = validateSafeExternalUrl(candidate, { allowLocalhost: false });
  return check.valid ? candidate : void 0;
}
function getNestedField(obj, pathExpr) {
  if (!obj || typeof obj !== "object" || !pathExpr) return void 0;
  const parts = pathExpr.split(".").filter(Boolean);
  let cur = obj;
  for (const part of parts) {
    if (cur && typeof cur === "object" && part in cur) {
      cur = cur[part];
    } else {
      return void 0;
    }
  }
  return cur;
}
function resolveConnectorAdapter(format, contentType) {
  const exact = CONNECTOR_ADAPTERS.find((a) => a.supportedFormats.includes(format));
  if (exact) return exact;
  const byContent = CONNECTOR_ADAPTERS.find((a) => a.supports(format, contentType.toLowerCase()));
  return byContent ?? jsonApiFeedAdapter;
}
function extractItemsWithAdapter(connector, bodyText, contentType) {
  const format = connector.extractionConfig?.format ?? "json_feed";
  const ct = (contentType || "").toLowerCase();
  let adapter;
  if (format === "merchant_feed") {
    adapter = merchantFeedAdapter;
  } else if (format === "xml_feed" || ct.includes("xml")) {
    adapter = xmlFeedAdapter;
  } else if (format === "csv_url" || ct.includes("text/csv")) {
    adapter = csvFeedAdapter;
  } else if (format === "shopify_json") {
    adapter = shopifyAdapter;
  } else if (format === "woocommerce_store") {
    adapter = woocommerceAdapter;
  } else if (format === "json_ld" || ct.includes("text/html")) {
    adapter = jsonLdAdapter;
  } else {
    adapter = resolveConnectorAdapter(format, ct);
  }
  return {
    adapter,
    items: adapter.parse(connector, bodyText, ct)
  };
}
var MAX_XML_INPUT_BYTES, xmlFeedAdapter, csvFeedAdapter, shopifyAdapter, woocommerceAdapter, jsonLdAdapter, jsonApiFeedAdapter, merchantFeedAdapter, CONNECTOR_ADAPTERS;
var init_parsers = __esm({
  "server/connectors/parsers.ts"() {
    init_domain();
    MAX_XML_INPUT_BYTES = 5 * 1024 * 1024;
    xmlFeedAdapter = {
      id: "xml_feed",
      label: "XML Product Feed (Google Shopping / RSS / Merchant XML)",
      supportedFormats: ["xml_feed"],
      supports(format, contentType) {
        return format === "xml_feed" || contentType.includes("xml");
      },
      parse(connector, bodyText) {
        if (!bodyText || bodyText.length > MAX_XML_INPUT_BYTES) {
          return [];
        }
        const sanitized = bodyText.replace(/<!DOCTYPE[\s\S]*?>/gi, "").replace(/<!ENTITY[\s\S]*?>/gi, "");
        const defaultCurrency = defaultCurrencyForCountry(connector.countryCode);
        const blocks = [];
        for (const tag of ["item", "entry", "product", "offer"]) {
          const regex = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "gi");
          let match;
          while ((match = regex.exec(sanitized)) !== null) {
            blocks.push(match[1]);
            if (blocks.length >= connector.maxProductsPerScan * 2) break;
          }
          if (blocks.length > 0) break;
        }
        const items = [];
        for (let idx = 0; idx < blocks.length && items.length < connector.maxProductsPerScan; idx += 1) {
          const block = blocks[idx];
          const title = stripHtml(extractXmlTagValue(block, ["g:title", "title", "name", "product_name"]));
          const rawPrice = extractXmlTagValue(block, ["g:sale_price", "g:price", "sale_price", "price", "amount"]);
          const price = parseNumericPrice(rawPrice);
          const rawCurrency = extractXmlTagValue(block, ["g:currency", "currency", "currency_code", "price_currency"]) || rawPrice;
          const productUrl = extractXmlTagValue(block, ["g:link", "link", "url", "product_url", "permalink"]) || extractXmlAtomLink(block);
          if (!title || !Number.isFinite(price) || price <= 0 || !productUrl) continue;
          const externalId = extractXmlTagValue(block, ["g:id", "id", "sku", "product_id", "guid"]) || `xml-${idx + 1}`;
          const brand = extractXmlTagValue(block, ["g:brand", "brand", "manufacturer"]) || title.split(" ")[0] || "Generic";
          const categoryRaw = extractXmlTagValue(block, ["g:product_type", "g:google_product_category", "category", "category_slug"]) || "electronics";
          const categorySlug = categoryRaw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "electronics";
          const description = stripHtml(
            extractXmlTagValue(block, ["g:description", "description", "summary"]) || `${title} via ${connector.name}`
          );
          const imageUrl = sanitizeOptionalImageUrl(
            extractXmlTagValue(block, ["g:image_link", "image_link", "image_url", "image"])
          );
          const sellerName = extractXmlTagValue(block, ["g:seller", "seller", "merchant", "store"]) || connector.name;
          const sellerLocation = extractXmlTagValue(block, ["g:location", "location", "city"]) || `${connector.countryCode} Authorized Feed`;
          const condition = normalizeCondition(extractXmlTagValue(block, ["g:condition", "condition"]));
          const availability = normalizeAvailability(
            extractXmlTagValue(block, ["g:availability", "availability", "stock_status", "in_stock"])
          );
          items.push({
            externalId,
            title,
            brand,
            categorySlug,
            description,
            price,
            currency: normalizeCurrency(rawCurrency, defaultCurrency),
            sellerName,
            sellerLocation,
            countryCode: connector.countryCode,
            productUrl,
            imageUrl,
            condition,
            availability
          });
        }
        return items;
      }
    };
    csvFeedAdapter = {
      id: "csv_url",
      label: "CSV Product Import Feed",
      supportedFormats: ["csv_url"],
      supports(format, contentType) {
        return format === "csv_url" || contentType.includes("text/csv");
      },
      parse(connector, bodyText) {
        const parsed = parseCsvListings(bodyText);
        return parsed.rows.slice(0, connector.maxProductsPerScan).map((row, idx) => ({
          externalId: `csv-${idx}-${row.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 24)}`,
          title: row.title,
          brand: row.brand,
          categorySlug: row.categorySlug,
          description: row.description,
          price: row.price,
          currency: row.currencyCode,
          sellerName: connector.name,
          sellerLocation: `${connector.countryCode} Verified Feed`,
          countryCode: connector.countryCode,
          productUrl: row.productUrl,
          condition: row.condition,
          availability: row.stockQuantity > 0 ? row.stockQuantity <= 3 ? "low_stock" : "in_stock" : "out_of_stock"
        }));
      }
    };
    shopifyAdapter = {
      id: "shopify_json",
      label: "Shopify Storefront Integration (/products.json)",
      supportedFormats: ["shopify_json"],
      supports(format) {
        return format === "shopify_json";
      },
      parse(connector, bodyText) {
        let parsedJson;
        try {
          parsedJson = JSON.parse(bodyText);
        } catch {
          return [];
        }
        const defaultCurrency = defaultCurrencyForCountry(connector.countryCode);
        const products = Array.isArray(parsedJson?.products) ? parsedJson.products : [];
        return products.map((p) => {
          const variants = Array.isArray(p.variants) ? p.variants : [];
          const firstVar = variants[0] ?? {};
          const price = parseNumericPrice(firstVar.price ?? 0);
          const title = String(p.title ?? "").trim();
          if (!title || !Number.isFinite(price) || price <= 0) return null;
          const images = Array.isArray(p.images) ? p.images : [];
          const handle = String(p.handle ?? p.id ?? "");
          const base = connector.baseUrl.replace(/\/+$/, "");
          return {
            externalId: String(p.id ?? handle),
            title,
            brand: String(p.vendor ?? title.split(" ")[0] ?? "Generic"),
            categorySlug: String(p.product_type ?? "electronics").toLowerCase().replace(/[^a-z0-9]+/g, "-") || "electronics",
            description: stripHtml(String(p.body_html ?? title)),
            price,
            currency: normalizeCurrency(firstVar.price_currency ?? p.currency, defaultCurrency),
            sellerName: String(p.vendor ?? connector.name),
            sellerLocation: `${connector.countryCode} Shopify Store`,
            countryCode: connector.countryCode,
            productUrl: handle ? `${base}/products/${handle}` : connector.baseUrl,
            imageUrl: sanitizeOptionalImageUrl(images[0]?.src),
            condition: "new",
            availability: firstVar.available === false ? "out_of_stock" : "in_stock"
          };
        }).filter((x) => Boolean(x)).slice(0, connector.maxProductsPerScan);
      }
    };
    woocommerceAdapter = {
      id: "woocommerce_store",
      label: "WooCommerce Store API Integration",
      supportedFormats: ["woocommerce_store"],
      supports(format) {
        return format === "woocommerce_store";
      },
      parse(connector, bodyText) {
        let parsedJson;
        try {
          parsedJson = JSON.parse(bodyText);
        } catch {
          return [];
        }
        const defaultCurrency = defaultCurrencyForCountry(connector.countryCode);
        const products = Array.isArray(parsedJson) ? parsedJson : [];
        return products.map((p) => {
          const prices = p.prices ?? {};
          const minorUnit = Number(prices.currency_minor_unit ?? 0);
          const rawPrice = parseNumericPrice(prices.price ?? p.price ?? 0);
          const price = minorUnit > 0 ? rawPrice / Math.pow(10, minorUnit) : rawPrice;
          const title = stripHtml(String(p.name ?? ""));
          if (!title || !Number.isFinite(price) || price <= 0) return null;
          const images = Array.isArray(p.images) ? p.images : [];
          const categories = Array.isArray(p.categories) ? p.categories : [];
          return {
            externalId: String(p.id ?? p.sku ?? title),
            title,
            brand: String(p.brand ?? title.split(" ")[0] ?? "Generic"),
            categorySlug: String(categories[0]?.slug ?? "electronics"),
            description: stripHtml(String(p.short_description ?? p.description ?? title)),
            price,
            currency: normalizeCurrency(prices.currency_code, defaultCurrency),
            sellerName: connector.name,
            sellerLocation: `${connector.countryCode} WooCommerce Store`,
            countryCode: connector.countryCode,
            productUrl: String(p.permalink ?? connector.baseUrl),
            imageUrl: sanitizeOptionalImageUrl(images[0]?.src),
            condition: "new",
            availability: p.is_in_stock === false ? "out_of_stock" : "in_stock"
          };
        }).filter((x) => Boolean(x)).slice(0, connector.maxProductsPerScan);
      }
    };
    jsonLdAdapter = {
      id: "json_ld",
      label: "Authorized Schema.org JSON-LD",
      supportedFormats: ["json_ld"],
      supports(format, contentType) {
        return format === "json_ld" || contentType.includes("text/html");
      },
      parse(connector, bodyText) {
        const defaultCurrency = defaultCurrencyForCountry(connector.countryCode);
        const ldBlocks = [
          ...bodyText.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)
        ];
        const items = [];
        const visitNode = (node) => {
          if (!node || typeof node !== "object") return;
          if (Array.isArray(node)) {
            node.forEach(visitNode);
            return;
          }
          const rec = node;
          if (Array.isArray(rec["@graph"])) {
            rec["@graph"].forEach(visitNode);
          }
          const nodeType = rec["@type"];
          const isProduct = nodeType === "Product" || Array.isArray(nodeType) && nodeType.includes("Product");
          if (!isProduct) return;
          const title = String(rec.name ?? "").trim();
          const offersRaw = Array.isArray(rec.offers) ? rec.offers[0] : rec.offers;
          const offer = offersRaw && typeof offersRaw === "object" ? offersRaw : {};
          const price = parseNumericPrice(offer.price ?? rec.price ?? 0);
          const productUrl = String(offer.url ?? rec.url ?? connector.endpointUrl).trim();
          if (!title || !Number.isFinite(price) || price <= 0) return;
          const brandObj = rec.brand;
          const brand = typeof brandObj === "string" ? brandObj : String(brandObj?.name ?? title.split(" ")[0] ?? "Generic");
          const imageVal = Array.isArray(rec.image) ? rec.image[0] : rec.image;
          const sellerObj = offer.seller;
          items.push({
            externalId: String(rec.sku ?? rec.productID ?? `${title.slice(0, 24)}-${price}`),
            title,
            brand,
            categorySlug: "electronics",
            description: stripHtml(String(rec.description ?? title)),
            price,
            currency: normalizeCurrency(offer.priceCurrency, defaultCurrency),
            sellerName: String(sellerObj?.name ?? connector.name),
            sellerLocation: `${connector.countryCode} Store`,
            countryCode: connector.countryCode,
            productUrl,
            imageUrl: sanitizeOptionalImageUrl(imageVal),
            condition: normalizeCondition(offer.itemCondition),
            availability: normalizeAvailability(offer.availability)
          });
        };
        for (const match of ldBlocks) {
          try {
            visitNode(JSON.parse(match[1]));
          } catch {
          }
        }
        return items.slice(0, connector.maxProductsPerScan);
      }
    };
    jsonApiFeedAdapter = {
      id: "json_feed",
      label: "Official REST API / Authorized JSON Feed",
      supportedFormats: ["official_api_json", "json_feed"],
      supports(format, contentType) {
        return format === "official_api_json" || format === "json_feed" || contentType.includes("application/json");
      },
      parse(connector, bodyText) {
        let parsedJson;
        try {
          parsedJson = JSON.parse(bodyText);
        } catch {
          return [];
        }
        const defaultCurrency = defaultCurrencyForCountry(connector.countryCode);
        const cfg = connector.extractionConfig ?? { format: "json_feed" };
        const rawList = cfg.itemsPath ? getNestedField(parsedJson, cfg.itemsPath) : Array.isArray(parsedJson) ? parsedJson : parsedJson?.items ?? parsedJson?.products ?? parsedJson?.data ?? parsedJson?.results;
        if (!Array.isArray(rawList)) return [];
        return rawList.map((entry, idx) => {
          if (!entry || typeof entry !== "object") return null;
          const rec = entry;
          const title = String(getNestedField(rec, cfg.titleField) ?? rec.title ?? rec.name ?? "").trim();
          const price = parseNumericPrice(
            getNestedField(rec, cfg.priceField) ?? rec.price ?? rec.currentPrice ?? rec.amount ?? 0
          );
          const productUrl = String(
            getNestedField(rec, cfg.urlField) ?? rec.productUrl ?? rec.url ?? rec.permalink ?? rec.link ?? ""
          ).trim();
          if (!title || !Number.isFinite(price) || price <= 0 || !productUrl) return null;
          return {
            externalId: String(
              getNestedField(rec, cfg.idField) ?? rec.externalId ?? rec.id ?? rec.sku ?? `item-${idx}`
            ),
            title,
            brand: String(getNestedField(rec, cfg.brandField) ?? rec.brand ?? title.split(" ")[0] ?? "Generic"),
            categorySlug: String(
              getNestedField(rec, cfg.categoryField) ?? rec.categorySlug ?? rec.category ?? "electronics"
            ),
            description: stripHtml(
              String(
                getNestedField(rec, cfg.descriptionField) ?? rec.description ?? `${title} from ${connector.name}`
              )
            ),
            price,
            currency: normalizeCurrency(
              getNestedField(rec, cfg.currencyField) ?? rec.currency ?? rec.currencyCode,
              defaultCurrency
            ),
            sellerName: String(getNestedField(rec, cfg.sellerField) ?? rec.sellerName ?? connector.name),
            sellerLocation: String(rec.sellerLocation ?? `${connector.countryCode} Store`),
            countryCode: connector.countryCode,
            productUrl,
            imageUrl: sanitizeOptionalImageUrl(getNestedField(rec, cfg.imageField) ?? rec.imageUrl ?? rec.image),
            condition: normalizeCondition(getNestedField(rec, cfg.conditionField) ?? rec.condition),
            availability: normalizeAvailability(getNestedField(rec, cfg.availabilityField) ?? rec.availability)
          };
        }).filter((x) => Boolean(x)).slice(0, connector.maxProductsPerScan);
      }
    };
    merchantFeedAdapter = {
      id: "merchant_feed",
      label: "Merchant-Submitted Product Feed (Auto JSON / XML / CSV)",
      supportedFormats: ["merchant_feed"],
      supports(format) {
        return format === "merchant_feed";
      },
      parse(connector, bodyText, contentType) {
        const trimmed = bodyText.trim();
        if (!trimmed) return [];
        if (contentType.includes("xml") || trimmed.startsWith("<?xml") || trimmed.startsWith("<rss") || trimmed.startsWith("<feed") || trimmed.startsWith("<products")) {
          return xmlFeedAdapter.parse(connector, bodyText, "application/xml");
        }
        if (contentType.includes("json") || trimmed.startsWith("{") || trimmed.startsWith("[")) {
          return jsonApiFeedAdapter.parse(connector, bodyText, "application/json");
        }
        return csvFeedAdapter.parse(connector, bodyText, "text/csv");
      }
    };
    CONNECTOR_ADAPTERS = [
      merchantFeedAdapter,
      xmlFeedAdapter,
      csvFeedAdapter,
      shopifyAdapter,
      woocommerceAdapter,
      jsonLdAdapter,
      jsonApiFeedAdapter
    ];
  }
});

// server/connectors/test-fixtures.ts
var init_test_fixtures = __esm({
  "server/connectors/test-fixtures.ts"() {
    init_parsers();
  }
});

// server/scanner.ts
function validateConnectorAuthEnvName(envVarName) {
  if (!envVarName || !envVarName.trim()) {
    return { valid: true };
  }
  const clean = envVarName.trim();
  if (!/^[A-Z][A-Z0-9_]{2,64}$/.test(clean)) {
    return {
      valid: false,
      reason: "Auth environment variable name must be uppercase letters, numbers, and underscores (3-65 chars)."
    };
  }
  if (BLOCKED_ENV_NAMES.has(clean)) {
    return {
      valid: false,
      reason: `Environment variable "${clean}" is reserved and cannot be referenced by a marketplace connector.`
    };
  }
  return { valid: true };
}
function computeBackoffMs(attemptCount, baseMs = 15e3, maxMs = 30 * 6e4) {
  const exponent = Math.max(0, attemptCount - 1);
  return Math.min(maxMs, baseMs * Math.pow(2, exponent));
}
function getDemoRwandaPartnerFeed() {
  return [
    {
      externalId: "rw-feed-s24-256",
      title: "Samsung Galaxy S24 Ultra 256GB Authorized Feed",
      brand: "Samsung",
      categorySlug: "smartphones",
      description: "DEMO partner feed item \u2014 Official Rwanda distributor stock, 256GB, 12GB RAM, 5G.",
      price: 1565e3,
      currency: "RWF",
      sellerName: "DEMO: Kigali Authorized Tech Feed",
      sellerLocation: "Kigali, Gasabo",
      countryCode: "RW",
      productUrl: "https://feeds.rwandamarkethub.rw/items/s24-ultra-256",
      condition: "new",
      availability: "in_stock"
    },
    {
      externalId: "rw-feed-tv-qled55",
      title: "Samsung 55-Inch QLED 4K Smart TV Q60D",
      brand: "Samsung",
      categorySlug: "home-appliances",
      description: "DEMO partner feed item \u2014 55-inch 4K Quantum Dot QLED television with Tizen OS and dual-voltage power supply.",
      price: 89e4,
      currency: "RWF",
      sellerName: "DEMO: Kigali Authorized Tech Feed",
      sellerLocation: "Kigali, Kicukiro",
      countryCode: "RW",
      productUrl: "https://feeds.rwandamarkethub.rw/items/samsung-q60d-55",
      condition: "new",
      availability: "in_stock"
    }
  ];
}
function makeLog(scanJobId, level, message) {
  return {
    id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    scanJobId,
    level,
    message,
    createdAt: (/* @__PURE__ */ new Date()).toISOString()
  };
}
async function enforceRateLimit(connector) {
  const rpm = Math.max(1, connector.maxRequestsPerMinute || 10);
  const minIntervalMs = Math.ceil(6e4 / rpm);
  const prev = lastRequestByConnector.get(connector.id) ?? 0;
  const elapsed = Date.now() - prev;
  if (elapsed < minIntervalMs && elapsed >= 0) {
    const waitMs = Math.min(2e3, minIntervalMs - elapsed);
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  }
  lastRequestByConnector.set(connector.id, Date.now());
}
async function checkRobotsTxt(baseUrl, userAgent) {
  const urlCheck = await resolveAndValidateExternalUrl(baseUrl, { allowLocalhost: false });
  if (!urlCheck.valid || !urlCheck.parsed) {
    return { allowed: false, reason: urlCheck.reason ?? "Blocked URL" };
  }
  try {
    const robotsUrl = `${urlCheck.parsed.origin}/robots.txt`;
    const resp = await safeFetchExternal(
      robotsUrl,
      { headers: { "User-Agent": userAgent }, timeoutMs: 4500 },
      { allowLocalhost: false, maxRedirects: 2 }
    );
    if (resp.status === 404) {
      return { allowed: true, reason: "No robots.txt found (404); proceeding politely within rate limits." };
    }
    if (!resp.ok) {
      return { allowed: false, reason: `robots.txt returned HTTP ${resp.status}.` };
    }
    const text = await resp.text();
    const lines = text.split(/\r?\n/).map((l) => l.trim());
    let inGlobalAgent = false;
    for (const line of lines) {
      const clean = line.replace(/#.*$/, "").trim();
      if (!clean) continue;
      if (clean.toLowerCase().startsWith("user-agent:")) {
        const agent = clean.slice("user-agent:".length).trim();
        inGlobalAgent = agent === "*";
      } else if (inGlobalAgent && clean.toLowerCase() === "disallow: /") {
        return { allowed: false, reason: "robots.txt disallows automated crawling (Disallow: /)." };
      }
    }
    return { allowed: true, reason: "robots.txt permits public indexing." };
  } catch (err) {
    return {
      allowed: false,
      reason: `Unable to reach robots.txt (${err instanceof Error ? err.message : "network error"}).`
    };
  }
}
function buildConnectorAuth(connector) {
  const auth = connector.authConfig ?? { type: "none" };
  const headers = {};
  let targetUrl = connector.endpointUrl;
  if (auth.type === "none") {
    return { url: targetUrl, headers };
  }
  const envCheck = validateConnectorAuthEnvName(auth.envVarName);
  if (!envCheck.valid || !auth.envVarName) {
    throw new Error(envCheck.reason ?? "Connector authentication requires a valid environment variable name.");
  }
  const secret = process.env[auth.envVarName]?.trim();
  if (!secret) {
    throw new Error(`Configured credential "${auth.envVarName}" is not set in server environment variables.`);
  }
  if (auth.type === "bearer_env") {
    headers["Authorization"] = `Bearer ${secret}`;
  } else if (auth.type === "header_env") {
    const headerName = (auth.headerName || "X-API-Key").replace(/[\r\n]/g, "").trim();
    headers[headerName] = secret;
  } else if (auth.type === "basic_env") {
    headers["Authorization"] = `Basic ${Buffer.from(secret, "utf8").toString("base64")}`;
  } else if (auth.type === "query_env") {
    const parsed = new URL(targetUrl);
    parsed.searchParams.set(auth.queryParamName || "api_key", secret);
    targetUrl = parsed.toString();
  }
  return { url: targetUrl, headers };
}
async function processScanJob(jobId) {
  const repo = getRepository();
  const job = await repo.claimQueuedScanJob(jobId);
  if (!job) {
    const existing = await repo.getScanJob(jobId);
    if (!existing) throw new Error("Scan job not found.");
    return existing;
  }
  const connector = await repo.getConnector(job.connectorId);
  if (!connector) {
    job.status = "failed";
    job.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    job.logs.push(makeLog(job.id, "error", "Connector configuration no longer exists."));
    return repo.saveScanJobOutcome({
      job,
      connectorStatus: "error",
      connectorStatusNote: "Connector missing.",
      lastError: "Connector missing.",
      lastSuccessAt: null,
      consecutiveFailures: 1
    });
  }
  const userAgent = process.env.SCANNER_USER_AGENT || "RwandaMarketHubBot/2.0";
  const backoffBaseMs = Math.max(5e3, (connector.retryBackoffSeconds ?? 15) * 1e3);
  let connectorStatus = connector.status;
  let connectorStatusNote = connector.statusNote;
  let lastError = null;
  let lastSuccessAt = connector.lastSuccessAt;
  let consecutiveFailures = connector.consecutiveFailures;
  const isCancelled = async () => {
    const latest = await repo.getScanJob(job.id);
    return Boolean(latest?.cancelRequested);
  };
  try {
    if (await isCancelled()) {
      job.status = "cancelled";
      job.cancelRequested = true;
      job.logs.push(makeLog(job.id, "warn", "Scan job cancelled before execution started."));
    } else if (connector.slug === "rwanda-partner-feed") {
      job.logs.push(makeLog(job.id, "info", "Connecting to DEMO authorized Rwanda Partner JSON feed..."));
      const items = getDemoRwandaPartnerFeed();
      const summary = await repo.applyScannedListingsBatch({ connector, job, items });
      job.productsDiscovered = summary.productsDiscovered;
      job.productsUpdated = summary.productsUpdated;
      job.priceChangesDetected = summary.priceChangesDetected;
      job.stockChangesDetected = summary.stockChangesDetected;
      job.duplicatesSkipped = summary.duplicatesSkipped;
      job.unavailableMarked = summary.unavailableMarked;
      job.logs.push(...summary.logs);
      job.status = "completed";
      connectorStatus = "active";
      connectorStatusNote = "DEMO authorized local Rwanda Partner JSON feed healthy.";
      lastSuccessAt = (/* @__PURE__ */ new Date()).toISOString();
      consecutiveFailures = 0;
      job.logs.push(
        makeLog(
          job.id,
          "info",
          `Scan completed: ${job.productsDiscovered} new, ${job.productsUpdated} updated, ${job.priceChangesDetected} price changes, ${job.stockChangesDetected} stock changes, ${job.duplicatesSkipped} duplicates skipped.`
        )
      );
    } else if (connector.accessMode === "vendor_portal") {
      const boot = await repo.getBootstrapData();
      const vendorCount = boot.listings.filter((l) => {
        const isPortal = l.marketplaceId === "mkt-vendor-portal" || l.marketplaceId === connector.id;
        if (connector.id === "con-vendor-portal") return isPortal;
        return isPortal && (l.sellerCountryCode === connector.countryCode || l.countryCode === connector.countryCode);
      }).length;
      job.productsUpdated = vendorCount;
      job.status = "completed";
      connectorStatus = "active";
      connectorStatusNote = `Direct merchant portal & CSV infrastructure healthy (${vendorCount} active listing(s) in ${connector.countryCode}).`;
      lastSuccessAt = (/* @__PURE__ */ new Date()).toISOString();
      consecutiveFailures = 0;
      job.logs.push(
        makeLog(job.id, "info", `Verified ${vendorCount} active direct-merchant & CSV portal listing(s) for ${connector.countryCode}.`)
      );
    } else if (connector.compliance?.authorizationStatus === "restricted" || connector.compliance?.authorizationStatus === "awaiting_authorization") {
      job.status = "unavailable";
      connectorStatus = "unavailable";
      lastError = connector.compliance?.recommendedIntegrationPath || "Source is restricted or awaiting written partner authorization.";
      job.logs.push(
        makeLog(
          job.id,
          "warn",
          `Compliance gate halted sync for "${connector.name}" (${connector.compliance?.authorizationStatus}): ${lastError}`
        )
      );
    } else if (!connector.endpointUrl) {
      job.status = "unavailable";
      connectorStatus = "unavailable";
      lastError = "No authorized API/feed endpoint URL configured.";
      job.logs.push(
        makeLog(
          job.id,
          "warn",
          `Connector "${connector.name}" has no authorized API/feed URL configured. Respecting access restrictions and marking source unavailable.`
        )
      );
    } else {
      const urlCheck = validateSafeExternalUrl(connector.endpointUrl, { allowLocalhost: false });
      if (!urlCheck.valid) {
        job.status = "failed";
        connectorStatus = "error";
        lastError = `Blocked endpoint URL: ${urlCheck.reason}`;
        consecutiveFailures += 1;
        job.logs.push(makeLog(job.id, "error", lastError));
      } else {
        await enforceRateLimit(connector);
        const robots = await checkRobotsTxt(connector.endpointUrl, userAgent);
        job.logs.push(makeLog(job.id, robots.allowed ? "info" : "warn", robots.reason));
        if (!robots.allowed) {
          job.status = "unavailable";
          connectorStatus = "unavailable";
          lastError = robots.reason;
        } else {
          const auth = buildConnectorAuth(connector);
          const controller = new AbortController();
          const timeoutTimer = setTimeout(() => controller.abort(), job.timeoutMs);
          try {
            const resp = await safeFetchExternal(
              auth.url,
              {
                headers: {
                  "User-Agent": userAgent,
                  Accept: "application/json, application/xml, text/xml, text/csv, text/html",
                  ...auth.headers
                },
                signal: controller.signal,
                timeoutMs: job.timeoutMs
              },
              { allowLocalhost: false, maxRedirects: 3 }
            );
            if (await isCancelled()) {
              job.status = "cancelled";
              job.cancelRequested = true;
              job.logs.push(makeLog(job.id, "warn", "Scan job cancelled by administrator during fetch."));
            } else if (!resp.ok) {
              const transient = resp.status >= 500 || resp.status === 429;
              if (transient && connector.autoRetry && job.attemptCount < job.maxAttempts) {
                const delayMs = computeBackoffMs(job.attemptCount, backoffBaseMs);
                job.status = "queued";
                job.nextRetryAt = new Date(Date.now() + delayMs).toISOString();
                lastError = `Transient HTTP ${resp.status}; scheduled retry #${job.attemptCount + 1} in ${Math.round(delayMs / 1e3)}s.`;
                consecutiveFailures += 1;
                job.logs.push(makeLog(job.id, "warn", lastError));
              } else {
                job.status = "unavailable";
                connectorStatus = "unavailable";
                lastError = `Endpoint returned HTTP ${resp.status}; marked source unavailable without bypassing.`;
                consecutiveFailures += 1;
                job.logs.push(makeLog(job.id, "warn", lastError));
              }
            } else {
              const contentType = resp.headers.get("content-type") || "text/plain";
              const bodyText = await resp.text();
              const { adapter, items } = extractItemsWithAdapter(connector, bodyText, contentType);
              const validItems = items.filter((item) => {
                const check = validateSafeExternalUrl(item.productUrl, { allowLocalhost: false });
                if (!check.valid) {
                  job.logs.push(makeLog(job.id, "warn", `Skipped item "${item.title}": ${check.reason}`));
                  return false;
                }
                return true;
              });
              if (await isCancelled()) {
                job.status = "cancelled";
                job.cancelRequested = true;
                job.logs.push(makeLog(job.id, "warn", "Scan job cancelled prior to catalog commit."));
              } else {
                const summary = await repo.applyScannedListingsBatch({ connector, job, items: validItems });
                job.productsDiscovered = summary.productsDiscovered;
                job.productsUpdated = summary.productsUpdated;
                job.priceChangesDetected = summary.priceChangesDetected;
                job.stockChangesDetected = summary.stockChangesDetected;
                job.duplicatesSkipped = summary.duplicatesSkipped;
                job.unavailableMarked = summary.unavailableMarked;
                job.logs.push(...summary.logs);
                job.status = "completed";
                connectorStatus = validItems.length > 0 ? "active" : "unavailable";
                connectorStatusNote = validItems.length > 0 ? `Active (${adapter.label}) synced ${validItems.length} products.` : `Reachable endpoint returned zero valid product items (${adapter.label}).`;
                lastSuccessAt = (/* @__PURE__ */ new Date()).toISOString();
                lastError = null;
                consecutiveFailures = 0;
                job.logs.push(
                  makeLog(
                    job.id,
                    "info",
                    `Parsed ${validItems.length} items via ${adapter.label} (${job.productsDiscovered} new, ${job.productsUpdated} updated, ${job.priceChangesDetected} price changes, ${job.stockChangesDetected} stock changes).`
                  )
                );
              }
            }
          } finally {
            clearTimeout(timeoutTimer);
          }
        }
      }
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Unknown scanner execution error";
    consecutiveFailures += 1;
    lastError = msg;
    if (connector.autoRetry && job.attemptCount < job.maxAttempts && !msg.includes("SSRF check blocked")) {
      const delayMs = computeBackoffMs(job.attemptCount, backoffBaseMs);
      job.status = "queued";
      job.nextRetryAt = new Date(Date.now() + delayMs).toISOString();
      job.logs.push(makeLog(job.id, "warn", `${msg} \u2014 scheduled backoff retry in ${Math.round(delayMs / 1e3)}s.`));
    } else {
      job.status = "failed";
      connectorStatus = "error";
      job.logs.push(makeLog(job.id, "error", msg));
    }
  }
  if (job.status !== "queued") {
    job.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
    job.nextRetryAt = null;
  }
  return repo.saveScanJobOutcome({
    job,
    connectorStatus,
    connectorStatusNote,
    lastError,
    lastSuccessAt,
    consecutiveFailures
  });
}
var BLOCKED_ENV_NAMES, lastRequestByConnector;
var init_scanner = __esm({
  "server/scanner.ts"() {
    init_domain();
    init_parsers();
    init_test_fixtures();
    init_storage();
    BLOCKED_ENV_NAMES = /* @__PURE__ */ new Set([
      "SESSION_SECRET",
      "PGPASSWORD",
      "PGUSER",
      "PGHOST",
      "PGPORT",
      "PGDATABASE",
      "DATABASE_URL",
      "ADMIN_PASSCODE",
      "GEMINI_API_KEY",
      "APP_URL",
      "AWS_SECRET_ACCESS_KEY",
      "NODE_ENV",
      "PORT"
    ]);
    lastRequestByConnector = /* @__PURE__ */ new Map();
  }
});

// server/vendor-portal.ts
import path2 from "node:path";
function canonicalizeVerificationStatus(status) {
  const normalized = String(status ?? "pending").trim().toLowerCase();
  if (normalized === "approved" || normalized === "verified") return "verified";
  if (normalized === "rejected") return "rejected";
  if (normalized === "suspended") return "suspended";
  return "pending";
}
function canVendorPublishProducts(status) {
  const canonical = canonicalizeVerificationStatus(status);
  if (canonical === "suspended") {
    return {
      allowed: false,
      publishLiveImmediately: false,
      reason: "Your merchant account is suspended. Contact platform administration to restore publishing."
    };
  }
  if (canonical === "rejected") {
    return {
      allowed: false,
      publishLiveImmediately: false,
      reason: "Your merchant verification was rejected. Update your business profile and verification documents for review."
    };
  }
  if (canonical === "pending") {
    return {
      allowed: true,
      publishLiveImmediately: false,
      reason: "Merchant verification is pending; products are staged for approval once verified."
    };
  }
  return { allowed: true, publishLiveImmediately: true };
}
function resolveVendorCountryAndCurrency(countryCode, requestedCurrency, countries) {
  const upperCountry = String(countryCode || "RW").trim().toUpperCase();
  const country = countries.find((c) => c.code === upperCountry && c.isEnabled);
  if (!country) {
    throw new Error(`Country "${upperCountry}" is not currently enabled for merchant onboarding.`);
  }
  const supported = country.supportedCurrencies?.length ? country.supportedCurrencies : [country.defaultCurrency];
  const requested = requestedCurrency ? String(requestedCurrency).trim().toUpperCase() : void 0;
  if (requested && !supported.includes(requested)) {
    throw new Error(
      `Currency ${requested} is not enabled for ${country.name}. Supported currencies: ${supported.join(", ")}.`
    );
  }
  const assignedCurrency = requested ?? country.defaultCurrency;
  return {
    country,
    currency: assignedCurrency,
    assignedCurrency
  };
}
function sanitizeProductVariants(rawVariants, maxVariants = 25) {
  if (!Array.isArray(rawVariants)) return [];
  const results = [];
  for (let i = 0; i < Math.min(rawVariants.length, maxVariants); i++) {
    const v = rawVariants[i];
    if (!v || typeof v !== "object") continue;
    const label = String(v.label ?? "").trim().slice(0, 120);
    const sku = String(v.sku ?? `VAR-${i + 1}`).trim().slice(0, 64);
    const price = Number(v.price);
    const stockQuantity = Math.max(0, Math.round(Number(v.stockQuantity ?? 0)));
    if (!label || !Number.isFinite(price) || price <= 0) continue;
    const imageUrlRaw = v.imageUrl ? String(v.imageUrl).trim() : void 0;
    const safeImageUrl = imageUrlRaw && (imageUrlRaw.startsWith("/api/uploads/") || imageUrlRaw.startsWith("/src/assets/") || /^https?:\/\//i.test(imageUrlRaw)) ? imageUrlRaw : void 0;
    results.push({
      id: String(v.id ?? `var-${Date.now()}-${i}`),
      sku,
      label,
      color: v.color ? String(v.color).trim().slice(0, 48) : void 0,
      storage: v.storage ? String(v.storage).trim().slice(0, 32) : void 0,
      ram: v.ram ? String(v.ram).trim().slice(0, 32) : void 0,
      size: v.size ? String(v.size).trim().slice(0, 32) : void 0,
      weight: v.weight ? String(v.weight).trim().slice(0, 32) : void 0,
      packaging: v.packaging ? String(v.packaging).trim().slice(0, 48) : void 0,
      price,
      stockQuantity,
      imageUrl: safeImageUrl
    });
  }
  return results;
}
function normalizeMerchantIntegrationUrl(platform, rawUrl) {
  const trimmed = String(rawUrl ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (platform === "shopify" && !trimmed.endsWith("/products.json")) {
    return `${trimmed}/products.json`;
  }
  if (platform === "woocommerce" && !trimmed.includes("/wp-json/wc/")) {
    return `${trimmed}/wp-json/wc/store/v1/products`;
  }
  return trimmed;
}
function buildVendorAnalyticsReport(input) {
  const { vendor, allListings, plan, currencies } = input;
  const resolvedStoreId = input.store?.id ?? input.storeId ?? null;
  const allProducts = input.allProducts ?? input.products ?? [];
  const vendorListings = input.vendorListings ?? allListings.filter(
    (l) => l.sellerId === vendor.id || resolvedStoreId !== null && l.storeId === resolvedStoreId
  );
  const displayCurrency = vendor.defaultCurrency || input.store?.defaultCurrency || "RWF";
  const productById = new Map(allProducts.map((p) => [p.id, p]));
  const performanceItems = vendorListings.map((listing) => {
    const product = productById.get(listing.productId);
    const competing = allListings.filter(
      (l) => l.productId === listing.productId && l.isApproved && l.availability !== "out_of_stock" && l.availability !== "unavailable" && l.condition === listing.condition
    );
    const listingPriceConverted = convertCurrency(
      listing.currentPrice,
      listing.currencyCode,
      displayCurrency,
      currencies
    );
    const competingConverted = competing.map((l) => ({
      id: l.id,
      price: convertCurrency(l.currentPrice, l.currencyCode, displayCurrency, currencies)
    })).sort((a, b) => a.price - b.price);
    const rankIdx = competingConverted.findIndex((c) => c.id === listing.id);
    const priceRank = rankIdx >= 0 ? rankIdx + 1 : null;
    const marketCheapestPrice = competingConverted[0]?.price ?? null;
    const marketAveragePrice = competingConverted.length > 0 ? Math.round(
      competingConverted.reduce((sum, c) => sum + c.price, 0) / competingConverted.length
    ) : null;
    const priceDeltaVsCheapestPercent = marketCheapestPrice && marketCheapestPrice > 0 ? Number(
      ((listingPriceConverted - marketCheapestPrice) / marketCheapestPrice * 100).toFixed(
        1
      )
    ) : null;
    let pricePositionLabel = "sole_seller";
    if (competingConverted.length > 1) {
      if (priceRank === 1) pricePositionLabel = "cheapest";
      else if (marketAveragePrice !== null && listingPriceConverted <= marketAveragePrice * 1.03) {
        pricePositionLabel = "competitive";
      } else {
        pricePositionLabel = "above_average";
      }
    }
    const shareFactor = Math.max(1, competing.length);
    const views = product ? Math.max(1, Math.round(product.viewCount / shareFactor)) : 0;
    const searchAppearances = listing.searchAppearances !== void 0 && listing.searchAppearances > 0 ? listing.searchAppearances : product ? Math.max(1, Math.round(product.searchCount / shareFactor)) : 0;
    const customerClicks = listing.clickCount ?? 0;
    return {
      listingId: listing.id,
      productId: listing.productId,
      title: listing.rawTitle,
      productName: listing.rawTitle,
      currencyCode: listing.currencyCode,
      currentPrice: listing.currentPrice,
      stockQuantity: listing.stockQuantity,
      availability: listing.availability,
      variantCount: listing.variants?.length ?? 0,
      views,
      searchAppearances,
      customerClicks,
      competingOfferCount: competingConverted.length,
      totalCompetingOffers: competingConverted.length,
      priceRank,
      pricePositionLabel,
      marketCheapestPrice,
      marketAveragePrice,
      priceDeltaVsCheapestPercent,
      deltaVsCheapestPercent: priceDeltaVsCheapestPercent
    };
  });
  const maxListings = plan?.maxListings ?? 25;
  const inStockCount = vendorListings.filter((l) => l.availability === "in_stock").length;
  const lowStockCount = vendorListings.filter(
    (l) => l.availability === "low_stock" || l.stockQuantity !== null && l.stockQuantity > 0 && l.stockQuantity <= 5
  ).length;
  const outOfStockCount = vendorListings.filter(
    (l) => l.availability === "out_of_stock" || l.availability === "unavailable" || l.stockQuantity === 0
  ).length;
  const totalUnits = vendorListings.reduce((sum, l) => sum + (l.stockQuantity ?? 0), 0);
  const popularProducts = [...performanceItems].sort(
    (a, b) => b.customerClicks * 3 + b.views - (a.customerClicks * 3 + a.views)
  );
  const pricePositions = [...performanceItems].sort(
    (a, b) => (a.priceRank ?? 999) - (b.priceRank ?? 999)
  );
  const inventoryAlerts = performanceItems.filter(
    (i) => i.availability === "low_stock" || i.availability === "out_of_stock" || i.availability === "unavailable" || i.stockQuantity !== null && i.stockQuantity <= 5
  );
  const cheapestCount = performanceItems.filter((i) => i.priceRank === 1).length;
  const comparedProductsCount = performanceItems.filter((i) => i.competingOfferCount > 0).length;
  const listingVisibility = plan?.listingVisibility ?? "standard";
  return {
    vendorId: vendor.id,
    storeId: resolvedStoreId,
    countryCode: vendor.countryCode,
    currencyCode: displayCurrency,
    totals: {
      productViews: performanceItems.reduce((s, i) => s + i.views, 0),
      searchAppearances: performanceItems.reduce((s, i) => s + i.searchAppearances, 0),
      customerClicks: performanceItems.reduce((s, i) => s + i.customerClicks, 0),
      activeListings: vendorListings.length,
      maxListings,
      listingUtilizationPercent: maxListings > 0 ? Math.min(100, Math.round(vendorListings.length / maxListings * 100)) : 0,
      cheapestPositions: cheapestCount,
      inStockCount,
      lowStockCount,
      outOfStockCount
    },
    pricePositionSummary: {
      cheapestCount,
      comparedProductsCount
    },
    inventoryStatus: {
      inStock: inStockCount,
      lowStock: lowStockCount,
      outOfStock: outOfStockCount,
      totalUnits
    },
    planUsage: {
      planId: plan?.id ?? vendor.subscriptionPlanId,
      planName: plan?.name ?? "Free Trial",
      listingVisibility,
      activeListings: vendorListings.length,
      maxListings
    },
    popularProducts,
    pricePositions,
    inventoryAlerts
  };
}
var UPLOADS_DIR, MAX_UPLOAD_BYTES;
var init_vendor_portal = __esm({
  "server/vendor-portal.ts"() {
    init_domain();
    init_scanner();
    UPLOADS_DIR = path2.resolve(process.cwd(), "data", "uploads");
    MAX_UPLOAD_BYTES = 2 * 1024 * 1024;
  }
});

// server/repositories/dev-preview.ts
import fs2 from "node:fs";
import path3 from "node:path";
function isRunningInTestRunner() {
  return process.env.NODE_ENV === "test" || process.execArgv.some((arg) => arg.includes("--test")) || process.argv.some((arg) => arg.includes("--test") || /\.test\.(?:ts|tsx|js|mjs)$/.test(arg));
}
function buildDevPreviewDatabase() {
  const now = (/* @__PURE__ */ new Date()).toISOString();
  const d = (daysAgo) => new Date(Date.now() - daysAgo * 864e5).toISOString();
  const core = buildCoreReferenceData();
  const users = [];
  const vendors = [];
  const stores = [];
  const favorites = [];
  const priceAlerts = [];
  const notifications = [];
  const orders = [];
  if (areDemoAccountsEnabled()) {
    const demoCustomer = {
      id: "usr-customer-1",
      email: "customer@markethub.rw",
      passwordHash: hashPassword("CustomerDemo2026!"),
      fullName: "Aline Uwase",
      role: "customer",
      countryCode: "RW",
      preferredCurrency: "RWF",
      isActive: true,
      createdAt: d(30)
    };
    const demoVendorUser = {
      id: "usr-vendor-1",
      email: "vendor@kigalitech.rw",
      passwordHash: hashPassword("VendorDemo2026!"),
      fullName: "Jean-Paul Mugisha",
      role: "vendor",
      countryCode: "RW",
      preferredCurrency: "RWF",
      isActive: true,
      createdAt: d(25)
    };
    const demoVendorUser2 = {
      id: "usr-vendor-2",
      email: "hello@kivuroasters.rw",
      passwordHash: hashPassword("RoasterDemo2026!"),
      fullName: "Diane Mukamana",
      role: "vendor",
      countryCode: "RW",
      preferredCurrency: "RWF",
      isActive: true,
      createdAt: d(20)
    };
    const demoResearcher = {
      id: "usr-researcher-1",
      email: "analyst@markethub.rw",
      passwordHash: hashPassword("AnalystDemo2026!"),
      fullName: "Eric Nshimiyimana",
      role: "market_researcher",
      countryCode: "RW",
      preferredCurrency: "USD",
      isActive: true,
      createdAt: d(18)
    };
    users.push(demoCustomer, demoVendorUser, demoVendorUser2, demoResearcher);
    vendors.push(
      {
        id: "vnd-1",
        ownerUserId: demoVendorUser.id,
        businessName: "Kigali Heights Tech Ltd",
        registrationNumber: "RDB-10488291",
        taxId: "TIN-104882910",
        contactEmail: "vendor@kigalitech.rw",
        contactPhone: "+250 788 301 440",
        countryCode: "RW",
        defaultCurrency: "RWF",
        supportedCountries: ["RW", "BI", "CD"],
        crossBorderEnabled: true,
        city: "Kigali",
        businessAddress: "KG 7 Ave, Kigali Heights, 2nd Floor, Gasabo, Kigali",
        productCategoryIds: ["cat-smartphones", "cat-laptops", "cat-electronics"],
        verificationDocuments: [],
        verificationStatus: "verified",
        verifiedAt: d(24),
        verifiedByEmail: "admin@rwandamarkethub.rw",
        internalCheckoutEnabled: true,
        subscriptionPlanId: "plan-enterprise",
        subscriptionStatus: "active",
        createdAt: d(25)
      },
      {
        id: "vnd-2",
        ownerUserId: demoVendorUser2.id,
        businessName: "Kivu Specialty Roasters Co.",
        registrationNumber: "RDB-10934118",
        taxId: "TIN-109341182",
        contactEmail: "hello@kivuroasters.rw",
        contactPhone: "+250 788 519 204",
        countryCode: "RW",
        defaultCurrency: "RWF",
        supportedCountries: ["RW", "KE", "UG", "TZ", "BI", "CD"],
        crossBorderEnabled: true,
        city: "Rubavu",
        businessAddress: "Avenue de la Production, Gisenyi, Rubavu",
        productCategoryIds: ["cat-agro"],
        verificationDocuments: [],
        verificationStatus: "verified",
        verifiedAt: d(19),
        verifiedByEmail: "admin@rwandamarkethub.rw",
        internalCheckoutEnabled: true,
        subscriptionPlanId: "plan-professional",
        subscriptionStatus: "active",
        createdAt: d(20)
      },
      {
        id: "vnd-3",
        ownerUserId: demoResearcher.id,
        businessName: "Nyamirambo Solar & Electronics",
        registrationNumber: "RDB-11204559",
        contactEmail: "sales@nyamirambosolar.rw",
        contactPhone: "+250 783 412 880",
        countryCode: "RW",
        defaultCurrency: "RWF",
        supportedCountries: ["RW", "BI"],
        crossBorderEnabled: false,
        city: "Kigali",
        businessAddress: "KN 2 Ave, Nyamirambo, Kigali",
        productCategoryIds: ["cat-solar", "cat-electronics"],
        verificationDocuments: [],
        verificationStatus: "pending",
        internalCheckoutEnabled: false,
        subscriptionPlanId: "plan-free-trial",
        subscriptionStatus: "trial",
        trialEndsAt: new Date(Date.now() + 27 * 864e5).toISOString(),
        createdAt: d(3)
      }
    );
    stores.push(
      {
        id: "str-1",
        vendorId: "vnd-1",
        name: "Kigali Heights Tech",
        slug: "kigali-heights-tech",
        description: "Verified Kigali retail store for flagship phones, workstations, and enterprise accessories.",
        websiteUrl: "https://kigaliheightstech.rw",
        locationLabel: "Kigali, Gasabo",
        businessAddress: "KG 7 Ave, Kigali Heights, 2nd Floor, Gasabo, Kigali",
        contactEmail: "vendor@kigalitech.rw",
        contactPhone: "+250 788 301 440",
        countryCode: "RW",
        defaultCurrency: "RWF",
        deliveryDestinations: ["Kigali City", "Rubavu & Western Corridor", "Bujumbura Mairie", "Goma Border Hub"],
        productCategoryIds: ["cat-smartphones", "cat-laptops", "cat-electronics"],
        isActive: true,
        isApproved: true,
        approvedAt: d(24),
        createdAt: d(25)
      },
      {
        id: "str-2",
        vendorId: "vnd-2",
        name: "Kivu Roasters Direct",
        slug: "kivu-roasters-direct",
        description: "Single-origin Bourbon coffee roasted weekly in Rubavu and stocked across Kigali & EAC.",
        websiteUrl: "https://kivuroasters.rw",
        locationLabel: "Rubavu & Kigali",
        businessAddress: "Avenue de la Production, Gisenyi, Rubavu",
        contactEmail: "hello@kivuroasters.rw",
        contactPhone: "+250 788 519 204",
        countryCode: "RW",
        defaultCurrency: "RWF",
        deliveryDestinations: ["Kigali City", "Rubavu & Western Corridor", "Nairobi Metro", "Kampala Central"],
        productCategoryIds: ["cat-agro"],
        isActive: true,
        isApproved: true,
        approvedAt: d(19),
        createdAt: d(20)
      },
      {
        id: "str-3",
        vendorId: "vnd-3",
        name: "Nyamirambo Solar Hub",
        slug: "nyamirambo-solar-hub",
        description: "Backup power stations, hybrid inverters, and off-grid energy kits.",
        websiteUrl: "https://nyamirambosolar.rw",
        locationLabel: "Kigali, Nyarugenge",
        businessAddress: "KN 2 Ave, Nyamirambo, Kigali",
        contactEmail: "sales@nyamirambosolar.rw",
        contactPhone: "+250 783 412 880",
        countryCode: "RW",
        defaultCurrency: "RWF",
        deliveryDestinations: ["Kigali City"],
        productCategoryIds: ["cat-solar", "cat-electronics"],
        isActive: true,
        isApproved: false,
        createdAt: d(3)
      }
    );
    favorites.push(
      { id: "fav-1", userId: demoCustomer.id, productId: "prd-s24-ultra-256", createdAt: d(4) },
      { id: "fav-2", userId: demoCustomer.id, productId: "prd-solar-station-1024", createdAt: d(2) }
    );
    priceAlerts.push({
      id: "alt-1",
      userId: demoCustomer.id,
      productId: "prd-s24-ultra-256",
      targetPrice: 155e4,
      currencyCode: "RWF",
      isActive: true,
      lastTriggeredAt: null,
      createdAt: d(5)
    });
    notifications.push({
      id: "ntf-1",
      userId: demoCustomer.id,
      title: "Price drop observed on Sony WH-1000XM5",
      body: "Kigali Heights Tech updated Sony WH-1000XM5 from 495,000 RWF to 465,000 RWF.",
      notificationType: "price_drop",
      isRead: false,
      createdAt: d(1)
    });
    orders.push({
      id: "ord-1001",
      orderNumber: "RMH-2026-1001",
      customerUserId: demoCustomer.id,
      vendorId: "vnd-2",
      status: "delivered",
      subtotalAmount: 23e3,
      commissionAmount: 805,
      totalAmount: 23e3,
      currencyCode: "RWF",
      shippingAddress: "KG 14 Ave, Kimihurura, Kigali",
      paymentProvider: "MTN MoMo Rwanda (Internal Checkout Foundation)",
      items: [
        {
          listingId: "lst-10",
          productName: "Kivu Roasters Single-Origin Rwanda Bourbon Coffee 250g",
          quantity: 2,
          unitPrice: 11500,
          lineTotal: 23e3
        }
      ],
      createdAt: d(3)
    });
  }
  const products = [
    {
      id: "prd-s24-ultra-256",
      canonicalSlug: "samsung-galaxy-s24-ultra-256gb",
      name: "Samsung Galaxy S24 Ultra 256GB",
      brand: "Samsung",
      manufacturer: "Samsung Electronics",
      modelCode: "SM-S928B",
      gtin: "8806095308432",
      normalizedSpecsKey: "samsung|s24|ultra|256gb|12gb",
      categoryId: "cat-smartphones",
      description: "6.8-inch Dynamic AMOLED 2X display, Snapdragon 8 Gen 3, 256GB UFS 4.0 storage, 12GB RAM, 200MP quad camera, S Pen.",
      images: ["/src/assets/images/prod_samsung_s24_1797525952153.jpg"],
      specs: { Storage: "256GB", RAM: "12GB", Display: '6.8" AMOLED 120Hz', Network: "5G Dual SIM", GTIN: "8806095308432" },
      searchCount: 560,
      viewCount: 1290,
      isApproved: true,
      createdAt: d(22),
      updatedAt: d(1)
    },
    {
      id: "prd-s24-ultra-512",
      canonicalSlug: "samsung-galaxy-s24-ultra-512gb",
      name: "Samsung Galaxy S24 Ultra 512GB",
      brand: "Samsung",
      manufacturer: "Samsung Electronics",
      modelCode: "SM-S928B-512",
      gtin: "8806095308449",
      normalizedSpecsKey: "samsung|s24|ultra|512gb|12gb",
      categoryId: "cat-smartphones",
      description: "High-capacity 512GB edition of the Galaxy S24 Ultra. Kept separate from 256GB listings by specification checks.",
      images: ["/src/assets/images/prod_samsung_s24_1797525952153.jpg"],
      specs: { Storage: "512GB", RAM: "12GB", Display: '6.8" AMOLED 120Hz', Network: "5G Dual SIM", GTIN: "8806095308449" },
      searchCount: 194,
      viewCount: 540,
      isApproved: true,
      createdAt: d(18),
      updatedAt: d(2)
    },
    {
      id: "prd-macbook-pro-14-m3",
      canonicalSlug: "apple-macbook-pro-14-m3-16gb-512gb",
      name: "Apple MacBook Pro 14-inch M3 16GB 512GB",
      brand: "Apple",
      modelCode: "MR7J3",
      normalizedSpecsKey: "apple|macbook|pro|14inch|m3|16gb|512gb",
      categoryId: "cat-laptops",
      description: "14.2-inch Liquid Retina XDR display, Apple M3 8-core CPU, 16GB unified memory, 512GB NVMe SSD.",
      images: ["/src/assets/images/prod_macbook_pro_1797525953140.jpg"],
      specs: { Processor: "Apple M3", RAM: "16GB", Storage: "512GB SSD", Display: '14.2" XDR' },
      searchCount: 328,
      viewCount: 980,
      isApproved: true,
      createdAt: d(20),
      updatedAt: d(1)
    },
    {
      id: "prd-sony-xm5",
      canonicalSlug: "sony-wh-1000xm5-wireless-anc",
      name: "Sony WH-1000XM5 Wireless Noise-Canceling Headphones",
      brand: "Sony",
      modelCode: "WH1000XM5",
      normalizedSpecsKey: "sony|wh1000xm5|anc",
      categoryId: "cat-audio",
      description: "Multi-microphone active noise cancellation, 30-hour battery life, multipoint Bluetooth 5.2, USB-C charging.",
      images: ["/src/assets/images/prod_sony_headphones_1797525950526.jpg"],
      specs: { Battery: "30 Hours", Driver: "30mm Carbon", Connectivity: "Bluetooth 5.2", Weight: "250g" },
      searchCount: 276,
      viewCount: 745,
      isApproved: true,
      createdAt: d(19),
      updatedAt: d(1)
    },
    {
      id: "prd-kivu-coffee-250",
      canonicalSlug: "kivu-single-origin-bourbon-250g",
      name: "Kivu Roasters Single-Origin Rwanda Bourbon Coffee 250g",
      brand: "Kivu Roasters",
      modelCode: "KR-NYAM-250",
      normalizedSpecsKey: "kivu|bourbon|250g",
      categoryId: "cat-coffee",
      description: "Nyamasheke anaerobic natural Red Bourbon beans roasted in Rwanda.",
      images: ["/src/assets/images/prod_rwanda_coffee_1797525950069.jpg"],
      specs: { Weight: "250g", Origin: "Nyamasheke, Rwanda", Roast: "Medium", Varietal: "Red Bourbon" },
      searchCount: 215,
      viewCount: 680,
      isApproved: true,
      createdAt: d(16),
      updatedAt: d(1)
    },
    {
      id: "prd-solar-station-1024",
      canonicalSlug: "ecoflow-delta-2-1024wh-power-station",
      name: "EcoFlow DELTA 2 Portable Solar Power Station 1024Wh",
      brand: "EcoFlow",
      modelCode: "EFD330-1024",
      normalizedSpecsKey: "ecoflow|delta2|1024wh",
      categoryId: "cat-energy",
      description: "1024Wh LiFePO4 battery backup and solar inverter delivering 1800W AC output for Rwanda homes and offices.",
      images: ["/src/assets/images/prod_solar_inverter_1797525950401.jpg"],
      specs: { Capacity: "1024Wh LiFePO4", Output: "1800W AC", SolarInput: "500W Max", Warranty: "5 Years" },
      searchCount: 365,
      viewCount: 1120,
      isApproved: true,
      createdAt: d(15),
      updatedAt: d(1)
    },
    {
      id: "prd-starlink-kit-rw",
      canonicalSlug: "starlink-standard-kit-v4",
      name: "Starlink Standard Actuated Satellite Internet Kit V4",
      brand: "Starlink",
      modelCode: "SL-STD-V4",
      normalizedSpecsKey: "starlink|standard|v4",
      categoryId: "cat-appliances",
      description: "Low-latency satellite broadband hardware kit with Wi-Fi 6 dual-band router and IP67 dish.",
      images: [],
      specs: { Band: "Wi-Fi 6 Dual Band", Rating: "IP67 Dish", Power: "75W Typical", Coverage: "Up to 297 m2" },
      searchCount: 489,
      viewCount: 1620,
      isApproved: true,
      createdAt: d(14),
      updatedAt: d(1)
    },
    {
      id: "prd-logitech-mx3s",
      canonicalSlug: "logitech-mx-master-3s-mouse",
      name: "Logitech MX Master 3S Wireless Performance Mouse",
      brand: "Logitech",
      modelCode: "910-006556",
      normalizedSpecsKey: "logitech|mx|master|3s",
      categoryId: "cat-audio",
      description: "8000 DPI Darkfield sensor, quiet clicks, MagSpeed scroll wheel, USB-C rechargeable.",
      images: [],
      specs: { Sensor: "8000 DPI", Connectivity: "Logi Bolt + Bluetooth", Battery: "70 Days", Color: "Graphite" },
      searchCount: 142,
      viewCount: 390,
      isApproved: true,
      createdAt: d(10),
      updatedAt: d(2)
    }
  ];
  const listings = [
    {
      id: "lst-1",
      productId: "prd-s24-ultra-256",
      sellerId: "vnd-1",
      marketplaceId: "mkt-vendor-portal",
      storeId: "str-1",
      sellerName: "Kigali Heights Tech",
      sellerLocation: "Kigali, Gasabo",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW", "BI", "CD"],
      deliveryDestinations: ["Kigali City", "Rubavu & Western Corridor", "Bujumbura Mairie", "Goma Border Hub"],
      listingType: "local_stock",
      rawTitle: "Samsung Galaxy S24 Ultra 256GB Titanium Gray",
      productUrl: "https://kigaliheightstech.rw/products/s24-ultra-256",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 11,
      currentPrice: 158e4,
      originalPrice: 169e4,
      currencyCode: "RWF",
      dataProvenance: "verified_vendor",
      purchaseChannel: "internal_checkout",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(20)
    },
    {
      id: "lst-2",
      productId: "prd-s24-ultra-256",
      marketplaceId: "mkt-partner-feed",
      sellerName: "Chic Mall Electronics Kigali",
      sellerLocation: "Kigali, Nyarugenge",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW"],
      deliveryDestinations: ["Kigali City", "Rubavu & Western Corridor"],
      listingType: "local_stock",
      rawTitle: "Samsung S24 Ultra 256 GB Smartphone Dual SIM",
      productUrl: "https://chicmallelectronics.rw/s24-ultra-256gb",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 6,
      currentPrice: 1645e3,
      originalPrice: 172e4,
      currencyCode: "RWF",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(19)
    },
    {
      id: "lst-3",
      productId: "prd-s24-ultra-256",
      marketplaceId: "mkt-eac-nairobi",
      sellerName: "Nairobi Mobile Hub (EAC Cross-Border)",
      sellerLocation: "Nairobi, Westlands",
      countryCode: "KE",
      sellerCountryCode: "KE",
      availableCountries: ["KE", "UG", "TZ", "RW"],
      deliveryDestinations: ["Nairobi Metro", "Mombasa Port Hub", "Kampala Central", "Kigali City"],
      listingType: "cross_border",
      rawTitle: "Galaxy S24 Ultra 256GB Official Warranty",
      productUrl: "https://nairobimobilehub.co.ke/galaxy-s24-ultra-256",
      condition: "new",
      availability: "low_stock",
      stockQuantity: 3,
      currentPrice: 146500,
      originalPrice: 158e3,
      currencyCode: "KES",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(1),
      createdAt: d(17)
    },
    {
      id: "lst-4",
      productId: "prd-s24-ultra-256",
      marketplaceId: "mkt-demo-outlier",
      sellerName: "Remera Express Gadgets",
      sellerLocation: "Kigali, Remera",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW"],
      deliveryDestinations: ["Kigali City"],
      listingType: "local_stock",
      rawTitle: "Samsung Galaxy S24 Ultra 256GB Sealed Box",
      productUrl: "https://remeraexpress.rw/s24-ultra-256",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 2,
      currentPrice: 229e4,
      originalPrice: null,
      currencyCode: "RWF",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(1),
      lastScannedAt: d(1),
      createdAt: d(12)
    },
    {
      id: "lst-5",
      productId: "prd-s24-ultra-512",
      sellerId: "vnd-1",
      marketplaceId: "mkt-vendor-portal",
      storeId: "str-1",
      sellerName: "Kigali Heights Tech",
      sellerLocation: "Kigali, Gasabo",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW", "BI", "CD"],
      deliveryDestinations: ["Kigali City", "Bujumbura Mairie", "Goma Border Hub"],
      listingType: "local_stock",
      rawTitle: "Samsung Galaxy S24 Ultra 512GB Titanium Black",
      productUrl: "https://kigaliheightstech.rw/products/s24-ultra-512",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 5,
      currentPrice: 184e4,
      originalPrice: 192e4,
      currencyCode: "RWF",
      dataProvenance: "verified_vendor",
      purchaseChannel: "internal_checkout",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(18)
    },
    {
      id: "lst-6",
      productId: "prd-macbook-pro-14-m3",
      sellerId: "vnd-1",
      marketplaceId: "mkt-vendor-portal",
      storeId: "str-1",
      sellerName: "Kigali Heights Tech",
      sellerLocation: "Kigali, Gasabo",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW", "BI", "CD", "UG"],
      deliveryDestinations: ["Kigali City", "Bujumbura Mairie", "Goma Border Hub", "Kampala Central"],
      listingType: "local_stock",
      rawTitle: "Apple MacBook Pro 14 M3 16GB/512GB Space Black",
      productUrl: "https://kigaliheightstech.rw/products/mbp-14-m3",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 4,
      currentPrice: 245e4,
      originalPrice: 262e4,
      currencyCode: "RWF",
      dataProvenance: "verified_vendor",
      purchaseChannel: "internal_checkout",
      isSponsored: true,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(20)
    },
    {
      id: "lst-7",
      productId: "prd-macbook-pro-14-m3",
      marketplaceId: "mkt-eac-kampala",
      sellerName: "Kampala Pro Workstations",
      sellerLocation: "Kampala, Nakasero",
      countryCode: "UG",
      sellerCountryCode: "UG",
      availableCountries: ["UG", "KE", "RW"],
      deliveryDestinations: ["Kampala Central", "Nairobi Metro", "Kigali City"],
      listingType: "cross_border",
      rawTitle: "MacBook Pro 14 M3 16GB RAM 512GB SSD",
      productUrl: "https://kampalapro.ug/macbook-pro-14-m3",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 4,
      currentPrice: 645e4,
      originalPrice: 68e5,
      currencyCode: "UGX",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(1),
      createdAt: d(14)
    },
    {
      id: "lst-8",
      productId: "prd-sony-xm5",
      sellerId: "vnd-1",
      marketplaceId: "mkt-vendor-portal",
      storeId: "str-1",
      sellerName: "Kigali Heights Tech",
      sellerLocation: "Kigali, Gasabo",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW", "BI"],
      deliveryDestinations: ["Kigali City", "Rubavu & Western Corridor", "Bujumbura Mairie"],
      listingType: "local_stock",
      rawTitle: "Sony WH-1000XM5 Wireless ANC Black",
      productUrl: "https://kigaliheightstech.rw/products/sony-xm5",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 9,
      currentPrice: 465e3,
      originalPrice: 51e4,
      currencyCode: "RWF",
      dataProvenance: "verified_vendor",
      purchaseChannel: "internal_checkout",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(19)
    },
    {
      id: "lst-9",
      productId: "prd-sony-xm5",
      marketplaceId: "mkt-demo-outlier",
      sellerName: "Kimironko Sound Studio",
      sellerLocation: "Kigali, Kimironko",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW"],
      deliveryDestinations: ["Kigali City"],
      listingType: "local_stock",
      rawTitle: "Sony WH-1000XM5 Refurbished Certified",
      productUrl: "https://kimironkosound.rw/xm5-refurb",
      condition: "refurbished",
      availability: "low_stock",
      stockQuantity: 2,
      currentPrice: 385e3,
      originalPrice: 46e4,
      currencyCode: "RWF",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(1),
      lastScannedAt: d(1),
      createdAt: d(11)
    },
    {
      id: "lst-10",
      productId: "prd-kivu-coffee-250",
      sellerId: "vnd-2",
      marketplaceId: "mkt-vendor-portal",
      storeId: "str-2",
      sellerName: "Kivu Roasters Direct",
      sellerLocation: "Rubavu & Kigali",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW", "KE", "UG", "TZ", "BI", "CD"],
      deliveryDestinations: ["Kigali City", "Nairobi Metro", "Kampala Central", "Bujumbura Mairie", "Goma Border Hub"],
      listingType: "local_stock",
      rawTitle: "Kivu Single-Origin Rwanda Bourbon 250g Whole Bean",
      productUrl: "https://kivuroasters.rw/shop/nyamasheke-250g",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 64,
      currentPrice: 11500,
      originalPrice: 13e3,
      currencyCode: "RWF",
      dataProvenance: "verified_vendor",
      purchaseChannel: "internal_checkout",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(16)
    },
    {
      id: "lst-11",
      productId: "prd-solar-station-1024",
      sellerId: "vnd-3",
      marketplaceId: "mkt-demo-outlier",
      storeId: "str-3",
      sellerName: "Nyamirambo Solar Hub",
      sellerLocation: "Kigali, Nyarugenge",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW", "BI", "CD"],
      deliveryDestinations: ["Kigali City", "Bujumbura Mairie", "Goma Border Hub"],
      listingType: "local_stock",
      rawTitle: "EcoFlow DELTA 2 1024Wh Portable Power Station",
      productUrl: "https://nyamirambosolar.rw/delta-2-1024",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 7,
      currentPrice: 129e4,
      originalPrice: 138e4,
      currencyCode: "RWF",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(15)
    },
    {
      id: "lst-12",
      productId: "prd-starlink-kit-rw",
      sellerId: "vnd-1",
      marketplaceId: "mkt-vendor-portal",
      storeId: "str-1",
      sellerName: "Kigali Heights Tech",
      sellerLocation: "Kigali, Gasabo",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW", "KE", "BI", "CD"],
      deliveryDestinations: ["Kigali City", "Nairobi Metro", "Bujumbura Mairie", "Goma Border Hub"],
      listingType: "local_stock",
      rawTitle: "Starlink Standard V4 Hardware Kit (Rwanda)",
      productUrl: "https://kigaliheightstech.rw/products/starlink-v4",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 14,
      currentPrice: 585e3,
      originalPrice: 63e4,
      currencyCode: "RWF",
      dataProvenance: "verified_vendor",
      purchaseChannel: "internal_checkout",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(14)
    },
    {
      id: "lst-13",
      productId: "prd-logitech-mx3s",
      sellerId: "vnd-1",
      marketplaceId: "mkt-vendor-portal",
      storeId: "str-1",
      sellerName: "Kigali Heights Tech",
      sellerLocation: "Kigali, Gasabo",
      countryCode: "RW",
      sellerCountryCode: "RW",
      availableCountries: ["RW", "KE", "UG"],
      deliveryDestinations: ["Kigali City", "Nairobi Metro", "Kampala Central"],
      listingType: "local_stock",
      rawTitle: "Logitech MX Master 3S Graphite Wireless",
      productUrl: "https://kigaliheightstech.rw/products/mx-master-3s",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 12,
      currentPrice: 138e3,
      originalPrice: 155e3,
      currencyCode: "RWF",
      dataProvenance: "verified_vendor",
      purchaseChannel: "internal_checkout",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(10)
    },
    // Multi-country East & Central Africa listings (TZ, BI, CD, International Import)
    {
      id: "lst-14",
      productId: "prd-solar-station-1024",
      marketplaceId: "mkt-eac-dar",
      sellerName: "Kariakoo Energy Systems Dar",
      sellerLocation: "Dar es Salaam, Ilala",
      countryCode: "TZ",
      sellerCountryCode: "TZ",
      availableCountries: ["TZ", "KE", "RW", "BI"],
      deliveryDestinations: ["Dar es Salaam & Kariakoo Hub", "Kigali City", "Bujumbura Mairie"],
      listingType: "local_stock",
      rawTitle: "EcoFlow DELTA 2 1024Wh Solar Generator Tanzania",
      productUrl: "https://kariakooenergy.co.tz/ecoflow-delta-2",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 9,
      currentPrice: 242e4,
      originalPrice: 259e4,
      currencyCode: "TZS",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(9)
    },
    {
      id: "lst-15",
      productId: "prd-starlink-kit-rw",
      marketplaceId: "mkt-greatlakes-bi",
      sellerName: "Tanganyika Sat & Telecom Bujumbura",
      sellerLocation: "Bujumbura Mairie",
      countryCode: "BI",
      sellerCountryCode: "BI",
      availableCountries: ["BI", "CD"],
      deliveryDestinations: ["Bujumbura Mairie", "Goma & Nord-Kivu Border Hub"],
      listingType: "local_stock",
      rawTitle: "Starlink Standard V4 Hardware Kit Burundi",
      productUrl: "https://tanganyikasat.bi/starlink-v4",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 5,
      currentPrice: 142e4,
      originalPrice: 155e4,
      currencyCode: "BIF",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(8)
    },
    {
      id: "lst-16",
      productId: "prd-s24-ultra-256",
      marketplaceId: "mkt-greatlakes-cd",
      sellerName: "Goma Digital Comptoir DRC",
      sellerLocation: "Goma, Nord-Kivu",
      countryCode: "CD",
      sellerCountryCode: "CD",
      availableCountries: ["CD", "RW"],
      deliveryDestinations: ["Goma & Nord-Kivu Border Hub", "Kinshasa Metro Air Cargo"],
      listingType: "local_stock",
      rawTitle: "Samsung Galaxy S24 Ultra 256GB Dual SIM (Goma)",
      productUrl: "https://gomadigital.cd/s24-ultra-256",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 7,
      currentPrice: 1185,
      originalPrice: 1260,
      currencyCode: "USD",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(7)
    },
    {
      id: "lst-17",
      productId: "prd-sony-xm5",
      marketplaceId: "mkt-greatlakes-cd",
      sellerName: "Kinshasa Audio & Tech Hub",
      sellerLocation: "Kinshasa, Gombe",
      countryCode: "CD",
      sellerCountryCode: "CD",
      availableCountries: ["CD"],
      deliveryDestinations: ["Kinshasa Metro Air Cargo", "Goma & Nord-Kivu Border Hub"],
      listingType: "local_stock",
      rawTitle: "Sony WH-1000XM5 Casque Sans Fil Kinshasa",
      productUrl: "https://kinshasaaudio.cd/sony-wh-1000xm5",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 8,
      currentPrice: 995e3,
      originalPrice: 109e4,
      currencyCode: "CDF",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(6)
    },
    {
      id: "lst-18",
      productId: "prd-macbook-pro-14-m3",
      marketplaceId: "mkt-intl-imports",
      sellerName: "Dubai Direct Freight Hub (Air Cargo)",
      sellerLocation: "Dubai JAFZA -> EAC Clearance",
      countryCode: "RW",
      sellerCountryCode: "AE",
      availableCountries: ["RW", "KE", "UG", "TZ", "BI", "CD"],
      deliveryDestinations: ["Kigali City", "Nairobi Metro", "Kampala Central", "Dar es Salaam", "Bujumbura", "Kinshasa Metro"],
      listingType: "international_import",
      rawTitle: "Apple MacBook Pro 14 M3 16GB/512GB Direct Import",
      productUrl: "https://eacimports.markethub.rw/mbp-14-m3-direct",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 15,
      currentPrice: 1620,
      originalPrice: 1750,
      currencyCode: "USD",
      dataProvenance: "authorized_feed",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(5)
    },
    {
      id: "lst-19",
      productId: "prd-logitech-mx3s",
      marketplaceId: "mkt-eac-nairobi",
      sellerName: "Nairobi Peripherals Direct",
      sellerLocation: "Nairobi, CBD",
      countryCode: "KE",
      sellerCountryCode: "KE",
      availableCountries: ["KE", "UG", "TZ"],
      deliveryDestinations: ["Nairobi Metro", "Mombasa Port Hub", "Kampala Central"],
      listingType: "local_stock",
      rawTitle: "Logitech MX Master 3S Wireless Mouse Kenya",
      productUrl: "https://nairobiperipherals.co.ke/mx-master-3s",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 18,
      currentPrice: 13400,
      originalPrice: 14500,
      currencyCode: "KES",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(5)
    },
    // Regional comparison DEMO reference offers (UG, TZ, International Import) for flagship S24 Ultra 256GB
    {
      id: "lst-20",
      productId: "prd-s24-ultra-256",
      marketplaceId: "mkt-eac-kampala",
      sellerName: "Kampala Central Gadgets (DEMO)",
      sellerLocation: "Kampala, Kampala Road",
      countryCode: "UG",
      sellerCountryCode: "UG",
      availableCountries: ["UG", "RW", "KE"],
      deliveryDestinations: ["Kampala Central", "Kigali City", "Nairobi Metro"],
      listingType: "cross_border",
      rawTitle: "Samsung Galaxy S24 Ultra 256GB SM-S928B 5G Dual SIM",
      gtin: "8806095308432",
      modelNumber: "SM-S928B",
      productUrl: "https://kampalagadgets.ug/s24-ultra-256",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 6,
      currentPrice: 412e4,
      originalPrice: 435e4,
      currencyCode: "UGX",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(11)
    },
    {
      id: "lst-21",
      productId: "prd-s24-ultra-256",
      marketplaceId: "mkt-eac-dar",
      sellerName: "Dar Tech Plaza (DEMO)",
      sellerLocation: "Dar es Salaam, Kariakoo",
      countryCode: "TZ",
      sellerCountryCode: "TZ",
      availableCountries: ["TZ", "KE", "RW"],
      deliveryDestinations: ["Dar es Salaam & Kariakoo Hub", "Kigali City"],
      listingType: "cross_border",
      rawTitle: "Samsung Galaxy S24 Ultra 256GB SM-S928B Official",
      gtin: "8806095308432",
      modelNumber: "SM-S928B",
      productUrl: "https://dartechplaza.co.tz/s24-ultra-256",
      condition: "new",
      availability: "low_stock",
      stockQuantity: 2,
      currentPrice: 298e4,
      originalPrice: 315e4,
      currencyCode: "TZS",
      dataProvenance: "demo_catalog",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(1),
      lastScannedAt: d(1),
      createdAt: d(9)
    },
    {
      id: "lst-22",
      productId: "prd-s24-ultra-256",
      marketplaceId: "mkt-intl-imports",
      sellerName: "Dubai Direct Freight Hub (Air Cargo)",
      sellerLocation: "Dubai JAFZA -> EAC Clearance",
      countryCode: "RW",
      sellerCountryCode: "AE",
      availableCountries: ["RW", "KE", "UG", "TZ", "BI", "CD"],
      deliveryDestinations: ["Kigali City", "Nairobi Metro", "Kampala Central", "Dar es Salaam"],
      listingType: "international_import",
      rawTitle: "Samsung Galaxy S24 Ultra 256GB SM-S928B Direct Import",
      gtin: "8806095308432",
      modelNumber: "SM-S928B",
      productUrl: "https://eacimports.markethub.rw/s24-ultra-256-direct",
      condition: "new",
      availability: "in_stock",
      stockQuantity: 12,
      currentPrice: 985,
      originalPrice: 1099,
      currencyCode: "USD",
      dataProvenance: "authorized_feed",
      purchaseChannel: "external_seller",
      isSponsored: false,
      isApproved: true,
      lastVerifiedAt: d(0),
      lastScannedAt: d(0),
      createdAt: d(12)
    }
  ];
  const makeHistory = (id, listingId, productId, countryCode, currencyCode, prev, next, normalizedRwf, source, recordedAt, availabilityBefore = "in_stock", availabilityAfter = "in_stock") => ({
    id,
    listingId,
    productId,
    countryCode,
    previousPrice: prev,
    newPrice: next,
    price: next,
    originalCurrency: currencyCode,
    currencyCode,
    normalizedCurrency: "RWF",
    normalizedRwf,
    source,
    availabilityBefore,
    availabilityAfter,
    recordedAt
  });
  const priceHistory = [
    makeHistory("ph-1", "lst-1", "prd-s24-ultra-256", "RW", "RWF", null, 171e4, 171e4, "Kigali Heights Tech (Vendor Portal)", d(30)),
    makeHistory("ph-2", "lst-1", "prd-s24-ultra-256", "RW", "RWF", 171e4, 169e4, 169e4, "Kigali Heights Tech (Vendor Portal)", d(22)),
    makeHistory("ph-3", "lst-1", "prd-s24-ultra-256", "RW", "RWF", 169e4, 165e4, 165e4, "Kigali Heights Tech (Vendor Portal)", d(14)),
    makeHistory("ph-4", "lst-1", "prd-s24-ultra-256", "RW", "RWF", 165e4, 1615e3, 1615e3, "Kigali Heights Tech (Vendor Portal)", d(7)),
    makeHistory("ph-5", "lst-1", "prd-s24-ultra-256", "RW", "RWF", 1615e3, 158e4, 158e4, "Kigali Heights Tech (Vendor Portal)", d(0)),
    makeHistory("ph-5k", "lst-3", "prd-s24-ultra-256", "KE", "KES", 158e3, 146500, 1567209, "Nairobi Mobile Hub", d(3), "in_stock", "low_stock"),
    makeHistory("ph-5u", "lst-20", "prd-s24-ultra-256", "UG", "UGX", 435e4, 412e4, 1545e3, "Kampala Central Gadgets (DEMO)", d(4)),
    makeHistory("ph-5t", "lst-21", "prd-s24-ultra-256", "TZ", "TZS", 315e4, 298e4, 1558e3, "Dar Tech Plaza (DEMO)", d(1), "in_stock", "low_stock"),
    makeHistory("ph-5d", "lst-16", "prd-s24-ultra-256", "CD", "USD", 1260, 1185, 1635300, "Goma Digital Comptoir DRC", d(2)),
    makeHistory("ph-5-512a", "lst-5", "prd-s24-ultra-512", "RW", "RWF", null, 178e4, 178e4, "Kigali Heights Tech (Vendor Portal)", d(14)),
    makeHistory("ph-5-512b", "lst-5", "prd-s24-ultra-512", "RW", "RWF", 178e4, 184e4, 184e4, "Kigali Heights Tech (Vendor Portal)", d(1)),
    makeHistory("ph-6", "lst-6", "prd-macbook-pro-14-m3", "RW", "RWF", null, 265e4, 265e4, "Kigali Heights Tech (Vendor Portal)", d(25)),
    makeHistory("ph-7", "lst-6", "prd-macbook-pro-14-m3", "RW", "RWF", 265e4, 259e4, 259e4, "Kigali Heights Tech (Vendor Portal)", d(15)),
    makeHistory("ph-8", "lst-6", "prd-macbook-pro-14-m3", "RW", "RWF", 259e4, 251e4, 251e4, "Kigali Heights Tech (Vendor Portal)", d(6)),
    makeHistory("ph-9", "lst-6", "prd-macbook-pro-14-m3", "RW", "RWF", 251e4, 245e4, 245e4, "Kigali Heights Tech (Vendor Portal)", d(0)),
    makeHistory("ph-9u", "lst-7", "prd-macbook-pro-14-m3", "UG", "UGX", 68e5, 645e4, 2418750, "Kampala Pro Workstations", d(2)),
    makeHistory("ph-10", "lst-8", "prd-sony-xm5", "RW", "RWF", null, 515e3, 515e3, "Kigali Heights Tech (Vendor Portal)", d(20)),
    makeHistory("ph-11", "lst-8", "prd-sony-xm5", "RW", "RWF", 515e3, 495e3, 495e3, "Kigali Heights Tech (Vendor Portal)", d(10)),
    makeHistory("ph-12", "lst-8", "prd-sony-xm5", "RW", "RWF", 495e3, 465e3, 465e3, "Kigali Heights Tech (Vendor Portal)", d(0)),
    makeHistory("ph-12r", "lst-9", "prd-sony-xm5", "RW", "RWF", 41e4, 385e3, 385e3, "Kimironko Sound Studio", d(2), "in_stock", "low_stock"),
    makeHistory("ph-12c", "lst-17", "prd-sony-xm5", "CD", "CDF", 109e4, 995e3, 481789, "Kinshasa Audio & Tech Hub", d(1)),
    makeHistory("ph-13", "lst-11", "prd-solar-station-1024", "RW", "RWF", null, 139e4, 139e4, "Demo Catalog Baseline", d(20)),
    makeHistory("ph-14", "lst-11", "prd-solar-station-1024", "RW", "RWF", 139e4, 134e4, 134e4, "Demo Catalog Baseline", d(10)),
    makeHistory("ph-15", "lst-11", "prd-solar-station-1024", "RW", "RWF", 134e4, 129e4, 129e4, "Demo Catalog Baseline", d(0)),
    makeHistory("ph-15t", "lst-14", "prd-solar-station-1024", "TZ", "TZS", 259e4, 242e4, 1265e3, "Kariakoo Energy Systems Dar", d(1)),
    makeHistory("ph-16", "lst-12", "prd-starlink-kit-rw", "RW", "RWF", null, 63e4, 63e4, "Kigali Heights Tech (Vendor Portal)", d(18)),
    makeHistory("ph-17", "lst-12", "prd-starlink-kit-rw", "RW", "RWF", 63e4, 605e3, 605e3, "Kigali Heights Tech (Vendor Portal)", d(8)),
    makeHistory("ph-18", "lst-12", "prd-starlink-kit-rw", "RW", "RWF", 605e3, 585e3, 585e3, "Kigali Heights Tech (Vendor Portal)", d(0)),
    makeHistory("ph-18b", "lst-15", "prd-starlink-kit-rw", "BI", "BIF", 155e4, 142e4, 671095, "Tanganyika Sat & Telecom Bujumbura", d(1))
  ];
  const productMatches = [
    {
      id: "mat-1",
      canonicalProductId: "prd-s24-ultra-256",
      listingId: "lst-2",
      candidateTitle: "Samsung S24 Ultra 256 GB Smartphone Dual SIM",
      confidenceScore: 0.94,
      matchMethod: "deterministic_spec",
      status: "approved",
      rationale: "Brand (Samsung), model (S24 Ultra), and storage (256GB) match exactly.",
      createdAt: d(10)
    },
    {
      id: "mat-2",
      canonicalProductId: "prd-s24-ultra-256",
      listingId: "lst-5",
      candidateTitle: "Samsung Galaxy S24 Ultra 512GB Titanium Black",
      confidenceScore: 0.15,
      matchMethod: "deterministic_spec",
      status: "rejected",
      rationale: "Storage capacity mismatch (256GB vs 512GB) \u2014 kept in separate canonical product.",
      createdAt: d(9)
    },
    {
      id: "mat-3",
      canonicalProductId: "prd-macbook-pro-14-m3",
      listingId: "lst-7",
      candidateTitle: "MacBook Pro 14 M3 16GB RAM 512GB SSD",
      confidenceScore: 0.75,
      matchMethod: "deterministic_spec",
      status: "pending_review",
      rationale: "Cross-border EAC listing matches 14-inch M3 16GB/512GB specs; queued for admin verification.",
      createdAt: d(2)
    }
  ];
  const scanJobs = [
    {
      id: "job-seed-1",
      connectorId: "con-partner-feed",
      connectorName: "Rwanda Authorized Partner JSON Feed",
      status: "completed",
      triggerSource: "scheduler",
      attemptCount: 1,
      maxAttempts: 3,
      nextRetryAt: null,
      timeoutMs: 15e3,
      cancelRequested: false,
      productsDiscovered: 1,
      productsUpdated: 1,
      priceChangesDetected: 1,
      stockChangesDetected: 0,
      duplicatesSkipped: 0,
      unavailableMarked: 0,
      startedAt: d(1),
      finishedAt: d(1),
      logs: [
        { id: "log-1", scanJobId: "job-seed-1", level: "info", message: "Verified authorized feed endpoint and rate limit budget (30 req/min).", createdAt: d(1) },
        { id: "log-2", scanJobId: "job-seed-1", level: "info", message: "Recorded price history update on Samsung Galaxy S24 Ultra 256GB.", createdAt: d(1) }
      ]
    },
    {
      id: "job-seed-2",
      connectorId: "con-kikuu",
      connectorName: "Kikuu Rwanda",
      status: "unavailable",
      triggerSource: "scheduler",
      attemptCount: 1,
      maxAttempts: 3,
      nextRetryAt: null,
      timeoutMs: 15e3,
      cancelRequested: false,
      productsDiscovered: 0,
      productsUpdated: 0,
      priceChangesDetected: 0,
      stockChangesDetected: 0,
      duplicatesSkipped: 0,
      unavailableMarked: 0,
      startedAt: d(2),
      finishedAt: d(2),
      logs: [
        { id: "log-3", scanJobId: "job-seed-2", level: "warn", message: "kikuu.com/robots.txt declares Disallow: / for automated agents; marked unavailable.", createdAt: d(2) }
      ]
    }
  ];
  return {
    adminCredentialHash: null,
    countries: core.countries,
    currencies: core.currencies,
    deliveryDestinations: core.deliveryDestinations,
    fxProviderConfig: core.fxProviderConfig,
    fxRateHistory: [],
    adminCountryScopes: [],
    categories: core.categories,
    users,
    vendors,
    stores,
    products,
    listings,
    priceHistory,
    productMatches,
    connectors: core.connectors,
    scanJobs,
    favorites,
    priceAlerts,
    searches: [
      { id: "src-1", queryText: "Starlink Rwanda", countryCode: "RW", resultsCount: 1, searchedAt: d(1) },
      { id: "src-2", queryText: "Galaxy S24 Ultra 256GB", countryCode: "RW", resultsCount: 1, searchedAt: d(1) },
      { id: "src-3", queryText: "EcoFlow DELTA 2", countryCode: "TZ", resultsCount: 1, searchedAt: d(0) },
      { id: "src-4", queryText: "MacBook Pro M3", countryCode: "CD", resultsCount: 1, searchedAt: d(0) }
    ],
    notifications,
    subscriptionPlans: core.subscriptionPlans,
    businessIntelligencePlans: core.businessIntelligencePlans,
    businessIntelligenceSubscriptions: areDemoAccountsEnabled() ? [
      {
        id: "bisub-demo-researcher",
        userId: "usr-researcher-1",
        userEmail: "analyst@markethub.rw",
        userFullName: "Eric Nshimiyimana",
        planId: "bi-analyst-pro",
        planName: "East Africa Retail Analyst",
        organizationName: "Kigali Retail Insights Group",
        status: "active",
        billingCycle: "monthly",
        paymentProvider: "MTN MoMo Rwanda",
        paymentReference: "MOMO-BI-2026-001",
        startedAt: d(15),
        expiresAt: new Date(Date.now() + 180 * 864e5).toISOString(),
        grantedByAdminEmail: "admin@rwandamarkethub.rw",
        createdAt: d(15),
        updatedAt: d(15)
      }
    ] : [],
    intelligenceReportExports: [],
    vendorIntegrations: [],
    orders,
    auditLogs: [
      {
        id: "aud-1",
        actorEmail: "system@rwandamarkethub.rw",
        action: "INITIALIZE_CATALOG",
        targetType: "system",
        targetId: "bootstrap",
        details: `Initialized Rwanda MarketHub multi-country catalog (${now}).`,
        createdAt: d(30)
      }
    ],
    settings: core.settings
  };
}
function hydrateLegacyDb(db) {
  const core = buildCoreReferenceData();
  const coreConnById = new Map(core.connectors.map((c) => [c.id, c]));
  const coreCountriesByCode = new Map(core.countries.map((c) => [c.code, c]));
  const coreCurrenciesByCode = new Map(core.currencies.map((c) => [c.code, c]));
  const existingCurrCodes = new Set((db.currencies || []).map((c) => c.code));
  db.currencies = [
    ...db.currencies || [],
    ...core.currencies.filter((c) => !existingCurrCodes.has(c.code))
  ];
  const existingCountryCodes = new Set((db.countries || []).map((c) => c.code));
  db.countries = [
    ...(db.countries || []).map((c) => {
      const def = coreCountriesByCode.get(c.code);
      return {
        ...c,
        supportedCurrencies: c.supportedCurrencies ?? def?.supportedCurrencies ?? [c.defaultCurrency, "USD"],
        dialCode: c.dialCode ?? def?.dialCode ?? "+250",
        sortOrder: c.sortOrder ?? def?.sortOrder ?? 10,
        taxConfig: c.taxConfig ?? def?.taxConfig ?? {
          vatRatePercent: 18,
          importDutyPercent: 25,
          clearingFeeUsd: 15,
          taxLabel: "VAT"
        },
        deliveryNotes: c.deliveryNotes ?? def?.deliveryNotes ?? "",
        // Ensure all 6 launch markets are enabled on initial Phase 3 upgrade if BI/CD wasn't configured yet
        isEnabled: c.isEnabled
      };
    }),
    ...core.countries.filter((c) => !existingCountryCodes.has(c.code))
  ].sort((a, b) => (a.sortOrder ?? 99) - (b.sortOrder ?? 99));
  if (!existingCountryCodes.has("BI") || !existingCountryCodes.has("CD")) {
    for (const c of db.countries) {
      if (["RW", "KE", "UG", "TZ", "BI", "CD"].includes(c.code)) {
        c.isEnabled = true;
      }
    }
  }
  db.deliveryDestinations = db.deliveryDestinations?.length ? db.deliveryDestinations : core.deliveryDestinations;
  const existingCategorySlugs = new Set((db.categories || []).map((c) => c.slug.toLowerCase()));
  db.categories = [
    ...db.categories || [],
    ...core.categories.filter((c) => !existingCategorySlugs.has(c.slug.toLowerCase()))
  ].sort((a, b) => a.sortOrder - b.sortOrder);
  db.fxProviderConfig = db.fxProviderConfig ?? core.fxProviderConfig;
  db.fxRateHistory = db.fxRateHistory ?? [];
  db.adminCountryScopes = db.adminCountryScopes ?? [];
  db.currencies = db.currencies.map((c) => coreCurrenciesByCode.get(c.code) ? { ...coreCurrenciesByCode.get(c.code), ...c } : c);
  const legacyPlanMap = {
    "plan-starter": "plan-basic",
    "plan-growth": "plan-professional",
    "plan-pro": "plan-enterprise"
  };
  const corePlanById = new Map(core.subscriptionPlans.map((p) => [p.id, p]));
  const existingPlans = (db.subscriptionPlans || []).filter((p) => !legacyPlanMap[p.id]);
  const existingPlanIds = new Set(existingPlans.map((p) => p.id));
  db.subscriptionPlans = [
    ...existingPlans.map((p) => {
      const def = corePlanById.get(p.id);
      return def ? { ...def, ...p, tier: p.tier ?? def.tier, listingVisibility: p.listingVisibility ?? def.listingVisibility, feedIntegrationsEnabled: p.feedIntegrationsEnabled ?? def.feedIntegrationsEnabled, maxVariantsPerProduct: p.maxVariantsPerProduct ?? def.maxVariantsPerProduct, trialDays: p.trialDays ?? def.trialDays, isActive: p.isActive ?? def.isActive } : p;
    }),
    ...core.subscriptionPlans.filter((p) => !existingPlanIds.has(p.id))
  ].sort((a, b) => a.monthlyPriceRwf - b.monthlyPriceRwf);
  db.vendorIntegrations = db.vendorIntegrations ?? [];
  db.vendors = (db.vendors || []).map((v) => {
    const countryDefault = db.countries.find((c) => c.code === v.countryCode)?.defaultCurrency ?? "RWF";
    const mappedPlan = legacyPlanMap[v.subscriptionPlanId] ?? v.subscriptionPlanId ?? "plan-free-trial";
    const canonicalStatus = canonicalizeVerificationStatus(v.verificationStatus);
    return {
      ...v,
      defaultCurrency: v.defaultCurrency ?? countryDefault,
      supportedCountries: v.supportedCountries ?? [v.countryCode],
      crossBorderEnabled: v.crossBorderEnabled ?? false,
      productCategoryIds: v.productCategoryIds ?? [],
      verificationDocuments: v.verificationDocuments ?? [],
      verificationStatus: canonicalStatus,
      subscriptionPlanId: mappedPlan,
      subscriptionStatus: v.subscriptionStatus ?? (mappedPlan === "plan-free-trial" ? "trial" : "active")
    };
  });
  db.stores = (db.stores || []).map((s) => {
    const ownerVendor = db.vendors.find((v) => v.id === s.vendorId);
    return {
      ...s,
      deliveryDestinations: s.deliveryDestinations ?? [],
      productCategoryIds: s.productCategoryIds ?? ownerVendor?.productCategoryIds ?? [],
      isApproved: s.isApproved ?? (ownerVendor ? canonicalizeVerificationStatus(ownerVendor.verificationStatus) === "verified" : true)
    };
  });
  db.listings = (db.listings || []).map((l) => ({
    ...l,
    sellerCountryCode: l.sellerCountryCode ?? l.countryCode ?? "RW",
    availableCountries: l.availableCountries?.length ? l.availableCountries : [l.sellerCountryCode ?? l.countryCode ?? "RW"],
    deliveryDestinations: l.deliveryDestinations ?? [],
    listingType: l.listingType ?? (l.dataProvenance === "authorized_feed" ? "authorized_feed" : "local_stock"),
    lastVerifiedAt: l.lastVerifiedAt ?? l.lastScannedAt,
    clickCount: l.clickCount ?? 0,
    searchAppearances: l.searchAppearances ?? 0,
    variants: l.variants ?? []
  }));
  db.users = (db.users || []).map((u) => ({
    ...u,
    countryScopes: db.adminCountryScopes.filter((s) => s.userId === u.id)
  }));
  const existingConnIds = new Set((db.connectors || []).map((c) => c.id));
  db.connectors = [
    ...(db.connectors || []).map((c) => {
      const def = coreConnById.get(c.id);
      return {
        ...c,
        name: c.id === "con-partner-feed" && !c.name.startsWith("DEMO:") && def ? def.name : c.name,
        authConfig: c.authConfig ?? def?.authConfig ?? { type: "none", configured: false },
        extractionConfig: c.extractionConfig ?? def?.extractionConfig ?? { format: "json_feed" },
        compliance: c.compliance ?? def?.compliance,
        isDemoSource: c.isDemoSource ?? def?.isDemoSource ?? c.id === "con-partner-feed",
        maxRetries: c.maxRetries ?? def?.maxRetries ?? 3,
        retryBackoffSeconds: c.retryBackoffSeconds ?? def?.retryBackoffSeconds ?? 15,
        lastTestedAt: c.lastTestedAt ?? def?.lastTestedAt ?? null,
        lastTestPassed: c.lastTestPassed ?? def?.lastTestPassed ?? false,
        lastSuccessAt: c.lastSuccessAt ?? c.lastScanAt ?? null,
        lastError: c.lastError ?? null,
        consecutiveFailures: c.consecutiveFailures ?? 0
      };
    }),
    ...core.connectors.filter((c) => !existingConnIds.has(c.id))
  ];
  db.priceHistory = (db.priceHistory || []).map((h) => ({
    ...h,
    countryCode: h.countryCode ?? "RW",
    previousPrice: h.previousPrice ?? null,
    newPrice: h.newPrice ?? h.price,
    originalCurrency: h.originalCurrency ?? h.currencyCode,
    normalizedCurrency: h.normalizedCurrency ?? "RWF",
    source: h.source ?? "Recorded catalog snapshot"
  }));
  db.scanJobs = (db.scanJobs || []).map((j) => ({
    ...j,
    triggerSource: j.triggerSource ?? "manual",
    attemptCount: j.attemptCount ?? 1,
    maxAttempts: j.maxAttempts ?? 3,
    nextRetryAt: j.nextRetryAt ?? null,
    timeoutMs: j.timeoutMs ?? 15e3,
    cancelRequested: Boolean(j.cancelRequested),
    stockChangesDetected: j.stockChangesDetected ?? 0,
    duplicatesSkipped: j.duplicatesSkipped ?? 0
  }));
  const freshSeed = buildDevPreviewDatabase();
  const seedProductById = new Map(freshSeed.products.map((p) => [p.id, p]));
  db.products = (db.products || []).map((p) => {
    const seedP = seedProductById.get(p.id);
    if (!seedP) return p;
    return {
      ...p,
      manufacturer: p.manufacturer ?? seedP.manufacturer,
      gtin: p.gtin ?? seedP.gtin,
      color: p.color ?? seedP.color,
      sizeLabel: p.sizeLabel ?? seedP.sizeLabel,
      packaging: p.packaging ?? seedP.packaging
    };
  });
  const existingListingIds = new Set((db.listings || []).map((l) => l.id));
  for (const seedListing of freshSeed.listings) {
    if (["lst-20", "lst-21", "lst-22"].includes(seedListing.id) && !existingListingIds.has(seedListing.id)) {
      db.listings.push(seedListing);
    }
  }
  const existingHistoryIds = new Set((db.priceHistory || []).map((h) => h.id));
  for (const seedHist of freshSeed.priceHistory) {
    if (!existingHistoryIds.has(seedHist.id) && (seedHist.productId === "prd-s24-ultra-512" || seedHist.availabilityBefore !== seedHist.availabilityAfter)) {
      db.priceHistory.push(seedHist);
    }
  }
  db.businessIntelligencePlans = db.businessIntelligencePlans?.length ? db.businessIntelligencePlans : core.businessIntelligencePlans;
  db.businessIntelligenceSubscriptions = db.businessIntelligenceSubscriptions ?? freshSeed.businessIntelligenceSubscriptions;
  db.intelligenceReportExports = db.intelligenceReportExports ?? [];
  return db;
}
var DATA_DIR, DB_PATH, DevPreviewRepository;
var init_dev_preview = __esm({
  "server/repositories/dev-preview.ts"() {
    init_auth();
    init_domain();
    init_vendor_portal();
    init_unified_publisher();
    init_seed();
    DATA_DIR = path3.resolve(process.cwd(), "data");
    DB_PATH = path3.resolve(DATA_DIR, "markethub-db.json");
    DevPreviewRepository = class {
      constructor(dbPath = DB_PATH) {
        this.mode = "dev_preview";
        this.cachedDb = null;
        this.dbPath = dbPath;
      }
      getInternalDb() {
        return this.getDb();
      }
      saveInternalDb(db) {
        this.saveDb(db);
      }
      getDb() {
        if (this.cachedDb) return this.cachedDb;
        try {
          if (fs2.existsSync(this.dbPath)) {
            const parsed = JSON.parse(fs2.readFileSync(this.dbPath, "utf8"));
            this.cachedDb = hydrateLegacyDb(parsed);
            return this.cachedDb;
          }
        } catch (err) {
          console.error("[DevPreviewRepository] Failed to read JSON store, re-initializing:", err);
        }
        this.cachedDb = buildDevPreviewDatabase();
        this.saveDb(this.cachedDb);
        return this.cachedDb;
      }
      saveDb(db) {
        this.cachedDb = db;
        if (this.dbPath === DB_PATH && isRunningInTestRunner()) {
          return;
        }
        try {
          const dir = path3.dirname(this.dbPath);
          if (!fs2.existsSync(dir)) {
            fs2.mkdirSync(dir, { recursive: true });
          }
          const tmpPath = `${this.dbPath}.tmp`;
          fs2.writeFileSync(tmpPath, JSON.stringify(db, null, 2), "utf8");
          fs2.renameSync(tmpPath, this.dbPath);
        } catch (err) {
          console.warn("[DevPreviewRepository] Disk persistence skipped (running in-memory):", err instanceof Error ? err.message : err);
        }
      }
      addAudit(db, actorEmail, action, targetType, targetId, details) {
        db.auditLogs.unshift({
          id: `aud-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          actorEmail,
          action,
          targetType,
          targetId,
          details,
          createdAt: (/* @__PURE__ */ new Date()).toISOString()
        });
        if (db.auditLogs.length > 500) db.auditLogs = db.auditLogs.slice(0, 500);
      }
      async healthCheck() {
        this.getDb();
        return { ok: true, mode: this.mode, latencyMs: 1 };
      }
      async getBootstrapData() {
        const db = this.getDb();
        return {
          countries: db.countries,
          currencies: db.currencies,
          deliveryDestinations: db.deliveryDestinations,
          fxProviderConfig: db.fxProviderConfig,
          categories: db.categories,
          products: db.products.filter((p) => p.isApproved),
          listings: db.listings.filter((l) => l.isApproved),
          stores: db.stores.filter((s) => s.isActive && s.isApproved !== false),
          vendors: db.vendors.filter((v) => canonicalizeVerificationStatus(v.verificationStatus) === "verified").map((v) => ({
            id: v.id,
            businessName: v.businessName,
            city: v.city,
            countryCode: v.countryCode,
            supportedCountries: v.supportedCountries ?? [v.countryCode],
            crossBorderEnabled: Boolean(v.crossBorderEnabled),
            verificationStatus: v.verificationStatus,
            internalCheckoutEnabled: v.internalCheckoutEnabled
          })),
          connectors: this.enrichConnectors(db),
          subscriptionPlans: db.subscriptionPlans,
          settings: db.settings
        };
      }
      enrichConnectors(db) {
        return db.connectors.map((con) => {
          const importedProductCount = db.listings.filter((l) => {
            if (con.accessMode === "vendor_portal") {
              const isPortal = l.marketplaceId === "mkt-vendor-portal" || l.marketplaceId === con.id;
              if (!isPortal) return false;
              if (con.id === "con-vendor-portal") return true;
              return l.sellerCountryCode === con.countryCode || l.countryCode === con.countryCode;
            }
            return l.marketplaceId === con.id || l.marketplaceId === con.slug || con.id === "con-partner-feed" && l.marketplaceId === "mkt-partner-feed";
          }).length;
          return {
            ...con,
            importedProductCount,
            authConfig: {
              ...con.authConfig,
              configured: con.authConfig.type === "none" ? true : Boolean(con.authConfig.envVarName && process.env[con.authConfig.envVarName]?.trim())
            }
          };
        });
      }
      async searchProducts(query) {
        const db = this.getDb();
        const q = (query.q ?? "").trim().toLowerCase();
        const brand = (query.brand ?? "").trim().toLowerCase();
        const seller = (query.seller ?? "").trim().toLowerCase();
        const categoryTokens = query.categorySlug ? getEquivalentCategoryTokens(query.categorySlug) : [];
        const matchedCategoryIds = new Set(
          categoryTokens.length > 0 ? db.categories.filter(
            (c) => categoryTokens.includes(c.slug.toLowerCase()) || categoryTokens.includes(c.id.toLowerCase())
          ).map((c) => c.id) : []
        );
        const results = db.products.filter((p) => p.isApproved).map((product) => {
          const productListings = db.listings.filter((l) => {
            if (!l.isApproved || l.productId !== product.id) return false;
            if (query.country) {
              if (query.localOnly) {
                if ((l.sellerCountryCode || l.countryCode) !== query.country) return false;
              } else if (!isListingAvailableInCountry(l, query.country)) {
                return false;
              }
            }
            if (query.condition && l.condition !== query.condition) return false;
            if (query.availability && l.availability !== query.availability) return false;
            if (seller && !l.sellerName.toLowerCase().includes(seller)) return false;
            return true;
          });
          const analytics = computePriceAnalytics(productListings, query.currency, db.currencies, query.country);
          return { product, listings: productListings, analytics };
        }).filter(({ product, listings, analytics }) => {
          if (query.categorySlug && !matchedCategoryIds.has(product.categoryId) && !categoryTokens.includes(product.categoryId.toLowerCase())) {
            return false;
          }
          if (brand && product.brand.toLowerCase() !== brand) return false;
          if (q) {
            const haystack = `${product.name} ${product.brand} ${product.modelCode} ${product.description}`.toLowerCase();
            if (!haystack.includes(q)) return false;
          }
          if ((query.country || query.condition || query.availability || seller) && listings.length === 0) return false;
          if (query.minPrice != null && Number.isFinite(query.minPrice) && (analytics.cheapestPrice === null || analytics.cheapestPrice < query.minPrice)) {
            return false;
          }
          if (query.maxPrice != null && Number.isFinite(query.maxPrice) && (analytics.cheapestPrice === null || analytics.cheapestPrice > query.maxPrice)) {
            return false;
          }
          return true;
        });
        if (q.length >= 2) {
          db.searches.unshift({
            id: `src-${Date.now()}`,
            queryText: q,
            countryCode: query.country || "RW",
            resultsCount: results.length,
            searchedAt: (/* @__PURE__ */ new Date()).toISOString()
          });
          if (db.searches.length > 200) db.searches = db.searches.slice(0, 200);
          for (const item of results.slice(0, 5)) {
            item.product.searchCount += 1;
            for (const lst of item.listings) {
              lst.searchAppearances = (lst.searchAppearances ?? 0) + 1;
            }
          }
          this.saveDb(db);
        }
        results.sort((a, b) => {
          if (query.sort === "lowest_price") return (a.analytics.cheapestPrice ?? Number.MAX_SAFE_INTEGER) - (b.analytics.cheapestPrice ?? Number.MAX_SAFE_INTEGER);
          if (query.sort === "highest_price") return (b.analytics.cheapestPrice ?? 0) - (a.analytics.cheapestPrice ?? 0);
          if (query.sort === "newest") return b.product.createdAt.localeCompare(a.product.createdAt);
          return b.product.searchCount - a.product.searchCount;
        });
        return results;
      }
      async getProductDetail(idOrSlug, currency, country) {
        const db = this.getDb();
        const product = db.products.find((p) => p.id === idOrSlug || p.canonicalSlug === idOrSlug);
        if (!product) return null;
        product.viewCount += 1;
        this.saveDb(db);
        const allListings = db.listings.filter((l) => l.productId === product.id && l.isApproved);
        const listings = country ? allListings.filter((l) => isListingAvailableInCountry(l, country)) : allListings;
        const analytics = computePriceAnalytics(listings, currency, db.currencies, country);
        const history = db.priceHistory.filter((h) => h.productId === product.id && (!country || !h.countryCode || h.countryCode === country || listings.some((l) => l.id === h.listingId))).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
        const category = db.categories.find((c) => c.id === product.categoryId);
        const selectedCountry = country ? db.countries.find((c) => c.code === country) : db.countries.find((c) => c.code === "RW");
        const deliveryDestinations = db.deliveryDestinations.filter(
          (d) => d.isActive && (!country || d.countryCode === country)
        );
        return { product, category, listings, analytics, history, deliveryDestinations, selectedCountry };
      }
      async getPriceHistory(productId) {
        const db = this.getDb();
        const list = productId ? db.priceHistory.filter((h) => h.productId === productId) : db.priceHistory;
        return [...list].sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
      }
      async getTrends(currency, country) {
        const db = this.getDb();
        const approvedProducts = db.products.filter((p) => p.isApproved);
        const productSummaries = approvedProducts.map((p) => {
          const pListings = db.listings.filter(
            (l) => l.productId === p.id && l.isApproved && isListingAvailableInCountry(l, country)
          );
          const analytics = computePriceAnalytics(pListings, currency, db.currencies, country);
          const history = db.priceHistory.filter((h) => h.productId === p.id && (!country || h.countryCode === country || pListings.some((l) => l.id === h.listingId))).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
          let priceChangePercent = 0;
          if (history.length >= 2) {
            const oldest = history[0].normalizedRwf;
            const newest = history[history.length - 1].normalizedRwf;
            if (oldest > 0) priceChangePercent = Number(((newest - oldest) / oldest * 100).toFixed(1));
          }
          return { product: p, sellerCount: pListings.length, analytics, priceChangePercent };
        });
        const categoryDistribution = db.categories.map((cat) => {
          const count = approvedProducts.filter((p) => p.categoryId === cat.id).length;
          const listingsCount = db.listings.filter((l) => {
            const prod = approvedProducts.find((p) => p.id === l.productId);
            return prod?.categoryId === cat.id && isListingAvailableInCountry(l, country);
          }).length;
          return { category: cat.name, slug: cat.slug, products: count, listings: listingsCount };
        });
        return {
          mostSearched: [...productSummaries].sort((a, b) => b.product.searchCount - a.product.searchCount).slice(0, 6),
          decreasingPrices: [...productSummaries].filter((s) => s.priceChangePercent < 0).sort((a, b) => a.priceChangePercent - b.priceChangePercent),
          increasingPrices: [...productSummaries].filter((s) => s.priceChangePercent > 0).sort((a, b) => b.priceChangePercent - a.priceChangePercent),
          highCompetition: [...productSummaries].filter((s) => s.sellerCount >= 2).sort((a, b) => b.sellerCount - a.sellerCount),
          limitedAvailability: productSummaries.filter((s) => s.sellerCount === 1),
          newlyDiscovered: [...productSummaries].sort((a, b) => b.product.createdAt.localeCompare(a.product.createdAt)).slice(0, 5),
          categoryDistribution,
          recentSearches: db.searches.slice(0, 10),
          totals: {
            products: approvedProducts.length,
            listings: db.listings.filter((l) => l.isApproved && isListingAvailableInCountry(l, country)).length,
            activeConnectors: db.connectors.filter((c) => c.status === "active").length,
            totalSearches: approvedProducts.reduce((acc, p) => acc + p.searchCount, 0)
          }
        };
      }
      async getIntelligenceContextData() {
        const db = this.getDb();
        return {
          products: db.products,
          listings: db.listings,
          priceHistory: db.priceHistory,
          categories: db.categories,
          countries: db.countries,
          currencies: db.currencies,
          searches: db.searches,
          vendors: db.vendors
        };
      }
      async listBusinessIntelligencePlans() {
        const db = this.getDb();
        return db.businessIntelligencePlans.filter((p) => p.isActive);
      }
      async getUserBusinessIntelAccess(userId, userRole) {
        const db = this.getDb();
        if (userRole === "super_admin" || userRole === "admin") {
          return {
            hasAccess: true,
            accessReason: "admin",
            canExportCsv: true,
            planId: "bi-enterprise-intel",
            planName: "Administrator Governance Access",
            expiresAt: null,
            subscription: null,
            upgradeRequired: false
          };
        }
        const nowMs = Date.now();
        const activeSubs = db.businessIntelligenceSubscriptions.filter((s) => s.userId === userId && (s.status === "active" || s.status === "trialing")).filter((s) => !s.expiresAt || Date.parse(s.expiresAt) > nowMs).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
        for (const sub of activeSubs) {
          const plan = db.businessIntelligencePlans.find((p) => p.id === sub.planId);
          if (plan && plan.reportsEnabled) {
            return {
              hasAccess: true,
              accessReason: "bi_subscription",
              canExportCsv: plan.csvExportEnabled,
              planId: plan.id,
              planName: plan.name,
              expiresAt: sub.expiresAt,
              subscription: { ...sub, planName: plan.name },
              upgradeRequired: false
            };
          }
        }
        const vendor = db.vendors.find((v) => v.ownerUserId === userId);
        if (vendor && vendor.subscriptionStatus === "active") {
          const vendorPlan = db.subscriptionPlans.find((p) => p.id === vendor.subscriptionPlanId);
          if (vendorPlan && vendorPlan.monthlyPriceRwf > 0 && vendorPlan.marketIntelAccess) {
            return {
              hasAccess: true,
              accessReason: "vendor_paid_plan",
              canExportCsv: true,
              planId: vendorPlan.id,
              planName: `${vendorPlan.name} Merchant Plan`,
              expiresAt: null,
              subscription: null,
              upgradeRequired: false
            };
          }
        }
        return {
          hasAccess: false,
          accessReason: "none",
          canExportCsv: false,
          planId: "bi-free-preview",
          planName: "Market Explorer (Free Preview)",
          expiresAt: null,
          subscription: activeSubs[0] ?? null,
          upgradeRequired: true
        };
      }
      async subscribeBusinessIntelligence(input) {
        const db = this.getDb();
        const plan = db.businessIntelligencePlans.find((p) => p.id === input.planId && p.isActive);
        if (!plan) {
          throw new Error("Selected Business Intelligence plan was not found.");
        }
        const user = db.users.find((u) => u.id === input.userId);
        const now = /* @__PURE__ */ new Date();
        const durationDays = input.billingCycle === "annual" ? 365 : 30;
        const expiresAt = plan.monthlyPriceRwf > 0 ? new Date(now.getTime() + durationDays * 864e5).toISOString() : null;
        const existing = db.businessIntelligenceSubscriptions.find((s) => s.userId === input.userId);
        if (existing) {
          existing.planId = plan.id;
          existing.planName = plan.name;
          existing.organizationName = input.organizationName.trim() || user?.fullName || input.userEmail;
          existing.status = "active";
          existing.billingCycle = input.billingCycle;
          existing.paymentProvider = input.paymentProvider;
          existing.paymentReference = input.paymentReference ?? `BI-${Date.now()}`;
          existing.startedAt = now.toISOString();
          existing.expiresAt = expiresAt;
          existing.updatedAt = now.toISOString();
          this.addAudit(
            db,
            input.userEmail,
            "SUBSCRIBE_BUSINESS_INTEL",
            "bi_subscription",
            existing.id,
            `Subscribed to ${plan.name} (${input.billingCycle}) for "${existing.organizationName}".`
          );
          this.saveDb(db);
          return existing;
        }
        const sub = {
          id: `bisub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userId: input.userId,
          userEmail: user?.email ?? input.userEmail,
          userFullName: user?.fullName,
          planId: plan.id,
          planName: plan.name,
          organizationName: input.organizationName.trim() || user?.fullName || input.userEmail,
          status: "active",
          billingCycle: input.billingCycle,
          paymentProvider: input.paymentProvider,
          paymentReference: input.paymentReference ?? `BI-${Date.now()}`,
          startedAt: now.toISOString(),
          expiresAt,
          grantedByAdminEmail: null,
          createdAt: now.toISOString(),
          updatedAt: now.toISOString()
        };
        db.businessIntelligenceSubscriptions.unshift(sub);
        this.addAudit(
          db,
          input.userEmail,
          "SUBSCRIBE_BUSINESS_INTEL",
          "bi_subscription",
          sub.id,
          `Activated ${plan.name} (${input.billingCycle}) for "${sub.organizationName}".`
        );
        this.saveDb(db);
        return sub;
      }
      async adminListBusinessIntelligenceOverview() {
        const db = this.getDb();
        const userById = new Map(db.users.map((u) => [u.id, u]));
        const planById = new Map(db.businessIntelligencePlans.map((p) => [p.id, p]));
        return {
          plans: db.businessIntelligencePlans,
          subscriptions: db.businessIntelligenceSubscriptions.map((s) => {
            const u = userById.get(s.userId);
            const p = planById.get(s.planId);
            return {
              ...s,
              userEmail: s.userEmail ?? u?.email,
              userFullName: s.userFullName ?? u?.fullName,
              planName: s.planName ?? p?.name
            };
          }),
          exports: db.intelligenceReportExports.slice(0, 100)
        };
      }
      async adminUpdateBusinessIntelligenceSubscription(input) {
        const db = this.getDb();
        const user = db.users.find((u) => u.id === input.userId);
        if (!user) throw new Error("Target user not found.");
        const plan = db.businessIntelligencePlans.find((p) => p.id === input.planId);
        if (!plan) throw new Error("Business Intelligence plan not found.");
        const now = (/* @__PURE__ */ new Date()).toISOString();
        let sub = db.businessIntelligenceSubscriptions.find((s) => s.userId === input.userId);
        if (!sub) {
          sub = {
            id: `bisub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: user.id,
            userEmail: user.email,
            userFullName: user.fullName,
            planId: plan.id,
            planName: plan.name,
            organizationName: input.organizationName?.trim() || user.fullName,
            status: input.status,
            billingCycle: input.billingCycle ?? "monthly",
            paymentProvider: "Admin Grant",
            paymentReference: null,
            startedAt: now,
            expiresAt: input.expiresAt !== void 0 ? input.expiresAt : new Date(Date.now() + 90 * 864e5).toISOString(),
            grantedByAdminEmail: input.actorEmail,
            createdAt: now,
            updatedAt: now
          };
          db.businessIntelligenceSubscriptions.unshift(sub);
        } else {
          sub.planId = plan.id;
          sub.planName = plan.name;
          sub.status = input.status;
          if (input.organizationName !== void 0) sub.organizationName = input.organizationName.trim();
          if (input.billingCycle) sub.billingCycle = input.billingCycle;
          if (input.expiresAt !== void 0) sub.expiresAt = input.expiresAt;
          sub.grantedByAdminEmail = input.actorEmail;
          sub.updatedAt = now;
        }
        this.addAudit(
          db,
          input.actorEmail,
          "ADMIN_UPDATE_BI_SUBSCRIPTION",
          "bi_subscription",
          sub.id,
          `Set user=${user.email} plan=${plan.id} status=${input.status}.`
        );
        this.saveDb(db);
        return sub;
      }
      async recordIntelligenceReportExport(input) {
        const db = this.getDb();
        const entry = {
          id: `biexp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          userId: input.userId,
          actorEmail: input.actorEmail,
          reportType: input.reportType,
          countryCode: input.countryCode,
          currencyCode: input.currencyCode,
          dateFrom: input.dateFrom,
          dateTo: input.dateTo,
          rowCount: input.rowCount,
          exportedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        db.intelligenceReportExports.unshift(entry);
        db.intelligenceReportExports = db.intelligenceReportExports.slice(0, 250);
        this.addAudit(
          db,
          input.actorEmail,
          "EXPORT_BI_REPORT_CSV",
          "intelligence_report",
          input.reportType,
          `Exported CSV report=${input.reportType}, country=${input.countryCode}, currency=${input.currencyCode}, rows=${input.rowCount}.`
        );
        this.saveDb(db);
        return entry;
      }
      async getAdminCredentialHash() {
        return this.getDb().adminCredentialHash;
      }
      async claimSuperAdmin(input) {
        const db = this.getDb();
        if (db.adminCredentialHash) throw new Error("Super Admin access has already been claimed.");
        db.adminCredentialHash = input.passwordHash;
        let adminUser = db.users.find((u) => u.role === "super_admin");
        if (!adminUser) {
          adminUser = {
            id: "usr-super-admin",
            email: input.email,
            passwordHash: input.passwordHash,
            fullName: input.fullName,
            role: "super_admin",
            countryCode: "RW",
            preferredCurrency: "RWF",
            isActive: true,
            createdAt: (/* @__PURE__ */ new Date()).toISOString()
          };
          db.users.unshift(adminUser);
        } else {
          adminUser.email = input.email;
          adminUser.passwordHash = input.passwordHash;
          adminUser.fullName = input.fullName;
        }
        this.addAudit(db, input.email, "CLAIM_SUPER_ADMIN", "user", adminUser.id, "First-run Super Admin access claimed.");
        this.saveDb(db);
        return adminUser;
      }
      async ensureEnvAdminUser(email, passwordHash) {
        const db = this.getDb();
        let adminUser = db.users.find((u) => u.role === "super_admin");
        if (!adminUser) {
          adminUser = {
            id: "usr-super-admin",
            email,
            passwordHash,
            fullName: "Platform Super Admin",
            role: "super_admin",
            countryCode: "RW",
            preferredCurrency: "RWF",
            isActive: true,
            createdAt: (/* @__PURE__ */ new Date()).toISOString()
          };
          db.users.unshift(adminUser);
          this.saveDb(db);
        }
        return adminUser;
      }
      async getUserByEmail(email) {
        return this.getDb().users.find((u) => u.email.toLowerCase() === email.toLowerCase()) ?? null;
      }
      async getUserById(userId) {
        return this.getDb().users.find((u) => u.id === userId) ?? null;
      }
      async createUser(input) {
        const db = this.getDb();
        const user = {
          id: `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          email: input.email.toLowerCase(),
          passwordHash: input.passwordHash,
          fullName: input.fullName,
          role: input.role,
          countryCode: input.countryCode,
          preferredCurrency: "RWF",
          isActive: true,
          createdAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        db.users.push(user);
        this.saveDb(db);
        return user;
      }
      async getUserProfileData(userId) {
        const db = this.getDb();
        const user = db.users.find((u) => u.id === userId);
        if (!user) return null;
        const vendor = db.vendors.find((v) => v.ownerUserId === user.id) ?? null;
        const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) ?? null : null;
        return {
          user,
          favorites: db.favorites.filter((f) => f.userId === user.id),
          priceAlerts: db.priceAlerts.filter((a) => a.userId === user.id),
          notifications: db.notifications.filter((n) => n.userId === user.id),
          orders: db.orders.filter((o) => o.customerUserId === user.id),
          vendor,
          store,
          vendorOrders: vendor ? db.orders.filter((o) => o.vendorId === vendor.id) : []
        };
      }
      async toggleFavorite(userId, productId) {
        const db = this.getDb();
        if (!db.products.some((p) => p.id === productId)) throw new Error("Product not found.");
        const existingIdx = db.favorites.findIndex((f) => f.userId === userId && f.productId === productId);
        let saved = false;
        if (existingIdx >= 0) {
          db.favorites.splice(existingIdx, 1);
        } else {
          db.favorites.unshift({
            id: `fav-${Date.now()}`,
            userId,
            productId,
            createdAt: (/* @__PURE__ */ new Date()).toISOString()
          });
          saved = true;
        }
        this.saveDb(db);
        return { saved, favorites: db.favorites.filter((f) => f.userId === userId) };
      }
      async createPriceAlert(userId, productId, targetPrice, currencyCode) {
        const db = this.getDb();
        if (!db.products.some((p) => p.id === productId)) throw new Error("Product not found.");
        const alert = {
          id: `alt-${Date.now()}`,
          userId,
          productId,
          targetPrice,
          currencyCode,
          isActive: true,
          lastTriggeredAt: null,
          createdAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        db.priceAlerts.unshift(alert);
        this.saveDb(db);
        return { alert, priceAlerts: db.priceAlerts.filter((a) => a.userId === userId) };
      }
      async deletePriceAlert(userId, alertId) {
        const db = this.getDb();
        const idx = db.priceAlerts.findIndex((a) => a.id === alertId && a.userId === userId);
        if (idx === -1) return false;
        db.priceAlerts.splice(idx, 1);
        this.saveDb(db);
        return true;
      }
      async markNotificationsRead(userId) {
        const db = this.getDb();
        for (const n of db.notifications) if (n.userId === userId) n.isRead = true;
        this.saveDb(db);
      }
      async createAdminNotification(title, message) {
        const db = this.getDb();
        const admins = db.users.filter((u) => u.role === "admin" || u.role === "super_admin");
        const now = (/* @__PURE__ */ new Date()).toISOString();
        for (const admin of admins) {
          db.notifications.unshift({
            id: `notif-swp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            userId: admin.id,
            title,
            body: message,
            notificationType: "scan_alert",
            isRead: false,
            createdAt: now
          });
        }
        this.saveDb(db);
      }
      async createOrder(input) {
        const db = this.getDb();
        if (!db.settings.internalCheckoutEnabled) throw new Error("Internal marketplace checkout is currently disabled.");
        const orderItems = [];
        let subtotalRwf = 0;
        let primaryVendorId = "";
        for (const entry of input.items) {
          const listing = db.listings.find((l) => l.id === entry.listingId && l.isApproved);
          if (!listing) throw new Error(`Listing ${entry.listingId} not found.`);
          if (listing.purchaseChannel !== "internal_checkout") {
            throw new Error(`Listing "${listing.rawTitle}" is an external seller listing.`);
          }
          if (!Number.isInteger(entry.quantity) || entry.quantity < 1 || entry.quantity > 50) {
            throw new Error("Invalid item quantity.");
          }
          const store = db.stores.find((s) => s.id === listing.storeId);
          if (store && !primaryVendorId) primaryVendorId = store.vendorId;
          const unitPriceRwf = convertCurrency(listing.currentPrice, listing.currencyCode, "RWF", db.currencies);
          const lineTotal = unitPriceRwf * entry.quantity;
          subtotalRwf += lineTotal;
          const prod = db.products.find((p) => p.id === listing.productId);
          orderItems.push({
            listingId: listing.id,
            productName: prod?.name ?? listing.rawTitle,
            quantity: entry.quantity,
            unitPrice: unitPriceRwf,
            lineTotal
          });
        }
        const vendor = db.vendors.find((v) => v.id === primaryVendorId);
        const plan = db.subscriptionPlans.find((p) => p.id === vendor?.subscriptionPlanId);
        const rate = plan?.commissionRatePercent ?? db.settings.defaultCommissionPercent;
        const commissionAmount = Math.round(subtotalRwf * rate / 100);
        const newOrder = {
          id: `ord-${Date.now()}`,
          orderNumber: `RMH-${(/* @__PURE__ */ new Date()).getFullYear()}-${String(db.orders.length + 1001)}`,
          customerUserId: input.customerUserId,
          vendorId: primaryVendorId || "vnd-1",
          countryCode: input.countryCode ?? "RW",
          status: "pending",
          subtotalAmount: subtotalRwf,
          commissionAmount,
          totalAmount: subtotalRwf,
          currencyCode: "RWF",
          shippingAddress: input.shippingAddress,
          paymentProvider: input.paymentProvider,
          items: orderItems,
          createdAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        db.orders.unshift(newOrder);
        db.notifications.unshift({
          id: `ntf-${Date.now()}`,
          userId: input.customerUserId,
          title: `Order ${newOrder.orderNumber} Recorded`,
          body: `Total ${subtotalRwf.toLocaleString()} RWF via ${input.paymentProvider}.`,
          notificationType: "order_update",
          isRead: false,
          createdAt: (/* @__PURE__ */ new Date()).toISOString()
        });
        this.saveDb(db);
        return newOrder;
      }
      async reportListing(listingId, actorEmail, reason) {
        const db = this.getDb();
        const listing = db.listings.find((l) => l.id === listingId);
        if (!listing) return false;
        listing.isReported = true;
        listing.reportReason = reason;
        this.addAudit(db, actorEmail, "REPORT_LISTING", "listing", listing.id, reason);
        this.saveDb(db);
        return true;
      }
      async upsertVendorStore(input) {
        const db = this.getDb();
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const { country, currency } = resolveVendorCountryAndCurrency(
          input.countryCode,
          input.defaultCurrency,
          db.countries
        );
        const supportedCountries = input.supportedCountries?.length ? Array.from(/* @__PURE__ */ new Set([country.code, ...input.supportedCountries])) : [country.code];
        const deliveryDestinations = input.deliveryDestinations ?? [];
        const productCategoryIds = Array.isArray(input.productCategoryIds) ? input.productCategoryIds.filter((id) => db.categories.some((c) => c.id === id || c.slug === id)) : void 0;
        const existingVendor = db.vendors.find((v) => v.ownerUserId === input.ownerUserId);
        let vendor;
        if (!existingVendor) {
          const trialPlan = db.subscriptionPlans.find((p) => p.id === "plan-free-trial") ?? db.subscriptionPlans[0];
          const trialDays = trialPlan?.trialDays ?? 30;
          vendor = {
            id: `vnd-${Date.now()}`,
            ownerUserId: input.ownerUserId,
            businessName: input.businessName,
            registrationNumber: input.registrationNumber || "PENDING-REG",
            taxId: input.taxId || void 0,
            contactEmail: input.contactEmail || input.ownerEmail,
            contactPhone: input.contactPhone,
            countryCode: country.code,
            defaultCurrency: currency,
            supportedCountries,
            crossBorderEnabled: Boolean(input.crossBorderEnabled),
            city: input.city,
            businessAddress: input.businessAddress || "",
            productCategoryIds: productCategoryIds ?? [],
            logoUrl: input.logoUrl || void 0,
            verificationDocuments: input.verificationDocuments ?? [],
            verificationStatus: "pending",
            internalCheckoutEnabled: false,
            subscriptionPlanId: trialPlan?.id ?? "plan-free-trial",
            subscriptionStatus: trialDays > 0 ? "trial" : "active",
            trialEndsAt: trialDays > 0 ? new Date(Date.now() + trialDays * 864e5).toISOString() : null,
            createdAt: now
          };
          db.vendors.unshift(vendor);
        } else {
          vendor = existingVendor;
          vendor.businessName = input.businessName;
          vendor.registrationNumber = input.registrationNumber || vendor.registrationNumber;
          if (input.taxId !== void 0) vendor.taxId = input.taxId || void 0;
          if (input.contactEmail) vendor.contactEmail = input.contactEmail;
          vendor.contactPhone = input.contactPhone || vendor.contactPhone;
          vendor.city = input.city;
          if (input.businessAddress !== void 0) vendor.businessAddress = input.businessAddress;
          vendor.countryCode = country.code;
          vendor.defaultCurrency = currency;
          vendor.supportedCountries = supportedCountries;
          if (typeof input.crossBorderEnabled === "boolean") vendor.crossBorderEnabled = input.crossBorderEnabled;
          if (productCategoryIds !== void 0) vendor.productCategoryIds = productCategoryIds;
          if (input.logoUrl !== void 0) vendor.logoUrl = input.logoUrl || void 0;
          if (input.verificationDocuments !== void 0) vendor.verificationDocuments = input.verificationDocuments;
        }
        let store = db.stores.find((s) => s.vendorId === vendor.id);
        if (!store) {
          store = {
            id: `str-${Date.now()}`,
            vendorId: vendor.id,
            name: input.storeName,
            slug: `${input.storeName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString().slice(-4)}`,
            description: input.description,
            websiteUrl: input.websiteUrl,
            logoUrl: input.logoUrl || vendor.logoUrl,
            locationLabel: `${input.city}, ${country.code}`,
            businessAddress: input.businessAddress || vendor.businessAddress,
            contactEmail: input.contactEmail || vendor.contactEmail,
            contactPhone: input.contactPhone || vendor.contactPhone,
            countryCode: country.code,
            defaultCurrency: currency,
            deliveryDestinations,
            productCategoryIds: productCategoryIds ?? vendor.productCategoryIds ?? [],
            isActive: true,
            isApproved: canonicalizeVerificationStatus(vendor.verificationStatus) === "verified",
            approvedAt: canonicalizeVerificationStatus(vendor.verificationStatus) === "verified" ? now : null,
            createdAt: now
          };
          db.stores.unshift(store);
        } else {
          store.name = input.storeName;
          store.description = input.description;
          store.websiteUrl = input.websiteUrl;
          if (input.logoUrl !== void 0) store.logoUrl = input.logoUrl || void 0;
          store.locationLabel = `${input.city}, ${country.code}`;
          if (input.businessAddress !== void 0) store.businessAddress = input.businessAddress;
          if (input.contactEmail) store.contactEmail = input.contactEmail;
          if (input.contactPhone) store.contactPhone = input.contactPhone;
          store.countryCode = country.code;
          store.defaultCurrency = currency;
          if (input.deliveryDestinations) store.deliveryDestinations = deliveryDestinations;
          if (productCategoryIds !== void 0) store.productCategoryIds = productCategoryIds;
        }
        this.saveDb(db);
        return { vendor, store };
      }
      assertVendorPublishingAllowance(db, vendor, store, incomingCount = 1) {
        if (!vendor) {
          return { publishLiveImmediately: true, plan: db.subscriptionPlans[0] };
        }
        const policy = canVendorPublishProducts(vendor.verificationStatus);
        if (!policy.allowed) {
          throw new Error(`FORBIDDEN: ${policy.reason}`);
        }
        const plan = db.subscriptionPlans.find((p) => p.id === vendor.subscriptionPlanId) ?? db.subscriptionPlans[0];
        if (plan) {
          const currentCount = db.listings.filter(
            (l) => store && l.storeId === store.id || l.sellerId === vendor.id
          ).length;
          if (currentCount + incomingCount > plan.maxListings) {
            throw new Error(
              `PLAN_LIMIT: Your ${plan.name} plan allows up to ${plan.maxListings} products (currently ${currentCount}). Upgrade your subscription plan to publish more listings.`
            );
          }
        }
        return { publishLiveImmediately: policy.publishLiveImmediately, plan };
      }
      async createVendorProduct(input) {
        const db = this.getDb();
        const vendor = db.vendors.find((v) => v.ownerUserId === input.ownerUserId);
        const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) : db.stores[0];
        const { publishLiveImmediately, plan } = this.assertVendorPublishingAllowance(db, vendor, store, 1);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const sanitizedVariants = sanitizeProductVariants(input.variants, plan?.maxVariantsPerProduct ?? 10);
        let bestUncertain = null;
        let product = db.products.find((p) => {
          const m = computeProductMatchScore(p.name, input.name);
          if (m.compatible && !m.shouldGroup && m.needsHumanReview && !bestUncertain) {
            bestUncertain = { product: p, score: m };
          }
          return m.compatible && m.shouldGroup;
        });
        if (!product) {
          const cat = db.categories.find((c) => c.id === input.categoryId || c.slug === input.categoryId) ?? db.categories[0];
          const specs = { Brand: input.brand, Condition: input.condition };
          if (input.color) specs.Color = input.color;
          if (input.sizeLabel) specs.Size = input.sizeLabel;
          if (input.packaging) specs.Packaging = input.packaging;
          product = {
            id: `prd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            canonicalSlug: `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString().slice(-4)}`,
            name: input.name,
            brand: normalizeBrandName(input.brand, input.name) || input.brand,
            modelCode: input.modelCode || "VENDOR-SKU",
            gtin: input.gtin || void 0,
            color: input.color || void 0,
            sizeLabel: input.sizeLabel || void 0,
            packaging: input.packaging || void 0,
            normalizedSpecsKey: input.name.toLowerCase(),
            categoryId: cat?.id ?? input.categoryId,
            description: input.description,
            images: input.imageUrl ? [input.imageUrl] : [],
            specs,
            searchCount: 1,
            viewCount: 1,
            isApproved: true,
            createdAt: now,
            updatedAt: now
          };
          db.products.unshift(product);
        } else if (input.imageUrl && product.images.length === 0) {
          product.images = [input.imageUrl];
          product.updatedAt = now;
        }
        const sellerCountry = vendor?.countryCode ?? store?.countryCode ?? "RW";
        const availableCountries = input.availableCountries?.length ? input.availableCountries : vendor?.supportedCountries?.length ? vendor.supportedCountries : [sellerCountry];
        const deliveryDestinations = input.deliveryDestinations?.length ? input.deliveryDestinations : store?.deliveryDestinations ?? [];
        const listing = {
          id: `lst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          productId: product.id,
          sellerId: vendor?.id,
          marketplaceId: "mkt-vendor-portal",
          storeId: store?.id,
          sellerName: store?.name ?? vendor?.businessName ?? input.ownerEmail,
          sellerLocation: store?.locationLabel ?? "Kigali, Rwanda",
          countryCode: sellerCountry,
          sellerCountryCode: sellerCountry,
          availableCountries,
          deliveryDestinations,
          listingType: input.listingType ?? (availableCountries.length > 1 ? "cross_border" : "local_stock"),
          rawTitle: input.name,
          productUrl: input.productUrl,
          imageUrl: input.imageUrl || void 0,
          gtin: input.gtin || void 0,
          modelNumber: input.modelCode || void 0,
          color: input.color || void 0,
          sizeLabel: input.sizeLabel || void 0,
          packaging: input.packaging || void 0,
          variants: sanitizedVariants,
          condition: input.condition,
          availability: input.stockQuantity > 0 ? input.stockQuantity <= 3 ? "low_stock" : "in_stock" : "out_of_stock",
          stockQuantity: Math.max(0, Math.floor(input.stockQuantity)),
          currentPrice: input.price,
          originalPrice: null,
          currencyCode: input.currencyCode,
          dataProvenance: "verified_vendor",
          purchaseChannel: vendor?.internalCheckoutEnabled ? "internal_checkout" : "external_seller",
          isSponsored: false,
          isApproved: publishLiveImmediately,
          clickCount: 0,
          searchAppearances: 0,
          lastVerifiedAt: now,
          lastScannedAt: now,
          createdAt: now
        };
        db.listings.unshift(listing);
        db.priceHistory.push({
          id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          listingId: listing.id,
          productId: product.id,
          countryCode: sellerCountry,
          previousPrice: null,
          newPrice: input.price,
          price: input.price,
          originalCurrency: input.currencyCode,
          currencyCode: input.currencyCode,
          normalizedCurrency: "RWF",
          normalizedRwf: convertCurrency(input.price, input.currencyCode, "RWF", db.currencies),
          source: `${listing.sellerName} (Vendor Portal)`,
          availabilityBefore: null,
          availabilityAfter: listing.availability,
          recordedAt: now
        });
        let matchQueued = false;
        if (bestUncertain && bestUncertain.product.id !== product.id) {
          const uncertain = bestUncertain;
          db.productMatches.unshift({
            id: `mat-${Date.now()}`,
            canonicalProductId: uncertain.product.id,
            listingId: listing.id,
            candidateTitle: input.name,
            confidenceScore: uncertain.score.confidence,
            imageSimilarity: uncertain.score.imageSimilarity,
            matchMethod: "deterministic_spec",
            status: "pending_review",
            rationale: `Moderate confidence (${Math.round(uncertain.score.confidence * 100)}%) vs "${uncertain.product.name}"; queued for human review.`,
            createdAt: now
          });
          matchQueued = true;
        }
        this.saveDb(db);
        return { product, listing, matchQueued };
      }
      async importVendorCsv(input) {
        const db = this.getDb();
        const parsed = parseCsvListings(input.csvText);
        if (parsed.rows.length === 0) {
          throw new Error(parsed.errors[0] || "No valid rows found in CSV.");
        }
        const vendor = db.vendors.find((v) => v.ownerUserId === input.ownerUserId);
        const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) : db.stores[0];
        const { publishLiveImmediately, plan } = this.assertVendorPublishingAllowance(db, vendor, store, 0);
        if (vendor && plan && !plan.csvBulkImport) {
          throw new Error(`PLAN_LIMIT: CSV bulk import is not enabled on your ${plan.name} plan.`);
        }
        const sellerName = store?.name ?? vendor?.businessName ?? input.ownerEmail;
        const sellerCountry = vendor?.countryCode ?? store?.countryCode ?? "RW";
        const now = (/* @__PURE__ */ new Date()).toISOString();
        let importedCount = 0;
        let duplicatesSkipped = 0;
        const errors = [...parsed.errors];
        const currentCount = vendor ? db.listings.filter((l) => store && l.storeId === store.id || l.sellerId === vendor.id).length : 0;
        const maxListings = plan?.maxListings ?? 1e4;
        for (const row of parsed.rows) {
          if (vendor && currentCount + importedCount >= maxListings) {
            errors.push(`Reached ${plan?.name ?? "plan"} limit of ${maxListings} products; remaining rows skipped.`);
            break;
          }
          const dup = detectDuplicateListing(
            {
              marketplaceId: "mkt-vendor-portal",
              productUrl: row.productUrl,
              sellerName,
              rawTitle: row.title
            },
            db.listings
          );
          if (dup) {
            duplicatesSkipped += 1;
            continue;
          }
          let product = db.products.find((p) => {
            const m = computeProductMatchScore(p.name, row.title);
            return m.compatible && m.shouldGroup;
          });
          if (!product) {
            const cat = db.categories.find((c) => c.slug === row.categorySlug) ?? db.categories[0];
            product = {
              id: `prd-${Date.now()}-${importedCount}`,
              canonicalSlug: `${row.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString().slice(-4)}`,
              name: row.title,
              brand: normalizeBrandName(row.brand, row.title) || row.brand,
              modelCode: `CSV-${importedCount + 1}`,
              normalizedSpecsKey: row.title.toLowerCase(),
              categoryId: cat.id,
              description: row.description,
              images: [],
              specs: { Brand: row.brand, Import: "CSV Feed" },
              searchCount: 1,
              viewCount: 1,
              isApproved: true,
              createdAt: now,
              updatedAt: now
            };
            db.products.unshift(product);
          }
          const listingId = `lst-${Date.now()}-${importedCount}`;
          const availability = row.stockQuantity > 0 ? row.stockQuantity <= 3 ? "low_stock" : "in_stock" : "out_of_stock";
          db.listings.unshift({
            id: listingId,
            productId: product.id,
            sellerId: vendor?.id,
            marketplaceId: "mkt-vendor-portal",
            storeId: store?.id,
            sellerName,
            sellerLocation: store?.locationLabel ?? "Kigali, Rwanda",
            countryCode: sellerCountry,
            sellerCountryCode: sellerCountry,
            availableCountries: row.availableCountries?.length ? row.availableCountries : [sellerCountry],
            deliveryDestinations: row.deliveryDestinations?.length ? row.deliveryDestinations : store?.deliveryDestinations ?? [],
            listingType: row.listingType ?? "local_stock",
            rawTitle: row.title,
            productUrl: row.productUrl,
            condition: row.condition,
            availability,
            stockQuantity: row.stockQuantity,
            currentPrice: row.price,
            originalPrice: null,
            currencyCode: row.currencyCode,
            dataProvenance: "verified_vendor",
            purchaseChannel: vendor?.internalCheckoutEnabled ? "internal_checkout" : "external_seller",
            isSponsored: false,
            isApproved: publishLiveImmediately,
            clickCount: 0,
            searchAppearances: 0,
            variants: [],
            lastVerifiedAt: now,
            lastScannedAt: now,
            createdAt: now
          });
          db.priceHistory.push({
            id: `ph-${Date.now()}-${importedCount}`,
            listingId,
            productId: product.id,
            countryCode: sellerCountry,
            previousPrice: null,
            newPrice: row.price,
            price: row.price,
            originalCurrency: row.currencyCode,
            currencyCode: row.currencyCode,
            normalizedCurrency: "RWF",
            normalizedRwf: convertCurrency(row.price, row.currencyCode, "RWF", db.currencies),
            source: `${sellerName} (CSV Import)`,
            availabilityBefore: null,
            availabilityAfter: availability,
            recordedAt: now
          });
          importedCount += 1;
        }
        this.saveDb(db);
        return { importedCount, duplicatesSkipped, errors };
      }
      async updateVendorListing(input) {
        const db = this.getDb();
        const listing = db.listings.find((l) => l.id === input.listingId);
        if (!listing) throw new Error("Listing not found.");
        let maxVariants = 20;
        if (!input.isAdmin) {
          const vendor = db.vendors.find((v) => v.ownerUserId === input.actorUserId);
          const store = vendor ? db.stores.find((s) => s.vendorId === vendor.id) : null;
          if (!store || listing.storeId !== store.id && listing.sellerId !== vendor?.id) {
            throw new Error("FORBIDDEN: You can only modify your own store listings.");
          }
          if (vendor) {
            const policy = canVendorPublishProducts(vendor.verificationStatus);
            if (!policy.allowed) {
              throw new Error(`FORBIDDEN: ${policy.reason}`);
            }
            const plan = db.subscriptionPlans.find((p) => p.id === vendor.subscriptionPlanId);
            maxVariants = plan?.maxVariantsPerProduct ?? 10;
          }
        }
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const prevAvailability = listing.availability;
        const prevPrice = listing.currentPrice;
        let nextAvailability = listing.availability;
        if (input.stockQuantity !== void 0) {
          const qty = Math.max(0, Math.floor(input.stockQuantity));
          listing.stockQuantity = qty;
          nextAvailability = qty === 0 ? "out_of_stock" : qty <= 3 ? "low_stock" : "in_stock";
          listing.availability = nextAvailability;
        }
        if (input.imageUrl !== void 0) {
          listing.imageUrl = input.imageUrl || void 0;
          if (input.imageUrl) {
            const prod = db.products.find((p) => p.id === listing.productId);
            if (prod && prod.images.length === 0) {
              prod.images = [input.imageUrl];
            }
          }
        }
        if (input.variants !== void 0) {
          listing.variants = sanitizeProductVariants(input.variants, maxVariants);
        }
        const priceChanged = input.currentPrice !== void 0 && input.currentPrice !== prevPrice;
        const availChanged = nextAvailability !== prevAvailability;
        if (priceChanged || availChanged) {
          const nextPrice = input.currentPrice ?? prevPrice;
          if (priceChanged) {
            listing.originalPrice = prevPrice;
            listing.currentPrice = nextPrice;
          }
          db.priceHistory.push({
            id: `ph-${Date.now()}`,
            listingId: listing.id,
            productId: listing.productId,
            countryCode: listing.sellerCountryCode || listing.countryCode,
            previousPrice: prevPrice,
            newPrice: nextPrice,
            price: nextPrice,
            originalCurrency: listing.currencyCode,
            currencyCode: listing.currencyCode,
            normalizedCurrency: "RWF",
            normalizedRwf: convertCurrency(nextPrice, listing.currencyCode, "RWF", db.currencies),
            source: `${listing.sellerName} (Vendor Update)`,
            availabilityBefore: prevAvailability,
            availabilityAfter: nextAvailability,
            recordedAt: now
          });
          if (priceChanged) {
            for (const alert of db.priceAlerts) {
              if (alert.isActive && alert.productId === listing.productId) {
                const converted = convertCurrency(nextPrice, listing.currencyCode, alert.currencyCode, db.currencies);
                if (converted <= alert.targetPrice) {
                  alert.lastTriggeredAt = now;
                  db.notifications.unshift({
                    id: `ntf-${Date.now()}`,
                    userId: alert.userId,
                    title: `Price Drop Alert: ${listing.rawTitle}`,
                    body: `${listing.sellerName} lowered price to ${nextPrice.toLocaleString()} ${listing.currencyCode}.`,
                    notificationType: "price_drop",
                    isRead: false,
                    createdAt: now
                  });
                }
              }
            }
          }
        }
        listing.lastScannedAt = now;
        listing.lastVerifiedAt = now;
        this.saveDb(db);
        return listing;
      }
      async listVendorIntegrations(ownerUserId, isAdmin = false) {
        const db = this.getDb();
        if (isAdmin) return db.vendorIntegrations;
        const vendor = db.vendors.find((v) => v.ownerUserId === ownerUserId);
        if (!vendor) return [];
        return db.vendorIntegrations.filter((i) => i.vendorId === vendor.id);
      }
      async upsertVendorIntegration(input) {
        const db = this.getDb();
        const vendor = db.vendors.find((v) => v.ownerUserId === input.ownerUserId);
        if (!vendor) {
          throw new Error("Register your merchant profile before connecting a store feed.");
        }
        const store = db.stores.find((s) => s.vendorId === vendor.id);
        if (!store) {
          throw new Error("Store profile not found for this merchant.");
        }
        const policy = canVendorPublishProducts(vendor.verificationStatus);
        if (!policy.allowed) {
          throw new Error(`FORBIDDEN: ${policy.reason}`);
        }
        const plan = db.subscriptionPlans.find((p) => p.id === vendor.subscriptionPlanId);
        if (plan && plan.feedIntegrationsEnabled === false) {
          throw new Error(`PLAN_LIMIT: Store feed integrations require Professional, Enterprise, or Free Trial plan.`);
        }
        const normalizedUrl = normalizeMerchantIntegrationUrl(input.platform, input.endpointUrl);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const existing = input.id ? db.vendorIntegrations.find((i) => i.id === input.id && i.vendorId === vendor.id) : void 0;
        if (existing) {
          existing.platform = input.platform;
          existing.label = input.label.trim().slice(0, 120);
          existing.endpointUrl = normalizedUrl;
          existing.authHeaderEnv = input.authHeaderEnv?.trim() || void 0;
          existing.syncFrequencyMinutes = Math.max(30, Math.min(10080, Number(input.syncFrequencyMinutes ?? existing.syncFrequencyMinutes)));
          existing.isEnabled = input.isEnabled ?? existing.isEnabled;
          existing.updatedAt = now;
          this.saveDb(db);
          return existing;
        }
        const integration = {
          id: `vint-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          vendorId: vendor.id,
          storeId: store.id,
          platform: input.platform,
          label: input.label.trim().slice(0, 120),
          endpointUrl: normalizedUrl,
          authHeaderEnv: input.authHeaderEnv?.trim() || void 0,
          syncFrequencyMinutes: Math.max(30, Math.min(10080, Number(input.syncFrequencyMinutes ?? 720))),
          isEnabled: input.isEnabled ?? true,
          lastSyncAt: null,
          lastStatus: "never_synced",
          lastError: null,
          importedCount: 0,
          createdAt: now,
          updatedAt: now
        };
        db.vendorIntegrations.unshift(integration);
        this.addAudit(db, input.ownerEmail, "UPSERT_VENDOR_INTEGRATION", "vendor_integration", integration.id, `Configured ${integration.platform} integration "${integration.label}".`);
        this.saveDb(db);
        return integration;
      }
      async deleteVendorIntegration(integrationId, actorUserId, isAdmin) {
        const db = this.getDb();
        const idx = db.vendorIntegrations.findIndex((i) => i.id === integrationId);
        if (idx === -1) return false;
        if (!isAdmin) {
          const vendor = db.vendors.find((v) => v.ownerUserId === actorUserId);
          if (!vendor || db.vendorIntegrations[idx].vendorId !== vendor.id) {
            throw new Error("FORBIDDEN: You can only remove your own store integrations.");
          }
        }
        db.vendorIntegrations.splice(idx, 1);
        this.saveDb(db);
        return true;
      }
      async recordVendorIntegrationSync(input) {
        const db = this.getDb();
        const integration = db.vendorIntegrations.find((i) => i.id === input.integrationId);
        if (!integration) throw new Error("Store integration not found.");
        const vendor = db.vendors.find((v) => v.id === integration.vendorId);
        if (!vendor) throw new Error("Vendor profile not found.");
        if (!input.isAdmin && vendor.ownerUserId !== input.ownerUserId) {
          throw new Error("FORBIDDEN: You can only sync your own store integrations.");
        }
        const store = db.stores.find((s) => s.id === integration.storeId || s.vendorId === vendor.id);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        if (input.errorMessage) {
          integration.lastSyncAt = now;
          integration.lastStatus = "error";
          integration.lastError = input.errorMessage;
          integration.updatedAt = now;
          this.saveDb(db);
          return { integration, importedCount: 0, duplicatesSkipped: 0, errors: [input.errorMessage] };
        }
        const { publishLiveImmediately, plan } = this.assertVendorPublishingAllowance(db, vendor, store, 0);
        const maxListings = plan?.maxListings ?? 1e4;
        const currentCount = db.listings.filter((l) => store && l.storeId === store.id || l.sellerId === vendor.id).length;
        const sellerName = store?.name ?? vendor.businessName;
        const sellerCountry = vendor.countryCode;
        let importedCount = 0;
        let duplicatesSkipped = 0;
        const errors = [];
        for (const item of input.items) {
          if (currentCount + importedCount >= maxListings) {
            errors.push(`Reached ${plan?.name ?? "plan"} limit of ${maxListings} products.`);
            break;
          }
          const dup = detectDuplicateListing(
            {
              marketplaceId: `vendor-${integration.platform}`,
              productUrl: item.productUrl,
              sellerName,
              rawTitle: item.title
            },
            db.listings
          );
          if (dup) {
            duplicatesSkipped += 1;
            continue;
          }
          let product = db.products.find((p) => {
            const m = computeProductMatchScore(p.name, item.title);
            return m.compatible && m.shouldGroup;
          });
          if (!product) {
            const cat = db.categories.find((c) => c.slug === item.categorySlug || c.id === item.categorySlug) ?? db.categories[0];
            product = {
              id: `prd-${Date.now()}-${importedCount}-${Math.random().toString(36).slice(2, 4)}`,
              canonicalSlug: `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString().slice(-4)}`,
              name: item.title,
              brand: normalizeBrandName(item.brand, item.title) || item.brand,
              modelCode: `${integration.platform.toUpperCase()}-${importedCount + 1}`,
              normalizedSpecsKey: item.title.toLowerCase(),
              categoryId: cat.id,
              description: item.description,
              images: item.imageUrl ? [item.imageUrl] : [],
              specs: { Brand: item.brand, Source: integration.platform },
              searchCount: 1,
              viewCount: 1,
              isApproved: true,
              createdAt: now,
              updatedAt: now
            };
            db.products.unshift(product);
          }
          const availability = item.stockQuantity > 0 ? item.stockQuantity <= 3 ? "low_stock" : "in_stock" : "out_of_stock";
          const listingId = `lst-${Date.now()}-${importedCount}-${Math.random().toString(36).slice(2, 4)}`;
          db.listings.unshift({
            id: listingId,
            productId: product.id,
            sellerId: vendor.id,
            marketplaceId: `vendor-${integration.platform}`,
            storeId: store?.id,
            externalListingId: item.externalId,
            sellerName,
            sellerLocation: store?.locationLabel ?? `${vendor.city}, ${vendor.countryCode}`,
            countryCode: sellerCountry,
            sellerCountryCode: sellerCountry,
            availableCountries: vendor.supportedCountries?.length ? vendor.supportedCountries : [sellerCountry],
            deliveryDestinations: store?.deliveryDestinations ?? [],
            listingType: "authorized_feed",
            rawTitle: item.title,
            productUrl: item.productUrl,
            imageUrl: item.imageUrl,
            variants: sanitizeProductVariants(item.variants, plan?.maxVariantsPerProduct ?? 10),
            condition: item.condition,
            availability,
            stockQuantity: item.stockQuantity,
            currentPrice: item.price,
            originalPrice: null,
            currencyCode: item.currency,
            dataProvenance: "authorized_feed",
            purchaseChannel: vendor.internalCheckoutEnabled ? "internal_checkout" : "external_seller",
            isSponsored: false,
            isApproved: publishLiveImmediately,
            clickCount: 0,
            searchAppearances: 0,
            lastVerifiedAt: now,
            lastScannedAt: now,
            createdAt: now
          });
          db.priceHistory.push({
            id: `ph-${Date.now()}-${importedCount}-${Math.random().toString(36).slice(2, 4)}`,
            listingId,
            productId: product.id,
            countryCode: sellerCountry,
            previousPrice: null,
            newPrice: item.price,
            price: item.price,
            originalCurrency: item.currency,
            currencyCode: item.currency,
            normalizedCurrency: "RWF",
            normalizedRwf: convertCurrency(item.price, item.currency, "RWF", db.currencies),
            source: `${sellerName} (${integration.platform})`,
            availabilityBefore: null,
            availabilityAfter: availability,
            recordedAt: now
          });
          importedCount += 1;
        }
        integration.lastSyncAt = now;
        integration.lastStatus = "ok";
        integration.lastError = errors.length ? errors[0] : null;
        integration.importedCount = (integration.importedCount ?? 0) + importedCount;
        integration.updatedAt = now;
        this.addAudit(db, input.ownerEmail, "SYNC_VENDOR_INTEGRATION", "vendor_integration", integration.id, `Synced ${importedCount} products (${duplicatesSkipped} duplicates skipped) via ${integration.platform}.`);
        this.saveDb(db);
        return { integration, importedCount, duplicatesSkipped, errors };
      }
      async updateVendorSubscriptionPlan(ownerUserId, planId) {
        const db = this.getDb();
        const vendor = db.vendors.find((v) => v.ownerUserId === ownerUserId);
        if (!vendor) throw new Error("Register your business profile before selecting a subscription plan.");
        const plan = db.subscriptionPlans.find((p) => p.id === planId && p.isActive !== false);
        if (!plan) throw new Error("Subscription plan not found or inactive.");
        vendor.subscriptionPlanId = plan.id;
        vendor.subscriptionStatus = plan.tier === "free_trial" ? "trial" : "active";
        if (plan.tier === "free_trial" && !vendor.trialEndsAt) {
          vendor.trialEndsAt = new Date(Date.now() + (plan.trialDays ?? 30) * 864e5).toISOString();
        }
        this.addAudit(db, vendor.contactEmail, "CHANGE_VENDOR_PLAN", "vendor", vendor.id, `Switched subscription plan to ${plan.name}.`);
        this.saveDb(db);
        return vendor;
      }
      async getVendorAnalytics(ownerUserId) {
        const db = this.getDb();
        const vendor = db.vendors.find((v) => v.ownerUserId === ownerUserId);
        if (!vendor) return null;
        const store = db.stores.find((s) => s.vendorId === vendor.id) ?? null;
        const plan = db.subscriptionPlans.find((p) => p.id === vendor.subscriptionPlanId) ?? null;
        return buildVendorAnalyticsReport({
          vendor,
          store,
          plan,
          products: db.products,
          allListings: db.listings,
          currencies: db.currencies
        });
      }
      async recordListingClick(listingId) {
        const db = this.getDb();
        const listing = db.listings.find((l) => l.id === listingId);
        if (!listing) return false;
        listing.clickCount = (listing.clickCount ?? 0) + 1;
        this.saveDb(db);
        return true;
      }
      async listConnectors() {
        const db = this.getDb();
        return this.enrichConnectors(db);
      }
      async getConnector(connectorId) {
        const db = this.getDb();
        return this.enrichConnectors(db).find((c) => c.id === connectorId || c.slug === connectorId) ?? null;
      }
      async createConnector(input) {
        const db = this.getDb();
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const isPortal = input.accessMode === "vendor_portal";
        const defaultCompliance = {
          operationalStatus: "unknown",
          operationalNote: "Newly registered source awaiting verification.",
          hasOfficialApi: input.accessMode === "official_api",
          officialApiNote: input.accessMode === "official_api" ? "Official API configured by administrator." : "Unverified.",
          hasAffiliateProgram: false,
          affiliateProgramNote: "Not specified.",
          hasMerchantFeeds: ["authorized_feed", "xml_feed", "csv_import", "merchant_feed", "shopify_integration", "woocommerce_integration"].includes(input.accessMode),
          merchantFeedsNote: "Configured feed/integration channel.",
          writtenPermissionRequired: !isPortal,
          automatedCollectionPermitted: isPortal,
          imagesAndDescriptionsPolicy: isPortal ? "permitted" : "with_permission",
          referralUrlsPolicy: isPortal ? "permitted" : "with_permission",
          authorizationStatus: isPortal ? "authorized" : "awaiting_authorization",
          recommendedIntegrationPath: input.endpointUrl ? "Run an authorized test before enabling live synchronization." : "Confirm written authorization, configure an authorized endpoint URL, and test before activating.",
          lastReviewedAt: now
        };
        const compliance = input.compliance ? { ...defaultCompliance, ...input.compliance } : defaultCompliance;
        const connector = {
          id: `con-${Date.now()}`,
          slug: input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          name: input.name,
          baseUrl: input.baseUrl,
          endpointUrl: input.endpointUrl,
          countryCode: input.countryCode,
          accessMode: input.accessMode,
          status: isPortal ? "active" : input.endpointUrl ? "paused" : "unavailable",
          statusNote: isPortal ? "Direct merchant portal active." : input.endpointUrl ? "Configured by administrator. Test with authorised data before enabling." : "Awaiting written authorisation and feed/API endpoint.",
          robotsTxtRespected: true,
          scanIntervalMinutes: input.scanIntervalMinutes ?? 1440,
          maxProductsPerScan: input.maxProductsPerScan ?? 100,
          maxRequestsPerMinute: input.maxRequestsPerMinute ?? 10,
          autoRetry: input.autoRetry ?? true,
          maxRetries: input.maxRetries ?? 3,
          retryBackoffSeconds: input.retryBackoffSeconds ?? 15,
          isEnabled: isPortal,
          isDemoSource: Boolean(input.isDemoSource),
          importedProductCount: 0,
          authConfig: input.authConfig ?? { type: "none", configured: true },
          extractionConfig: input.extractionConfig ?? { format: "json_feed" },
          compliance,
          lastScanAt: null,
          lastSuccessAt: null,
          lastTestedAt: null,
          lastTestPassed: isPortal,
          lastError: null,
          consecutiveFailures: 0
        };
        db.connectors.push(connector);
        this.addAudit(db, input.actorEmail, "ADD_CONNECTOR", "connector", connector.id, `Added marketplace connector "${input.name}" (${input.countryCode}).`);
        this.saveDb(db);
        return connector;
      }
      async updateConnector(connectorId, actorEmail, patch) {
        const db = this.getDb();
        const connector = db.connectors.find((c) => c.id === connectorId);
        if (!connector) return null;
        if (patch.endpointUrl !== void 0 && connector.slug !== "rwanda-partner-feed") {
          connector.endpointUrl = patch.endpointUrl;
        }
        if (typeof patch.isEnabled === "boolean") connector.isEnabled = patch.isEnabled;
        if (patch.status !== void 0) connector.status = patch.status;
        if (patch.statusNote !== void 0) connector.statusNote = patch.statusNote;
        if (patch.scanIntervalMinutes !== void 0) connector.scanIntervalMinutes = patch.scanIntervalMinutes;
        if (patch.maxProductsPerScan !== void 0) connector.maxProductsPerScan = patch.maxProductsPerScan;
        if (patch.maxRequestsPerMinute !== void 0) connector.maxRequestsPerMinute = patch.maxRequestsPerMinute;
        if (typeof patch.autoRetry === "boolean") connector.autoRetry = patch.autoRetry;
        if (patch.maxRetries !== void 0) connector.maxRetries = patch.maxRetries;
        if (patch.retryBackoffSeconds !== void 0) connector.retryBackoffSeconds = patch.retryBackoffSeconds;
        if (typeof patch.isDemoSource === "boolean") connector.isDemoSource = patch.isDemoSource;
        if (patch.authConfig) connector.authConfig = patch.authConfig;
        if (patch.extractionConfig) connector.extractionConfig = patch.extractionConfig;
        if (patch.compliance) {
          connector.compliance = {
            operationalStatus: connector.compliance?.operationalStatus ?? "unknown",
            operationalNote: connector.compliance?.operationalNote ?? "",
            hasOfficialApi: connector.compliance?.hasOfficialApi ?? false,
            officialApiNote: connector.compliance?.officialApiNote ?? "",
            hasAffiliateProgram: connector.compliance?.hasAffiliateProgram ?? false,
            affiliateProgramNote: connector.compliance?.affiliateProgramNote ?? "",
            hasMerchantFeeds: connector.compliance?.hasMerchantFeeds ?? false,
            merchantFeedsNote: connector.compliance?.merchantFeedsNote ?? "",
            writtenPermissionRequired: connector.compliance?.writtenPermissionRequired ?? true,
            automatedCollectionPermitted: connector.compliance?.automatedCollectionPermitted ?? false,
            imagesAndDescriptionsPolicy: connector.compliance?.imagesAndDescriptionsPolicy ?? "with_permission",
            referralUrlsPolicy: connector.compliance?.referralUrlsPolicy ?? "with_permission",
            authorizationStatus: connector.compliance?.authorizationStatus ?? "awaiting_authorization",
            recommendedIntegrationPath: connector.compliance?.recommendedIntegrationPath ?? "",
            lastReviewedAt: (/* @__PURE__ */ new Date()).toISOString(),
            ...patch.compliance
          };
        }
        if (patch.lastTestedAt !== void 0) connector.lastTestedAt = patch.lastTestedAt;
        if (typeof patch.lastTestPassed === "boolean") connector.lastTestPassed = patch.lastTestPassed;
        if (patch.lastError !== void 0) connector.lastError = patch.lastError;
        if (!actorEmail.startsWith("system:")) {
          this.addAudit(db, actorEmail, "UPDATE_CONNECTOR", "connector", connector.id, `Updated connector "${connector.name}".`);
        }
        this.saveDb(db);
        return this.enrichConnectors(db).find((c) => c.id === connector.id) ?? connector;
      }
      async createScanJob(input) {
        const db = this.getDb();
        const job = {
          id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          connectorId: input.connectorId,
          connectorName: input.connectorName,
          status: "queued",
          triggerSource: input.triggerSource,
          attemptCount: 0,
          maxAttempts: input.maxAttempts,
          nextRetryAt: null,
          timeoutMs: input.timeoutMs,
          cancelRequested: false,
          productsDiscovered: 0,
          productsUpdated: 0,
          priceChangesDetected: 0,
          stockChangesDetected: 0,
          duplicatesSkipped: 0,
          unavailableMarked: 0,
          startedAt: (/* @__PURE__ */ new Date()).toISOString(),
          finishedAt: null,
          logs: []
        };
        db.scanJobs.unshift(job);
        if (db.scanJobs.length > 100) db.scanJobs = db.scanJobs.slice(0, 100);
        this.saveDb(db);
        return job;
      }
      async getScanJob(jobId) {
        return this.getDb().scanJobs.find((j) => j.id === jobId) ?? null;
      }
      async listDueScanJobs() {
        const now = Date.now();
        return this.getDb().scanJobs.filter(
          (j) => j.status === "queued" && (!j.nextRetryAt || new Date(j.nextRetryAt).getTime() <= now)
        );
      }
      async claimQueuedScanJob(jobId) {
        const db = this.getDb();
        const job = db.scanJobs.find((j) => j.id === jobId && j.status === "queued");
        if (!job) return null;
        job.status = "running";
        job.attemptCount += 1;
        job.startedAt = (/* @__PURE__ */ new Date()).toISOString();
        this.saveDb(db);
        return job;
      }
      async requestCancelScanJob(jobId, actorEmail) {
        const db = this.getDb();
        const job = db.scanJobs.find((j) => j.id === jobId);
        if (!job) return null;
        job.cancelRequested = true;
        if (job.status === "queued") {
          job.status = "cancelled";
          job.finishedAt = (/* @__PURE__ */ new Date()).toISOString();
        }
        this.addAudit(db, actorEmail, "CANCEL_SCAN_JOB", "scan_job", job.id, `Requested cancellation for scan job ${job.id}.`);
        this.saveDb(db);
        return job;
      }
      async saveScanJobOutcome(input) {
        const db = this.getDb();
        const jobIdx = db.scanJobs.findIndex((j) => j.id === input.job.id);
        if (jobIdx >= 0) db.scanJobs[jobIdx] = input.job;
        else db.scanJobs.unshift(input.job);
        const con = db.connectors.find((c) => c.id === input.job.connectorId);
        if (con) {
          con.status = input.connectorStatus;
          con.statusNote = input.connectorStatusNote;
          con.lastScanAt = input.job.finishedAt ?? (/* @__PURE__ */ new Date()).toISOString();
          con.lastError = input.lastError;
          con.lastSuccessAt = input.lastSuccessAt ?? con.lastSuccessAt;
          con.consecutiveFailures = input.consecutiveFailures;
        }
        this.saveDb(db);
        return input.job;
      }
      async applyScannedListingsBatch(input) {
        const db = this.getDb();
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const limit = Math.min(input.items.length, input.connector.maxProductsPerScan);
        let productsDiscovered = 0;
        let productsUpdated = 0;
        let priceChangesDetected = 0;
        let stockChangesDetected = 0;
        let duplicatesSkipped = 0;
        const logs = [];
        const pushLog = (level, message) => {
          logs.push({
            id: `slog-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            scanJobId: input.job.id,
            level,
            message,
            createdAt: now
          });
        };
        const seenExternalIds = /* @__PURE__ */ new Set();
        for (let i = 0; i < limit; i++) {
          const item = input.items[i];
          if (seenExternalIds.has(item.externalId)) {
            duplicatesSkipped += 1;
            continue;
          }
          seenExternalIds.add(item.externalId);
          const urlCheck = validateSafeExternalUrl(item.productUrl, { allowLocalhost: false });
          if (!urlCheck.valid) {
            pushLog("warn", `Skipped item "${item.title}": invalid URL (${urlCheck.reason}).`);
            continue;
          }
          const existingListing = db.listings.find(
            (l) => l.marketplaceId === input.connector.id && l.externalListingId === item.externalId
          );
          if (existingListing) {
            const prevPrice = existingListing.currentPrice;
            const prevAvail = existingListing.availability;
            existingListing.lastScannedAt = now;
            existingListing.availability = item.availability;
            if (item.imageUrl) existingListing.imageUrl = item.imageUrl;
            const priceChanged = prevPrice !== item.price;
            const stockChanged = prevAvail !== item.availability;
            if (priceChanged) {
              existingListing.originalPrice = prevPrice;
              existingListing.currentPrice = item.price;
              priceChangesDetected += 1;
            }
            if (stockChanged) {
              stockChangesDetected += 1;
            }
            if (priceChanged || stockChanged) {
              const rwfAmount2 = convertCurrency(item.price, item.currency, "RWF", db.currencies);
              db.priceHistory.push({
                id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                listingId: existingListing.id,
                productId: existingListing.productId,
                countryCode: existingListing.sellerCountryCode || item.countryCode,
                previousPrice: prevPrice,
                newPrice: item.price,
                price: item.price,
                originalCurrency: item.currency,
                currencyCode: item.currency,
                normalizedCurrency: "RWF",
                normalizedRwf: rwfAmount2,
                source: input.connector.name,
                availabilityBefore: prevAvail,
                availabilityAfter: item.availability,
                recordedAt: now
              });
              if (priceChanged) {
                for (const alert of db.priceAlerts) {
                  if (alert.isActive && alert.productId === existingListing.productId) {
                    const normalizedCurrent = convertCurrency(item.price, item.currency, alert.currencyCode, db.currencies);
                    if (normalizedCurrent <= alert.targetPrice) {
                      alert.lastTriggeredAt = now;
                      db.notifications.unshift({
                        id: `ntf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                        userId: alert.userId,
                        title: `Price Alert Triggered: ${item.title}`,
                        body: `${item.sellerName} listed at ${item.price.toLocaleString()} ${item.currency}.`,
                        notificationType: "price_drop",
                        isRead: false,
                        createdAt: now
                      });
                    }
                  }
                }
              }
            }
            existingListing.lastVerifiedAt = now;
            productsUpdated += 1;
            continue;
          }
          const dup = detectDuplicateListing(
            {
              marketplaceId: input.connector.id,
              externalListingId: item.externalId,
              productUrl: item.productUrl,
              sellerName: item.sellerName,
              rawTitle: item.title
            },
            db.listings
          );
          if (dup) {
            duplicatesSkipped += 1;
            continue;
          }
          let bestReviewCandidate = null;
          let matchedProduct = db.products.find((p) => {
            const score = computeProductMatchScore(p.name, item.title, {
              imageUrlA: p.images[0],
              imageUrlB: item.imageUrl
            });
            if (score.compatible && !score.shouldGroup && score.needsHumanReview && !bestReviewCandidate) {
              bestReviewCandidate = { product: p, score };
            }
            return score.compatible && score.shouldGroup;
          });
          if (!matchedProduct) {
            const category = db.categories.find((c) => c.slug === item.categorySlug) ?? db.categories[0];
            const slug = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${Date.now().toString().slice(-4)}`;
            matchedProduct = {
              id: `prd-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              canonicalSlug: slug,
              name: item.title,
              brand: normalizeBrandName(item.brand, item.title) || item.brand,
              modelCode: item.externalId,
              normalizedSpecsKey: item.title.toLowerCase(),
              categoryId: category.id,
              description: item.description,
              images: item.imageUrl ? [item.imageUrl] : [],
              specs: { Source: input.connector.name, Availability: item.availability },
              searchCount: 1,
              viewCount: 1,
              isApproved: true,
              createdAt: now,
              updatedAt: now
            };
            db.products.unshift(matchedProduct);
            productsDiscovered += 1;
          } else {
            productsUpdated += 1;
          }
          const newListingId = `lst-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          db.listings.unshift({
            id: newListingId,
            productId: matchedProduct.id,
            marketplaceId: input.connector.id,
            externalListingId: item.externalId,
            sellerName: item.sellerName,
            sellerLocation: item.sellerLocation,
            countryCode: item.countryCode,
            sellerCountryCode: item.countryCode,
            availableCountries: item.availableCountries?.length ? item.availableCountries : [item.countryCode],
            deliveryDestinations: item.deliveryDestinations ?? [],
            listingType: item.listingType ?? "authorized_feed",
            rawTitle: item.title,
            productUrl: item.productUrl,
            imageUrl: item.imageUrl,
            condition: item.condition,
            availability: item.availability,
            stockQuantity: null,
            currentPrice: item.price,
            originalPrice: null,
            currencyCode: item.currency,
            dataProvenance: input.connector.isDemoSource ? "demo_catalog" : "authorized_feed",
            purchaseChannel: "external_seller",
            isSponsored: false,
            isApproved: true,
            lastVerifiedAt: now,
            lastScannedAt: now,
            createdAt: now
          });
          const rwfAmount = convertCurrency(item.price, item.currency, "RWF", db.currencies);
          db.priceHistory.push({
            id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            listingId: newListingId,
            productId: matchedProduct.id,
            countryCode: item.countryCode,
            previousPrice: null,
            newPrice: item.price,
            price: item.price,
            originalCurrency: item.currency,
            currencyCode: item.currency,
            normalizedCurrency: "RWF",
            normalizedRwf: rwfAmount,
            source: input.connector.name,
            availabilityBefore: null,
            availabilityAfter: item.availability,
            recordedAt: now
          });
          if (bestReviewCandidate) {
            const rev = bestReviewCandidate;
            db.productMatches.unshift({
              id: `mat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
              canonicalProductId: rev.product.id,
              listingId: newListingId,
              candidateTitle: item.title,
              confidenceScore: rev.score.confidence,
              imageSimilarity: rev.score.imageSimilarity,
              matchMethod: "deterministic_spec",
              status: "pending_review",
              rationale: `Uncertain match (${Math.round(rev.score.confidence * 100)}%) with "${rev.product.name}"; requires human review.`,
              createdAt: now
            });
          }
        }
        this.saveDb(db);
        return {
          productsDiscovered,
          productsUpdated,
          priceChangesDetected,
          stockChangesDetected,
          duplicatesSkipped,
          unavailableMarked: 0,
          logs
        };
      }
      async getMarketBriefStats(country) {
        const db = this.getDb();
        const approvedProducts = db.products.filter((p) => p.isApproved);
        const topSearched = [...approvedProducts].sort((a, b) => b.searchCount - a.searchCount).slice(0, 4).map((p) => ({ name: p.name, searches: p.searchCount }));
        const priceDrops = approvedProducts.map((p) => {
          const hist = db.priceHistory.filter((h) => h.productId === p.id).sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
          if (hist.length < 2) return null;
          const oldest = hist[0].normalizedRwf;
          const newest = hist[hist.length - 1].normalizedRwf;
          const dropPercent = oldest > 0 ? Number(((oldest - newest) / oldest * 100).toFixed(1)) : 0;
          return dropPercent > 0 ? { name: p.name, dropPercent } : null;
        }).filter((x) => Boolean(x));
        return {
          country,
          totalProducts: approvedProducts.length,
          totalListings: db.listings.filter((l) => l.isApproved && isListingAvailableInCountry(l, country)).length,
          topSearched,
          priceDrops
        };
      }
      async getAdminOverview() {
        const db = this.getDb();
        return {
          users: db.users.map(toPublicUser),
          vendors: db.vendors,
          stores: db.stores,
          products: db.products,
          listings: db.listings,
          connectors: this.enrichConnectors(db),
          scanJobs: db.scanJobs,
          productMatches: db.productMatches,
          orders: db.orders,
          auditLogs: db.auditLogs,
          categories: db.categories,
          currencies: db.currencies,
          countries: db.countries,
          deliveryDestinations: db.deliveryDestinations,
          fxProviderConfig: db.fxProviderConfig,
          fxRateHistory: db.fxRateHistory,
          subscriptionPlans: db.subscriptionPlans,
          businessIntelligencePlans: db.businessIntelligencePlans,
          businessIntelligenceSubscriptions: db.businessIntelligenceSubscriptions,
          intelligenceReportExports: db.intelligenceReportExports,
          settings: db.settings
        };
      }
      async getVendorById(vendorId) {
        return this.getDb().vendors.find((v) => v.id === vendorId) ?? null;
      }
      async getListingById(listingId) {
        return this.getDb().listings.find((l) => l.id === listingId) ?? null;
      }
      async updateVendorStatus(vendorId, actorEmail, status, internalCheckoutEnabled, options) {
        const db = this.getDb();
        const vendor = db.vendors.find((v) => v.id === vendorId);
        if (!vendor) return null;
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const canonicalStatus = canonicalizeVerificationStatus(status);
        vendor.verificationStatus = canonicalStatus;
        vendor.verifiedByEmail = actorEmail;
        if (canonicalStatus === "verified") {
          vendor.verifiedAt = now;
        }
        if (options?.verificationNote !== void 0) {
          vendor.verificationNote = options.verificationNote.trim();
        }
        if (typeof internalCheckoutEnabled === "boolean") {
          vendor.internalCheckoutEnabled = internalCheckoutEnabled;
        }
        if (options?.subscriptionPlanId && db.subscriptionPlans.some((p) => p.id === options.subscriptionPlanId)) {
          vendor.subscriptionPlanId = options.subscriptionPlanId;
        }
        const store = db.stores.find((s) => s.vendorId === vendor.id);
        if (store) {
          const nextStoreApproved = typeof options?.storeApproved === "boolean" ? options.storeApproved : canonicalStatus === "verified";
          store.isApproved = nextStoreApproved;
          if (nextStoreApproved && !store.approvedAt) store.approvedAt = now;
        }
        for (const lst of db.listings) {
          if (lst.sellerId === vendor.id || store && lst.storeId === store.id) {
            if (canonicalStatus === "verified") {
              lst.isApproved = true;
            } else if (canonicalStatus === "suspended" || canonicalStatus === "rejected") {
              lst.isApproved = false;
            }
          }
        }
        this.addAudit(
          db,
          actorEmail,
          "UPDATE_VENDOR_STATUS",
          "vendor",
          vendor.id,
          `Set status=${canonicalStatus}, storeApproved=${store?.isApproved ?? false}, checkout=${vendor.internalCheckoutEnabled}${options?.verificationNote ? `, note="${options.verificationNote}"` : ""}.`
        );
        this.saveDb(db);
        return vendor;
      }
      async updateSubscriptionPlanConfig(planId, actorEmail, patch) {
        const db = this.getDb();
        const plan = db.subscriptionPlans.find((p) => p.id === planId);
        if (!plan) return null;
        if (patch.name !== void 0 && patch.name.trim()) plan.name = patch.name.trim();
        if (patch.targetAudience !== void 0) plan.targetAudience = patch.targetAudience.trim();
        if (patch.monthlyPriceRwf !== void 0 && Number.isFinite(patch.monthlyPriceRwf) && patch.monthlyPriceRwf >= 0) {
          plan.monthlyPriceRwf = Math.round(patch.monthlyPriceRwf);
        }
        if (patch.maxListings !== void 0 && Number.isFinite(patch.maxListings) && patch.maxListings >= 1) {
          plan.maxListings = Math.floor(patch.maxListings);
        }
        if (patch.listingVisibility !== void 0) plan.listingVisibility = patch.listingVisibility;
        if (typeof patch.csvBulkImport === "boolean") plan.csvBulkImport = patch.csvBulkImport;
        if (typeof patch.feedIntegrationsEnabled === "boolean") plan.feedIntegrationsEnabled = patch.feedIntegrationsEnabled;
        if (typeof patch.marketIntelAccess === "boolean") plan.marketIntelAccess = patch.marketIntelAccess;
        if (patch.maxVariantsPerProduct !== void 0 && Number.isFinite(patch.maxVariantsPerProduct) && patch.maxVariantsPerProduct >= 1) {
          plan.maxVariantsPerProduct = Math.floor(patch.maxVariantsPerProduct);
        }
        if (patch.trialDays !== void 0 && Number.isFinite(patch.trialDays) && patch.trialDays >= 0) {
          plan.trialDays = Math.floor(patch.trialDays);
        }
        if (patch.commissionRatePercent !== void 0 && Number.isFinite(patch.commissionRatePercent) && patch.commissionRatePercent >= 0) {
          plan.commissionRatePercent = Number(patch.commissionRatePercent);
        }
        if (typeof patch.isActive === "boolean") plan.isActive = patch.isActive;
        this.addAudit(
          db,
          actorEmail,
          "UPDATE_SUBSCRIPTION_PLAN",
          "subscription_plan",
          plan.id,
          `Updated ${plan.name}: maxListings=${plan.maxListings}, visibility=${plan.listingVisibility ?? "standard"}, price=${plan.monthlyPriceRwf} RWF.`
        );
        this.saveDb(db);
        return plan;
      }
      async updateUserAccount(userId, actorEmail, patch) {
        const db = this.getDb();
        const target = db.users.find((u) => u.id === userId);
        if (!target) return null;
        if (typeof patch.isActive === "boolean") target.isActive = patch.isActive;
        if (patch.role && ["customer", "vendor", "market_researcher", "admin"].includes(patch.role)) {
          target.role = patch.role;
        }
        this.addAudit(db, actorEmail, "UPDATE_USER", "user", target.id, `Updated role=${target.role}, active=${target.isActive}.`);
        this.saveDb(db);
        return toPublicUser(target);
      }
      async setUserCountryScopes(userId, actorEmail, scopes) {
        const db = this.getDb();
        const target = db.users.find((u) => u.id === userId);
        if (!target) return null;
        db.adminCountryScopes = db.adminCountryScopes.filter((s) => s.userId !== target.id);
        const nextScopes = scopes.map((s) => ({
          userId: target.id,
          countryCode: s.countryCode === "*" ? "*" : String(s.countryCode).toUpperCase(),
          canManageSettings: Boolean(s.canManageSettings),
          canModerateListings: Boolean(s.canModerateListings),
          canVerifyVendors: Boolean(s.canVerifyVendors),
          canManageConnectors: Boolean(s.canManageConnectors)
        }));
        db.adminCountryScopes.push(...nextScopes);
        target.countryScopes = nextScopes;
        this.addAudit(
          db,
          actorEmail,
          "UPDATE_ADMIN_COUNTRY_SCOPES",
          "user",
          target.id,
          `Assigned country scopes: ${nextScopes.map((s) => s.countryCode).join(", ") || "none"}.`
        );
        this.saveDb(db);
        return toPublicUser(target);
      }
      async moderateListing(listingId, actorEmail, patch) {
        const db = this.getDb();
        const listing = db.listings.find((l) => l.id === listingId);
        if (!listing) return null;
        if (typeof patch.isApproved === "boolean") listing.isApproved = patch.isApproved;
        if (typeof patch.isSponsored === "boolean") listing.isSponsored = patch.isSponsored;
        if (typeof patch.isReported === "boolean") listing.isReported = patch.isReported;
        this.addAudit(db, actorEmail, "MODERATE_LISTING", "listing", listing.id, `Approved=${listing.isApproved}, Sponsored=${listing.isSponsored}.`);
        this.saveDb(db);
        return listing;
      }
      async decideProductMatch(matchId, actorEmail, status) {
        const db = this.getDb();
        const match = db.productMatches.find((m) => m.id === matchId);
        if (!match) return null;
        match.status = status;
        match.reviewedByEmail = actorEmail;
        match.reviewedAt = (/* @__PURE__ */ new Date()).toISOString();
        if (status === "approved") {
          const listing = db.listings.find((l) => l.id === match.listingId);
          if (listing) listing.productId = match.canonicalProductId;
        }
        this.addAudit(db, actorEmail, "REVIEW_PRODUCT_MATCH", "product_match", match.id, `Marked match ${status}.`);
        this.saveDb(db);
        return match;
      }
      async createCategory(actorEmail, name) {
        const db = this.getDb();
        const cat = {
          id: `cat-${Date.now()}`,
          slug: name.toLowerCase().replace(/[^a-z0-9]+/g, "-"),
          name,
          sortOrder: db.categories.length + 1
        };
        db.categories.push(cat);
        this.addAudit(db, actorEmail, "CREATE_CATEGORY", "category", cat.id, `Created category "${name}".`);
        this.saveDb(db);
        return cat;
      }
      async updateCountryConfig(actorEmail, countryCode, patch) {
        const db = this.getDb();
        const code = String(countryCode).toUpperCase();
        let country = db.countries.find((c) => c.code === code);
        if (!country) {
          const defaultCurrency = patch.defaultCurrency ?? "USD";
          country = {
            code,
            name: patch.name?.trim() || code,
            defaultCurrency,
            supportedCurrencies: patch.supportedCurrencies?.length ? patch.supportedCurrencies : [defaultCurrency, "USD"],
            isEnabled: patch.isEnabled ?? true,
            launchPhase: patch.launchPhase?.trim() || "Africa Market Expansion",
            dialCode: patch.dialCode?.trim() || "+250",
            sortOrder: db.countries.length + 1,
            taxConfig: {
              vatRatePercent: patch.taxConfig?.vatRatePercent ?? 18,
              importDutyPercent: patch.taxConfig?.importDutyPercent ?? 25,
              clearingFeeUsd: patch.taxConfig?.clearingFeeUsd ?? 15,
              taxLabel: patch.taxConfig?.taxLabel ?? "VAT"
            },
            deliveryNotes: patch.deliveryNotes ?? ""
          };
          db.countries.push(country);
          this.addAudit(db, actorEmail, "CREATE_COUNTRY", "country", code, `Added new market ${country.name} (${country.defaultCurrency}).`);
        } else {
          if (patch.name?.trim()) country.name = patch.name.trim();
          if (patch.defaultCurrency) {
            country.defaultCurrency = patch.defaultCurrency;
            if (!country.supportedCurrencies.includes(patch.defaultCurrency)) {
              country.supportedCurrencies = [patch.defaultCurrency, ...country.supportedCurrencies];
            }
          }
          if (patch.supportedCurrencies?.length) country.supportedCurrencies = patch.supportedCurrencies;
          if (typeof patch.isEnabled === "boolean" && code !== "RW") country.isEnabled = patch.isEnabled;
          if (patch.launchPhase?.trim()) country.launchPhase = patch.launchPhase.trim();
          if (patch.dialCode?.trim()) country.dialCode = patch.dialCode.trim();
          if (typeof patch.deliveryNotes === "string") country.deliveryNotes = patch.deliveryNotes;
          if (patch.taxConfig) {
            country.taxConfig = {
              ...country.taxConfig,
              ...patch.taxConfig
            };
          }
          this.addAudit(db, actorEmail, "UPDATE_COUNTRY", "country", code, `Updated ${country.name} (${country.defaultCurrency}, enabled=${country.isEnabled}).`);
        }
        this.saveDb(db);
        return country;
      }
      async upsertDeliveryDestination(actorEmail, input) {
        const db = this.getDb();
        let dest = input.id ? db.deliveryDestinations.find((d) => d.id === input.id) : void 0;
        if (!dest) {
          dest = {
            id: `dst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
            countryCode: input.countryCode,
            cityOrZone: input.cityOrZone.trim(),
            regionType: input.regionType ?? "domestic",
            baseShippingFee: Number.isFinite(input.baseShippingFee) ? Number(input.baseShippingFee) : 0,
            currencyCode: input.currencyCode ?? db.countries.find((c) => c.code === input.countryCode)?.defaultCurrency ?? "USD",
            estimatedDaysMin: Number.isFinite(input.estimatedDaysMin) ? Number(input.estimatedDaysMin) : 1,
            estimatedDaysMax: Number.isFinite(input.estimatedDaysMax) ? Number(input.estimatedDaysMax) : 3,
            carrierName: input.carrierName?.trim() || "Regional Express Logistics",
            cashOnDelivery: Boolean(input.cashOnDelivery),
            isActive: input.isActive ?? true
          };
          db.deliveryDestinations.push(dest);
          this.addAudit(db, actorEmail, "CREATE_DELIVERY_DESTINATION", "delivery_destination", dest.id, `Added zone "${dest.cityOrZone}" (${dest.countryCode}).`);
        } else {
          if (input.cityOrZone) dest.cityOrZone = input.cityOrZone.trim();
          if (input.countryCode) dest.countryCode = input.countryCode;
          if (input.regionType) dest.regionType = input.regionType;
          if (input.baseShippingFee !== void 0) dest.baseShippingFee = Number(input.baseShippingFee);
          if (input.currencyCode) dest.currencyCode = input.currencyCode;
          if (input.estimatedDaysMin !== void 0) dest.estimatedDaysMin = Number(input.estimatedDaysMin);
          if (input.estimatedDaysMax !== void 0) dest.estimatedDaysMax = Number(input.estimatedDaysMax);
          if (input.carrierName !== void 0) dest.carrierName = input.carrierName.trim();
          if (typeof input.cashOnDelivery === "boolean") dest.cashOnDelivery = input.cashOnDelivery;
          if (typeof input.isActive === "boolean") dest.isActive = input.isActive;
          this.addAudit(db, actorEmail, "UPDATE_DELIVERY_DESTINATION", "delivery_destination", dest.id, `Updated zone "${dest.cityOrZone}".`);
        }
        this.saveDb(db);
        return dest;
      }
      async deleteDeliveryDestination(actorEmail, destinationId) {
        const db = this.getDb();
        const idx = db.deliveryDestinations.findIndex((d) => d.id === destinationId);
        if (idx === -1) return false;
        const [removed] = db.deliveryDestinations.splice(idx, 1);
        this.addAudit(db, actorEmail, "DELETE_DELIVERY_DESTINATION", "delivery_destination", destinationId, `Removed zone "${removed.cityOrZone}".`);
        this.saveDb(db);
        return true;
      }
      async getFxState() {
        const db = this.getDb();
        return {
          fxProviderConfig: db.fxProviderConfig,
          currencies: db.currencies,
          fxRateHistory: db.fxRateHistory
        };
      }
      async updateFxProviderConfig(actorEmail, patch) {
        const db = this.getDb();
        if (patch.providerName?.trim()) db.fxProviderConfig.providerName = patch.providerName.trim();
        if (patch.endpointUrl?.trim()) db.fxProviderConfig.endpointUrl = patch.endpointUrl.trim();
        if (patch.baseCurrency) db.fxProviderConfig.baseCurrency = patch.baseCurrency;
        if (patch.refreshIntervalMinutes !== void 0 && Number.isFinite(patch.refreshIntervalMinutes)) {
          db.fxProviderConfig.refreshIntervalMinutes = Math.max(5, Math.floor(patch.refreshIntervalMinutes));
        }
        if (patch.authHeaderEnv !== void 0) {
          db.fxProviderConfig.authHeaderEnv = patch.authHeaderEnv.trim() || void 0;
        }
        if (typeof patch.isEnabled === "boolean") db.fxProviderConfig.isEnabled = patch.isEnabled;
        this.addAudit(db, actorEmail, "UPDATE_FX_PROVIDER", "fx_provider", db.fxProviderConfig.id, `Configured FX provider "${db.fxProviderConfig.providerName}".`);
        this.saveDb(db);
        return db.fxProviderConfig;
      }
      async applySyncedFxRates(actorEmail, input) {
        const db = this.getDb();
        if (input.currencies?.length) {
          db.currencies = input.currencies;
        }
        if (input.historyEntries?.length) {
          db.fxRateHistory = [...input.historyEntries, ...db.fxRateHistory].slice(0, 140);
        }
        db.fxProviderConfig.lastStatus = input.status;
        db.fxProviderConfig.lastError = input.error;
        if (input.syncedAt) {
          db.fxProviderConfig.lastSyncAt = input.syncedAt;
        }
        this.addAudit(
          db,
          actorEmail,
          "SYNC_FX_RATES",
          "fx_provider",
          db.fxProviderConfig.id,
          input.error ? `FX sync failed: ${input.error}` : `Synced ${input.historyEntries?.length ?? 0} FX rates.`
        );
        this.saveDb(db);
        return {
          fxProviderConfig: db.fxProviderConfig,
          currencies: db.currencies,
          fxRateHistory: db.fxRateHistory
        };
      }
      async updateSystemSettings(actorEmail, patch) {
        const db = this.getDb();
        if (patch.defaultCommissionPercent !== void 0) db.settings.defaultCommissionPercent = patch.defaultCommissionPercent;
        if (typeof patch.internalCheckoutEnabled === "boolean") db.settings.internalCheckoutEnabled = patch.internalCheckoutEnabled;
        if (typeof patch.sponsoredPlacementEnabled === "boolean") db.settings.sponsoredPlacementEnabled = patch.sponsoredPlacementEnabled;
        if (typeof patch.schedulerEnabled === "boolean") db.settings.schedulerEnabled = patch.schedulerEnabled;
        if (typeof patch.activeAdBannerText === "string") db.settings.activeAdBannerText = patch.activeAdBannerText.slice(0, 220);
        if (patch.toggleCountryCode) {
          const country = db.countries.find((c) => c.code === patch.toggleCountryCode);
          if (country && country.code !== "RW") country.isEnabled = !country.isEnabled;
        }
        if (patch.currencyRateUpdate) {
          const curr = db.currencies.find((c) => c.code === patch.currencyRateUpdate.code);
          if (curr && Number.isFinite(patch.currencyRateUpdate.rateFromRwf) && patch.currencyRateUpdate.rateFromRwf > 0) {
            curr.rateFromRwf = patch.currencyRateUpdate.rateFromRwf;
            curr.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
          }
        }
        this.addAudit(db, actorEmail, "UPDATE_SYSTEM_SETTINGS", "system", "settings", "Updated platform governance settings.");
        this.saveDb(db);
        return { settings: db.settings, countries: db.countries, currencies: db.currencies };
      }
      async appendAuditLog(actorEmail, action, targetType, targetId, details) {
        const db = this.getDb();
        this.addAudit(db, actorEmail, action, targetType, targetId, details);
        this.saveDb(db);
      }
    };
  }
});

// server/repositories/postgres.ts
function iso(v) {
  if (!v) return (/* @__PURE__ */ new Date()).toISOString();
  if (v instanceof Date) return v.toISOString();
  return String(v);
}
function mapPgVendorRow(r, ownerExtId) {
  const countryCode = String(r.country_code || "RW");
  return {
    id: String(r.external_id || r.id),
    ownerUserId: ownerExtId,
    businessName: String(r.business_name),
    registrationNumber: String(r.registration_number || ""),
    taxId: r.tax_id ? String(r.tax_id) : void 0,
    contactEmail: String(r.contact_email || ""),
    contactPhone: String(r.contact_phone || ""),
    countryCode,
    defaultCurrency: r.default_currency ? String(r.default_currency) : void 0,
    supportedCountries: Array.isArray(r.supported_countries) ? r.supported_countries : [countryCode],
    crossBorderEnabled: Boolean(r.cross_border_enabled),
    city: String(r.city || ""),
    businessAddress: r.business_address ? String(r.business_address) : void 0,
    productCategoryIds: Array.isArray(r.product_categories_json) ? r.product_categories_json : [],
    logoUrl: r.logo_url ? String(r.logo_url) : void 0,
    verificationDocuments: Array.isArray(r.verification_documents_json) ? r.verification_documents_json : [],
    verificationStatus: canonicalizeVerificationStatus(r.verification_status),
    verificationNote: r.verification_note ? String(r.verification_note) : void 0,
    verifiedAt: r.verified_at ? iso(r.verified_at) : null,
    verifiedByEmail: r.verified_by_email ? String(r.verified_by_email) : null,
    internalCheckoutEnabled: Boolean(r.internal_checkout_enabled),
    subscriptionPlanId: String(r.subscription_plan_id || "plan-free-trial"),
    subscriptionStatus: r.subscription_status ?? "active",
    trialEndsAt: r.trial_ends_at ? iso(r.trial_ends_at) : null,
    createdAt: iso(r.created_at)
  };
}
function mapPgStoreRow(r, vendorExtId) {
  return {
    id: String(r.external_id || r.id),
    vendorId: vendorExtId,
    name: String(r.name),
    slug: String(r.slug),
    description: String(r.description || ""),
    websiteUrl: String(r.website_url || ""),
    logoUrl: r.logo_url ? String(r.logo_url) : void 0,
    locationLabel: String(r.location_label || ""),
    businessAddress: r.business_address ? String(r.business_address) : void 0,
    contactEmail: r.contact_email ? String(r.contact_email) : void 0,
    contactPhone: r.contact_phone ? String(r.contact_phone) : void 0,
    countryCode: String(r.country_code || "RW"),
    defaultCurrency: r.default_currency ? String(r.default_currency) : void 0,
    deliveryDestinations: Array.isArray(r.delivery_destinations) ? r.delivery_destinations : [],
    productCategoryIds: Array.isArray(r.product_categories_json) ? r.product_categories_json : [],
    isActive: Boolean(r.is_active),
    isApproved: r.is_approved === void 0 ? true : Boolean(r.is_approved),
    approvedAt: r.approved_at ? iso(r.approved_at) : null,
    createdAt: iso(r.created_at)
  };
}
function mapPgPlanRow(r) {
  return {
    id: String(r.id),
    tier: r.tier ?? "basic",
    name: String(r.name),
    targetAudience: String(r.target_audience || ""),
    monthlyPriceRwf: Number(r.monthly_price_rwf ?? 0),
    maxListings: Number(r.max_listings ?? 25),
    listingVisibility: r.listing_visibility ?? "standard",
    csvBulkImport: Boolean(r.csv_bulk_import),
    feedIntegrationsEnabled: r.feed_integrations_enabled === void 0 ? false : Boolean(r.feed_integrations_enabled),
    marketIntelAccess: Boolean(r.market_intel_access),
    maxVariantsPerProduct: Number(r.max_variants_per_product ?? 5),
    trialDays: Number(r.trial_days ?? 0),
    commissionRatePercent: Number(r.commission_rate_percent ?? 4),
    isActive: r.is_active === void 0 ? true : Boolean(r.is_active)
  };
}
var PostgresRepository;
var init_postgres = __esm({
  "server/repositories/postgres.ts"() {
    init_auth();
    init_pool();
    init_domain();
    init_unified_publisher();
    init_vendor_portal();
    init_seed();
    PostgresRepository = class {
      constructor() {
        this.mode = "postgresql";
      }
      async healthCheck() {
        const ping = await pingPostgres();
        return { ok: ping.ok, mode: this.mode, latencyMs: ping.latencyMs, error: ping.error };
      }
      async getCurrenciesTx(client) {
        const sql = `
      SELECT c.code, c.name, c.symbol, c.decimal_places, COALESCE(e.rate, 1)::float8 AS rate,
             COALESCE(e.source, 'Reference') AS source, COALESCE(e.fetched_at, NOW()) AS updated_at
      FROM currencies c
      LEFT JOIN exchange_rates e ON e.base_currency = 'RWF' AND e.quote_currency = c.code
      WHERE c.is_active = TRUE
      ORDER BY CASE c.code WHEN 'RWF' THEN 1 WHEN 'USD' THEN 2 ELSE 3 END, c.code
    `;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        return res.rows.map((r) => ({
          code: r.code,
          name: String(r.name),
          symbol: String(r.symbol),
          decimalPlaces: Number(r.decimal_places),
          rateFromRwf: Number(r.rate),
          source: String(r.source),
          updatedAt: iso(r.updated_at)
        }));
      }
      async getCountriesTx(client) {
        const sql = `
      SELECT code, name, default_currency, supported_currencies, is_enabled, launch_phase,
             COALESCE(dial_code, '+250') AS dial_code,
             COALESCE(sort_order, 10) AS sort_order,
             COALESCE(vat_rate_percent, 18)::float8 AS vat_rate_percent,
             COALESCE(import_duty_percent, 25)::float8 AS import_duty_percent,
             COALESCE(clearing_fee_usd, 15)::float8 AS clearing_fee_usd,
             COALESCE(tax_label, 'VAT') AS tax_label,
             COALESCE(delivery_notes, '') AS delivery_notes
      FROM countries
      ORDER BY COALESCE(sort_order, 10) ASC, CASE code WHEN 'RW' THEN 1 ELSE 2 END, code
    `;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        return res.rows.map((r) => ({
          code: r.code,
          name: String(r.name),
          defaultCurrency: r.default_currency,
          supportedCurrencies: Array.isArray(r.supported_currencies) ? r.supported_currencies : [r.default_currency, "USD"],
          isEnabled: Boolean(r.is_enabled),
          launchPhase: String(r.launch_phase),
          dialCode: String(r.dial_code),
          sortOrder: Number(r.sort_order),
          taxConfig: {
            vatRatePercent: Number(r.vat_rate_percent),
            importDutyPercent: Number(r.import_duty_percent),
            clearingFeeUsd: Number(r.clearing_fee_usd),
            taxLabel: String(r.tax_label)
          },
          deliveryNotes: String(r.delivery_notes)
        }));
      }
      async getDeliveryDestinationsTx(client) {
        const sql = `
      SELECT COALESCE(external_id, id::text) AS ext_id, country_code, city_or_zone, region_type,
             base_shipping_fee::float8 AS base_shipping_fee, currency_code, estimated_days_min,
             estimated_days_max, carrier_name, cash_on_delivery, is_active
      FROM delivery_destinations
      ORDER BY country_code, region_type, id
    `;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        return res.rows.map((r) => ({
          id: String(r.ext_id),
          countryCode: r.country_code,
          cityOrZone: String(r.city_or_zone),
          regionType: r.region_type,
          baseShippingFee: Number(r.base_shipping_fee),
          currencyCode: r.currency_code,
          estimatedDaysMin: Number(r.estimated_days_min),
          estimatedDaysMax: Number(r.estimated_days_max),
          carrierName: String(r.carrier_name),
          cashOnDelivery: Boolean(r.cash_on_delivery),
          isActive: Boolean(r.is_active)
        }));
      }
      async getFxProviderConfigTx(client) {
        const defaults = buildCoreReferenceData().fxProviderConfig;
        const sql = `SELECT * FROM fx_provider_configs WHERE id = 'primary-fx' LIMIT 1`;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        if (!res.rowCount) return defaults;
        const r = res.rows[0];
        return {
          id: String(r.id),
          providerName: String(r.provider_name),
          endpointUrl: String(r.endpoint_url),
          baseCurrency: String(r.base_currency),
          refreshIntervalMinutes: Number(r.refresh_interval_minutes),
          authHeaderEnv: r.auth_header_env ? String(r.auth_header_env) : void 0,
          isEnabled: Boolean(r.is_enabled),
          lastSyncAt: r.last_sync_at ? iso(r.last_sync_at) : null,
          lastStatus: r.last_status ?? "configured",
          lastError: r.last_error ? String(r.last_error) : null
        };
      }
      async getFxRateHistoryTx(client) {
        const sql = `
      SELECT id::text AS id, base_currency, quote_currency, rate::float8 AS rate, provider_name, fetched_at
      FROM fx_rate_history
      ORDER BY fetched_at DESC
      LIMIT 140
    `;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        return res.rows.map((r) => ({
          id: String(r.id),
          baseCurrency: r.base_currency,
          quoteCurrency: r.quote_currency,
          rate: Number(r.rate),
          providerName: String(r.provider_name),
          fetchedAt: iso(r.fetched_at)
        }));
      }
      async getUserCountryScopesMapTx(client) {
        const sql = `
      SELECT COALESCE(u.external_id, u.id::text) AS user_ext_id,
             acs.country_code, acs.can_manage_settings, acs.can_moderate_listings,
             acs.can_verify_vendors, acs.can_manage_connectors
      FROM admin_country_scopes acs
      JOIN users u ON u.id = acs.user_id
    `;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        const map = /* @__PURE__ */ new Map();
        for (const r of res.rows) {
          const uid2 = String(r.user_ext_id);
          const list = map.get(uid2) ?? [];
          list.push({
            userId: uid2,
            countryCode: String(r.country_code),
            canManageSettings: Boolean(r.can_manage_settings),
            canModerateListings: Boolean(r.can_moderate_listings),
            canVerifyVendors: Boolean(r.can_verify_vendors),
            canManageConnectors: Boolean(r.can_manage_connectors)
          });
          map.set(uid2, list);
        }
        return map;
      }
      async getCategoriesTx(client) {
        const sql = `SELECT COALESCE(external_id, id::text) AS ext_id, slug, name, sort_order FROM product_categories ORDER BY sort_order, id`;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        return res.rows.map((r) => ({
          id: String(r.ext_id),
          slug: String(r.slug),
          name: String(r.name),
          sortOrder: Number(r.sort_order)
        }));
      }
      async getSettingsTx(client) {
        const defaults = buildCoreReferenceData().settings;
        const sql = `SELECT setting_value FROM system_settings WHERE setting_key = 'platform_settings'`;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        if (res.rowCount && res.rows[0]?.setting_value) {
          return { ...defaults, ...res.rows[0].setting_value };
        }
        return defaults;
      }
      async getConnectorsTx(client) {
        const sql = `
      SELECT COALESCE(mc.external_id, mc.id::text) AS ext_id, m.slug, m.name, m.base_url,
             COALESCE(mc.endpoint_url, '') AS endpoint_url, m.country_code, m.access_mode,
             mc.last_health_status AS status, COALESCE(m.status_note, '') AS status_note,
             m.robots_txt_respected, mc.scan_interval_minutes, mc.max_products_per_scan,
             mc.max_requests_per_minute, mc.auto_retry,
             COALESCE(mc.max_retries, 3) AS max_retries,
             COALESCE(mc.retry_backoff_seconds, 15) AS retry_backoff_seconds,
             mc.is_enabled,
             COALESCE(mc.is_demo_source, FALSE) AS is_demo_source,
             mc.last_scan_at,
             mc.auth_config_json, mc.extraction_config_json, mc.compliance_json,
             mc.last_success_at, mc.last_tested_at, COALESCE(mc.last_test_passed, FALSE) AS last_test_passed,
             mc.last_error, mc.consecutive_failures,
             (
               SELECT COUNT(*)::int FROM product_listings pl
               WHERE pl.deleted_at IS NULL AND pl.marketplace_id = m.id
             ) AS imported_product_count
      FROM marketplace_connectors mc
      JOIN marketplaces m ON m.id = mc.marketplace_id
      ORDER BY mc.id
    `;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        return res.rows.map((r) => {
          const authConfig = r.auth_config_json ?? { type: "none" };
          return {
            id: String(r.ext_id),
            slug: String(r.slug),
            name: String(r.name),
            baseUrl: String(r.base_url),
            endpointUrl: String(r.endpoint_url),
            countryCode: r.country_code,
            accessMode: r.access_mode,
            status: r.status,
            statusNote: String(r.status_note),
            robotsTxtRespected: Boolean(r.robots_txt_respected),
            scanIntervalMinutes: Number(r.scan_interval_minutes),
            maxProductsPerScan: Number(r.max_products_per_scan),
            maxRequestsPerMinute: Number(r.max_requests_per_minute),
            autoRetry: Boolean(r.auto_retry),
            maxRetries: Number(r.max_retries ?? 3),
            retryBackoffSeconds: Number(r.retry_backoff_seconds ?? 15),
            isEnabled: Boolean(r.is_enabled),
            isDemoSource: Boolean(r.is_demo_source),
            importedProductCount: Number(r.imported_product_count ?? 0),
            authConfig: {
              ...authConfig,
              configured: authConfig.type === "none" ? true : Boolean(authConfig.envVarName && process.env[authConfig.envVarName]?.trim())
            },
            extractionConfig: r.extraction_config_json ?? { format: "json_feed" },
            compliance: r.compliance_json ?? void 0,
            lastScanAt: r.last_scan_at ? iso(r.last_scan_at) : null,
            lastSuccessAt: r.last_success_at ? iso(r.last_success_at) : null,
            lastTestedAt: r.last_tested_at ? iso(r.last_tested_at) : null,
            lastTestPassed: Boolean(r.last_test_passed),
            lastError: r.last_error ? String(r.last_error) : null,
            consecutiveFailures: Number(r.consecutive_failures ?? 0)
          };
        });
      }
      async getProductsTx(onlyApproved = false, client) {
        const sql = `
      SELECT COALESCE(p.external_id, p.id::text) AS ext_id, p.canonical_slug, p.name, p.brand,
             COALESCE(p.model_code, '') AS model_code, p.normalized_specs_key,
             COALESCE(c.external_id, c.id::text) AS category_ext_id, p.description,
             p.specs_json, p.search_count, p.view_count, p.is_approved, p.created_at, p.updated_at,
             COALESCE((
               SELECT json_agg(pi.image_url ORDER BY pi.is_primary DESC, pi.sort_order ASC)
               FROM product_images pi WHERE pi.product_id = p.id
             ), '[]'::json) AS images
      FROM products p
      JOIN product_categories c ON c.id = p.category_id
      WHERE p.deleted_at IS NULL ${onlyApproved ? "AND p.is_approved = TRUE" : ""}
      ORDER BY p.search_count DESC, p.created_at DESC
    `;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        return res.rows.map((r) => ({
          id: String(r.ext_id),
          canonicalSlug: String(r.canonical_slug),
          name: String(r.name),
          brand: String(r.brand),
          modelCode: String(r.model_code),
          normalizedSpecsKey: String(r.normalized_specs_key),
          categoryId: String(r.category_ext_id),
          description: String(r.description),
          images: Array.isArray(r.images) ? r.images : [],
          specs: r.specs_json ?? {},
          searchCount: Number(r.search_count),
          viewCount: Number(r.view_count),
          isApproved: Boolean(r.is_approved),
          createdAt: iso(r.created_at),
          updatedAt: iso(r.updated_at)
        }));
      }
      async getListingsTx(onlyApproved = false, client) {
        const sql = `
      SELECT COALESCE(l.external_id, l.id::text) AS ext_id,
             COALESCE(p.external_id, p.id::text) AS product_ext_id,
             COALESCE(v.external_id, v.id::text) AS seller_ext_id,
             COALESCE(mc.external_id, m.slug, 'mkt-vendor-portal') AS marketplace_ext_id,
             COALESCE(s.external_id, s.id::text) AS store_ext_id,
             l.external_listing_id, l.seller_name, l.seller_location, l.country_code,
             COALESCE(l.seller_country_code, l.country_code, 'RW') AS seller_country_code,
             l.available_countries, l.delivery_destinations, l.listing_type,
             l.raw_title, l.product_url, l.image_url, l.condition, l.availability,
             l.stock_quantity, l.current_price::float8 AS current_price,
             l.original_price::float8 AS original_price, l.currency_code, l.data_provenance,
             l.purchase_channel, l.is_sponsored, l.is_approved, l.is_reported, l.report_reason,
             COALESCE(l.click_count, 0) AS click_count,
             COALESCE(l.search_appearances, 0) AS search_appearances,
             COALESCE(l.variants_json, '[]'::jsonb) AS variants_json,
             l.gtin, l.model_number, l.color, l.size_label, l.packaging,
             COALESCE(l.free_shipping_eligible, FALSE) AS free_shipping_eligible,
             l.rwanda_shipping_status,
             l.shipping_cost::float8 AS shipping_cost,
             l.shipping_currency,
             l.shipping_verified_at,
             l.affiliate_url,
             l.supplier_price::float8 AS supplier_price,
             l.supplier_currency,
             l.markup_percent::float8 AS markup_percent,
             l.estimated_delivery_min_days,
             l.estimated_delivery_max_days,
             l.seller_rating::float8 AS seller_rating,
             l.review_count,
             COALESCE(l.last_verified_at, l.last_scanned_at) AS last_verified_at,
             l.last_scanned_at, l.created_at
      FROM product_listings l
      JOIN products p ON p.id = l.product_id
      LEFT JOIN marketplaces m ON m.id = l.marketplace_id
      LEFT JOIN marketplace_connectors mc ON mc.marketplace_id = m.id
      LEFT JOIN stores s ON s.id = l.store_id
      LEFT JOIN vendors v ON v.id = COALESCE(l.seller_id, s.vendor_id)
      WHERE l.deleted_at IS NULL ${onlyApproved ? "AND l.is_approved = TRUE" : ""}
      ORDER BY l.created_at DESC
    `;
        const res = client ? await client.query(sql) : await pgQuery(sql);
        return res.rows.map((r) => ({
          id: String(r.ext_id),
          productId: String(r.product_ext_id),
          sellerId: r.seller_ext_id ? String(r.seller_ext_id) : void 0,
          marketplaceId: String(r.marketplace_ext_id),
          storeId: r.store_ext_id ? String(r.store_ext_id) : void 0,
          externalListingId: r.external_listing_id ? String(r.external_listing_id) : void 0,
          sellerName: String(r.seller_name),
          sellerLocation: String(r.seller_location),
          countryCode: r.country_code,
          sellerCountryCode: String(r.seller_country_code),
          availableCountries: Array.isArray(r.available_countries) && r.available_countries.length ? r.available_countries : [r.country_code],
          deliveryDestinations: Array.isArray(r.delivery_destinations) ? r.delivery_destinations : [],
          listingType: r.listing_type || "local_stock",
          rawTitle: String(r.raw_title),
          productUrl: String(r.product_url),
          imageUrl: r.image_url ? String(r.image_url) : void 0,
          gtin: r.gtin ? String(r.gtin) : void 0,
          modelNumber: r.model_number ? String(r.model_number) : void 0,
          color: r.color ? String(r.color) : void 0,
          sizeLabel: r.size_label ? String(r.size_label) : void 0,
          packaging: r.packaging ? String(r.packaging) : void 0,
          variants: Array.isArray(r.variants_json) ? r.variants_json : [],
          freeShippingEligible: Boolean(r.free_shipping_eligible),
          rwandaShippingStatus: r.rwanda_shipping_status ?? void 0,
          shippingCost: r.shipping_cost !== null && r.shipping_cost !== void 0 ? Number(r.shipping_cost) : null,
          shippingCurrency: r.shipping_currency ?? void 0,
          shippingVerifiedAt: r.shipping_verified_at ? iso(r.shipping_verified_at) : void 0,
          affiliateUrl: r.affiliate_url ? String(r.affiliate_url) : void 0,
          supplierPrice: r.supplier_price !== null && r.supplier_price !== void 0 ? Number(r.supplier_price) : void 0,
          supplierCurrency: r.supplier_currency ?? void 0,
          markupPercent: r.markup_percent !== null && r.markup_percent !== void 0 ? Number(r.markup_percent) : void 0,
          estimatedDeliveryMinDays: r.estimated_delivery_min_days !== null && r.estimated_delivery_min_days !== void 0 ? Number(r.estimated_delivery_min_days) : null,
          estimatedDeliveryMaxDays: r.estimated_delivery_max_days !== null && r.estimated_delivery_max_days !== void 0 ? Number(r.estimated_delivery_max_days) : null,
          sellerRating: r.seller_rating !== null && r.seller_rating !== void 0 ? Number(r.seller_rating) : null,
          reviewCount: r.review_count !== null && r.review_count !== void 0 ? Number(r.review_count) : null,
          condition: r.condition,
          availability: r.availability,
          stockQuantity: r.stock_quantity !== null ? Number(r.stock_quantity) : null,
          currentPrice: Number(r.current_price),
          originalPrice: r.original_price !== null ? Number(r.original_price) : null,
          currencyCode: r.currency_code,
          dataProvenance: r.data_provenance,
          purchaseChannel: r.purchase_channel,
          isSponsored: Boolean(r.is_sponsored),
          isApproved: Boolean(r.is_approved),
          isReported: Boolean(r.is_reported),
          reportReason: r.report_reason ? String(r.report_reason) : void 0,
          clickCount: Number(r.click_count ?? 0),
          searchAppearances: Number(r.search_appearances ?? 0),
          lastVerifiedAt: iso(r.last_verified_at),
          lastScannedAt: iso(r.last_scanned_at),
          createdAt: iso(r.created_at)
        }));
      }
      async getPriceHistoryTx(productExtId, client) {
        const sql = `
      SELECT COALESCE(ph.external_id, ph.id::text) AS ext_id,
             COALESCE(l.external_id, l.id::text) AS listing_ext_id,
             COALESCE(p.external_id, p.id::text) AS product_ext_id,
             COALESCE(ph.country_code, l.seller_country_code, l.country_code, 'RW') AS country_code,
             ph.previous_price::float8 AS previous_price,
             COALESCE(ph.new_price, ph.price)::float8 AS new_price,
             ph.price::float8 AS price,
             COALESCE(ph.original_currency, ph.currency_code) AS original_currency,
             ph.currency_code,
             COALESCE(ph.normalized_currency, 'RWF') AS normalized_currency,
             ph.normalized_rwf::float8 AS normalized_rwf,
             ph.normalized_usd::float8 AS normalized_usd,
             ph.fx_rate_snapshot::float8 AS fx_rate_snapshot,
             COALESCE(ph.source, l.seller_name) AS source,
             ph.availability_before,
             ph.availability_after,
             ph.recorded_at
      FROM price_history ph
      JOIN product_listings l ON l.id = ph.listing_id
      JOIN products p ON p.id = COALESCE(ph.product_id, l.product_id)
      ${productExtId ? "WHERE p.external_id = $1 OR p.id::text = $1" : ""}
      ORDER BY ph.recorded_at ASC
    `;
        const params = productExtId ? [productExtId] : [];
        const res = client ? await client.query(sql, params) : await pgQuery(sql, params);
        return res.rows.map((r) => ({
          id: String(r.ext_id),
          listingId: String(r.listing_ext_id),
          productId: String(r.product_ext_id),
          countryCode: r.country_code,
          previousPrice: r.previous_price !== null ? Number(r.previous_price) : null,
          newPrice: Number(r.new_price),
          price: Number(r.price),
          originalCurrency: r.original_currency,
          currencyCode: r.currency_code,
          normalizedCurrency: r.normalized_currency,
          normalizedRwf: Number(r.normalized_rwf),
          normalizedUsd: r.normalized_usd !== null ? Number(r.normalized_usd) : void 0,
          fxRateSnapshot: r.fx_rate_snapshot !== null ? Number(r.fx_rate_snapshot) : void 0,
          source: String(r.source),
          availabilityBefore: r.availability_before ?? null,
          availabilityAfter: r.availability_after ?? null,
          recordedAt: iso(r.recorded_at)
        }));
      }
      async insertAuditTx(client, actorEmail, action, targetType, targetId, details) {
        await client.query(
          `INSERT INTO audit_logs (external_id, actor_email, action, target_type, target_id, details_json)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
          [`aud-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, actorEmail, action, targetType, targetId, JSON.stringify({ details })]
        );
      }
      async getBootstrapData() {
        const [countries, currencies, deliveryDestinations, fxProviderConfig, categories, products, listings, connectors, settings, storesRes, vendorsRes, plansRes] = await Promise.all([
          this.getCountriesTx(),
          this.getCurrenciesTx(),
          this.getDeliveryDestinationsTx(),
          this.getFxProviderConfigTx(),
          this.getCategoriesTx(),
          this.getProductsTx(true),
          this.getListingsTx(true),
          this.getConnectorsTx(),
          this.getSettingsTx(),
          pgQuery(`
          SELECT s.*, COALESCE(s.external_id, s.id::text) AS ext_id, COALESCE(v.external_id, v.id::text) AS vendor_ext_id
          FROM stores s JOIN vendors v ON v.id = s.vendor_id WHERE s.is_active = TRUE AND COALESCE(s.is_approved, TRUE) = TRUE AND s.deleted_at IS NULL
        `),
          pgQuery(`
          SELECT COALESCE(external_id, id::text) AS ext_id, business_name, city, country_code, supported_countries,
                 COALESCE(cross_border_enabled, FALSE) AS cross_border_enabled, verification_status, internal_checkout_enabled
          FROM vendors WHERE verification_status IN ('verified', 'approved') AND deleted_at IS NULL
        `),
          pgQuery(`SELECT * FROM subscription_plans ORDER BY monthly_price_rwf ASC`)
        ]);
        const stores = storesRes.rows.map((r) => mapPgStoreRow(r, String(r.vendor_ext_id)));
        const vendors = vendorsRes.rows.map((r) => ({
          id: String(r.ext_id),
          businessName: String(r.business_name),
          city: String(r.city),
          countryCode: r.country_code,
          supportedCountries: Array.isArray(r.supported_countries) ? r.supported_countries : [r.country_code],
          crossBorderEnabled: Boolean(r.cross_border_enabled),
          verificationStatus: canonicalizeVerificationStatus(r.verification_status),
          internalCheckoutEnabled: Boolean(r.internal_checkout_enabled)
        }));
        const subscriptionPlans = plansRes.rows.map((r) => mapPgPlanRow(r));
        return {
          countries,
          currencies,
          deliveryDestinations,
          fxProviderConfig,
          categories,
          products,
          listings,
          stores,
          vendors,
          connectors,
          subscriptionPlans,
          settings
        };
      }
      async searchProducts(query) {
        const [currencies, categories, products, allListings] = await Promise.all([
          this.getCurrenciesTx(),
          this.getCategoriesTx(),
          this.getProductsTx(true),
          this.getListingsTx(true)
        ]);
        const q = (query.q ?? "").trim().toLowerCase();
        const brand = (query.brand ?? "").trim().toLowerCase();
        const seller = (query.seller ?? "").trim().toLowerCase();
        const categoryTokens = query.categorySlug ? getEquivalentCategoryTokens(query.categorySlug) : [];
        const matchedCategoryIds = new Set(
          categoryTokens.length > 0 ? categories.filter(
            (c) => categoryTokens.includes(c.slug.toLowerCase()) || categoryTokens.includes(c.id.toLowerCase())
          ).map((c) => c.id) : []
        );
        const results = products.map((product) => {
          const listings = allListings.filter((l) => {
            if (l.productId !== product.id) return false;
            if (query.country) {
              if (query.localOnly) {
                if ((l.sellerCountryCode || l.countryCode) !== query.country) return false;
              } else if (!isListingAvailableInCountry(l, query.country)) {
                return false;
              }
            }
            if (query.condition && l.condition !== query.condition) return false;
            if (query.availability && l.availability !== query.availability) return false;
            if (seller && !l.sellerName.toLowerCase().includes(seller)) return false;
            return true;
          });
          const analytics = computePriceAnalytics(listings, query.currency, currencies, query.country);
          return { product, listings, analytics };
        }).filter(({ product, listings, analytics }) => {
          if (query.categorySlug && !matchedCategoryIds.has(product.categoryId) && !categoryTokens.includes(product.categoryId.toLowerCase())) {
            return false;
          }
          if (brand && product.brand.toLowerCase() !== brand) return false;
          if (q) {
            const haystack = `${product.name} ${product.brand} ${product.modelCode} ${product.description}`.toLowerCase();
            if (!haystack.includes(q)) return false;
          }
          if ((query.country || query.condition || query.availability || seller) && listings.length === 0) return false;
          if (query.minPrice != null && Number.isFinite(query.minPrice) && (analytics.cheapestPrice === null || analytics.cheapestPrice < query.minPrice)) {
            return false;
          }
          if (query.maxPrice != null && Number.isFinite(query.maxPrice) && (analytics.cheapestPrice === null || analytics.cheapestPrice > query.maxPrice)) {
            return false;
          }
          return true;
        });
        if (q.length >= 2) {
          await pgQuery(
            `INSERT INTO searches (external_id, query_text, country_code, results_count) VALUES ($1, $2, $3, $4)`,
            [`src-${Date.now()}`, q.slice(0, 255), query.country || "RW", results.length]
          );
          const topIds = results.slice(0, 5).map((r) => r.product.id);
          if (topIds.length > 0) {
            await pgQuery(
              `UPDATE products SET search_count = search_count + 1 WHERE external_id = ANY($1::text[]) OR id::text = ANY($1::text[])`,
              [topIds]
            );
          }
        }
        results.sort((a, b) => {
          if (query.sort === "lowest_price") return (a.analytics.cheapestPrice ?? Number.MAX_SAFE_INTEGER) - (b.analytics.cheapestPrice ?? Number.MAX_SAFE_INTEGER);
          if (query.sort === "highest_price") return (b.analytics.cheapestPrice ?? 0) - (a.analytics.cheapestPrice ?? 0);
          if (query.sort === "newest") return b.product.createdAt.localeCompare(a.product.createdAt);
          return b.product.searchCount - a.product.searchCount;
        });
        return results;
      }
      async getProductDetail(idOrSlug, currency, country) {
        const products = await this.getProductsTx(false);
        const product = products.find((p) => p.id === idOrSlug || p.canonicalSlug === idOrSlug);
        if (!product) return null;
        await pgQuery(`UPDATE products SET view_count = view_count + 1 WHERE external_id = $1 OR canonical_slug = $1`, [idOrSlug]);
        const [countries, currencies, categories, listings, history, allDestinations] = await Promise.all([
          this.getCountriesTx(),
          this.getCurrenciesTx(),
          this.getCategoriesTx(),
          this.getListingsTx(true),
          this.getPriceHistoryTx(product.id),
          this.getDeliveryDestinationsTx()
        ]);
        const allProductListings = listings.filter((l) => l.productId === product.id);
        const productListings = country ? allProductListings.filter((l) => isListingAvailableInCountry(l, country)) : allProductListings;
        const analytics = computePriceAnalytics(productListings, currency, currencies, country);
        const filteredHistory = history.filter(
          (h) => !country || !h.countryCode || h.countryCode === country || productListings.some((l) => l.id === h.listingId)
        );
        const category = categories.find((c) => c.id === product.categoryId);
        const selectedCountry = country ? countries.find((c) => c.code === country) : countries.find((c) => c.code === "RW");
        const deliveryDestinations = allDestinations.filter((d) => d.isActive && (!country || d.countryCode === country));
        return {
          product,
          category,
          listings: productListings,
          analytics,
          history: filteredHistory,
          deliveryDestinations,
          selectedCountry
        };
      }
      async getTrends(currency, country) {
        const [currencies, categories, products, listings, history, connectors, searchesRes] = await Promise.all([
          this.getCurrenciesTx(),
          this.getCategoriesTx(),
          this.getProductsTx(true),
          this.getListingsTx(true),
          this.getPriceHistoryTx(),
          this.getConnectorsTx(),
          pgQuery(`SELECT COALESCE(external_id, id::text) AS ext_id, query_text, country_code, results_count, searched_at FROM searches ORDER BY searched_at DESC LIMIT 10`)
        ]);
        const productSummaries = products.map((p) => {
          const pListings = listings.filter((l) => l.productId === p.id && isListingAvailableInCountry(l, country));
          const analytics = computePriceAnalytics(pListings, currency, currencies, country);
          const pHist = history.filter(
            (h) => h.productId === p.id && (!country || h.countryCode === country || pListings.some((l) => l.id === h.listingId))
          );
          let priceChangePercent = 0;
          if (pHist.length >= 2) {
            const oldest = pHist[0].normalizedRwf;
            const newest = pHist[pHist.length - 1].normalizedRwf;
            if (oldest > 0) priceChangePercent = Number(((newest - oldest) / oldest * 100).toFixed(1));
          }
          return { product: p, sellerCount: pListings.length, analytics, priceChangePercent };
        });
        const categoryDistribution = categories.map((cat) => {
          const count = products.filter((p) => p.categoryId === cat.id).length;
          const listingsCount = listings.filter((l) => {
            const prod = products.find((p) => p.id === l.productId);
            return prod?.categoryId === cat.id && isListingAvailableInCountry(l, country);
          }).length;
          return { category: cat.name, slug: cat.slug, products: count, listings: listingsCount };
        });
        const recentSearches = searchesRes.rows.map((r) => ({
          id: String(r.ext_id),
          queryText: String(r.query_text),
          countryCode: r.country_code,
          resultsCount: Number(r.results_count),
          searchedAt: iso(r.searched_at)
        }));
        return {
          mostSearched: [...productSummaries].sort((a, b) => b.product.searchCount - a.product.searchCount).slice(0, 6),
          decreasingPrices: [...productSummaries].filter((s) => s.priceChangePercent < 0).sort((a, b) => a.priceChangePercent - b.priceChangePercent),
          increasingPrices: [...productSummaries].filter((s) => s.priceChangePercent > 0).sort((a, b) => b.priceChangePercent - a.priceChangePercent),
          highCompetition: [...productSummaries].filter((s) => s.sellerCount >= 2).sort((a, b) => b.sellerCount - a.sellerCount),
          limitedAvailability: productSummaries.filter((s) => s.sellerCount === 1),
          newlyDiscovered: [...productSummaries].sort((a, b) => b.product.createdAt.localeCompare(a.product.createdAt)).slice(0, 5),
          categoryDistribution,
          recentSearches,
          totals: {
            products: products.length,
            listings: listings.filter((l) => isListingAvailableInCountry(l, country)).length,
            activeConnectors: connectors.filter((c) => c.status === "active").length,
            totalSearches: products.reduce((acc, p) => acc + p.searchCount, 0)
          }
        };
      }
      mapBiPlanRow(r) {
        return {
          id: String(r.id),
          slug: String(r.slug),
          name: String(r.name),
          targetAudience: String(r.target_audience),
          monthlyPriceRwf: Number(r.monthly_price_rwf),
          monthlyPriceUsd: Number(r.monthly_price_usd),
          reportsEnabled: Boolean(r.reports_enabled),
          csvExportEnabled: Boolean(r.csv_export_enabled),
          apiExportEnabled: Boolean(r.api_export_enabled),
          maxCountries: Number(r.max_countries),
          historyWindowDays: Number(r.history_window_days),
          features: Array.isArray(r.features_json) ? r.features_json : [],
          isActive: Boolean(r.is_active)
        };
      }
      mapBiSubscriptionRow(r) {
        return {
          id: String(r.external_id || r.id),
          userId: String(r.user_ext_id ?? r.user_id),
          userEmail: r.user_email ? String(r.user_email) : void 0,
          userFullName: r.user_full_name ? String(r.user_full_name) : void 0,
          planId: String(r.plan_id),
          planName: r.plan_name ? String(r.plan_name) : void 0,
          organizationName: String(r.organization_name || ""),
          status: r.status,
          billingCycle: r.billing_cycle === "annual" ? "annual" : "monthly",
          paymentProvider: String(r.payment_provider || "MTN MoMo Rwanda"),
          paymentReference: r.payment_reference ? String(r.payment_reference) : null,
          startedAt: iso(r.started_at),
          expiresAt: r.expires_at ? iso(r.expires_at) : null,
          grantedByAdminEmail: r.granted_by_admin_email ? String(r.granted_by_admin_email) : null,
          createdAt: iso(r.created_at),
          updatedAt: iso(r.updated_at)
        };
      }
      async getIntelligenceContextData() {
        const [categories, countries, currencies, products, listings, priceHistory, searchesRes, vendorsRes] = await Promise.all([
          this.getCategoriesTx(),
          this.getCountriesTx(),
          this.getCurrenciesTx(),
          this.getProductsTx(false),
          this.getListingsTx(false),
          this.getPriceHistoryTx(),
          pgQuery(
            `SELECT COALESCE(external_id, id::text) AS ext_id, query_text, country_code, results_count, searched_at
           FROM searches ORDER BY searched_at DESC LIMIT 5000`
          ),
          pgQuery(
            `SELECT v.*, COALESCE(u.external_id, u.id::text) AS owner_ext_id
           FROM vendors v JOIN users u ON u.id = v.owner_user_id WHERE v.deleted_at IS NULL`
          )
        ]);
        const searches = searchesRes.rows.map((r) => ({
          id: String(r.ext_id),
          queryText: String(r.query_text),
          countryCode: r.country_code || "RW",
          resultsCount: Number(r.results_count ?? 0),
          searchedAt: iso(r.searched_at)
        }));
        const vendors = vendorsRes.rows.map((r) => mapPgVendorRow(r, String(r.owner_ext_id)));
        return { products, listings, priceHistory, categories, countries, currencies, searches, vendors };
      }
      async listBusinessIntelligencePlans() {
        const res = await pgQuery(
          `SELECT * FROM business_intelligence_plans WHERE is_active = TRUE ORDER BY monthly_price_rwf ASC`
        );
        return res.rows.map((r) => this.mapBiPlanRow(r));
      }
      async getUserBusinessIntelAccess(userId, userRole) {
        if (userRole === "super_admin" || userRole === "admin") {
          return {
            hasAccess: true,
            accessReason: "admin",
            canExportCsv: true,
            planId: "bi-enterprise-intel",
            planName: "Administrator Governance Access",
            expiresAt: null,
            subscription: null,
            upgradeRequired: false
          };
        }
        const subRes = await pgQuery(
          `SELECT s.*, COALESCE(u.external_id, u.id::text) AS user_ext_id, u.email AS user_email, u.full_name AS user_full_name,
              p.name AS plan_name, p.reports_enabled, p.csv_export_enabled
       FROM business_intelligence_subscriptions s
       JOIN users u ON u.id = s.user_id
       JOIN business_intelligence_plans p ON p.id = s.plan_id
       WHERE (u.external_id = $1 OR u.id::text = $1)
         AND s.status IN ('active', 'trialing')
         AND (s.expires_at IS NULL OR s.expires_at > NOW())
       ORDER BY s.updated_at DESC
       LIMIT 1`,
          [userId]
        );
        if (subRes.rowCount && subRes.rows[0].reports_enabled) {
          const row = subRes.rows[0];
          return {
            hasAccess: true,
            accessReason: "bi_subscription",
            canExportCsv: Boolean(row.csv_export_enabled),
            planId: String(row.plan_id),
            planName: String(row.plan_name),
            expiresAt: row.expires_at ? iso(row.expires_at) : null,
            subscription: this.mapBiSubscriptionRow(row),
            upgradeRequired: false
          };
        }
        const vndRes = await pgQuery(
          `SELECT sp.id AS plan_id, sp.name AS plan_name, sp.monthly_price_rwf, sp.market_intel_access
       FROM vendors v
       JOIN users u ON u.id = v.owner_user_id
       JOIN subscription_plans sp ON sp.id = v.subscription_plan_id
       WHERE (u.external_id = $1 OR u.id::text = $1)
         AND v.deleted_at IS NULL
         AND v.subscription_status = 'active'
         AND sp.monthly_price_rwf > 0
         AND sp.market_intel_access = TRUE
       LIMIT 1`,
          [userId]
        );
        if (vndRes.rowCount) {
          const row = vndRes.rows[0];
          return {
            hasAccess: true,
            accessReason: "vendor_paid_plan",
            canExportCsv: true,
            planId: String(row.plan_id),
            planName: `${String(row.plan_name)} Merchant Plan`,
            expiresAt: null,
            subscription: null,
            upgradeRequired: false
          };
        }
        return {
          hasAccess: false,
          accessReason: "none",
          canExportCsv: false,
          planId: "bi-free-preview",
          planName: "Market Explorer (Free Preview)",
          expiresAt: null,
          subscription: null,
          upgradeRequired: true
        };
      }
      async subscribeBusinessIntelligence(input) {
        return withTransaction(async (client) => {
          const planRes = await client.query(
            `SELECT * FROM business_intelligence_plans WHERE id = $1 AND is_active = TRUE`,
            [input.planId]
          );
          if (!planRes.rowCount) {
            throw new Error("Selected Business Intelligence plan was not found.");
          }
          const plan = planRes.rows[0];
          const userRes = await client.query(
            `SELECT id, external_id, email, full_name FROM users WHERE external_id = $1 OR id::text = $1 LIMIT 1`,
            [input.userId]
          );
          if (!userRes.rowCount) {
            throw new Error("User account not found.");
          }
          const userRow = userRes.rows[0];
          const orgName = input.organizationName.trim() || String(userRow.full_name);
          const durationDays = input.billingCycle === "annual" ? 365 : 30;
          const expiresAt = Number(plan.monthly_price_rwf) > 0 ? new Date(Date.now() + durationDays * 864e5).toISOString() : null;
          const ref = input.paymentReference ?? `BI-${Date.now()}`;
          const existing = await client.query(
            `SELECT id FROM business_intelligence_subscriptions WHERE user_id = $1 LIMIT 1`,
            [userRow.id]
          );
          let subRow;
          if (existing.rowCount) {
            const upd = await client.query(
              `UPDATE business_intelligence_subscriptions
           SET plan_id = $2, organization_name = $3, status = 'active', billing_cycle = $4,
               payment_provider = $5, payment_reference = $6, started_at = NOW(), expires_at = $7, updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
              [existing.rows[0].id, plan.id, orgName, input.billingCycle, input.paymentProvider, ref, expiresAt]
            );
            subRow = upd.rows[0];
          } else {
            const extId = `bisub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const ins = await client.query(
              `INSERT INTO business_intelligence_subscriptions (
             external_id, user_id, plan_id, organization_name, status, billing_cycle,
             payment_provider, payment_reference, started_at, expires_at
           ) VALUES ($1, $2, $3, $4, 'active', $5, $6, $7, NOW(), $8)
           RETURNING *`,
              [extId, userRow.id, plan.id, orgName, input.billingCycle, input.paymentProvider, ref, expiresAt]
            );
            subRow = ins.rows[0];
          }
          await this.insertAuditTx(
            client,
            input.userEmail,
            "SUBSCRIBE_BUSINESS_INTEL",
            "bi_subscription",
            String(subRow.external_id || subRow.id),
            `Subscribed to ${String(plan.name)} (${input.billingCycle}) for "${orgName}".`
          );
          return this.mapBiSubscriptionRow({
            ...subRow,
            user_ext_id: String(userRow.external_id || userRow.id),
            user_email: String(userRow.email),
            user_full_name: String(userRow.full_name),
            plan_name: String(plan.name)
          });
        });
      }
      async adminListBusinessIntelligenceOverview() {
        const [plansRes, subsRes, exportsRes] = await Promise.all([
          pgQuery(`SELECT * FROM business_intelligence_plans ORDER BY monthly_price_rwf ASC`),
          pgQuery(
            `SELECT s.*, COALESCE(u.external_id, u.id::text) AS user_ext_id,
                u.email AS user_email, u.full_name AS user_full_name, p.name AS plan_name
         FROM business_intelligence_subscriptions s
         JOIN users u ON u.id = s.user_id
         JOIN business_intelligence_plans p ON p.id = s.plan_id
         ORDER BY s.updated_at DESC`
          ),
          pgQuery(
            `SELECT e.*, COALESCE(u.external_id, u.id::text) AS user_ext_id
         FROM intelligence_report_exports e
         LEFT JOIN users u ON u.id = e.user_id
         ORDER BY e.exported_at DESC
         LIMIT 100`
          )
        ]);
        return {
          plans: plansRes.rows.map((r) => this.mapBiPlanRow(r)),
          subscriptions: subsRes.rows.map((r) => this.mapBiSubscriptionRow(r)),
          exports: exportsRes.rows.map((r) => ({
            id: String(r.external_id || r.id),
            userId: r.user_ext_id ? String(r.user_ext_id) : null,
            actorEmail: String(r.actor_email),
            reportType: r.report_type,
            countryCode: r.country_code || "ALL",
            currencyCode: r.currency_code || "RWF",
            dateFrom: r.date_from ? iso(r.date_from) : null,
            dateTo: r.date_to ? iso(r.date_to) : null,
            rowCount: Number(r.row_count ?? 0),
            exportedAt: iso(r.exported_at)
          }))
        };
      }
      async adminUpdateBusinessIntelligenceSubscription(input) {
        return withTransaction(async (client) => {
          const userRes = await client.query(
            `SELECT id, external_id, email, full_name FROM users WHERE external_id = $1 OR id::text = $1 LIMIT 1`,
            [input.userId]
          );
          if (!userRes.rowCount) throw new Error("Target user not found.");
          const userRow = userRes.rows[0];
          const planRes = await client.query(`SELECT * FROM business_intelligence_plans WHERE id = $1`, [input.planId]);
          if (!planRes.rowCount) throw new Error("Business Intelligence plan not found.");
          const plan = planRes.rows[0];
          const existing = await client.query(
            `SELECT id, organization_name, billing_cycle, expires_at FROM business_intelligence_subscriptions WHERE user_id = $1 LIMIT 1`,
            [userRow.id]
          );
          let subRow;
          if (existing.rowCount) {
            const cur = existing.rows[0];
            const upd = await client.query(
              `UPDATE business_intelligence_subscriptions
           SET plan_id = $2, status = $3, organization_name = $4, billing_cycle = $5,
               expires_at = $6, granted_by_admin_email = $7, updated_at = NOW()
           WHERE id = $1
           RETURNING *`,
              [
                cur.id,
                plan.id,
                input.status,
                input.organizationName !== void 0 ? input.organizationName.trim() : cur.organization_name,
                input.billingCycle ?? cur.billing_cycle,
                input.expiresAt !== void 0 ? input.expiresAt : cur.expires_at,
                input.actorEmail
              ]
            );
            subRow = upd.rows[0];
          } else {
            const extId = `bisub-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
            const defaultExp = new Date(Date.now() + 90 * 864e5).toISOString();
            const ins = await client.query(
              `INSERT INTO business_intelligence_subscriptions (
             external_id, user_id, plan_id, organization_name, status, billing_cycle,
             payment_provider, expires_at, granted_by_admin_email
           ) VALUES ($1, $2, $3, $4, $5, $6, 'Admin Grant', $7, $8)
           RETURNING *`,
              [
                extId,
                userRow.id,
                plan.id,
                input.organizationName?.trim() || String(userRow.full_name),
                input.status,
                input.billingCycle ?? "monthly",
                input.expiresAt !== void 0 ? input.expiresAt : defaultExp,
                input.actorEmail
              ]
            );
            subRow = ins.rows[0];
          }
          await this.insertAuditTx(
            client,
            input.actorEmail,
            "ADMIN_UPDATE_BI_SUBSCRIPTION",
            "bi_subscription",
            String(subRow.external_id || subRow.id),
            `Set user=${String(userRow.email)} plan=${plan.id} status=${input.status}.`
          );
          return this.mapBiSubscriptionRow({
            ...subRow,
            user_ext_id: String(userRow.external_id || userRow.id),
            user_email: String(userRow.email),
            user_full_name: String(userRow.full_name),
            plan_name: String(plan.name)
          });
        });
      }
      async recordIntelligenceReportExport(input) {
        return withTransaction(async (client) => {
          let pgUserId = null;
          if (input.userId) {
            const uRes = await client.query(
              `SELECT id FROM users WHERE external_id = $1 OR id::text = $1 LIMIT 1`,
              [input.userId]
            );
            pgUserId = uRes.rows[0]?.id ?? null;
          }
          const extId = `biexp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
          const res = await client.query(
            `INSERT INTO intelligence_report_exports (
           external_id, user_id, actor_email, report_type, country_code, currency_code,
           date_from, date_to, row_count
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         RETURNING *`,
            [
              extId,
              pgUserId,
              input.actorEmail,
              input.reportType,
              input.countryCode,
              input.currencyCode,
              input.dateFrom,
              input.dateTo,
              input.rowCount
            ]
          );
          await this.insertAuditTx(
            client,
            input.actorEmail,
            "EXPORT_BI_REPORT_CSV",
            "intelligence_report",
            input.reportType,
            `Exported CSV report=${input.reportType}, country=${input.countryCode}, currency=${input.currencyCode}, rows=${input.rowCount}.`
          );
          const r = res.rows[0];
          return {
            id: String(r.external_id || r.id),
            userId: input.userId,
            actorEmail: String(r.actor_email),
            reportType: r.report_type,
            countryCode: r.country_code || "ALL",
            currencyCode: r.currency_code || "RWF",
            dateFrom: r.date_from ? iso(r.date_from) : null,
            dateTo: r.date_to ? iso(r.date_to) : null,
            rowCount: Number(r.row_count ?? 0),
            exportedAt: iso(r.exported_at)
          };
        });
      }
      async getAdminCredentialHash() {
        const res = await pgQuery(`SELECT setting_value FROM system_settings WHERE setting_key = 'admin_credential_hash'`);
        if (!res.rowCount || !res.rows[0]?.setting_value) return null;
        return String(res.rows[0].setting_value);
      }
      async claimSuperAdmin(input) {
        return withTransaction(async (client) => {
          const existing = await client.query(`SELECT setting_value FROM system_settings WHERE setting_key = 'admin_credential_hash' FOR UPDATE`);
          if (existing.rowCount && existing.rows[0]?.setting_value) {
            throw new Error("Super Admin access has already been claimed.");
          }
          await client.query(
            `INSERT INTO system_settings (setting_key, setting_value) VALUES ('admin_credential_hash', $1::jsonb)`,
            [JSON.stringify(input.passwordHash)]
          );
          const roleRes = await client.query(`SELECT id FROM roles WHERE slug = 'super_admin'`);
          const roleId = roleRes.rows[0]?.id ?? 1;
          const extId = "usr-super-admin";
          const uRes = await client.query(
            `INSERT INTO users (external_id, email, password_hash, full_name, role_id, country_code, preferred_currency, is_active)
         VALUES ($1, $2, $3, $4, $5, 'RW', 'RWF', TRUE)
         ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash, role_id = EXCLUDED.role_id, full_name = EXCLUDED.full_name
         RETURNING *, 'super_admin' AS role_slug`,
            [extId, input.email.toLowerCase(), input.passwordHash, input.fullName, roleId]
          );
          const r = uRes.rows[0];
          const uId = String(r.external_id || r.id);
          await client.query(
            `INSERT INTO admin_country_scopes (user_id, country_code, can_manage_settings, can_moderate_listings, can_verify_vendors, can_manage_connectors)
         VALUES ($1, '*', TRUE, TRUE, TRUE, TRUE) ON CONFLICT (user_id, country_code) DO NOTHING`,
            [r.id]
          );
          await this.insertAuditTx(client, input.email, "CLAIM_SUPER_ADMIN", "user", extId, "First-run Super Admin access claimed.");
          return {
            id: uId,
            email: String(r.email),
            passwordHash: String(r.password_hash),
            fullName: String(r.full_name),
            role: "super_admin",
            countryCode: r.country_code,
            preferredCurrency: r.preferred_currency,
            countryScopes: [
              {
                userId: uId,
                countryCode: "*",
                canManageSettings: true,
                canModerateListings: true,
                canVerifyVendors: true,
                canManageConnectors: true
              }
            ],
            isActive: Boolean(r.is_active),
            createdAt: iso(r.created_at)
          };
        });
      }
      async ensureEnvAdminUser(email, passwordHash) {
        return withTransaction(async (client) => {
          const existing = await client.query(
            `SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE r.slug = 'super_admin' LIMIT 1`
          );
          if (existing.rowCount && existing.rows[0]) {
            const r2 = existing.rows[0];
            const uId2 = String(r2.external_id || r2.id);
            return {
              id: uId2,
              email: String(r2.email),
              passwordHash: String(r2.password_hash),
              fullName: String(r2.full_name),
              role: "super_admin",
              countryCode: r2.country_code,
              preferredCurrency: r2.preferred_currency,
              countryScopes: [
                {
                  userId: uId2,
                  countryCode: "*",
                  canManageSettings: true,
                  canModerateListings: true,
                  canVerifyVendors: true,
                  canManageConnectors: true
                }
              ],
              isActive: Boolean(r2.is_active),
              createdAt: iso(r2.created_at)
            };
          }
          const roleRes = await client.query(`SELECT id FROM roles WHERE slug = 'super_admin'`);
          const roleId = roleRes.rows[0]?.id ?? 1;
          const res = await client.query(
            `INSERT INTO users (external_id, email, password_hash, full_name, role_id, country_code, preferred_currency, is_active)
         VALUES ('usr-super-admin', $1, $2, 'Platform Super Admin', $3, 'RW', 'RWF', TRUE)
         ON CONFLICT (email) DO UPDATE SET role_id = EXCLUDED.role_id
         RETURNING *`,
            [email.toLowerCase(), passwordHash, roleId]
          );
          const r = res.rows[0];
          const uId = String(r.external_id || r.id);
          return {
            id: uId,
            email: String(r.email),
            passwordHash: String(r.password_hash),
            fullName: String(r.full_name),
            role: "super_admin",
            countryCode: r.country_code,
            preferredCurrency: r.preferred_currency,
            countryScopes: [
              {
                userId: uId,
                countryCode: "*",
                canManageSettings: true,
                canModerateListings: true,
                canVerifyVendors: true,
                canManageConnectors: true
              }
            ],
            isActive: Boolean(r.is_active),
            createdAt: iso(r.created_at)
          };
        });
      }
      async getUserByEmail(email) {
        const res = await pgQuery(
          `SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE LOWER(u.email) = LOWER($1) AND u.deleted_at IS NULL`,
          [email]
        );
        if (!res.rowCount) return null;
        const r = res.rows[0];
        const uId = String(r.external_id || r.id);
        const scopesMap = await this.getUserCountryScopesMapTx();
        return {
          id: uId,
          email: String(r.email),
          passwordHash: String(r.password_hash),
          fullName: String(r.full_name),
          role: r.role_slug,
          countryCode: r.country_code,
          preferredCurrency: r.preferred_currency,
          countryScopes: scopesMap.get(uId) ?? [],
          isActive: Boolean(r.is_active),
          createdAt: iso(r.created_at)
        };
      }
      async getUserById(userId) {
        const res = await pgQuery(
          `SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE (u.external_id = $1 OR u.id::text = $1) AND u.deleted_at IS NULL`,
          [userId]
        );
        if (!res.rowCount) return null;
        const r = res.rows[0];
        const uId = String(r.external_id || r.id);
        const scopesMap = await this.getUserCountryScopesMapTx();
        return {
          id: uId,
          email: String(r.email),
          passwordHash: String(r.password_hash),
          fullName: String(r.full_name),
          role: r.role_slug,
          countryCode: r.country_code,
          preferredCurrency: r.preferred_currency,
          countryScopes: scopesMap.get(uId) ?? [],
          isActive: Boolean(r.is_active),
          createdAt: iso(r.created_at)
        };
      }
      async createUser(input) {
        const extId = `usr-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const roleRes = await pgQuery(`SELECT id FROM roles WHERE slug = $1`, [input.role]);
        const roleId = roleRes.rows[0]?.id;
        if (!roleId) throw new Error(`Role "${input.role}" is missing in roles table.`);
        const countries = await this.getCountriesTx();
        const defaultCurr = countries.find((c) => c.code === input.countryCode)?.defaultCurrency ?? "RWF";
        const res = await pgQuery(
          `INSERT INTO users (external_id, email, password_hash, full_name, role_id, country_code, preferred_currency, is_active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
       RETURNING *`,
          [extId, input.email.toLowerCase(), input.passwordHash, input.fullName, roleId, input.countryCode, defaultCurr]
        );
        const r = res.rows[0];
        return {
          id: String(r.external_id || r.id),
          email: String(r.email),
          passwordHash: String(r.password_hash),
          fullName: String(r.full_name),
          role: input.role,
          countryCode: r.country_code,
          preferredCurrency: r.preferred_currency,
          countryScopes: [],
          isActive: Boolean(r.is_active),
          createdAt: iso(r.created_at)
        };
      }
      async getUserProfileData(userId) {
        const userRes = await pgQuery(
          `SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.external_id = $1 OR u.id::text = $1`,
          [userId]
        );
        if (!userRes.rowCount) return null;
        const uRow = userRes.rows[0];
        const pgUserId = Number(uRow.id);
        const uExtId = String(uRow.external_id || uRow.id);
        const scopesMap = await this.getUserCountryScopesMapTx();
        const user = {
          id: uExtId,
          email: String(uRow.email),
          passwordHash: String(uRow.password_hash),
          fullName: String(uRow.full_name),
          role: uRow.role_slug,
          countryCode: uRow.country_code,
          preferredCurrency: uRow.preferred_currency,
          countryScopes: scopesMap.get(uExtId) ?? [],
          isActive: Boolean(uRow.is_active),
          createdAt: iso(uRow.created_at)
        };
        const [favRes, alertRes, notifRes, ordRes, vendorRes] = await Promise.all([
          pgQuery(`SELECT COALESCE(f.external_id, f.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id, f.created_at FROM favorites f JOIN products p ON p.id = f.product_id WHERE f.user_id = $1 ORDER BY f.created_at DESC`, [pgUserId]),
          pgQuery(`SELECT COALESCE(pa.external_id, pa.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id, pa.target_price::float8 AS target_price, pa.currency_code, pa.is_active, pa.last_triggered_at, pa.created_at FROM price_alerts pa JOIN products p ON p.id = pa.product_id WHERE pa.user_id = $1 ORDER BY pa.created_at DESC`, [pgUserId]),
          pgQuery(`SELECT COALESCE(external_id, id::text) AS ext_id, title, body, notification_type, is_read, created_at FROM notifications WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`, [pgUserId]),
          pgQuery(`SELECT COALESCE(o.external_id, o.id::text) AS ext_id, o.order_number, COALESCE(v.external_id, v.id::text) AS vendor_ext_id, o.status, o.subtotal_amount::float8 AS subtotal_amount, o.commission_amount::float8 AS commission_amount, o.total_amount::float8 AS total_amount, o.currency_code, o.shipping_address, COALESCE(o.payment_provider, 'Platform') AS payment_provider, o.created_at FROM orders o JOIN vendors v ON v.id = o.vendor_id WHERE o.customer_user_id = $1 ORDER BY o.created_at DESC`, [pgUserId]),
          pgQuery(`SELECT * FROM vendors WHERE owner_user_id = $1 AND deleted_at IS NULL LIMIT 1`, [pgUserId])
        ]);
        const favorites = favRes.rows.map((r) => ({
          id: String(r.ext_id),
          userId: user.id,
          productId: String(r.prod_ext_id),
          createdAt: iso(r.created_at)
        }));
        const priceAlerts = alertRes.rows.map((r) => ({
          id: String(r.ext_id),
          userId: user.id,
          productId: String(r.prod_ext_id),
          targetPrice: Number(r.target_price),
          currencyCode: r.currency_code,
          isActive: Boolean(r.is_active),
          lastTriggeredAt: r.last_triggered_at ? iso(r.last_triggered_at) : null,
          createdAt: iso(r.created_at)
        }));
        const notifications = notifRes.rows.map((r) => ({
          id: String(r.ext_id),
          userId: user.id,
          title: String(r.title),
          body: String(r.body),
          notificationType: r.notification_type,
          isRead: Boolean(r.is_read),
          createdAt: iso(r.created_at)
        }));
        const orders = ordRes.rows.map((r) => ({
          id: String(r.ext_id),
          orderNumber: String(r.order_number),
          customerUserId: user.id,
          vendorId: String(r.vendor_ext_id),
          status: r.status,
          subtotalAmount: Number(r.subtotal_amount),
          commissionAmount: Number(r.commission_amount),
          totalAmount: Number(r.total_amount),
          currencyCode: r.currency_code,
          shippingAddress: String(r.shipping_address),
          paymentProvider: String(r.payment_provider),
          items: [],
          createdAt: iso(r.created_at)
        }));
        let vendor = null;
        let store = null;
        let vendorOrders = [];
        if (vendorRes.rowCount && vendorRes.rows[0]) {
          const vr = vendorRes.rows[0];
          const pgVendorId = Number(vr.id);
          vendor = mapPgVendorRow(vr, user.id);
          const storeRes = await pgQuery(`SELECT * FROM stores WHERE vendor_id = $1 AND deleted_at IS NULL LIMIT 1`, [pgVendorId]);
          if (storeRes.rowCount && storeRes.rows[0]) {
            store = mapPgStoreRow(storeRes.rows[0], vendor.id);
          }
          const vOrdRes = await pgQuery(`SELECT COALESCE(external_id, id::text) AS ext_id, order_number, status, subtotal_amount::float8 AS subtotal_amount, commission_amount::float8 AS commission_amount, total_amount::float8 AS total_amount, currency_code, shipping_address, COALESCE(payment_provider, 'Platform') AS payment_provider, created_at FROM orders WHERE vendor_id = $1 ORDER BY created_at DESC`, [pgVendorId]);
          vendorOrders = vOrdRes.rows.map((r) => ({
            id: String(r.ext_id),
            orderNumber: String(r.order_number),
            customerUserId: "",
            vendorId: vendor.id,
            status: r.status,
            subtotalAmount: Number(r.subtotal_amount),
            commissionAmount: Number(r.commission_amount),
            totalAmount: Number(r.total_amount),
            currencyCode: r.currency_code,
            shippingAddress: String(r.shipping_address),
            paymentProvider: String(r.payment_provider),
            items: [],
            createdAt: iso(r.created_at)
          }));
        }
        return { user, favorites, priceAlerts, notifications, orders, vendor, store, vendorOrders };
      }
      async toggleFavorite(userId, productId) {
        return withTransaction(async (client) => {
          const uRes = await client.query(`SELECT id FROM users WHERE external_id = $1 OR id::text = $1`, [userId]);
          const pRes = await client.query(`SELECT id FROM products WHERE external_id = $1 OR id::text = $1`, [productId]);
          if (!uRes.rowCount || !pRes.rowCount) throw new Error("Product or user not found.");
          const pgUserId = uRes.rows[0].id;
          const pgProdId = pRes.rows[0].id;
          const existing = await client.query(`SELECT id FROM favorites WHERE user_id = $1 AND product_id = $2`, [pgUserId, pgProdId]);
          let saved = false;
          if (existing.rowCount && existing.rowCount > 0) {
            await client.query(`DELETE FROM favorites WHERE user_id = $1 AND product_id = $2`, [pgUserId, pgProdId]);
          } else {
            await client.query(`INSERT INTO favorites (external_id, user_id, product_id) VALUES ($1, $2, $3)`, [`fav-${Date.now()}`, pgUserId, pgProdId]);
            saved = true;
          }
          const listRes = await client.query(
            `SELECT COALESCE(f.external_id, f.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id, f.created_at
         FROM favorites f JOIN products p ON p.id = f.product_id WHERE f.user_id = $1 ORDER BY f.created_at DESC`,
            [pgUserId]
          );
          return {
            saved,
            favorites: listRes.rows.map((r) => ({
              id: String(r.ext_id),
              userId,
              productId: String(r.prod_ext_id),
              createdAt: iso(r.created_at)
            }))
          };
        });
      }
      async createPriceAlert(userId, productId, targetPrice, currencyCode) {
        return withTransaction(async (client) => {
          const uRes = await client.query(`SELECT id FROM users WHERE external_id = $1 OR id::text = $1`, [userId]);
          const pRes = await client.query(`SELECT id FROM products WHERE external_id = $1 OR id::text = $1`, [productId]);
          if (!uRes.rowCount || !pRes.rowCount) throw new Error("Product or user not found.");
          const pgUserId = uRes.rows[0].id;
          const pgProdId = pRes.rows[0].id;
          const extId = `alt-${Date.now()}`;
          await client.query(
            `INSERT INTO price_alerts (external_id, user_id, product_id, target_price, currency_code) VALUES ($1, $2, $3, $4, $5)`,
            [extId, pgUserId, pgProdId, targetPrice, currencyCode]
          );
          const listRes = await client.query(
            `SELECT COALESCE(pa.external_id, pa.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id, pa.target_price::float8 AS target_price, pa.currency_code, pa.is_active, pa.last_triggered_at, pa.created_at
         FROM price_alerts pa JOIN products p ON p.id = pa.product_id WHERE pa.user_id = $1 ORDER BY pa.created_at DESC`,
            [pgUserId]
          );
          const priceAlerts = listRes.rows.map((r) => ({
            id: String(r.ext_id),
            userId,
            productId: String(r.prod_ext_id),
            targetPrice: Number(r.target_price),
            currencyCode: r.currency_code,
            isActive: Boolean(r.is_active),
            lastTriggeredAt: r.last_triggered_at ? iso(r.last_triggered_at) : null,
            createdAt: iso(r.created_at)
          }));
          return { alert: priceAlerts[0], priceAlerts };
        });
      }
      async deletePriceAlert(userId, alertId) {
        const res = await pgQuery(
          `DELETE FROM price_alerts pa USING users u WHERE pa.user_id = u.id AND (u.external_id = $1 OR u.id::text = $1) AND (pa.external_id = $2 OR pa.id::text = $2)`,
          [userId, alertId]
        );
        return (res.rowCount ?? 0) > 0;
      }
      async markNotificationsRead(userId) {
        await pgQuery(
          `UPDATE notifications n SET is_read = TRUE FROM users u WHERE n.user_id = u.id AND (u.external_id = $1 OR u.id::text = $1)`,
          [userId]
        );
      }
      async createAdminNotification(title, message) {
        const admins = await pgQuery(
          `SELECT id FROM users WHERE role IN ('admin', 'super_admin') AND is_active = TRUE`
        );
        for (const row of admins.rows) {
          await pgQuery(
            `INSERT INTO notifications (external_id, user_id, title, body, notification_type) VALUES ($1, $2, $3, $4, 'system')`,
            [`notif-swp-${Date.now()}-${row.id}`, row.id, title.slice(0, 180), message.slice(0, 600)]
          );
        }
      }
      async createOrder(input) {
        return withTransaction(async (client) => {
          const settings = await this.getSettingsTx(client);
          if (!settings.internalCheckoutEnabled) throw new Error("Internal marketplace checkout is currently disabled.");
          const currencies = await this.getCurrenciesTx(client);
          const uRes = await client.query(`SELECT id FROM users WHERE external_id = $1 OR id::text = $1`, [input.customerUserId]);
          if (!uRes.rowCount) throw new Error("Customer account not found.");
          const pgCustomerId = uRes.rows[0].id;
          let subtotalRwf = 0;
          let primaryVendorPgId = null;
          let primaryVendorExtId = "";
          let commissionRate = settings.defaultCommissionPercent;
          const lineItems = [];
          for (const entry of input.items) {
            if (!Number.isInteger(entry.quantity) || entry.quantity < 1 || entry.quantity > 50) {
              throw new Error("Invalid item quantity.");
            }
            const lRes = await client.query(
              `SELECT l.id, COALESCE(l.external_id, l.id::text) AS ext_id, l.raw_title, l.current_price::float8 AS current_price,
                  l.currency_code, l.purchase_channel, l.is_approved, s.vendor_id, COALESCE(v.external_id, v.id::text) AS vendor_ext_id,
                  v.subscription_plan_id, p.name AS product_name
           FROM product_listings l
           JOIN products p ON p.id = l.product_id
           LEFT JOIN stores s ON s.id = l.store_id
           LEFT JOIN vendors v ON v.id = s.vendor_id
           WHERE (l.external_id = $1 OR l.id::text = $1) AND l.deleted_at IS NULL`,
              [entry.listingId]
            );
            if (!lRes.rowCount) throw new Error(`Listing ${entry.listingId} not found.`);
            const l = lRes.rows[0];
            if (!l.is_approved) throw new Error(`Listing ${entry.listingId} is not active.`);
            if (l.purchase_channel !== "internal_checkout") {
              throw new Error(`Listing "${l.raw_title}" is an external seller listing.`);
            }
            if (l.vendor_id && primaryVendorPgId === null) {
              primaryVendorPgId = Number(l.vendor_id);
              primaryVendorExtId = String(l.vendor_ext_id);
              if (l.subscription_plan_id) {
                const pRes = await client.query(`SELECT commission_rate_percent::float8 FROM subscription_plans WHERE id = $1`, [l.subscription_plan_id]);
                if (pRes.rowCount) commissionRate = Number(pRes.rows[0].commission_rate_percent);
              }
            }
            const unitPrice = convertCurrency(Number(l.current_price), l.currency_code, "RWF", currencies);
            const lineTotal = unitPrice * entry.quantity;
            subtotalRwf += lineTotal;
            lineItems.push({
              pgListingId: Number(l.id),
              listingExtId: String(l.ext_id),
              productName: String(l.product_name || l.raw_title),
              quantity: entry.quantity,
              unitPrice,
              lineTotal
            });
          }
          if (primaryVendorPgId === null) {
            const vAny = await client.query(`SELECT id, COALESCE(external_id, id::text) AS external_id FROM vendors LIMIT 1`);
            if (!vAny.rowCount) throw new Error("No vendor assigned to order listings.");
            primaryVendorPgId = vAny.rows[0].id;
            primaryVendorExtId = vAny.rows[0].external_id;
          }
          const commissionAmount = Math.round(subtotalRwf * commissionRate / 100);
          const orderExtId = `ord-${Date.now()}`;
          const orderNumber = `RMH-${(/* @__PURE__ */ new Date()).getFullYear()}-${String(Date.now()).slice(-6)}`;
          const ordRes = await client.query(
            `INSERT INTO orders (external_id, order_number, customer_user_id, vendor_id, status, subtotal_amount, commission_amount, total_amount, currency_code, shipping_address, payment_provider)
         VALUES ($1, $2, $3, $4, 'pending', $5, $6, $5, 'RWF', $7, $8) RETURNING id, created_at`,
            [orderExtId, orderNumber, pgCustomerId, primaryVendorPgId, subtotalRwf, commissionAmount, input.shippingAddress, input.paymentProvider]
          );
          const pgOrderId = ordRes.rows[0].id;
          for (const item of lineItems) {
            await client.query(
              `INSERT INTO order_items (order_id, listing_id, product_name, quantity, unit_price, line_total) VALUES ($1, $2, $3, $4, $5, $6)`,
              [pgOrderId, item.pgListingId, item.productName, item.quantity, item.unitPrice, item.lineTotal]
            );
          }
          await client.query(
            `INSERT INTO commissions (order_id, vendor_id, rate_percent, amount, currency_code, status) VALUES ($1, $2, $3, $4, 'RWF', 'accrued')`,
            [pgOrderId, primaryVendorPgId, commissionRate, commissionAmount]
          );
          await client.query(
            `INSERT INTO notifications (external_id, user_id, title, body, notification_type) VALUES ($1, $2, $3, $4, 'order_update')`,
            [`ntf-${Date.now()}`, pgCustomerId, `Order ${orderNumber} Recorded`, `Total ${subtotalRwf.toLocaleString()} RWF via ${input.paymentProvider}.`]
          );
          return {
            id: orderExtId,
            orderNumber,
            customerUserId: input.customerUserId,
            vendorId: primaryVendorExtId,
            countryCode: input.countryCode,
            status: "pending",
            subtotalAmount: subtotalRwf,
            commissionAmount,
            totalAmount: subtotalRwf,
            currencyCode: "RWF",
            shippingAddress: input.shippingAddress,
            paymentProvider: input.paymentProvider,
            items: lineItems.map((i) => ({
              listingId: i.listingExtId,
              productName: i.productName,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              lineTotal: i.lineTotal
            })),
            createdAt: iso(ordRes.rows[0].created_at)
          };
        });
      }
      async reportListing(listingId, actorEmail, reason) {
        return withTransaction(async (client) => {
          const res = await client.query(
            `UPDATE product_listings SET is_reported = TRUE, report_reason = $2 WHERE external_id = $1 OR id::text = $1`,
            [listingId, reason]
          );
          if (!res.rowCount) return false;
          await this.insertAuditTx(client, actorEmail, "REPORT_LISTING", "listing", listingId, reason);
          return true;
        });
      }
      async upsertVendorStore(input) {
        return withTransaction(async (client) => {
          const uRes = await client.query(`SELECT id FROM users WHERE external_id = $1 OR id::text = $1`, [input.ownerUserId]);
          if (!uRes.rowCount) throw new Error("User account not found.");
          const pgUserId = uRes.rows[0].id;
          const countries = await this.getCountriesTx(client);
          const { country, currency } = resolveVendorCountryAndCurrency(input.countryCode, input.defaultCurrency, countries);
          const supportedCountries = input.supportedCountries && input.supportedCountries.length ? Array.from(/* @__PURE__ */ new Set([country.code, ...input.supportedCountries])) : input.crossBorderEnabled ? [country.code, "RW", "KE", "UG", "TZ", "BI", "CD"].filter((v, i, a) => a.indexOf(v) === i) : [country.code];
          const deliveryDestinations = input.deliveryDestinations ?? [`${input.city}, ${country.code}`];
          const productCategoryIds = input.productCategoryIds ?? [];
          const verificationDocuments = input.verificationDocuments ?? [];
          const vExist = await client.query(`SELECT * FROM vendors WHERE owner_user_id = $1 AND deleted_at IS NULL LIMIT 1`, [pgUserId]);
          let pgVendorId;
          let vendor;
          if (!vExist.rowCount) {
            const extId = `vnd-${Date.now()}`;
            const trialEnds = new Date(Date.now() + 30 * 864e5).toISOString();
            const ins = await client.query(
              `INSERT INTO vendors (
             external_id, owner_user_id, business_name, registration_number, tax_id,
             contact_email, contact_phone, country_code, default_currency, supported_countries,
             cross_border_enabled, city, business_address, product_categories_json, logo_url,
             verification_documents_json, verification_status, internal_checkout_enabled,
             subscription_plan_id, subscription_status, trial_ends_at
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13, $14::jsonb, $15, $16::jsonb, 'pending', FALSE, 'plan-free-trial', 'trial', $17) RETURNING *`,
              [
                extId,
                pgUserId,
                input.businessName,
                input.registrationNumber || "PENDING-REG",
                input.taxId || null,
                input.contactEmail || input.ownerEmail,
                input.contactPhone,
                country.code,
                currency,
                JSON.stringify(supportedCountries),
                Boolean(input.crossBorderEnabled),
                input.city,
                input.businessAddress || "",
                JSON.stringify(productCategoryIds),
                input.logoUrl || null,
                JSON.stringify(verificationDocuments),
                trialEnds
              ]
            );
            const r = ins.rows[0];
            pgVendorId = Number(r.id);
            vendor = mapPgVendorRow(r, input.ownerUserId);
          } else {
            const cur = vExist.rows[0];
            pgVendorId = Number(cur.id);
            const upd = await client.query(
              `UPDATE vendors
           SET business_name = $2,
               registration_number = COALESCE(NULLIF($3, ''), registration_number),
               tax_id = COALESCE($4, tax_id),
               contact_email = COALESCE(NULLIF($5, ''), contact_email),
               contact_phone = COALESCE(NULLIF($6, ''), contact_phone),
               city = $7,
               business_address = COALESCE($8, business_address),
               country_code = $9,
               default_currency = $10,
               supported_countries = $11::jsonb,
               cross_border_enabled = COALESCE($12, cross_border_enabled),
               product_categories_json = COALESCE($13::jsonb, product_categories_json),
               logo_url = COALESCE($14, logo_url),
               verification_documents_json = COALESCE($15::jsonb, verification_documents_json),
               updated_at = NOW()
           WHERE id = $1 RETURNING *`,
              [
                pgVendorId,
                input.businessName,
                input.registrationNumber,
                input.taxId !== void 0 ? input.taxId : null,
                input.contactEmail || "",
                input.contactPhone,
                input.city,
                input.businessAddress !== void 0 ? input.businessAddress : null,
                country.code,
                currency,
                JSON.stringify(supportedCountries),
                typeof input.crossBorderEnabled === "boolean" ? input.crossBorderEnabled : null,
                input.productCategoryIds !== void 0 ? JSON.stringify(input.productCategoryIds) : null,
                input.logoUrl !== void 0 ? input.logoUrl : null,
                input.verificationDocuments !== void 0 ? JSON.stringify(input.verificationDocuments) : null
              ]
            );
            vendor = mapPgVendorRow(upd.rows[0], input.ownerUserId);
          }
          const sExist = await client.query(`SELECT * FROM stores WHERE vendor_id = $1 AND deleted_at IS NULL LIMIT 1`, [pgVendorId]);
          let store;
          const storeApproved = canonicalizeVerificationStatus(vendor.verificationStatus) === "verified";
          if (!sExist.rowCount) {
            const extId = `str-${Date.now()}`;
            const slug = `${input.storeName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString().slice(-4)}`;
            const ins = await client.query(
              `INSERT INTO stores (
             external_id, vendor_id, name, slug, description, website_url, logo_url,
             location_label, business_address, contact_email, contact_phone, country_code,
             default_currency, delivery_destinations, product_categories_json, is_active, is_approved
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, TRUE, $16) RETURNING *`,
              [
                extId,
                pgVendorId,
                input.storeName,
                slug,
                input.description,
                input.websiteUrl,
                input.logoUrl || vendor.logoUrl || null,
                `${input.city}, ${country.code}`,
                input.businessAddress || vendor.businessAddress || "",
                input.contactEmail || vendor.contactEmail,
                input.contactPhone || vendor.contactPhone,
                country.code,
                currency,
                JSON.stringify(deliveryDestinations),
                JSON.stringify(productCategoryIds),
                storeApproved
              ]
            );
            store = mapPgStoreRow(ins.rows[0], vendor.id);
          } else {
            const cur = sExist.rows[0];
            const upd = await client.query(
              `UPDATE stores
           SET name = $2, description = $3, website_url = $4, logo_url = COALESCE($5, logo_url),
               location_label = $6, business_address = COALESCE($7, business_address),
               contact_email = COALESCE(NULLIF($8, ''), contact_email),
               contact_phone = COALESCE(NULLIF($9, ''), contact_phone),
               country_code = $10, default_currency = $11, delivery_destinations = $12::jsonb,
               product_categories_json = COALESCE($13::jsonb, product_categories_json), updated_at = NOW()
           WHERE id = $1 RETURNING *`,
              [
                cur.id,
                input.storeName,
                input.description,
                input.websiteUrl,
                input.logoUrl !== void 0 ? input.logoUrl : null,
                `${input.city}, ${country.code}`,
                input.businessAddress !== void 0 ? input.businessAddress : null,
                input.contactEmail || "",
                input.contactPhone || "",
                country.code,
                currency,
                JSON.stringify(deliveryDestinations),
                input.productCategoryIds !== void 0 ? JSON.stringify(input.productCategoryIds) : null
              ]
            );
            store = mapPgStoreRow(upd.rows[0], vendor.id);
          }
          return { vendor, store };
        });
      }
      async createVendorProduct(input) {
        return withTransaction(async (client) => {
          const currencies = await this.getCurrenciesTx(client);
          const products = await this.getProductsTx(false, client);
          const uRes = await client.query(`SELECT id FROM users WHERE external_id = $1 OR id::text = $1`, [input.ownerUserId]);
          const pgUserId = uRes.rows[0]?.id;
          const vRes = pgUserId ? await client.query(`SELECT v.*, COALESCE(v.external_id, v.id::text) AS vendor_ext_id, s.id AS store_pg_id, COALESCE(s.external_id, s.id::text) AS store_ext_id, s.name AS store_name, s.location_label, s.delivery_destinations AS store_delivery FROM vendors v LEFT JOIN stores s ON s.vendor_id = v.id WHERE v.owner_user_id = $1 LIMIT 1`, [pgUserId]) : null;
          const vRow = vRes?.rows[0];
          let publishLiveImmediately = true;
          let maxVariants = 10;
          if (vRow) {
            const policy = canVendorPublishProducts(vRow.verification_status);
            if (!policy.allowed) throw new Error(`FORBIDDEN: ${policy.reason}`);
            publishLiveImmediately = policy.publishLiveImmediately;
            const planRes = await client.query(`SELECT * FROM subscription_plans WHERE id = $1 LIMIT 1`, [vRow.subscription_plan_id || "plan-free-trial"]);
            const plan = planRes.rows[0] ? mapPgPlanRow(planRes.rows[0]) : null;
            if (plan) {
              maxVariants = plan.maxVariantsPerProduct ?? 10;
              const cntRes = await client.query(
                `SELECT COUNT(*)::int AS cnt FROM product_listings WHERE (seller_id = $1 OR store_id = $2) AND deleted_at IS NULL`,
                [vRow.id, vRow.store_pg_id ?? -1]
              );
              if ((cntRes.rows[0]?.cnt ?? 0) >= plan.maxListings) {
                throw new Error(`PLAN_LIMIT: Your ${plan.name} plan allows up to ${plan.maxListings} products.`);
              }
            }
          }
          const sanitizedVariants = sanitizeProductVariants(input.variants, maxVariants);
          const catRes = await client.query(`SELECT id FROM product_categories WHERE external_id = $1 OR id::text = $1 OR slug = $1 LIMIT 1`, [input.categoryId]);
          const pgCatId = catRes.rows[0]?.id ?? (await client.query(`SELECT id FROM product_categories LIMIT 1`)).rows[0].id;
          const mktRes = await client.query(`SELECT id FROM marketplaces WHERE slug = 'kigali-vendor-portal' LIMIT 1`);
          const pgMktId = mktRes.rows[0]?.id ?? null;
          let bestUncertain = null;
          let product = products.find((p) => {
            const m = computeProductMatchScore(p.name, input.name);
            if (m.compatible && !m.shouldGroup && m.needsHumanReview && !bestUncertain) bestUncertain = { product: p, score: m };
            return m.compatible && m.shouldGroup;
          });
          const now = (/* @__PURE__ */ new Date()).toISOString();
          let pgProdId;
          if (!product) {
            const prodExtId = `prd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
            const slug = `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString().slice(-4)}`;
            const brand = normalizeBrandName(input.brand, input.name) || input.brand;
            const specs = { Brand: brand, Condition: input.condition };
            if (input.color) specs.Color = input.color;
            if (input.sizeLabel) specs.Size = input.sizeLabel;
            if (input.packaging) specs.Packaging = input.packaging;
            const insP = await client.query(
              `INSERT INTO products (external_id, canonical_slug, name, brand, model_code, normalized_specs_key, category_id, description, specs_json, search_count, view_count, is_approved)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, 1, 1, TRUE) RETURNING id`,
              [prodExtId, slug, input.name, brand, input.modelCode || "VENDOR-SKU", input.name.toLowerCase(), pgCatId, input.description, JSON.stringify(specs)]
            );
            pgProdId = insP.rows[0].id;
            if (input.imageUrl) {
              await client.query(
                `INSERT INTO product_images (product_id, image_url, is_primary, sort_order) VALUES ($1, $2, TRUE, 0)`,
                [pgProdId, input.imageUrl]
              );
            }
            product = {
              id: prodExtId,
              canonicalSlug: slug,
              name: input.name,
              brand,
              modelCode: input.modelCode || "VENDOR-SKU",
              gtin: input.gtin,
              color: input.color,
              sizeLabel: input.sizeLabel,
              packaging: input.packaging,
              normalizedSpecsKey: input.name.toLowerCase(),
              categoryId: input.categoryId,
              description: input.description,
              images: input.imageUrl ? [input.imageUrl] : [],
              specs,
              searchCount: 1,
              viewCount: 1,
              isApproved: true,
              createdAt: now,
              updatedAt: now
            };
          } else {
            const pLookup = await client.query(`SELECT id FROM products WHERE external_id = $1 OR id::text = $1`, [product.id]);
            pgProdId = pLookup.rows[0].id;
          }
          const lstExtId = `lst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const availability = input.stockQuantity > 0 ? input.stockQuantity <= 3 ? "low_stock" : "in_stock" : "out_of_stock";
          const sellerName = String(vRow?.store_name || vRow?.business_name || input.ownerEmail);
          const sellerLocation = String(vRow?.location_label || "Kigali, Rwanda");
          const countryCode = vRow?.country_code || "RW";
          const purchaseChannel = vRow?.internal_checkout_enabled ? "internal_checkout" : "external_seller";
          const availableCountries = input.availableCountries && input.availableCountries.length ? input.availableCountries : Array.isArray(vRow?.supported_countries) && vRow.supported_countries.length ? vRow.supported_countries : [countryCode];
          const deliveryDestinations = input.deliveryDestinations && input.deliveryDestinations.length ? input.deliveryDestinations : Array.isArray(vRow?.store_delivery) ? vRow.store_delivery : [sellerLocation];
          const listingType = input.listingType ?? (availableCountries.length > 1 ? "cross_border" : "local_stock");
          const insL = await client.query(
            `INSERT INTO product_listings (
           external_id, product_id, marketplace_id, store_id, seller_id, seller_country_code,
           available_countries, delivery_destinations, listing_type, seller_name, seller_location,
           country_code, raw_title, product_url, image_url, gtin, model_number, color, size_label,
           packaging, variants_json, condition, availability, stock_quantity, current_price,
           currency_code, data_provenance, purchase_channel, is_approved, last_verified_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9, $10, $11, $6, $12, $13, $14, $15, $16, $17, $18, $19, $20::jsonb, $21, $22, $23, $24, $25, 'verified_vendor', $26, $27, NOW()) RETURNING id`,
            [
              lstExtId,
              pgProdId,
              pgMktId,
              vRow?.store_pg_id ?? null,
              vRow?.id ?? null,
              countryCode,
              JSON.stringify(availableCountries),
              JSON.stringify(deliveryDestinations),
              listingType,
              sellerName,
              sellerLocation,
              input.name,
              input.productUrl,
              input.imageUrl || null,
              input.gtin || null,
              input.modelCode || null,
              input.color || null,
              input.sizeLabel || null,
              input.packaging || null,
              JSON.stringify(sanitizedVariants),
              input.condition,
              availability,
              Math.max(0, Math.floor(input.stockQuantity)),
              input.price,
              input.currencyCode,
              purchaseChannel,
              publishLiveImmediately
            ]
          );
          const pgListingId = insL.rows[0].id;
          await client.query(
            `INSERT INTO price_history (external_id, listing_id, product_id, country_code, previous_price, new_price, price, original_currency, currency_code, normalized_currency, normalized_rwf, source, availability_after)
         VALUES ($1, $2, $3, $4, NULL, $5, $5, $6, $6, 'RWF', $7, $8, $9)`,
            [`ph-${Date.now()}`, pgListingId, pgProdId, countryCode, input.price, input.currencyCode, convertCurrency(input.price, input.currencyCode, "RWF", currencies), `${sellerName} (Vendor Portal)`, availability]
          );
          let matchQueued = false;
          if (bestUncertain) {
            const rev = bestUncertain;
            const pCand = await client.query(`SELECT id FROM products WHERE external_id = $1 OR id::text = $1`, [rev.product.id]);
            if (pCand.rowCount) {
              await client.query(
                `INSERT INTO product_matches (external_id, canonical_product_id, listing_id, candidate_title, confidence_score, image_similarity, match_method, status, rationale)
             VALUES ($1, $2, $3, $4, $5, $6, 'deterministic_spec', 'pending_review', $7) ON CONFLICT DO NOTHING`,
                [`mat-${Date.now()}`, pCand.rows[0].id, pgListingId, input.name, rev.score.confidence, rev.score.imageSimilarity, `Moderate confidence (${Math.round(rev.score.confidence * 100)}%) vs "${rev.product.name}".`]
              );
              matchQueued = true;
            }
          }
          const listing = {
            id: lstExtId,
            productId: product.id,
            sellerId: vRow?.vendor_ext_id ? String(vRow.vendor_ext_id) : void 0,
            marketplaceId: "con-vendor-portal",
            storeId: vRow?.store_ext_id ? String(vRow.store_ext_id) : void 0,
            sellerName,
            sellerLocation,
            countryCode,
            sellerCountryCode: countryCode,
            availableCountries,
            deliveryDestinations,
            listingType,
            rawTitle: input.name,
            productUrl: input.productUrl,
            imageUrl: input.imageUrl,
            gtin: input.gtin,
            modelNumber: input.modelCode,
            color: input.color,
            sizeLabel: input.sizeLabel,
            packaging: input.packaging,
            variants: sanitizedVariants,
            condition: input.condition,
            availability,
            stockQuantity: Math.max(0, Math.floor(input.stockQuantity)),
            currentPrice: input.price,
            originalPrice: null,
            currencyCode: input.currencyCode,
            dataProvenance: "verified_vendor",
            purchaseChannel,
            isSponsored: false,
            isApproved: publishLiveImmediately,
            clickCount: 0,
            searchAppearances: 0,
            lastVerifiedAt: now,
            lastScannedAt: now,
            createdAt: now
          };
          return { product, listing, matchQueued };
        });
      }
      async importVendorCsv(input) {
        const parsed = parseCsvListings(input.csvText);
        if (parsed.rows.length === 0) throw new Error(parsed.errors[0] || "No valid rows found in CSV.");
        const existingListings = await this.getListingsTx(false);
        let importedCount = 0;
        let duplicatesSkipped = 0;
        const errors = [...parsed.errors];
        for (const row of parsed.rows) {
          const dup = detectDuplicateListing(
            { marketplaceId: "con-vendor-portal", productUrl: row.productUrl, sellerName: input.ownerEmail, rawTitle: row.title },
            existingListings
          );
          if (dup) {
            duplicatesSkipped += 1;
            continue;
          }
          try {
            await this.createVendorProduct({
              ownerUserId: input.ownerUserId,
              ownerEmail: input.ownerEmail,
              name: row.title,
              brand: row.brand,
              categoryId: row.categorySlug,
              description: row.description,
              price: row.price,
              currencyCode: row.currencyCode,
              condition: row.condition,
              stockQuantity: row.stockQuantity,
              productUrl: row.productUrl,
              listingType: row.listingType,
              availableCountries: row.availableCountries,
              deliveryDestinations: row.deliveryDestinations
            });
            importedCount += 1;
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Row import error";
            if (msg.startsWith("PLAN_LIMIT:")) {
              errors.push(msg.replace(/^PLAN_LIMIT:\s*/, ""));
              break;
            }
            throw err;
          }
        }
        return { importedCount, duplicatesSkipped, errors };
      }
      async updateVendorListing(input) {
        return withTransaction(async (client) => {
          const currencies = await this.getCurrenciesTx(client);
          const lRes = await client.query(
            `SELECT l.*, COALESCE(l.external_id, l.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id,
                s.vendor_id, v.owner_user_id, v.verification_status, COALESCE(u.external_id, u.id::text) AS owner_ext_id
         FROM product_listings l
         JOIN products p ON p.id = l.product_id
         LEFT JOIN stores s ON s.id = l.store_id
         LEFT JOIN vendors v ON v.id = COALESCE(l.seller_id, s.vendor_id)
         LEFT JOIN users u ON u.id = v.owner_user_id
         WHERE (l.external_id = $1 OR l.id::text = $1) AND l.deleted_at IS NULL FOR UPDATE OF l`,
            [input.listingId]
          );
          if (!lRes.rowCount) throw new Error("Listing not found.");
          const l = lRes.rows[0];
          if (!input.isAdmin) {
            if (String(l.owner_ext_id) !== input.actorUserId && String(l.owner_user_id) !== input.actorUserId) {
              throw new Error("FORBIDDEN: You can only modify your own store listings.");
            }
            if (l.verification_status) {
              const policy = canVendorPublishProducts(l.verification_status);
              if (!policy.allowed) throw new Error(`FORBIDDEN: ${policy.reason}`);
            }
          }
          const prevPrice = Number(l.current_price);
          const prevAvail = l.availability;
          let nextQty = l.stock_quantity !== null ? Number(l.stock_quantity) : 10;
          let nextAvail = prevAvail;
          if (input.stockQuantity !== void 0) {
            nextQty = Math.max(0, Math.floor(input.stockQuantity));
            nextAvail = nextQty === 0 ? "out_of_stock" : nextQty <= 3 ? "low_stock" : "in_stock";
          }
          const priceChanged = input.currentPrice !== void 0 && input.currentPrice !== prevPrice;
          const nextPrice = input.currentPrice ?? prevPrice;
          const sanitizedVariants = input.variants !== void 0 ? sanitizeProductVariants(input.variants, 20) : null;
          await client.query(
            `UPDATE product_listings
         SET current_price = $2,
             original_price = CASE WHEN $3 THEN current_price ELSE original_price END,
             stock_quantity = $4,
             availability = $5,
             image_url = COALESCE($6, image_url),
             variants_json = COALESCE($7::jsonb, variants_json),
             last_scanned_at = NOW(),
             last_verified_at = NOW(),
             updated_at = NOW()
         WHERE id = $1`,
            [
              l.id,
              nextPrice,
              priceChanged,
              nextQty,
              nextAvail,
              input.imageUrl !== void 0 ? input.imageUrl : null,
              sanitizedVariants !== null ? JSON.stringify(sanitizedVariants) : null
            ]
          );
          if (priceChanged || nextAvail !== prevAvail) {
            await client.query(
              `INSERT INTO price_history (external_id, listing_id, product_id, previous_price, new_price, price, original_currency, currency_code, normalized_currency, normalized_rwf, source, availability_before, availability_after)
           VALUES ($1, $2, $3, $4, $5, $5, $6, $6, 'RWF', $7, $8, $9, $10)`,
              [`ph-${Date.now()}`, l.id, l.product_id, prevPrice, nextPrice, l.currency_code, convertCurrency(nextPrice, l.currency_code, "RWF", currencies), `${l.seller_name} (Vendor Update)`, prevAvail, nextAvail]
            );
          }
          const updatedList = (await this.getListingsTx(false, client)).find((item) => item.id === String(l.ext_id));
          return updatedList;
        });
      }
      async listVendorIntegrations(ownerUserId, isAdmin = false) {
        const res = isAdmin ? await pgQuery(
          `SELECT vi.*, COALESCE(v.external_id, v.id::text) AS vendor_ext_id, COALESCE(s.external_id, s.id::text) AS store_ext_id
           FROM vendor_integrations vi
           JOIN vendors v ON v.id = vi.vendor_id
           JOIN stores s ON s.id = vi.store_id
           ORDER BY vi.created_at DESC`
        ) : await pgQuery(
          `SELECT vi.*, COALESCE(v.external_id, v.id::text) AS vendor_ext_id, COALESCE(s.external_id, s.id::text) AS store_ext_id
           FROM vendor_integrations vi
           JOIN vendors v ON v.id = vi.vendor_id
           JOIN stores s ON s.id = vi.store_id
           JOIN users u ON u.id = v.owner_user_id
           WHERE u.external_id = $1 OR u.id::text = $1
           ORDER BY vi.created_at DESC`,
          [ownerUserId]
        );
        return res.rows.map((r) => ({
          id: String(r.external_id || r.id),
          vendorId: String(r.vendor_ext_id),
          storeId: String(r.store_ext_id),
          platform: r.platform,
          label: String(r.label),
          endpointUrl: String(r.endpoint_url),
          authHeaderEnv: r.auth_header_env ? String(r.auth_header_env) : void 0,
          syncFrequencyMinutes: Number(r.sync_frequency_minutes ?? 720),
          isEnabled: Boolean(r.is_enabled),
          lastSyncAt: r.last_sync_at ? iso(r.last_sync_at) : null,
          lastStatus: r.last_status,
          lastError: r.last_error ? String(r.last_error) : null,
          importedCount: Number(r.imported_count ?? 0),
          createdAt: iso(r.created_at),
          updatedAt: iso(r.updated_at)
        }));
      }
      async upsertVendorIntegration(input) {
        return withTransaction(async (client) => {
          const vRes = await client.query(
            `SELECT v.*, s.id AS store_pg_id, COALESCE(v.external_id, v.id::text) AS vendor_ext_id, COALESCE(s.external_id, s.id::text) AS store_ext_id
         FROM vendors v
         JOIN users u ON u.id = v.owner_user_id
         JOIN stores s ON s.vendor_id = v.id
         WHERE (u.external_id = $1 OR u.id::text = $1) AND v.deleted_at IS NULL LIMIT 1`,
            [input.ownerUserId]
          );
          if (!vRes.rowCount) throw new Error("Register your merchant profile before connecting a store feed.");
          const vRow = vRes.rows[0];
          const policy = canVendorPublishProducts(vRow.verification_status);
          if (!policy.allowed) throw new Error(`FORBIDDEN: ${policy.reason}`);
          const normalizedUrl = normalizeMerchantIntegrationUrl(input.platform, input.endpointUrl);
          const freq = Math.max(30, Math.min(10080, Number(input.syncFrequencyMinutes ?? 720)));
          if (input.id) {
            const upd = await client.query(
              `UPDATE vendor_integrations
           SET platform = $2, label = $3, endpoint_url = $4, auth_header_env = $5, sync_frequency_minutes = $6, is_enabled = COALESCE($7, is_enabled), updated_at = NOW()
           WHERE (external_id = $1 OR id::text = $1) AND vendor_id = $8 RETURNING *`,
              [input.id, input.platform, input.label.trim().slice(0, 120), normalizedUrl, input.authHeaderEnv?.trim() || null, freq, input.isEnabled ?? null, vRow.id]
            );
            if (upd.rowCount) {
              const r2 = upd.rows[0];
              return {
                id: String(r2.external_id || r2.id),
                vendorId: String(vRow.vendor_ext_id),
                storeId: String(vRow.store_ext_id),
                platform: r2.platform,
                label: String(r2.label),
                endpointUrl: String(r2.endpoint_url),
                authHeaderEnv: r2.auth_header_env ? String(r2.auth_header_env) : void 0,
                syncFrequencyMinutes: Number(r2.sync_frequency_minutes),
                isEnabled: Boolean(r2.is_enabled),
                lastSyncAt: r2.last_sync_at ? iso(r2.last_sync_at) : null,
                lastStatus: r2.last_status,
                lastError: r2.last_error ? String(r2.last_error) : null,
                importedCount: Number(r2.imported_count ?? 0),
                createdAt: iso(r2.created_at),
                updatedAt: iso(r2.updated_at)
              };
            }
          }
          const extId = `vint-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const ins = await client.query(
            `INSERT INTO vendor_integrations (external_id, vendor_id, store_id, platform, label, endpoint_url, auth_header_env, sync_frequency_minutes, is_enabled)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) RETURNING *`,
            [extId, vRow.id, vRow.store_pg_id, input.platform, input.label.trim().slice(0, 120), normalizedUrl, input.authHeaderEnv?.trim() || null, freq, input.isEnabled ?? true]
          );
          const r = ins.rows[0];
          await this.insertAuditTx(client, input.ownerEmail, "UPSERT_VENDOR_INTEGRATION", "vendor_integration", extId, `Configured ${input.platform} feed.`);
          return {
            id: extId,
            vendorId: String(vRow.vendor_ext_id),
            storeId: String(vRow.store_ext_id),
            platform: r.platform,
            label: String(r.label),
            endpointUrl: String(r.endpoint_url),
            authHeaderEnv: r.auth_header_env ? String(r.auth_header_env) : void 0,
            syncFrequencyMinutes: Number(r.sync_frequency_minutes),
            isEnabled: Boolean(r.is_enabled),
            lastSyncAt: null,
            lastStatus: "never_synced",
            lastError: null,
            importedCount: 0,
            createdAt: iso(r.created_at),
            updatedAt: iso(r.updated_at)
          };
        });
      }
      async deleteVendorIntegration(integrationId, actorUserId, isAdmin) {
        return withTransaction(async (client) => {
          const res = isAdmin ? await client.query(`DELETE FROM vendor_integrations WHERE external_id = $1 OR id::text = $1`, [integrationId]) : await client.query(
            `DELETE FROM vendor_integrations vi USING vendors v, users u
             WHERE vi.vendor_id = v.id AND v.owner_user_id = u.id
               AND (vi.external_id = $1 OR vi.id::text = $1)
               AND (u.external_id = $2 OR u.id::text = $2)`,
            [integrationId, actorUserId]
          );
          return Boolean(res.rowCount);
        });
      }
      async recordVendorIntegrationSync(input) {
        const existingList = await this.listVendorIntegrations(input.ownerUserId, Boolean(input.isAdmin));
        const integration = existingList.find((i) => i.id === input.integrationId);
        if (!integration) throw new Error("Store integration not found.");
        if (input.errorMessage) {
          await pgQuery(
            `UPDATE vendor_integrations SET last_sync_at = NOW(), last_status = 'error', last_error = $2, updated_at = NOW() WHERE external_id = $1 OR id::text = $1`,
            [integration.id, input.errorMessage]
          );
          return {
            integration: { ...integration, lastStatus: "error", lastError: input.errorMessage, lastSyncAt: (/* @__PURE__ */ new Date()).toISOString() },
            importedCount: 0,
            duplicatesSkipped: 0,
            errors: [input.errorMessage]
          };
        }
        const existingListings = await this.getListingsTx(false);
        let importedCount = 0;
        let duplicatesSkipped = 0;
        const errors = [];
        for (const item of input.items) {
          const dup = detectDuplicateListing(
            { marketplaceId: `vendor-${integration.platform}`, productUrl: item.productUrl, sellerName: input.ownerEmail, rawTitle: item.title },
            existingListings
          );
          if (dup) {
            duplicatesSkipped += 1;
            continue;
          }
          try {
            await this.createVendorProduct({
              ownerUserId: input.ownerUserId,
              ownerEmail: input.ownerEmail,
              name: item.title,
              brand: item.brand,
              categoryId: item.categorySlug,
              description: item.description,
              price: item.price,
              currencyCode: item.currency,
              condition: item.condition,
              stockQuantity: item.stockQuantity,
              productUrl: item.productUrl,
              imageUrl: item.imageUrl,
              variants: item.variants,
              listingType: "authorized_feed"
            });
            importedCount += 1;
          } catch (err) {
            const msg = err instanceof Error ? err.message : "Feed sync item failed";
            errors.push(msg.replace(/^PLAN_LIMIT:\s*/, ""));
            if (msg.startsWith("PLAN_LIMIT:")) break;
          }
        }
        await pgQuery(
          `UPDATE vendor_integrations SET last_sync_at = NOW(), last_status = 'ok', last_error = $2, imported_count = imported_count + $3, updated_at = NOW() WHERE external_id = $1 OR id::text = $1`,
          [integration.id, errors[0] ?? null, importedCount]
        );
        const refreshed = (await this.listVendorIntegrations(input.ownerUserId, Boolean(input.isAdmin))).find((i) => i.id === integration.id) ?? integration;
        return { integration: refreshed, importedCount, duplicatesSkipped, errors };
      }
      async updateVendorSubscriptionPlan(ownerUserId, planId) {
        return withTransaction(async (client) => {
          const pRes = await client.query(`SELECT * FROM subscription_plans WHERE id = $1 AND COALESCE(is_active, TRUE) = TRUE LIMIT 1`, [planId]);
          if (!pRes.rowCount) throw new Error("Subscription plan not found or inactive.");
          const plan = mapPgPlanRow(pRes.rows[0]);
          const nextStatus = plan.tier === "free_trial" ? "trial" : "active";
          const upd = await client.query(
            `UPDATE vendors v
         SET subscription_plan_id = $2, subscription_status = $3, updated_at = NOW()
         FROM users u
         WHERE v.owner_user_id = u.id AND (u.external_id = $1 OR u.id::text = $1) AND v.deleted_at IS NULL
         RETURNING v.*`,
            [ownerUserId, plan.id, nextStatus]
          );
          if (!upd.rowCount) throw new Error("Register your business profile before selecting a subscription plan.");
          return mapPgVendorRow(upd.rows[0], ownerUserId);
        });
      }
      async getVendorAnalytics(ownerUserId) {
        const profile = await this.getUserProfileData(ownerUserId);
        if (!profile?.vendor) return null;
        const [products, allListings, currencies, plansRes] = await Promise.all([
          this.getProductsTx(false),
          this.getListingsTx(false),
          this.getCurrenciesTx(),
          pgQuery(`SELECT * FROM subscription_plans WHERE id = $1 LIMIT 1`, [profile.vendor.subscriptionPlanId])
        ]);
        const plan = plansRes.rows[0] ? mapPgPlanRow(plansRes.rows[0]) : null;
        return buildVendorAnalyticsReport({
          vendor: profile.vendor,
          store: profile.store,
          plan,
          products,
          allListings,
          currencies
        });
      }
      async recordListingClick(listingId) {
        const res = await pgQuery(
          `UPDATE product_listings SET click_count = COALESCE(click_count, 0) + 1 WHERE external_id = $1 OR id::text = $1`,
          [listingId]
        );
        return Boolean(res.rowCount);
      }
      async listConnectors() {
        return this.getConnectorsTx();
      }
      async getConnector(connectorId) {
        const all = await this.getConnectorsTx();
        return all.find((c) => c.id === connectorId || c.slug === connectorId) ?? null;
      }
      async createConnector(input) {
        return withTransaction(async (client) => {
          const extId = `con-${Date.now()}`;
          const slug = `${input.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${Date.now().toString().slice(-4)}`;
          const isPortal = input.accessMode === "vendor_portal";
          const status = isPortal ? "active" : input.endpointUrl ? "paused" : "unavailable";
          const statusNote = isPortal ? "Direct merchant portal active." : input.endpointUrl ? "Configured by administrator. Test with authorised data before enabling." : "Awaiting written authorisation and feed/API endpoint.";
          const mRes = await client.query(
            `INSERT INTO marketplaces (slug, name, base_url, country_code, access_mode, status, status_note, robots_txt_respected)
         VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE) RETURNING id`,
            [slug, input.name, input.baseUrl, input.countryCode, input.accessMode, status, statusNote]
          );
          await client.query(
            `INSERT INTO marketplace_connectors (
           external_id, marketplace_id, connector_key, endpoint_url, scan_interval_minutes,
           max_products_per_scan, max_requests_per_minute, auto_retry, max_retries, retry_backoff_seconds,
           is_enabled, is_demo_source, last_health_status, auth_config_json, extraction_config_json,
           compliance_json, last_test_passed
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14::jsonb, $15::jsonb, $16::jsonb, $17)`,
            [
              extId,
              mRes.rows[0].id,
              slug,
              input.endpointUrl,
              input.scanIntervalMinutes ?? 1440,
              input.maxProductsPerScan ?? 100,
              input.maxRequestsPerMinute ?? 10,
              input.autoRetry ?? true,
              input.maxRetries ?? 3,
              input.retryBackoffSeconds ?? 15,
              isPortal,
              Boolean(input.isDemoSource),
              status,
              JSON.stringify(input.authConfig ?? { type: "none" }),
              JSON.stringify(input.extractionConfig ?? { format: "json_feed" }),
              input.compliance ? JSON.stringify(input.compliance) : null,
              isPortal
            ]
          );
          await this.insertAuditTx(client, input.actorEmail, "ADD_CONNECTOR", "connector", extId, `Added marketplace connector "${input.name}".`);
          const created = (await this.getConnectorsTx(client)).find((c) => c.id === extId);
          return created;
        });
      }
      async updateConnector(connectorId, actorEmail, patch) {
        return withTransaction(async (client) => {
          const cRes = await client.query(
            `SELECT mc.*, m.slug, m.id AS mkt_id FROM marketplace_connectors mc JOIN marketplaces m ON m.id = mc.marketplace_id WHERE mc.external_id = $1 OR mc.id::text = $1`,
            [connectorId]
          );
          if (!cRes.rowCount) return null;
          const cur = cRes.rows[0];
          const nextEndpoint = patch.endpointUrl !== void 0 && cur.slug !== "rwanda-partner-feed" ? patch.endpointUrl : cur.endpoint_url;
          const nextCompliance = patch.compliance ? { ...cur.compliance_json || {}, ...patch.compliance, lastReviewedAt: (/* @__PURE__ */ new Date()).toISOString() } : null;
          await client.query(
            `UPDATE marketplace_connectors
         SET endpoint_url = $2,
             is_enabled = COALESCE($3, is_enabled),
             last_health_status = COALESCE($4, last_health_status),
             scan_interval_minutes = COALESCE($5, scan_interval_minutes),
             max_products_per_scan = COALESCE($6, max_products_per_scan),
             max_requests_per_minute = COALESCE($7, max_requests_per_minute),
             auto_retry = COALESCE($8, auto_retry),
             max_retries = COALESCE($9, max_retries),
             retry_backoff_seconds = COALESCE($10, retry_backoff_seconds),
             is_demo_source = COALESCE($11, is_demo_source),
             auth_config_json = COALESCE($12::jsonb, auth_config_json),
             extraction_config_json = COALESCE($13::jsonb, extraction_config_json),
             compliance_json = COALESCE($14::jsonb, compliance_json),
             last_tested_at = COALESCE($15, last_tested_at),
             last_test_passed = COALESCE($16, last_test_passed),
             last_error = CASE WHEN $17::boolean THEN $18 ELSE last_error END,
             updated_at = NOW()
         WHERE id = $1`,
            [
              cur.id,
              nextEndpoint,
              patch.isEnabled ?? null,
              patch.status ?? null,
              patch.scanIntervalMinutes ?? null,
              patch.maxProductsPerScan ?? null,
              patch.maxRequestsPerMinute ?? null,
              patch.autoRetry ?? null,
              patch.maxRetries ?? null,
              patch.retryBackoffSeconds ?? null,
              patch.isDemoSource ?? null,
              patch.authConfig ? JSON.stringify(patch.authConfig) : null,
              patch.extractionConfig ? JSON.stringify(patch.extractionConfig) : null,
              nextCompliance ? JSON.stringify(nextCompliance) : null,
              patch.lastTestedAt ?? null,
              patch.lastTestPassed ?? null,
              patch.lastError !== void 0,
              patch.lastError ?? null
            ]
          );
          if (patch.statusNote !== void 0 || patch.status !== void 0) {
            await client.query(
              `UPDATE marketplaces SET status = COALESCE($2, status), status_note = COALESCE($3, status_note), updated_at = NOW() WHERE id = $1`,
              [cur.mkt_id, patch.status ?? null, patch.statusNote ?? null]
            );
          }
          if (!actorEmail.startsWith("system:")) {
            await this.insertAuditTx(client, actorEmail, "UPDATE_CONNECTOR", "connector", connectorId, `Updated connector configuration.`);
          }
          return (await this.getConnectorsTx(client)).find((c) => c.id === connectorId) ?? null;
        });
      }
      async getScanJobsTx(limit = 60, client) {
        const sql = `
      SELECT sj.*, COALESCE(sj.external_id, sj.id::text) AS ext_id,
             COALESCE(mc.external_id, mc.id::text) AS con_ext_id, m.name AS connector_name
      FROM scan_jobs sj
      JOIN marketplace_connectors mc ON mc.id = sj.connector_id
      JOIN marketplaces m ON m.id = mc.marketplace_id
      ORDER BY sj.started_at DESC LIMIT $1
    `;
        const res = client ? await client.query(sql, [limit]) : await pgQuery(sql, [limit]);
        const jobIds = res.rows.map((r) => Number(r.id));
        const logsMap = /* @__PURE__ */ new Map();
        if (jobIds.length > 0) {
          const lRes = client ? await client.query(`SELECT * FROM scan_logs WHERE scan_job_id = ANY($1::int[]) ORDER BY created_at ASC`, [jobIds]) : await pgQuery(`SELECT * FROM scan_logs WHERE scan_job_id = ANY($1::int[]) ORDER BY created_at ASC`, [jobIds]);
          for (const lr of lRes.rows) {
            const list = logsMap.get(Number(lr.scan_job_id)) ?? [];
            list.push({
              id: String(lr.id),
              scanJobId: String(lr.scan_job_id),
              level: lr.level,
              message: String(lr.message),
              createdAt: iso(lr.created_at)
            });
            logsMap.set(Number(lr.scan_job_id), list);
          }
        }
        return res.rows.map((r) => ({
          id: String(r.ext_id),
          connectorId: String(r.con_ext_id),
          connectorName: String(r.connector_name),
          status: r.status,
          triggerSource: r.trigger_source || "manual",
          attemptCount: Number(r.attempt_count ?? 1),
          maxAttempts: Number(r.max_attempts ?? 3),
          nextRetryAt: r.next_retry_at ? iso(r.next_retry_at) : null,
          timeoutMs: Number(r.timeout_ms ?? 15e3),
          cancelRequested: Boolean(r.cancel_requested),
          productsDiscovered: Number(r.products_discovered),
          productsUpdated: Number(r.products_updated),
          priceChangesDetected: Number(r.price_changes_detected),
          stockChangesDetected: Number(r.stock_changes_detected ?? 0),
          duplicatesSkipped: Number(r.duplicates_skipped ?? 0),
          unavailableMarked: Number(r.unavailable_marked),
          startedAt: iso(r.started_at),
          finishedAt: r.finished_at ? iso(r.finished_at) : null,
          logs: logsMap.get(Number(r.id)) ?? []
        }));
      }
      async createScanJob(input) {
        const extId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
        const cRes = await pgQuery(`SELECT id FROM marketplace_connectors WHERE external_id = $1 OR id::text = $1`, [input.connectorId]);
        if (!cRes.rowCount) throw new Error("Marketplace connector not found.");
        const pgConnId = cRes.rows[0].id;
        const now = (/* @__PURE__ */ new Date()).toISOString();
        await pgQuery(
          `INSERT INTO scan_jobs (external_id, connector_id, status, trigger_source, attempt_count, max_attempts, timeout_ms, cancel_requested, started_at)
       VALUES ($1, $2, 'queued', $3, 0, $4, $5, FALSE, $6)`,
          [extId, pgConnId, input.triggerSource, input.maxAttempts, input.timeoutMs, now]
        );
        return await this.getScanJob(extId);
      }
      async getScanJob(jobId) {
        const all = await this.getScanJobsTx(100);
        return all.find((j) => j.id === jobId) ?? null;
      }
      async listDueScanJobs() {
        const all = await this.getScanJobsTx(100);
        const now = Date.now();
        return all.filter((j) => j.status === "queued" && (!j.nextRetryAt || new Date(j.nextRetryAt).getTime() <= now));
      }
      async claimQueuedScanJob(jobId) {
        return withTransaction(async (client) => {
          const res = await client.query(
            `UPDATE scan_jobs SET status = 'running', attempt_count = attempt_count + 1, started_at = NOW()
         WHERE (external_id = $1 OR id::text = $1) AND status = 'queued' RETURNING id`,
            [jobId]
          );
          if (!res.rowCount) return null;
          return (await this.getScanJobsTx(100, client)).find((j) => j.id === jobId) ?? null;
        });
      }
      async requestCancelScanJob(jobId, actorEmail) {
        return withTransaction(async (client) => {
          const res = await client.query(
            `UPDATE scan_jobs SET cancel_requested = TRUE,
                status = CASE WHEN status = 'queued' THEN 'cancelled' ELSE status END,
                finished_at = CASE WHEN status = 'queued' THEN NOW() ELSE finished_at END
         WHERE external_id = $1 OR id::text = $1 RETURNING id`,
            [jobId]
          );
          if (!res.rowCount) return null;
          await this.insertAuditTx(client, actorEmail, "CANCEL_SCAN_JOB", "scan_job", jobId, `Requested cancellation for job ${jobId}.`);
          return (await this.getScanJobsTx(100, client)).find((j) => j.id === jobId) ?? null;
        });
      }
      async saveScanJobOutcome(input) {
        return withTransaction(async (client) => {
          const jRes = await client.query(
            `UPDATE scan_jobs
         SET status = $2, attempt_count = $3, next_retry_at = $4,
             products_discovered = $5, products_updated = $6, price_changes_detected = $7,
             stock_changes_detected = $8, duplicates_skipped = $9, unavailable_marked = $10,
             finished_at = $11
         WHERE external_id = $1 OR id::text = $1
         RETURNING id, connector_id`,
            [
              input.job.id,
              input.job.status,
              input.job.attemptCount,
              input.job.nextRetryAt,
              input.job.productsDiscovered,
              input.job.productsUpdated,
              input.job.priceChangesDetected,
              input.job.stockChangesDetected,
              input.job.duplicatesSkipped,
              input.job.unavailableMarked,
              input.job.finishedAt
            ]
          );
          if (jRes.rowCount) {
            const pgJobId = jRes.rows[0].id;
            const pgConnId = jRes.rows[0].connector_id;
            await client.query(`DELETE FROM scan_logs WHERE scan_job_id = $1`, [pgJobId]);
            for (const l of input.job.logs) {
              await client.query(`INSERT INTO scan_logs (scan_job_id, level, message, created_at) VALUES ($1, $2, $3, $4)`, [
                pgJobId,
                l.level,
                l.message,
                l.createdAt
              ]);
            }
            await client.query(
              `UPDATE marketplace_connectors SET last_health_status = $2, last_scan_at = NOW(), last_error = $3, last_success_at = COALESCE($4, last_success_at), consecutive_failures = $5, updated_at = NOW() WHERE id = $1`,
              [pgConnId, input.connectorStatus, input.lastError, input.lastSuccessAt, input.consecutiveFailures]
            );
            await client.query(
              `UPDATE marketplaces m SET status = $2, status_note = $3, updated_at = NOW() FROM marketplace_connectors mc WHERE mc.id = $1 AND mc.marketplace_id = m.id`,
              [pgConnId, input.connectorStatus, input.connectorStatusNote]
            );
          }
          return (await this.getScanJobsTx(100, client)).find((j) => j.id === input.job.id) ?? input.job;
        });
      }
      async applyScannedListingsBatch(input) {
        return withTransaction(async (client) => {
          const currencies = await this.getCurrenciesTx(client);
          const existingProducts = await this.getProductsTx(false, client);
          const existingListings = await this.getListingsTx(false, client);
          const cRes = await client.query(`SELECT marketplace_id FROM marketplace_connectors WHERE external_id = $1 OR id::text = $1`, [input.connector.id]);
          const pgMarketplaceId = cRes.rows[0]?.marketplace_id ?? null;
          const now = (/* @__PURE__ */ new Date()).toISOString();
          const limit = Math.min(input.items.length, input.connector.maxProductsPerScan);
          let productsDiscovered = 0;
          let productsUpdated = 0;
          let priceChangesDetected = 0;
          let stockChangesDetected = 0;
          let duplicatesSkipped = 0;
          const logs = [];
          const seenExtIds = /* @__PURE__ */ new Set();
          for (let i = 0; i < limit; i++) {
            const item = input.items[i];
            if (seenExtIds.has(item.externalId)) {
              duplicatesSkipped += 1;
              continue;
            }
            seenExtIds.add(item.externalId);
            const existingListing = existingListings.find(
              (l) => l.marketplaceId === input.connector.id && l.externalListingId === item.externalId
            );
            if (existingListing) {
              const prevPrice = existingListing.currentPrice;
              const prevAvail = existingListing.availability;
              const priceChanged = prevPrice !== item.price;
              const stockChanged = prevAvail !== item.availability;
              await client.query(
                `UPDATE product_listings SET current_price = $2, original_price = CASE WHEN $3 THEN current_price ELSE original_price END, availability = $4, image_url = COALESCE($5, image_url), last_verified_at = NOW(), last_scanned_at = NOW(), updated_at = NOW() WHERE external_id = $1 OR id::text = $1`,
                [existingListing.id, item.price, priceChanged, item.availability, item.imageUrl ?? null]
              );
              if (priceChanged) priceChangesDetected += 1;
              if (stockChanged) stockChangesDetected += 1;
              if (priceChanged || stockChanged) {
                const lPg = await client.query(`SELECT id, product_id FROM product_listings WHERE external_id = $1 OR id::text = $1`, [existingListing.id]);
                if (lPg.rowCount) {
                  await client.query(
                    `INSERT INTO price_history (external_id, listing_id, product_id, country_code, previous_price, new_price, price, original_currency, currency_code, normalized_currency, normalized_rwf, source, availability_before, availability_after)
                 VALUES ($1,$2,$3,$4,$5,$6,$6,$7,$7,'RWF',$8,$9,$10,$11)`,
                    [`ph-${Date.now()}-${i}`, lPg.rows[0].id, lPg.rows[0].product_id, existingListing.sellerCountryCode || item.countryCode, prevPrice, item.price, item.currency, convertCurrency(item.price, item.currency, "RWF", currencies), input.connector.name, prevAvail, item.availability]
                  );
                }
              }
              productsUpdated += 1;
              continue;
            }
            const dup = detectDuplicateListing(
              { marketplaceId: input.connector.id, externalListingId: item.externalId, productUrl: item.productUrl, sellerName: item.sellerName, rawTitle: item.title },
              existingListings
            );
            if (dup) {
              duplicatesSkipped += 1;
              continue;
            }
            let matchedProduct = existingProducts.find((p) => {
              const score = computeProductMatchScore(p.name, item.title, { imageUrlA: p.images[0], imageUrlB: item.imageUrl });
              return score.compatible && score.shouldGroup;
            });
            let pgProdId;
            if (!matchedProduct) {
              const catRes = await client.query(`SELECT id FROM product_categories WHERE slug = $1 LIMIT 1`, [item.categorySlug]);
              const catPgId = catRes.rows[0]?.id ?? (await client.query(`SELECT id FROM product_categories LIMIT 1`)).rows[0].id;
              const prodExtId = `prd-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
              const slug = `${item.title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}-${Date.now().toString().slice(-4)}`;
              const brand = normalizeBrandName(item.brand, item.title) || item.brand;
              const pIns = await client.query(
                `INSERT INTO products (external_id, canonical_slug, name, brand, model_code, normalized_specs_key, category_id, description, specs_json, search_count, view_count, is_approved)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,1,1,TRUE) RETURNING id`,
                [prodExtId, slug, item.title, brand, item.externalId, item.title.toLowerCase(), catPgId, item.description, JSON.stringify({ Source: input.connector.name })]
              );
              pgProdId = pIns.rows[0].id;
              if (item.imageUrl) {
                await client.query(`INSERT INTO product_images (product_id, image_url, alt_text, is_primary, sort_order) VALUES ($1,$2,$3,TRUE,0)`, [pgProdId, item.imageUrl, item.title]);
              }
              productsDiscovered += 1;
            } else {
              const pLookup = await client.query(`SELECT id FROM products WHERE external_id = $1 OR id::text = $1`, [matchedProduct.id]);
              pgProdId = pLookup.rows[0].id;
              productsUpdated += 1;
            }
            const lstExtId = `lst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
            const availableCountries = item.availableCountries?.length ? item.availableCountries : [item.countryCode];
            const deliveryDestinations = item.deliveryDestinations ?? [];
            const listingType = item.listingType ?? "authorized_feed";
            const lIns = await client.query(
              `INSERT INTO product_listings (external_id, product_id, marketplace_id, external_listing_id, seller_name, seller_location, country_code, seller_country_code, available_countries, delivery_destinations, listing_type, raw_title, product_url, image_url, condition, availability, current_price, currency_code, data_provenance, purchase_channel, is_approved, last_verified_at)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$7,$8::jsonb,$9::jsonb,$10,$11,$12,$13,$14,$15,$16,$17,'authorized_feed','external_seller',TRUE,NOW()) RETURNING id`,
              [lstExtId, pgProdId, pgMarketplaceId, item.externalId, item.sellerName, item.sellerLocation, item.countryCode, JSON.stringify(availableCountries), JSON.stringify(deliveryDestinations), listingType, item.title, item.productUrl, item.imageUrl ?? null, item.condition, item.availability, item.price, item.currency]
            );
            await client.query(
              `INSERT INTO price_history (external_id, listing_id, product_id, country_code, previous_price, new_price, price, original_currency, currency_code, normalized_currency, normalized_rwf, source, availability_after)
           VALUES ($1,$2,$3,$4,NULL,$5,$5,$6,$6,'RWF',$7,$8,$9)`,
              [`ph-${Date.now()}-${i}`, lIns.rows[0].id, pgProdId, item.countryCode, item.price, item.currency, convertCurrency(item.price, item.currency, "RWF", currencies), input.connector.name, item.availability]
            );
          }
          return { productsDiscovered, productsUpdated, priceChangesDetected, stockChangesDetected, duplicatesSkipped, unavailableMarked: 0, logs };
        });
      }
      async getMarketBriefStats(country) {
        const trends = await this.getTrends("RWF", country);
        return {
          country,
          totalProducts: trends.totals.products,
          totalListings: trends.totals.listings,
          topSearched: trends.mostSearched.slice(0, 4).map((m) => ({ name: m.product.name, searches: m.product.searchCount })),
          priceDrops: trends.decreasingPrices.map((d) => ({ name: d.product.name, dropPercent: Math.abs(d.priceChangePercent) }))
        };
      }
      async getAdminOverview() {
        const [
          usersRes,
          scopesMap,
          vendorsRes,
          storesRes,
          products,
          listings,
          connectors,
          scanJobs,
          matchesRes,
          ordersRes,
          auditRes,
          categories,
          currencies,
          countries,
          deliveryDestinations,
          fxProviderConfig,
          fxRateHistory,
          plansRes,
          settings
        ] = await Promise.all([
          pgQuery(`SELECT u.*, r.slug AS role_slug FROM users u JOIN roles r ON r.id = u.role_id WHERE u.deleted_at IS NULL ORDER BY u.created_at DESC`),
          this.getUserCountryScopesMapTx(),
          pgQuery(`SELECT v.*, COALESCE(u.external_id, u.id::text) AS owner_ext_id FROM vendors v JOIN users u ON u.id = v.owner_user_id WHERE v.deleted_at IS NULL ORDER BY v.created_at DESC`),
          pgQuery(`SELECT s.*, COALESCE(v.external_id, v.id::text) AS vendor_ext_id FROM stores s JOIN vendors v ON v.id = s.vendor_id WHERE s.deleted_at IS NULL`),
          this.getProductsTx(false),
          this.getListingsTx(false),
          this.getConnectorsTx(),
          this.getScanJobsTx(60),
          pgQuery(`SELECT pm.*, COALESCE(pm.external_id, pm.id::text) AS ext_id, COALESCE(p.external_id, p.id::text) AS prod_ext_id, COALESCE(l.external_id, l.id::text) AS lst_ext_id, COALESCE(pm.candidate_title, l.raw_title) AS title FROM product_matches pm JOIN products p ON p.id = pm.canonical_product_id JOIN product_listings l ON l.id = pm.listing_id ORDER BY pm.created_at DESC`),
          pgQuery(`SELECT o.*, COALESCE(o.external_id, o.id::text) AS ext_id, COALESCE(u.external_id, u.id::text) AS cust_ext_id, COALESCE(v.external_id, v.id::text) AS vnd_ext_id FROM orders o JOIN users u ON u.id = o.customer_user_id JOIN vendors v ON v.id = o.vendor_id ORDER BY o.created_at DESC`),
          pgQuery(`SELECT COALESCE(external_id, id::text) AS ext_id, actor_email, action, target_type, target_id, details_json, created_at FROM audit_logs ORDER BY created_at DESC LIMIT 200`),
          this.getCategoriesTx(),
          this.getCurrenciesTx(),
          this.getCountriesTx(),
          this.getDeliveryDestinationsTx(),
          this.getFxProviderConfigTx(),
          this.getFxRateHistoryTx(),
          pgQuery(`SELECT * FROM subscription_plans ORDER BY monthly_price_rwf ASC`),
          this.getSettingsTx()
        ]);
        const users = usersRes.rows.map((r) => {
          const uid2 = String(r.external_id || r.id);
          return toPublicUser({
            id: uid2,
            email: String(r.email),
            passwordHash: "",
            fullName: String(r.full_name),
            role: r.role_slug,
            countryCode: r.country_code,
            preferredCurrency: r.preferred_currency,
            countryScopes: scopesMap.get(uid2) ?? [],
            isActive: Boolean(r.is_active),
            createdAt: iso(r.created_at)
          });
        });
        const vendors = vendorsRes.rows.map((r) => mapPgVendorRow(r, String(r.owner_ext_id)));
        const stores = storesRes.rows.map((r) => mapPgStoreRow(r, String(r.vendor_ext_id)));
        const productMatches = matchesRes.rows.map((r) => ({
          id: String(r.ext_id),
          canonicalProductId: String(r.prod_ext_id),
          listingId: String(r.lst_ext_id),
          candidateTitle: String(r.title),
          confidenceScore: Number(r.confidence_score),
          imageSimilarity: r.image_similarity !== null ? Number(r.image_similarity) : null,
          matchMethod: r.match_method,
          status: r.status,
          rationale: String(r.rationale || ""),
          reviewedByEmail: r.reviewed_by_email ? String(r.reviewed_by_email) : null,
          reviewedAt: r.reviewed_at ? iso(r.reviewed_at) : null,
          createdAt: iso(r.created_at)
        }));
        const orders = ordersRes.rows.map((r) => ({
          id: String(r.ext_id),
          orderNumber: String(r.order_number),
          customerUserId: String(r.cust_ext_id),
          vendorId: String(r.vnd_ext_id),
          status: r.status,
          subtotalAmount: Number(r.subtotal_amount),
          commissionAmount: Number(r.commission_amount),
          totalAmount: Number(r.total_amount),
          currencyCode: r.currency_code,
          shippingAddress: String(r.shipping_address),
          paymentProvider: String(r.payment_provider || "Platform"),
          items: [],
          createdAt: iso(r.created_at)
        }));
        const auditLogs = auditRes.rows.map((r) => ({
          id: String(r.ext_id),
          actorEmail: String(r.actor_email || "system"),
          action: String(r.action),
          targetType: String(r.target_type),
          targetId: String(r.target_id),
          details: String(r.details_json?.details ?? JSON.stringify(r.details_json)),
          createdAt: iso(r.created_at)
        }));
        const subscriptionPlans = plansRes.rows.map((r) => mapPgPlanRow(r));
        return {
          users,
          vendors,
          stores,
          products,
          listings,
          connectors,
          scanJobs,
          productMatches,
          orders,
          auditLogs,
          categories,
          currencies,
          countries,
          deliveryDestinations,
          fxProviderConfig,
          fxRateHistory,
          subscriptionPlans: plansRes.rows.map((r) => mapPgPlanRow(r)),
          ...await (async () => {
            const bi = await this.adminListBusinessIntelligenceOverview();
            return {
              businessIntelligencePlans: bi.plans,
              businessIntelligenceSubscriptions: bi.subscriptions,
              intelligenceReportExports: bi.exports
            };
          })(),
          settings
        };
      }
      async getVendorById(vendorId) {
        const res = await pgQuery(
          `SELECT v.*, COALESCE(u.external_id, u.id::text) AS owner_ext_id FROM vendors v JOIN users u ON u.id = v.owner_user_id WHERE (v.external_id = $1 OR v.id::text = $1) AND v.deleted_at IS NULL LIMIT 1`,
          [vendorId]
        );
        if (!res.rowCount) return null;
        return mapPgVendorRow(res.rows[0], String(res.rows[0].owner_ext_id));
      }
      async getListingById(listingId) {
        const listings = await this.getListingsTx(false);
        return listings.find((l) => l.id === listingId) ?? null;
      }
      async updateVendorStatus(vendorId, actorEmail, status, internalCheckoutEnabled, options) {
        return withTransaction(async (client) => {
          const canonicalStatus = canonicalizeVerificationStatus(status);
          const res = await client.query(
            `UPDATE vendors
         SET verification_status = $2,
             internal_checkout_enabled = COALESCE($3, internal_checkout_enabled),
             verification_note = COALESCE($4, verification_note),
             verified_by_email = $5,
             verified_at = CASE WHEN $2 = 'verified' THEN NOW() ELSE verified_at END,
             subscription_plan_id = COALESCE($6, subscription_plan_id),
             updated_at = NOW()
         WHERE external_id = $1 OR id::text = $1
         RETURNING *, (SELECT COALESCE(external_id, id::text) FROM users WHERE id = owner_user_id) AS owner_ext_id`,
            [
              vendorId,
              canonicalStatus,
              internalCheckoutEnabled ?? null,
              options?.verificationNote !== void 0 ? options.verificationNote.trim() : null,
              actorEmail,
              options?.subscriptionPlanId ?? null
            ]
          );
          if (!res.rowCount) return null;
          const r = res.rows[0];
          const nextStoreApproved = typeof options?.storeApproved === "boolean" ? options.storeApproved : canonicalStatus === "verified";
          await client.query(
            `UPDATE stores SET is_approved = $2, approved_at = CASE WHEN $2 THEN COALESCE(approved_at, NOW()) ELSE approved_at END, updated_at = NOW() WHERE vendor_id = $1`,
            [r.id, nextStoreApproved]
          );
          if (canonicalStatus === "verified") {
            await client.query(`UPDATE product_listings SET is_approved = TRUE, updated_at = NOW() WHERE seller_id = $1`, [r.id]);
          } else if (canonicalStatus === "suspended" || canonicalStatus === "rejected") {
            await client.query(`UPDATE product_listings SET is_approved = FALSE, updated_at = NOW() WHERE seller_id = $1`, [r.id]);
          }
          await this.insertAuditTx(client, actorEmail, "UPDATE_VENDOR_STATUS", "vendor", vendorId, `Set vendor status=${canonicalStatus}.`);
          return mapPgVendorRow(r, String(r.owner_ext_id));
        });
      }
      async updateSubscriptionPlanConfig(planId, actorEmail, patch) {
        return withTransaction(async (client) => {
          const res = await client.query(
            `UPDATE subscription_plans
         SET name = COALESCE($2, name),
             target_audience = COALESCE($3, target_audience),
             monthly_price_rwf = COALESCE($4, monthly_price_rwf),
             max_listings = COALESCE($5, max_listings),
             listing_visibility = COALESCE($6, listing_visibility),
             csv_bulk_import = COALESCE($7, csv_bulk_import),
             feed_integrations_enabled = COALESCE($8, feed_integrations_enabled),
             market_intel_access = COALESCE($9, market_intel_access),
             max_variants_per_product = COALESCE($10, max_variants_per_product),
             trial_days = COALESCE($11, trial_days),
             commission_rate_percent = COALESCE($12, commission_rate_percent),
             is_active = COALESCE($13, is_active)
         WHERE id = $1 RETURNING *`,
            [
              planId,
              patch.name ?? null,
              patch.targetAudience ?? null,
              patch.monthlyPriceRwf ?? null,
              patch.maxListings ?? null,
              patch.listingVisibility ?? null,
              patch.csvBulkImport ?? null,
              patch.feedIntegrationsEnabled ?? null,
              patch.marketIntelAccess ?? null,
              patch.maxVariantsPerProduct ?? null,
              patch.trialDays ?? null,
              patch.commissionRatePercent ?? null,
              patch.isActive ?? null
            ]
          );
          if (!res.rowCount) return null;
          await this.insertAuditTx(client, actorEmail, "UPDATE_SUBSCRIPTION_PLAN", "subscription_plan", planId, `Updated subscription plan configuration.`);
          return mapPgPlanRow(res.rows[0]);
        });
      }
      async updateUserAccount(userId, actorEmail, patch) {
        return withTransaction(async (client) => {
          let roleId = null;
          if (patch.role && ["customer", "vendor", "market_researcher", "admin"].includes(patch.role)) {
            const rRes = await client.query(`SELECT id FROM roles WHERE slug = $1`, [patch.role]);
            roleId = rRes.rows[0]?.id ?? null;
          }
          const res = await client.query(
            `UPDATE users SET is_active = COALESCE($2, is_active), role_id = COALESCE($3, role_id), updated_at = NOW() WHERE external_id = $1 OR id::text = $1 RETURNING *`,
            [userId, patch.isActive ?? null, roleId]
          );
          if (!res.rowCount) return null;
          await this.insertAuditTx(client, actorEmail, "UPDATE_USER", "user", userId, `Updated user account.`);
          const user = await this.getUserById(userId);
          return user ? toPublicUser(user) : null;
        });
      }
      async moderateListing(listingId, actorEmail, patch) {
        return withTransaction(async (client) => {
          const res = await client.query(
            `UPDATE product_listings SET is_approved = COALESCE($2, is_approved), is_sponsored = COALESCE($3, is_sponsored), is_reported = COALESCE($4, is_reported), updated_at = NOW() WHERE external_id = $1 OR id::text = $1 RETURNING COALESCE(external_id, id::text) AS ext_id`,
            [listingId, patch.isApproved ?? null, patch.isSponsored ?? null, patch.isReported ?? null]
          );
          if (!res.rowCount) return null;
          await this.insertAuditTx(client, actorEmail, "MODERATE_LISTING", "listing", listingId, `Updated listing moderation flags.`);
          return (await this.getListingsTx(false, client)).find((l) => l.id === String(res.rows[0].ext_id)) ?? null;
        });
      }
      async decideProductMatch(matchId, actorEmail, status) {
        return withTransaction(async (client) => {
          const res = await client.query(
            `UPDATE product_matches SET status = $2, reviewed_by_email = $3, reviewed_at = NOW() WHERE external_id = $1 OR id::text = $1 RETURNING *`,
            [matchId, status, actorEmail]
          );
          if (!res.rowCount) return null;
          const r = res.rows[0];
          if (status === "approved") {
            await client.query(`UPDATE product_listings SET product_id = $2 WHERE id = $1`, [r.listing_id, r.canonical_product_id]);
          }
          await this.insertAuditTx(client, actorEmail, "REVIEW_PRODUCT_MATCH", "product_match", matchId, `Marked match ${status}.`);
          return {
            id: String(r.external_id || r.id),
            canonicalProductId: String(r.canonical_product_id),
            listingId: String(r.listing_id),
            candidateTitle: String(r.candidate_title || ""),
            confidenceScore: Number(r.confidence_score),
            matchMethod: r.match_method,
            status: r.status,
            rationale: String(r.rationale || ""),
            reviewedByEmail: actorEmail,
            reviewedAt: iso(r.reviewed_at),
            createdAt: iso(r.created_at)
          };
        });
      }
      async setUserCountryScopes(userId, actorEmail, scopes) {
        return withTransaction(async (client) => {
          const uRes = await client.query(`SELECT id, COALESCE(external_id, id::text) AS external_id FROM users WHERE external_id = $1 OR id::text = $1`, [userId]);
          if (!uRes.rowCount) return null;
          const pgUserId = uRes.rows[0].id;
          const uExtId = uRes.rows[0].external_id;
          await client.query(`DELETE FROM admin_country_scopes WHERE user_id = $1`, [pgUserId]);
          for (const s of scopes) {
            const code = s.countryCode === "*" ? "*" : String(s.countryCode).toUpperCase();
            await client.query(
              `INSERT INTO admin_country_scopes (user_id, country_code, can_manage_settings, can_moderate_listings, can_verify_vendors, can_manage_connectors)
           VALUES ($1, $2, $3, $4, $5, $6)`,
              [pgUserId, code, Boolean(s.canManageSettings), Boolean(s.canModerateListings), Boolean(s.canVerifyVendors), Boolean(s.canManageConnectors)]
            );
          }
          await this.insertAuditTx(client, actorEmail, "UPDATE_ADMIN_COUNTRY_SCOPES", "user", uExtId, `Assigned country scopes: ${scopes.map((s) => s.countryCode).join(", ") || "none"}.`);
          const user = await this.getUserById(uExtId);
          return user ? toPublicUser(user) : null;
        });
      }
      async createCategory(actorEmail, name) {
        return withTransaction(async (client) => {
          const extId = `cat-${Date.now()}`;
          const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
          const countRes = await client.query(`SELECT COUNT(*)::int AS cnt FROM product_categories`);
          const sortOrder = (countRes.rows[0]?.cnt ?? 0) + 1;
          await client.query(`INSERT INTO product_categories (external_id, slug, name, sort_order) VALUES ($1,$2,$3,$4)`, [extId, slug, name, sortOrder]);
          await this.insertAuditTx(client, actorEmail, "CREATE_CATEGORY", "category", extId, `Created category "${name}".`);
          return { id: extId, slug, name, sortOrder };
        });
      }
      async updateCountryConfig(actorEmail, countryCode, patch) {
        return withTransaction(async (client) => {
          const code = String(countryCode).toUpperCase();
          const existingList = await this.getCountriesTx(client);
          const existing = existingList.find((c) => c.code === code);
          const nextDefaultCurr = patch.defaultCurrency ?? existing?.defaultCurrency ?? "USD";
          const nextSupported = patch.supportedCurrencies?.length ? patch.supportedCurrencies : existing?.supportedCurrencies?.length ? existing.supportedCurrencies : [nextDefaultCurr, "USD"];
          if (!nextSupported.includes(nextDefaultCurr)) {
            nextSupported.unshift(nextDefaultCurr);
          }
          await client.query(
            `INSERT INTO currencies (code, name, symbol, decimal_places, is_active) VALUES ($1, $1, $1, 2, TRUE) ON CONFLICT (code) DO NOTHING`,
            [nextDefaultCurr]
          );
          if (!existing) {
            await client.query(
              `INSERT INTO countries (code, name, default_currency, supported_currencies, is_enabled, launch_phase, dial_code, sort_order, vat_rate_percent, import_duty_percent, clearing_fee_usd, tax_label, delivery_notes)
           VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
              [
                code,
                patch.name?.trim() || code,
                nextDefaultCurr,
                JSON.stringify(nextSupported),
                patch.isEnabled ?? true,
                patch.launchPhase?.trim() || "Africa Market Expansion",
                patch.dialCode?.trim() || "+250",
                existingList.length + 1,
                patch.taxConfig?.vatRatePercent ?? 18,
                patch.taxConfig?.importDutyPercent ?? 25,
                patch.taxConfig?.clearingFeeUsd ?? 15,
                patch.taxConfig?.taxLabel ?? "VAT",
                patch.deliveryNotes ?? ""
              ]
            );
            await this.insertAuditTx(client, actorEmail, "CREATE_COUNTRY", "country", code, `Added new market ${patch.name || code} (${nextDefaultCurr}).`);
          } else {
            const nextEnabled = code === "RW" ? true : patch.isEnabled ?? existing.isEnabled;
            await client.query(
              `UPDATE countries
           SET name = $2, default_currency = $3, supported_currencies = $4::jsonb, is_enabled = $5,
               launch_phase = $6, dial_code = $7, vat_rate_percent = $8, import_duty_percent = $9,
               clearing_fee_usd = $10, tax_label = $11, delivery_notes = $12
           WHERE code = $1`,
              [
                code,
                patch.name?.trim() || existing.name,
                nextDefaultCurr,
                JSON.stringify(nextSupported),
                nextEnabled,
                patch.launchPhase?.trim() || existing.launchPhase,
                patch.dialCode?.trim() || existing.dialCode,
                patch.taxConfig?.vatRatePercent ?? existing.taxConfig.vatRatePercent,
                patch.taxConfig?.importDutyPercent ?? existing.taxConfig.importDutyPercent,
                patch.taxConfig?.clearingFeeUsd ?? existing.taxConfig.clearingFeeUsd,
                patch.taxConfig?.taxLabel ?? existing.taxConfig.taxLabel,
                typeof patch.deliveryNotes === "string" ? patch.deliveryNotes : existing.deliveryNotes
              ]
            );
            await this.insertAuditTx(client, actorEmail, "UPDATE_COUNTRY", "country", code, `Updated market ${patch.name || existing.name}.`);
          }
          await client.query(`DELETE FROM country_currencies WHERE country_code = $1`, [code]);
          for (const currCode of nextSupported) {
            await client.query(
              `INSERT INTO currencies (code, name, symbol, decimal_places, is_active) VALUES ($1, $1, $1, 2, TRUE) ON CONFLICT (code) DO NOTHING`,
              [currCode]
            );
            await client.query(
              `INSERT INTO country_currencies (country_code, currency_code, is_default, is_active) VALUES ($1, $2, $3, TRUE)
           ON CONFLICT (country_code, currency_code) DO UPDATE SET is_default = EXCLUDED.is_default, is_active = TRUE`,
              [code, currCode, currCode === nextDefaultCurr]
            );
          }
          return (await this.getCountriesTx(client)).find((c) => c.code === code);
        });
      }
      async upsertDeliveryDestination(actorEmail, input) {
        return withTransaction(async (client) => {
          const existing = input.id ? await client.query(`SELECT id, external_id FROM delivery_destinations WHERE external_id = $1 OR id::text = $1`, [input.id]) : null;
          if (!existing || !existing.rowCount) {
            const extId2 = `dst-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
            const countries = await this.getCountriesTx(client);
            const curr = input.currencyCode ?? countries.find((c) => c.code === input.countryCode)?.defaultCurrency ?? "USD";
            await client.query(
              `INSERT INTO delivery_destinations (external_id, country_code, city_or_zone, region_type, base_shipping_fee, currency_code, estimated_days_min, estimated_days_max, carrier_name, cash_on_delivery, is_active)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
              [
                extId2,
                input.countryCode,
                input.cityOrZone.trim(),
                input.regionType ?? "domestic",
                Number.isFinite(input.baseShippingFee) ? Number(input.baseShippingFee) : 0,
                curr,
                Number.isFinite(input.estimatedDaysMin) ? Number(input.estimatedDaysMin) : 1,
                Number.isFinite(input.estimatedDaysMax) ? Number(input.estimatedDaysMax) : 3,
                input.carrierName?.trim() || "Regional Express Logistics",
                Boolean(input.cashOnDelivery),
                input.isActive ?? true
              ]
            );
            await this.insertAuditTx(client, actorEmail, "CREATE_DELIVERY_DESTINATION", "delivery_destination", extId2, `Added zone "${input.cityOrZone}" (${input.countryCode}).`);
            return (await this.getDeliveryDestinationsTx(client)).find((d) => d.id === extId2);
          }
          const pgId = existing.rows[0].id;
          const extId = String(existing.rows[0].external_id || pgId);
          await client.query(
            `UPDATE delivery_destinations
         SET country_code = COALESCE($2, country_code),
             city_or_zone = COALESCE($3, city_or_zone),
             region_type = COALESCE($4, region_type),
             base_shipping_fee = COALESCE($5, base_shipping_fee),
             currency_code = COALESCE($6, currency_code),
             estimated_days_min = COALESCE($7, estimated_days_min),
             estimated_days_max = COALESCE($8, estimated_days_max),
             carrier_name = COALESCE($9, carrier_name),
             cash_on_delivery = COALESCE($10, cash_on_delivery),
             is_active = COALESCE($11, is_active),
             updated_at = NOW()
         WHERE id = $1`,
            [
              pgId,
              input.countryCode ?? null,
              input.cityOrZone?.trim() || null,
              input.regionType ?? null,
              input.baseShippingFee !== void 0 ? Number(input.baseShippingFee) : null,
              input.currencyCode ?? null,
              input.estimatedDaysMin !== void 0 ? Number(input.estimatedDaysMin) : null,
              input.estimatedDaysMax !== void 0 ? Number(input.estimatedDaysMax) : null,
              input.carrierName !== void 0 ? input.carrierName.trim() : null,
              typeof input.cashOnDelivery === "boolean" ? input.cashOnDelivery : null,
              typeof input.isActive === "boolean" ? input.isActive : null
            ]
          );
          await this.insertAuditTx(client, actorEmail, "UPDATE_DELIVERY_DESTINATION", "delivery_destination", extId, `Updated zone "${input.cityOrZone}".`);
          return (await this.getDeliveryDestinationsTx(client)).find((d) => d.id === extId);
        });
      }
      async deleteDeliveryDestination(actorEmail, destinationId) {
        return withTransaction(async (client) => {
          const res = await client.query(
            `DELETE FROM delivery_destinations WHERE external_id = $1 OR id::text = $1 RETURNING city_or_zone`,
            [destinationId]
          );
          if (!res.rowCount) return false;
          await this.insertAuditTx(client, actorEmail, "DELETE_DELIVERY_DESTINATION", "delivery_destination", destinationId, `Removed zone "${res.rows[0].city_or_zone}".`);
          return true;
        });
      }
      async getFxState() {
        const [fxProviderConfig, currencies, fxRateHistory] = await Promise.all([
          this.getFxProviderConfigTx(),
          this.getCurrenciesTx(),
          this.getFxRateHistoryTx()
        ]);
        return { fxProviderConfig, currencies, fxRateHistory };
      }
      async updateFxProviderConfig(actorEmail, patch) {
        return withTransaction(async (client) => {
          const cur = await this.getFxProviderConfigTx(client);
          const next = {
            ...cur,
            providerName: patch.providerName?.trim() || cur.providerName,
            endpointUrl: patch.endpointUrl?.trim() || cur.endpointUrl,
            baseCurrency: patch.baseCurrency ?? cur.baseCurrency,
            refreshIntervalMinutes: patch.refreshIntervalMinutes !== void 0 && Number.isFinite(patch.refreshIntervalMinutes) ? Math.max(5, Math.floor(patch.refreshIntervalMinutes)) : cur.refreshIntervalMinutes,
            authHeaderEnv: patch.authHeaderEnv !== void 0 ? patch.authHeaderEnv.trim() || void 0 : cur.authHeaderEnv,
            isEnabled: typeof patch.isEnabled === "boolean" ? patch.isEnabled : cur.isEnabled
          };
          await client.query(
            `INSERT INTO fx_provider_configs (id, provider_name, endpoint_url, base_currency, refresh_interval_minutes, auth_header_env, is_enabled, last_sync_at, last_status, last_error, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
         ON CONFLICT (id) DO UPDATE SET
           provider_name = EXCLUDED.provider_name,
           endpoint_url = EXCLUDED.endpoint_url,
           base_currency = EXCLUDED.base_currency,
           refresh_interval_minutes = EXCLUDED.refresh_interval_minutes,
           auth_header_env = EXCLUDED.auth_header_env,
           is_enabled = EXCLUDED.is_enabled,
           updated_at = NOW()`,
            [
              next.id,
              next.providerName,
              next.endpointUrl,
              next.baseCurrency,
              next.refreshIntervalMinutes,
              next.authHeaderEnv ?? null,
              next.isEnabled,
              next.lastSyncAt,
              next.lastStatus,
              next.lastError
            ]
          );
          await this.insertAuditTx(client, actorEmail, "UPDATE_FX_PROVIDER", "fx_provider", next.id, `Configured FX provider "${next.providerName}".`);
          return this.getFxProviderConfigTx(client);
        });
      }
      async applySyncedFxRates(actorEmail, input) {
        return withTransaction(async (client) => {
          if (input.currencies?.length) {
            for (const c of input.currencies) {
              await client.query(
                `INSERT INTO exchange_rates (base_currency, quote_currency, rate, source, fetched_at)
             VALUES ('RWF', $1, $2, $3, $4)
             ON CONFLICT (base_currency, quote_currency) DO UPDATE
             SET rate = EXCLUDED.rate, source = EXCLUDED.source, fetched_at = EXCLUDED.fetched_at`,
                [c.code, c.rateFromRwf, c.source || "Live FX Provider", c.updatedAt || (/* @__PURE__ */ new Date()).toISOString()]
              );
            }
          }
          if (input.historyEntries?.length) {
            for (const h of input.historyEntries) {
              await client.query(
                `INSERT INTO fx_rate_history (base_currency, quote_currency, rate, provider_name, fetched_at) VALUES ($1, $2, $3, $4, $5)`,
                [h.baseCurrency, h.quoteCurrency, h.rate, h.providerName, h.fetchedAt]
              );
            }
          }
          const cur = await this.getFxProviderConfigTx(client);
          await client.query(
            `INSERT INTO fx_provider_configs (id, provider_name, endpoint_url, base_currency, refresh_interval_minutes, auth_header_env, is_enabled, last_sync_at, last_status, last_error, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
         ON CONFLICT (id) DO UPDATE SET
           last_status = EXCLUDED.last_status,
           last_error = EXCLUDED.last_error,
           last_sync_at = COALESCE(EXCLUDED.last_sync_at, fx_provider_configs.last_sync_at),
           updated_at = NOW()`,
            [
              cur.id,
              cur.providerName,
              cur.endpointUrl,
              cur.baseCurrency,
              cur.refreshIntervalMinutes,
              cur.authHeaderEnv ?? null,
              cur.isEnabled,
              input.syncedAt ?? cur.lastSyncAt,
              input.status,
              input.error
            ]
          );
          await this.insertAuditTx(
            client,
            actorEmail,
            "SYNC_FX_RATES",
            "fx_provider",
            cur.id,
            input.error ? `FX sync failed: ${input.error}` : `Synced ${input.historyEntries?.length ?? 0} FX rates.`
          );
          const [fxProviderConfig, currencies, fxRateHistory] = await Promise.all([
            this.getFxProviderConfigTx(client),
            this.getCurrenciesTx(client),
            this.getFxRateHistoryTx(client)
          ]);
          return { fxProviderConfig, currencies, fxRateHistory };
        });
      }
      async updateSystemSettings(actorEmail, patch) {
        return withTransaction(async (client) => {
          const current = await this.getSettingsTx(client);
          if (patch.defaultCommissionPercent !== void 0) current.defaultCommissionPercent = patch.defaultCommissionPercent;
          if (typeof patch.internalCheckoutEnabled === "boolean") current.internalCheckoutEnabled = patch.internalCheckoutEnabled;
          if (typeof patch.sponsoredPlacementEnabled === "boolean") current.sponsoredPlacementEnabled = patch.sponsoredPlacementEnabled;
          if (typeof patch.schedulerEnabled === "boolean") current.schedulerEnabled = patch.schedulerEnabled;
          if (typeof patch.activeAdBannerText === "string") current.activeAdBannerText = patch.activeAdBannerText.slice(0, 220);
          await client.query(
            `INSERT INTO system_settings (setting_key, setting_value, updated_at) VALUES ('platform_settings', $1::jsonb, NOW())
         ON CONFLICT (setting_key) DO UPDATE SET setting_value = EXCLUDED.setting_value, updated_at = NOW()`,
            [JSON.stringify(current)]
          );
          if (patch.toggleCountryCode && patch.toggleCountryCode !== "RW") {
            await client.query(`UPDATE countries SET is_enabled = NOT is_enabled WHERE code = $1`, [patch.toggleCountryCode]);
          }
          if (patch.currencyRateUpdate && Number.isFinite(patch.currencyRateUpdate.rateFromRwf) && patch.currencyRateUpdate.rateFromRwf > 0) {
            await client.query(
              `UPDATE exchange_rates SET rate = $2, source = 'Admin Override', fetched_at = NOW() WHERE base_currency = 'RWF' AND quote_currency = $1`,
              [patch.currencyRateUpdate.code, patch.currencyRateUpdate.rateFromRwf]
            );
          }
          await this.insertAuditTx(client, actorEmail, "UPDATE_SYSTEM_SETTINGS", "system", "settings", "Updated platform governance settings.");
          const [countries, currencies] = await Promise.all([this.getCountriesTx(client), this.getCurrenciesTx(client)]);
          return { settings: current, countries, currencies };
        });
      }
      async getPriceHistory(productId) {
        const res = productId ? await pgQuery(
          `SELECT ph.*, COALESCE(ph.external_id, ph.id::text) AS ext_id,
                  COALESCE(l.external_id, l.id::text) AS lst_ext_id,
                  COALESCE(p.external_id, p.id::text) AS prod_ext_id
           FROM price_history ph
           JOIN product_listings l ON l.id = ph.listing_id
           JOIN products p ON p.id = ph.product_id
           WHERE p.external_id = $1 OR p.id::text = $1
           ORDER BY ph.recorded_at ASC`,
          [productId]
        ) : await pgQuery(
          `SELECT ph.*, COALESCE(ph.external_id, ph.id::text) AS ext_id,
                  COALESCE(l.external_id, l.id::text) AS lst_ext_id,
                  COALESCE(p.external_id, p.id::text) AS prod_ext_id
           FROM price_history ph
           JOIN product_listings l ON l.id = ph.listing_id
           JOIN products p ON p.id = ph.product_id
           ORDER BY ph.recorded_at ASC`
        );
        return res.rows.map((r) => ({
          id: String(r.ext_id),
          listingId: String(r.lst_ext_id),
          productId: String(r.prod_ext_id),
          countryCode: r.country_code || "RW",
          previousPrice: r.previous_price !== null ? Number(r.previous_price) : null,
          newPrice: Number(r.new_price ?? r.price),
          price: Number(r.price),
          originalCurrency: r.original_currency || r.currency_code || "RWF",
          currencyCode: r.currency_code || "RWF",
          normalizedCurrency: r.normalized_currency || "RWF",
          normalizedRwf: Number(r.normalized_rwf ?? r.price),
          source: String(r.source || "Catalog snapshot"),
          availabilityBefore: r.availability_before ?? null,
          availabilityAfter: r.availability_after ?? null,
          recordedAt: iso(r.recorded_at)
        }));
      }
      async appendAuditLog(actorEmail, action, targetType, targetId, details) {
        await pgQuery(
          `INSERT INTO audit_logs (external_id, actor_email, action, target_type, target_id, details_json) VALUES ($1,$2,$3,$4,$5,$6::jsonb)`,
          [`aud-${Date.now()}`, actorEmail, action, targetType, targetId, JSON.stringify({ details })]
        );
      }
    };
  }
});

// server/storage.ts
function getRepository() {
  if (activeRepo) return activeRepo;
  if (isPostgresConfigured()) {
    activeRepo = new PostgresRepository();
    return activeRepo;
  }
  if (isProductionMode()) {
    throw new Error(
      "PostgreSQL is required in production (NODE_ENV=production). Configure DATABASE_URL or PGHOST/PGUSER/PGDATABASE."
    );
  }
  activeRepo = new DevPreviewRepository();
  return activeRepo;
}
var activeRepo;
var init_storage = __esm({
  "server/storage.ts"() {
    init_pool();
    init_dev_preview();
    init_postgres();
    activeRepo = null;
  }
});

// server/imports/unified-publisher.ts
function slugifyProduct(title, suffix) {
  const base = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 80);
  return `${base || "product"}-${suffix.toLowerCase().replace(/[^a-z0-9]+/g, "")}`;
}
function extractBrand(title, sellerName) {
  const known = [
    "Samsung",
    "Apple",
    "Sony",
    "Xiaomi",
    "Redmi",
    "Huawei",
    "Lenovo",
    "HP",
    "Dell",
    "Asus",
    "Anker",
    "Ugreen",
    "Baseus",
    "Logitech",
    "EcoFlow",
    "JBL",
    "Philips",
    "Bosch",
    "Makita"
  ];
  const lower = title.toLowerCase();
  const hit = known.find((b) => lower.includes(b.toLowerCase()));
  if (hit) return hit;
  if (sellerName && sellerName.trim()) {
    return sellerName.trim().slice(0, 40);
  }
  return "Global Direct";
}
function toProductVariants(item) {
  return (item.variants ?? []).map((v, idx) => {
    const sku = v.sku || `${item.supplierProductId}-VAR-${idx + 1}`;
    const label = [v.color, v.size, v.sku].filter(Boolean).join(" \xB7 ") || `Option ${idx + 1}`;
    const variantPrice = v.supplierPrice && v.supplierPrice > 0 ? Number((v.supplierPrice * (1 + item.markupPercent / 100)).toFixed(2)) : item.displayedPrice;
    return {
      id: `var-${sku}`,
      sku,
      label,
      color: v.color,
      size: v.size,
      price: variantPrice,
      stockQuantity: v.stockQuantity ?? 10,
      imageUrl: v.imageUrl || item.imageUrl || void 0
    };
  });
}
function getEquivalentCategoryTokens(token) {
  const clean = token.trim().toLowerCase();
  if (!clean) return [];
  const tokens = /* @__PURE__ */ new Set([clean]);
  for (const group of CATEGORY_EQUIVALENT_GROUPS) {
    if (group.includes(clean)) {
      for (const item of group) tokens.add(item);
    }
  }
  return Array.from(tokens);
}
function resolveCanonicalCategoryIdAndSlug(idOrSlug, categories) {
  const clean = idOrSlug.trim().toLowerCase();
  if (!clean) return void 0;
  const direct = categories.find(
    (c) => c.id.toLowerCase() === clean || c.slug.toLowerCase() === clean
  );
  if (direct) return direct;
  const equivalents = getEquivalentCategoryTokens(clean);
  return categories.find(
    (c) => equivalents.includes(c.id.toLowerCase()) || equivalents.includes(c.slug.toLowerCase())
  );
}
function resolveActiveDevDb(explicitDevDb) {
  if (explicitDevDb) {
    return { db: explicitDevDb, save: () => void 0 };
  }
  if (isPostgresConfigured()) {
    return { db: null, save: () => void 0 };
  }
  const repo = getRepository();
  if (repo.mode === "dev_preview") {
    const devRepo = repo;
    const db = devRepo.getInternalDb();
    return { db, save: () => devRepo.saveInternalDb(db) };
  }
  return { db: null, save: () => void 0 };
}
async function listCanonicalCategories(explicitDevDb) {
  if (isPostgresConfigured()) {
    const res = await pgQuery(
      `SELECT external_id, id, slug, name, sort_order FROM product_categories ORDER BY sort_order, id`
    );
    if (res.rowCount && res.rowCount > 0) {
      return res.rows.map((r) => ({
        id: String(r.external_id || r.id),
        slug: String(r.slug),
        name: String(r.name),
        sortOrder: Number(r.sort_order)
      }));
    }
  }
  const { db } = resolveActiveDevDb(explicitDevDb);
  if (db?.categories?.length) {
    return [...db.categories];
  }
  return buildCoreReferenceData().categories;
}
async function listCanonicalProductsForMatching(explicitDevDb) {
  if (isPostgresConfigured()) {
    const res = await pgQuery(
      `SELECT COALESCE(p.external_id, p.id::text) AS ext_id, p.canonical_slug, p.name, p.brand,
              COALESCE(p.model_code, '') AS model_code, p.normalized_specs_key,
              COALESCE(c.external_id, c.id::text) AS category_ext_id, p.description,
              p.specs_json, p.search_count, p.view_count, p.is_approved, p.created_at, p.updated_at,
              COALESCE((
                SELECT json_agg(pi.image_url ORDER BY pi.is_primary DESC, pi.sort_order ASC)
                FROM product_images pi WHERE pi.product_id = p.id
              ), '[]'::json) AS images
       FROM products p
       JOIN product_categories c ON c.id = p.category_id
       WHERE p.deleted_at IS NULL AND p.is_approved = TRUE
       ORDER BY p.search_count DESC, p.created_at DESC
       LIMIT 1000`
    );
    return res.rows.map((r) => {
      const specs = r.specs_json ?? {};
      return {
        id: String(r.ext_id),
        canonicalSlug: String(r.canonical_slug),
        name: String(r.name),
        brand: String(r.brand),
        modelCode: String(r.model_code),
        gtin: specs.GTIN || void 0,
        normalizedSpecsKey: String(r.normalized_specs_key),
        categoryId: String(r.category_ext_id),
        description: String(r.description),
        images: Array.isArray(r.images) ? r.images : [],
        specs,
        searchCount: Number(r.search_count ?? 0),
        viewCount: Number(r.view_count ?? 0),
        isApproved: Boolean(r.is_approved),
        createdAt: new Date(String(r.created_at)).toISOString(),
        updatedAt: new Date(String(r.updated_at)).toISOString()
      };
    });
  }
  const { db } = resolveActiveDevDb(explicitDevDb);
  return db ? [...db.products] : [];
}
async function syncUnifiedCatalogItem(input) {
  const { item, currencies, matchedCanonicalProductId } = input;
  const now = item.lastCheckedAt || (/* @__PURE__ */ new Date()).toISOString();
  const isLive = item.isPublished && item.importStatus === "published" && item.availability !== "unavailable" && item.availability !== "out_of_stock";
  const freeShippingVerified = item.freeShippingEligible && item.rwandaShippingStatus === "FREE_TO_RWANDA";
  const listingExtId = item.markethubListingId || `lst-sweep-${item.id}`;
  const targetProductExtId = matchedCanonicalProductId || item.markethubProductId || `prd-sweep-${item.id}`;
  const deliveryDestinations = freeShippingVerified ? ["Rwanda (Free Shipping Verified)", "Kigali City Pickup & Home Delivery"] : [`${item.shippingDestination} International Courier`];
  const brand = extractBrand(item.title, item.sellerName);
  const specs = {
    Brand: brand,
    Supplier: item.sellerName || (item.supplierPlatform === "aliexpress" ? "AliExpress Official Seller" : "International Partner"),
    ShippingToRwanda: freeShippingVerified ? "FREE SHIPPING TO RWANDA" : item.rwandaShippingStatus,
    ShippingMethod: item.shippingMethod || "International Standard",
    ...item.gtin ? { GTIN: item.gtin } : {},
    ...item.sku ? { SKU: item.sku } : {}
  };
  if (isPostgresConfigured()) {
    return withTransaction(async (client) => {
      const mktSlug = item.supplierPlatform === "aliexpress" ? "aliexpress-affiliate" : "intl-partner-feed";
      const mktName = item.supplierPlatform === "aliexpress" ? "AliExpress Global Free-RW" : "Authorized Import Feed";
      const mktRes = await client.query(
        `INSERT INTO marketplaces (slug, name, base_url, country_code, access_mode, status, status_note, robots_txt_respected)
         VALUES ($1, $2, $3, 'RW', 'official_api', 'active', 'Authorized affiliate / partner API integration', TRUE)
         ON CONFLICT (slug) DO UPDATE SET name = EXCLUDED.name
         RETURNING id`,
        [
          mktSlug,
          mktName,
          item.supplierPlatform === "aliexpress" ? "https://www.aliexpress.com" : "https://markethub.rw"
        ]
      );
      const pgMarketplaceId = mktRes.rows[0].id;
      const catTokens = Array.from(
        /* @__PURE__ */ new Set([
          ...getEquivalentCategoryTokens(item.categoryId),
          ...getEquivalentCategoryTokens(item.categorySlug)
        ])
      );
      const catRes = await client.query(
        `SELECT id FROM product_categories
         WHERE LOWER(COALESCE(external_id, '')) = ANY($1::text[])
            OR LOWER(slug) = ANY($1::text[])
         ORDER BY CASE
           WHEN LOWER(COALESCE(external_id, '')) = LOWER($2) OR LOWER(slug) = LOWER($3) THEN 0
           ELSE 1
         END, sort_order, id
         LIMIT 1`,
        [catTokens, item.categoryId, item.categorySlug]
      );
      let pgCategoryId;
      if (catRes.rowCount && catRes.rows[0]) {
        pgCategoryId = catRes.rows[0].id;
      } else {
        const fallbackCat = await client.query(`SELECT id FROM product_categories ORDER BY sort_order, id LIMIT 1`);
        if (!fallbackCat.rowCount) {
          throw new Error("Cannot publish to unified PG catalog: no rows in product_categories.");
        }
        pgCategoryId = fallbackCat.rows[0].id;
      }
      let pgProductId;
      let resolvedProductExtId = targetProductExtId;
      const candidateSlug2 = slugifyProduct(item.title, item.supplierProductId);
      const existingProdRes = await client.query(
        matchedCanonicalProductId ? `SELECT id, COALESCE(external_id, id::text) AS external_id FROM products
             WHERE (external_id = $1 OR id::text = $1) AND deleted_at IS NULL LIMIT 1` : `SELECT id, COALESCE(external_id, id::text) AS external_id FROM products
             WHERE (external_id = $1 OR id::text = $1 OR canonical_slug = $2) LIMIT 1`,
        matchedCanonicalProductId ? [targetProductExtId] : [targetProductExtId, candidateSlug2]
      );
      if (existingProdRes.rowCount && existingProdRes.rows[0]) {
        pgProductId = existingProdRes.rows[0].id;
        resolvedProductExtId = String(existingProdRes.rows[0].external_id);
        if (resolvedProductExtId.startsWith("prd-sweep-")) {
          await client.query(
            `UPDATE products
             SET name = $2, description = $3, category_id = $4, specs_json = $5::jsonb,
                 is_approved = $6, deleted_at = NULL, updated_at = NOW()
             WHERE id = $1`,
            [pgProductId, item.title, item.description || item.title, pgCategoryId, JSON.stringify(specs), isLive]
          );
        }
      } else {
        const insProd = await client.query(
          `INSERT INTO products (external_id, canonical_slug, name, brand, model_code, normalized_specs_key, category_id, description, specs_json, is_approved)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
           ON CONFLICT (canonical_slug) DO UPDATE SET
             name = CASE WHEN COALESCE(products.external_id, '') LIKE 'prd-sweep-%' THEN EXCLUDED.name ELSE products.name END,
             description = CASE WHEN COALESCE(products.external_id, '') LIKE 'prd-sweep-%' THEN EXCLUDED.description ELSE products.description END,
             is_approved = CASE WHEN COALESCE(products.external_id, '') LIKE 'prd-sweep-%' THEN EXCLUDED.is_approved ELSE products.is_approved END,
             deleted_at = NULL,
             updated_at = NOW()
           RETURNING id, COALESCE(external_id, id::text) AS external_id`,
          [
            targetProductExtId,
            candidateSlug2,
            item.title,
            brand,
            item.sku || item.supplierProductId,
            `${brand.toLowerCase()}|${item.supplierProductId.toLowerCase()}`,
            pgCategoryId,
            item.description || item.title,
            JSON.stringify(specs),
            isLive
          ]
        );
        pgProductId = insProd.rows[0].id;
        resolvedProductExtId = String(insProd.rows[0].external_id || targetProductExtId);
      }
      if (item.imageUrl && (!matchedCanonicalProductId || resolvedProductExtId.startsWith("prd-sweep-"))) {
        await client.query(
          `INSERT INTO product_images (product_id, image_url, alt_text, is_primary, sort_order)
           SELECT $1, $2, $3, TRUE, 0
           WHERE NOT EXISTS (SELECT 1 FROM product_images WHERE product_id = $1 AND image_url = $2)`,
          [pgProductId, item.imageUrl, item.title.slice(0, 200)]
        );
      }
      const prevLstRes = await client.query(
        `SELECT id, COALESCE(external_id, id::text) AS external_id, current_price::text, availability
         FROM product_listings
         WHERE external_id = $1
            OR (marketplace_id = $2 AND LOWER(COALESCE(external_listing_id, '')) = LOWER($3) AND listing_type = 'international_import')
         ORDER BY CASE WHEN external_id = $1 THEN 0 ELSE 1 END, id ASC
         LIMIT 1`,
        [listingExtId, pgMarketplaceId, item.supplierProductId]
      );
      const resolvedListingExtId = prevLstRes.rowCount && prevLstRes.rows[0].external_id ? String(prevLstRes.rows[0].external_id) : listingExtId;
      const prevPrice = prevLstRes.rowCount ? Number(prevLstRes.rows[0].current_price) : null;
      const prevAvail = prevLstRes.rowCount ? prevLstRes.rows[0].availability : null;
      const insLst = await client.query(
        `INSERT INTO product_listings (
           external_id, product_id, marketplace_id, external_listing_id,
           seller_name, seller_location, country_code, seller_country_code,
           available_countries, delivery_destinations, listing_type, raw_title,
           product_url, image_url, gtin, model_number, variants_json,
           condition, availability, stock_quantity, current_price, original_price,
           currency_code, data_provenance, purchase_channel, is_sponsored, is_approved,
           free_shipping_eligible, rwanda_shipping_status, shipping_cost, shipping_currency,
           shipping_verified_at, affiliate_url, supplier_price, supplier_currency, markup_percent,
           affiliate_commission_rate, fx_rate_used, fx_converted_at,
           estimated_delivery_min_days, estimated_delivery_max_days, seller_rating, review_count,
           last_verified_at, last_scanned_at, deleted_at
         ) VALUES (
           $1, $2, $3, $4,
           $5, 'International Direct (Ships to Rwanda)', 'RW', 'RW',
           $6::jsonb, $7::jsonb, 'international_import', $8,
           $9, $10, $11, $12, $13::jsonb,
           'new', $14, $15, $16, $17,
           $18, 'authorized_feed', 'external_seller', FALSE, $19,
           $20, $21, $22, $23,
           $24, $25, $26, $27, $28,
           $29, $30, $31,
           $32, $33, $34, $35,
           $36, $36, NULL
         )
         ON CONFLICT (external_id) DO UPDATE SET
           product_id = EXCLUDED.product_id,
           raw_title = EXCLUDED.raw_title,
           product_url = EXCLUDED.product_url,
           image_url = EXCLUDED.image_url,
           variants_json = EXCLUDED.variants_json,
           availability = EXCLUDED.availability,
           stock_quantity = EXCLUDED.stock_quantity,
           current_price = EXCLUDED.current_price,
           original_price = EXCLUDED.original_price,
           currency_code = EXCLUDED.currency_code,
           is_approved = EXCLUDED.is_approved,
           delivery_destinations = EXCLUDED.delivery_destinations,
           free_shipping_eligible = EXCLUDED.free_shipping_eligible,
           rwanda_shipping_status = EXCLUDED.rwanda_shipping_status,
           shipping_cost = EXCLUDED.shipping_cost,
           shipping_currency = EXCLUDED.shipping_currency,
           shipping_verified_at = EXCLUDED.shipping_verified_at,
           affiliate_url = EXCLUDED.affiliate_url,
           supplier_price = EXCLUDED.supplier_price,
           supplier_currency = EXCLUDED.supplier_currency,
           markup_percent = EXCLUDED.markup_percent,
           affiliate_commission_rate = EXCLUDED.affiliate_commission_rate,
           fx_rate_used = EXCLUDED.fx_rate_used,
           fx_converted_at = EXCLUDED.fx_converted_at,
           estimated_delivery_min_days = EXCLUDED.estimated_delivery_min_days,
           estimated_delivery_max_days = EXCLUDED.estimated_delivery_max_days,
           seller_rating = EXCLUDED.seller_rating,
           review_count = EXCLUDED.review_count,
           last_verified_at = EXCLUDED.last_verified_at,
           last_scanned_at = EXCLUDED.last_scanned_at,
           deleted_at = NULL,
           updated_at = NOW()
         RETURNING id`,
        [
          resolvedListingExtId,
          pgProductId,
          pgMarketplaceId,
          item.supplierProductId,
          item.sellerName || "AliExpress Verified Seller",
          JSON.stringify(["RW"]),
          JSON.stringify(deliveryDestinations),
          item.title,
          item.sourceUrl,
          item.imageUrl || null,
          item.gtin,
          item.sku || item.supplierProductId,
          JSON.stringify(toProductVariants(item)),
          item.availability,
          item.stockQuantity,
          item.displayedPrice,
          item.supplierPrice,
          item.displayedCurrency,
          isLive,
          freeShippingVerified,
          item.rwandaShippingStatus,
          item.shippingCost,
          item.shippingCurrency,
          now,
          item.affiliateUrl,
          item.supplierPrice,
          item.supplierCurrency,
          item.markupPercent,
          item.affiliateCommissionRate ?? null,
          item.fxRateUsed ?? null,
          item.fxConvertedAt ?? now,
          item.estimatedDeliveryMinDays,
          item.estimatedDeliveryMaxDays,
          item.sellerRating,
          item.reviewCount ?? null,
          now
        ]
      );
      const pgListingId = insLst.rows[0].id;
      if (prevPrice === null || Math.abs(prevPrice - item.displayedPrice) >= 0.01 || prevAvail !== item.availability) {
        const normalizedRwf = Math.round(convertCurrency(item.displayedPrice, item.displayedCurrency, "RWF", currencies));
        const normalizedUsd = Number(convertCurrency(item.displayedPrice, item.displayedCurrency, "USD", currencies).toFixed(4));
        await client.query(
          `INSERT INTO price_history (
             external_id, listing_id, product_id, country_code, previous_price, new_price, price,
             original_currency, currency_code, normalized_currency, normalized_rwf, normalized_usd,
             source, availability_before, availability_after, recorded_at
           ) VALUES ($1,$2,$3,'RW',$4,$5,$5,$6,$6,'RWF',$7,$8,$9,$10,$11,$12)`,
          [
            `ph-sweep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            pgListingId,
            pgProductId,
            prevPrice,
            item.displayedPrice,
            item.displayedCurrency,
            normalizedRwf,
            normalizedUsd,
            `${item.sellerName || "AliExpress"} (+${item.markupPercent}% markup)`,
            prevAvail,
            item.availability,
            now
          ]
        );
      }
      return { productId: resolvedProductExtId, listingId: resolvedListingExtId };
    });
  }
  const { db, save } = resolveActiveDevDb(input.explicitDevDb);
  if (!db) {
    return { productId: targetProductExtId, listingId: listingExtId };
  }
  const canonicalCategory = resolveCanonicalCategoryIdAndSlug(item.categoryId, db.categories) ?? resolveCanonicalCategoryIdAndSlug(item.categorySlug, db.categories);
  const resolvedCategoryId = canonicalCategory?.id ?? item.categoryId;
  const candidateSlug = slugifyProduct(item.title, item.supplierProductId);
  const existingProductIdx = matchedCanonicalProductId ? db.products.findIndex((p) => p.id === targetProductExtId) : db.products.findIndex((p) => p.id === targetProductExtId || p.canonicalSlug === candidateSlug);
  const resolvedProductId = existingProductIdx >= 0 ? db.products[existingProductIdx].id : targetProductExtId;
  if (existingProductIdx === -1) {
    const newProduct = {
      id: resolvedProductId,
      canonicalSlug: candidateSlug,
      name: item.title,
      brand,
      modelCode: item.sku || item.supplierProductId,
      gtin: item.gtin ?? void 0,
      normalizedSpecsKey: `${brand.toLowerCase()}|${item.supplierProductId.toLowerCase()}`,
      categoryId: resolvedCategoryId,
      description: item.description || item.title,
      images: item.images?.length ? item.images : item.imageUrl ? [item.imageUrl] : [],
      specs,
      searchCount: 0,
      viewCount: 0,
      isApproved: isLive,
      createdAt: now,
      updatedAt: now
    };
    db.products.unshift(newProduct);
  } else if (resolvedProductId.startsWith("prd-sweep-")) {
    const cur = db.products[existingProductIdx];
    db.products[existingProductIdx] = {
      ...cur,
      name: item.title,
      brand,
      categoryId: resolvedCategoryId,
      description: item.description || cur.description,
      images: item.images?.length ? item.images : item.imageUrl ? [item.imageUrl] : cur.images,
      specs,
      isApproved: isLive,
      updatedAt: now
    };
  }
  const devMarketplaceId = item.supplierPlatform === "aliexpress" ? "con-aliexpress-intl" : "con-partner-feed";
  const existingLstIdx = db.listings.findIndex(
    (l) => l.id === listingExtId || l.listingType === "international_import" && l.marketplaceId === devMarketplaceId && Boolean(l.externalListingId) && l.externalListingId.toLowerCase() === item.supplierProductId.toLowerCase()
  );
  const resolvedListingId = existingLstIdx >= 0 ? db.listings[existingLstIdx].id : listingExtId;
  const prevLst = existingLstIdx >= 0 ? db.listings[existingLstIdx] : null;
  const nextListing = {
    id: resolvedListingId,
    productId: resolvedProductId,
    marketplaceId: devMarketplaceId,
    externalListingId: item.supplierProductId,
    sellerName: item.sellerName || "AliExpress Verified Seller",
    sellerLocation: "International Direct (Ships to Rwanda)",
    countryCode: "RW",
    sellerCountryCode: "RW",
    availableCountries: ["RW"],
    deliveryDestinations,
    listingType: "international_import",
    rawTitle: item.title,
    gtin: item.gtin ?? void 0,
    modelNumber: item.sku ?? item.supplierProductId,
    productUrl: item.sourceUrl,
    affiliateUrl: item.affiliateUrl,
    imageUrl: item.imageUrl || void 0,
    condition: "new",
    availability: item.availability,
    stockQuantity: item.stockQuantity,
    currentPrice: item.displayedPrice,
    originalPrice: item.supplierPrice,
    currencyCode: item.displayedCurrency,
    dataProvenance: "authorized_feed",
    purchaseChannel: "external_seller",
    isSponsored: false,
    isApproved: isLive,
    variants: toProductVariants(item),
    freeShippingEligible: freeShippingVerified,
    rwandaShippingStatus: item.rwandaShippingStatus,
    shippingCost: item.shippingCost,
    shippingCurrency: item.shippingCurrency,
    shippingVerifiedAt: now,
    supplierPrice: item.supplierPrice,
    supplierCurrency: item.supplierCurrency,
    markupPercent: item.markupPercent,
    affiliateCommissionRate: item.affiliateCommissionRate ?? null,
    fxRateUsed: item.fxRateUsed ?? null,
    fxConvertedAt: item.fxConvertedAt ?? now,
    estimatedDeliveryMinDays: item.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays: item.estimatedDeliveryMaxDays,
    sellerRating: item.sellerRating,
    reviewCount: item.reviewCount ?? null,
    lastVerifiedAt: now,
    lastScannedAt: now,
    createdAt: prevLst?.createdAt ?? now
  };
  if (existingLstIdx >= 0) {
    db.listings[existingLstIdx] = nextListing;
  } else {
    db.listings.unshift(nextListing);
  }
  if (!prevLst || Math.abs(prevLst.currentPrice - nextListing.currentPrice) >= 0.01 || prevLst.availability !== nextListing.availability) {
    const normalizedRwf = Math.round(
      convertCurrency(item.displayedPrice, item.displayedCurrency, "RWF", currencies)
    );
    const histEntry = {
      id: `ph-sweep-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      listingId: resolvedListingId,
      productId: resolvedProductId,
      countryCode: "RW",
      previousPrice: prevLst?.currentPrice ?? null,
      newPrice: nextListing.currentPrice,
      price: nextListing.currentPrice,
      originalCurrency: nextListing.currencyCode,
      currencyCode: nextListing.currencyCode,
      normalizedCurrency: "RWF",
      normalizedRwf,
      source: `${nextListing.sellerName} (+${item.markupPercent}% markup)`,
      availabilityBefore: prevLst?.availability ?? null,
      availabilityAfter: nextListing.availability,
      recordedAt: now
    };
    db.priceHistory.push(histEntry);
  }
  save();
  return { productId: resolvedProductId, listingId: resolvedListingId };
}
async function deactivateUnifiedCatalogItem(input) {
  const { item } = input;
  const listingExtId = item.markethubListingId || `lst-sweep-${item.id}`;
  const productExtId = item.markethubProductId || `prd-sweep-${item.id}`;
  if (isPostgresConfigured()) {
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE product_listings
         SET availability = $2,
             is_approved = FALSE,
             free_shipping_eligible = $3,
             rwanda_shipping_status = $4,
             updated_at = NOW()
         WHERE external_id = $1`,
        [
          listingExtId,
          item.availability,
          Boolean(item.freeShippingEligible && item.rwandaShippingStatus === "FREE_TO_RWANDA"),
          item.rwandaShippingStatus
        ]
      );
      if (productExtId.startsWith("prd-sweep-")) {
        await client.query(
          `UPDATE products SET is_approved = FALSE, updated_at = NOW() WHERE external_id = $1`,
          [productExtId]
        );
      }
    });
    return;
  }
  const { db, save } = resolveActiveDevDb(input.explicitDevDb);
  if (!db) return;
  const lstIdx = db.listings.findIndex((l) => l.id === listingExtId);
  if (lstIdx >= 0) {
    db.listings[lstIdx] = {
      ...db.listings[lstIdx],
      availability: item.availability,
      isApproved: false,
      freeShippingEligible: Boolean(item.freeShippingEligible && item.rwandaShippingStatus === "FREE_TO_RWANDA"),
      rwandaShippingStatus: item.rwandaShippingStatus,
      lastVerifiedAt: item.lastCheckedAt
    };
  }
  if (productExtId.startsWith("prd-sweep-")) {
    const prodIdx = db.products.findIndex((p) => p.id === productExtId);
    if (prodIdx >= 0) {
      const hasOtherActiveListings = db.listings.some(
        (l) => l.productId === productExtId && l.id !== listingExtId && l.isApproved
      );
      if (!hasOtherActiveListings) {
        db.products[prodIdx] = {
          ...db.products[prodIdx],
          isApproved: false,
          updatedAt: item.lastCheckedAt
        };
      }
    }
  }
  save();
}
var CATEGORY_EQUIVALENT_GROUPS;
var init_unified_publisher = __esm({
  "server/imports/unified-publisher.ts"() {
    init_seed();
    init_pool();
    init_domain();
    init_storage();
    CATEGORY_EQUIVALENT_GROUPS = [
      ["cat-smartphones", "smartphones", "icat-smartphones", "icat-electronics", "power-and-charging", "electronics", "icat-wearables", "smart-wearables"],
      ["cat-laptops", "laptops", "icat-computing", "computing-peripherals"],
      ["cat-audio", "audio", "icat-audio-video", "audio-and-projection"],
      ["cat-energy", "solar-energy", "cat-solar", "icat-solar", "solar-and-backup-power"],
      ["cat-coffee", "rwanda-origin", "cat-agro"],
      ["cat-appliances", "home-appliances", "icat-appliances"],
      ["cat-fashion", "fashion-clothing", "icat-fashion"],
      ["cat-shoes", "shoes-accessories", "icat-shoes"],
      ["cat-beauty", "beauty-personal-care", "icat-beauty"],
      ["cat-baby", "baby-childrens-products", "icat-baby"],
      ["cat-sports", "sports-outdoor", "icat-sports"],
      ["cat-automotive", "automotive-accessories", "icat-automotive"],
      ["cat-tools", "tools-hardware", "icat-tools"],
      ["cat-toys", "toys-hobbies", "icat-toys"],
      ["cat-office", "office-supplies", "icat-office"],
      ["cat-pets", "pet-supplies", "icat-pets"]
    ];
  }
});

// server/imports/estimator.ts
function isEastAfricaImportCountry(code) {
  return EAST_AFRICA_IMPORT_COUNTRIES.includes(code);
}
function isFreeShippingVerifiedForDestination(shipping, productPriceUsd) {
  if (!shipping) return false;
  if (!shipping.shipsToDestination || !shipping.shippingVerified) return false;
  if (!shipping.freeShippingEligible) return false;
  if (shipping.freeShippingMinOrderUsd !== null && shipping.freeShippingMinOrderUsd > 0) {
    return productPriceUsd >= shipping.freeShippingMinOrderUsd;
  }
  return shipping.shippingCost === 0;
}
function calculateInternationalLandedCost(input) {
  const { product, shipping, countryConfig, displayCurrency, currencies } = input;
  const productPriceUsd = convertCurrency(
    product.originalPrice,
    product.originalCurrency,
    "USD",
    currencies
  );
  const productPriceConverted = convertCurrency(
    product.originalPrice,
    product.originalCurrency,
    displayCurrency,
    currencies
  );
  const freeVerified = isFreeShippingVerifiedForDestination(shipping, productPriceUsd);
  const shippingCostKnown = shipping.shippingVerified && (freeVerified || shipping.shippingCost !== null);
  const rawShippingAmount = freeVerified ? 0 : shipping.shippingCost ?? 0;
  const shippingCostUsd = shippingCostKnown ? convertCurrency(rawShippingAmount, shipping.shippingCurrency, "USD", currencies) : 0;
  const shippingCostConverted = shippingCostKnown ? convertCurrency(rawShippingAmount, shipping.shippingCurrency, displayCurrency, currencies) : 0;
  const cifUsd = productPriceUsd + shippingCostUsd;
  const cifConverted = productPriceConverted + shippingCostConverted;
  const dutyApplies = countryConfig.deMinimisThresholdUsd <= 0 || cifUsd > countryConfig.deMinimisThresholdUsd;
  const effectiveDutyRate = dutyApplies ? Math.max(0, countryConfig.importDutyPercent) : 0;
  const effectiveVatRate = Math.max(0, countryConfig.vatPercent);
  const estimatedDutyConverted = Number((cifConverted * effectiveDutyRate / 100).toFixed(2));
  const estimatedTaxConverted = Number(
    ((cifConverted + estimatedDutyConverted) * effectiveVatRate / 100).toFixed(2)
  );
  const otherFeesConverted = convertCurrency(
    Math.max(0, countryConfig.otherFeesUsd),
    "USD",
    displayCurrency,
    currencies
  );
  const totalIndicativeCostConverted = Number(
    (productPriceConverted + shippingCostConverted + estimatedDutyConverted + estimatedTaxConverted + otherFeesConverted).toFixed(2)
  );
  return {
    productPriceConverted: Number(productPriceConverted.toFixed(2)),
    shippingCostConverted: Number(shippingCostConverted.toFixed(2)),
    shippingCostKnown,
    estimatedDutyConverted,
    estimatedTaxConverted,
    otherFeesConverted: Number(otherFeesConverted.toFixed(2)),
    totalIndicativeCostConverted,
    currencyCode: displayCurrency,
    dutyRatePercent: effectiveDutyRate,
    taxRatePercent: effectiveVatRate,
    otherFeesLabel: countryConfig.otherFeesLabel,
    disclaimer: LANDED_COST_DISCLAIMER
  };
}
var EAST_AFRICA_IMPORT_COUNTRIES, LANDED_COST_DISCLAIMER;
var init_estimator = __esm({
  "server/imports/estimator.ts"() {
    init_domain();
    init_unified_publisher();
    EAST_AFRICA_IMPORT_COUNTRIES = [
      "RW",
      "KE",
      "UG",
      "TZ",
      "BI",
      "CD"
    ];
    LANDED_COST_DISCLAIMER = "Indicative estimate only \u2014 not an official customs assessment, tax ruling, or guaranteed final checkout price. Final item price, international shipping, customs duties, and local clearance charges are determined by the supplier and destination customs authority.";
  }
});

// server/imports/markup.ts
function buildDefaultSweepConfig(now = (/* @__PURE__ */ new Date()).toISOString()) {
  return {
    defaultMarkupPercent: DEFAULT_SWEEP_MARKUP_PERCENT,
    roundingMode: "none",
    categoryMarkupOverrides: {},
    publishingMode: "AUTO_PUBLISH",
    autoPublishRequireFreeRwanda: true,
    monitorIntervalMinutes: 360,
    maxRequestsPerMinute: 12,
    engineStatus: "NEEDS_CONFIGURATION",
    discoveryIntervalMinutes: 180,
    productsPerCategory: 10,
    productsPerRun: 25,
    dailyApiRequestLimit: 2e3,
    dailyApiRequestsUsed: 0,
    dailyQuotaResetAt: null,
    destinationCountry: "RW",
    minSupplierPriceUsd: null,
    maxSupplierPriceUsd: null,
    minSellerRating: null,
    minReviewCount: null,
    minQualityScore: 0.45,
    maxImportedProducts: 500,
    enableDuplicateDetection: true,
    maxRetryAttempts: 3,
    retryBackoffMinutes: 15,
    maxDeliveryDays: null,
    lastDiscoveryAt: null,
    nextDiscoveryAt: null,
    lastDiscoveryError: null,
    apiQuotaRemaining: null,
    apiQuotaResetAt: null,
    schedulerHeartbeatAt: null,
    updatedBy: "system",
    updatedAt: now
  };
}
function resolveEffectiveMarkupPercent(input) {
  const { config, categorySlug, categoryId, explicitOverridePercent } = input;
  if (explicitOverridePercent !== void 0 && explicitOverridePercent !== null && Number.isFinite(explicitOverridePercent) && explicitOverridePercent >= 0) {
    return Number(explicitOverridePercent.toFixed(2));
  }
  const overrides = config.categoryMarkupOverrides ?? {};
  if (categorySlug && overrides[categorySlug] !== void 0 && Number.isFinite(overrides[categorySlug])) {
    return Number(Math.max(0, overrides[categorySlug]).toFixed(2));
  }
  if (categoryId && overrides[categoryId] !== void 0 && Number.isFinite(overrides[categoryId])) {
    return Number(Math.max(0, overrides[categoryId]).toFixed(2));
  }
  const base = Number.isFinite(config.defaultMarkupPercent) && config.defaultMarkupPercent >= 0 ? config.defaultMarkupPercent : DEFAULT_SWEEP_MARKUP_PERCENT;
  return Number(base.toFixed(2));
}
function applyRoundingRule(amount, currencyCode, roundingMode, currencies) {
  if (!Number.isFinite(amount) || amount < 0) return 0;
  const currencyDecimals = currencies?.find((c) => c.code === currencyCode)?.decimalPlaces ?? (currencyCode === "USD" ? 2 : 0);
  switch (roundingMode) {
    case "nearest_whole":
      return Math.round(amount);
    case "nearest_10":
      return Math.round(amount / 10) * 10;
    case "nearest_100":
      return Math.round(amount / 100) * 100;
    case "psychological_99": {
      if (currencyDecimals === 0) {
        return Math.round(amount);
      }
      const floor = Math.floor(amount);
      const candidate = Number((floor + 0.99).toFixed(2));
      return candidate >= amount ? candidate : Number((floor + 1.99).toFixed(2));
    }
    case "none":
    default:
      return Number(amount.toFixed(currencyDecimals));
  }
}
function calculateSweepPricing(input) {
  const supplierPrice = Number(Math.max(0, input.supplierPrice).toFixed(2));
  const markupPercent = Number(
    (input.markupPercent !== void 0 && Number.isFinite(input.markupPercent) && input.markupPercent >= 0 ? input.markupPercent : DEFAULT_SWEEP_MARKUP_PERCENT).toFixed(2)
  );
  const roundingRule = input.roundingMode ?? "none";
  const rawDisplayed = supplierPrice * (1 + markupPercent / 100);
  const displayedPrice = applyRoundingRule(rawDisplayed, input.supplierCurrency, roundingRule, input.currencies);
  const markupAmount = Number(Math.max(0, displayedPrice - supplierPrice).toFixed(2));
  const targetDisplayCurrency = input.targetDisplayCurrency ?? input.supplierCurrency;
  const convertedSupplierRaw = convertCurrency(
    supplierPrice,
    input.supplierCurrency,
    targetDisplayCurrency,
    input.currencies
  );
  const convertedDisplayedRaw = convertCurrency(
    displayedPrice,
    input.supplierCurrency,
    targetDisplayCurrency,
    input.currencies
  );
  const targetDecimals = input.currencies.find((c) => c.code === targetDisplayCurrency)?.decimalPlaces ?? 0;
  const convertedSupplierPrice = Number(convertedSupplierRaw.toFixed(targetDecimals));
  const convertedDisplayedPrice = applyRoundingRule(
    convertedDisplayedRaw,
    targetDisplayCurrency,
    roundingRule,
    input.currencies
  );
  const convertedMarkupAmount = Number(Math.max(0, convertedDisplayedPrice - convertedSupplierPrice).toFixed(targetDecimals));
  const fxRateUsed = supplierPrice > 0 ? Number((convertedSupplierRaw / supplierPrice).toFixed(6)) : Number(convertCurrency(1, input.supplierCurrency, targetDisplayCurrency, input.currencies).toFixed(6));
  const fxConvertedAt = (/* @__PURE__ */ new Date()).toISOString();
  return {
    supplierPrice,
    supplierCurrency: input.supplierCurrency,
    markupPercent,
    markupAmount,
    rawDisplayedPrice: Number(rawDisplayed.toFixed(4)),
    displayedPrice,
    displayedCurrency: input.supplierCurrency,
    roundingRule,
    convertedSupplierPrice,
    convertedDisplayedPrice,
    convertedMarkupAmount,
    fxRateUsed,
    fxConvertedAt
  };
}
function computeProductQualityScore(input) {
  let score = 0;
  const cleanTitle = (input.title ?? "").trim();
  if (cleanTitle.length >= 20) score += 0.2;
  else if (cleanTitle.length >= 10) score += 0.12;
  if ((input.description ?? "").trim().length >= 30) score += 0.1;
  if ((input.imageUrl ?? "").trim().startsWith("https://")) score += 0.2;
  else if ((input.imageUrl ?? "").trim().startsWith("http://")) score += 0.1;
  if (typeof input.rating === "number" && Number.isFinite(input.rating)) {
    if (input.rating >= 4.5) score += 0.22;
    else if (input.rating >= 4) score += 0.16;
    else if (input.rating >= 3.5) score += 0.08;
  } else {
    score += 0.08;
  }
  const volume = Math.max(input.reviewCount ?? 0, input.orderVolume ?? 0);
  if (volume >= 100) score += 0.14;
  else if (volume >= 10) score += 0.08;
  else if (volume > 0) score += 0.04;
  if (input.availability === "in_stock") score += 0.1;
  else if (input.availability === "low_stock") score += 0.05;
  if ((input.variantsCount ?? 0) > 0) score += 0.04;
  return Number(Math.max(0, Math.min(1, score)).toFixed(2));
}
var DEFAULT_SWEEP_MARKUP_PERCENT;
var init_markup = __esm({
  "server/imports/markup.ts"() {
    init_domain();
    DEFAULT_SWEEP_MARKUP_PERCENT = 15;
  }
});

// server/imports/store.ts
import fs3 from "node:fs";
import path4 from "node:path";
function buildDefaultDiscoveryCategories() {
  return [
    { id: "dcat-phones-electronics", slug: "phones-electronics", name: "Phones & Electronics", aliexpressCategoryId: "509", markethubCategorySlug: "smartphones", keywords: "smartphone tablet charger powerbank", isEnabled: true, sortOrder: 1, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-computers-accessories", slug: "computers-accessories", name: "Computers & Accessories", aliexpressCategoryId: "7", markethubCategorySlug: "laptops", keywords: "laptop hub ssd mouse keyboard", isEnabled: true, sortOrder: 2, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-home-kitchen", slug: "home-kitchen", name: "Home & Kitchen", aliexpressCategoryId: "15", markethubCategorySlug: "home-appliances", keywords: "kitchen appliance blender kettle projector", isEnabled: true, sortOrder: 3, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-fashion-clothing", slug: "fashion-clothing", name: "Fashion & Clothing", aliexpressCategoryId: "3", markethubCategorySlug: "fashion-clothing", keywords: "jacket dress shirt apparel", isEnabled: true, sortOrder: 4, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-shoes-accessories", slug: "shoes-accessories", name: "Shoes & Bags", aliexpressCategoryId: "322", markethubCategorySlug: "shoes-accessories", keywords: "sneakers boots sandals leather belt handbag backpack", isEnabled: true, sortOrder: 5, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-beauty-personal-care", slug: "beauty-personal-care", name: "Beauty & Personal Care", aliexpressCategoryId: "66", markethubCategorySlug: "beauty-personal-care", keywords: "skincare serum hair dryer trimmer", isEnabled: true, sortOrder: 6, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-baby-childrens", slug: "baby-childrens-products", name: "Baby & Children's Products", aliexpressCategoryId: "1501", markethubCategorySlug: "baby-childrens-products", keywords: "baby monitor stroller carrier feeding", isEnabled: true, sortOrder: 7, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-sports-outdoor", slug: "sports-outdoor", name: "Sports & Outdoor", aliexpressCategoryId: "18", markethubCategorySlug: "sports-outdoor", keywords: "fitness camping cycling headlamp bottle", isEnabled: true, sortOrder: 8, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-automotive-accessories", slug: "automotive-accessories", name: "Automotive Accessories", aliexpressCategoryId: "34", markethubCategorySlug: "automotive-accessories", keywords: "dashcam tire inflator car charger obd2", isEnabled: true, sortOrder: 9, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-tools-hardware", slug: "tools-hardware", name: "Tools & Hardware", aliexpressCategoryId: "1420", markethubCategorySlug: "tools-hardware", keywords: "cordless drill multimeter screwdriver toolkit", isEnabled: true, sortOrder: 10, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-toys-hobbies", slug: "toys-hobbies", name: "Toys & Hobbies", aliexpressCategoryId: "26", markethubCategorySlug: "toys-hobbies", keywords: "educational building blocks rc drone puzzle", isEnabled: true, sortOrder: 11, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-office-supplies", slug: "office-supplies", name: "Office Supplies", aliexpressCategoryId: "21", markethubCategorySlug: "office-supplies", keywords: "label printer desk lamp ergonomic stand", isEnabled: true, sortOrder: 12, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 },
    { id: "dcat-pet-supplies", slug: "pet-supplies", name: "Pet Supplies", aliexpressCategoryId: "200003498", markethubCategorySlug: "pet-supplies", keywords: "pet feeder grooming collar leash", isEnabled: true, sortOrder: 13, lastDiscoveredAt: null, lastItemCount: 0, lastFreeRwandaCount: 0 }
  ];
}
function buildDefaultCategories() {
  return [
    {
      id: "icat-electronics",
      slug: "power-and-charging",
      name: "Power & GaN Charging",
      aliexpressCategoryId: "509",
      isActive: true,
      displayOrder: 1
    },
    {
      id: "icat-wearables",
      slug: "smart-wearables",
      name: "Smartwatches & Wearables",
      aliexpressCategoryId: "44",
      isActive: true,
      displayOrder: 2
    },
    {
      id: "icat-audio-video",
      slug: "audio-and-projection",
      name: "Audio & Portable Projection",
      aliexpressCategoryId: "637",
      isActive: true,
      displayOrder: 3
    },
    {
      id: "icat-solar",
      slug: "solar-and-backup-power",
      name: "Solar & Backup Power",
      aliexpressCategoryId: "13",
      isActive: true,
      displayOrder: 4
    },
    {
      id: "icat-computing",
      slug: "computing-peripherals",
      name: "Computing & Workstations",
      aliexpressCategoryId: "7",
      isActive: true,
      displayOrder: 5
    },
    {
      id: "icat-smartphones",
      slug: "smartphones",
      name: "Phones & Electronics",
      aliexpressCategoryId: "509",
      isActive: true,
      displayOrder: 6
    },
    {
      id: "icat-appliances",
      slug: "home-appliances",
      name: "Home & Kitchen",
      aliexpressCategoryId: "15",
      isActive: true,
      displayOrder: 7
    },
    {
      id: "icat-fashion",
      slug: "fashion-clothing",
      name: "Fashion & Clothing",
      aliexpressCategoryId: "3",
      isActive: true,
      displayOrder: 8
    },
    {
      id: "icat-shoes",
      slug: "shoes-accessories",
      name: "Shoes & Bags",
      aliexpressCategoryId: "322",
      isActive: true,
      displayOrder: 9
    },
    {
      id: "icat-beauty",
      slug: "beauty-personal-care",
      name: "Beauty & Personal Care",
      aliexpressCategoryId: "66",
      isActive: true,
      displayOrder: 10
    },
    {
      id: "icat-baby",
      slug: "baby-childrens-products",
      name: "Baby & Children's Products",
      aliexpressCategoryId: "1501",
      isActive: true,
      displayOrder: 11
    },
    {
      id: "icat-sports",
      slug: "sports-outdoor",
      name: "Sports & Outdoor",
      aliexpressCategoryId: "18",
      isActive: true,
      displayOrder: 12
    },
    {
      id: "icat-automotive",
      slug: "automotive-accessories",
      name: "Automotive Accessories",
      aliexpressCategoryId: "34",
      isActive: true,
      displayOrder: 13
    },
    {
      id: "icat-tools",
      slug: "tools-hardware",
      name: "Tools & Hardware",
      aliexpressCategoryId: "1420",
      isActive: true,
      displayOrder: 14
    },
    {
      id: "icat-toys",
      slug: "toys-hobbies",
      name: "Toys & Hobbies",
      aliexpressCategoryId: "26",
      isActive: true,
      displayOrder: 15
    },
    {
      id: "icat-office",
      slug: "office-supplies",
      name: "Office Supplies",
      aliexpressCategoryId: "21",
      isActive: true,
      displayOrder: 16
    },
    {
      id: "icat-pets",
      slug: "pet-supplies",
      name: "Pet Supplies",
      aliexpressCategoryId: "200003498",
      isActive: true,
      displayOrder: 17
    }
  ];
}
function buildDefaultCountryConfigs(now) {
  return [
    {
      countryCode: "RW",
      countryName: "Rwanda",
      defaultCurrency: "RWF",
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 18,
      otherFeesUsd: 12,
      otherFeesLabel: "Estimated Kigali Customs Clearance & Postal Handling",
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: "RRA (Rwanda Revenue Authority)",
      customsNotes: "EAC CET duty bands (0%\u201325%) plus 18% VAT; ICT hardware may qualify for lower tariff schedules upon customs declaration.",
      updatedAt: now
    },
    {
      countryCode: "KE",
      countryName: "Kenya",
      defaultCurrency: "KES",
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 16,
      otherFeesUsd: 10,
      otherFeesLabel: "Estimated JKIA / KRA IDF & Handling Fee",
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: "KRA (Kenya Revenue Authority)",
      customsNotes: "EAC CET duty plus 16% VAT, Import Declaration Fee (IDF), and Railway Development Levy where applicable.",
      updatedAt: now
    },
    {
      countryCode: "UG",
      countryName: "Uganda",
      defaultCurrency: "UGX",
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 18,
      otherFeesUsd: 12,
      otherFeesLabel: "Estimated Entebbe Customs Clearance & Handling",
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: "URA (Uganda Revenue Authority)",
      customsNotes: "EAC CET import duty plus 18% VAT and withholding tax considerations on commercial shipments.",
      updatedAt: now
    },
    {
      countryCode: "TZ",
      countryName: "Tanzania",
      defaultCurrency: "TZS",
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 18,
      otherFeesUsd: 14,
      otherFeesLabel: "Estimated Dar es Salaam Customs & Clearance Fee",
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: "TRA (Tanzania Revenue Authority)",
      customsNotes: "EAC CET duty plus 18% VAT on CIF value and local customs processing fees.",
      updatedAt: now
    },
    {
      countryCode: "BI",
      countryName: "Burundi",
      defaultCurrency: "BIF",
      isEnabled: true,
      importDutyPercent: 25,
      vatPercent: 18,
      otherFeesUsd: 16,
      otherFeesLabel: "Estimated Bujumbura Customs & Transit Clearance",
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: "OBR (Office Burundais des Recettes)",
      customsNotes: "EAC CET duty plus 18% VAT; transit handling varies by courier corridor.",
      updatedAt: now
    },
    {
      countryCode: "CD",
      countryName: "Democratic Republic of Congo",
      defaultCurrency: "CDF",
      isEnabled: true,
      importDutyPercent: 20,
      vatPercent: 16,
      otherFeesUsd: 22,
      otherFeesLabel: "Estimated DGDA Customs Clearance & Corridor Handling",
      deMinimisThresholdUsd: 0,
      taxAuthorityLabel: "DGDA (Direction G\xE9n\xE9rale des Douanes et Accises)",
      customsNotes: "Import duty (typically 10%\u201320%) plus 16% TVA; clearance timelines vary across Kinshasa, Goma, and Lubumbashi.",
      updatedAt: now
    }
  ];
}
function buildDefaultSuppliers(now) {
  const aeCreds = inspectSupplierCredentials(
    "ALIEXPRESS_APP_KEY",
    "ALIEXPRESS_APP_SECRET",
    "ALIEXPRESS_TRACKING_ID",
    false
  );
  const partnerCreds = inspectSupplierCredentials(
    "INTL_PARTNER_FEED_TOKEN",
    "",
    "",
    false
  );
  return [
    {
      id: "sup-aliexpress",
      slug: "aliexpress-affiliate",
      name: "AliExpress Affiliate (Official IOP API)",
      supplierType: "aliexpress_iop",
      portalUrl: ALIEXPRESS_PORTAL_URL,
      apiGatewayUrl: ALIEXPRESS_OFFICIAL_GATEWAY,
      endpointUrl: ALIEXPRESS_OFFICIAL_GATEWAY,
      isEnabled: false,
      isDemo: false,
      status: aeCreds.allCredentialsConfigured ? "paused" : "awaiting_credentials",
      statusNote: aeCreds.allCredentialsConfigured ? "AliExpress IOP credentials detected in server environment. Run a test or sync before enabling." : "Awaiting approved AliExpress Affiliate Portal account and Open Platform API credentials (ALIEXPRESS_APP_KEY, ALIEXPRESS_APP_SECRET, ALIEXPRESS_TRACKING_ID).",
      credentialConfig: aeCreds,
      capabilities: {
        officialApis: [...ALIEXPRESS_OFFICIAL_METHODS],
        productFeedsAvailable: true,
        affiliateLinksSupported: true,
        productSearchSupported: true,
        imageUsagePolicy: "Product images and descriptions obtained through the official AliExpress Affiliate API may be displayed strictly to promote AliExpress listings via valid affiliate links; no scraping or misleading brand impersonation.",
        shippingFieldsAvailable: [
          "ship_to_country (ISO-2 destination filter)",
          "freight / shipping_cost (destination freight fee)",
          "free_shipping (verified free-shipping flag)",
          "estimated_delivery (carrier transit window)",
          "service_name (carrier / shipping tier)"
        ],
        authorizationRequirements: `Apply at ${ALIEXPRESS_PORTAL_URL} with an active website/channel, complete identity verification, then register an Affiliate App at ${ALIEXPRESS_OPEN_PLATFORM_URL} to obtain App Key, App Secret, and Tracking ID.`
      },
      productCount: 0,
      lastSyncAt: null,
      lastSuccessAt: null,
      lastError: aeCreds.allCredentialsConfigured ? null : `Missing server environment variables: ${aeCreds.missingEnvVars.join(", ")}`
    },
    {
      id: "sup-intl-partner",
      slug: "authorized-global-feed",
      name: "Authorised International Affiliate Feed (JSON / XML)",
      supplierType: "authorized_affiliate_feed",
      portalUrl: "https://rwandamarkethub.rw/international-partners",
      apiGatewayUrl: "",
      endpointUrl: "",
      isEnabled: false,
      isDemo: false,
      status: "awaiting_credentials",
      statusNote: "Reusable adapter for additional authorised international affiliate suppliers providing destination-verified JSON/XML product and shipping feeds.",
      credentialConfig: partnerCreds,
      capabilities: {
        officialApis: ["Authorised Affiliate JSON Feed", "Authorised Google Shopping XML Feed"],
        productFeedsAvailable: true,
        affiliateLinksSupported: true,
        productSearchSupported: true,
        imageUsagePolicy: "Requires written partner permission and verified HTTPS image URLs.",
        shippingFieldsAvailable: ["destinationCountry", "shippingCost", "freeShippingEligible", "estimatedDeliveryDays"],
        authorizationRequirements: "Requires signed affiliate partner agreement, HTTPS feed URL, and server-side INTL_PARTNER_FEED_TOKEN."
      },
      productCount: 0,
      lastSyncAt: null,
      lastSuccessAt: null,
      lastError: "No authorised international partner feed URL configured yet."
    },
    {
      id: "sup-demo-intl",
      slug: "demo-international-reference",
      name: "DEMO: Reference International Supplier (Sample Data)",
      supplierType: "demo_reference",
      portalUrl: ALIEXPRESS_PORTAL_URL,
      apiGatewayUrl: "",
      endpointUrl: "",
      isEnabled: true,
      isDemo: true,
      status: "active",
      statusNote: "Clearly marked DEMO sample international catalogue illustrating country-specific shipping verification, free shipping rules, and landed-cost estimates while official AliExpress API credentials are pending.",
      credentialConfig: inspectSupplierCredentials("", "", "", true),
      capabilities: {
        officialApis: ["Internal DEMO Reference Catalogue (Not Live Supplier Pricing)"],
        productFeedsAvailable: true,
        affiliateLinksSupported: true,
        productSearchSupported: true,
        imageUsagePolicy: "Uses local Rwanda MarketHub studio preview imagery.",
        shippingFieldsAvailable: ["destinationCountry", "shippingVerified", "freeShippingEligible", "freeShippingCondition", "estimatedDeliveryDays"],
        authorizationRequirements: "DEMO preview only \u2014 disable in Admin once live AliExpress Affiliate API credentials are active."
      },
      productCount: 22,
      lastSyncAt: now,
      lastSuccessAt: now,
      lastError: null
    }
  ];
}
function computeDemoPricingFromDisplay(displayedUsd) {
  const displayedPrice = Number(displayedUsd.toFixed(2));
  const supplierPrice = Number((displayedPrice / 1.15).toFixed(2));
  const markupAmount = Number((displayedPrice - supplierPrice).toFixed(2));
  return {
    supplierPrice,
    supplierCurrency: "USD",
    markupPercent: 15,
    markupAmount,
    displayedPrice,
    originalPrice: displayedPrice,
    originalCurrency: "USD"
  };
}
function buildExtraDemoProduct(input) {
  const supplierPrice = Number(input.supplierPriceUsd.toFixed(2));
  const displayedPrice = Number((supplierPrice * 1.15).toFixed(2));
  const markupAmount = Number((displayedPrice - supplierPrice).toFixed(2));
  const rwVerified = input.rwVerified ?? true;
  const rwCost = !rwVerified ? null : input.rwFree ? 0 : input.rwShippingCostUsd ?? 8.5;
  const keCost = input.rwFree ? 0 : Number(((input.rwShippingCostUsd ?? 8.5) * 0.85).toFixed(2));
  return {
    id: input.id,
    externalProductId: input.externalProductId,
    supplierId: "sup-demo-intl",
    supplierName: "DEMO: Reference International Supplier (Sample Data)",
    isDemo: true,
    isSweepImported: false,
    isPublished: true,
    title: input.title,
    description: input.description,
    imageUrl: input.imageUrl,
    categoryId: input.categoryId,
    categorySlug: input.categorySlug,
    categoryName: input.categoryName,
    originalPrice: displayedPrice,
    originalCurrency: "USD",
    supplierPrice,
    supplierCurrency: "USD",
    markupPercent: 15,
    markupAmount,
    displayedPrice,
    rwandaShippingStatus: !rwVerified ? "SHIPPING_UNVERIFIED" : input.rwFree ? "FREE_TO_RWANDA" : "PAID_SHIPPING",
    sellerName: "DEMO Global Reference Hub",
    sellerRating: input.rating ?? 4.7,
    availableSizes: input.availableSizes,
    availableColors: input.availableColors,
    productUrl: `https://www.aliexpress.com/?demo=${encodeURIComponent(input.id)}`,
    affiliateUrl: `https://portals.aliexpress.com/?demo=${encodeURIComponent(input.id)}`,
    availability: input.availability ?? "in_stock",
    rating: input.rating ?? 4.7,
    orderVolume: input.orderVolume ?? 640,
    lastVerifiedAt: input.now,
    shippingOptions: {
      RW: {
        destinationCountry: "RW",
        shipsToDestination: true,
        shippingVerified: rwVerified,
        shippingCost: rwCost,
        shippingCurrency: "USD",
        freeShippingEligible: Boolean(rwVerified && input.rwFree && rwCost === 0),
        freeShippingCondition: rwVerified && input.rwFree ? input.rwMinOrderUsd ? `Verified free shipping on orders over $${input.rwMinOrderUsd}` : "Verified free shipping to Rwanda" : null,
        freeShippingMinOrderUsd: input.rwMinOrderUsd ?? null,
        estimatedDeliveryMinDays: rwVerified ? input.rwDays[0] : null,
        estimatedDeliveryMaxDays: rwVerified ? input.rwDays[1] : null,
        carrierOrMethod: input.rwCarrier,
        isFastDelivery: rwVerified && input.rwDays[1] <= 12,
        lastVerifiedAt: input.now
      },
      KE: {
        destinationCountry: "KE",
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: keCost,
        shippingCurrency: "USD",
        freeShippingEligible: input.rwFree,
        freeShippingCondition: input.rwFree ? "Verified free shipping to Kenya" : null,
        freeShippingMinOrderUsd: input.rwMinOrderUsd ?? null,
        estimatedDeliveryMinDays: Math.max(5, input.rwDays[0] - 2),
        estimatedDeliveryMaxDays: Math.max(9, input.rwDays[1] - 2),
        carrierOrMethod: input.rwCarrier,
        isFastDelivery: input.rwDays[1] <= 12,
        lastVerifiedAt: input.now
      },
      UG: {
        destinationCountry: "UG",
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: input.rwFree ? 0 : Number(((input.rwShippingCostUsd ?? 8.5) + 1.5).toFixed(2)),
        shippingCurrency: "USD",
        freeShippingEligible: input.rwFree,
        freeShippingCondition: input.rwFree ? "Verified free shipping on orders over $35" : null,
        freeShippingMinOrderUsd: input.rwFree ? 35 : null,
        estimatedDeliveryMinDays: input.rwDays[0] + 1,
        estimatedDeliveryMaxDays: input.rwDays[1] + 2,
        carrierOrMethod: "Standard Tracked Air",
        isFastDelivery: false,
        lastVerifiedAt: input.now
      },
      TZ: {
        destinationCountry: "TZ",
        shipsToDestination: true,
        shippingVerified: true,
        shippingCost: input.rwFree ? 0 : Number(((input.rwShippingCostUsd ?? 8.5) + 1).toFixed(2)),
        shippingCurrency: "USD",
        freeShippingEligible: input.rwFree,
        freeShippingCondition: input.rwFree ? "Verified free shipping to Tanzania" : null,
        freeShippingMinOrderUsd: null,
        estimatedDeliveryMinDays: input.rwDays[0] + 1,
        estimatedDeliveryMaxDays: input.rwDays[1] + 2,
        carrierOrMethod: "Standard Tracked Air",
        isFastDelivery: false,
        lastVerifiedAt: input.now
      }
    }
  };
}
function buildDemoInternationalProducts(now) {
  return [
    {
      id: "intl-demo-gan-140w",
      externalProductId: "DEMO-INTL-GAN140",
      supplierId: "sup-demo-intl",
      supplierName: "DEMO: Reference International Supplier (Sample Data)",
      isDemo: true,
      title: "DEMO 140W GaN 4-Port USB-C PD 3.1 Desktop Fast Charger + 2m Cable",
      description: "DEMO sample listing \u2014 Compact 140W GaN multi-port charger supporting laptops, tablets, and smartphones with universal 100\u2013240V input.",
      imageUrl: "/src/assets/images/import_gan_charger_1797531194633.jpg",
      categoryId: "icat-electronics",
      categorySlug: "power-and-charging",
      categoryName: "Power & GaN Charging",
      ...computeDemoPricingFromDisplay(54),
      rwandaShippingStatus: "FREE_TO_RWANDA",
      sellerName: "DEMO Global Reference Hub",
      sellerRating: 4.8,
      productUrl: "https://www.aliexpress.com/?demo=intl-demo-gan-140w",
      affiliateUrl: "https://portals.aliexpress.com/?demo=intl-demo-gan-140w",
      availability: "in_stock",
      rating: 4.8,
      orderVolume: 1420,
      lastVerifiedAt: now,
      shippingOptions: {
        RW: {
          destinationCountry: "RW",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping to Rwanda (all orders)",
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 9,
          estimatedDeliveryMaxDays: 12,
          carrierOrMethod: "Direct Air Express Standard",
          isFastDelivery: true,
          lastVerifiedAt: now
        },
        KE: {
          destinationCountry: "KE",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping to Kenya (all orders)",
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 7,
          estimatedDeliveryMaxDays: 11,
          carrierOrMethod: "Direct Air Express Standard",
          isFastDelivery: true,
          lastVerifiedAt: now
        },
        UG: {
          destinationCountry: "UG",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping on orders over $35",
          freeShippingMinOrderUsd: 35,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 18,
          carrierOrMethod: "Standard Tracked Air Mail",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        TZ: {
          destinationCountry: "TZ",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping on orders over $35",
          freeShippingMinOrderUsd: 35,
          estimatedDeliveryMinDays: 11,
          estimatedDeliveryMaxDays: 17,
          carrierOrMethod: "Standard Tracked Air Mail",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        BI: {
          destinationCountry: "BI",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 9.5,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 18,
          estimatedDeliveryMaxDays: 28,
          carrierOrMethod: "Registered International Parcel",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        CD: {
          destinationCountry: "CD",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 14,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 16,
          estimatedDeliveryMaxDays: 26,
          carrierOrMethod: "Tracked Air Courier",
          isFastDelivery: false,
          lastVerifiedAt: now
        }
      }
    },
    {
      id: "intl-demo-smartwatch-ti",
      externalProductId: "DEMO-INTL-WATCHTI",
      supplierId: "sup-demo-intl",
      supplierName: "DEMO: Reference International Supplier (Sample Data)",
      isDemo: true,
      title: "DEMO Titanium Dual-Band GPS Adventure Smartwatch (5ATM, 14-Day Battery)",
      description: "DEMO sample listing \u2014 Brushed titanium bezel GPS smartwatch with AMOLED display, barometric altimeter, and offline trail maps.",
      imageUrl: "/src/assets/images/import_smartwatch_pro_1797531193868.jpg",
      categoryId: "icat-wearables",
      categorySlug: "smart-wearables",
      categoryName: "Smartwatches & Wearables",
      ...computeDemoPricingFromDisplay(129),
      rwandaShippingStatus: "FREE_TO_RWANDA",
      sellerName: "DEMO Global Reference Hub",
      sellerRating: 4.7,
      productUrl: "https://www.aliexpress.com/?demo=intl-demo-smartwatch-ti",
      affiliateUrl: "https://portals.aliexpress.com/?demo=intl-demo-smartwatch-ti",
      availability: "in_stock",
      rating: 4.7,
      orderVolume: 860,
      lastVerifiedAt: now,
      // Deliberately ships ONLY to RW, KE, UG, TZ (does NOT ship to BI or CD)
      shippingOptions: {
        RW: {
          destinationCountry: "RW",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping on orders over $50",
          freeShippingMinOrderUsd: 50,
          estimatedDeliveryMinDays: 10,
          estimatedDeliveryMaxDays: 15,
          carrierOrMethod: "International Priority Line",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        KE: {
          destinationCountry: "KE",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping on orders over $50",
          freeShippingMinOrderUsd: 50,
          estimatedDeliveryMinDays: 7,
          estimatedDeliveryMaxDays: 10,
          carrierOrMethod: "Nairobi Express Air Line",
          isFastDelivery: true,
          lastVerifiedAt: now
        },
        UG: {
          destinationCountry: "UG",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 8,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 19,
          carrierOrMethod: "Standard Air Parcel",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        TZ: {
          destinationCountry: "TZ",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 11.5,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 8,
          estimatedDeliveryMaxDays: 12,
          carrierOrMethod: "DHL Express East Africa",
          isFastDelivery: true,
          lastVerifiedAt: now
        }
      }
    },
    {
      id: "intl-demo-projector-hd",
      externalProductId: "DEMO-INTL-PROJ1080",
      supplierId: "sup-demo-intl",
      supplierName: "DEMO: Reference International Supplier (Sample Data)",
      isDemo: true,
      title: "DEMO Portable 1080p Smart LED Mini Projector with Auto-Keystone & Wi-Fi 6",
      description: "DEMO sample listing \u2014 Compact anodized aluminum cylindrical projector supporting 1080p native playback, dual-band Wi-Fi, and HDMI input.",
      imageUrl: "/src/assets/images/import_mini_projector_1797531195828.jpg",
      categoryId: "icat-audio-video",
      categorySlug: "audio-and-projection",
      categoryName: "Audio & Portable Projection",
      ...computeDemoPricingFromDisplay(168),
      rwandaShippingStatus: "PAID_SHIPPING",
      sellerName: "DEMO Global Reference Hub",
      sellerRating: 4.6,
      productUrl: "https://www.aliexpress.com/?demo=intl-demo-projector-hd",
      affiliateUrl: "https://portals.aliexpress.com/?demo=intl-demo-projector-hd",
      availability: "in_stock",
      rating: 4.6,
      orderVolume: 510,
      lastVerifiedAt: now,
      // Ships to RW, KE, UG, TZ, CD (NOT BI)
      shippingOptions: {
        RW: {
          destinationCountry: "RW",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 16,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 6,
          estimatedDeliveryMaxDays: 10,
          carrierOrMethod: "DHL Express Air Freight",
          isFastDelivery: true,
          lastVerifiedAt: now
        },
        KE: {
          destinationCountry: "KE",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 14,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 5,
          estimatedDeliveryMaxDays: 9,
          carrierOrMethod: "DHL Express Air Freight",
          isFastDelivery: true,
          lastVerifiedAt: now
        },
        UG: {
          destinationCountry: "UG",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 18,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 9,
          estimatedDeliveryMaxDays: 14,
          carrierOrMethod: "Express Air Courier",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        TZ: {
          destinationCountry: "TZ",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 17,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 9,
          estimatedDeliveryMaxDays: 14,
          carrierOrMethod: "Express Air Courier",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        CD: {
          destinationCountry: "CD",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 24,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 11,
          estimatedDeliveryMaxDays: 18,
          carrierOrMethod: "Air Express Corridor",
          isFastDelivery: false,
          lastVerifiedAt: now
        }
      }
    },
    {
      id: "intl-demo-anc-headphones",
      externalProductId: "DEMO-INTL-ANC500",
      supplierId: "sup-demo-intl",
      supplierName: "DEMO: Reference International Supplier (Sample Data)",
      isDemo: true,
      title: "DEMO Hybrid ANC Over-Ear Studio Headphones (LDAC, 60-Hour Battery)",
      description: "DEMO sample listing \u2014 Wireless active noise-cancelling studio headphones with multipoint Bluetooth 5.3 and USB-C fast charging.",
      imageUrl: "/src/assets/images/prod_sony_headphones_1797525950526.jpg",
      categoryId: "icat-audio-video",
      categorySlug: "audio-and-projection",
      categoryName: "Audio & Portable Projection",
      ...computeDemoPricingFromDisplay(89),
      rwandaShippingStatus: "FREE_TO_RWANDA",
      sellerName: "DEMO Global Reference Hub",
      sellerRating: 4.9,
      productUrl: "https://www.aliexpress.com/?demo=intl-demo-anc-headphones",
      affiliateUrl: "https://portals.aliexpress.com/?demo=intl-demo-anc-headphones",
      availability: "in_stock",
      rating: 4.9,
      orderVolume: 2340,
      lastVerifiedAt: now,
      // Includes an explicitly UNVERIFIED delivery option for CD to demonstrate clear unverified labeling
      shippingOptions: {
        RW: {
          destinationCountry: "RW",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping to Rwanda",
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 11,
          estimatedDeliveryMaxDays: 16,
          carrierOrMethod: "Standard Tracked Air",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        KE: {
          destinationCountry: "KE",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping to Kenya",
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 8,
          estimatedDeliveryMaxDays: 12,
          carrierOrMethod: "Direct Air Standard",
          isFastDelivery: true,
          lastVerifiedAt: now
        },
        UG: {
          destinationCountry: "UG",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 6.5,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 13,
          estimatedDeliveryMaxDays: 20,
          carrierOrMethod: "Tracked Air Parcel",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        TZ: {
          destinationCountry: "TZ",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 5,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 18,
          carrierOrMethod: "Tracked Air Parcel",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        BI: {
          destinationCountry: "BI",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping on orders over $75",
          freeShippingMinOrderUsd: 75,
          estimatedDeliveryMinDays: 16,
          estimatedDeliveryMaxDays: 25,
          carrierOrMethod: "Registered International Air",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        CD: {
          destinationCountry: "CD",
          shipsToDestination: true,
          shippingVerified: false,
          shippingCost: null,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: null,
          estimatedDeliveryMaxDays: null,
          carrierOrMethod: "Carrier quote confirmed at supplier checkout",
          isFastDelivery: false,
          lastVerifiedAt: now
        }
      }
    },
    {
      id: "intl-demo-solar-mppt",
      externalProductId: "DEMO-INTL-MPPT3K",
      supplierId: "sup-demo-intl",
      supplierName: "DEMO: Reference International Supplier (Sample Data)",
      isDemo: true,
      title: "DEMO 3000W Pure Sine Wave Hybrid MPPT Solar Inverter (24V / 80A)",
      description: "DEMO sample listing \u2014 Off-grid hybrid solar inverter with integrated 80A MPPT charge controller, LCD telemetry, and LiFePO4 battery support.",
      imageUrl: "/src/assets/images/prod_solar_inverter_1797525950401.jpg",
      categoryId: "icat-solar",
      categorySlug: "solar-and-backup-power",
      categoryName: "Solar & Backup Power",
      ...computeDemoPricingFromDisplay(285),
      rwandaShippingStatus: "PAID_SHIPPING",
      sellerName: "DEMO Global Reference Hub",
      sellerRating: 4.7,
      productUrl: "https://www.aliexpress.com/?demo=intl-demo-solar-mppt",
      affiliateUrl: "https://portals.aliexpress.com/?demo=intl-demo-solar-mppt",
      availability: "in_stock",
      rating: 4.7,
      orderVolume: 390,
      lastVerifiedAt: now,
      // Heavy cargo: ships only to RW, KE, UG, TZ (does NOT ship to BI or CD)
      shippingOptions: {
        RW: {
          destinationCountry: "RW",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 48,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 15,
          estimatedDeliveryMaxDays: 24,
          carrierOrMethod: "Heavy Parcel Air/Road Corridor",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        KE: {
          destinationCountry: "KE",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 39,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 20,
          carrierOrMethod: "Heavy Parcel Freight Line",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        UG: {
          destinationCountry: "UG",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 45,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 14,
          estimatedDeliveryMaxDays: 22,
          carrierOrMethod: "Heavy Parcel Freight Line",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        TZ: {
          destinationCountry: "TZ",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 42,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 14,
          estimatedDeliveryMaxDays: 22,
          carrierOrMethod: "Heavy Parcel Freight Line",
          isFastDelivery: false,
          lastVerifiedAt: now
        }
      }
    },
    {
      id: "intl-demo-usbc-dock",
      externalProductId: "DEMO-INTL-DOCK11",
      supplierId: "sup-demo-intl",
      supplierName: "DEMO: Reference International Supplier (Sample Data)",
      isDemo: true,
      title: "DEMO 11-in-1 Aluminum USB-C Dual 4K HDMI Workstation Hub (100W PD, Gigabit LAN)",
      description: "DEMO sample listing \u2014 CNC aluminum docking station with dual HDMI, 1Gbps Ethernet, SD/TF card slots, and 100W pass-through charging.",
      imageUrl: "/src/assets/images/prod_macbook_pro_1797525953140.jpg",
      categoryId: "icat-computing",
      categorySlug: "computing-peripherals",
      categoryName: "Computing & Workstations",
      ...computeDemoPricingFromDisplay(38.5),
      rwandaShippingStatus: "FREE_TO_RWANDA",
      sellerName: "DEMO Global Reference Hub",
      sellerRating: 4.8,
      productUrl: "https://www.aliexpress.com/?demo=intl-demo-usbc-dock",
      affiliateUrl: "https://portals.aliexpress.com/?demo=intl-demo-usbc-dock",
      availability: "in_stock",
      rating: 4.8,
      orderVolume: 3120,
      lastVerifiedAt: now,
      // Verified unconditional free shipping across all 6 East African markets
      shippingOptions: {
        RW: {
          destinationCountry: "RW",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping to Rwanda",
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 10,
          estimatedDeliveryMaxDays: 15,
          carrierOrMethod: "Standard Air Small Packet",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        KE: {
          destinationCountry: "KE",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping to Kenya",
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 8,
          estimatedDeliveryMaxDays: 12,
          carrierOrMethod: "Direct Air Small Packet",
          isFastDelivery: true,
          lastVerifiedAt: now
        },
        UG: {
          destinationCountry: "UG",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping to Uganda",
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 11,
          estimatedDeliveryMaxDays: 17,
          carrierOrMethod: "Standard Air Small Packet",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        TZ: {
          destinationCountry: "TZ",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping to Tanzania",
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 10,
          estimatedDeliveryMaxDays: 16,
          carrierOrMethod: "Standard Air Small Packet",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        BI: {
          destinationCountry: "BI",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping to Burundi",
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 16,
          estimatedDeliveryMaxDays: 24,
          carrierOrMethod: "Registered Air Packet",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        CD: {
          destinationCountry: "CD",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping to DRC",
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 15,
          estimatedDeliveryMaxDays: 23,
          carrierOrMethod: "Registered Air Packet",
          isFastDelivery: false,
          lastVerifiedAt: now
        }
      }
    },
    {
      id: "intl-demo-phone-gimbal",
      externalProductId: "DEMO-INTL-GIMBAL3X",
      supplierId: "sup-demo-intl",
      supplierName: "DEMO: Reference International Supplier (Sample Data)",
      isDemo: true,
      title: "DEMO 3-Axis Foldable Smartphone Gimbal Stabilizer with AI Face Tracking",
      description: "DEMO sample listing \u2014 Magnetic quick-mount 3-axis smartphone stabilizer with built-in fill light and extension rod for content creators.",
      imageUrl: "/src/assets/images/prod_samsung_s24_1797525952153.jpg",
      categoryId: "icat-electronics",
      categorySlug: "power-and-charging",
      categoryName: "Power & GaN Charging",
      ...computeDemoPricingFromDisplay(67),
      rwandaShippingStatus: "FREE_TO_RWANDA",
      sellerName: "DEMO Global Reference Hub",
      sellerRating: 4.6,
      productUrl: "https://www.aliexpress.com/?demo=intl-demo-phone-gimbal",
      affiliateUrl: "https://portals.aliexpress.com/?demo=intl-demo-phone-gimbal",
      availability: "in_stock",
      rating: 4.6,
      orderVolume: 940,
      lastVerifiedAt: now,
      // Ships to RW, KE, UG, BI (does NOT ship to TZ or CD)
      shippingOptions: {
        RW: {
          destinationCountry: "RW",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping on orders over $60",
          freeShippingMinOrderUsd: 60,
          estimatedDeliveryMinDays: 9,
          estimatedDeliveryMaxDays: 14,
          carrierOrMethod: "Standard Air Priority",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        KE: {
          destinationCountry: "KE",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 4.5,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 6,
          estimatedDeliveryMaxDays: 10,
          carrierOrMethod: "Express Air Courier",
          isFastDelivery: true,
          lastVerifiedAt: now
        },
        UG: {
          destinationCountry: "UG",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 0,
          shippingCurrency: "USD",
          freeShippingEligible: true,
          freeShippingCondition: "Verified free shipping on orders over $60",
          freeShippingMinOrderUsd: 60,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 18,
          carrierOrMethod: "Standard Tracked Air",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        BI: {
          destinationCountry: "BI",
          shipsToDestination: true,
          shippingVerified: false,
          shippingCost: null,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: null,
          estimatedDeliveryMaxDays: null,
          carrierOrMethod: "Shipping fee confirmed at checkout",
          isFastDelivery: false,
          lastVerifiedAt: now
        }
      }
    },
    {
      id: "intl-demo-lifepo4-pack",
      externalProductId: "DEMO-INTL-LIFEPO4",
      supplierId: "sup-demo-intl",
      supplierName: "DEMO: Reference International Supplier (Sample Data)",
      isDemo: true,
      title: "DEMO 300Wh LiFePO4 Portable Backup Power Station (AC 220V + Solar Input)",
      description: "DEMO sample listing \u2014 Long-cycle LiFePO4 portable power station with pure sine wave 220V AC outlet, USB-C PD 100W, and solar panel charging.",
      imageUrl: "/src/assets/images/prod_solar_inverter_1797525950401.jpg",
      categoryId: "icat-solar",
      categorySlug: "solar-and-backup-power",
      categoryName: "Solar & Backup Power",
      ...computeDemoPricingFromDisplay(219),
      rwandaShippingStatus: "SHIPPING_UNAVAILABLE",
      sellerName: "DEMO Global Reference Hub",
      sellerRating: 4.8,
      productUrl: "https://www.aliexpress.com/?demo=intl-demo-lifepo4-pack",
      affiliateUrl: "https://portals.aliexpress.com/?demo=intl-demo-lifepo4-pack",
      availability: "low_stock",
      rating: 4.8,
      orderVolume: 430,
      lastVerifiedAt: now,
      // Battery cargo restrictions: ships to KE, TZ, UG, CD (NOT RW or BI)
      shippingOptions: {
        KE: {
          destinationCountry: "KE",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 29,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 8,
          estimatedDeliveryMaxDays: 12,
          carrierOrMethod: "Specialized Battery Air Freight",
          isFastDelivery: true,
          lastVerifiedAt: now
        },
        UG: {
          destinationCountry: "UG",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 34,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 13,
          estimatedDeliveryMaxDays: 21,
          carrierOrMethod: "Specialized Battery Freight",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        TZ: {
          destinationCountry: "TZ",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 31,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 12,
          estimatedDeliveryMaxDays: 19,
          carrierOrMethod: "Specialized Battery Freight",
          isFastDelivery: false,
          lastVerifiedAt: now
        },
        CD: {
          destinationCountry: "CD",
          shipsToDestination: true,
          shippingVerified: true,
          shippingCost: 39,
          shippingCurrency: "USD",
          freeShippingEligible: false,
          freeShippingCondition: null,
          freeShippingMinOrderUsd: null,
          estimatedDeliveryMinDays: 14,
          estimatedDeliveryMaxDays: 24,
          carrierOrMethod: "Specialized Battery Air Corridor",
          isFastDelivery: false,
          lastVerifiedAt: now
        }
      }
    },
    // 14 additional multi-category DEMO products (all deliverable to Rwanda, realistic mix of Free & Paid shipping)
    buildExtraDemoProduct({
      id: "intl-demo-phone-rugged-5g",
      externalProductId: "DEMO-INTL-PHONE5G",
      title: 'DEMO 6.7" AMOLED 5G Smartphone (8GB/256GB, Dual SIM, 50MP OIS)',
      description: "DEMO sample listing \u2014 Unlocked global 5G dual-SIM smartphone with 120Hz AMOLED screen and 5000mAh fast charge.",
      imageUrl: "/src/assets/images/prod_samsung_s24_1797525952153.jpg",
      categoryId: "icat-smartphones",
      categorySlug: "smartphones",
      categoryName: "Phones & Electronics",
      supplierPriceUsd: 240,
      rwFree: true,
      rwCarrier: "Priority Tracked Air Standard",
      rwDays: [9, 14],
      orderVolume: 1850,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-espresso-grinder",
      externalProductId: "DEMO-INTL-COFFEE2",
      title: "DEMO Stainless Conical Burr Electric Coffee Grinder & Digital Scale Set",
      description: "DEMO sample listing \u2014 38-step precision conical burr coffee grinder ideal for Rwanda single-origin espresso and pour-over.",
      imageUrl: "/src/assets/images/prod_rwanda_coffee_1797525950069.jpg",
      categoryId: "icat-appliances",
      categorySlug: "home-appliances",
      categoryName: "Home & Kitchen",
      supplierPriceUsd: 58,
      rwFree: true,
      rwCarrier: "Standard Tracked Air Parcel",
      rwDays: [10, 16],
      orderVolume: 920,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-airfryer-5l",
      externalProductId: "DEMO-INTL-AIRFRY5",
      title: "DEMO 5.5L Digital Oil-Free Smart Air Fryer (220V EU Plug, Stainless Basket)",
      description: "DEMO sample listing \u2014 Touch-control 1500W digital air fryer with viewing window and non-stick dishwasher-safe basket.",
      imageUrl: "/src/assets/images/hero_kigali_commerce_1797525952109.jpg",
      categoryId: "icat-appliances",
      categorySlug: "home-appliances",
      categoryName: "Home & Kitchen",
      supplierPriceUsd: 68,
      rwFree: false,
      rwShippingCostUsd: 14.5,
      rwCarrier: "EAC Air/Road Parcel Line",
      rwDays: [11, 18],
      orderVolume: 710,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-waterproof-jacket",
      externalProductId: "DEMO-INTL-JACKET3",
      title: "DEMO Lightweight Breathable Rain Shell Jacket (Windproof, Unisex S\u2013XXL)",
      description: "DEMO sample listing \u2014 Packable seam-sealed waterproof commuter shell built for Kigali highland rainy seasons.",
      imageUrl: "/src/assets/images/imports_hero_logistics_1797531193716.jpg",
      categoryId: "icat-fashion",
      categorySlug: "fashion-clothing",
      categoryName: "Fashion & Clothing",
      supplierPriceUsd: 28,
      rwFree: true,
      rwCarrier: "AliExpress Standard Air",
      rwDays: [10, 15],
      availableSizes: ["S", "M", "L", "XL", "XXL"],
      availableColors: ["Forest Navy", "Charcoal", "Olive"],
      orderVolume: 2150,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-trail-sneakers",
      externalProductId: "DEMO-INTL-SHOES42",
      title: "DEMO All-Terrain Breathable Trail Running Sneakers (EU 39\u201345, Anti-Slip Sole)",
      description: "DEMO sample listing \u2014 Cushioned EVA midsole outdoor running shoes with reinforced toe cap and grip outsole.",
      imageUrl: "/src/assets/images/hero_ea_tech_deals_1797535522490.jpg",
      categoryId: "icat-shoes",
      categorySlug: "shoes-accessories",
      categoryName: "Shoes & Bags",
      supplierPriceUsd: 34,
      rwFree: true,
      rwCarrier: "Standard Tracked Small Packet",
      rwDays: [11, 16],
      availableSizes: ["39", "40", "41", "42", "43", "44", "45"],
      availableColors: ["Black/Orange", "Slate Grey"],
      orderVolume: 1640,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-ionic-hairdryer",
      externalProductId: "DEMO-INTL-BEAUTY1",
      title: "DEMO High-Speed Brushless Ionic Hair Dryer (110,000 RPM, Low Noise 220V)",
      description: "DEMO sample listing \u2014 Compact magnetic-nozzle ionic blow dryer with smart heat control protecting hair health.",
      imageUrl: "/src/assets/images/hero_kigali_commerce_1797525952109.jpg",
      categoryId: "icat-beauty",
      categorySlug: "beauty-personal-care",
      categoryName: "Beauty & Personal Care",
      supplierPriceUsd: 42,
      rwFree: true,
      rwCarrier: "Direct Air Express Standard",
      rwDays: [8, 12],
      orderVolume: 1380,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-baby-monitor-hd",
      externalProductId: "DEMO-INTL-BABYCAM",
      title: "DEMO 2K Pan-Tilt Wi-Fi Baby Monitor Camera with Night Vision & Two-Way Audio",
      description: "DEMO sample listing \u2014 Cry-detection nursery camera with temperature sensor, lullabies, and encrypted app stream.",
      imageUrl: "/src/assets/images/import_mini_projector_1797531195828.jpg",
      categoryId: "icat-baby",
      categorySlug: "baby-childrens-products",
      categoryName: "Baby & Children's Products",
      supplierPriceUsd: 36,
      rwFree: true,
      rwCarrier: "Standard Tracked Air",
      rwDays: [9, 14],
      orderVolume: 1120,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-solar-headlamp",
      externalProductId: "DEMO-INTL-SPORTL",
      title: "DEMO Rechargeable Waterproof LED Cycling & Hiking Headlamp (1200 Lumens, USB-C)",
      description: "DEMO sample listing \u2014 IPX6 weatherproof aluminum bike headlight and hiking lamp with battery power bank output.",
      imageUrl: "/src/assets/images/hero_solar_home_hub_1797535523640.jpg",
      categoryId: "icat-sports",
      categorySlug: "sports-outdoor",
      categoryName: "Sports & Outdoor",
      supplierPriceUsd: 22,
      rwFree: true,
      rwCarrier: "Standard Air Small Packet",
      rwDays: [10, 15],
      orderVolume: 2740,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-car-tire-inflator",
      externalProductId: "DEMO-INTL-AUTOPUMP",
      title: "DEMO Cordless 150 PSI Digital Car Tire Inflator & Jump Starter (12V)",
      description: "DEMO sample listing \u2014 Portable auto-shutoff air compressor with LED emergency beacon and USB-C power bank.",
      imageUrl: "/src/assets/images/import_gan_charger_1797531194633.jpg",
      categoryId: "icat-automotive",
      categorySlug: "automotive-accessories",
      categoryName: "Automotive Accessories",
      supplierPriceUsd: 44,
      rwFree: false,
      rwShippingCostUsd: 6.5,
      rwCarrier: "Registered Air Courier",
      rwDays: [10, 15],
      orderVolume: 1590,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-cordless-drill",
      externalProductId: "DEMO-INTL-TOOL21V",
      title: "DEMO 21V Brushless Cordless Drill Driver Kit (2 Batteries, 32-Piece Bits)",
      description: "DEMO sample listing \u2014 Heavy-duty brushless hammer drill with dual 2.0Ah packs and hard workshop carry case.",
      imageUrl: "/src/assets/images/hero_solar_home_hub_1797535523640.jpg",
      categoryId: "icat-tools",
      categorySlug: "tools-hardware",
      categoryName: "Tools & Hardware",
      supplierPriceUsd: 62,
      rwFree: false,
      rwShippingCostUsd: 12,
      rwCarrier: "Tool Cargo Air Corridor",
      rwDays: [12, 19],
      orderVolume: 830,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-stem-robotics-kit",
      externalProductId: "DEMO-INTL-STEMTOY",
      title: "DEMO Solar & Mechanical STEM 12-in-1 Robotics Building Kit (Ages 8+)",
      description: "DEMO sample listing \u2014 Educational engineering assembly kit powered by miniature solar panel for young builders.",
      imageUrl: "/src/assets/images/hero_ea_tech_deals_1797535522490.jpg",
      categoryId: "icat-toys",
      categorySlug: "toys-hobbies",
      categoryName: "Toys & Hobbies",
      supplierPriceUsd: 24,
      rwFree: true,
      rwCarrier: "Standard Air Small Packet",
      rwDays: [10, 15],
      orderVolume: 1470,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-thermal-label-printer",
      externalProductId: "DEMO-INTL-OFFICEPR",
      title: "DEMO Bluetooth Thermal Shipping & Barcode Label Printer (108mm, USB/Mobile)",
      description: "DEMO sample listing \u2014 Inkless high-speed thermal label printer for e-commerce warehouses and retail POS.",
      imageUrl: "/src/assets/images/prod_macbook_pro_1797525953140.jpg",
      categoryId: "icat-office",
      categorySlug: "office-supplies",
      categoryName: "Office Supplies",
      supplierPriceUsd: 49,
      rwFree: true,
      rwCarrier: "Direct Air Express Standard",
      rwDays: [8, 12],
      orderVolume: 1210,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-smart-pet-feeder",
      externalProductId: "DEMO-INTL-PET4L",
      title: "DEMO 4L Wi-Fi Automatic Pet Feeder with Dual Power Supply & Portion Timer",
      description: "DEMO sample listing \u2014 Stainless bowl programmable pet food dispenser with backup battery compartment.",
      imageUrl: "/src/assets/images/imports_hero_logistics_1797531193716.jpg",
      categoryId: "icat-pets",
      categorySlug: "pet-supplies",
      categoryName: "Pet Supplies",
      supplierPriceUsd: 46,
      rwFree: true,
      rwCarrier: "Standard Tracked Air",
      rwDays: [10, 16],
      orderVolume: 680,
      now
    }),
    buildExtraDemoProduct({
      id: "intl-demo-nvme-enclosure",
      externalProductId: "DEMO-INTL-NVME10G",
      title: "DEMO 10Gbps Tool-Free USB-C M.2 NVMe & SATA SSD Aluminum Enclosure",
      description: "DEMO sample listing \u2014 High-speed portable SSD enclosure with thermal pad and USB-C to C/A braided cable.",
      imageUrl: "/src/assets/images/import_gan_charger_1797531194633.jpg",
      categoryId: "icat-computing",
      categorySlug: "computing-peripherals",
      categoryName: "Computing & Workstations",
      supplierPriceUsd: 19,
      rwFree: true,
      rwCarrier: "AliExpress Choice Air",
      rwDays: [7, 11],
      orderVolume: 4280,
      now
    })
  ];
}
function isRunningInTestRunner2() {
  return process.env.NODE_ENV === "test" || process.execArgv.some((arg) => arg.includes("--test")) || process.argv.some((arg) => arg.includes("--test") || /\.test\.(?:ts|tsx|js|mjs)$/.test(arg));
}
function getInternationalImportsStore() {
  if (!activeImportsStore) {
    activeImportsStore = new InternationalImportsStore();
  }
  return activeImportsStore;
}
var InternationalImportsStore, activeImportsStore;
var init_store = __esm({
  "server/imports/store.ts"() {
    init_aliexpress_adapter();
    init_estimator();
    init_markup();
    InternationalImportsStore = class {
      constructor(persistToDisk = !isRunningInTestRunner2()) {
        this.filePath = persistToDisk ? path4.resolve(process.cwd(), "data", "markethub-imports.json") : null;
        this.state = this.loadInitial();
      }
      createFreshState() {
        const now = (/* @__PURE__ */ new Date()).toISOString();
        const suppliers = buildDefaultSuppliers(now);
        const products = buildDemoInternationalProducts(now);
        return {
          suppliers,
          categories: buildDefaultCategories(),
          countryConfigs: buildDefaultCountryConfigs(now),
          products,
          syncLogs: [
            {
              id: `isync-init-ae`,
              supplierId: "sup-aliexpress",
              supplierName: "AliExpress Affiliate (Official IOP API)",
              destinationCountry: "ALL",
              status: suppliers[0].credentialConfig.allCredentialsConfigured ? "dry_run" : "missing_credentials",
              productsSynced: 0,
              message: suppliers[0].credentialConfig.allCredentialsConfigured ? "AliExpress Affiliate credentials detected in server environment; ready for administrator sync." : `AliExpress Affiliate API not yet active \u2014 configure ${suppliers[0].credentialConfig.missingEnvVars.join(", ")} in server environment after approval at ${ALIEXPRESS_PORTAL_URL}.`,
              actorEmail: "system",
              createdAt: now
            }
          ],
          sweepConfig: buildDefaultSweepConfig(now),
          discoveryCategories: buildDefaultDiscoveryCategories(),
          discoveryRuns: [],
          sweepJobs: [],
          sweepItems: [],
          sweepHistory: [],
          sweepAlerts: [],
          publicationHistory: [],
          supplierStatusHistory: [],
          workerLock: null
        };
      }
      loadInitial() {
        if (this.filePath && fs3.existsSync(this.filePath)) {
          try {
            const parsed = JSON.parse(fs3.readFileSync(this.filePath, "utf8"));
            const fresh = this.createFreshState();
            const defaultCats = buildDefaultDiscoveryCategories();
            const loadedCats = Array.isArray(parsed.discoveryCategories) ? parsed.discoveryCategories : [];
            const existingSlugs = new Set(loadedCats.map((c) => c.slug));
            const mergedDiscoveryCategories = [
              ...loadedCats,
              ...defaultCats.filter((c) => !existingSlugs.has(c.slug))
            ].sort((a, b) => a.sortOrder - b.sortOrder);
            const loadedIntlCats = Array.isArray(parsed.categories) && parsed.categories.length > 0 ? parsed.categories : fresh.categories;
            const existingIntlCatIds = new Set(loadedIntlCats.map((c) => c.id));
            const mergedIntlCategories = [
              ...loadedIntlCats,
              ...fresh.categories.filter((c) => !existingIntlCatIds.has(c.id))
            ].sort((a, b) => a.displayOrder - b.displayOrder);
            const parsedProducts = Array.isArray(parsed.products) ? parsed.products : [];
            const nonDemoProducts = parsedProducts.filter((p) => !p.isDemo && p.supplierId !== "sup-demo-intl");
            const parsedDemoProducts = parsedProducts.filter((p) => p.isDemo || p.supplierId === "sup-demo-intl");
            const hasUpgradedDemo = parsedDemoProducts.length >= fresh.products.length && parsedDemoProducts.every((p) => p.productUrl && p.productUrl !== "https://www.aliexpress.com/");
            const mergedProducts = hasUpgradedDemo ? [...nonDemoProducts, ...parsedDemoProducts] : [...nonDemoProducts, ...fresh.products];
            return {
              suppliers: Array.isArray(parsed.suppliers) && parsed.suppliers.length > 0 ? parsed.suppliers : fresh.suppliers,
              categories: mergedIntlCategories,
              countryConfigs: Array.isArray(parsed.countryConfigs) && parsed.countryConfigs.length > 0 ? parsed.countryConfigs : fresh.countryConfigs,
              products: mergedProducts,
              syncLogs: Array.isArray(parsed.syncLogs) ? parsed.syncLogs : fresh.syncLogs,
              sweepConfig: parsed.sweepConfig ? { ...fresh.sweepConfig, ...parsed.sweepConfig } : fresh.sweepConfig,
              discoveryCategories: mergedDiscoveryCategories,
              discoveryRuns: Array.isArray(parsed.discoveryRuns) ? parsed.discoveryRuns : [],
              sweepJobs: Array.isArray(parsed.sweepJobs) ? parsed.sweepJobs : [],
              sweepItems: Array.isArray(parsed.sweepItems) ? parsed.sweepItems : [],
              sweepHistory: Array.isArray(parsed.sweepHistory) ? parsed.sweepHistory : [],
              sweepAlerts: Array.isArray(parsed.sweepAlerts) ? parsed.sweepAlerts : [],
              publicationHistory: Array.isArray(parsed.publicationHistory) ? parsed.publicationHistory : [],
              supplierStatusHistory: Array.isArray(parsed.supplierStatusHistory) ? parsed.supplierStatusHistory : [],
              workerLock: parsed.workerLock ?? null
            };
          } catch {
            return this.createFreshState();
          }
        }
        return this.createFreshState();
      }
      persist() {
        if (!this.filePath) return;
        try {
          const dir = path4.dirname(this.filePath);
          if (!fs3.existsSync(dir)) {
            fs3.mkdirSync(dir, { recursive: true });
          }
          fs3.writeFileSync(this.filePath, JSON.stringify(this.state, null, 2), "utf8");
        } catch {
        }
      }
      enrichSuppliers() {
        const counts = /* @__PURE__ */ new Map();
        for (const p of this.state.products) {
          counts.set(p.supplierId, (counts.get(p.supplierId) ?? 0) + 1);
        }
        return this.state.suppliers.map((s) => {
          const creds = inspectSupplierCredentials(
            s.credentialConfig.appKeyEnvVar,
            s.credentialConfig.appSecretEnvVar,
            s.credentialConfig.trackingIdEnvVar,
            s.isDemo
          );
          let status = s.status;
          if (!s.isDemo && !creds.allCredentialsConfigured) {
            status = "awaiting_credentials";
          }
          return {
            ...s,
            status,
            credentialConfig: creds,
            productCount: counts.get(s.id) ?? 0
          };
        });
      }
      getSuppliers() {
        return this.enrichSuppliers();
      }
      getSupplierById(id) {
        return this.enrichSuppliers().find((s) => s.id === id);
      }
      getCategories() {
        return [...this.state.categories].sort((a, b) => a.displayOrder - b.displayOrder);
      }
      getCountryConfigs() {
        return [...this.state.countryConfigs];
      }
      getCountryConfig(code) {
        return this.state.countryConfigs.find((c) => c.countryCode === code);
      }
      getProducts() {
        return [...this.state.products];
      }
      getProductById(id) {
        return this.state.products.find((p) => p.id === id);
      }
      getSyncLogs() {
        return [...this.state.syncLogs].slice(0, 60);
      }
      updateSupplier(id, patch) {
        const idx = this.state.suppliers.findIndex((s) => s.id === id);
        if (idx === -1) return null;
        const current = this.state.suppliers[idx];
        const nextAppKeyEnv = patch.appKeyEnvVar !== void 0 ? patch.appKeyEnvVar.trim() : current.credentialConfig.appKeyEnvVar;
        const nextSecretEnv = patch.appSecretEnvVar !== void 0 ? patch.appSecretEnvVar.trim() : current.credentialConfig.appSecretEnvVar;
        const nextTrackingEnv = patch.trackingIdEnvVar !== void 0 ? patch.trackingIdEnvVar.trim() : current.credentialConfig.trackingIdEnvVar;
        const nextCreds = inspectSupplierCredentials(
          nextAppKeyEnv,
          nextSecretEnv,
          nextTrackingEnv,
          current.isDemo
        );
        if (patch.isEnabled === true && !current.isDemo && !nextCreds.allCredentialsConfigured) {
          throw new Error(
            `Cannot enable "${current.name}" until required server environment variables are configured: ${nextCreds.missingEnvVars.join(", ")}.`
          );
        }
        const nextEnabled = typeof patch.isEnabled === "boolean" ? patch.isEnabled : current.isEnabled;
        const nextStatus = current.isDemo ? nextEnabled ? "active" : "paused" : !nextCreds.allCredentialsConfigured ? "awaiting_credentials" : nextEnabled ? "active" : "paused";
        const updated = {
          ...current,
          endpointUrl: patch.endpointUrl !== void 0 ? patch.endpointUrl.trim() : current.endpointUrl,
          isEnabled: nextEnabled,
          status: nextStatus,
          statusNote: patch.statusNote !== void 0 ? patch.statusNote.trim() : current.statusNote,
          credentialConfig: nextCreds,
          lastError: !current.isDemo && !nextCreds.allCredentialsConfigured ? `Missing server environment variables: ${nextCreds.missingEnvVars.join(", ")}` : nextEnabled ? null : current.lastError
        };
        this.state.suppliers[idx] = updated;
        this.persist();
        return this.getSupplierById(id) ?? updated;
      }
      createCategory(input) {
        const cleanName = input.name.trim();
        const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const existing = this.state.categories.find((c) => c.slug === slug);
        if (existing) {
          throw new Error(`International category "${cleanName}" already exists.`);
        }
        const created = {
          id: `icat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          slug,
          name: cleanName,
          aliexpressCategoryId: input.aliexpressCategoryId?.trim() || null,
          isActive: true,
          displayOrder: this.state.categories.length + 1
        };
        this.state.categories.push(created);
        this.persist();
        return created;
      }
      updateCategory(id, patch) {
        const idx = this.state.categories.findIndex((c) => c.id === id);
        if (idx === -1) return null;
        const cur = this.state.categories[idx];
        const updated = {
          ...cur,
          name: patch.name !== void 0 && patch.name.trim().length >= 2 ? patch.name.trim() : cur.name,
          isActive: typeof patch.isActive === "boolean" ? patch.isActive : cur.isActive,
          aliexpressCategoryId: patch.aliexpressCategoryId !== void 0 ? patch.aliexpressCategoryId?.trim() || null : cur.aliexpressCategoryId
        };
        this.state.categories[idx] = updated;
        this.persist();
        return updated;
      }
      updateCountryConfig(code, patch) {
        const upper = code.trim().toUpperCase();
        if (!isEastAfricaImportCountry(upper)) return null;
        const idx = this.state.countryConfigs.findIndex((c) => c.countryCode === upper);
        if (idx === -1) return null;
        const cur = this.state.countryConfigs[idx];
        const updated = {
          ...cur,
          isEnabled: typeof patch.isEnabled === "boolean" ? patch.isEnabled : cur.isEnabled,
          importDutyPercent: patch.importDutyPercent !== void 0 && Number.isFinite(patch.importDutyPercent) ? Math.max(0, Math.min(100, Number(patch.importDutyPercent))) : cur.importDutyPercent,
          vatPercent: patch.vatPercent !== void 0 && Number.isFinite(patch.vatPercent) ? Math.max(0, Math.min(100, Number(patch.vatPercent))) : cur.vatPercent,
          otherFeesUsd: patch.otherFeesUsd !== void 0 && Number.isFinite(patch.otherFeesUsd) ? Math.max(0, Math.min(500, Number(patch.otherFeesUsd))) : cur.otherFeesUsd,
          otherFeesLabel: patch.otherFeesLabel !== void 0 && patch.otherFeesLabel.trim() ? patch.otherFeesLabel.trim().slice(0, 120) : cur.otherFeesLabel,
          deMinimisThresholdUsd: patch.deMinimisThresholdUsd !== void 0 && Number.isFinite(patch.deMinimisThresholdUsd) ? Math.max(0, Math.min(1e3, Number(patch.deMinimisThresholdUsd))) : cur.deMinimisThresholdUsd,
          taxAuthorityLabel: patch.taxAuthorityLabel !== void 0 && patch.taxAuthorityLabel.trim() ? patch.taxAuthorityLabel.trim().slice(0, 120) : cur.taxAuthorityLabel,
          customsNotes: patch.customsNotes !== void 0 ? patch.customsNotes.trim().slice(0, 400) : cur.customsNotes,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        this.state.countryConfigs[idx] = updated;
        this.persist();
        return updated;
      }
      async testSupplierAdapter(supplierId, destinationCountry, actorEmail, options = {}) {
        const supplier = this.getSupplierById(supplierId);
        if (!supplier) {
          throw new Error("International supplier not found.");
        }
        const now = (/* @__PURE__ */ new Date()).toISOString();
        let passed = false;
        let message = "";
        let authorized = false;
        let isLiveVerification = false;
        let diagnosticState = "error";
        let productQueryVerified = false;
        let affiliateLinkVerified = false;
        let rwandaShippingVerified = false;
        let rateLimited = false;
        let sampleProductId = null;
        let sampleShippingStatus = null;
        let responseStatus = null;
        let supportedMethods = [];
        let unavailableMethods = [];
        let missingPermissions = [...supplier.credentialConfig.missingEnvVars];
        let methodChecks = [];
        if (supplier.supplierType === "aliexpress_iop") {
          if (options.verifyLiveApi || process.env.NODE_ENV === "production") {
            const liveDiagnostic = await testAliExpressGatewayConnection({ destinationCountry });
            passed = liveDiagnostic.passed;
            authorized = liveDiagnostic.authorized;
            isLiveVerification = Boolean(liveDiagnostic.isLiveVerification);
            diagnosticState = liveDiagnostic.diagnosticState ?? (passed ? "verified" : "error");
            productQueryVerified = Boolean(liveDiagnostic.productQueryVerified);
            affiliateLinkVerified = Boolean(liveDiagnostic.affiliateLinkVerified);
            rwandaShippingVerified = Boolean(liveDiagnostic.rwandaShippingVerified);
            rateLimited = Boolean(liveDiagnostic.rateLimited);
            sampleProductId = liveDiagnostic.sampleProductId ?? null;
            sampleShippingStatus = liveDiagnostic.sampleShippingStatus ?? null;
            responseStatus = liveDiagnostic.responseStatus;
            supportedMethods = liveDiagnostic.supportedMethods;
            unavailableMethods = liveDiagnostic.unavailableMethods;
            missingPermissions = liveDiagnostic.missingPermissions;
            methodChecks = liveDiagnostic.methodChecks;
            message = liveDiagnostic.message;
          } else {
            const selfTest = runAliExpressAdapterSelfTest(destinationCountry);
            passed = selfTest.passed;
            authorized = false;
            isLiveVerification = false;
            diagnosticState = supplier.credentialConfig.allCredentialsConfigured ? "partial" : "missing_credentials";
            supportedMethods = [];
            unavailableMethods = [];
            missingPermissions = [...supplier.credentialConfig.missingEnvVars];
            message = supplier.credentialConfig.allCredentialsConfigured ? `${selfTest.message} Credentials are configured in server environment (non-live parser dry-run).` : `${selfTest.message} Missing credentials: ${supplier.credentialConfig.missingEnvVars.join(", ")}.`;
          }
        } else if (supplier.supplierType === "demo_reference") {
          const count = this.state.products.filter(
            (p) => p.supplierId === supplier.id && p.shippingOptions[destinationCountry]?.shipsToDestination
          ).length;
          passed = count > 0;
          authorized = true;
          isLiveVerification = false;
          diagnosticState = passed ? "verified" : "error";
          message = `DEMO reference supplier healthy: ${count} sample product(s) with shipping rules for ${destinationCountry}.`;
        } else {
          passed = Boolean(supplier.endpointUrl && supplier.credentialConfig.allCredentialsConfigured);
          authorized = passed;
          isLiveVerification = false;
          diagnosticState = passed ? "verified" : "missing_credentials";
          message = passed ? "Authorised international partner feed endpoint and credentials are configured." : "Configure an authorised HTTPS partner feed URL and INTL_PARTNER_FEED_TOKEN before enabling.";
        }
        const log = {
          id: `isync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          supplierId: supplier.id,
          supplierName: supplier.name,
          destinationCountry,
          status: "dry_run",
          productsSynced: 0,
          message,
          actorEmail,
          createdAt: now
        };
        this.state.syncLogs.unshift(log);
        this.state.syncLogs = this.state.syncLogs.slice(0, 60);
        this.persist();
        return {
          supplier: this.getSupplierById(supplierId) ?? supplier,
          passed,
          credentialsConfigured: supplier.credentialConfig.allCredentialsConfigured,
          missingEnvVars: supplier.credentialConfig.missingEnvVars,
          authorized,
          isLiveVerification,
          diagnosticState,
          productQueryVerified,
          affiliateLinkVerified,
          rwandaShippingVerified,
          rateLimited,
          sampleProductId,
          sampleShippingStatus,
          productsPublishedDuringTest: 0,
          responseStatus,
          supportedMethods,
          unavailableMethods,
          missingPermissions,
          methodChecks,
          message,
          log
        };
      }
      async syncSupplier(input) {
        const idx = this.state.suppliers.findIndex((s) => s.id === input.supplierId);
        if (idx === -1) {
          throw new Error("International supplier not found.");
        }
        const supplier = this.getSupplierById(input.supplierId);
        const now = (/* @__PURE__ */ new Date()).toISOString();
        if (supplier.supplierType === "demo_reference") {
          const demoCount = this.state.products.filter((p) => p.supplierId === supplier.id).length;
          this.state.suppliers[idx] = {
            ...this.state.suppliers[idx],
            lastSyncAt: now,
            lastSuccessAt: now,
            lastError: null
          };
          const log2 = {
            id: `isync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            supplierId: supplier.id,
            supplierName: supplier.name,
            destinationCountry: input.destinationCountry,
            status: "completed",
            productsSynced: demoCount,
            message: `Verified ${demoCount} DEMO reference international products (marked DEMO sample data).`,
            actorEmail: input.actorEmail,
            createdAt: now
          };
          this.state.syncLogs.unshift(log2);
          this.persist();
          return {
            supplier: this.getSupplierById(supplier.id),
            log: log2,
            syncedCount: demoCount,
            missingEnvVars: []
          };
        }
        if (supplier.supplierType === "aliexpress_iop") {
          const cat = this.state.categories.find((c) => c.id === input.categoryId) ?? this.state.categories[0];
          const result = await syncAliExpressProductsForCountry({
            supplier,
            destinationCountry: input.destinationCountry,
            keywords: input.keywords || "electronics",
            categoryId: cat.id,
            categorySlug: cat.slug,
            categoryName: cat.name
          });
          if (result.ok && result.products.length > 0) {
            for (const incoming of result.products) {
              const existingIdx = this.state.products.findIndex((p) => p.id === incoming.id);
              if (existingIdx >= 0) {
                const existing = this.state.products[existingIdx];
                this.state.products[existingIdx] = {
                  ...incoming,
                  shippingOptions: {
                    ...existing.shippingOptions,
                    ...incoming.shippingOptions
                  }
                };
              } else {
                this.state.products.push(incoming);
              }
            }
          }
          this.state.suppliers[idx] = {
            ...this.state.suppliers[idx],
            lastSyncAt: now,
            lastSuccessAt: result.ok ? now : this.state.suppliers[idx].lastSuccessAt,
            lastError: result.ok ? null : result.message,
            status: result.status === "missing_credentials" ? "awaiting_credentials" : result.ok ? "active" : "error"
          };
          const log2 = {
            id: `isync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            supplierId: supplier.id,
            supplierName: supplier.name,
            destinationCountry: input.destinationCountry,
            status: result.status,
            productsSynced: result.products.length,
            message: result.message,
            actorEmail: input.actorEmail,
            createdAt: now
          };
          this.state.syncLogs.unshift(log2);
          this.state.syncLogs = this.state.syncLogs.slice(0, 60);
          this.persist();
          return {
            supplier: this.getSupplierById(supplier.id),
            log: log2,
            syncedCount: result.products.length,
            missingEnvVars: result.missingEnvVars
          };
        }
        const missing = supplier.credentialConfig.missingEnvVars;
        const msg = missing.length > 0 || !supplier.endpointUrl ? `Authorised international feed not configured. Provide an HTTPS feed endpoint and ${missing.join(", ") || "server token"}.` : "Authorised international partner feed sync requires a configured JSON/XML partner endpoint.";
        const log = {
          id: `isync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          supplierId: supplier.id,
          supplierName: supplier.name,
          destinationCountry: input.destinationCountry,
          status: "missing_credentials",
          productsSynced: 0,
          message: msg,
          actorEmail: input.actorEmail,
          createdAt: now
        };
        this.state.suppliers[idx] = {
          ...this.state.suppliers[idx],
          lastSyncAt: now,
          lastError: msg
        };
        this.state.syncLogs.unshift(log);
        this.persist();
        return {
          supplier: this.getSupplierById(supplier.id),
          log,
          syncedCount: 0,
          missingEnvVars: missing
        };
      }
      // =========================================================================
      // Product Sweep & Auto-Publishing Persistence Methods
      // =========================================================================
      getSweepConfig() {
        const creds = inspectAliExpressAutonomousCredentials();
        const cur = this.state.sweepConfig;
        const engineStatus = !creds.allCredentialsConfigured ? "NEEDS_CONFIGURATION" : cur.engineStatus === "NEEDS_CONFIGURATION" ? "PAUSED" : cur.engineStatus;
        return {
          ...cur,
          engineStatus,
          categoryMarkupOverrides: { ...cur.categoryMarkupOverrides }
        };
      }
      updateSweepConfig(patch, actorEmail) {
        const cur = this.state.sweepConfig;
        const creds = inspectAliExpressAutonomousCredentials();
        const nextOverrides = patch.categoryMarkupOverrides && typeof patch.categoryMarkupOverrides === "object" ? Object.fromEntries(
          Object.entries(patch.categoryMarkupOverrides).filter(([k, v]) => Boolean(k.trim()) && Number.isFinite(Number(v)) && Number(v) >= 0).map(([k, v]) => [k.trim(), Number(Number(v).toFixed(2))])
        ) : cur.categoryMarkupOverrides;
        let nextEngineStatus = patch.engineStatus ?? cur.engineStatus;
        if (nextEngineStatus === "RUNNING" && !creds.allCredentialsConfigured) {
          nextEngineStatus = "NEEDS_CONFIGURATION";
        }
        const optNum = (val, curVal, min, max) => {
          if (val === void 0) return curVal;
          if (val === null || val === "") return null;
          const n = Number(val);
          return Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : curVal;
        };
        const updated = {
          defaultMarkupPercent: patch.defaultMarkupPercent !== void 0 && Number.isFinite(patch.defaultMarkupPercent) ? Number(Math.max(0, Math.min(500, patch.defaultMarkupPercent)).toFixed(2)) : cur.defaultMarkupPercent,
          roundingMode: patch.roundingMode ?? cur.roundingMode,
          categoryMarkupOverrides: nextOverrides,
          publishingMode: patch.publishingMode ?? cur.publishingMode,
          autoPublishRequireFreeRwanda: typeof patch.autoPublishRequireFreeRwanda === "boolean" ? patch.autoPublishRequireFreeRwanda : cur.autoPublishRequireFreeRwanda,
          monitorIntervalMinutes: patch.monitorIntervalMinutes !== void 0 && Number.isFinite(patch.monitorIntervalMinutes) ? Math.max(15, Math.floor(patch.monitorIntervalMinutes)) : cur.monitorIntervalMinutes,
          maxRequestsPerMinute: patch.maxRequestsPerMinute !== void 0 && Number.isFinite(patch.maxRequestsPerMinute) ? Math.max(1, Math.min(120, Math.floor(patch.maxRequestsPerMinute))) : cur.maxRequestsPerMinute,
          engineStatus: nextEngineStatus,
          discoveryIntervalMinutes: patch.discoveryIntervalMinutes !== void 0 && Number.isFinite(patch.discoveryIntervalMinutes) ? Math.max(15, Math.min(10080, Math.floor(patch.discoveryIntervalMinutes))) : cur.discoveryIntervalMinutes,
          productsPerRun: patch.productsPerRun !== void 0 && Number.isFinite(patch.productsPerRun) ? Math.max(1, Math.min(200, Math.floor(patch.productsPerRun))) : cur.productsPerRun,
          productsPerCategory: patch.productsPerCategory !== void 0 && Number.isFinite(patch.productsPerCategory) ? Math.max(1, Math.min(50, Math.floor(patch.productsPerCategory))) : cur.productsPerCategory,
          dailyApiRequestLimit: patch.dailyApiRequestLimit !== void 0 && Number.isFinite(patch.dailyApiRequestLimit) ? Math.max(10, Math.min(1e5, Math.floor(patch.dailyApiRequestLimit))) : cur.dailyApiRequestLimit,
          dailyApiRequestsUsed: patch.dailyApiRequestsUsed !== void 0 && Number.isFinite(patch.dailyApiRequestsUsed) ? Math.max(0, Math.floor(patch.dailyApiRequestsUsed)) : cur.dailyApiRequestsUsed,
          dailyQuotaResetAt: patch.dailyQuotaResetAt !== void 0 ? patch.dailyQuotaResetAt : cur.dailyQuotaResetAt,
          minQualityScore: patch.minQualityScore !== void 0 && patch.minQualityScore !== null && Number.isFinite(patch.minQualityScore) ? Number(Math.max(0, Math.min(1, patch.minQualityScore)).toFixed(2)) : cur.minQualityScore ?? 0.45,
          maxImportedProducts: patch.maxImportedProducts !== void 0 && patch.maxImportedProducts !== null && Number.isFinite(patch.maxImportedProducts) ? Math.max(1, Math.min(5e4, Math.floor(patch.maxImportedProducts))) : cur.maxImportedProducts ?? 500,
          enableDuplicateDetection: typeof patch.enableDuplicateDetection === "boolean" ? patch.enableDuplicateDetection : cur.enableDuplicateDetection,
          maxRetryAttempts: patch.maxRetryAttempts !== void 0 && Number.isFinite(patch.maxRetryAttempts) ? Math.max(1, Math.min(10, Math.floor(patch.maxRetryAttempts))) : cur.maxRetryAttempts,
          retryBackoffMinutes: patch.retryBackoffMinutes !== void 0 && Number.isFinite(patch.retryBackoffMinutes) ? Math.max(1, Math.min(1440, Math.floor(patch.retryBackoffMinutes))) : cur.retryBackoffMinutes,
          destinationCountry: patch.destinationCountry ?? cur.destinationCountry ?? "RW",
          minSupplierPriceUsd: optNum(patch.minSupplierPriceUsd, cur.minSupplierPriceUsd, 0, 1e5),
          maxSupplierPriceUsd: optNum(patch.maxSupplierPriceUsd, cur.maxSupplierPriceUsd, 0, 1e5),
          minSellerRating: optNum(patch.minSellerRating, cur.minSellerRating, 0, 5),
          minReviewCount: optNum(patch.minReviewCount, cur.minReviewCount, 0, 1e6),
          maxDeliveryDays: optNum(patch.maxDeliveryDays, cur.maxDeliveryDays, 1, 365),
          lastDiscoveryAt: patch.lastDiscoveryAt !== void 0 ? patch.lastDiscoveryAt : cur.lastDiscoveryAt,
          nextDiscoveryAt: patch.nextDiscoveryAt !== void 0 ? patch.nextDiscoveryAt : cur.nextDiscoveryAt,
          lastDiscoveryError: patch.lastDiscoveryError !== void 0 ? patch.lastDiscoveryError : cur.lastDiscoveryError,
          apiQuotaRemaining: patch.apiQuotaRemaining !== void 0 ? patch.apiQuotaRemaining : cur.apiQuotaRemaining,
          apiQuotaResetAt: patch.apiQuotaResetAt !== void 0 ? patch.apiQuotaResetAt : cur.apiQuotaResetAt,
          schedulerHeartbeatAt: patch.schedulerHeartbeatAt !== void 0 ? patch.schedulerHeartbeatAt : cur.schedulerHeartbeatAt,
          updatedBy: actorEmail,
          updatedAt: (/* @__PURE__ */ new Date()).toISOString()
        };
        this.state.sweepConfig = updated;
        this.persist();
        return this.getSweepConfig();
      }
      getDiscoveryCategories() {
        return [...this.state.discoveryCategories].sort((a, b) => a.sortOrder - b.sortOrder);
      }
      createDiscoveryCategory(input) {
        const cleanName = input.name.trim();
        const slug = cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        if (this.state.discoveryCategories.some((c) => c.slug === slug)) {
          throw new Error(`Discovery category "${cleanName}" already exists.`);
        }
        const created = {
          id: `dcat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          slug,
          name: cleanName,
          aliexpressCategoryId: input.aliexpressCategoryId.trim(),
          markethubCategorySlug: input.markethubCategorySlug.trim(),
          keywords: (input.keywords ?? "").trim(),
          isEnabled: input.isEnabled ?? true,
          sortOrder: this.state.discoveryCategories.length + 1,
          lastDiscoveredAt: null,
          lastItemCount: 0,
          lastFreeRwandaCount: 0
        };
        this.state.discoveryCategories.push(created);
        this.persist();
        return created;
      }
      updateDiscoveryCategory(id, patch) {
        const idx = this.state.discoveryCategories.findIndex((c) => c.id === id || c.slug === id);
        if (idx === -1) return null;
        const cur = this.state.discoveryCategories[idx];
        const updated = {
          ...cur,
          name: patch.name !== void 0 && patch.name.trim().length >= 2 ? patch.name.trim() : cur.name,
          aliexpressCategoryId: patch.aliexpressCategoryId !== void 0 ? patch.aliexpressCategoryId.trim() : cur.aliexpressCategoryId,
          markethubCategorySlug: patch.markethubCategorySlug !== void 0 ? patch.markethubCategorySlug.trim() : cur.markethubCategorySlug,
          keywords: patch.keywords !== void 0 ? patch.keywords.trim() : cur.keywords,
          isEnabled: typeof patch.isEnabled === "boolean" ? patch.isEnabled : cur.isEnabled,
          sortOrder: patch.sortOrder !== void 0 ? patch.sortOrder : cur.sortOrder,
          lastDiscoveredAt: patch.lastDiscoveredAt !== void 0 ? patch.lastDiscoveredAt : cur.lastDiscoveredAt,
          lastItemCount: patch.lastItemCount !== void 0 ? patch.lastItemCount : cur.lastItemCount,
          lastFreeRwandaCount: patch.lastFreeRwandaCount !== void 0 ? patch.lastFreeRwandaCount : cur.lastFreeRwandaCount
        };
        this.state.discoveryCategories[idx] = updated;
        this.persist();
        return updated;
      }
      getDiscoveryRuns() {
        return [...this.state.discoveryRuns];
      }
      getDiscoveryRunById(id) {
        return this.state.discoveryRuns.find((r) => r.id === id);
      }
      recoverStaleDiscoveryRuns(nowMs = Date.now()) {
        let recovered = 0;
        const nowIso = new Date(nowMs).toISOString();
        this.state.discoveryRuns = this.state.discoveryRuns.map((run) => {
          if (run.status === "running" && Date.parse(run.lockExpiresAt) <= nowMs) {
            recovered += 1;
            return {
              ...run,
              status: "failed",
              errorMessage: run.errorMessage || "Worker lock expired before completion; recovered automatically.",
              finishedAt: nowIso,
              logs: [
                ...run.logs,
                {
                  timestamp: nowIso,
                  level: "warn",
                  message: `Recovered stale discovery lock held by worker ${run.workerId}.`
                }
              ]
            };
          }
          return run;
        });
        if (recovered > 0) this.persist();
        return recovered;
      }
      tryAcquireDiscoveryLock(input) {
        const nowMs = input.nowMs ?? Date.now();
        this.recoverStaleDiscoveryRuns(nowMs);
        const existingIdem = this.state.discoveryRuns.find((r) => r.idempotencyKey === input.idempotencyKey);
        if (existingIdem) {
          return { acquired: false, existingRun: existingIdem };
        }
        const active = this.state.discoveryRuns.find((r) => r.status === "running");
        if (active) {
          return { acquired: false, existingRun: active };
        }
        const nowIso = new Date(nowMs).toISOString();
        const lockExpiresAt = new Date(nowMs + Math.max(3e4, input.lockTtlMs ?? 3e5)).toISOString();
        const run = {
          id: `drun-${nowMs}-${Math.random().toString(36).slice(2, 6)}`,
          workerId: input.workerId,
          triggerSource: input.triggerSource,
          idempotencyKey: input.idempotencyKey,
          status: "running",
          lockExpiresAt,
          categoriesTotal: input.categoriesTotal,
          categoriesCompleted: 0,
          discoveredCount: 0,
          freeRwandaCount: 0,
          rejectedShippingCount: 0,
          importedCount: 0,
          publishedCount: 0,
          updatedCount: 0,
          unavailableCount: 0,
          exceptionCount: 0,
          duplicateCount: 0,
          failedCount: 0,
          errorMessage: null,
          logs: [
            {
              timestamp: nowIso,
              level: "info",
              message: `Worker "${input.workerId}" acquired discovery lock (${input.triggerSource}).`
            }
          ],
          startedAt: nowIso,
          finishedAt: null
        };
        this.state.discoveryRuns.unshift(run);
        this.state.discoveryRuns = this.state.discoveryRuns.slice(0, 120);
        this.persist();
        return { acquired: true, run };
      }
      updateDiscoveryRun(id, patch) {
        const idx = this.state.discoveryRuns.findIndex((r) => r.id === id);
        if (idx === -1) return null;
        this.state.discoveryRuns[idx] = { ...this.state.discoveryRuns[idx], ...patch };
        this.persist();
        return this.state.discoveryRuns[idx];
      }
      getSweepJobs() {
        return [...this.state.sweepJobs];
      }
      addSweepJob(job) {
        this.state.sweepJobs.unshift(job);
        this.state.sweepJobs = this.state.sweepJobs.slice(0, 120);
        this.persist();
        return job;
      }
      updateSweepJob(id, patch) {
        const idx = this.state.sweepJobs.findIndex((j) => j.id === id);
        if (idx === -1) return null;
        this.state.sweepJobs[idx] = { ...this.state.sweepJobs[idx], ...patch };
        this.persist();
        return this.state.sweepJobs[idx];
      }
      getSweepItems() {
        return [...this.state.sweepItems];
      }
      getSweepItemById(id) {
        return this.state.sweepItems.find((item) => item.id === id);
      }
      upsertSweepItem(item) {
        const idx = this.state.sweepItems.findIndex((x) => x.id === item.id);
        if (idx >= 0) {
          this.state.sweepItems[idx] = item;
        } else {
          this.state.sweepItems.unshift(item);
        }
        this.persist();
        return item;
      }
      removeSweepItem(id) {
        const idx = this.state.sweepItems.findIndex((x) => x.id === id);
        if (idx === -1) return null;
        const [removed] = this.state.sweepItems.splice(idx, 1);
        if (removed.publishedProductId) {
          this.removePublishedSweepProduct(removed.publishedProductId);
        }
        this.persist();
        return removed;
      }
      getSweepHistory(importedProductId) {
        const list = importedProductId ? this.state.sweepHistory.filter((h) => h.importedProductId === importedProductId) : this.state.sweepHistory;
        return [...list];
      }
      appendSweepHistory(entry) {
        this.state.sweepHistory.unshift(entry);
        this.state.sweepHistory = this.state.sweepHistory.slice(0, 800);
        this.persist();
      }
      getSweepAlerts() {
        return [...this.state.sweepAlerts];
      }
      addSweepAlert(alert) {
        this.state.sweepAlerts.unshift(alert);
        this.state.sweepAlerts = this.state.sweepAlerts.slice(0, 200);
        this.persist();
      }
      resolveSweepAlert(id) {
        const idx = this.state.sweepAlerts.findIndex((a) => a.id === id);
        if (idx === -1) return null;
        this.state.sweepAlerts[idx] = { ...this.state.sweepAlerts[idx], resolved: true };
        this.persist();
        return this.state.sweepAlerts[idx];
      }
      upsertPublishedSweepProduct(product) {
        const idx = this.state.products.findIndex((p) => p.id === product.id);
        if (idx >= 0) {
          this.state.products[idx] = product;
        } else {
          this.state.products.unshift(product);
        }
        const supIdx = this.state.suppliers.findIndex((s) => s.id === product.supplierId);
        if (supIdx >= 0 && !this.state.suppliers[supIdx].isEnabled && product.isSweepImported) {
          this.state.suppliers[supIdx] = {
            ...this.state.suppliers[supIdx],
            isEnabled: true,
            status: "active",
            lastSyncAt: product.lastVerifiedAt,
            lastSuccessAt: product.lastVerifiedAt,
            lastError: null
          };
        }
        this.persist();
        return product;
      }
      removePublishedSweepProduct(productId) {
        const before = this.state.products.length;
        this.state.products = this.state.products.filter((p) => p.id !== productId);
        if (this.state.products.length !== before) {
          this.persist();
          return true;
        }
        return false;
      }
      setDemoCatalogEnabled(enabled) {
        return this.updateSupplier("sup-demo-intl", { isEnabled: enabled });
      }
      getPublicationHistory(sweepItemId) {
        const list = sweepItemId ? this.state.publicationHistory.filter((h) => h.sweepItemId === sweepItemId) : this.state.publicationHistory;
        return [...list];
      }
      appendPublicationHistory(entry) {
        this.state.publicationHistory.unshift(entry);
        this.state.publicationHistory = this.state.publicationHistory.slice(0, 500);
        this.persist();
      }
      getSupplierStatusHistory(sweepItemId) {
        const list = sweepItemId ? this.state.supplierStatusHistory.filter((h) => h.sweepItemId === sweepItemId) : this.state.supplierStatusHistory;
        return [...list];
      }
      appendSupplierStatusHistory(entry) {
        this.state.supplierStatusHistory.unshift(entry);
        this.state.supplierStatusHistory = this.state.supplierStatusHistory.slice(0, 500);
        this.persist();
      }
      getWorkerLock(lockName = "autonomous_discovery_worker", nowMs = Date.now()) {
        const cur = this.state.workerLock;
        if (!cur || cur.lockName !== lockName) return null;
        if (Date.parse(cur.expiresAt) <= nowMs) {
          this.state.workerLock = null;
          this.persist();
          return null;
        }
        return { ...cur };
      }
      acquireWorkerLock(input) {
        const lockName = input.lockName || input.lockKey || "autonomous_discovery_worker";
        const workerId = input.workerId || input.ownerId || "worker";
        const nowMs = input.nowMs ?? Date.now();
        const cur = this.state.workerLock;
        if (cur && cur.lockName === lockName && Date.parse(cur.expiresAt) > nowMs && cur.workerId !== workerId) {
          return { acquired: false, lock: { ...cur } };
        }
        const nowIso = new Date(nowMs).toISOString();
        const expiresIso = new Date(nowMs + Math.max(3e4, input.ttlMs ?? 3e5)).toISOString();
        const nextLock = {
          lockName,
          workerId,
          acquiredAt: cur && cur.workerId === workerId && Date.parse(cur.expiresAt) > nowMs ? cur.acquiredAt : nowIso,
          expiresAt: expiresIso,
          runId: input.runId !== void 0 ? input.runId : cur?.runId ?? null
        };
        this.state.workerLock = nextLock;
        this.persist();
        return { acquired: true, lock: { ...nextLock } };
      }
      releaseWorkerLock(lockName = "autonomous_discovery_worker", workerId) {
        const cur = this.state.workerLock;
        if (!cur || cur.lockName !== lockName) return false;
        if (workerId && cur.workerId !== workerId) return false;
        this.state.workerLock = null;
        this.persist();
        return true;
      }
      hydrateFromPostgresSnapshot(snapshot) {
        if (snapshot.suppliers && snapshot.suppliers.length > 0) {
          const byExt = new Map(snapshot.suppliers.map((s) => [s.externalId, s]));
          this.state.suppliers = this.state.suppliers.map((sup) => {
            const pgSup = byExt.get(sup.id);
            if (!pgSup) return sup;
            return {
              ...sup,
              isEnabled: pgSup.isEnabled,
              status: pgSup.status ?? sup.status,
              statusNote: pgSup.statusNote ?? sup.statusNote,
              lastError: pgSup.lastError !== void 0 ? pgSup.lastError : sup.lastError
            };
          });
        }
        if (snapshot.demoProducts && snapshot.demoProducts.length > 0) {
          const nonDemo = this.state.products.filter((p) => !p.isDemo && p.supplierId !== "sup-demo-intl");
          this.state.products = [...nonDemo, ...snapshot.demoProducts];
        }
        if (snapshot.sweepConfig) {
          this.state.sweepConfig = { ...this.state.sweepConfig, ...snapshot.sweepConfig };
        }
        if (snapshot.discoveryCategories && snapshot.discoveryCategories.length > 0) {
          this.state.discoveryCategories = snapshot.discoveryCategories;
        }
        if (snapshot.discoveryRuns) {
          this.state.discoveryRuns = snapshot.discoveryRuns;
        }
        if (snapshot.sweepJobs) {
          this.state.sweepJobs = snapshot.sweepJobs;
        }
        if (snapshot.sweepItems) {
          this.state.sweepItems = snapshot.sweepItems;
        }
        if (snapshot.sweepHistory) {
          this.state.sweepHistory = snapshot.sweepHistory;
        }
        if (snapshot.sweepAlerts) {
          this.state.sweepAlerts = snapshot.sweepAlerts;
        }
        if (snapshot.publicationHistory) {
          this.state.publicationHistory = snapshot.publicationHistory;
        }
        if (snapshot.supplierStatusHistory) {
          this.state.supplierStatusHistory = snapshot.supplierStatusHistory;
        }
        if (snapshot.workerLock !== void 0) {
          this.state.workerLock = snapshot.workerLock;
        }
        if (snapshot.countryConfigs && snapshot.countryConfigs.length > 0) {
          this.state.countryConfigs = snapshot.countryConfigs;
        }
      }
    };
    activeImportsStore = null;
  }
});

// server/imports/catalog-source.ts
var catalog_source_exports = {};
__export(catalog_source_exports, {
  getUnifiedInternationalProductById: () => getUnifiedInternationalProductById,
  hydrateSweepStoreFromPostgres: () => hydrateSweepStoreFromPostgres,
  listUnifiedInternationalCategories: () => listUnifiedInternationalCategories,
  listUnifiedInternationalProducts: () => listUnifiedInternationalProducts,
  listUnifiedSuppliers: () => listUnifiedSuppliers,
  persistSupplierStateToPostgres: () => persistSupplierStateToPostgres,
  seedInternationalTablesInPostgres: () => seedInternationalTablesInPostgres
});
function iso2(v) {
  if (!v) return (/* @__PURE__ */ new Date()).toISOString();
  if (v instanceof Date) return v.toISOString();
  return String(v);
}
function optIso(v) {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString();
  return String(v);
}
function mapPgSweepItemRow(r) {
  const created = iso2(r.created_at);
  const updated = iso2(r.updated_at);
  return {
    id: String(r.external_id),
    sweepJobId: String(r.sweep_job_id),
    discoveryRunId: r.discovery_run_id ? String(r.discovery_run_id) : null,
    discoveryCategorySlug: r.discovery_category_slug ? String(r.discovery_category_slug) : null,
    supplierId: String(r.supplier_id),
    supplierPlatform: r.supplier_platform,
    supplierProductId: String(r.supplier_product_id),
    sku: r.sku ? String(r.sku) : null,
    gtin: r.gtin ? String(r.gtin) : null,
    canonicalUrl: String(r.canonical_url),
    title: String(r.title),
    description: String(r.description ?? ""),
    imageUrl: String(r.image_url ?? ""),
    images: Array.isArray(r.images_json) ? r.images_json : [],
    categoryId: String(r.category_id),
    categorySlug: String(r.category_slug),
    categoryName: String(r.category_name),
    variants: Array.isArray(r.variants_json) ? r.variants_json : [],
    availableSizes: Array.isArray(r.available_sizes_json) ? r.available_sizes_json : [],
    availableColors: Array.isArray(r.available_colors_json) ? r.available_colors_json : [],
    supplierPrice: Number(r.supplier_price),
    supplierCurrency: String(r.supplier_currency || "USD"),
    markupPercent: Number(r.markup_percent ?? 15),
    markupAmount: Number(r.markup_amount ?? 0),
    displayedPrice: Number(r.displayed_price),
    displayedCurrency: String(r.displayed_currency || "USD"),
    roundingRule: String(r.rounding_rule || "none"),
    sellerName: r.seller_name ? String(r.seller_name) : null,
    sellerRating: r.seller_rating !== null && r.seller_rating !== void 0 ? Number(r.seller_rating) : null,
    reviewCount: r.review_count !== null && r.review_count !== void 0 ? Number(r.review_count) : null,
    sourceUrl: String(r.source_url),
    affiliateUrl: String(r.affiliate_url),
    availability: String(r.availability || "in_stock"),
    stockQuantity: r.stock_quantity !== null && r.stock_quantity !== void 0 ? Number(r.stock_quantity) : null,
    rwandaShippingStatus: String(r.rwanda_shipping_status || "SHIPPING_UNVERIFIED"),
    shippingCost: r.shipping_cost !== null && r.shipping_cost !== void 0 ? Number(r.shipping_cost) : null,
    shippingCurrency: String(r.shipping_currency || "USD"),
    shippingDestination: String(r.shipping_destination || "RW"),
    freeShippingEligible: Boolean(r.free_shipping_eligible),
    freeShippingCondition: r.free_shipping_condition ? String(r.free_shipping_condition) : null,
    freeShippingMinOrderUsd: r.free_shipping_min_order_usd !== null && r.free_shipping_min_order_usd !== void 0 ? Number(r.free_shipping_min_order_usd) : null,
    freeShippingMinQuantity: r.free_shipping_min_qty !== null && r.free_shipping_min_qty !== void 0 ? Number(r.free_shipping_min_qty) : null,
    shippingMethod: String(r.shipping_method ?? ""),
    deliveryRestrictions: r.delivery_restrictions ? String(r.delivery_restrictions) : null,
    estimatedDeliveryMinDays: r.estimated_delivery_min_days !== null && r.estimated_delivery_min_days !== void 0 ? Number(r.estimated_delivery_min_days) : null,
    estimatedDeliveryMaxDays: r.estimated_delivery_max_days !== null && r.estimated_delivery_max_days !== void 0 ? Number(r.estimated_delivery_max_days) : null,
    shippingEvidence: r.shipping_evidence_json ?? null,
    importStatus: String(r.import_status || "pending_review"),
    isPublished: Boolean(r.is_published),
    isDuplicate: Boolean(r.is_duplicate),
    duplicateOfId: r.duplicate_of_id ? String(r.duplicate_of_id) : null,
    validationErrors: Array.isArray(r.validation_errors_json) ? r.validation_errors_json : [],
    failureReason: r.failure_reason ? String(r.failure_reason) : null,
    rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
    exceptionReason: r.exception_reason ? String(r.exception_reason) : null,
    candidateMatchProductId: r.candidate_match_product_id ? String(r.candidate_match_product_id) : null,
    matchConfidence: r.match_confidence !== null && r.match_confidence !== void 0 ? Number(r.match_confidence) : null,
    classificationConfidence: r.classification_confidence !== null && r.classification_confidence !== void 0 ? Number(r.classification_confidence) : null,
    markethubProductId: r.markethub_product_id ? String(r.markethub_product_id) : null,
    markethubListingId: r.markethub_listing_id ? String(r.markethub_listing_id) : null,
    workflowStage: r.workflow_stage ? String(r.workflow_stage) : void 0,
    qualityScore: r.quality_score !== null && r.quality_score !== void 0 ? Number(r.quality_score) : null,
    affiliateCommissionRate: r.affiliate_commission_rate !== null && r.affiliate_commission_rate !== void 0 ? Number(r.affiliate_commission_rate) : null,
    affiliateCommissionAmount: r.affiliate_commission_amount !== null && r.affiliate_commission_amount !== void 0 ? Number(r.affiliate_commission_amount) : null,
    fxRateUsed: r.fx_rate_used !== null && r.fx_rate_used !== void 0 ? Number(r.fx_rate_used) : null,
    fxConvertedAt: optIso(r.fx_converted_at),
    estimatedLandedCostUsd: r.estimated_landed_cost_usd !== null && r.estimated_landed_cost_usd !== void 0 ? Number(r.estimated_landed_cost_usd) : null,
    retryCount: r.retry_count !== null && r.retry_count !== void 0 ? Number(r.retry_count) : 0,
    lastCheckedAt: iso2(r.last_checked_at),
    publishedProductId: r.published_product_id ? String(r.published_product_id) : null,
    createdAt: created,
    updatedAt: updated
  };
}
async function seedInternationalTablesInPostgres(now = (/* @__PURE__ */ new Date()).toISOString()) {
  if (!isPostgresConfigured()) return;
  const suppliers = buildDefaultSuppliers(now);
  const categories = buildDefaultCategories();
  const countries = buildDefaultCountryConfigs(now);
  const demoProducts = buildDemoInternationalProducts(now);
  await withTransaction(async (client) => {
    for (const sup of suppliers) {
      await client.query(
        `INSERT INTO international_suppliers (
           external_id, slug, name, supplier_type, portal_url, api_gateway_url, endpoint_url,
           is_enabled, is_demo, status, status_note, app_key_env_var, app_secret_env_var,
           tracking_id_env_var, capabilities_json, last_sync_at, last_success_at, last_error
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb, $16, $17, $18)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          sup.id,
          sup.slug,
          sup.name,
          sup.supplierType,
          sup.portalUrl,
          sup.apiGatewayUrl,
          sup.endpointUrl,
          sup.isEnabled,
          sup.isDemo,
          sup.status,
          sup.statusNote,
          sup.credentialConfig.appKeyEnvVar,
          sup.credentialConfig.appSecretEnvVar,
          sup.credentialConfig.trackingIdEnvVar,
          JSON.stringify(sup.capabilities),
          sup.lastSyncAt,
          sup.lastSuccessAt,
          sup.lastError
        ]
      );
    }
    for (const cat of categories) {
      await client.query(
        `INSERT INTO international_categories (external_id, slug, name, aliexpress_category_id, is_active, display_order)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (external_id) DO UPDATE SET
           slug = EXCLUDED.slug,
           name = EXCLUDED.name,
           display_order = EXCLUDED.display_order`,
        [cat.id, cat.slug, cat.name, cat.aliexpressCategoryId, cat.isActive, cat.displayOrder]
      );
    }
    for (const cc of countries) {
      await client.query(
        `INSERT INTO international_country_import_configs (
           country_code, country_name, default_currency, is_enabled, import_duty_percent,
           vat_percent, other_fees_usd, other_fees_label, de_minimis_threshold_usd,
           tax_authority_label, customs_notes
         ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT (country_code) DO NOTHING`,
        [
          cc.countryCode,
          cc.countryName,
          cc.defaultCurrency,
          cc.isEnabled,
          cc.importDutyPercent,
          cc.vatPercent,
          cc.otherFeesUsd,
          cc.otherFeesLabel,
          cc.deMinimisThresholdUsd,
          cc.taxAuthorityLabel,
          cc.customsNotes
        ]
      );
    }
    const demoCountRes = await client.query(
      `SELECT COUNT(*)::text AS cnt FROM international_products WHERE is_demo = TRUE`
    ).catch(() => ({ rows: [{ cnt: "0" }] }));
    const existingDemoCount = Number(demoCountRes.rows[0]?.cnt ?? 0);
    if (existingDemoCount < demoProducts.length) {
      for (const dp of demoProducts) {
        await client.query(
          `INSERT INTO international_products (
             external_id, external_product_id, supplier_external_id, is_demo, title, description,
             image_url, category_external_id, original_price, original_currency, product_url,
             affiliate_url, availability, rating, order_volume, last_verified_at
           ) VALUES ($1, $2, $3, TRUE, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
           ON CONFLICT (external_id) DO UPDATE SET
             title = EXCLUDED.title,
             description = EXCLUDED.description,
             image_url = EXCLUDED.image_url,
             category_external_id = EXCLUDED.category_external_id,
             original_price = EXCLUDED.original_price,
             product_url = EXCLUDED.product_url,
             affiliate_url = EXCLUDED.affiliate_url,
             availability = EXCLUDED.availability,
             rating = EXCLUDED.rating,
             order_volume = EXCLUDED.order_volume,
             last_verified_at = EXCLUDED.last_verified_at,
             updated_at = NOW()`,
          [
            dp.id,
            dp.externalProductId,
            dp.supplierId,
            dp.title,
            dp.description,
            dp.imageUrl,
            dp.categoryId,
            dp.originalPrice,
            dp.originalCurrency,
            dp.productUrl,
            dp.affiliateUrl,
            dp.availability,
            dp.rating,
            dp.orderVolume,
            dp.lastVerifiedAt
          ]
        );
        for (const opt of Object.values(dp.shippingOptions)) {
          if (!opt) continue;
          await client.query(
            `INSERT INTO international_product_shipping (
               product_external_id, destination_country, ships_to_destination, shipping_verified,
               shipping_cost, shipping_currency, free_shipping_eligible, free_shipping_condition,
               free_shipping_min_order_usd, estimated_delivery_min_days, estimated_delivery_max_days,
               carrier_or_method, is_fast_delivery, last_verified_at
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
             ON CONFLICT (product_external_id, destination_country) DO UPDATE SET
               ships_to_destination = EXCLUDED.ships_to_destination,
               shipping_verified = EXCLUDED.shipping_verified,
               shipping_cost = EXCLUDED.shipping_cost,
               free_shipping_eligible = EXCLUDED.free_shipping_eligible,
               free_shipping_condition = EXCLUDED.free_shipping_condition,
               free_shipping_min_order_usd = EXCLUDED.free_shipping_min_order_usd,
               estimated_delivery_min_days = EXCLUDED.estimated_delivery_min_days,
               estimated_delivery_max_days = EXCLUDED.estimated_delivery_max_days,
               carrier_or_method = EXCLUDED.carrier_or_method,
               is_fast_delivery = EXCLUDED.is_fast_delivery,
               last_verified_at = EXCLUDED.last_verified_at`,
            [
              dp.id,
              opt.destinationCountry,
              opt.shipsToDestination,
              opt.shippingVerified,
              opt.shippingCost,
              opt.shippingCurrency,
              opt.freeShippingEligible,
              opt.freeShippingCondition,
              opt.freeShippingMinOrderUsd,
              opt.estimatedDeliveryMinDays,
              opt.estimatedDeliveryMaxDays,
              opt.carrierOrMethod,
              opt.isFastDelivery,
              opt.lastVerifiedAt
            ]
          );
        }
      }
    }
  }).catch(() => void 0);
}
async function persistSupplierStateToPostgres(supplier) {
  if (!isPostgresConfigured()) return;
  await pgQuery(
    `UPDATE international_suppliers
     SET is_enabled = $2,
         status = $3,
         status_note = $4,
         endpoint_url = $5,
         last_error = $6,
         updated_at = NOW()
     WHERE external_id = $1`,
    [
      supplier.id,
      supplier.isEnabled,
      supplier.status,
      supplier.statusNote,
      supplier.endpointUrl,
      supplier.lastError
    ]
  ).catch(() => void 0);
}
async function hydrateSweepStoreFromPostgres(store) {
  if (!isPostgresConfigured()) return false;
  await seedInternationalTablesInPostgres().catch(() => void 0);
  const [
    settingsRes,
    dcatRes,
    runsRes,
    jobsRes,
    itemsRes,
    alertsRes,
    historyRes,
    countryCfgRes,
    suppliersRes,
    pubHistoryRes,
    supStatusHistoryRes,
    workerLockRes
  ] = await Promise.all([
    pgQuery(`SELECT * FROM sweep_settings WHERE id = 'default' LIMIT 1`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM discovery_categories ORDER BY sort_order ASC, id ASC`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM discovery_runs ORDER BY started_at DESC LIMIT 60`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM sweep_jobs ORDER BY created_at DESC LIMIT 60`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM sweep_imported_products ORDER BY updated_at DESC`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM sweep_monitor_alerts ORDER BY created_at DESC LIMIT 100`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM sweep_price_history ORDER BY recorded_at DESC LIMIT 300`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM international_country_import_configs ORDER BY country_code ASC`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT external_id, is_enabled, status, status_note, last_error FROM international_suppliers ORDER BY id ASC`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM publication_history ORDER BY created_at DESC LIMIT 200`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM supplier_status_history ORDER BY recorded_at DESC LIMIT 200`).catch(() => ({ rowCount: 0, rows: [] })),
    pgQuery(`SELECT * FROM worker_locks WHERE lock_name = 'autonomous_discovery_worker' LIMIT 1`).catch(() => ({ rowCount: 0, rows: [] }))
  ]);
  let sweepConfig;
  if (settingsRes.rowCount && settingsRes.rows[0]) {
    const s = settingsRes.rows[0];
    const existing = store.getSweepConfig();
    sweepConfig = {
      ...existing,
      defaultMarkupPercent: Number(s.default_markup_percent ?? existing.defaultMarkupPercent),
      roundingMode: String(s.rounding_mode || existing.roundingMode),
      categoryMarkupOverrides: s.category_markup_overrides_json ?? existing.categoryMarkupOverrides,
      publishingMode: String(s.publishing_mode || existing.publishingMode),
      autoPublishRequireFreeRwanda: s.auto_publish_require_free_rwanda !== void 0 ? Boolean(s.auto_publish_require_free_rwanda) : existing.autoPublishRequireFreeRwanda,
      monitorIntervalMinutes: Number(s.monitor_interval_minutes ?? existing.monitorIntervalMinutes),
      maxRequestsPerMinute: Number(s.max_requests_per_minute ?? existing.maxRequestsPerMinute),
      engineStatus: s.engine_status ? String(s.engine_status) : existing.engineStatus,
      discoveryIntervalMinutes: Number(s.discovery_interval_minutes ?? existing.discoveryIntervalMinutes),
      productsPerRun: Number(s.products_per_run ?? existing.productsPerRun),
      productsPerCategory: Number(s.products_per_category ?? existing.productsPerCategory),
      dailyApiRequestLimit: Number(s.daily_api_request_limit ?? existing.dailyApiRequestLimit),
      dailyApiRequestsUsed: Number(s.daily_api_requests_used ?? existing.dailyApiRequestsUsed),
      dailyQuotaResetAt: s.daily_quota_reset_at ? optIso(s.daily_quota_reset_at) : existing.dailyQuotaResetAt,
      minQualityScore: Number(s.min_quality_score ?? existing.minQualityScore),
      maxImportedProducts: Number(s.max_imported_products ?? existing.maxImportedProducts),
      enableDuplicateDetection: s.enable_duplicate_detection !== void 0 ? Boolean(s.enable_duplicate_detection) : existing.enableDuplicateDetection,
      maxRetryAttempts: Number(s.max_retry_attempts ?? existing.maxRetryAttempts),
      retryBackoffMinutes: Number(s.retry_backoff_minutes ?? existing.retryBackoffMinutes),
      destinationCountry: s.destination_country ? String(s.destination_country) : "RW",
      minSupplierPriceUsd: s.min_supplier_price_usd !== null && s.min_supplier_price_usd !== void 0 ? Number(s.min_supplier_price_usd) : null,
      maxSupplierPriceUsd: s.max_supplier_price_usd !== null && s.max_supplier_price_usd !== void 0 ? Number(s.max_supplier_price_usd) : null,
      minSellerRating: s.min_seller_rating !== null && s.min_seller_rating !== void 0 ? Number(s.min_seller_rating) : null,
      minReviewCount: s.min_review_count !== null && s.min_review_count !== void 0 ? Number(s.min_review_count) : null,
      maxDeliveryDays: s.max_delivery_days !== null && s.max_delivery_days !== void 0 ? Number(s.max_delivery_days) : null,
      lastDiscoveryAt: optIso(s.last_discovery_at),
      nextDiscoveryAt: optIso(s.next_discovery_at),
      lastDiscoveryError: s.last_discovery_error ? String(s.last_discovery_error) : null,
      apiQuotaRemaining: s.api_quota_remaining !== null && s.api_quota_remaining !== void 0 ? Number(s.api_quota_remaining) : null,
      apiQuotaResetAt: optIso(s.api_quota_reset_at),
      schedulerHeartbeatAt: optIso(s.scheduler_heartbeat_at),
      updatedBy: s.updated_by ? String(s.updated_by) : existing.updatedBy,
      updatedAt: s.updated_at ? iso2(s.updated_at) : existing.updatedAt
    };
  }
  const discoveryCategories = dcatRes.rowCount && dcatRes.rows.length > 0 ? dcatRes.rows.map((r) => ({
    id: String(r.external_id),
    slug: String(r.slug),
    name: String(r.name),
    aliexpressCategoryId: String(r.aliexpress_category_id),
    markethubCategorySlug: String(r.markethub_category_slug),
    keywords: String(r.keywords ?? ""),
    isEnabled: Boolean(r.is_enabled),
    sortOrder: Number(r.sort_order ?? 0),
    lastDiscoveredAt: optIso(r.last_discovered_at),
    lastItemCount: Number(r.last_item_count ?? 0),
    lastFreeRwandaCount: Number(r.last_free_rwanda_count ?? 0)
  })) : void 0;
  const discoveryRuns = runsRes.rowCount && runsRes.rows.length > 0 ? runsRes.rows.map((r) => ({
    id: String(r.external_id),
    workerId: String(r.worker_id),
    triggerSource: String(r.trigger_source),
    idempotencyKey: String(r.idempotency_key),
    status: String(r.status),
    lockExpiresAt: iso2(r.lock_expires_at),
    categoriesTotal: Number(r.categories_total ?? 0),
    categoriesCompleted: Number(r.categories_completed ?? 0),
    discoveredCount: Number(r.discovered_count ?? 0),
    freeRwandaCount: Number(r.free_rwanda_count ?? 0),
    rejectedShippingCount: Number(r.rejected_shipping_count ?? 0),
    importedCount: Number(r.imported_count ?? 0),
    publishedCount: Number(r.published_count ?? 0),
    updatedCount: Number(r.updated_count ?? 0),
    unavailableCount: Number(r.unavailable_count ?? 0),
    exceptionCount: Number(r.exception_count ?? 0),
    duplicateCount: Number(r.duplicate_count ?? 0),
    failedCount: Number(r.failed_count ?? 0),
    errorMessage: r.error_message ? String(r.error_message) : null,
    logs: Array.isArray(r.logs_json) ? r.logs_json : [],
    startedAt: iso2(r.started_at),
    finishedAt: optIso(r.finished_at)
  })) : void 0;
  const sweepJobs = jobsRes.rowCount && jobsRes.rows.length > 0 ? jobsRes.rows.map((r) => ({
    id: String(r.external_id),
    sourceUrl: String(r.source_url),
    sourcePlatform: String(r.source_platform),
    sourceType: String(r.source_type),
    status: String(r.status),
    connectorKey: String(r.connector_key ?? ""),
    publishMode: String(r.publish_mode || "AUTO_PUBLISH"),
    targetCountry: String(r.target_country || "RW"),
    markupPercent: Number(r.markup_percent ?? 15),
    itemsFound: Number(r.items_found ?? 0),
    itemsImported: Number(r.items_imported ?? 0),
    duplicatesDetected: Number(r.duplicates_detected ?? 0),
    freeRwandaCount: Number(r.free_rwanda_count ?? 0),
    paidShippingCount: Number(r.paid_shipping_count ?? 0),
    failedCount: Number(r.failed_count ?? 0),
    errorMessage: r.error_message ? String(r.error_message) : null,
    logs: Array.isArray(r.logs_json) ? r.logs_json : [],
    actorEmail: String(r.actor_email ?? "system"),
    createdAt: iso2(r.created_at),
    finishedAt: optIso(r.finished_at)
  })) : void 0;
  const sweepItems = itemsRes.rows.map(
    (r) => mapPgSweepItemRow(r)
  );
  const sweepAlerts = alertsRes.rows.map((r) => ({
    id: String(r.external_id),
    importedProductId: String(r.imported_product_id),
    productTitle: String(r.product_title),
    alertType: String(r.alert_type),
    previousValue: String(r.previous_value ?? ""),
    nextValue: String(r.next_value ?? ""),
    message: String(r.message ?? ""),
    resolved: Boolean(r.resolved),
    createdAt: iso2(r.created_at)
  }));
  const sweepHistory = historyRes.rows.map((r) => ({
    id: String(r.external_id),
    importedProductId: String(r.imported_product_id),
    supplierPrice: Number(r.supplier_price),
    displayedPrice: Number(r.displayed_price),
    currencyCode: String(r.currency_code || "USD"),
    rwandaShippingStatus: String(r.rwanda_shipping_status),
    shippingCost: r.shipping_cost !== null && r.shipping_cost !== void 0 ? Number(r.shipping_cost) : null,
    availability: String(r.availability || "in_stock"),
    note: String(r.note ?? ""),
    recordedAt: iso2(r.recorded_at)
  }));
  const countryConfigs = countryCfgRes.rowCount && countryCfgRes.rows.length > 0 ? countryCfgRes.rows.map((r) => ({
    countryCode: String(r.country_code),
    countryName: String(r.country_name),
    defaultCurrency: String(r.default_currency),
    isEnabled: Boolean(r.is_enabled),
    importDutyPercent: Number(r.import_duty_percent ?? 25),
    vatPercent: Number(r.vat_percent ?? 18),
    otherFeesUsd: Number(r.other_fees_usd ?? 12),
    otherFeesLabel: String(r.other_fees_label ?? ""),
    deMinimisThresholdUsd: Number(r.de_minimis_threshold_usd ?? 0),
    taxAuthorityLabel: String(r.tax_authority_label ?? ""),
    customsNotes: String(r.customs_notes ?? ""),
    updatedAt: iso2(r.updated_at)
  })) : void 0;
  const suppliersSnapshot = suppliersRes.rowCount && suppliersRes.rows.length > 0 ? suppliersRes.rows.map((r) => ({
    externalId: String(r.external_id),
    isEnabled: Boolean(r.is_enabled),
    status: r.status ? String(r.status) : void 0,
    statusNote: r.status_note !== void 0 ? String(r.status_note) : void 0,
    lastError: r.last_error !== void 0 ? r.last_error ? String(r.last_error) : null : void 0
  })) : void 0;
  const publicationHistory = pubHistoryRes.rowCount && pubHistoryRes.rows.length > 0 ? pubHistoryRes.rows.map((r) => ({
    id: String(r.external_id),
    sweepItemId: String(r.sweep_item_id),
    markethubProductId: r.markethub_product_id ? String(r.markethub_product_id) : null,
    markethubListingId: r.markethub_listing_id ? String(r.markethub_listing_id) : null,
    action: String(r.action),
    reason: r.reason ? String(r.reason) : null,
    actor: String(r.actor ?? "system"),
    createdAt: iso2(r.created_at)
  })) : void 0;
  const supplierStatusHistory = supStatusHistoryRes.rowCount && supStatusHistoryRes.rows.length > 0 ? supStatusHistoryRes.rows.map((r) => ({
    id: String(r.external_id),
    supplierId: String(r.supplier_id),
    sweepItemId: String(r.sweep_item_id),
    previousStatus: r.previous_status ? String(r.previous_status) : null,
    nextStatus: String(r.next_status),
    previousShippingStatus: r.previous_shipping_status ? String(r.previous_shipping_status) : null,
    nextShippingStatus: r.next_shipping_status ? String(r.next_shipping_status) : null,
    note: r.note ? String(r.note) : null,
    recordedAt: iso2(r.recorded_at)
  })) : void 0;
  const workerLockRow = workerLockRes.rowCount && workerLockRes.rows[0] ? workerLockRes.rows[0] : null;
  const workerLockMeta = workerLockRow && workerLockRow.metadata_json && typeof workerLockRow.metadata_json === "object" ? workerLockRow.metadata_json : null;
  const workerLock = workerLockRow ? {
    lockName: String(workerLockRow.lock_name),
    workerId: String(workerLockRow.worker_id),
    acquiredAt: iso2(workerLockRow.acquired_at),
    expiresAt: iso2(workerLockRow.expires_at),
    runId: workerLockMeta?.runId ? String(workerLockMeta.runId) : null
  } : void 0;
  store.hydrateFromPostgresSnapshot({
    suppliers: suppliersSnapshot,
    sweepConfig,
    discoveryCategories,
    discoveryRuns,
    sweepJobs,
    sweepItems,
    sweepAlerts,
    sweepHistory,
    publicationHistory,
    supplierStatusHistory,
    workerLock,
    countryConfigs
  });
  return true;
}
function buildVerifiedShippingMapFromListing(input) {
  const options = {};
  const rwStatus = input.rwandaShippingStatus;
  for (const rawDest of input.destinationCountries) {
    const dest = String(rawDest).toUpperCase();
    if (!["RW", "KE", "UG", "TZ", "BI", "CD"].includes(dest)) continue;
    if (dest === "RW") {
      if (rwStatus === "SHIPPING_UNAVAILABLE") {
        continue;
      }
      const isVerifiedStatus = rwStatus === "FREE_TO_RWANDA" || rwStatus === "PAID_SHIPPING";
      const evalRes = evaluateRwandaShipping({
        destinationCountry: "RW",
        shipsToDestination: true,
        shippingVerified: isVerifiedStatus,
        shippingCost: isVerifiedStatus ? input.shippingCost : null,
        shippingCurrency: input.shippingCurrency,
        freeShippingEligible: rwStatus === "FREE_TO_RWANDA" && input.freeShippingEligible,
        freeShippingCondition: input.freeShippingCondition ?? null,
        freeShippingMinOrderUsd: input.freeShippingMinOrderUsd ?? null,
        freeShippingMinQuantity: input.freeShippingMinQty ?? null,
        supplierPriceUsd: input.supplierPriceUsd,
        carrierOrMethod: input.carrierOrMethod || "International Direct Shipping",
        deliveryRestrictions: input.deliveryRestrictions ?? null,
        estimatedDeliveryMinDays: input.minDays,
        estimatedDeliveryMaxDays: input.maxDays,
        lastVerifiedAt: input.shippingVerifiedAt || input.lastVerifiedAt
      });
      if (evalRes.shippingOption.shipsToDestination) {
        options.RW = evalRes.shippingOption;
      }
    } else if (input.shippingVerifiedAt || rwStatus) {
      const shippingVerified = rwStatus === "FREE_TO_RWANDA" || rwStatus === "PAID_SHIPPING";
      const evalRes = evaluateRwandaShipping({
        destinationCountry: dest,
        shipsToDestination: true,
        shippingVerified,
        shippingCost: shippingVerified ? input.shippingCost : null,
        shippingCurrency: input.shippingCurrency,
        freeShippingEligible: false,
        supplierPriceUsd: input.supplierPriceUsd,
        carrierOrMethod: input.carrierOrMethod || "International Courier",
        estimatedDeliveryMinDays: input.minDays,
        estimatedDeliveryMaxDays: input.maxDays,
        lastVerifiedAt: input.shippingVerifiedAt || input.lastVerifiedAt
      });
      if (evalRes.shippingOption.shipsToDestination) {
        options[dest] = evalRes.shippingOption;
      }
    }
  }
  return options;
}
function resolveSupplierIdFromMarketplace(slugOrId, sellerUrl, affiliateUrl) {
  const clean = slugOrId.toLowerCase();
  if (clean.includes("aliexpress") || /aliexpress\.com|s\.click\.aliexpress\.com/i.test(`${sellerUrl} ${affiliateUrl}`)) {
    return "sup-aliexpress";
  }
  if (clean.includes("demo")) return "sup-demo-intl";
  return "sup-intl-partner";
}
function mapUnifiedListingToInternationalProduct(input) {
  const { sweep, currencies, suppliers } = input;
  if (sweep && (!sweep.isPublished || sweep.importStatus !== "published" || sweep.isDuplicate)) {
    return null;
  }
  if (input.availability === "unavailable" || input.availability === "out_of_stock") {
    return null;
  }
  const hasDestinationShippingRecord = Boolean(
    input.rwandaShippingStatus || input.shippingVerifiedAt || sweep
  );
  if (!hasDestinationShippingRecord) {
    return null;
  }
  const supplierId = sweep?.supplierId ?? resolveSupplierIdFromMarketplace(
    input.marketplaceSlug,
    input.productUrl,
    input.affiliateUrl ?? ""
  );
  const supplierMeta = suppliers.find((s) => s.id === supplierId);
  const supplierName = sweep?.sellerName || input.sellerName || supplierMeta?.name || input.marketplaceName || "International Partner";
  const displayedPrice = Number(input.displayedPrice);
  const displayedCurrency = input.displayedCurrency || "USD";
  const supplierPrice = Number(
    input.supplierPrice ?? sweep?.supplierPrice ?? (input.markupPercent != null && input.markupPercent >= 0 ? Number((displayedPrice / (1 + input.markupPercent / 100)).toFixed(2)) : displayedPrice)
  );
  const supplierCurrency = input.supplierCurrency || sweep?.supplierCurrency || displayedCurrency;
  const markupPercent = Number(
    input.markupPercent ?? sweep?.markupPercent ?? (supplierPrice > 0 && displayedPrice > supplierPrice ? Number(((displayedPrice - supplierPrice) / supplierPrice * 100).toFixed(2)) : 0)
  );
  const markupAmount = Number(
    sweep?.markupAmount ?? Math.max(0, displayedPrice - supplierPrice).toFixed(2)
  );
  const supplierPriceUsd = convertCurrency(supplierPrice, supplierCurrency, "USD", currencies);
  const effectiveRwStatus = input.rwandaShippingStatus ?? sweep?.rwandaShippingStatus ?? "SHIPPING_UNVERIFIED";
  const shippingOptions = buildVerifiedShippingMapFromListing({
    destinationCountries: input.availableCountries.length ? input.availableCountries : ["RW"],
    rwandaShippingStatus: effectiveRwStatus,
    shippingVerifiedAt: input.shippingVerifiedAt ?? sweep?.lastCheckedAt ?? input.lastVerifiedAt,
    freeShippingEligible: Boolean(input.freeShippingEligible && effectiveRwStatus === "FREE_TO_RWANDA"),
    shippingCost: input.shippingCost ?? sweep?.shippingCost ?? null,
    shippingCurrency: input.shippingCurrency || sweep?.shippingCurrency || "USD",
    supplierPriceUsd,
    carrierOrMethod: input.shippingMethod || sweep?.shippingMethod || "International Standard",
    minDays: input.estimatedDeliveryMinDays ?? sweep?.estimatedDeliveryMinDays ?? null,
    maxDays: input.estimatedDeliveryMaxDays ?? sweep?.estimatedDeliveryMaxDays ?? null,
    freeShippingCondition: sweep?.freeShippingCondition ?? null,
    freeShippingMinOrderUsd: sweep?.freeShippingMinOrderUsd ?? null,
    freeShippingMinQty: sweep?.freeShippingMinQuantity ?? null,
    deliveryRestrictions: sweep?.deliveryRestrictions ?? null,
    lastVerifiedAt: input.lastVerifiedAt
  });
  if (Object.keys(shippingOptions).length === 0) {
    return null;
  }
  const images = sweep?.images?.length ? sweep.images : input.productImages.length ? input.productImages : input.listingImageUrl ? [input.listingImageUrl] : [];
  return {
    id: sweep?.publishedProductId || `intl-${input.listingId}`,
    externalProductId: input.externalListingId || sweep?.supplierProductId || input.listingId,
    supplierId,
    supplierName,
    brand: input.productBrand || void 0,
    isDemo: false,
    title: sweep?.title || input.productTitle,
    description: sweep?.description || input.productDescription,
    imageUrl: input.listingImageUrl || sweep?.imageUrl || images[0] || "",
    images,
    categoryId: sweep?.categoryId || input.categoryId,
    categorySlug: sweep?.categorySlug || input.categorySlug,
    categoryName: sweep?.categoryName || input.categoryName,
    originalPrice: displayedPrice,
    originalCurrency: displayedCurrency,
    supplierPrice,
    supplierCurrency,
    markupPercent,
    markupAmount,
    displayedPrice,
    affiliateCommissionRate: input.affiliateCommissionRate ?? sweep?.affiliateCommissionRate ?? null,
    affiliateCommissionAmount: sweep?.affiliateCommissionAmount ?? null,
    fxRateUsed: input.fxRateUsed ?? sweep?.fxRateUsed ?? null,
    fxConvertedAt: input.fxConvertedAt ?? sweep?.fxConvertedAt ?? input.lastVerifiedAt,
    qualityScore: sweep?.qualityScore ?? null,
    estimatedLandedCostUsd: sweep?.estimatedLandedCostUsd ?? null,
    rwandaShippingStatus: effectiveRwStatus,
    sellerName: input.sellerName || supplierName,
    sellerRating: input.sellerRating ?? sweep?.sellerRating ?? null,
    sku: sweep?.sku ?? input.modelNumber ?? null,
    gtin: sweep?.gtin ?? input.gtin ?? null,
    variants: sweep?.variants ?? (input.variants ?? []).map((v) => ({
      sku: v.sku,
      color: v.color,
      size: v.size,
      stockQuantity: v.stockQuantity,
      imageUrl: v.imageUrl,
      supplierPrice: v.price
    })),
    availableSizes: sweep?.availableSizes ?? [],
    availableColors: sweep?.availableColors ?? [],
    stockQuantity: input.stockQuantity,
    isSweepImported: true,
    isPublished: true,
    markethubProductId: input.productId,
    markethubListingId: input.listingId,
    sweepItemId: sweep?.id ?? null,
    productUrl: input.productUrl,
    affiliateUrl: input.affiliateUrl || sweep?.affiliateUrl || input.productUrl,
    availability: input.availability,
    rating: input.sellerRating ?? sweep?.sellerRating ?? null,
    orderVolume: input.reviewCount ?? sweep?.reviewCount ?? null,
    lastVerifiedAt: input.lastVerifiedAt,
    shippingOptions
  };
}
function deduplicateInternationalProducts(items) {
  const seenIds = /* @__PURE__ */ new Set();
  const seenListingIds = /* @__PURE__ */ new Set();
  const seenSupplierKeys = /* @__PURE__ */ new Set();
  const seenCanonicalUrls = /* @__PURE__ */ new Set();
  const result = [];
  for (const item of items) {
    const idKey = item.id.toLowerCase();
    const lstKey = item.markethubListingId?.toLowerCase();
    const supKey = item.supplierId && item.externalProductId ? `${item.supplierId.toLowerCase()}:${item.externalProductId.toLowerCase()}` : null;
    const urlKey = item.productUrl ? item.isDemo ? `${canonicalizeProductUrl(item.productUrl)}#${idKey}` : canonicalizeProductUrl(item.productUrl) : "";
    if (seenIds.has(idKey)) continue;
    if (lstKey && seenListingIds.has(lstKey)) continue;
    if (supKey && seenSupplierKeys.has(supKey)) continue;
    if (urlKey && seenCanonicalUrls.has(urlKey)) continue;
    seenIds.add(idKey);
    if (lstKey) seenListingIds.add(lstKey);
    if (supKey) seenSupplierKeys.add(supKey);
    if (urlKey) seenCanonicalUrls.add(urlKey);
    result.push(item);
  }
  return result;
}
async function listUnifiedInternationalProducts(input) {
  const { store, currencies } = input;
  const suppliers = store.getSuppliers();
  const unifiedItems = [];
  if (isPostgresConfigured()) {
    const unifiedRes = await pgQuery(
      `SELECT
         COALESCE(l.external_id, l.id::text) AS listing_ext_id,
         COALESCE(p.external_id, p.id::text) AS product_ext_id,
         COALESCE(m.slug, 'intl-partner-feed') AS marketplace_slug,
         COALESCE(m.name, l.seller_name) AS marketplace_name,
         l.external_listing_id,
         l.seller_name,
         l.seller_rating::float8 AS seller_rating,
         l.review_count,
         p.brand AS product_brand,
         COALESCE(NULLIF(l.raw_title, ''), p.name) AS product_title,
         p.description AS product_description,
         COALESCE((
           SELECT json_agg(pi.image_url ORDER BY pi.is_primary DESC, pi.sort_order ASC)
           FROM product_images pi WHERE pi.product_id = p.id
         ), '[]'::json) AS product_images,
         l.image_url AS listing_image_url,
         COALESCE(c.external_id, c.id::text) AS category_ext_id,
         c.slug AS category_slug,
         c.name AS category_name,
         l.current_price::float8 AS displayed_price,
         l.currency_code AS displayed_currency,
         l.supplier_price::float8 AS supplier_price,
         l.supplier_currency,
         l.markup_percent::float8 AS markup_percent,
         l.affiliate_commission_rate::float8 AS affiliate_commission_rate,
         l.fx_rate_used::float8 AS fx_rate_used,
         l.fx_converted_at,
         l.product_url,
         l.affiliate_url,
         l.gtin,
         l.model_number,
         COALESCE(l.variants_json, '[]'::jsonb) AS variants_json,
         l.availability,
         l.stock_quantity,
         l.available_countries,
         COALESCE(l.free_shipping_eligible, FALSE) AS free_shipping_eligible,
         l.rwanda_shipping_status,
         l.shipping_cost::float8 AS shipping_cost,
         l.shipping_currency,
         l.shipping_verified_at,
         l.estimated_delivery_min_days,
         l.estimated_delivery_max_days,
         COALESCE(l.last_verified_at, l.last_scanned_at, l.updated_at) AS last_verified_at,
         sw.external_id AS sw_external_id,
         sw.sweep_job_id AS sw_sweep_job_id,
         sw.discovery_run_id AS sw_discovery_run_id,
         sw.discovery_category_slug AS sw_discovery_category_slug,
         sw.supplier_id AS sw_supplier_id,
         sw.supplier_platform AS sw_supplier_platform,
         sw.supplier_product_id AS sw_supplier_product_id,
         sw.sku AS sw_sku,
         sw.gtin AS sw_gtin,
         sw.canonical_url AS sw_canonical_url,
         sw.title AS sw_title,
         sw.description AS sw_description,
         sw.image_url AS sw_image_url,
         sw.images_json AS sw_images_json,
         sw.category_id AS sw_category_id,
         sw.category_slug AS sw_category_slug,
         sw.category_name AS sw_category_name,
         sw.variants_json AS sw_variants_json,
         sw.available_sizes_json AS sw_available_sizes_json,
         sw.available_colors_json AS sw_available_colors_json,
         sw.supplier_price::float8 AS sw_supplier_price,
         sw.supplier_currency AS sw_supplier_currency,
         sw.markup_percent::float8 AS sw_markup_percent,
         sw.markup_amount::float8 AS sw_markup_amount,
         sw.displayed_price::float8 AS sw_displayed_price,
         sw.displayed_currency AS sw_displayed_currency,
         sw.rounding_rule AS sw_rounding_rule,
         sw.seller_name AS sw_seller_name,
         sw.seller_rating::float8 AS sw_seller_rating,
         sw.review_count AS sw_review_count,
         sw.source_url AS sw_source_url,
         sw.affiliate_url AS sw_affiliate_url,
         sw.availability AS sw_availability,
         sw.stock_quantity AS sw_stock_quantity,
         sw.rwanda_shipping_status AS sw_rwanda_shipping_status,
         sw.shipping_cost::float8 AS sw_shipping_cost,
         sw.shipping_currency AS sw_shipping_currency,
         sw.shipping_destination AS sw_shipping_destination,
         sw.free_shipping_eligible AS sw_free_shipping_eligible,
         sw.free_shipping_condition AS sw_free_shipping_condition,
         sw.free_shipping_min_order_usd::float8 AS sw_free_shipping_min_order_usd,
         sw.free_shipping_min_qty AS sw_free_shipping_min_qty,
         sw.shipping_method AS sw_shipping_method,
         sw.delivery_restrictions AS sw_delivery_restrictions,
         sw.estimated_delivery_min_days AS sw_estimated_delivery_min_days,
         sw.estimated_delivery_max_days AS sw_estimated_delivery_max_days,
         sw.shipping_evidence_json AS sw_shipping_evidence_json,
         sw.import_status AS sw_import_status,
         sw.is_published AS sw_is_published,
         sw.is_duplicate AS sw_is_duplicate,
         sw.duplicate_of_id AS sw_duplicate_of_id,
         sw.validation_errors_json AS sw_validation_errors_json,
         sw.failure_reason AS sw_failure_reason,
         sw.rejection_reason AS sw_rejection_reason,
         sw.exception_reason AS sw_exception_reason,
         sw.candidate_match_product_id AS sw_candidate_match_product_id,
         sw.match_confidence::float8 AS sw_match_confidence,
         sw.classification_confidence::float8 AS sw_classification_confidence,
         sw.markethub_product_id AS sw_markethub_product_id,
         sw.markethub_listing_id AS sw_markethub_listing_id,
         sw.workflow_stage AS sw_workflow_stage,
         sw.quality_score::float8 AS sw_quality_score,
         sw.affiliate_commission_rate::float8 AS sw_affiliate_commission_rate,
         sw.affiliate_commission_amount::float8 AS sw_affiliate_commission_amount,
         sw.fx_rate_used::float8 AS sw_fx_rate_used,
         sw.fx_converted_at AS sw_fx_converted_at,
         sw.estimated_landed_cost_usd::float8 AS sw_estimated_landed_cost_usd,
         sw.retry_count AS sw_retry_count,
         sw.last_checked_at AS sw_last_checked_at,
         sw.published_product_id AS sw_published_product_id,
         sw.created_at AS sw_created_at,
         sw.updated_at AS sw_updated_at
       FROM product_listings l
       JOIN products p ON p.id = l.product_id
       JOIN product_categories c ON c.id = p.category_id
       LEFT JOIN marketplaces m ON m.id = l.marketplace_id
       LEFT JOIN sweep_imported_products sw
         ON sw.markethub_listing_id = COALESCE(l.external_id, l.id::text)
         OR (sw.published_product_id IS NOT NULL AND COALESCE(l.external_id, l.id::text) = ('lst-sweep-' || sw.external_id))
       WHERE l.listing_type = 'international_import'
         AND l.is_approved = TRUE
         AND l.deleted_at IS NULL
         AND p.is_approved = TRUE
         AND p.deleted_at IS NULL
         AND l.availability IN ('in_stock', 'low_stock')
       ORDER BY COALESCE(l.last_verified_at, l.updated_at, l.created_at) DESC`
    );
    for (const r of unifiedRes.rows) {
      const sweep = r.sw_external_id ? mapPgSweepItemRow({
        external_id: r.sw_external_id,
        sweep_job_id: r.sw_sweep_job_id,
        discovery_run_id: r.sw_discovery_run_id,
        discovery_category_slug: r.sw_discovery_category_slug,
        supplier_id: r.sw_supplier_id,
        supplier_platform: r.sw_supplier_platform,
        supplier_product_id: r.sw_supplier_product_id,
        sku: r.sw_sku,
        gtin: r.sw_gtin,
        canonical_url: r.sw_canonical_url,
        title: r.sw_title,
        description: r.sw_description,
        image_url: r.sw_image_url,
        images_json: r.sw_images_json,
        category_id: r.sw_category_id,
        category_slug: r.sw_category_slug,
        category_name: r.sw_category_name,
        variants_json: r.sw_variants_json,
        available_sizes_json: r.sw_available_sizes_json,
        available_colors_json: r.sw_available_colors_json,
        supplier_price: r.sw_supplier_price,
        supplier_currency: r.sw_supplier_currency,
        markup_percent: r.sw_markup_percent,
        markup_amount: r.sw_markup_amount,
        displayed_price: r.sw_displayed_price,
        displayed_currency: r.sw_displayed_currency,
        rounding_rule: r.sw_rounding_rule,
        seller_name: r.sw_seller_name,
        seller_rating: r.sw_seller_rating,
        review_count: r.sw_review_count,
        source_url: r.sw_source_url,
        affiliate_url: r.sw_affiliate_url,
        availability: r.sw_availability,
        stock_quantity: r.sw_stock_quantity,
        rwanda_shipping_status: r.sw_rwanda_shipping_status,
        shipping_cost: r.sw_shipping_cost,
        shipping_currency: r.sw_shipping_currency,
        shipping_destination: r.sw_shipping_destination,
        free_shipping_eligible: r.sw_free_shipping_eligible,
        free_shipping_condition: r.sw_free_shipping_condition,
        free_shipping_min_order_usd: r.sw_free_shipping_min_order_usd,
        free_shipping_min_qty: r.sw_free_shipping_min_qty,
        shipping_method: r.sw_shipping_method,
        delivery_restrictions: r.sw_delivery_restrictions,
        estimated_delivery_min_days: r.sw_estimated_delivery_min_days,
        estimated_delivery_max_days: r.sw_estimated_delivery_max_days,
        shipping_evidence_json: r.sw_shipping_evidence_json,
        import_status: r.sw_import_status,
        is_published: r.sw_is_published,
        is_duplicate: r.sw_is_duplicate,
        duplicate_of_id: r.sw_duplicate_of_id,
        validation_errors_json: r.sw_validation_errors_json,
        failure_reason: r.sw_failure_reason,
        rejection_reason: r.sw_rejection_reason,
        exception_reason: r.sw_exception_reason,
        candidate_match_product_id: r.sw_candidate_match_product_id,
        match_confidence: r.sw_match_confidence,
        classification_confidence: r.sw_classification_confidence,
        markethub_product_id: r.sw_markethub_product_id,
        markethub_listing_id: r.sw_markethub_listing_id,
        workflow_stage: r.sw_workflow_stage,
        quality_score: r.sw_quality_score,
        affiliate_commission_rate: r.sw_affiliate_commission_rate,
        affiliate_commission_amount: r.sw_affiliate_commission_amount,
        fx_rate_used: r.sw_fx_rate_used,
        fx_converted_at: r.sw_fx_converted_at,
        estimated_landed_cost_usd: r.sw_estimated_landed_cost_usd,
        retry_count: r.sw_retry_count,
        last_checked_at: r.sw_last_checked_at,
        published_product_id: r.sw_published_product_id,
        created_at: r.sw_created_at,
        updated_at: r.sw_updated_at
      }) : null;
      const mapped = mapUnifiedListingToInternationalProduct({
        listingId: String(r.listing_ext_id),
        productId: String(r.product_ext_id),
        marketplaceSlug: String(r.marketplace_slug),
        marketplaceName: String(r.marketplace_name),
        externalListingId: r.external_listing_id ? String(r.external_listing_id) : null,
        sellerName: String(r.seller_name),
        sellerRating: r.seller_rating !== null && r.seller_rating !== void 0 ? Number(r.seller_rating) : null,
        reviewCount: r.review_count !== null && r.review_count !== void 0 ? Number(r.review_count) : null,
        productBrand: r.product_brand ? String(r.product_brand) : void 0,
        productTitle: String(r.product_title),
        productDescription: String(r.product_description ?? ""),
        productImages: Array.isArray(r.product_images) ? r.product_images : [],
        listingImageUrl: r.listing_image_url ? String(r.listing_image_url) : null,
        categoryId: String(r.category_ext_id),
        categorySlug: String(r.category_slug),
        categoryName: String(r.category_name),
        displayedPrice: Number(r.displayed_price),
        displayedCurrency: String(r.displayed_currency || "USD"),
        supplierPrice: r.supplier_price !== null && r.supplier_price !== void 0 ? Number(r.supplier_price) : null,
        supplierCurrency: r.supplier_currency ? String(r.supplier_currency) : null,
        markupPercent: r.markup_percent !== null && r.markup_percent !== void 0 ? Number(r.markup_percent) : null,
        affiliateCommissionRate: r.affiliate_commission_rate !== null && r.affiliate_commission_rate !== void 0 ? Number(r.affiliate_commission_rate) : null,
        fxRateUsed: r.fx_rate_used !== null && r.fx_rate_used !== void 0 ? Number(r.fx_rate_used) : null,
        fxConvertedAt: optIso(r.fx_converted_at),
        productUrl: String(r.product_url),
        affiliateUrl: r.affiliate_url ? String(r.affiliate_url) : null,
        gtin: r.gtin ? String(r.gtin) : null,
        modelNumber: r.model_number ? String(r.model_number) : null,
        variants: Array.isArray(r.variants_json) ? r.variants_json : [],
        availability: String(r.availability),
        stockQuantity: r.stock_quantity !== null && r.stock_quantity !== void 0 ? Number(r.stock_quantity) : null,
        availableCountries: Array.isArray(r.available_countries) ? r.available_countries : ["RW"],
        freeShippingEligible: Boolean(r.free_shipping_eligible),
        rwandaShippingStatus: r.rwanda_shipping_status ? String(r.rwanda_shipping_status) : null,
        shippingCost: r.shipping_cost !== null && r.shipping_cost !== void 0 ? Number(r.shipping_cost) : null,
        shippingCurrency: r.shipping_currency ? String(r.shipping_currency) : null,
        shippingVerifiedAt: optIso(r.shipping_verified_at),
        estimatedDeliveryMinDays: r.estimated_delivery_min_days !== null && r.estimated_delivery_min_days !== void 0 ? Number(r.estimated_delivery_min_days) : null,
        estimatedDeliveryMaxDays: r.estimated_delivery_max_days !== null && r.estimated_delivery_max_days !== void 0 ? Number(r.estimated_delivery_max_days) : null,
        shippingMethod: sweep?.shippingMethod,
        lastVerifiedAt: iso2(r.last_verified_at),
        sweep,
        currencies,
        suppliers
      });
      if (mapped) unifiedItems.push(mapped);
    }
    const intlPgRes = await pgQuery(
      `SELECT ip.*, s.name AS supplier_name, s.is_enabled AS supplier_is_enabled, s.status AS supplier_status,
              c.slug AS category_slug, c.name AS category_name
       FROM international_products ip
       JOIN international_suppliers s ON s.external_id = ip.supplier_external_id
       JOIN international_categories c ON c.external_id = ip.category_external_id
       WHERE ip.availability IN ('in_stock', 'low_stock')
       ORDER BY ip.last_verified_at DESC`
    ).catch(() => ({ rowCount: 0, rows: [] }));
    if (intlPgRes.rows.length > 0) {
      const extIds = intlPgRes.rows.map((r) => String(r.external_id));
      const shipRes = await pgQuery(
        `SELECT * FROM international_product_shipping
         WHERE product_external_id = ANY($1::text[]) AND ships_to_destination = TRUE`,
        [extIds]
      ).catch(() => ({ rowCount: 0, rows: [] }));
      const shipMap = /* @__PURE__ */ new Map();
      for (const sr of shipRes.rows) {
        const pid = String(sr.product_external_id);
        const dest = String(sr.destination_country);
        const map = shipMap.get(pid) ?? {};
        map[dest] = {
          destinationCountry: dest,
          shipsToDestination: Boolean(sr.ships_to_destination),
          shippingVerified: Boolean(sr.shipping_verified),
          shippingCost: sr.shipping_cost !== null && sr.shipping_cost !== void 0 ? Number(sr.shipping_cost) : null,
          shippingCurrency: String(sr.shipping_currency || "USD"),
          freeShippingEligible: Boolean(sr.shipping_verified && sr.free_shipping_eligible && Number(sr.shipping_cost ?? 0) === 0),
          freeShippingCondition: sr.free_shipping_condition ? String(sr.free_shipping_condition) : null,
          freeShippingMinOrderUsd: sr.free_shipping_min_order_usd !== null && sr.free_shipping_min_order_usd !== void 0 ? Number(sr.free_shipping_min_order_usd) : null,
          estimatedDeliveryMinDays: sr.estimated_delivery_min_days !== null && sr.estimated_delivery_min_days !== void 0 ? Number(sr.estimated_delivery_min_days) : null,
          estimatedDeliveryMaxDays: sr.estimated_delivery_max_days !== null && sr.estimated_delivery_max_days !== void 0 ? Number(sr.estimated_delivery_max_days) : null,
          carrierOrMethod: String(sr.carrier_or_method ?? ""),
          isFastDelivery: Boolean(sr.is_fast_delivery),
          lastVerifiedAt: iso2(sr.last_verified_at)
        };
        shipMap.set(pid, map);
      }
      for (const r of intlPgRes.rows) {
        if (r.is_published === false) continue;
        if (r.import_status && String(r.import_status) !== "published") continue;
        if (Boolean(r.is_demo) && (r.supplier_is_enabled === false || String(r.supplier_status) === "paused")) continue;
        const extId = String(r.external_id);
        const shippingOptions = shipMap.get(extId) ?? {};
        if (Object.keys(shippingOptions).length === 0) continue;
        const displayedPrice = Number(r.displayed_price ?? r.original_price);
        const supplierPrice = r.supplier_price !== null && r.supplier_price !== void 0 ? Number(r.supplier_price) : Number((displayedPrice / 1.15).toFixed(2));
        unifiedItems.push({
          id: extId,
          externalProductId: String(r.external_product_id),
          supplierId: String(r.supplier_external_id),
          supplierName: String(r.supplier_name),
          isDemo: Boolean(r.is_demo),
          title: String(r.title),
          description: String(r.description ?? ""),
          imageUrl: String(r.image_url ?? ""),
          categoryId: String(r.category_external_id),
          categorySlug: String(r.category_slug),
          categoryName: String(r.category_name),
          originalPrice: displayedPrice,
          originalCurrency: String(r.original_currency || "USD"),
          supplierPrice,
          supplierCurrency: String(r.supplier_currency || r.original_currency || "USD"),
          markupPercent: r.markup_percent !== null && r.markup_percent !== void 0 ? Number(r.markup_percent) : 15,
          markupAmount: r.markup_amount !== null && r.markup_amount !== void 0 ? Number(r.markup_amount) : Number(Math.max(0, displayedPrice - supplierPrice).toFixed(2)),
          displayedPrice,
          rwandaShippingStatus: r.rwanda_shipping_status ? String(r.rwanda_shipping_status) : void 0,
          sellerName: r.seller_name ? String(r.seller_name) : null,
          sellerRating: r.seller_rating !== null && r.seller_rating !== void 0 ? Number(r.seller_rating) : null,
          sku: r.sku ? String(r.sku) : null,
          gtin: r.gtin ? String(r.gtin) : null,
          variants: Array.isArray(r.variants_json) ? r.variants_json : void 0,
          stockQuantity: r.stock_quantity !== null && r.stock_quantity !== void 0 ? Number(r.stock_quantity) : null,
          isSweepImported: false,
          isPublished: true,
          productUrl: String(r.product_url),
          affiliateUrl: String(r.affiliate_url),
          availability: String(r.availability),
          rating: r.rating !== null && r.rating !== void 0 ? Number(r.rating) : null,
          orderVolume: r.order_volume !== null && r.order_volume !== void 0 ? Number(r.order_volume) : null,
          lastVerifiedAt: iso2(r.last_verified_at),
          shippingOptions
        });
      }
    }
  } else {
    const { db } = resolveActiveDevDb(input.explicitDevDb);
    if (db) {
      const productsById = new Map(db.products.map((p) => [p.id, p]));
      const categoriesById = new Map(db.categories.map((c) => [c.id, c]));
      const sweepItems = store.getSweepItems();
      const sweepByListingId = /* @__PURE__ */ new Map();
      for (const sw of sweepItems) {
        if (sw.markethubListingId) sweepByListingId.set(sw.markethubListingId, sw);
        sweepByListingId.set(`lst-sweep-${sw.id}`, sw);
      }
      for (const l of db.listings) {
        if (l.listingType !== "international_import" || !l.isApproved) continue;
        if (l.availability === "unavailable" || l.availability === "out_of_stock") continue;
        const prod = productsById.get(l.productId);
        if (!prod || !prod.isApproved) continue;
        const cat = categoriesById.get(prod.categoryId);
        const sweep = sweepByListingId.get(l.id) ?? null;
        const mapped = mapUnifiedListingToInternationalProduct({
          listingId: l.id,
          productId: prod.id,
          marketplaceSlug: l.marketplaceId,
          marketplaceName: l.sellerName,
          externalListingId: l.externalListingId ?? null,
          sellerName: l.sellerName,
          sellerRating: l.sellerRating ?? null,
          reviewCount: l.reviewCount ?? null,
          productBrand: prod.brand,
          productTitle: l.rawTitle || prod.name,
          productDescription: prod.description,
          productImages: prod.images,
          listingImageUrl: l.imageUrl ?? null,
          categoryId: cat?.id ?? prod.categoryId,
          categorySlug: cat?.slug ?? "electronics",
          categoryName: cat?.name ?? "International Imports",
          displayedPrice: l.currentPrice,
          displayedCurrency: l.currencyCode,
          supplierPrice: l.supplierPrice ?? l.originalPrice ?? null,
          supplierCurrency: l.supplierCurrency ?? l.currencyCode,
          markupPercent: l.markupPercent ?? null,
          affiliateCommissionRate: l.affiliateCommissionRate ?? null,
          fxRateUsed: l.fxRateUsed ?? null,
          fxConvertedAt: l.fxConvertedAt ?? null,
          productUrl: l.productUrl,
          affiliateUrl: l.affiliateUrl ?? null,
          gtin: l.gtin ?? null,
          modelNumber: l.modelNumber ?? null,
          variants: l.variants,
          availability: l.availability,
          stockQuantity: l.stockQuantity,
          availableCountries: l.availableCountries,
          freeShippingEligible: Boolean(l.freeShippingEligible),
          rwandaShippingStatus: l.rwandaShippingStatus ?? null,
          shippingCost: l.shippingCost ?? null,
          shippingCurrency: l.shippingCurrency ?? "USD",
          shippingVerifiedAt: l.shippingVerifiedAt ?? null,
          estimatedDeliveryMinDays: l.estimatedDeliveryMinDays ?? null,
          estimatedDeliveryMaxDays: l.estimatedDeliveryMaxDays ?? null,
          shippingMethod: sweep?.shippingMethod,
          lastVerifiedAt: l.lastVerifiedAt || l.lastScannedAt,
          sweep,
          currencies,
          suppliers
        });
        if (mapped) unifiedItems.push(mapped);
      }
    }
  }
  const demoSup = suppliers.find((s) => s.id === "sup-demo-intl");
  const demoEnabled = demoSup ? demoSup.isEnabled && demoSup.status !== "paused" : true;
  const legacyAndDemoItems = store.getProducts().filter(
    (p) => !p.isSweepImported && p.isPublished !== false && p.availability !== "unavailable" && p.availability !== "out_of_stock" && (!p.isDemo || demoEnabled)
  );
  return deduplicateInternationalProducts([...unifiedItems, ...legacyAndDemoItems]);
}
async function getUnifiedInternationalProductById(input) {
  const clean = input.id.trim();
  const all = await listUnifiedInternationalProducts(input);
  return all.find(
    (p) => p.id === clean || p.markethubProductId === clean || p.markethubListingId === clean || p.externalProductId === clean
  );
}
async function listUnifiedInternationalCategories(store, explicitDevDb) {
  const baseIntl = store.getCategories().filter((c) => c.isActive);
  const canonical = await listCanonicalCategories(explicitDevDb);
  const existingSlugs = new Set(baseIntl.map((c) => c.slug.toLowerCase()));
  const merged = [...baseIntl];
  for (const cat of canonical) {
    if (existingSlugs.has(cat.slug.toLowerCase())) continue;
    existingSlugs.add(cat.slug.toLowerCase());
    merged.push({
      id: cat.id,
      slug: cat.slug,
      name: cat.name,
      aliexpressCategoryId: null,
      isActive: true,
      displayOrder: merged.length + 1
    });
  }
  return merged;
}
function listUnifiedSuppliers(store, unifiedProducts) {
  const countsBySupplier = /* @__PURE__ */ new Map();
  for (const p of unifiedProducts) {
    countsBySupplier.set(p.supplierId, (countsBySupplier.get(p.supplierId) ?? 0) + 1);
  }
  return store.getSuppliers().map((sup) => {
    const count = countsBySupplier.get(sup.id) ?? 0;
    return {
      ...sup,
      productCount: count,
      isEnabled: sup.isEnabled || count > 0 && sup.status !== "paused"
    };
  });
}
var init_catalog_source = __esm({
  "server/imports/catalog-source.ts"() {
    init_pool();
    init_domain();
    init_shipping_verifier();
    init_store();
    init_unified_publisher();
  }
});

// scanner/worker.ts
init_pool();
init_catalog_source();
init_store();
import "dotenv/config";
import fs4 from "node:fs";
import os from "node:os";
import path5 from "node:path";
import { fileURLToPath as fileURLToPath2 } from "node:url";

// server/imports/sweep-service.ts
init_pool();
init_domain();
init_aliexpress_adapter();

// server/imports/categorizer.ts
init_domain();
import { GoogleGenAI } from "@google/genai";
var CATEGORY_RULES = [
  {
    slug: "smartphones",
    aliases: ["phones", "phones & electronics", "mobile phones", "cellphones", "telecommunications", "smartphones & tablets"],
    keywords: [
      /\b(smartphone|iphone|galaxy s\d+|redmi|xiaomi|pixel|tablet|ipad|power\s?bank|gan charger|charger|type-c|usb-c|magsafe|smartwatch|watch ultra|earbuds|smart\s?ring|phone case|screen protector)\b/i
    ]
  },
  {
    slug: "laptops",
    aliases: ["computers", "computers & accessories", "computer & office", "laptops & computing", "pc hardware"],
    keywords: [
      /\b(laptop|macbook|notebook|ssd|nvme|keyboard|mechanical keyboard|mouse|usb hub|docking station|monitor|webcam|router|wifi|mini pc|ram|memory card|flash drive|laptop stand)\b/i
    ]
  },
  {
    slug: "audio",
    aliases: ["audio & accessories", "consumer electronics audio", "headphones", "speakers"],
    keywords: [
      /\b(headphone|earphone|bluetooth speaker|soundbar|microphone|projector|mini projector|anc|studio monitor|subwoofer|turntable)\b/i
    ]
  },
  {
    slug: "solar-energy",
    aliases: ["solar & backup power", "solar", "renewable energy"],
    keywords: [
      /\b(solar|inverter|lifepo4|power station|solar panel|charge controller|mppt|backup battery)\b/i
    ]
  },
  {
    slug: "rwanda-origin",
    aliases: ["rwanda origin & food", "food & beverage", "coffee"],
    keywords: [
      /\b(bourbon coffee|roasted coffee|tea leaves|chili oil|honey|organic coffee|spice)\b/i
    ]
  },
  {
    slug: "home-appliances",
    aliases: ["home & kitchen", "home appliances", "home & display tech", "kitchen"],
    keywords: [
      /\b(kettle|blender|air fryer|coffee maker|vacuum cleaner|rice cooker|microwave|toaster|cookware|pan|knife set|humidifier|desk fan|led strip|kitchen|organizer|storage box)\b/i
    ]
  },
  {
    slug: "fashion-clothing",
    aliases: ["fashion & clothing", "apparel", "women clothing", "men clothing", "clothing"],
    keywords: [
      /\b(shirt|t-shirt|jacket|hoodie|dress|jeans|trousers|blazer|sweater|coat|skirt|cardigan|activewear|cotton tee|polo)\b/i
    ]
  },
  {
    slug: "shoes-accessories",
    aliases: ["shoes & bags", "shoes & accessories", "footwear", "bags & shoes", "luggage & bags", "luggage"],
    keywords: [
      /\b(sneakers|running shoes|boots|sandals|loafers|heels|leather belt|handbag|backpack|crossbody bag|tote bag|wallet|luggage|sunglasses|wristwatch strap)\b/i
    ]
  },
  {
    slug: "beauty-personal-care",
    aliases: ["beauty & personal care", "beauty & health", "skincare", "cosmetics"],
    keywords: [
      /\b(serum|moisturizer|sunscreen|cleanser|hair dryer|straightener|clipper|trimmer|shaver|makeup|brush set|perfume|massage gun|facial)\b/i
    ]
  },
  {
    slug: "baby-childrens-products",
    aliases: ["baby & children's products", "mother & kids", "baby products"],
    keywords: [
      /\b(baby|toddler|stroller|baby monitor|diaper|feeding bottle|pacifier|baby carrier|crib|kids clothes|bib)\b/i
    ]
  },
  {
    slug: "sports-outdoor",
    aliases: ["sports & outdoor", "sports & entertainment", "fitness", "camping"],
    keywords: [
      /\b(dumbbell|yoga mat|resistance band|tent|sleeping bag|headlamp|cycling|bicycle|helmet|hiking|camping|water bottle|jump rope|football)\b/i
    ]
  },
  {
    slug: "automotive-accessories",
    aliases: ["automotive accessories", "automobiles & motorcycles", "car electronics"],
    keywords: [
      /\b(dash\s?cam|car charger|tire inflator|obd2|car vacuum|jump starter|car mount|seat cover|headlight|wiper|motorcycle)\b/i
    ]
  },
  {
    slug: "tools-hardware",
    aliases: ["tools & hardware", "tools", "home improvement"],
    keywords: [
      /\b(drill|screwdriver|wrench|multimeter|soldering|toolbox|laser level|pliers|hammer|socket set|saw|caliper|crimper)\b/i
    ]
  },
  {
    slug: "toys-hobbies",
    aliases: ["toys & hobbies", "toys", "games"],
    keywords: [
      /\b(building blocks|rc car|toy drone|puzzle|lego|board game|action figure|plush|stem kit|model kit|chess)\b/i
    ]
  },
  {
    slug: "office-supplies",
    aliases: ["office supplies", "office & school supplies", "stationery"],
    keywords: [
      /\b(label printer|thermal printer|notebook|fountain pen|desk organizer|stapler|calculator|whiteboard|paper shredder|ergonomic stand)\b/i
    ]
  },
  {
    slug: "pet-supplies",
    aliases: ["pet supplies", "pet products", "dog & cat"],
    keywords: [
      /\b(pet feeder|dog leash|cat litter|pet collar|pet grooming|pet bed|scratching post|pet bowl|aquarium|dog harness)\b/i
    ]
  }
];
function findMarketHubCategory(categories, slug) {
  return categories.find((c) => c.slug.toLowerCase() === slug.toLowerCase());
}
async function classifyDiscoveredProduct(input) {
  const { title, description = "", supplierCategoryHint = "", mappedMarketHubCategorySlug = "", categories } = input;
  const text = `${title} ${description}`.trim().toLowerCase();
  const hint = (supplierCategoryHint ?? "").trim().toLowerCase();
  const scored = [];
  for (const rule of CATEGORY_RULES) {
    let matched = 0;
    for (const re of rule.keywords) {
      const m = text.match(new RegExp(re.source, "gi"));
      if (m) matched += m.length;
    }
    const hintAliasHit = Boolean(hint && rule.aliases.some((a) => hint.includes(a) || a.includes(hint)));
    const score = matched * 0.28 + (hintAliasHit ? 0.35 : 0);
    if (score > 0) {
      scored.push({ slug: rule.slug, score, matched });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const topRule = scored[0];
  const secondRule = scored[1];
  const mappedCat = mappedMarketHubCategorySlug ? findMarketHubCategory(categories, mappedMarketHubCategorySlug) : void 0;
  if (topRule && topRule.score >= 0.55 && (!secondRule || topRule.score - secondRule.score >= 0.15)) {
    const targetCat = findMarketHubCategory(categories, topRule.slug);
    if (targetCat) {
      return {
        categoryId: targetCat.id,
        categorySlug: targetCat.slug,
        categoryName: targetCat.name,
        confidence: Number(Math.min(0.97, 0.65 + topRule.matched * 0.1).toFixed(2)),
        method: hint ? "supplier_mapping" : "deterministic_rules",
        reason: `Matched canonical category "${targetCat.name}" via product attributes and supplier classification.`,
        uncertain: false
      };
    }
  }
  if (hint) {
    const exact = categories.find(
      (c) => c.name.toLowerCase() === hint || c.slug.toLowerCase() === hint
    );
    if (exact) {
      return {
        categoryId: exact.id,
        categorySlug: exact.slug,
        categoryName: exact.name,
        confidence: 0.9,
        method: "exact_taxonomy",
        reason: `Exact MarketHub taxonomy match for supplier category "${supplierCategoryHint}".`,
        uncertain: false
      };
    }
  }
  if (mappedCat) {
    if (!topRule || topRule.slug === mappedCat.slug || topRule.score < 0.55) {
      const strongOtherConflict = Boolean(topRule && topRule.slug !== mappedCat.slug && topRule.score >= 0.5);
      if (!strongOtherConflict && title.trim().length >= 5) {
        return {
          categoryId: mappedCat.id,
          categorySlug: mappedCat.slug,
          categoryName: mappedCat.name,
          confidence: 0.84,
          method: "supplier_mapping",
          reason: `Verified via category-scoped AliExpress query mapped to "${mappedCat.name}".`,
          uncertain: false
        };
      }
    }
  }
  const conflictWithMapped = Boolean(mappedCat && topRule && topRule.slug !== mappedCat.slug && topRule.score < 0.65);
  if (topRule && topRule.score >= 0.28 && !conflictWithMapped) {
    const targetCat = findMarketHubCategory(categories, topRule.slug);
    if (targetCat) {
      return {
        categoryId: targetCat.id,
        categorySlug: targetCat.slug,
        categoryName: targetCat.name,
        confidence: 0.72,
        method: "deterministic_rules",
        reason: `Classified into "${targetCat.name}" from title/description terms.`,
        uncertain: false
      };
    }
  }
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey && geminiKey !== "MY_GEMINI_API_KEY" && categories.length > 0) {
    try {
      const ai = new GoogleGenAI({
        apiKey: geminiKey,
        httpOptions: { headers: { "User-Agent": "aistudio-build" } }
      });
      const allowed = categories.map((c) => `${c.slug}: ${c.name}`).join("\n");
      const interaction = await ai.interactions.create({
        model: "gemini-4-hydrogen",
        input: `Classify this product into ONE MarketHub category slug from the list below. If uncertain, return confidence below 0.5.
Title: ${title}
Description: ${description.slice(0, 300)}
Supplier hint: ${supplierCategoryHint}
Categories:
${allowed}`,
        system_instruction: "Return strict JSON classification using only provided category slugs.",
        store: false,
        response_format: {
          type: "text",
          mime_type: "application/json",
          schema: {
            type: "object",
            properties: {
              slug: { type: "string" },
              confidence: { type: "number" },
              reason: { type: "string" }
            },
            required: ["slug", "confidence", "reason"]
          }
        }
      });
      const raw = interaction.output_text?.trim();
      if (raw) {
        const parsed = JSON.parse(raw);
        const matchedCat = findMarketHubCategory(categories, parsed.slug);
        const conf = Number(Math.max(0, Math.min(1, parsed.confidence)).toFixed(2));
        if (matchedCat) {
          return {
            categoryId: matchedCat.id,
            categorySlug: matchedCat.slug,
            categoryName: matchedCat.name,
            confidence: conf,
            method: conf >= 0.55 ? "gemini_ai" : "uncertain",
            reason: parsed.reason || "Gemini category classification.",
            uncertain: conf < 0.55
          };
        }
      }
    } catch {
    }
  }
  const fallbackCat = mappedCat ?? categories[0] ?? {
    id: "cat-smartphones",
    slug: "smartphones",
    name: "Smartphones & Tablets",
    sortOrder: 1
  };
  return {
    categoryId: fallbackCat.id,
    categorySlug: fallbackCat.slug,
    categoryName: fallbackCat.name,
    confidence: 0.35,
    method: "uncertain",
    reason: `Unable to confidently classify "${title}" into an existing MarketHub category; routed to Exception Review queue.`,
    uncertain: true
  };
}
function matchAgainstUnifiedCatalog(input) {
  const cleanGtin = validateGtin(input.gtin ?? void 0);
  if (cleanGtin) {
    const gtinHit = input.existingProducts.find(
      (p) => p.gtin && validateGtin(p.gtin) === cleanGtin
    );
    if (gtinHit) {
      return {
        kind: "exact_match",
        matchedProduct: gtinHit,
        confidence: 0.99,
        reason: `Exact GTIN match (${cleanGtin}) with canonical product "${gtinHit.name}".`
      };
    }
  }
  let bestExact = null;
  let bestAmbiguous = null;
  for (const product of input.existingProducts) {
    if (!product.isApproved) continue;
    const score = computeProductMatchScore(input.title, product.name, {
      imageUrlA: input.imageUrl,
      imageUrlB: product.images[0]
    });
    if (!score.compatible) continue;
    if (score.confidence >= 0.8) {
      if (!bestExact || score.confidence > bestExact.confidence) {
        bestExact = { product, confidence: score.confidence };
      }
    } else if (score.confidence >= 0.45) {
      if (!bestAmbiguous || score.confidence > bestAmbiguous.confidence) {
        bestAmbiguous = { product, confidence: score.confidence };
      }
    }
  }
  if (bestExact) {
    return {
      kind: "exact_match",
      matchedProduct: bestExact.product,
      confidence: bestExact.confidence,
      reason: `Matched existing MarketHub canonical product "${bestExact.product.name}" (confidence ${(bestExact.confidence * 100).toFixed(0)}%).`
    };
  }
  if (bestAmbiguous) {
    return {
      kind: "ambiguous_match",
      matchedProduct: bestAmbiguous.product,
      confidence: bestAmbiguous.confidence,
      reason: `Possible match with "${bestAmbiguous.product.name}" (confidence ${(bestAmbiguous.confidence * 100).toFixed(0)}%); queued for exception review.`
    };
  }
  return {
    kind: "no_match",
    matchedProduct: null,
    confidence: 0,
    reason: "No existing canonical MarketHub product matched; creating new canonical catalog product."
  };
}

// server/imports/sweep-service.ts
init_catalog_source();
init_estimator();
init_markup();
init_shipping_verifier();

// server/imports/sweep-connectors.ts
init_domain();
init_scanner();
init_aliexpress_adapter();
var MAX_FEED_BYTES = 2 * 1024 * 1024;
var DEFAULT_REQUEST_TIMEOUT_MS = 9e3;
function stripHtmlAndScripts(raw, maxLength = 2e3) {
  const input = String(raw ?? "");
  if (!input) return "";
  const withoutBlocks = input.replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, " ");
  const decoded = withoutBlocks.replace(/&amp;/gi, "&").replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/&quot;/gi, '"').replace(/&#39;/gi, "'").replace(/&nbsp;/gi, " ").replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return decoded.slice(0, maxLength);
}
function validateSafeImageUrl(rawUrl) {
  const urlStr = String(rawUrl ?? "").trim();
  if (!urlStr) return "";
  const check = validateSafeExternalUrl(urlStr, { allowLocalhost: false });
  if (!check.valid || !check.parsed) return "";
  if (check.parsed.protocol !== "https:") return "";
  return check.parsed.toString();
}
var SweepRateLimiter = class {
  constructor() {
    this.timestamps = /* @__PURE__ */ new Map();
  }
  consume(connectorKey, maxRequestsPerMinute, nowMs = Date.now()) {
    const limit = Math.max(1, Math.floor(maxRequestsPerMinute));
    const windowMs = 6e4;
    const recent = (this.timestamps.get(connectorKey) ?? []).filter((ts) => nowMs - ts < windowMs);
    if (recent.length >= limit) {
      const oldest = recent[0];
      const retryAfterMs = Math.max(50, windowMs - (nowMs - oldest));
      this.timestamps.set(connectorKey, recent);
      return { allowed: false, retryAfterMs };
    }
    recent.push(nowMs);
    this.timestamps.set(connectorKey, recent);
    return { allowed: true, retryAfterMs: 0 };
  }
  reset(connectorKey) {
    if (connectorKey) this.timestamps.delete(connectorKey);
    else this.timestamps.clear();
  }
};
var defaultSweepRateLimiter = new SweepRateLimiter();
function detectSweepSource(rawUrl, authorizedFeedHosts = []) {
  const trimmed = rawUrl.trim();
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      rawUrl,
      normalizedUrl: trimmed,
      platform: "unsupported",
      sourceType: "product",
      connectorKey: "unsupported",
      reason: "Malformed URL."
    };
  }
  const host = parsed.hostname.toLowerCase();
  const pathname = parsed.pathname;
  const fullNormalized = parsed.toString();
  const isAliExpressHost = host === "aliexpress.com" || host.endsWith(".aliexpress.com") || host === "aliexpress.us" || host.endsWith(".aliexpress.us");
  if (isAliExpressHost) {
    const itemMatch = pathname.match(/\/(?:item|i)\/(\d{6,20})(?:\.html)?/i);
    const queryPid = parsed.searchParams.get("productIds") || parsed.searchParams.get("product_id") || parsed.searchParams.get("itemId");
    const productId = itemMatch?.[1] || (queryPid && /^\d{6,20}$/.test(queryPid) ? queryPid : void 0);
    if (productId) {
      return {
        rawUrl,
        normalizedUrl: `https://www.aliexpress.com/item/${productId}.html`,
        platform: "aliexpress",
        sourceType: "product",
        connectorKey: "aliexpress_iop",
        externalProductId: productId
      };
    }
    const storeMatch = pathname.match(/\/store\/(?:all-wholesale-products\/)?(\d{4,20})/i);
    if (storeMatch) {
      return {
        rawUrl,
        normalizedUrl: fullNormalized,
        platform: "aliexpress",
        sourceType: "store",
        connectorKey: "aliexpress_iop",
        externalStoreId: storeMatch[1],
        keywordHint: stripHtmlAndScripts(parsed.searchParams.get("SearchText") || "", 120) || void 0
      };
    }
    const catMatch = pathname.match(/\/category\/(\d{1,12})(?:\/([^/.]+))?/i);
    const catId = catMatch?.[1] || parsed.searchParams.get("catId") || void 0;
    if (catId || /\/category\//i.test(pathname)) {
      const slugHint = (catMatch?.[2] || "").replace(/[-_]+/g, " ").trim();
      return {
        rawUrl,
        normalizedUrl: fullNormalized,
        platform: "aliexpress",
        sourceType: "category",
        connectorKey: "aliexpress_iop",
        externalCategoryId: catId,
        keywordHint: slugHint || stripHtmlAndScripts(parsed.searchParams.get("SearchText") || "", 120) || void 0
      };
    }
    if (/\/(ssr|gcp|promotion|collection|w\/wholesale|wholesale)/i.test(pathname)) {
      const rawKw = parsed.searchParams.get("SearchText") || pathname.split("/").pop()?.replace(/\.html$/i, "").replace(/[-_]+/g, " ") || "";
      return {
        rawUrl,
        normalizedUrl: fullNormalized,
        platform: "aliexpress",
        sourceType: "collection",
        connectorKey: "aliexpress_iop",
        keywordHint: stripHtmlAndScripts(rawKw, 120) || "electronics"
      };
    }
    return {
      rawUrl,
      normalizedUrl: fullNormalized,
      platform: "aliexpress",
      sourceType: "collection",
      connectorKey: "aliexpress_iop",
      keywordHint: stripHtmlAndScripts(parsed.searchParams.get("SearchText") || "", 120) || void 0
    };
  }
  const looksLikeFeed = /\.(json|xml)$/i.test(pathname) || /\/feeds?\b/i.test(pathname) || parsed.searchParams.get("format") === "json" || parsed.searchParams.get("format") === "xml" || authorizedFeedHosts.some((h) => host === h.toLowerCase() || host.endsWith(`.${h.toLowerCase()}`));
  if (looksLikeFeed) {
    return {
      rawUrl,
      normalizedUrl: fullNormalized,
      platform: "authorized_feed",
      sourceType: "feed",
      connectorKey: "authorized_feed"
    };
  }
  return {
    rawUrl,
    normalizedUrl: fullNormalized,
    platform: "unsupported",
    sourceType: "product",
    connectorKey: "unsupported",
    reason: `Unsupported supplier host "${host}". Supported sources: AliExpress Affiliate API URLs (product/store/category/collection) and authorized HTTPS JSON/XML supplier feeds.`
  };
}
function parseNum(raw) {
  if (raw === null || raw === void 0 || raw === "") return null;
  if (typeof raw === "number") return Number.isFinite(raw) ? raw : null;
  const cleaned = String(raw).replace(/[^0-9.-]/g, "");
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}
function normalizeAvailability2(raw, stockQty) {
  const val = String(raw ?? "").trim().toLowerCase();
  if (val === "out_of_stock" || val === "out of stock" || val === "sold_out" || val === "0") {
    return "out_of_stock";
  }
  if (val === "unavailable" || val === "discontinued" || val === "offline" || val === "removed") {
    return "unavailable";
  }
  if (stockQty !== null && stockQty <= 0) return "out_of_stock";
  if (val === "low_stock" || stockQty !== null && stockQty > 0 && stockQty <= 5) return "low_stock";
  return "in_stock";
}
function parseVariantsFromItem(item) {
  const rawVariants = Array.isArray(item.variants) ? item.variants : Array.isArray(item.sku_list) ? item.sku_list : [];
  const variants = [];
  const sizeSet = /* @__PURE__ */ new Set();
  const colorSet = /* @__PURE__ */ new Set();
  if (Array.isArray(item.available_sizes)) {
    for (const s of item.available_sizes) {
      const cleaned = stripHtmlAndScripts(s, 40);
      if (cleaned) sizeSet.add(cleaned);
    }
  }
  if (Array.isArray(item.sizes)) {
    for (const s of item.sizes) {
      const cleaned = stripHtmlAndScripts(s, 40);
      if (cleaned) sizeSet.add(cleaned);
    }
  }
  if (Array.isArray(item.available_colors)) {
    for (const c of item.available_colors) {
      const cleaned = stripHtmlAndScripts(c, 40);
      if (cleaned) colorSet.add(cleaned);
    }
  }
  if (Array.isArray(item.colors)) {
    for (const c of item.colors) {
      const cleaned = stripHtmlAndScripts(c, 40);
      if (cleaned) colorSet.add(cleaned);
    }
  }
  for (const v of rawVariants) {
    if (!v || typeof v !== "object") continue;
    const obj = v;
    const size = obj.size ? stripHtmlAndScripts(obj.size, 40) : void 0;
    const color = obj.color || obj.colour ? stripHtmlAndScripts(obj.color ?? obj.colour, 40) : void 0;
    if (size) sizeSet.add(size);
    if (color) colorSet.add(color);
    const supPrice = parseNum(obj.supplierPrice ?? obj.price ?? obj.sku_price);
    const stock = parseNum(obj.stockQuantity ?? obj.stock ?? obj.sku_stock);
    const img = validateSafeImageUrl(obj.imageUrl ?? obj.image_url);
    variants.push({
      sku: obj.sku ? stripHtmlAndScripts(obj.sku, 64) : void 0,
      size,
      color,
      supplierPrice: supPrice !== null && supPrice >= 0 ? supPrice : void 0,
      stockQuantity: stock !== null ? Math.max(0, Math.floor(stock)) : void 0,
      imageUrl: img || void 0,
      available: typeof obj.available === "boolean" ? obj.available : stock === null ? true : stock > 0
    });
  }
  return {
    variants,
    sizes: Array.from(sizeSet),
    colors: Array.from(colorSet)
  };
}
function defaultHttpTransport() {
  return async (url, init) => {
    const resp = await safeFetchExternal(url, init, { allowLocalhost: false, maxRedirects: 2 });
    return {
      ok: resp.ok,
      status: resp.status,
      headers: resp.headers,
      text: async () => {
        const buf = await resp.arrayBuffer();
        if (buf.byteLength > MAX_FEED_BYTES) {
          throw new Error(`Response exceeded ${MAX_FEED_BYTES} byte safety cap.`);
        }
        return new TextDecoder("utf-8").decode(buf);
      },
      json: async () => {
        const buf = await resp.arrayBuffer();
        if (buf.byteLength > MAX_FEED_BYTES) {
          throw new Error(`Response exceeded ${MAX_FEED_BYTES} byte safety cap.`);
        }
        return JSON.parse(new TextDecoder("utf-8").decode(buf));
      }
    };
  };
}
async function fetchWithRetryAndLimit(input) {
  const { connectorKey, url, init, transport, rateLimiter, maxRequestsPerMinute, maxRetries, logs } = input;
  const gate = rateLimiter.consume(connectorKey, maxRequestsPerMinute);
  if (!gate.allowed) {
    const msg = `Connector rate limit reached (${maxRequestsPerMinute}/min) for ${connectorKey}. Retry in ${Math.ceil(gate.retryAfterMs / 1e3)}s.`;
    logs.push({ timestamp: (/* @__PURE__ */ new Date()).toISOString(), level: "warn", message: msg });
    throw new Error(msg);
  }
  let lastError;
  for (let attempt = 1; attempt <= Math.max(1, maxRetries); attempt++) {
    try {
      const resp = await transport(url, init);
      if (resp.status === 429 || resp.status >= 500) {
        throw new Error(`Upstream HTTP ${resp.status}`);
      }
      return resp;
    } catch (err) {
      lastError = err;
      const errMsg = err instanceof Error ? err.message : "Request failed";
      if (attempt < maxRetries) {
        const waitMs = Math.min(400, computeBackoffMs(attempt, 1));
        logs.push({
          timestamp: (/* @__PURE__ */ new Date()).toISOString(),
          level: "warn",
          message: `Attempt ${attempt}/${maxRetries} failed (${errMsg}); backing off ${waitMs}ms.`
        });
        await new Promise((r) => setTimeout(r, waitMs));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Upstream connector request failed.");
}
function parseAliExpressItemsFromRaw(rawJson) {
  if (!rawJson || typeof rawJson !== "object") return [];
  const root = rawJson;
  const resp = root.aliexpress_affiliate_productdetail_get_response ?? root.aliexpress_affiliate_product_query_response ?? root.aliexpress_affiliate_hotproduct_query_response ?? root;
  const respResult = resp.resp_result ?? resp;
  const result = respResult.result ?? respResult;
  const productsNode = result.products;
  if (Array.isArray(productsNode)) {
    return productsNode.filter((x) => Boolean(x && typeof x === "object"));
  }
  if (productsNode && typeof productsNode === "object") {
    const inner = productsNode.product;
    if (Array.isArray(inner)) {
      return inner.filter((x) => Boolean(x && typeof x === "object"));
    }
    if (inner && typeof inner === "object") {
      return [inner];
    }
  }
  return [];
}
var AliExpressSweepConnector = class {
  constructor() {
    this.id = "aliexpress_iop";
    this.name = "AliExpress Official Affiliate API";
    this.platform = "aliexpress";
  }
  supports(source) {
    return source.platform === "aliexpress";
  }
  async extract(source, ctx) {
    const logs = [];
    const nowIso = () => (ctx.now ? ctx.now() : /* @__PURE__ */ new Date()).toISOString();
    const transport = ctx.transport ?? defaultHttpTransport();
    const rateLimiter = ctx.rateLimiter ?? defaultSweepRateLimiter;
    const maxRpm = ctx.maxRequestsPerMinute ?? 12;
    const maxRetries = ctx.maxRetries ?? 2;
    const appKeyVar = ctx.supplier?.credentialConfig.appKeyEnvVar || "ALIEXPRESS_APP_KEY";
    const appSecretVar = ctx.supplier?.credentialConfig.appSecretEnvVar || "ALIEXPRESS_APP_SECRET";
    const trackingVar = ctx.supplier?.credentialConfig.trackingIdEnvVar || "ALIEXPRESS_TRACKING_ID";
    const creds = inspectSupplierCredentials(appKeyVar, appSecretVar, trackingVar, false);
    const hasCustomTransport = Boolean(ctx.transport);
    if (!creds.allCredentialsConfigured && !hasCustomTransport) {
      const msg = `AliExpress Official Affiliate API credentials missing (${creds.missingEnvVars.join(", ")}). Configure official credentials from ${ALIEXPRESS_PORTAL_URL} / ${ALIEXPRESS_OPEN_PLATFORM_URL}. MarketHub does not scrape or bypass supplier protections.`;
      logs.push({ timestamp: nowIso(), level: "error", message: msg });
      return {
        ok: false,
        status: "awaiting_credentials",
        items: [],
        errorMessage: msg,
        logs
      };
    }
    const appKey = process.env[appKeyVar]?.trim() || "TEST_APP_KEY";
    const appSecret = process.env[appSecretVar]?.trim() || "TEST_APP_SECRET";
    const trackingId = process.env[trackingVar]?.trim() || "markethub_rw";
    const callIop = async (method, methodParams) => {
      const allParams = {
        app_key: appKey,
        format: "json",
        method,
        sign_method: "sha256",
        timestamp: String(Date.now()),
        v: "2.0",
        ...methodParams
      };
      allParams.sign = signAliExpressIopRequest(allParams, appSecret);
      const resp = await fetchWithRetryAndLimit({
        connectorKey: this.id,
        url: ALIEXPRESS_OFFICIAL_GATEWAY,
        init: {
          method: "POST",
          headers: {
            "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
            Accept: "application/json"
          },
          body: new URLSearchParams(allParams).toString(),
          timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS
        },
        transport,
        rateLimiter,
        maxRequestsPerMinute: maxRpm,
        maxRetries,
        logs
      });
      if (!resp.ok) {
        throw new Error(`AliExpress IOP returned HTTP ${resp.status}.`);
      }
      const json = await resp.json();
      if (json.error_response && typeof json.error_response === "object") {
        const errObj = json.error_response;
        throw new Error(
          `AliExpress IOP error (${String(errObj.code ?? "unknown")}): ${stripHtmlAndScripts(errObj.msg ?? "Request rejected", 240)}`
        );
      }
      return json;
    };
    try {
      let rawProducts = [];
      if (source.sourceType === "product" && source.externalProductId) {
        logs.push({
          timestamp: nowIso(),
          level: "info",
          message: `Querying aliexpress.affiliate.productdetail.get for item ${source.externalProductId}.`
        });
        const detailJson = await callIop("aliexpress.affiliate.productdetail.get", {
          product_ids: source.externalProductId,
          target_currency: "USD",
          target_language: "EN",
          country: ctx.targetCountry,
          tracking_id: trackingId
        });
        rawProducts = parseAliExpressItemsFromRaw(detailJson);
      } else {
        if (source.sourceType === "store" && !source.keywordHint) {
          logs.push({
            timestamp: nowIso(),
            level: "warn",
            message: "AliExpress Affiliate API does not expose unrestricted store-page scraping; querying authorized catalog with store scope where permitted."
          });
        }
        const queryParams = {
          ship_to_country: ctx.targetCountry,
          target_currency: "USD",
          target_language: "EN",
          tracking_id: trackingId,
          page_no: "1",
          page_size: String(Math.min(20, Math.max(1, ctx.maxItems ?? 10)))
        };
        if (source.externalCategoryId) queryParams.category_ids = source.externalCategoryId;
        if (source.keywordHint) queryParams.keywords = source.keywordHint;
        else if (!source.externalCategoryId) queryParams.keywords = "electronics";
        logs.push({
          timestamp: nowIso(),
          level: "info",
          message: `Querying aliexpress.affiliate.product.query (${source.sourceType}) for destination ${ctx.targetCountry}.`
        });
        const queryJson = await callIop("aliexpress.affiliate.product.query", queryParams);
        rawProducts = parseAliExpressItemsFromRaw(queryJson);
      }
      const items = [];
      for (const raw of rawProducts) {
        const pid = String(raw.product_id ?? source.externalProductId ?? "").trim();
        const title = stripHtmlAndScripts(raw.product_title ?? raw.title, 220);
        const supplierPrice = parseNum(
          raw.target_sale_price ?? raw.app_sale_price ?? raw.target_original_price ?? raw.original_price ?? raw.price
        );
        if (!pid || !title || supplierPrice === null || supplierPrice <= 0) {
          continue;
        }
        const productUrl = String(raw.product_detail_url ?? raw.product_url ?? source.normalizedUrl).trim();
        if (!validateSafeExternalUrl(productUrl, { allowLocalhost: false }).valid) continue;
        let affiliateUrl = String(raw.promotion_link ?? "").trim();
        if (!affiliateUrl || !validateSafeExternalUrl(affiliateUrl, { allowLocalhost: false }).valid) {
          try {
            const linkJson = await callIop("aliexpress.affiliate.link.generate", {
              promotion_link_type: "0",
              source_values: productUrl,
              tracking_id: trackingId
            });
            const genResp = linkJson.aliexpress_affiliate_link_generate_response ?? linkJson;
            const genResult = genResp.resp_result?.result ?? genResp;
            const promLinks = genResult.promotion_links?.promotion_link;
            const firstLink = Array.isArray(promLinks) ? promLinks[0] : void 0;
            const candidate = firstLink?.promotion_link ? String(firstLink.promotion_link).trim() : "";
            affiliateUrl = validateSafeExternalUrl(candidate, { allowLocalhost: false }).valid ? candidate : productUrl;
          } catch {
            affiliateUrl = productUrl;
          }
        }
        const currencyRaw = String(
          raw.target_sale_price_currency ?? raw.original_price_currency ?? "USD"
        ).trim().toUpperCase();
        const supplierCurrency = /^[A-Z]{3}$/.test(currencyRaw) ? currencyRaw : "USD";
        const mainImg = validateSafeImageUrl(raw.product_main_image_url ?? raw.image_url);
        const smallImagesRaw = raw.product_small_image_urls?.string;
        const gallery = Array.isArray(smallImagesRaw) ? smallImagesRaw.map((u) => validateSafeImageUrl(u)).filter(Boolean) : [];
        const images = Array.from(new Set([mainImg, ...gallery].filter(Boolean)));
        let shippingParsed = parseAliExpressShippingResponse(raw.shipping_info ?? null, ctx.targetCountry, nowIso());
        if (!raw.shipping_info) {
          try {
            const shipJson = await callIop("aliexpress.affiliate.product.shipping.get", {
              product_id: pid,
              ship_to_country: ctx.targetCountry,
              target_currency: "USD",
              quantity: String(Math.max(1, ctx.quantity ?? 1))
            });
            shippingParsed = parseAliExpressShippingResponse(shipJson, ctx.targetCountry, nowIso());
          } catch (shipErr) {
            logs.push({
              timestamp: nowIso(),
              level: "warn",
              message: `Shipping API call failed for ${pid}: ${shipErr instanceof Error ? shipErr.message : "unknown error"} \u2014 marked SHIPPING_UNVERIFIED.`
            });
          }
        }
        const stockQty = parseNum(raw.stock_quantity ?? raw.available_stock ?? raw.sku_available_stock);
        const availability = normalizeAvailability2(raw.availability ?? raw.product_status, stockQty);
        const { variants, sizes, colors } = parseVariantsFromItem(raw);
        const ratingCandidate = raw.shop_rating ?? raw.evaluate_rate;
        const sellerRatingRaw = ratingCandidate !== void 0 && ratingCandidate !== null ? parseNum(String(ratingCandidate).replace("%", "")) : null;
        const sellerRating = sellerRatingRaw !== null && sellerRatingRaw > 0 ? Math.min(5, Math.round((sellerRatingRaw > 5 ? sellerRatingRaw / 100 * 5 : sellerRatingRaw) * 10) / 10) : null;
        items.push({
          supplierProductId: pid,
          sku: raw.sku ? stripHtmlAndScripts(raw.sku, 64) : null,
          gtin: raw.gtin ? stripHtmlAndScripts(raw.gtin, 32) : null,
          title,
          description: stripHtmlAndScripts(
            raw.product_description ?? raw.description ?? raw.second_level_category_name ?? title,
            1500
          ),
          imageUrl: images[0] || "",
          images,
          categoryNameHint: stripHtmlAndScripts(
            raw.first_level_category_name ?? raw.second_level_category_name ?? "Power & GaN Charging",
            80
          ),
          variants,
          availableSizes: sizes,
          availableColors: colors,
          supplierPrice,
          supplierCurrency,
          sellerName: raw.shop_title || raw.seller_name ? stripHtmlAndScripts(raw.shop_title ?? raw.seller_name, 120) : "AliExpress Verified Seller",
          sellerRating,
          sourceUrl: productUrl,
          affiliateUrl,
          availability,
          stockQuantity: stockQty !== null ? Math.max(0, Math.floor(stockQty)) : null,
          shipsToRwanda: shippingParsed.shipsToDestination,
          shippingVerified: shippingParsed.shippingVerified,
          shippingCost: shippingParsed.shippingCost,
          shippingCurrency: shippingParsed.shippingCurrency,
          freeShippingEligible: shippingParsed.freeShippingEligible,
          freeShippingCondition: shippingParsed.freeShippingCondition,
          freeShippingMinOrderUsd: shippingParsed.freeShippingMinOrderUsd,
          freeShippingMinQuantity: null,
          shippingMethod: shippingParsed.carrierOrMethod,
          deliveryRestrictions: null,
          estimatedDeliveryMinDays: shippingParsed.estimatedDeliveryMinDays,
          estimatedDeliveryMaxDays: shippingParsed.estimatedDeliveryMaxDays,
          orderVolume: parseNum(raw.lastest_volume ?? raw.sale_count)
        });
      }
      return {
        ok: true,
        status: "completed",
        items,
        errorMessage: items.length === 0 ? "AliExpress API returned zero valid extractable products for this URL." : null,
        logs
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "AliExpress connector error.";
      logs.push({ timestamp: nowIso(), level: "error", message: msg });
      return {
        ok: false,
        status: "failed",
        items: [],
        errorMessage: msg,
        logs
      };
    }
  }
};
function parseSimpleXmlItems(xmlText) {
  if (/<!(?:DOCTYPE|ENTITY)\b/i.test(xmlText)) {
    throw new Error("Blocked unsafe XML feed containing DOCTYPE or ENTITY declarations.");
  }
  const itemMatches = xmlText.match(/<(?:item|product)\b[^>]*>[\s\S]*?<\/(?:item|product)>/gi) ?? [];
  const readTag = (block, tag) => {
    const m = block.match(new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
    if (!m) return "";
    return m[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1").trim();
  };
  return itemMatches.map((block) => ({
    id: readTag(block, "id") || readTag(block, "g:id") || readTag(block, "sku"),
    sku: readTag(block, "sku") || readTag(block, "mpn"),
    gtin: readTag(block, "gtin") || readTag(block, "g:gtin"),
    title: readTag(block, "title") || readTag(block, "g:title"),
    description: readTag(block, "description") || readTag(block, "g:description"),
    image_url: readTag(block, "image_url") || readTag(block, "g:image_link") || readTag(block, "image"),
    category: readTag(block, "category") || readTag(block, "g:product_type"),
    price: readTag(block, "price") || readTag(block, "g:price"),
    currency: readTag(block, "currency") || "USD",
    url: readTag(block, "url") || readTag(block, "link") || readTag(block, "g:link"),
    affiliate_url: readTag(block, "affiliate_url") || readTag(block, "url") || readTag(block, "link"),
    seller_name: readTag(block, "seller_name") || readTag(block, "brand") || readTag(block, "g:brand"),
    availability: readTag(block, "availability") || readTag(block, "g:availability") || "in_stock",
    shipping_cost: readTag(block, "shipping_cost"),
    shipping_verified: readTag(block, "shipping_verified") === "true",
    ships_to_rwanda: readTag(block, "ships_to_rwanda") !== "false",
    free_shipping_rwanda: readTag(block, "free_shipping_rwanda") === "true",
    shipping_method: readTag(block, "shipping_method") || "Authorized Partner Freight",
    delivery_days: readTag(block, "delivery_days")
  }));
}
function normalizeAuthorizedFeedEntry(raw, fallbackUrl) {
  const pid = stripHtmlAndScripts(raw.externalProductId ?? raw.product_id ?? raw.id ?? raw.sku ?? "", 120);
  const title = stripHtmlAndScripts(raw.title ?? raw.product_title ?? raw.name, 220);
  const supplierPrice = parseNum(raw.supplierPrice ?? raw.price ?? raw.amount);
  if (!pid || !title || supplierPrice === null || supplierPrice <= 0) {
    return null;
  }
  const rawCurrency = String(raw.supplierCurrency ?? raw.currency ?? raw.currencyCode ?? "USD").trim().toUpperCase();
  const supplierCurrency = /^[A-Z]{3}$/.test(rawCurrency) ? rawCurrency : "USD";
  const sourceUrlCandidate = String(raw.productUrl ?? raw.url ?? raw.sourceUrl ?? fallbackUrl).trim();
  const sourceUrl = validateSafeExternalUrl(sourceUrlCandidate, { allowLocalhost: false }).valid ? sourceUrlCandidate : fallbackUrl;
  const affiliateCandidate = String(raw.affiliateUrl ?? raw.affiliate_url ?? sourceUrl).trim();
  const affiliateUrl = validateSafeExternalUrl(affiliateCandidate, { allowLocalhost: false }).valid ? affiliateCandidate : sourceUrl;
  const mainImg = validateSafeImageUrl(raw.imageUrl ?? raw.image_url ?? raw.image);
  const extraImages = Array.isArray(raw.images) ? raw.images.map((u) => validateSafeImageUrl(u)).filter(Boolean) : [];
  const images = Array.from(new Set([mainImg, ...extraImages].filter(Boolean)));
  const stockQty = parseNum(raw.stockQuantity ?? raw.stock ?? raw.quantity);
  const availability = normalizeAvailability2(raw.availability ?? raw.stockStatus, stockQty);
  const { variants, sizes, colors } = parseVariantsFromItem(raw);
  const shipObj = raw.shipping && typeof raw.shipping === "object" ? raw.shipping : raw;
  const shipsToRwanda = typeof shipObj.shipsToRwanda === "boolean" ? shipObj.shipsToRwanda : typeof shipObj.ships_to_rwanda === "boolean" ? shipObj.ships_to_rwanda : typeof shipObj.shipsToDestination === "boolean" ? shipObj.shipsToDestination : true;
  const shippingVerified = typeof shipObj.shippingVerified === "boolean" ? shipObj.shippingVerified : typeof shipObj.shipping_verified === "boolean" ? shipObj.shipping_verified : false;
  const shippingCost = parseNum(shipObj.shippingCost ?? shipObj.shipping_cost);
  const shipCurrRaw = String(shipObj.shippingCurrency ?? shipObj.shipping_currency ?? "USD").trim().toUpperCase();
  const shippingCurrency = /^[A-Z]{3}$/.test(shipCurrRaw) ? shipCurrRaw : "USD";
  const freeEligible = Boolean(
    shipObj.freeShippingEligible ?? shipObj.freeShippingToRwanda ?? shipObj.free_shipping_rwanda ?? false
  );
  let minDays = parseNum(shipObj.estimatedDeliveryMinDays ?? shipObj.deliveryMinDays);
  let maxDays = parseNum(shipObj.estimatedDeliveryMaxDays ?? shipObj.deliveryMaxDays);
  if (minDays === null && maxDays === null && shipObj.delivery_days) {
    const dayStr = String(shipObj.delivery_days).trim();
    const range = dayStr.match(/(\d{1,3})\s*[-–to]+\s*(\d{1,3})/i);
    if (range) {
      minDays = Number(range[1]);
      maxDays = Number(range[2]);
    } else {
      const single = dayStr.match(/(\d{1,3})/);
      if (single) {
        minDays = Number(single[1]);
        maxDays = minDays + 4;
      }
    }
  }
  const ratingVal = parseNum(raw.sellerRating ?? raw.rating);
  return {
    supplierProductId: pid,
    sku: raw.sku ? stripHtmlAndScripts(raw.sku, 64) : null,
    gtin: raw.gtin ? stripHtmlAndScripts(raw.gtin, 32) : null,
    title,
    description: stripHtmlAndScripts(raw.description ?? raw.summary ?? title, 1500),
    imageUrl: images[0] || "",
    images,
    categoryNameHint: stripHtmlAndScripts(raw.category ?? raw.categoryName ?? "Electronics", 80),
    variants,
    availableSizes: sizes,
    availableColors: colors,
    supplierPrice,
    supplierCurrency,
    sellerName: raw.sellerName ?? raw.seller_name ? stripHtmlAndScripts(raw.sellerName ?? raw.seller_name, 120) : null,
    sellerRating: ratingVal !== null ? Math.min(5, Math.max(0, Number(ratingVal.toFixed(1)))) : null,
    sourceUrl,
    affiliateUrl,
    availability,
    stockQuantity: stockQty !== null ? Math.max(0, Math.floor(stockQty)) : null,
    shipsToRwanda,
    shippingVerified,
    shippingCost,
    shippingCurrency,
    freeShippingEligible: freeEligible,
    freeShippingCondition: shipObj.freeShippingCondition ?? shipObj.free_shipping_condition ? stripHtmlAndScripts(shipObj.freeShippingCondition ?? shipObj.free_shipping_condition, 160) : null,
    freeShippingMinOrderUsd: parseNum(shipObj.freeShippingMinOrderUsd ?? shipObj.free_shipping_min_order_usd),
    freeShippingMinQuantity: parseNum(shipObj.freeShippingMinQuantity ?? shipObj.free_shipping_min_quantity),
    shippingMethod: stripHtmlAndScripts(
      shipObj.shippingMethod ?? shipObj.shipping_method ?? shipObj.carrierOrMethod ?? "Authorized Partner Shipping",
      120
    ),
    deliveryRestrictions: shipObj.deliveryRestrictions ?? shipObj.delivery_restrictions ? stripHtmlAndScripts(shipObj.deliveryRestrictions ?? shipObj.delivery_restrictions, 200) : null,
    estimatedDeliveryMinDays: minDays !== null ? Math.max(1, Math.floor(minDays)) : null,
    estimatedDeliveryMaxDays: maxDays !== null ? Math.max(1, Math.floor(maxDays)) : null,
    orderVolume: parseNum(raw.orderVolume ?? raw.orders)
  };
}
var AuthorizedFeedSweepConnector = class {
  constructor() {
    this.id = "authorized_feed";
    this.name = "Authorized Supplier Product Feed";
    this.platform = "authorized_feed";
  }
  supports(source) {
    return source.platform === "authorized_feed";
  }
  async extract(source, ctx) {
    const logs = [];
    const nowIso = () => (ctx.now ? ctx.now() : /* @__PURE__ */ new Date()).toISOString();
    const transport = ctx.transport ?? defaultHttpTransport();
    const rateLimiter = ctx.rateLimiter ?? defaultSweepRateLimiter;
    const maxRpm = ctx.maxRequestsPerMinute ?? 12;
    const maxRetries = ctx.maxRetries ?? 2;
    try {
      logs.push({
        timestamp: nowIso(),
        level: "info",
        message: `Fetching authorized feed ${source.normalizedUrl}.`
      });
      const resp = await fetchWithRetryAndLimit({
        connectorKey: this.id,
        url: source.normalizedUrl,
        init: {
          method: "GET",
          headers: { Accept: "application/json, application/xml, text/xml;q=0.9" },
          timeoutMs: DEFAULT_REQUEST_TIMEOUT_MS
        },
        transport,
        rateLimiter,
        maxRequestsPerMinute: maxRpm,
        maxRetries,
        logs
      });
      if (!resp.ok) {
        const msg = `Authorized feed returned HTTP ${resp.status}.`;
        logs.push({ timestamp: nowIso(), level: "error", message: msg });
        return { ok: false, status: "failed", items: [], errorMessage: msg, logs };
      }
      const rawText = await resp.text();
      const trimmed = rawText.trim();
      let rawEntries = [];
      if (trimmed.startsWith("<")) {
        rawEntries = parseSimpleXmlItems(trimmed);
      } else {
        const parsed = JSON.parse(trimmed);
        if (Array.isArray(parsed)) {
          rawEntries = parsed.filter((x) => Boolean(x && typeof x === "object"));
        } else if (parsed && typeof parsed === "object") {
          const obj = parsed;
          const arr = obj.items ?? obj.products ?? obj.data ?? obj.results;
          if (Array.isArray(arr)) {
            rawEntries = arr.filter((x) => Boolean(x && typeof x === "object"));
          } else if (obj.id || obj.product_id || obj.title) {
            rawEntries = [obj];
          }
        }
      }
      const maxItems = Math.max(1, ctx.maxItems ?? 50);
      const items = rawEntries.slice(0, maxItems).map((entry) => normalizeAuthorizedFeedEntry(entry, source.normalizedUrl)).filter((x) => Boolean(x));
      return {
        ok: true,
        status: "completed",
        items,
        errorMessage: items.length === 0 ? "Feed responded cleanly but contained zero valid extractable products." : null,
        logs
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Failed to extract authorized feed.";
      logs.push({ timestamp: nowIso(), level: "error", message: msg });
      return { ok: false, status: "failed", items: [], errorMessage: msg, logs };
    }
  }
};
var SweepConnectorRegistry = class {
  constructor(connectors = [new AliExpressSweepConnector(), new AuthorizedFeedSweepConnector()]) {
    this.connectors = connectors;
  }
  getAll() {
    return [...this.connectors];
  }
  resolve(source) {
    return this.connectors.find((c) => c.supports(source)) ?? null;
  }
};
var defaultSweepConnectorRegistry = new SweepConnectorRegistry();

// server/imports/sweep-service.ts
init_unified_publisher();
function uid(prefix) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}
function validateAutoPublishEligibility(item, config, options = {}) {
  const reasons = [];
  if (item.isDuplicate) {
    reasons.push("Duplicate source product detected; cannot auto-publish duplicate.");
  }
  if (!item.title || item.title.trim().length < 3) {
    reasons.push("Product title is missing or too short.");
  }
  if (!validateSafeExternalUrl(item.sourceUrl, { allowLocalhost: false }).valid) {
    reasons.push("Product source URL failed security validation.");
  }
  if (!Number.isFinite(item.supplierPrice) || item.supplierPrice <= 0) {
    reasons.push("Supplier price must be greater than zero.");
  }
  if (!Number.isFinite(item.displayedPrice) || item.displayedPrice < item.supplierPrice) {
    reasons.push("MarketHub displayed price must equal or exceed supplier price.");
  }
  if (item.availability === "out_of_stock" || item.availability === "unavailable") {
    reasons.push(`Product availability is "${item.availability}".`);
  }
  if (item.imageUrl && !validateSafeImageUrl(item.imageUrl)) {
    reasons.push("Product image URL failed HTTPS safety validation.");
  } else if (!options.allowMissingImage && !item.imageUrl) {
    reasons.push("Verified HTTPS product image URL is required for automatic publishing.");
  }
  if (item.freeShippingEligible && item.rwandaShippingStatus !== "FREE_TO_RWANDA") {
    reasons.push("Free shipping cannot be advertised unless strictly verified for Rwanda.");
  }
  if (item.rwandaShippingStatus === "SHIPPING_UNAVAILABLE") {
    reasons.push("Supplier does not ship this product to Rwanda.");
  }
  if (config.autoPublishRequireFreeRwanda && item.rwandaShippingStatus !== "FREE_TO_RWANDA") {
    reasons.push("Auto-publish requires verified FREE_TO_RWANDA shipping under current policy.");
  }
  if (typeof config.minQualityScore === "number" && config.minQualityScore > 0 && typeof item.qualityScore === "number" && item.qualityScore < config.minQualityScore) {
    reasons.push(`Quality score (${item.qualityScore}) is below minimum threshold (${config.minQualityScore}).`);
  }
  return {
    eligible: reasons.length === 0,
    reasons
  };
}
function findDuplicateSweepItem(existingItems, candidate) {
  const validGtin = validateGtin(candidate.gtin ?? void 0);
  return existingItems.find((existing) => {
    if (existing.isDuplicate) return false;
    if (existing.supplierId === candidate.supplierId && existing.supplierProductId.toLowerCase() === candidate.supplierProductId.toLowerCase()) {
      return true;
    }
    if (existing.canonicalUrl && candidate.canonicalUrl && existing.canonicalUrl === candidate.canonicalUrl) {
      return true;
    }
    if (validGtin && existing.gtin && validateGtin(existing.gtin) === validGtin) {
      return true;
    }
    return false;
  });
}
function toInternationalImportProduct(item, supplierName, currencies) {
  const supplierPriceUsd = convertCurrency(item.supplierPrice, item.supplierCurrency, "USD", currencies);
  const shippingEval = evaluateRwandaShipping({
    destinationCountry: item.shippingDestination,
    shipsToDestination: item.rwandaShippingStatus !== "SHIPPING_UNAVAILABLE",
    shippingVerified: item.rwandaShippingStatus === "FREE_TO_RWANDA" || item.rwandaShippingStatus === "PAID_SHIPPING",
    shippingCost: item.shippingCost,
    shippingCurrency: item.shippingCurrency,
    freeShippingEligible: item.freeShippingEligible,
    freeShippingCondition: item.freeShippingCondition,
    freeShippingMinOrderUsd: item.freeShippingMinOrderUsd,
    freeShippingMinQuantity: item.freeShippingMinQuantity,
    supplierPriceUsd,
    carrierOrMethod: item.shippingMethod,
    deliveryRestrictions: item.deliveryRestrictions,
    estimatedDeliveryMinDays: item.estimatedDeliveryMinDays,
    estimatedDeliveryMaxDays: item.estimatedDeliveryMaxDays,
    lastVerifiedAt: item.lastCheckedAt
  });
  return {
    id: item.publishedProductId || `intl-sweep-${item.id}`,
    externalProductId: item.supplierProductId,
    supplierId: item.supplierId,
    supplierName,
    isDemo: false,
    title: item.title,
    description: item.description,
    imageUrl: item.imageUrl,
    images: item.images,
    categoryId: item.categoryId,
    categorySlug: item.categorySlug,
    categoryName: item.categoryName,
    originalPrice: item.displayedPrice,
    originalCurrency: item.displayedCurrency,
    supplierPrice: item.supplierPrice,
    supplierCurrency: item.supplierCurrency,
    markupPercent: item.markupPercent,
    markupAmount: item.markupAmount,
    displayedPrice: item.displayedPrice,
    affiliateCommissionRate: item.affiliateCommissionRate ?? null,
    affiliateCommissionAmount: item.affiliateCommissionAmount ?? null,
    fxRateUsed: item.fxRateUsed ?? null,
    fxConvertedAt: item.fxConvertedAt ?? item.lastCheckedAt,
    qualityScore: item.qualityScore ?? null,
    estimatedLandedCostUsd: item.estimatedLandedCostUsd ?? null,
    rwandaShippingStatus: item.rwandaShippingStatus,
    sellerName: item.sellerName,
    sellerRating: item.sellerRating,
    sku: item.sku,
    gtin: item.gtin,
    variants: item.variants,
    availableSizes: item.availableSizes,
    availableColors: item.availableColors,
    stockQuantity: item.stockQuantity,
    isSweepImported: true,
    isPublished: item.isPublished && item.importStatus === "published",
    productUrl: item.sourceUrl,
    affiliateUrl: item.affiliateUrl,
    availability: item.availability,
    rating: item.sellerRating,
    orderVolume: item.reviewCount ?? null,
    lastVerifiedAt: item.lastCheckedAt,
    shippingOptions: {
      [item.shippingDestination]: shippingEval.shippingOption
    }
  };
}
async function persistSweepStateToPostgres(input) {
  if (!isPostgresConfigured()) return;
  await withTransaction(async (client) => {
    if (input.config) {
      const c = input.config;
      await client.query(
        `UPDATE sweep_settings
         SET default_markup_percent = $1,
             rounding_mode = $2,
             category_markup_overrides_json = $3::jsonb,
             publishing_mode = $4,
             auto_publish_require_free_rwanda = $5,
             monitor_interval_minutes = $6,
             max_requests_per_minute = $7,
             engine_status = $8,
             discovery_interval_minutes = $9,
             products_per_run = $10,
             destination_country = $11,
             min_supplier_price_usd = $12,
             max_supplier_price_usd = $13,
             min_seller_rating = $14,
             min_review_count = $15,
             max_delivery_days = $16,
             last_discovery_at = $17,
             next_discovery_at = $18,
             last_discovery_error = $19,
             api_quota_remaining = $20,
             api_quota_reset_at = $21,
             scheduler_heartbeat_at = $22,
             updated_by = $23,
             products_per_category = $24,
             daily_api_request_limit = $25,
             daily_api_requests_used = $26,
             daily_quota_reset_at = $27,
             min_quality_score = $28,
             max_imported_products = $29,
             enable_duplicate_detection = $30,
             max_retry_attempts = $31,
             retry_backoff_minutes = $32,
             updated_at = NOW()
         WHERE id = 'default'`,
        [
          c.defaultMarkupPercent,
          c.roundingMode,
          JSON.stringify(c.categoryMarkupOverrides),
          c.publishingMode,
          c.autoPublishRequireFreeRwanda,
          c.monitorIntervalMinutes,
          c.maxRequestsPerMinute,
          c.engineStatus,
          c.discoveryIntervalMinutes,
          c.productsPerRun,
          c.destinationCountry,
          c.minSupplierPriceUsd,
          c.maxSupplierPriceUsd,
          c.minSellerRating,
          c.minReviewCount,
          c.maxDeliveryDays,
          c.lastDiscoveryAt,
          c.nextDiscoveryAt,
          c.lastDiscoveryError,
          c.apiQuotaRemaining,
          c.apiQuotaResetAt,
          c.schedulerHeartbeatAt,
          c.updatedBy,
          c.productsPerCategory,
          c.dailyApiRequestLimit,
          c.dailyApiRequestsUsed,
          c.dailyQuotaResetAt,
          c.minQualityScore,
          c.maxImportedProducts,
          c.enableDuplicateDetection,
          c.maxRetryAttempts,
          c.retryBackoffMinutes
        ]
      );
    }
    if (input.discoveryCategory) {
      const d = input.discoveryCategory;
      await client.query(
        `INSERT INTO discovery_categories (
           external_id, slug, name, aliexpress_category_id, markethub_category_slug,
           keywords, is_enabled, sort_order, last_discovered_at, last_item_count, last_free_rwanda_count
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT (slug) DO UPDATE SET
           name = EXCLUDED.name,
           aliexpress_category_id = EXCLUDED.aliexpress_category_id,
           markethub_category_slug = EXCLUDED.markethub_category_slug,
           keywords = EXCLUDED.keywords,
           is_enabled = EXCLUDED.is_enabled,
           sort_order = EXCLUDED.sort_order,
           last_discovered_at = COALESCE(EXCLUDED.last_discovered_at, discovery_categories.last_discovered_at),
           last_item_count = EXCLUDED.last_item_count,
           last_free_rwanda_count = EXCLUDED.last_free_rwanda_count,
           updated_at = NOW()`,
        [
          d.id,
          d.slug,
          d.name,
          d.aliexpressCategoryId,
          d.markethubCategorySlug,
          d.keywords,
          d.isEnabled,
          d.sortOrder,
          d.lastDiscoveredAt,
          d.lastItemCount,
          d.lastFreeRwandaCount
        ]
      );
    }
    if (input.discoveryRun) {
      const r = input.discoveryRun;
      await client.query(
        `INSERT INTO discovery_runs (
           external_id, worker_id, trigger_source, idempotency_key, status, lock_expires_at,
           categories_total, categories_completed, discovered_count, free_rwanda_count,
           rejected_shipping_count, imported_count, published_count, updated_count,
           unavailable_count, exception_count, duplicate_count, failed_count,
           error_message, logs_json, started_at, finished_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20::jsonb,$21,$22)
         ON CONFLICT (external_id) DO UPDATE SET
           status = EXCLUDED.status,
           lock_expires_at = EXCLUDED.lock_expires_at,
           categories_completed = EXCLUDED.categories_completed,
           discovered_count = EXCLUDED.discovered_count,
           free_rwanda_count = EXCLUDED.free_rwanda_count,
           rejected_shipping_count = EXCLUDED.rejected_shipping_count,
           imported_count = EXCLUDED.imported_count,
           published_count = EXCLUDED.published_count,
           updated_count = EXCLUDED.updated_count,
           unavailable_count = EXCLUDED.unavailable_count,
           exception_count = EXCLUDED.exception_count,
           duplicate_count = EXCLUDED.duplicate_count,
           failed_count = EXCLUDED.failed_count,
           error_message = EXCLUDED.error_message,
           logs_json = EXCLUDED.logs_json,
           finished_at = EXCLUDED.finished_at`,
        [
          r.id,
          r.workerId,
          r.triggerSource,
          r.idempotencyKey,
          r.status,
          r.lockExpiresAt,
          r.categoriesTotal,
          r.categoriesCompleted,
          r.discoveredCount,
          r.freeRwandaCount,
          r.rejectedShippingCount,
          r.importedCount,
          r.publishedCount,
          r.updatedCount,
          r.unavailableCount,
          r.exceptionCount,
          r.duplicateCount,
          r.failedCount,
          r.errorMessage,
          JSON.stringify(r.logs),
          r.startedAt,
          r.finishedAt
        ]
      );
    }
    if (input.job) {
      const j = input.job;
      await client.query(
        `INSERT INTO sweep_jobs (external_id, source_url, source_platform, source_type, status, connector_key, publish_mode, target_country, markup_percent, items_found, items_imported, duplicates_detected, free_rwanda_count, paid_shipping_count, failed_count, error_message, logs_json, actor_email, created_at, finished_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,$19,$20)
         ON CONFLICT (external_id) DO UPDATE SET status = EXCLUDED.status, items_found = EXCLUDED.items_found, items_imported = EXCLUDED.items_imported, duplicates_detected = EXCLUDED.duplicates_detected, free_rwanda_count = EXCLUDED.free_rwanda_count, paid_shipping_count = EXCLUDED.paid_shipping_count, failed_count = EXCLUDED.failed_count, error_message = EXCLUDED.error_message, logs_json = EXCLUDED.logs_json, finished_at = EXCLUDED.finished_at`,
        [
          j.id,
          j.sourceUrl,
          j.sourcePlatform,
          j.sourceType,
          j.status,
          j.connectorKey,
          j.publishMode,
          j.targetCountry,
          j.markupPercent,
          j.itemsFound,
          j.itemsImported,
          j.duplicatesDetected,
          j.freeRwandaCount,
          j.paidShippingCount,
          j.failedCount,
          j.errorMessage,
          JSON.stringify(j.logs),
          j.actorEmail,
          j.createdAt,
          j.finishedAt
        ]
      );
    }
    if (input.item) {
      const it = input.item;
      await client.query(
        `INSERT INTO sweep_imported_products (
           external_id, sweep_job_id, discovery_run_id, discovery_category_slug,
           supplier_id, supplier_platform, supplier_product_id, sku, gtin, canonical_url,
           title, description, image_url, images_json, category_id, category_slug, category_name,
           variants_json, available_sizes_json, available_colors_json,
           supplier_price, supplier_currency, markup_percent, markup_amount, displayed_price, displayed_currency, rounding_rule,
           seller_name, seller_rating, review_count, source_url, affiliate_url,
           availability, stock_quantity, rwanda_shipping_status, shipping_cost, shipping_currency, shipping_destination,
           free_shipping_eligible, free_shipping_condition, free_shipping_min_order_usd, free_shipping_min_qty,
           shipping_method, delivery_restrictions, estimated_delivery_min_days, estimated_delivery_max_days,
           shipping_evidence_json, import_status, is_published, is_duplicate, duplicate_of_id,
           validation_errors_json, failure_reason, rejection_reason, exception_reason,
           candidate_match_product_id, match_confidence, classification_confidence,
           markethub_product_id, markethub_listing_id,
           workflow_stage, quality_score, affiliate_commission_rate, affiliate_commission_amount,
           fx_rate_used, fx_converted_at, estimated_landed_cost_usd, retry_count,
           last_checked_at, published_product_id, created_at, updated_at
         ) VALUES (
           $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15,$16,$17,$18::jsonb,$19::jsonb,$20::jsonb,
           $21,$22,$23,$24,$25,$26,$27,$28,$29,$30,$31,$32,$33,$34,$35,$36,$37,$38,$39,$40,$41,$42,$43,$44,$45,$46,
           $47::jsonb,$48,$49,$50,$51,$52::jsonb,$53,$54,$55,$56,$57,$58,$59,$60,
           $61,$62,$63,$64,$65,$66,$67,$68,
           $69,$70,$71,$72
         )
         ON CONFLICT (external_id) DO UPDATE SET
           title = EXCLUDED.title,
           description = EXCLUDED.description,
           category_id = EXCLUDED.category_id,
           category_slug = EXCLUDED.category_slug,
           category_name = EXCLUDED.category_name,
           supplier_price = EXCLUDED.supplier_price,
           markup_percent = EXCLUDED.markup_percent,
           markup_amount = EXCLUDED.markup_amount,
           displayed_price = EXCLUDED.displayed_price,
           availability = EXCLUDED.availability,
           stock_quantity = EXCLUDED.stock_quantity,
           rwanda_shipping_status = EXCLUDED.rwanda_shipping_status,
           shipping_cost = EXCLUDED.shipping_cost,
           free_shipping_eligible = EXCLUDED.free_shipping_eligible,
           shipping_evidence_json = EXCLUDED.shipping_evidence_json,
           import_status = EXCLUDED.import_status,
           is_published = EXCLUDED.is_published,
           validation_errors_json = EXCLUDED.validation_errors_json,
           rejection_reason = EXCLUDED.rejection_reason,
           exception_reason = EXCLUDED.exception_reason,
           candidate_match_product_id = EXCLUDED.candidate_match_product_id,
           match_confidence = EXCLUDED.match_confidence,
           classification_confidence = EXCLUDED.classification_confidence,
           markethub_product_id = EXCLUDED.markethub_product_id,
           markethub_listing_id = EXCLUDED.markethub_listing_id,
           workflow_stage = EXCLUDED.workflow_stage,
           quality_score = EXCLUDED.quality_score,
           affiliate_commission_rate = EXCLUDED.affiliate_commission_rate,
           affiliate_commission_amount = EXCLUDED.affiliate_commission_amount,
           fx_rate_used = EXCLUDED.fx_rate_used,
           fx_converted_at = EXCLUDED.fx_converted_at,
           estimated_landed_cost_usd = EXCLUDED.estimated_landed_cost_usd,
           retry_count = EXCLUDED.retry_count,
           last_checked_at = EXCLUDED.last_checked_at,
           published_product_id = EXCLUDED.published_product_id,
           updated_at = EXCLUDED.updated_at`,
        [
          it.id,
          it.sweepJobId,
          it.discoveryRunId ?? null,
          it.discoveryCategorySlug ?? null,
          it.supplierId,
          it.supplierPlatform,
          it.supplierProductId,
          it.sku,
          it.gtin,
          it.canonicalUrl,
          it.title,
          it.description,
          it.imageUrl,
          JSON.stringify(it.images),
          it.categoryId,
          it.categorySlug,
          it.categoryName,
          JSON.stringify(it.variants),
          JSON.stringify(it.availableSizes),
          JSON.stringify(it.availableColors),
          it.supplierPrice,
          it.supplierCurrency,
          it.markupPercent,
          it.markupAmount,
          it.displayedPrice,
          it.displayedCurrency,
          it.roundingRule,
          it.sellerName,
          it.sellerRating,
          it.reviewCount ?? null,
          it.sourceUrl,
          it.affiliateUrl,
          it.availability,
          it.stockQuantity,
          it.rwandaShippingStatus,
          it.shippingCost,
          it.shippingCurrency,
          it.shippingDestination,
          it.freeShippingEligible,
          it.freeShippingCondition,
          it.freeShippingMinOrderUsd,
          it.freeShippingMinQuantity,
          it.shippingMethod,
          it.deliveryRestrictions,
          it.estimatedDeliveryMinDays,
          it.estimatedDeliveryMaxDays,
          it.shippingEvidence ? JSON.stringify(it.shippingEvidence) : null,
          it.importStatus,
          it.isPublished,
          it.isDuplicate,
          it.duplicateOfId,
          JSON.stringify(it.validationErrors),
          it.failureReason,
          it.rejectionReason ?? null,
          it.exceptionReason ?? null,
          it.candidateMatchProductId ?? null,
          it.matchConfidence ?? null,
          it.classificationConfidence ?? null,
          it.markethubProductId ?? null,
          it.markethubListingId ?? null,
          it.workflowStage ?? null,
          it.qualityScore ?? null,
          it.affiliateCommissionRate ?? null,
          it.affiliateCommissionAmount ?? null,
          it.fxRateUsed ?? null,
          it.fxConvertedAt ?? null,
          it.estimatedLandedCostUsd ?? null,
          it.retryCount ?? 0,
          it.lastCheckedAt,
          it.publishedProductId,
          it.createdAt,
          it.updatedAt
        ]
      );
    }
    if (input.alert) {
      const a = input.alert;
      await client.query(
        `INSERT INTO sweep_monitor_alerts (external_id, imported_product_id, product_title, alert_type, previous_value, next_value, message, resolved, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          a.id,
          a.importedProductId,
          a.productTitle,
          a.alertType,
          a.previousValue,
          a.nextValue,
          a.message,
          a.resolved,
          a.createdAt
        ]
      );
    }
    if (input.historyEntry) {
      const h = input.historyEntry;
      await client.query(
        `INSERT INTO sweep_price_history (external_id, imported_product_id, supplier_price, displayed_price, currency_code, rwanda_shipping_status, shipping_cost, availability, note, recorded_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          h.id,
          h.importedProductId,
          h.supplierPrice,
          h.displayedPrice,
          h.currencyCode,
          h.rwandaShippingStatus,
          h.shippingCost,
          h.availability,
          h.note,
          h.recordedAt
        ]
      );
    }
    if (input.publicationHistoryEntry) {
      const ph = input.publicationHistoryEntry;
      await client.query(
        `INSERT INTO publication_history (external_id, sweep_item_id, markethub_product_id, markethub_listing_id, action, reason, actor, created_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          ph.id,
          ph.sweepItemId,
          ph.markethubProductId,
          ph.markethubListingId,
          ph.action,
          ph.reason,
          ph.actor,
          ph.createdAt
        ]
      );
    }
    if (input.supplierStatusHistoryEntry) {
      const sh = input.supplierStatusHistoryEntry;
      await client.query(
        `INSERT INTO supplier_status_history (external_id, supplier_id, sweep_item_id, previous_status, next_status, previous_shipping_status, next_shipping_status, note, recorded_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
         ON CONFLICT (external_id) DO NOTHING`,
        [
          sh.id,
          sh.supplierId,
          sh.sweepItemId,
          sh.previousStatus,
          sh.nextStatus,
          sh.previousShippingStatus,
          sh.nextShippingStatus,
          sh.note,
          sh.recordedAt
        ]
      );
    }
    if (input.workerLock) {
      const { action, lock } = input.workerLock;
      if (action === "release") {
        await client.query(
          `DELETE FROM worker_locks WHERE lock_name = $1 AND worker_id = $2`,
          [lock.lockName, lock.workerId]
        );
      } else if (action === "renew") {
        await client.query(
          `UPDATE worker_locks
           SET expires_at = $3,
               metadata_json = $4::jsonb
           WHERE lock_name = $1
             AND worker_id = $2`,
          [
            lock.lockName,
            lock.workerId,
            lock.expiresAt,
            JSON.stringify({ runId: lock.runId ?? null })
          ]
        );
      } else {
        await client.query(
          `INSERT INTO worker_locks (lock_name, worker_id, acquired_at, expires_at, metadata_json)
           VALUES ($1,$2,$3,$4,$5::jsonb)
           ON CONFLICT (lock_name) DO UPDATE SET
             worker_id = EXCLUDED.worker_id,
             acquired_at = EXCLUDED.acquired_at,
             expires_at = EXCLUDED.expires_at,
             metadata_json = EXCLUDED.metadata_json
           WHERE worker_locks.worker_id = EXCLUDED.worker_id OR worker_locks.expires_at <= NOW()`,
          [
            lock.lockName,
            lock.workerId,
            lock.acquiredAt,
            lock.expiresAt,
            JSON.stringify({ runId: lock.runId ?? null })
          ]
        );
      }
    }
    if (input.deletedItemId) {
      await client.query(`DELETE FROM sweep_imported_products WHERE external_id = $1`, [input.deletedItemId]);
    }
  });
}
async function runAutonomousDiscoveryCycle(input) {
  const { store, currencies, workerId, triggerSource } = input;
  const getNowMs = input.now ?? (() => Date.now());
  const lockTtlMs = Math.max(3e4, input.lockTtlMs ?? 3e5);
  const nowIso = new Date(getNowMs()).toISOString();
  const creds = inspectAliExpressAutonomousCredentials();
  if (!creds.allCredentialsConfigured) {
    const errMsg = `AliExpress Affiliate API credentials missing (${creds.missingEnvVars.join(", ")}). Autonomous discovery halted without fabricating products.`;
    const nextConfig2 = store.updateSweepConfig(
      {
        engineStatus: "NEEDS_CONFIGURATION",
        lastDiscoveryError: errMsg,
        schedulerHeartbeatAt: nowIso
      },
      workerId
    );
    await persistSweepStateToPostgres({ config: nextConfig2 });
    return {
      ok: false,
      status: "awaiting_credentials",
      run: null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: creds.missingEnvVars,
      message: errMsg
    };
  }
  const currentConfig = store.getSweepConfig();
  if (currentConfig.engineStatus === "PAUSED" && !input.force) {
    return {
      ok: true,
      status: "paused",
      run: null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: [],
      message: "Autonomous discovery engine is currently paused."
    };
  }
  const allDiscoveryCategories = store.getDiscoveryCategories().filter((c) => c.isEnabled);
  const selectedCategories = input.categorySlugs && input.categorySlugs.length > 0 ? allDiscoveryCategories.filter(
    (c) => input.categorySlugs.includes(c.slug) || input.categorySlugs.includes(c.id)
  ) : allDiscoveryCategories;
  if (selectedCategories.length === 0) {
    return {
      ok: true,
      status: "completed",
      run: null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: [],
      message: "No enabled discovery categories configured."
    };
  }
  const idempotencyKey = input.idempotencyKey?.trim() || `auto-${triggerSource}-${Math.floor(getNowMs() / 6e4)}-${selectedCategories.length}`;
  const nowMs = getNowMs();
  const quotaResetMs = currentConfig.dailyQuotaResetAt ? Date.parse(currentConfig.dailyQuotaResetAt) : 0;
  const dailyApiLimit = currentConfig.dailyApiRequestLimit ?? 2e3;
  let dailyRequestsUsed = quotaResetMs && quotaResetMs > nowMs ? currentConfig.dailyApiRequestsUsed ?? 0 : 0;
  const dailyQuotaResetAt = quotaResetMs && quotaResetMs > nowMs ? currentConfig.dailyQuotaResetAt : new Date(nowMs + 864e5).toISOString();
  if (dailyRequestsUsed >= dailyApiLimit) {
    const quotaErr = `Daily AliExpress API request limit reached (${dailyRequestsUsed}/${dailyApiLimit}). Waiting until ${dailyQuotaResetAt}.`;
    const cfg = store.updateSweepConfig(
      {
        dailyApiRequestsUsed: dailyRequestsUsed,
        dailyQuotaResetAt,
        lastDiscoveryError: quotaErr,
        schedulerHeartbeatAt: nowIso
      },
      workerId
    );
    await persistSweepStateToPostgres({ config: cfg });
    return {
      ok: false,
      status: "rate_limited",
      run: null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: [],
      message: quotaErr
    };
  }
  const localLockBefore = store.getWorkerLock("autonomous_discovery_worker", nowMs);
  const callerHeldLock = Boolean(localLockBefore && localLockBefore.workerId === workerId);
  if (isPostgresConfigured()) {
    const nowPgIso = new Date(nowMs).toISOString();
    await withTransaction(async (client) => {
      await client.query(
        `UPDATE discovery_runs
         SET status = 'failed',
             error_message = COALESCE(error_message, 'Worker lock expired before completion; recovered automatically.'),
             finished_at = NOW()
         WHERE status = 'running' AND lock_expires_at <= $1`,
        [nowPgIso]
      );
      await client.query(`DELETE FROM worker_locks WHERE expires_at <= $1`, [nowPgIso]).catch(() => void 0);
    });
    const pgLockAcquire = await acquirePersistentWorkerLock({
      store,
      ownerId: workerId,
      ttlMs: lockTtlMs,
      nowMs
    });
    if (!pgLockAcquire.acquired) {
      return {
        ok: false,
        status: "skipped_locked",
        run: null,
        discoveredCount: 0,
        freeRwandaCount: 0,
        rejectedShippingCount: 0,
        importedCount: 0,
        publishedCount: 0,
        updatedCount: 0,
        exceptionCount: 0,
        duplicateCount: 0,
        failedCount: 0,
        missingEnvVars: [],
        message: `Another worker holds the PostgreSQL discovery lock (${pgLockAcquire.lock.workerId}).`
      };
    }
  }
  const lockRes = store.tryAcquireDiscoveryLock({
    workerId,
    triggerSource,
    idempotencyKey,
    categoriesTotal: selectedCategories.length,
    lockTtlMs,
    nowMs
  });
  if (!lockRes.acquired || !lockRes.run) {
    if (isPostgresConfigured() && !callerHeldLock) {
      await releasePersistentWorkerLock({ store, ownerId: workerId }).catch(() => void 0);
    }
    return {
      ok: false,
      status: "skipped_locked",
      run: lockRes.existingRun ?? null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: [],
      message: `Skipped overlapping run: lock already held (${lockRes.existingRun?.id ?? "duplicate idempotencyKey"}).`
    };
  }
  const run = lockRes.run;
  const workerLockRes = store.acquireWorkerLock({
    ownerId: workerId,
    ttlMs: lockTtlMs,
    runId: run.id,
    nowMs
  });
  try {
    await persistSweepStateToPostgres({
      discoveryRun: run,
      workerLock: workerLockRes.acquired ? { action: "upsert", lock: workerLockRes.lock } : void 0
    });
  } catch (pgLockErr) {
    store.updateDiscoveryRun(run.id, {
      status: "failed",
      errorMessage: pgLockErr instanceof Error ? pgLockErr.message : "PostgreSQL lock conflict.",
      finishedAt: new Date(getNowMs()).toISOString()
    });
    if (!callerHeldLock) {
      await releasePersistentWorkerLock({ store, ownerId: workerId }).catch(() => void 0);
    }
    return {
      ok: false,
      status: "skipped_locked",
      run: null,
      discoveredCount: 0,
      freeRwandaCount: 0,
      rejectedShippingCount: 0,
      importedCount: 0,
      publishedCount: 0,
      updatedCount: 0,
      exceptionCount: 0,
      duplicateCount: 0,
      failedCount: 0,
      missingEnvVars: [],
      message: "Another worker holds the PostgreSQL discovery lock."
    };
  }
  const logs = [...run.logs];
  const canonicalCategories = await listCanonicalCategories(input.explicitDevDb);
  let canonicalProducts = await listCanonicalProductsForMatching(input.explicitDevDb);
  const aliExpressSupplier = store.getSupplierById("sup-aliexpress");
  const rwCountryConfig = store.getCountryConfig("RW");
  let categoriesCompleted = 0;
  let discoveredCount = 0;
  let freeRwandaCount = 0;
  let rejectedShippingCount = 0;
  let importedCount = 0;
  let publishedCount = 0;
  let updatedCount = 0;
  const unavailableCount = 0;
  let exceptionCount = 0;
  let duplicateCount = 0;
  let failedCount = 0;
  let quotaRemaining = currentConfig.apiQuotaRemaining;
  let rateLimitedHit = false;
  let lockLost = false;
  let lastError = null;
  const checkpointCategoryProgress = async (updatedDcat) => {
    const checkpointNowMs = getNowMs();
    const renewal = await renewPersistentWorkerLock({
      store,
      ownerId: workerId,
      ttlMs: lockTtlMs,
      runId: run.id,
      nowMs: checkpointNowMs
    });
    if (!renewal.renewed || !renewal.lock) {
      lockLost = true;
      failedCount += 1;
      lastError = renewal.reason || `Worker "${workerId}" lost discovery lock ownership at checkpoint; aborting safely.`;
      logs.push({
        timestamp: new Date(checkpointNowMs).toISOString(),
        level: "error",
        message: lastError
      });
      return false;
    }
    const checkpointRun = store.updateDiscoveryRun(run.id, {
      lockExpiresAt: renewal.lock.expiresAt,
      categoriesCompleted,
      discoveredCount,
      freeRwandaCount,
      rejectedShippingCount,
      importedCount,
      publishedCount,
      updatedCount,
      unavailableCount,
      exceptionCount,
      duplicateCount,
      failedCount,
      logs
    });
    if (updatedDcat || checkpointRun) {
      await persistSweepStateToPostgres({
        discoveryCategory: updatedDcat ?? void 0,
        discoveryRun: checkpointRun ?? void 0
      });
    }
    return true;
  };
  const activeGenuineImportsCount = () => store.getSweepItems().filter(
    (i) => !i.isDuplicate && i.supplierId !== "sup-demo-intl" && i.importStatus !== "rejected" && i.importStatus !== "rejected_shipping"
  ).length;
  const perCategoryLimit = Math.max(
    1,
    Math.min(
      50,
      currentConfig.productsPerCategory || Math.ceil(currentConfig.productsPerRun / Math.max(1, selectedCategories.length))
    )
  );
  const maxImportedProducts = currentConfig.maxImportedProducts ?? 500;
  const minQualityScore = currentConfig.minQualityScore ?? 0.45;
  try {
    for (const dcat of selectedCategories) {
      if (discoveredCount >= currentConfig.productsPerRun) {
        break;
      }
      const remainingApiBudget = Math.max(0, dailyApiLimit - dailyRequestsUsed);
      if (remainingApiBudget <= 0) {
        rateLimitedHit = true;
        lastError = `Daily AliExpress API request limit (${dailyApiLimit}) reached mid-run.`;
        logs.push({
          timestamp: new Date(getNowMs()).toISOString(),
          level: "warn",
          message: lastError
        });
        break;
      }
      const catCheckIso = new Date(getNowMs()).toISOString();
      const runBudgetLeft = Math.max(1, currentConfig.productsPerRun - discoveredCount);
      const categoryTargetCount = Math.min(perCategoryLimit, runBudgetLeft);
      const discoveryRes = await discoverAliExpressProductsForCategory({
        aliexpressCategoryId: dcat.aliexpressCategoryId,
        keywords: dcat.keywords,
        destinationCountry: currentConfig.destinationCountry ?? "RW",
        pageNo: 1,
        pageSize: Math.min(50, categoryTargetCount),
        maxProducts: categoryTargetCount,
        minSupplierPriceUsd: currentConfig.minSupplierPriceUsd,
        maxSupplierPriceUsd: currentConfig.maxSupplierPriceUsd,
        remainingApiBudget,
        fetchImpl: input.fetchImpl
      });
      dailyRequestsUsed += discoveryRes.apiCallsMade;
      if (discoveryRes.quotaRemaining !== null) {
        quotaRemaining = discoveryRes.quotaRemaining;
      }
      if (!discoveryRes.ok) {
        failedCount += 1;
        lastError = discoveryRes.message;
        logs.push({
          timestamp: catCheckIso,
          level: discoveryRes.rateLimited ? "warn" : "error",
          message: `[${dcat.name}] ${discoveryRes.message}`
        });
        if (discoveryRes.rateLimited) {
          rateLimitedHit = true;
          break;
        }
        categoriesCompleted += 1;
        const lockKept2 = await checkpointCategoryProgress(null);
        if (!lockKept2) break;
        continue;
      }
      let catFreeCount = 0;
      const catTotal = discoveryRes.candidates.length;
      discoveredCount += catTotal;
      for (const candidate of discoveryRes.candidates) {
        const p = candidate.product;
        const itemNow = (/* @__PURE__ */ new Date()).toISOString();
        const canonicalUrl = canonicalizeProductUrl(p.productUrl);
        if (currentConfig.minSellerRating !== null && p.rating !== null && p.rating < currentConfig.minSellerRating) {
          continue;
        }
        if (currentConfig.minReviewCount !== null && p.reviewCount !== null && p.reviewCount < currentConfig.minReviewCount) {
          continue;
        }
        const existingItems = store.getSweepItems();
        const duplicateMatch = currentConfig.enableDuplicateDetection !== false ? findDuplicateSweepItem(existingItems, {
          supplierId: "sup-aliexpress",
          supplierProductId: p.externalProductId,
          canonicalUrl,
          gtin: p.gtin
        }) : void 0;
        const supplierPriceUsd = convertCurrency(p.originalPrice, p.originalCurrency, "USD", currencies);
        const shipEval = evaluateRwandaShipping({
          destinationCountry: currentConfig.destinationCountry ?? "RW",
          shipsToDestination: candidate.shippingOption.shipsToDestination,
          shippingVerified: candidate.shippingOption.shippingVerified,
          shippingCost: candidate.shippingOption.shippingCost,
          shippingCurrency: candidate.shippingOption.shippingCurrency,
          freeShippingEligible: candidate.shippingOption.freeShippingEligible,
          freeShippingCondition: candidate.shippingOption.freeShippingCondition,
          freeShippingMinOrderUsd: candidate.shippingOption.freeShippingMinOrderUsd,
          freeShippingMinQuantity: candidate.shippingOption.freeShippingMinQuantity,
          supplierPriceUsd,
          carrierOrMethod: candidate.shippingOption.carrierOrMethod,
          deliveryRestrictions: candidate.shippingOption.deliveryRestrictions,
          estimatedDeliveryMinDays: candidate.shippingOption.estimatedDeliveryMinDays,
          estimatedDeliveryMaxDays: candidate.shippingOption.estimatedDeliveryMaxDays,
          lastVerifiedAt: itemNow
        });
        const computedQuality = computeProductQualityScore({
          title: p.title,
          description: p.description,
          imageUrl: p.imageUrl,
          rating: p.rating,
          reviewCount: p.reviewCount,
          orderVolume: p.orderVolume,
          availability: p.availability,
          variantsCount: p.variants.length
        });
        if (duplicateMatch) {
          duplicateCount += 1;
          const nextMarkup = resolveEffectiveMarkupPercent({
            config: currentConfig,
            categorySlug: duplicateMatch.categorySlug,
            categoryId: duplicateMatch.categoryId
          });
          const nextPricing = calculateSweepPricing({
            supplierPrice: p.originalPrice,
            supplierCurrency: p.originalCurrency,
            currencies,
            markupPercent: nextMarkup,
            roundingMode: currentConfig.roundingMode
          });
          const priceMoved = Math.abs(nextPricing.supplierPrice - duplicateMatch.supplierPrice) >= 0.01;
          const shipChanged = shipEval.status !== duplicateMatch.rwandaShippingStatus;
          if (priceMoved || shipChanged || p.availability !== duplicateMatch.availability) {
            updatedCount += 1;
            const nextPublished = duplicateMatch.isPublished && p.availability !== "out_of_stock" && p.availability !== "unavailable" && shipEval.status !== "SHIPPING_UNAVAILABLE" && (!currentConfig.autoPublishRequireFreeRwanda || shipEval.status === "FREE_TO_RWANDA");
            const commRate2 = p.affiliateCommissionRate ?? duplicateMatch.affiliateCommissionRate ?? null;
            const commAmount2 = commRate2 !== null ? Number((nextPricing.supplierPrice * commRate2 / 100).toFixed(2)) : null;
            const updatedExisting = {
              ...duplicateMatch,
              supplierPrice: nextPricing.supplierPrice,
              supplierCurrency: nextPricing.supplierCurrency,
              markupAmount: nextPricing.markupAmount,
              displayedPrice: nextPricing.displayedPrice,
              fxRateUsed: nextPricing.fxRateUsed,
              fxConvertedAt: nextPricing.fxConvertedAt,
              qualityScore: computedQuality,
              affiliateCommissionRate: commRate2,
              affiliateCommissionAmount: commAmount2,
              availability: p.availability,
              stockQuantity: p.stockQuantity,
              rwandaShippingStatus: shipEval.status,
              shippingCost: shipEval.shippingOption.shippingCost,
              shippingCurrency: shipEval.shippingOption.shippingCurrency,
              freeShippingEligible: shipEval.freeShippingEligible,
              shippingEvidence: candidate.shippingEvidence,
              isPublished: nextPublished,
              workflowStage: nextPublished ? "PUBLISHED" : shipEval.status === "SHIPPING_UNAVAILABLE" || shipEval.status !== "FREE_TO_RWANDA" && currentConfig.autoPublishRequireFreeRwanda ? "REJECTED" : duplicateMatch.workflowStage,
              importStatus: nextPublished ? "published" : shipEval.status !== "FREE_TO_RWANDA" && currentConfig.autoPublishRequireFreeRwanda ? "rejected_shipping" : duplicateMatch.importStatus,
              rejectionReason: shipEval.status !== "FREE_TO_RWANDA" && currentConfig.autoPublishRequireFreeRwanda ? shipEval.reason : null,
              lastCheckedAt: itemNow,
              updatedAt: itemNow
            };
            if (updatedExisting.isPublished && updatedExisting.importStatus === "published") {
              const unified = await syncUnifiedCatalogItem({
                item: updatedExisting,
                currencies,
                matchedCanonicalProductId: updatedExisting.markethubProductId,
                explicitDevDb: input.explicitDevDb
              });
              updatedExisting.markethubProductId = unified.productId;
              updatedExisting.markethubListingId = unified.listingId;
              store.upsertPublishedSweepProduct(
                toInternationalImportProduct(
                  updatedExisting,
                  aliExpressSupplier?.name ?? "AliExpress Affiliate (Official IOP API)",
                  currencies
                )
              );
            } else if (duplicateMatch.isPublished) {
              if (updatedExisting.publishedProductId) {
                store.removePublishedSweepProduct(updatedExisting.publishedProductId);
              }
              await deactivateUnifiedCatalogItem({
                item: updatedExisting,
                reason: shipEval.reason,
                explicitDevDb: input.explicitDevDb
              });
            }
            const statusHist = {
              id: uid("sst"),
              supplierId: updatedExisting.supplierId,
              sweepItemId: updatedExisting.id,
              previousStatus: duplicateMatch.availability,
              nextStatus: updatedExisting.availability,
              previousShippingStatus: duplicateMatch.rwandaShippingStatus,
              nextShippingStatus: updatedExisting.rwandaShippingStatus,
              note: `Discovery refresh: price ${duplicateMatch.supplierPrice} -> ${updatedExisting.supplierPrice} ${updatedExisting.supplierCurrency}`,
              recordedAt: itemNow
            };
            store.appendSupplierStatusHistory(statusHist);
            store.upsertSweepItem(updatedExisting);
            await persistSweepStateToPostgres({ item: updatedExisting, supplierStatusHistoryEntry: statusHist });
          }
          continue;
        }
        if (activeGenuineImportsCount() >= maxImportedProducts) {
          logs.push({
            timestamp: itemNow,
            level: "warn",
            message: `Reached maxImportedProducts cap (${maxImportedProducts}); skipping additional new products.`
          });
          break;
        }
        if (currentConfig.maxDeliveryDays !== null && shipEval.shippingOption.estimatedDeliveryMaxDays !== null && shipEval.shippingOption.estimatedDeliveryMaxDays > currentConfig.maxDeliveryDays) {
          rejectedShippingCount += 1;
          continue;
        }
        const classification = await classifyDiscoveredProduct({
          title: p.title,
          description: p.description,
          supplierCategoryHint: candidate.categoryNameHint,
          mappedMarketHubCategorySlug: dcat.markethubCategorySlug,
          categories: canonicalCategories
        });
        const markupPercent = resolveEffectiveMarkupPercent({
          config: currentConfig,
          categorySlug: classification.categorySlug,
          categoryId: classification.categoryId
        });
        const pricing = calculateSweepPricing({
          supplierPrice: p.originalPrice,
          supplierCurrency: p.originalCurrency,
          currencies,
          markupPercent,
          roundingMode: currentConfig.roundingMode
        });
        const isFreeRwanda = shipEval.status === "FREE_TO_RWANDA";
        const isCommercialShippingAllowed = isFreeRwanda || !currentConfig.autoPublishRequireFreeRwanda && (shipEval.status === "PAID_SHIPPING" || shipEval.status === "SHIPPING_UNVERIFIED");
        if (isFreeRwanda) {
          freeRwandaCount += 1;
          catFreeCount += 1;
        } else {
          rejectedShippingCount += 1;
        }
        const matchOutcome = isCommercialShippingAllowed ? matchAgainstUnifiedCatalog({
          title: p.title,
          gtin: p.gtin,
          imageUrl: p.imageUrl,
          existingProducts: canonicalProducts
        }) : { kind: "no_match", matchedProduct: null, confidence: 0, reason: "" };
        const commRate = p.affiliateCommissionRate ?? null;
        const commAmount = commRate !== null ? Number((pricing.supplierPrice * commRate / 100).toFixed(2)) : null;
        const newItemId = uid("swp");
        const built = {
          id: newItemId,
          sweepJobId: run.id,
          discoveryRunId: run.id,
          discoveryCategorySlug: dcat.slug,
          supplierId: "sup-aliexpress",
          supplierPlatform: "aliexpress",
          supplierProductId: p.externalProductId,
          sku: p.sku,
          gtin: p.gtin,
          canonicalUrl,
          title: p.title,
          description: p.description,
          imageUrl: p.imageUrl,
          images: p.images,
          categoryId: classification.categoryId,
          categorySlug: classification.categorySlug,
          categoryName: classification.categoryName,
          variants: p.variants,
          availableSizes: [],
          availableColors: [],
          supplierPrice: pricing.supplierPrice,
          supplierCurrency: pricing.supplierCurrency,
          markupPercent: pricing.markupPercent,
          markupAmount: pricing.markupAmount,
          displayedPrice: pricing.displayedPrice,
          displayedCurrency: pricing.displayedCurrency,
          roundingRule: pricing.roundingRule,
          fxRateUsed: pricing.fxRateUsed,
          fxConvertedAt: pricing.fxConvertedAt,
          qualityScore: computedQuality,
          affiliateCommissionRate: commRate,
          affiliateCommissionAmount: commAmount,
          estimatedLandedCostUsd: null,
          workflowStage: "DISCOVERED",
          retryCount: 0,
          sellerName: p.sellerName || "AliExpress Verified Seller",
          sellerRating: p.rating,
          reviewCount: p.reviewCount,
          sourceUrl: p.productUrl,
          affiliateUrl: p.affiliateUrl,
          availability: p.availability,
          stockQuantity: p.stockQuantity,
          rwandaShippingStatus: shipEval.status,
          shippingCost: shipEval.shippingOption.shippingCost,
          shippingCurrency: shipEval.shippingOption.shippingCurrency,
          shippingDestination: currentConfig.destinationCountry ?? "RW",
          freeShippingEligible: shipEval.freeShippingEligible,
          freeShippingCondition: shipEval.shippingOption.freeShippingCondition,
          freeShippingMinOrderUsd: shipEval.shippingOption.freeShippingMinOrderUsd,
          freeShippingMinQuantity: shipEval.shippingOption.freeShippingMinQuantity ?? null,
          shippingMethod: shipEval.shippingOption.carrierOrMethod,
          deliveryRestrictions: shipEval.shippingOption.deliveryRestrictions ?? null,
          estimatedDeliveryMinDays: shipEval.shippingOption.estimatedDeliveryMinDays,
          estimatedDeliveryMaxDays: shipEval.shippingOption.estimatedDeliveryMaxDays,
          shippingEvidence: candidate.shippingEvidence,
          importStatus: "pending_review",
          isPublished: false,
          isDuplicate: false,
          duplicateOfId: null,
          validationErrors: [],
          failureReason: null,
          rejectionReason: null,
          exceptionReason: null,
          candidateMatchProductId: matchOutcome.matchedProduct?.id ?? null,
          matchConfidence: matchOutcome.confidence > 0 ? matchOutcome.confidence : null,
          classificationConfidence: classification.confidence,
          markethubProductId: matchOutcome.kind === "exact_match" ? matchOutcome.matchedProduct?.id ?? null : null,
          markethubListingId: null,
          lastCheckedAt: itemNow,
          publishedProductId: null,
          createdAt: itemNow,
          updatedAt: itemNow
        };
        if (rwCountryConfig) {
          const previewProduct = toInternationalImportProduct(
            built,
            aliExpressSupplier?.name ?? "AliExpress Affiliate (Official IOP API)",
            currencies
          );
          const rwShip = previewProduct.shippingOptions.RW;
          if (rwShip) {
            const landed = calculateInternationalLandedCost({
              product: previewProduct,
              shipping: rwShip,
              countryConfig: rwCountryConfig,
              displayCurrency: "USD",
              currencies
            });
            built.estimatedLandedCostUsd = landed.totalIndicativeCostConverted;
          }
        }
        if (shipEval.status === "SHIPPING_UNAVAILABLE" || shipEval.status === "PAID_SHIPPING" && currentConfig.autoPublishRequireFreeRwanda) {
          built.importStatus = "rejected_shipping";
          built.workflowStage = "REJECTED";
          built.isPublished = false;
          built.rejectionReason = candidate.shippingEvidence.reason;
          built.validationErrors = [candidate.shippingEvidence.reason];
          const rejPubHist = {
            id: uid("pubh"),
            sweepItemId: built.id,
            markethubProductId: built.markethubProductId ?? null,
            markethubListingId: built.markethubListingId ?? null,
            action: "rejected",
            reason: candidate.shippingEvidence.reason,
            actor: workerId,
            createdAt: itemNow
          };
          store.upsertSweepItem(built);
          store.appendPublicationHistory(rejPubHist);
          await persistSweepStateToPostgres({ item: built, publicationHistoryEntry: rejPubHist });
          continue;
        }
        importedCount += 1;
        if (shipEval.status === "SHIPPING_UNVERIFIED" && currentConfig.autoPublishRequireFreeRwanda) {
          built.importStatus = "pending_review";
          built.workflowStage = "REVIEW_REQUIRED";
          built.isPublished = false;
          built.freeShippingEligible = false;
          built.validationErrors = [candidate.shippingEvidence.reason];
          built.exceptionReason = "Rwanda shipping could not be verified by supplier API (shipping method unavailable or unconfirmed); held out of auto-publish without claiming free shipping.";
          const unvPubHist = {
            id: uid("pubh"),
            sweepItemId: built.id,
            markethubProductId: built.markethubProductId ?? null,
            markethubListingId: built.markethubListingId ?? null,
            action: "held_shipping_unverified",
            reason: built.exceptionReason,
            actor: workerId,
            createdAt: itemNow
          };
          store.upsertSweepItem(built);
          store.appendPublicationHistory(unvPubHist);
          await persistSweepStateToPostgres({ item: built, publicationHistoryEntry: unvPubHist });
          continue;
        }
        if (computedQuality < minQualityScore || classification.uncertain || matchOutcome.kind === "ambiguous_match") {
          built.importStatus = "exception_review";
          built.workflowStage = "REVIEW_REQUIRED";
          built.isPublished = false;
          built.exceptionReason = computedQuality < minQualityScore ? `Product quality score (${computedQuality}) below threshold (${minQualityScore}).` : classification.uncertain ? classification.reason : matchOutcome.reason;
          const excPubHist = {
            id: uid("pubh"),
            sweepItemId: built.id,
            markethubProductId: built.markethubProductId ?? null,
            markethubListingId: built.markethubListingId ?? null,
            action: "exception_queued",
            reason: built.exceptionReason,
            actor: workerId,
            createdAt: itemNow
          };
          exceptionCount += 1;
          store.upsertSweepItem(built);
          store.appendPublicationHistory(excPubHist);
          await persistSweepStateToPostgres({ item: built, publicationHistoryEntry: excPubHist });
          continue;
        }
        let pubHistEntry;
        if (currentConfig.publishingMode === "AUTO_PUBLISH") {
          const elig = validateAutoPublishEligibility(built, currentConfig);
          if (elig.eligible) {
            built.importStatus = "published";
            built.workflowStage = "PUBLISHED";
            built.isPublished = true;
            built.publishedProductId = `intl-sweep-${built.id}`;
            const unified = await syncUnifiedCatalogItem({
              item: built,
              currencies,
              matchedCanonicalProductId: built.markethubProductId,
              explicitDevDb: input.explicitDevDb
            });
            built.markethubProductId = unified.productId;
            built.markethubListingId = unified.listingId;
            store.upsertPublishedSweepProduct(
              toInternationalImportProduct(
                built,
                aliExpressSupplier?.name ?? "AliExpress Affiliate (Official IOP API)",
                currencies
              )
            );
            publishedCount += 1;
            canonicalProducts = await listCanonicalProductsForMatching(input.explicitDevDb);
            pubHistEntry = {
              id: uid("pubh"),
              sweepItemId: built.id,
              markethubProductId: built.markethubProductId ?? null,
              markethubListingId: built.markethubListingId ?? null,
              action: "auto_published",
              reason: `Auto-published in ${classification.categoryName} (${built.rwandaShippingStatus}, quality=${computedQuality})`,
              actor: workerId,
              createdAt: itemNow
            };
          } else {
            built.importStatus = "exception_review";
            built.workflowStage = "REVIEW_REQUIRED";
            built.isPublished = false;
            built.validationErrors = elig.reasons;
            built.exceptionReason = elig.reasons.join(" ");
            exceptionCount += 1;
            pubHistEntry = {
              id: uid("pubh"),
              sweepItemId: built.id,
              markethubProductId: built.markethubProductId ?? null,
              markethubListingId: built.markethubListingId ?? null,
              action: "exception_queued",
              reason: built.exceptionReason,
              actor: workerId,
              createdAt: itemNow
            };
          }
        } else {
          built.importStatus = "pending_review";
          built.workflowStage = "VALIDATED";
          built.isPublished = false;
        }
        store.upsertSweepItem(built);
        if (pubHistEntry) store.appendPublicationHistory(pubHistEntry);
        const histEntry = {
          id: uid("shist"),
          importedProductId: built.id,
          supplierPrice: built.supplierPrice,
          displayedPrice: built.displayedPrice,
          currencyCode: built.displayedCurrency,
          rwandaShippingStatus: built.rwandaShippingStatus,
          shippingCost: built.shippingCost,
          availability: built.availability,
          note: `Autonomous discovery import (${dcat.name}, +${built.markupPercent}% markup)`,
          recordedAt: itemNow
        };
        store.appendSweepHistory(histEntry);
        await persistSweepStateToPostgres({
          item: built,
          historyEntry: histEntry,
          publicationHistoryEntry: pubHistEntry
        });
      }
      categoriesCompleted += 1;
      const updatedDcat = store.updateDiscoveryCategory(dcat.id, {
        lastDiscoveredAt: catCheckIso,
        lastItemCount: catTotal,
        lastFreeRwandaCount: catFreeCount
      });
      logs.push({
        timestamp: catCheckIso,
        level: "info",
        message: `[${dcat.name}] Discovered ${catTotal} item(s), ${catFreeCount} verified FREE_TO_RWANDA.`
      });
      const lockKept = await checkpointCategoryProgress(updatedDcat);
      if (!lockKept) {
        break;
      }
    }
  } catch (unexpectedErr) {
    failedCount += 1;
    lastError = unexpectedErr instanceof Error ? unexpectedErr.message : "Unexpected discovery runtime error.";
    logs.push({
      timestamp: new Date(getNowMs()).toISOString(),
      level: "error",
      message: lastError
    });
  }
  const finishedNowMs = getNowMs();
  const finishedIso = new Date(finishedNowMs).toISOString();
  const finalStatus = lockLost ? "failed" : rateLimitedHit ? "rate_limited" : failedCount > 0 && categoriesCompleted > 0 ? "partial" : failedCount > 0 && categoriesCompleted === 0 ? "failed" : "completed";
  const nextDiscoveryAt = new Date(
    finishedNowMs + Math.max(15, currentConfig.discoveryIntervalMinutes) * 6e4
  ).toISOString();
  const completedRun = store.updateDiscoveryRun(run.id, {
    status: finalStatus,
    categoriesCompleted,
    discoveredCount,
    freeRwandaCount,
    rejectedShippingCount,
    importedCount,
    publishedCount,
    updatedCount,
    unavailableCount,
    exceptionCount,
    duplicateCount,
    failedCount,
    errorMessage: lastError,
    logs,
    finishedAt: finishedIso
  });
  const nextConfig = store.updateSweepConfig(
    {
      lastDiscoveryAt: finishedIso,
      nextDiscoveryAt,
      lastDiscoveryError: lastError,
      apiQuotaRemaining: quotaRemaining,
      dailyApiRequestsUsed: dailyRequestsUsed,
      dailyQuotaResetAt,
      schedulerHeartbeatAt: finishedIso
    },
    workerId
  );
  const lockToRelease = !callerHeldLock && !lockLost ? store.getWorkerLock("autonomous_discovery_worker", finishedNowMs) : null;
  if (!callerHeldLock && !lockLost) {
    store.releaseWorkerLock("autonomous_discovery_worker", workerId);
  }
  await persistSweepStateToPostgres({
    config: nextConfig,
    discoveryRun: completedRun ?? void 0,
    workerLock: lockToRelease ? { action: "release", lock: lockToRelease } : void 0
  });
  return {
    ok: finalStatus === "completed" || finalStatus === "partial",
    status: finalStatus,
    run: completedRun,
    discoveredCount,
    freeRwandaCount,
    rejectedShippingCount,
    importedCount,
    publishedCount,
    updatedCount,
    exceptionCount,
    duplicateCount,
    failedCount,
    missingEnvVars: [],
    message: lastError || `Discovery run completed: ${discoveredCount} discovered, ${freeRwandaCount} free to Rwanda, ${publishedCount} published, ${exceptionCount} queued for exception review.`
  };
}
async function runSweepMonitoringCycle(input) {
  const { store, currencies } = input;
  const registry = input.registry ?? defaultSweepConnectorRegistry;
  const rateLimiter = input.rateLimiter ?? defaultSweepRateLimiter;
  const config = store.getSweepConfig();
  const aeCreds = inspectAliExpressAutonomousCredentials();
  const nowMs = Date.now();
  const intervalMs = Math.max(15, config.monitorIntervalMinutes) * 6e4;
  const candidates = store.getSweepItems().filter(
    (item) => !item.isDuplicate && (item.importStatus === "published" || item.importStatus === "approved" || item.importStatus === "pending_review")
  );
  let checkedCount = 0;
  let priceUpdates = 0;
  let shippingWithdrawals = 0;
  let unavailableCount = 0;
  let failedCount = 0;
  const alertsCreated = [];
  const authorizedHosts = [];
  for (const sup of store.getSuppliers()) {
    if (sup.endpointUrl) {
      try {
        authorizedHosts.push(new URL(sup.endpointUrl).hostname);
      } catch {
      }
    }
  }
  for (const item of candidates) {
    const lastMs = Date.parse(item.lastCheckedAt || item.updatedAt);
    if (!input.force && Number.isFinite(lastMs) && nowMs - lastMs < intervalMs) {
      continue;
    }
    const detected = detectSweepSource(item.sourceUrl, authorizedHosts);
    const supplier = store.getSupplierById(item.supplierId);
    const useDirectAliExpressApi = !input.transport && item.supplierPlatform === "aliexpress" && detected.platform !== "authorized_feed" && (Boolean(input.aliExpressFetch) || aeCreds.allCredentialsConfigured);
    let matchedRaw;
    let checkOk = true;
    let checkError = null;
    let imageDeadReason = null;
    if (useDirectAliExpressApi) {
      const detailRes = await fetchAliExpressProductDetail({
        productIds: [item.supplierProductId],
        country: item.shippingDestination,
        fetchImpl: input.aliExpressFetch
      });
      if (!detailRes.ok) {
        checkOk = false;
        checkError = detailRes.message;
      } else {
        const foundProd = detailRes.products.find(
          (p) => p.externalProductId.toLowerCase() === item.supplierProductId.toLowerCase()
        );
        if (!foundProd) {
          matchedRaw = {
            supplierProductId: item.supplierProductId,
            title: item.title,
            description: item.description,
            imageUrl: item.imageUrl,
            images: item.images,
            categoryNameHint: item.categoryName,
            supplierPrice: item.supplierPrice,
            supplierCurrency: item.supplierCurrency,
            sourceUrl: item.sourceUrl,
            affiliateUrl: item.affiliateUrl,
            sellerName: item.sellerName,
            sellerRating: item.sellerRating,
            availability: "unavailable",
            stockQuantity: 0,
            sku: item.sku,
            gtin: item.gtin,
            variants: item.variants,
            availableSizes: item.availableSizes,
            availableColors: item.availableColors,
            shipsToRwanda: false,
            shippingVerified: false,
            shippingCost: null,
            shippingCurrency: item.shippingCurrency,
            freeShippingEligible: false,
            freeShippingCondition: null,
            freeShippingMinOrderUsd: null,
            freeShippingMinQuantity: null,
            shippingMethod: item.shippingMethod,
            deliveryRestrictions: item.deliveryRestrictions,
            estimatedDeliveryMinDays: null,
            estimatedDeliveryMaxDays: null,
            orderVolume: null
          };
        } else {
          const primarySku = foundProd.variants.find((v) => v.sku)?.sku ?? item.sku ?? null;
          const shipRes = await queryAliExpressProductShipping({
            productId: foundProd.externalProductId,
            destinationCountry: item.shippingDestination,
            skuId: primarySku,
            fetchImpl: input.aliExpressFetch
          });
          if (foundProd.imageUrl) {
            const imgCheck = await verifyExternalAssetReachable(foundProd.imageUrl, input.aliExpressFetch);
            if (!imgCheck.reachable && (imgCheck.status === 404 || imgCheck.status === 410)) {
              imageDeadReason = `Supplier product image unreachable (${imgCheck.reason})`;
            }
          }
          const rwOpt = shipRes.shippingOption;
          matchedRaw = {
            supplierProductId: foundProd.externalProductId,
            title: foundProd.title,
            description: foundProd.description,
            imageUrl: foundProd.imageUrl || item.imageUrl,
            images: foundProd.images.length ? foundProd.images : item.images,
            categoryNameHint: item.categoryName,
            supplierPrice: foundProd.originalPrice,
            supplierCurrency: foundProd.originalCurrency,
            sourceUrl: foundProd.productUrl || item.sourceUrl,
            affiliateUrl: foundProd.affiliateUrl || item.affiliateUrl,
            sellerName: foundProd.sellerName || item.sellerName,
            sellerRating: foundProd.rating ?? item.sellerRating,
            availability: imageDeadReason ? "unavailable" : foundProd.availability,
            stockQuantity: foundProd.stockQuantity,
            sku: foundProd.sku,
            gtin: foundProd.gtin,
            variants: foundProd.variants,
            availableSizes: item.availableSizes,
            availableColors: item.availableColors,
            shipsToRwanda: rwOpt.shipsToDestination,
            shippingVerified: rwOpt.shippingVerified,
            shippingCost: rwOpt.shippingCost,
            shippingCurrency: rwOpt.shippingCurrency,
            freeShippingEligible: rwOpt.freeShippingEligible,
            freeShippingCondition: rwOpt.freeShippingCondition,
            freeShippingMinOrderUsd: rwOpt.freeShippingMinOrderUsd,
            freeShippingMinQuantity: rwOpt.freeShippingMinQuantity ?? null,
            shippingMethod: rwOpt.carrierOrMethod,
            deliveryRestrictions: rwOpt.deliveryRestrictions ?? null,
            estimatedDeliveryMinDays: rwOpt.estimatedDeliveryMinDays,
            estimatedDeliveryMaxDays: rwOpt.estimatedDeliveryMaxDays,
            orderVolume: foundProd.reviewCount ?? null
          };
        }
      }
    } else {
      const connector = registry.resolve(detected);
      if (!connector) {
        continue;
      }
      const result = await connector.extract(detected, {
        targetCountry: item.shippingDestination,
        supplier,
        quantity: 1,
        maxItems: 50,
        maxRequestsPerMinute: config.maxRequestsPerMinute,
        maxRetries: 2,
        transport: input.transport,
        rateLimiter
      });
      checkOk = result.ok;
      checkError = result.errorMessage;
      if (result.ok) {
        matchedRaw = result.items.find(
          (r) => r.supplierProductId.toLowerCase() === item.supplierProductId.toLowerCase() || canonicalizeProductUrl(r.sourceUrl) === item.canonicalUrl
        );
      }
    }
    checkedCount += 1;
    const checkIso = (/* @__PURE__ */ new Date()).toISOString();
    if (!checkOk) {
      failedCount += 1;
      const updatedFail = {
        ...item,
        failureReason: checkError,
        retryCount: (item.retryCount ?? 0) + 1,
        lastCheckedAt: checkIso,
        updatedAt: checkIso
      };
      store.upsertSweepItem(updatedFail);
      await persistSweepStateToPostgres({ item: updatedFail });
      continue;
    }
    if (!matchedRaw || matchedRaw.availability === "unavailable" || matchedRaw.availability === "out_of_stock") {
      unavailableCount += 1;
      if (item.publishedProductId) {
        store.removePublishedSweepProduct(item.publishedProductId);
      }
      const nextAvail = matchedRaw?.availability ?? "unavailable";
      const becameUnavailable = {
        ...item,
        availability: nextAvail,
        stockQuantity: matchedRaw?.stockQuantity ?? 0,
        importStatus: "unavailable",
        workflowStage: "REJECTED",
        isPublished: false,
        failureReason: imageDeadReason || (matchedRaw ? `Supplier marked stock status as ${nextAvail}.` : "Product no longer returned by supplier source."),
        lastCheckedAt: checkIso,
        updatedAt: checkIso
      };
      await deactivateUnifiedCatalogItem({
        item: becameUnavailable,
        reason: becameUnavailable.failureReason ?? "Unavailable",
        explicitDevDb: input.explicitDevDb
      });
      store.upsertSweepItem(becameUnavailable);
      const unavailHistory = {
        id: uid("shist"),
        importedProductId: item.id,
        supplierPrice: item.supplierPrice,
        displayedPrice: item.displayedPrice,
        currencyCode: item.displayedCurrency,
        rwandaShippingStatus: item.rwandaShippingStatus,
        shippingCost: item.shippingCost,
        availability: nextAvail,
        note: imageDeadReason || "Monitoring detected product unavailable \u2014 hidden from active storefront.",
        recordedAt: checkIso
      };
      store.appendSweepHistory(unavailHistory);
      const statusHist = {
        id: uid("sst"),
        supplierId: item.supplierId,
        sweepItemId: item.id,
        previousStatus: item.availability,
        nextStatus: nextAvail,
        previousShippingStatus: item.rwandaShippingStatus,
        nextShippingStatus: item.rwandaShippingStatus,
        note: becameUnavailable.failureReason ?? "Became unavailable during monitoring",
        recordedAt: checkIso
      };
      store.appendSupplierStatusHistory(statusHist);
      const pubHist = {
        id: uid("pubh"),
        sweepItemId: item.id,
        markethubProductId: item.markethubProductId ?? null,
        markethubListingId: item.markethubListingId ?? null,
        action: "deactivated",
        reason: becameUnavailable.failureReason,
        actor: "monitor-worker",
        createdAt: checkIso
      };
      store.appendPublicationHistory(pubHist);
      const alert = {
        id: uid("salert"),
        importedProductId: item.id,
        productTitle: item.title,
        alertType: "became_unavailable",
        previousValue: item.availability,
        nextValue: nextAvail,
        message: `"${item.title}" became ${nextAvail} at supplier source and was automatically removed from active listings.`,
        resolved: false,
        createdAt: checkIso
      };
      store.addSweepAlert(alert);
      alertsCreated.push(alert);
      await persistSweepStateToPostgres({
        item: becameUnavailable,
        alert,
        historyEntry: unavailHistory,
        supplierStatusHistoryEntry: statusHist,
        publicationHistoryEntry: pubHist
      });
      if (input.onAdminNotification) await input.onAdminNotification(alert);
      continue;
    }
    const pricing = calculateSweepPricing({
      supplierPrice: matchedRaw.supplierPrice,
      supplierCurrency: matchedRaw.supplierCurrency,
      currencies,
      markupPercent: item.markupPercent,
      roundingMode: item.roundingRule
    });
    const supplierPriceUsd = convertCurrency(matchedRaw.supplierPrice, matchedRaw.supplierCurrency, "USD", currencies);
    const shipEval = evaluateRwandaShipping({
      destinationCountry: item.shippingDestination,
      shipsToDestination: matchedRaw.shipsToRwanda,
      shippingVerified: matchedRaw.shippingVerified,
      shippingCost: matchedRaw.shippingCost,
      shippingCurrency: matchedRaw.shippingCurrency,
      freeShippingEligible: matchedRaw.freeShippingEligible,
      freeShippingCondition: matchedRaw.freeShippingCondition,
      freeShippingMinOrderUsd: matchedRaw.freeShippingMinOrderUsd,
      freeShippingMinQuantity: matchedRaw.freeShippingMinQuantity,
      quantity: 1,
      supplierPriceUsd,
      carrierOrMethod: matchedRaw.shippingMethod,
      deliveryRestrictions: matchedRaw.deliveryRestrictions,
      estimatedDeliveryMinDays: matchedRaw.estimatedDeliveryMinDays,
      estimatedDeliveryMaxDays: matchedRaw.estimatedDeliveryMaxDays,
      lastVerifiedAt: checkIso
    });
    const priceChanged = Math.abs(pricing.supplierPrice - item.supplierPrice) >= 0.01;
    const prevShippingStatus = item.rwandaShippingStatus;
    const nextShippingStatus = shipEval.status;
    const freeShippingWithdrawn = prevShippingStatus === "FREE_TO_RWANDA" && nextShippingStatus !== "FREE_TO_RWANDA";
    if (priceChanged) priceUpdates += 1;
    if (freeShippingWithdrawn) shippingWithdrawals += 1;
    const refreshed = {
      ...item,
      supplierPrice: pricing.supplierPrice,
      supplierCurrency: pricing.supplierCurrency,
      markupAmount: pricing.markupAmount,
      displayedPrice: pricing.displayedPrice,
      fxRateUsed: pricing.fxRateUsed,
      fxConvertedAt: pricing.fxConvertedAt,
      availability: matchedRaw.availability,
      stockQuantity: matchedRaw.stockQuantity,
      rwandaShippingStatus: nextShippingStatus,
      shippingCost: shipEval.shippingOption.shippingCost,
      shippingCurrency: shipEval.shippingOption.shippingCurrency,
      freeShippingEligible: shipEval.freeShippingEligible,
      freeShippingCondition: shipEval.shippingOption.freeShippingCondition,
      freeShippingMinOrderUsd: shipEval.shippingOption.freeShippingMinOrderUsd,
      freeShippingMinQuantity: shipEval.shippingOption.freeShippingMinQuantity ?? null,
      shippingMethod: shipEval.shippingOption.carrierOrMethod,
      deliveryRestrictions: shipEval.shippingOption.deliveryRestrictions ?? null,
      estimatedDeliveryMinDays: shipEval.shippingOption.estimatedDeliveryMinDays,
      estimatedDeliveryMaxDays: shipEval.shippingOption.estimatedDeliveryMaxDays,
      failureReason: null,
      retryCount: 0,
      lastCheckedAt: checkIso,
      updatedAt: checkIso
    };
    const validationCheck = validateAutoPublishEligibility(refreshed, config);
    refreshed.validationErrors = validationCheck.reasons;
    if (refreshed.isPublished && refreshed.importStatus === "published") {
      if (nextShippingStatus === "SHIPPING_UNAVAILABLE") {
        refreshed.isPublished = false;
        refreshed.importStatus = "rejected_shipping";
        refreshed.workflowStage = "REJECTED";
        if (refreshed.publishedProductId) {
          store.removePublishedSweepProduct(refreshed.publishedProductId);
        }
        await deactivateUnifiedCatalogItem({
          item: refreshed,
          reason: "Rwanda shipping no longer available",
          explicitDevDb: input.explicitDevDb
        });
      } else {
        store.upsertPublishedSweepProduct(
          toInternationalImportProduct(refreshed, supplier?.name ?? "Authorized Partner", currencies)
        );
        const unified = await syncUnifiedCatalogItem({
          item: refreshed,
          currencies,
          matchedCanonicalProductId: refreshed.markethubProductId,
          explicitDevDb: input.explicitDevDb
        });
        refreshed.markethubProductId = unified.productId;
        refreshed.markethubListingId = unified.listingId;
      }
    }
    store.upsertSweepItem(refreshed);
    let changeHistory;
    let statusHistory;
    if (priceChanged || freeShippingWithdrawn || refreshed.availability !== item.availability || nextShippingStatus !== prevShippingStatus) {
      changeHistory = {
        id: uid("shist"),
        importedProductId: refreshed.id,
        supplierPrice: refreshed.supplierPrice,
        displayedPrice: refreshed.displayedPrice,
        currencyCode: refreshed.displayedCurrency,
        rwandaShippingStatus: refreshed.rwandaShippingStatus,
        shippingCost: refreshed.shippingCost,
        availability: refreshed.availability,
        note: [
          priceChanged ? `Supplier price updated (${item.supplierPrice} -> ${refreshed.supplierPrice})` : "",
          freeShippingWithdrawn ? `Free shipping to RW withdrawn -> ${nextShippingStatus}` : ""
        ].filter(Boolean).join("; "),
        recordedAt: checkIso
      };
      store.appendSweepHistory(changeHistory);
      statusHistory = {
        id: uid("sst"),
        supplierId: refreshed.supplierId,
        sweepItemId: refreshed.id,
        previousStatus: item.availability,
        nextStatus: refreshed.availability,
        previousShippingStatus: prevShippingStatus,
        nextShippingStatus,
        note: changeHistory.note || `Supplier check updated (${refreshed.supplierPrice} ${refreshed.supplierCurrency})`,
        recordedAt: checkIso
      };
      store.appendSupplierStatusHistory(statusHistory);
    }
    if (priceChanged) {
      const alert = {
        id: uid("salert"),
        importedProductId: refreshed.id,
        productTitle: refreshed.title,
        alertType: "price_changed",
        previousValue: `${item.supplierPrice} ${item.supplierCurrency} (Display ${item.displayedPrice})`,
        nextValue: `${refreshed.supplierPrice} ${refreshed.supplierCurrency} (Display ${refreshed.displayedPrice})`,
        message: `Supplier price changed for "${refreshed.title}". Recalculated MarketHub price to ${refreshed.displayedPrice} ${refreshed.displayedCurrency} (+${refreshed.markupPercent}%).`,
        resolved: false,
        createdAt: checkIso
      };
      store.addSweepAlert(alert);
      alertsCreated.push(alert);
      await persistSweepStateToPostgres({ alert });
    }
    if (freeShippingWithdrawn) {
      const alert = {
        id: uid("salert"),
        importedProductId: refreshed.id,
        productTitle: refreshed.title,
        alertType: "free_shipping_withdrawn",
        previousValue: "FREE_TO_RWANDA",
        nextValue: nextShippingStatus,
        message: `Free Shipping to Rwanda withdrawn for "${refreshed.title}" (now ${nextShippingStatus}${refreshed.shippingCost ? `: ${refreshed.shippingCost} ${refreshed.shippingCurrency}` : ""}). Free shipping label removed automatically.`,
        resolved: false,
        createdAt: checkIso
      };
      store.addSweepAlert(alert);
      alertsCreated.push(alert);
      await persistSweepStateToPostgres({ alert });
      if (input.onAdminNotification) await input.onAdminNotification(alert);
    }
    await persistSweepStateToPostgres({
      item: refreshed,
      historyEntry: changeHistory,
      supplierStatusHistoryEntry: statusHistory
    });
  }
  return {
    checkedCount,
    priceUpdates,
    shippingWithdrawals,
    unavailableCount,
    failedCount,
    alertsCreated
  };
}
async function acquirePersistentWorkerLock(input) {
  const lockName = input.lockKey || "autonomous_discovery_worker";
  const ttlMs = Math.max(3e4, input.ttlMs ?? 3e5);
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  if (isPostgresConfigured()) {
    const expiresAtIso = new Date(nowMs + ttlMs).toISOString();
    const res = await withTransaction(async (client) => {
      await client.query(`DELETE FROM worker_locks WHERE lock_name = $1 AND expires_at <= $2`, [lockName, nowIso]);
      const up = await client.query(
        `INSERT INTO worker_locks (lock_name, worker_id, acquired_at, expires_at, metadata_json)
         VALUES ($1, $2, $3, $4, $5::jsonb)
         ON CONFLICT (lock_name) DO UPDATE SET
           worker_id = EXCLUDED.worker_id,
           acquired_at = CASE
             WHEN worker_locks.worker_id = EXCLUDED.worker_id AND worker_locks.expires_at > $3
               THEN worker_locks.acquired_at
             ELSE EXCLUDED.acquired_at
           END,
           expires_at = EXCLUDED.expires_at,
           metadata_json = EXCLUDED.metadata_json
         WHERE worker_locks.worker_id = EXCLUDED.worker_id OR worker_locks.expires_at <= $3
         RETURNING lock_name, worker_id, acquired_at, expires_at, metadata_json`,
        [lockName, input.ownerId, nowIso, expiresAtIso, JSON.stringify({ runId: input.runId ?? null })]
      );
      if (up.rowCount && up.rows[0]) {
        const r = up.rows[0];
        const meta = r.metadata_json && typeof r.metadata_json === "object" ? r.metadata_json : null;
        return {
          acquired: true,
          lock: {
            lockName: String(r.lock_name),
            workerId: String(r.worker_id),
            acquiredAt: r.acquired_at instanceof Date ? r.acquired_at.toISOString() : String(r.acquired_at),
            expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : String(r.expires_at),
            runId: meta?.runId ? String(meta.runId) : null
          }
        };
      }
      const existing = await client.query(
        `SELECT lock_name, worker_id, acquired_at, expires_at, metadata_json FROM worker_locks WHERE lock_name = $1 LIMIT 1`,
        [lockName]
      );
      const er = existing.rows[0];
      const existingMeta = er && er.metadata_json && typeof er.metadata_json === "object" ? er.metadata_json : null;
      const fallbackLock = er ? {
        lockName: String(er.lock_name),
        workerId: String(er.worker_id),
        acquiredAt: er.acquired_at instanceof Date ? er.acquired_at.toISOString() : String(er.acquired_at),
        expiresAt: er.expires_at instanceof Date ? er.expires_at.toISOString() : String(er.expires_at),
        runId: existingMeta?.runId ? String(existingMeta.runId) : null
      } : input.store.acquireWorkerLock({ lockName, workerId: input.ownerId, ttlMs, runId: input.runId, nowMs }).lock;
      return {
        acquired: false,
        lock: fallbackLock
      };
    });
    if (res.acquired) {
      input.store.acquireWorkerLock({ lockName, workerId: input.ownerId, ttlMs, runId: res.lock.runId ?? null, nowMs });
    }
    return res;
  }
  return input.store.acquireWorkerLock({ lockName, workerId: input.ownerId, ttlMs, runId: input.runId, nowMs });
}
async function renewPersistentWorkerLock(input) {
  const lockName = input.lockKey || "autonomous_discovery_worker";
  const ttlMs = Math.max(3e4, input.ttlMs ?? 3e5);
  const nowMs = input.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAtIso = new Date(nowMs + ttlMs).toISOString();
  if (isPostgresConfigured()) {
    const res = await withTransaction(async (client) => {
      const up = await client.query(
        `UPDATE worker_locks
         SET expires_at = $3,
             metadata_json = $4::jsonb
         WHERE lock_name = $1
           AND worker_id = $2
           AND expires_at > $5
         RETURNING lock_name, worker_id, acquired_at, expires_at, metadata_json`,
        [lockName, input.ownerId, expiresAtIso, JSON.stringify({ runId: input.runId ?? null }), nowIso]
      );
      if (up.rowCount && up.rows[0]) {
        if (input.runId) {
          await client.query(
            `UPDATE discovery_runs
             SET lock_expires_at = $3
             WHERE external_id = $1
               AND worker_id = $2
               AND status = 'running'`,
            [input.runId, input.ownerId, expiresAtIso]
          );
        }
        const r = up.rows[0];
        const meta = r.metadata_json && typeof r.metadata_json === "object" ? r.metadata_json : null;
        return {
          renewed: true,
          lock: {
            lockName: String(r.lock_name),
            workerId: String(r.worker_id),
            acquiredAt: r.acquired_at instanceof Date ? r.acquired_at.toISOString() : String(r.acquired_at),
            expiresAt: r.expires_at instanceof Date ? r.expires_at.toISOString() : String(r.expires_at),
            runId: meta?.runId ? String(meta.runId) : null
          }
        };
      }
      const existing = await client.query(
        `SELECT lock_name, worker_id, acquired_at, expires_at, metadata_json
         FROM worker_locks
         WHERE lock_name = $1
         LIMIT 1`,
        [lockName]
      );
      const er = existing.rows[0];
      const existingMeta = er && er.metadata_json && typeof er.metadata_json === "object" ? er.metadata_json : null;
      const existingLock = er ? {
        lockName: String(er.lock_name),
        workerId: String(er.worker_id),
        acquiredAt: er.acquired_at instanceof Date ? er.acquired_at.toISOString() : String(er.acquired_at),
        expiresAt: er.expires_at instanceof Date ? er.expires_at.toISOString() : String(er.expires_at),
        runId: existingMeta?.runId ? String(existingMeta.runId) : null
      } : null;
      return {
        renewed: false,
        lock: existingLock,
        reason: existingLock ? `Lock ownership held by "${existingLock.workerId}" until ${existingLock.expiresAt}.` : "PostgreSQL worker lock expired or was released before checkpoint renewal."
      };
    });
    if (res.renewed && res.lock) {
      input.store.acquireWorkerLock({
        lockName,
        workerId: input.ownerId,
        ttlMs,
        runId: res.lock.runId ?? input.runId ?? null,
        nowMs
      });
    }
    return res;
  }
  const cur = input.store.getWorkerLock(lockName, nowMs);
  if (!cur || cur.workerId !== input.ownerId) {
    return {
      renewed: false,
      lock: cur,
      reason: cur ? `Lock ownership held by "${cur.workerId}" until ${cur.expiresAt}.` : "Worker lock expired or released before checkpoint renewal."
    };
  }
  const renewedLock = input.store.acquireWorkerLock({
    lockName,
    workerId: input.ownerId,
    ttlMs,
    runId: input.runId ?? cur.runId ?? null,
    nowMs
  });
  return {
    renewed: renewedLock.acquired,
    lock: renewedLock.lock
  };
}
async function releasePersistentWorkerLock(input) {
  const lockName = input.lockKey || "autonomous_discovery_worker";
  const cur = input.store.getWorkerLock(lockName);
  const releasedLocal = input.store.releaseWorkerLock(lockName, input.ownerId);
  if (isPostgresConfigured()) {
    await pgQuery(
      input.ownerId ? `DELETE FROM worker_locks WHERE lock_name = $1 AND worker_id = $2` : `DELETE FROM worker_locks WHERE lock_name = $1`,
      input.ownerId ? [lockName, input.ownerId] : [lockName]
    );
    return true;
  }
  return releasedLocal || Boolean(cur);
}
async function recoverStaleRunsAndRetryFailedJobs(input) {
  const nowMs = Date.now();
  const localRecovered = input.store.recoverStaleDiscoveryRuns(nowMs);
  let pgRecovered = 0;
  if (isPostgresConfigured()) {
    const pgStale = await pgQuery(
      `UPDATE discovery_runs
       SET status = 'failed',
           error_message = COALESCE(error_message, 'Worker lock expired before completion; recovered automatically.'),
           finished_at = NOW()
       WHERE status = 'running' AND lock_expires_at <= NOW()
       RETURNING external_id`
    ).catch(() => ({ rows: [], rowCount: 0 }));
    pgRecovered = pgStale.rowCount ?? pgStale.rows.length;
    if (pgRecovered > 0) {
      await hydrateSweepStoreFromPostgres(input.store);
    }
  }
  const staleRecovered = Math.max(localRecovered, pgRecovered);
  const config = input.store.getSweepConfig();
  if (config.engineStatus !== "RUNNING") {
    return { staleRecovered, retriedRun: null };
  }
  const allRuns = input.store.getDiscoveryRuns();
  const latestRun = allRuns[0];
  if (!latestRun || latestRun.status !== "failed" && latestRun.status !== "rate_limited") {
    return { staleRecovered, retriedRun: null };
  }
  const maxRetryAttempts = config.maxRetryAttempts ?? 3;
  const retryBackoffMinutes = config.retryBackoffMinutes ?? 15;
  let consecutiveFailures = 0;
  for (const run of allRuns) {
    if (run.status === "failed" || run.status === "rate_limited") {
      consecutiveFailures += 1;
    } else if (run.status === "completed" || run.status === "partial") {
      break;
    }
  }
  if (consecutiveFailures >= maxRetryAttempts) {
    return { staleRecovered, retriedRun: null };
  }
  const baseBackoffMs = Math.max(1, retryBackoffMinutes) * 6e4;
  const backoffMs = Math.min(
    24 * 60 * 6e4,
    baseBackoffMs * Math.pow(2, Math.max(0, consecutiveFailures - 1))
  );
  const finishedMs = Date.parse(latestRun.finishedAt || latestRun.startedAt);
  if (Number.isFinite(finishedMs) && nowMs - finishedMs < backoffMs) {
    return { staleRecovered, retriedRun: null };
  }
  const retryRes = await runAutonomousDiscoveryCycle({
    store: input.store,
    currencies: input.currencies,
    workerId: input.workerId,
    triggerSource: "worker",
    idempotencyKey: `retry-${latestRun.id}-${consecutiveFailures}`,
    force: false,
    fetchImpl: input.fetchImpl,
    explicitDevDb: input.explicitDevDb
  });
  return { staleRecovered, retriedRun: retryRes.run };
}

// scanner/worker.ts
init_scanner();
init_storage();
var shuttingDown = false;
var activeWorkerLockOwner = null;
async function enqueueOverdueScheduledConnectors() {
  const repo = getRepository();
  const boot = await repo.getBootstrapData();
  if (!boot.settings.schedulerEnabled) {
    return 0;
  }
  const connectors = await repo.listConnectors();
  const dueJobs = await repo.listDueScanJobs();
  const activeConnectorIds = new Set(dueJobs.map((j) => j.connectorId));
  const now = Date.now();
  const timeoutMs = Number(process.env.WORKER_JOB_TIMEOUT_MS || 2e4);
  let queued = 0;
  for (const connector of connectors) {
    if (!connector.isEnabled || activeConnectorIds.has(connector.id)) continue;
    const intervalMs = Math.max(15, connector.scanIntervalMinutes) * 6e4;
    const lastMs = connector.lastScanAt ? Date.parse(connector.lastScanAt) : 0;
    if (!lastMs || now - lastMs >= intervalMs) {
      await repo.createScanJob({
        connectorId: connector.id,
        connectorName: connector.name,
        triggerSource: "scheduler",
        maxAttempts: connector.autoRetry ? 3 : 1,
        timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : 2e4
      });
      queued += 1;
    }
  }
  return queued;
}
async function runWorkerCycle(options = {}) {
  const repo = getRepository();
  const concurrency = Math.max(1, Math.min(8, Number(process.env.WORKER_CONCURRENCY || 2)));
  if (options.includeEnabledEvenIfRecent) {
    const connectors = await repo.listConnectors();
    const existingDue = await repo.listDueScanJobs();
    const queuedSet = new Set(existingDue.map((j) => j.connectorId));
    const timeoutMs = Number(process.env.WORKER_JOB_TIMEOUT_MS || 2e4);
    for (const connector of connectors) {
      if (connector.isEnabled && !queuedSet.has(connector.id)) {
        await repo.createScanJob({
          connectorId: connector.id,
          connectorName: connector.name,
          triggerSource: "cli",
          maxAttempts: connector.autoRetry ? 3 : 1,
          timeoutMs: Number.isFinite(timeoutMs) ? timeoutMs : 2e4
        });
      }
    }
  } else {
    const scheduled = await enqueueOverdueScheduledConnectors();
    if (scheduled > 0) {
      console.log(`[Worker] Scheduled ${scheduled} overdue marketplace connector job(s).`);
    }
  }
  const dueJobs = await repo.listDueScanJobs();
  let processed = 0;
  if (dueJobs.length > 0) {
    console.log(`[Worker] Processing ${dueJobs.length} queued job(s) with concurrency=${concurrency} (storage=${repo.mode}).`);
    let index = 0;
    async function workerLoop() {
      while (!shuttingDown && index < dueJobs.length) {
        const current = dueJobs[index++];
        if (!current) break;
        const result = await processScanJob(current.id);
        processed += 1;
        console.log(
          `[Worker] Job ${result.id} (${result.connectorName}) attempt ${result.attemptCount}/${result.maxAttempts} -> status="${result.status}" (new=${result.productsDiscovered}, updated=${result.productsUpdated}, priceChanges=${result.priceChangesDetected}, stockChanges=${result.stockChangesDetected}, duplicatesSkipped=${result.duplicatesSkipped}).`
        );
      }
    }
    const poolWorkers = Array.from({ length: Math.min(concurrency, dueJobs.length) }, () => workerLoop());
    await Promise.all(poolWorkers);
  }
  const workerOwnerId = options.workerId || `worker-${os.hostname()}-${process.pid}`;
  try {
    const boot = await repo.getBootstrapData();
    const importsStore = getInternationalImportsStore();
    await hydrateSweepStoreFromPostgres(importsStore);
    const lockRes = await acquirePersistentWorkerLock({
      store: importsStore,
      ownerId: workerOwnerId,
      ttlMs: 3e5
    });
    if (!lockRes.acquired) {
      console.log(
        `[Worker] Skipping autonomous discovery/monitoring cycle: lock held by "${lockRes.lock.workerId}" until ${lockRes.lock.expiresAt}.`
      );
      return processed;
    }
    activeWorkerLockOwner = workerOwnerId;
    try {
      const recovery = await recoverStaleRunsAndRetryFailedJobs({
        store: importsStore,
        currencies: boot.currencies,
        workerId: workerOwnerId
      });
      if (recovery.staleRecovered > 0 || recovery.retriedRun) {
        console.log(
          `[Worker] Recovery pass: staleRecovered=${recovery.staleRecovered}, retriedRun=${recovery.retriedRun?.id ?? "none"}.`
        );
      }
      const sweepConfig = importsStore.getSweepConfig();
      const nextDiscoveryMs = sweepConfig.nextDiscoveryAt ? Date.parse(sweepConfig.nextDiscoveryAt) : 0;
      const isDue = !nextDiscoveryMs || Date.now() >= nextDiscoveryMs;
      if (sweepConfig.engineStatus === "RUNNING" && isDue || Boolean(options.includeEnabledEvenIfRecent) && sweepConfig.engineStatus !== "PAUSED") {
        const discoverySummary = await runAutonomousDiscoveryCycle({
          store: importsStore,
          currencies: boot.currencies,
          workerId: workerOwnerId,
          triggerSource: "worker",
          force: Boolean(options.includeEnabledEvenIfRecent),
          onAdminNotification: async (alert) => {
            await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
          }
        });
        console.log(
          `[Worker] Autonomous discovery -> status="${discoverySummary.status}" (discovered=${discoverySummary.discoveredCount}, freeRW=${discoverySummary.freeRwandaCount}, published=${discoverySummary.publishedCount}, exceptions=${discoverySummary.exceptionCount}, rejectedShipping=${discoverySummary.rejectedShippingCount}).`
        );
      }
      const sweepSummary = await runSweepMonitoringCycle({
        store: importsStore,
        currencies: boot.currencies,
        force: Boolean(options.includeEnabledEvenIfRecent),
        onAdminNotification: async (alert) => {
          await repo.createAdminNotification(`Product Sweep Alert: ${alert.alertType}`, alert.message);
        }
      });
      if (sweepSummary.checkedCount > 0) {
        console.log(
          `[Worker] Product Sweep monitor checked ${sweepSummary.checkedCount} item(s) (priceUpdates=${sweepSummary.priceUpdates}, shippingWithdrawals=${sweepSummary.shippingWithdrawals}, unavailable=${sweepSummary.unavailableCount}).`
        );
      }
    } finally {
      await releasePersistentWorkerLock({
        store: importsStore,
        ownerId: workerOwnerId
      }).catch(() => void 0);
      if (activeWorkerLockOwner === workerOwnerId) {
        activeWorkerLockOwner = null;
      }
    }
  } catch (err) {
    console.warn("[Worker] Autonomous Product Sweep cycle failed:", err instanceof Error ? err.message : err);
  }
  return processed;
}
async function main() {
  const isDaemon = process.argv.includes("--daemon") || process.argv.includes("--loop");
  const pollIntervalMs = Math.max(5e3, Number(process.env.WORKER_POLL_INTERVAL_MS || 3e4));
  const handleSignal = async (signal) => {
    console.log(`[Worker] Received ${signal}; draining current jobs cleanly...`);
    shuttingDown = true;
    if (activeWorkerLockOwner) {
      await releasePersistentWorkerLock({
        store: getInternationalImportsStore(),
        ownerId: activeWorkerLockOwner
      }).catch(() => void 0);
      activeWorkerLockOwner = null;
    }
    await closePool();
    process.exit(0);
  };
  process.on("SIGINT", () => void handleSignal("SIGINT"));
  process.on("SIGTERM", () => void handleSignal("SIGTERM"));
  if (!isDaemon) {
    await runWorkerCycle({ includeEnabledEvenIfRecent: true });
    await closePool();
    return;
  }
  console.log(`[Worker] Daemon started (poll=${pollIntervalMs}ms, concurrency=${process.env.WORKER_CONCURRENCY || 2}).`);
  while (!shuttingDown) {
    try {
      await runWorkerCycle({ includeEnabledEvenIfRecent: false });
    } catch (err) {
      console.error("[Worker] Cycle error:", err);
    }
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
  }
}
function isDirectCliRun() {
  if (false) {
    return false;
  }
  const entryPath = process.argv[1];
  if (!entryPath) return false;
  try {
    return fs4.realpathSync(path5.resolve(entryPath)) === fs4.realpathSync(fileURLToPath2(import.meta.url));
  } catch {
    return path5.resolve(entryPath) === path5.resolve(fileURLToPath2(import.meta.url));
  }
}
if (isDirectCliRun()) {
  main().catch(async (err) => {
    console.error("[Worker] Fatal scan error:", err);
    await closePool().catch(() => void 0);
    process.exit(1);
  });
}
export {
  runWorkerCycle
};
