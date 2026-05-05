import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { type DesktopCompanionConfig } from "./config.js";

const require = createRequire(import.meta.url);

interface VendorCandidate {
  vendor: string;
  url: string;
  domain: string;
  source: string;
  result_text: string;
}

interface VendorOption extends VendorCandidate {
  title: string;
  score: number;
  score_reasons: string[];
  price_signals: string[];
  quantity_signals: string[];
  speed_signals: string[];
  proof_or_upload_signals: string[];
  cart_like_signals: string[];
  screenshot_path: string | null;
  excerpt: string | null;
}

function collapseWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 90);
}

function nowStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function truncate(value: string, max = 900): string {
  const text = collapseWhitespace(value);
  if (text.length <= max) return text;
  return `${text.slice(0, Math.max(0, max - 1)).trimEnd()}...`;
}

function readString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  return typeof value === "string" ? value.trim() : "";
}

function readQuantity(input: Record<string, unknown>): number {
  const raw = input.quantity;
  const value = typeof raw === "number" ? raw : Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 1;
}

function ensurePlaywright(config: DesktopCompanionConfig): any {
  if (!config.playwrightRoot || !fs.existsSync(config.playwrightRoot)) {
    throw new Error(
      `Playwright runtime missing at ${config.playwrightRoot || "(unset)"}. Set AL_DESKTOP_PLAYWRIGHT_ROOT.`,
    );
  }
  return require(config.playwrightRoot);
}

async function ensureDir(dir: string): Promise<void> {
  await fsp.mkdir(dir, { recursive: true });
}

function extractProductType(input: Record<string, unknown>): string {
  const explicit = readString(input, "product_type");
  if (explicit) return explicit;
  const task = readString(input, "task").toLowerCase();
  if (/\bbusiness\s+cards?\b/.test(task)) return "business_cards";
  if (/\bmagnet|magnetic|vehicle\s+sign|car\s+sign/.test(task)) return "vehicle_magnets";
  return "general_purchase";
}

function productLabel(productType: string, task: string): string {
  if (productType === "business_cards") return "business cards";
  if (productType === "vehicle_magnets") return "vehicle magnets";
  const cleaned = task.replace(/\b(i need|please|for wrenchready mobile|once.*purchase)\b/gi, " ");
  return collapseWhitespace(cleaned).slice(0, 80) || "product";
}

function buildSearchQueries(input: Record<string, unknown>): string[] {
  const task = readString(input, "task");
  const productType = extractProductType(input);
  const product = productLabel(productType, task);
  const quantity = readQuantity(input);
  const brand = readString(input, "business_id") === "wrenchready" ? "WrenchReady mobile" : "";
  const urgency = /\b(today|same day|15 minutes|urgent|asap|pickup)\b/i.test(task)
    ? "same day pickup"
    : "fast shipping";
  return [
    `"${product}" custom printing ${quantity} ${brand} ${urgency}`,
    `"${product}" upload logo order online ${quantity}`,
    `"${product}" Spokane same day printing ${quantity}`,
    `"${product}" VistaPrint OR GotPrint OR Staples ${quantity}`,
  ].map(collapseWhitespace);
}

function urlDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function vendorNameFromDomain(domain: string): string {
  const base = domain.split(".")[0] || domain;
  return base
    .split(/[-_]/)
    .map((part) => `${part.slice(0, 1).toUpperCase()}${part.slice(1)}`)
    .join(" ");
}

function normalizeResultUrl(rawHref: string): string | null {
  try {
    const url = new URL(rawHref);
    if (url.hostname.includes("bing.com") && url.pathname === "/ck/a") {
      const target = url.searchParams.get("u");
      if (target) {
        const decoded = target.startsWith("a1") ? Buffer.from(target.slice(2), "base64").toString("utf8") : target;
        return normalizeResultUrl(decoded);
      }
    }
    if (!/^https?:$/.test(url.protocol)) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function isUsefulVendorUrl(url: string): boolean {
  const domain = urlDomain(url);
  if (!domain) return false;
  if (
    /bing|google|youtube|facebook|instagram|pinterest|linkedin|reddit|yelp|wikipedia|mapquest|number\.academy|calculat\.io|calculator|dictionary/.test(domain)
  ) {
    return false;
  }
  return true;
}

function hasShoppingIntent(url: string, text: string, product: string): boolean {
  const haystack = `${url} ${text}`.toLowerCase();
  const productWords = product
    .toLowerCase()
    .split(/\s+/)
    .filter((word) => word.length > 2);
  const productMatch = productWords.some((word) => haystack.includes(word));
  const commerceMatch =
    /\b(print|printing|custom|order|shop|cards?|business-card|business-cards|upload|logo|design|same-day|pickup|delivery|checkout|cart)\b/.test(
      haystack,
    );
  return productMatch && commerceMatch;
}

function extractPriceSnippets(text: string): string[] {
  const matches = text.match(/\$\d{1,4}(?:,\d{3})?(?:\.\d{2})?(?:\s*(?:ea\.|each|total))?/gi) || [];
  return [...new Set(matches.map(collapseWhitespace))].slice(0, 8);
}

function extractQuantitySignals(text: string): string[] {
  const matches = text.match(/\b(?:50|100|200|250|500|1000|2500|5000)\b/g) || [];
  return [...new Set(matches.map(collapseWhitespace))].slice(0, 10);
}

function extractSignals(text: string, patterns: RegExp[]): string[] {
  const lines = text
    .split(/(?<=[.!?])\s+|\n+/)
    .map(collapseWhitespace)
    .filter(Boolean);
  const matches = [];
  for (const line of lines) {
    if (patterns.some((pattern) => pattern.test(line))) {
      matches.push(truncate(line, 160));
    }
    if (matches.length >= 6) break;
  }
  return [...new Set(matches)];
}

async function discoverVendorCandidates(browser: any, input: Record<string, unknown>, jobDir: string): Promise<VendorCandidate[]> {
  const candidates = new Map<string, VendorCandidate>();
  const product = productLabel(extractProductType(input), readString(input, "task"));
  const page = await browser.newPage({ viewport: { width: 1365, height: 900 } });
  try {
    for (const query of buildSearchQueries(input)) {
      const searchUrl = `https://www.bing.com/search?q=${encodeURIComponent(query)}`;
      await page.goto(searchUrl, { waitUntil: "domcontentloaded", timeout: 45000 });
      await page.waitForTimeout(1500);
      await page.screenshot({ path: path.join(jobDir, `search-${slugify(query)}.png`), fullPage: true });
      const links = await page.locator("a").evaluateAll((anchors: HTMLAnchorElement[]) =>
        anchors
          .map((anchor) => ({
            href: anchor.href,
            text: `${anchor.textContent || ""} ${anchor.getAttribute("aria-label") || ""}`.trim(),
          }))
          .filter((entry) => entry.href),
      );
      for (const link of links) {
        const normalized = normalizeResultUrl(link.href);
        if (!normalized || !isUsefulVendorUrl(normalized)) continue;
        if (!hasShoppingIntent(normalized, link.text, product)) continue;
        const domain = urlDomain(normalized);
        if (!candidates.has(domain)) {
          candidates.set(domain, {
            vendor: vendorNameFromDomain(domain),
            url: normalized,
            domain,
            source: query,
            result_text: truncate(link.text, 180),
          });
        }
        if (candidates.size >= 8) break;
      }
      if (candidates.size >= 8) break;
    }
  } finally {
    await page.close().catch(() => undefined);
  }
  if (candidates.size === 0 && product === "business cards") {
    for (const url of [
      "https://www.vistaprint.com/business-cards",
      "https://www.gotprint.com/products/business-cards/order.html",
      "https://www.staples.com/services/printing/business-cards/",
    ]) {
      const domain = urlDomain(url);
      candidates.set(domain, {
        vendor: vendorNameFromDomain(domain),
        url,
        domain,
        source: "fallback_after_search_returned_no_product_relevant_results",
        result_text: "Fallback candidate used only after dynamic search produced no product-relevant links.",
      });
    }
  }
  return [...candidates.values()].slice(0, 6);
}

function scoreVendor(text: string, candidate: VendorCandidate, quantity: number): { score: number; reasons: string[] } {
  const lower = text.toLowerCase();
  let score = 0;
  const reasons: string[] = [];
  const add = (points: number, reason: string) => {
    score += points;
    reasons.push(reason);
  };

  if (lower.includes("business card") || lower.includes("business cards")) add(25, "product match");
  if (lower.includes(String(quantity))) add(12, "requested quantity appears on page");
  if (/\bupload|logo|design|artwork|customize|custom\b/.test(lower)) add(15, "custom design/upload path visible");
  if (/\bsame day|pickup|today|rush|express|fast\b/.test(lower)) add(12, "speed/pickup signal visible");
  if (/\bcart|checkout|order now|start designing|get started|design now\b/.test(lower)) add(14, "order/cart path visible");
  if (/\$\d/.test(text)) add(8, "pricing signal visible");
  if (/vistaprint|gotprint|staples|office depot|moo|canva|uprinting|printplace/i.test(candidate.domain)) {
    add(8, "known commercial print vendor");
  }

  return { score, reasons };
}

async function captureVendorOption(
  browser: any,
  candidate: VendorCandidate,
  input: Record<string, unknown>,
  jobDir: string,
): Promise<VendorOption> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
  try {
    await page.goto(candidate.url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(2500);
    const title = truncate(await page.title().catch(() => candidate.vendor), 120);
    const text = collapseWhitespace(await page.locator("body").evaluate((el: HTMLElement) => el.innerText || ""));
    const screenshotPath = path.join(jobDir, `${slugify(candidate.domain)}.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    const quantity = readQuantity(input);
    const scored = scoreVendor(text, candidate, quantity);
    return {
      ...candidate,
      title,
      score: scored.score,
      score_reasons: scored.reasons,
      price_signals: extractPriceSnippets(text),
      quantity_signals: extractQuantitySignals(text),
      speed_signals: extractSignals(text, [/\bsame day|pickup|today|rush|express|fast\b/i]),
      proof_or_upload_signals: extractSignals(text, [/\bupload|logo|design|artwork|customize|proof\b/i]),
      cart_like_signals: extractSignals(text, [/\bcart|checkout|order now|start designing|get started|design now\b/i]),
      screenshot_path: screenshotPath,
      excerpt: truncate(text),
    };
  } finally {
    await page.close().catch(() => undefined);
  }
}

async function attemptSafeCartProgress(
  browser: any,
  option: VendorOption,
  jobDir: string,
): Promise<Record<string, unknown>> {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1080 } });
  const clicked: string[] = [];
  try {
    await page.goto(option.url, { waitUntil: "domcontentloaded", timeout: 45000 });
    await page.waitForTimeout(2000);
    const buttonLabels = [
      "Start Designing",
      "Design Now",
      "Get Started",
      "Customize",
      "Upload",
      "Create",
      "Order Now",
    ];
    for (const label of buttonLabels) {
      const target = page.getByText(label, { exact: false }).first();
      if (await target.count().catch(() => 0)) {
        await target.click({ timeout: 8000 }).catch(() => undefined);
        clicked.push(label);
        await page.waitForTimeout(2500);
        break;
      }
    }
    const text = collapseWhitespace(await page.locator("body").evaluate((el: HTMLElement) => el.innerText || ""));
    const screenshotPath = path.join(jobDir, `${slugify(option.domain)}-safe-progress.png`);
    await page.screenshot({ path: screenshotPath, fullPage: true });
    const lowerText = text.toLowerCase();
    const lowerUrl = page.url().toLowerCase();
    const cartLike =
      /\/cart|checkout|order-summary|review-order|shopping-cart/.test(lowerUrl) ||
      /\b(add(?:ed)? to cart|item(?:s)? in cart|review order|order summary|checkout now|proceed to checkout)\b/i.test(
        text,
      );
    const emptyCartOnly =
      lowerText.includes("your cart is empty") && !/\b(add(?:ed)? to cart|item(?:s)? in cart)\b/i.test(text);
    return {
      reached_cart_like_state: cartLike && !emptyCartOnly,
      status: cartLike && !emptyCartOnly ? "cart_like_state_requires_review" : "best_options_found_cart_not_reached",
      clicked_controls: clicked,
      current_url: page.url(),
      screenshot_path: screenshotPath,
      observed_text: truncate(text, 700),
    };
  } finally {
    await page.close().catch(() => undefined);
  }
}

export function inspectVendorCartStack(config: DesktopCompanionConfig): {
  live: boolean;
  missingAccess: string[];
  details: Record<string, unknown>;
} {
  const playwrightAvailable = Boolean(config.playwrightRoot && fs.existsSync(config.playwrightRoot));
  return {
    live: playwrightAvailable,
    missingAccess: playwrightAvailable ? [] : ["playwright runtime"],
    details: {
      playwright_root: config.playwrightRoot,
      output_root: config.outputRoot,
      dynamic_vendor_discovery: playwrightAvailable,
      purchase_guardrail: "checkout_requires_explicit_user_approval",
    },
  };
}

export async function runVendorCartReview(
  config: DesktopCompanionConfig,
  input: Record<string, unknown> = {},
): Promise<Record<string, unknown>> {
  const stack = inspectVendorCartStack(config);
  if (!stack.live) {
    return {
      ok: false,
      status: "blocked_missing_access",
      selected_execution_path: "desktop_companion:vendor_shopping_agent",
      missing_access: stack.missingAccess,
      operator_message:
        "Desktop companion shopping lane is blocked because local browser automation is not available.",
      next_action: "Restore Playwright access in the desktop companion, then retry.",
      details: stack.details,
    };
  }

  const task = readString(input, "task") || "AL vendor shopping task";
  const productType = extractProductType(input);
  const quantity = readQuantity(input);
  const jobDir = path.join(config.outputRoot, "vendor-cart", `${nowStamp()}-${slugify(task)}`);
  await ensureDir(jobDir);

  const { chromium } = ensurePlaywright(config);
  const browser = await chromium.launch({ headless: true });
  try {
    const discovered = await discoverVendorCandidates(browser, input, jobDir);
    const vendorOptions: VendorOption[] = [];
    for (const candidate of discovered) {
      try {
        vendorOptions.push(await captureVendorOption(browser, candidate, input, jobDir));
      } catch (error) {
        vendorOptions.push({
          ...candidate,
          title: candidate.vendor,
          score: 0,
          score_reasons: ["inspection failed"],
          price_signals: [],
          quantity_signals: [],
          speed_signals: [],
          proof_or_upload_signals: [],
          cart_like_signals: [],
          screenshot_path: null,
          excerpt: error instanceof Error ? truncate(error.message, 400) : "Inspection failed.",
        });
      }
    }

    vendorOptions.sort((a, b) => b.score - a.score);
    const recommended = vendorOptions.slice(0, 2);
    const safeProgress = recommended[0]
      ? await attemptSafeCartProgress(browser, recommended[0], jobDir)
      : null;
    const reachedCart = safeProgress?.reached_cart_like_state === true;
    const result = {
      ok: recommended.length > 0,
      status: reachedCart ? "cart_like_state_requires_approval" : "best_options_found_cart_not_reached",
      task_class: "browser_commerce_design",
      business_id: readString(input, "business_id") || "wrenchready",
      lane_id: readString(input, "lane_id") || "vendor-shopping",
      selected_execution_path: "desktop_companion:vendor_shopping_agent",
      product_type: productType,
      product_label: productLabel(productType, task),
      requested_quantity: quantity,
      review_checkpoint_required: true,
      purchase_guardrail: "checkout_requires_explicit_user_approval",
      search_queries: buildSearchQueries(input),
      recommended_options: recommended,
      vendor_options: vendorOptions,
      safe_progress: safeProgress,
      artifacts: {
        job_dir: jobDir,
        screenshots: [
          ...vendorOptions.map((option) => option.screenshot_path).filter(Boolean),
          safeProgress?.screenshot_path,
        ].filter(Boolean),
      },
      operator_message: reachedCart
        ? "AL reached a cart-like/order-review state. It stopped before checkout and needs explicit approval before any purchase."
        : "AL found and ranked vendor options with evidence, but did not reach a verified filled cart. It is presenting the best options instead of pretending the cart is ready.",
      next_action: reachedCart
        ? "Review the screenshot/current URL, then explicitly approve or reject the purchase step."
        : "Choose one recommended option for AL to continue, or approve a deeper login/design/cart attempt.",
    };

    await fsp.writeFile(path.join(jobDir, "review-manifest.json"), JSON.stringify(result, null, 2));
    return result;
  } finally {
    await browser.close().catch(() => undefined);
  }
}
