import { GoogleGenAI } from '@google/genai';
import type {
  Category,
  ClassificationResult,
  Product,
} from '../../shared/types.ts';
import { computeProductMatchScore, validateGtin } from '../domain.ts';

interface CategoryRuleSet {
  slug: string;
  keywords: RegExp[];
  aliases: string[];
}

const CATEGORY_RULES: CategoryRuleSet[] = [
  {
    slug: 'smartphones',
    aliases: ['phones', 'phones & electronics', 'mobile phones', 'cellphones', 'telecommunications', 'smartphones & tablets'],
    keywords: [
      /\b(smartphone|iphone|galaxy s\d+|redmi|xiaomi|pixel|tablet|ipad|power\s?bank|gan charger|charger|type-c|usb-c|magsafe|smartwatch|watch ultra|earbuds|smart\s?ring|phone case|screen protector)\b/i,
    ],
  },
  {
    slug: 'laptops',
    aliases: ['computers', 'computers & accessories', 'computer & office', 'laptops & computing', 'pc hardware'],
    keywords: [
      /\b(laptop|macbook|notebook|ssd|nvme|keyboard|mechanical keyboard|mouse|usb hub|docking station|monitor|webcam|router|wifi|mini pc|ram|memory card|flash drive|laptop stand)\b/i,
    ],
  },
  {
    slug: 'audio',
    aliases: ['audio & accessories', 'consumer electronics audio', 'headphones', 'speakers'],
    keywords: [
      /\b(headphone|earphone|bluetooth speaker|soundbar|microphone|projector|mini projector|anc|studio monitor|subwoofer|turntable)\b/i,
    ],
  },
  {
    slug: 'solar-energy',
    aliases: ['solar & backup power', 'solar', 'renewable energy'],
    keywords: [
      /\b(solar|inverter|lifepo4|power station|solar panel|charge controller|mppt|backup battery)\b/i,
    ],
  },
  {
    slug: 'rwanda-origin',
    aliases: ['rwanda origin & food', 'food & beverage', 'coffee'],
    keywords: [
      /\b(bourbon coffee|roasted coffee|tea leaves|chili oil|honey|organic coffee|spice)\b/i,
    ],
  },
  {
    slug: 'home-appliances',
    aliases: ['home & kitchen', 'home appliances', 'home & display tech', 'kitchen'],
    keywords: [
      /\b(kettle|blender|air fryer|coffee maker|vacuum cleaner|rice cooker|microwave|toaster|cookware|pan|knife set|humidifier|desk fan|led strip|kitchen|organizer|storage box)\b/i,
    ],
  },
  {
    slug: 'fashion-clothing',
    aliases: ['fashion & clothing', 'apparel', 'women clothing', 'men clothing', 'clothing'],
    keywords: [
      /\b(shirt|t-shirt|jacket|hoodie|dress|jeans|trousers|blazer|sweater|coat|skirt|cardigan|activewear|cotton tee|polo)\b/i,
    ],
  },
  {
    slug: 'shoes-accessories',
    aliases: ['shoes & bags', 'shoes & accessories', 'footwear', 'bags & shoes', 'luggage & bags', 'luggage'],
    keywords: [
      /\b(sneakers|running shoes|boots|sandals|loafers|heels|leather belt|handbag|backpack|crossbody bag|tote bag|wallet|luggage|sunglasses|wristwatch strap)\b/i,
    ],
  },
  {
    slug: 'beauty-personal-care',
    aliases: ['beauty & personal care', 'beauty & health', 'skincare', 'cosmetics'],
    keywords: [
      /\b(serum|moisturizer|sunscreen|cleanser|hair dryer|straightener|clipper|trimmer|shaver|makeup|brush set|perfume|massage gun|facial)\b/i,
    ],
  },
  {
    slug: 'baby-childrens-products',
    aliases: ["baby & children's products", 'mother & kids', 'baby products'],
    keywords: [
      /\b(baby|toddler|stroller|baby monitor|diaper|feeding bottle|pacifier|baby carrier|crib|kids clothes|bib)\b/i,
    ],
  },
  {
    slug: 'sports-outdoor',
    aliases: ['sports & outdoor', 'sports & entertainment', 'fitness', 'camping'],
    keywords: [
      /\b(dumbbell|yoga mat|resistance band|tent|sleeping bag|headlamp|cycling|bicycle|helmet|hiking|camping|water bottle|jump rope|football)\b/i,
    ],
  },
  {
    slug: 'automotive-accessories',
    aliases: ['automotive accessories', 'automobiles & motorcycles', 'car electronics'],
    keywords: [
      /\b(dash\s?cam|car charger|tire inflator|obd2|car vacuum|jump starter|car mount|seat cover|headlight|wiper|motorcycle)\b/i,
    ],
  },
  {
    slug: 'tools-hardware',
    aliases: ['tools & hardware', 'tools', 'home improvement'],
    keywords: [
      /\b(drill|screwdriver|wrench|multimeter|soldering|toolbox|laser level|pliers|hammer|socket set|saw|caliper|crimper)\b/i,
    ],
  },
  {
    slug: 'toys-hobbies',
    aliases: ['toys & hobbies', 'toys', 'games'],
    keywords: [
      /\b(building blocks|rc car|toy drone|puzzle|lego|board game|action figure|plush|stem kit|model kit|chess)\b/i,
    ],
  },
  {
    slug: 'office-supplies',
    aliases: ['office supplies', 'office & school supplies', 'stationery'],
    keywords: [
      /\b(label printer|thermal printer|notebook|fountain pen|desk organizer|stapler|calculator|whiteboard|paper shredder|ergonomic stand)\b/i,
    ],
  },
  {
    slug: 'pet-supplies',
    aliases: ['pet supplies', 'pet products', 'dog & cat'],
    keywords: [
      /\b(pet feeder|dog leash|cat litter|pet collar|pet grooming|pet bed|scratching post|pet bowl|aquarium|dog harness)\b/i,
    ],
  },
];

function findMarketHubCategory(categories: Category[], slug: string): Category | undefined {
  return categories.find((c) => c.slug.toLowerCase() === slug.toLowerCase());
}

/**
 * Classifies a discovered product into MarketHub's existing canonical Category taxonomy
 * without inventing duplicate categories.
 * Priority:
 * 1) Deterministic title/attribute analysis & supplier category match
 * 2) Discovery category mapping
 * 3) Optional Gemini fallback when GEMINI_API_KEY is configured and deterministic score < 0.72
 * 4) If still uncertain (< 0.55), flags `uncertain: true` for Exception Review queue.
 */
export async function classifyDiscoveredProduct(input: {
  title: string;
  description?: string;
  supplierCategoryHint?: string | null;
  mappedMarketHubCategorySlug?: string | null;
  categories: Category[];
}): Promise<ClassificationResult> {
  const { title, description = '', supplierCategoryHint = '', mappedMarketHubCategorySlug = '', categories } = input;
  const text = `${title} ${description}`.trim().toLowerCase();
  const hint = (supplierCategoryHint ?? '').trim().toLowerCase();

  // Score deterministic keyword rules across canonical taxonomy
  const scored: Array<{ slug: string; score: number; matched: number }> = [];
  for (const rule of CATEGORY_RULES) {
    let matched = 0;
    for (const re of rule.keywords) {
      const m = text.match(new RegExp(re.source, 'gi'));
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
  const mappedCat = mappedMarketHubCategorySlug
    ? findMarketHubCategory(categories, mappedMarketHubCategorySlug)
    : undefined;

  // Case 1: Strong exact supplier alias + title agrees -> highest confidence
  if (topRule && topRule.score >= 0.55 && (!secondRule || topRule.score - secondRule.score >= 0.15)) {
    const targetCat = findMarketHubCategory(categories, topRule.slug);
    if (targetCat) {
      return {
        categoryId: targetCat.id,
        categorySlug: targetCat.slug,
        categoryName: targetCat.name,
        confidence: Number(Math.min(0.97, 0.65 + topRule.matched * 0.1).toFixed(2)),
        method: hint ? 'supplier_mapping' : 'deterministic_rules',
        reason: `Matched canonical category "${targetCat.name}" via product attributes and supplier classification.`,
        uncertain: false,
      };
    }
  }

  // Case 2: Exact canonical category name/slug in supplier hint
  if (hint) {
    const exact = categories.find(
      (c) => c.name.toLowerCase() === hint || c.slug.toLowerCase() === hint,
    );
    if (exact) {
      return {
        categoryId: exact.id,
        categorySlug: exact.slug,
        categoryName: exact.name,
        confidence: 0.9,
        method: 'exact_taxonomy',
        reason: `Exact MarketHub taxonomy match for supplier category "${supplierCategoryHint}".`,
        uncertain: false,
      };
    }
  }

  // Case 3: Mapped category from category-scoped discovery query — verify no severe mismatch
  if (mappedCat) {
    if (!topRule || topRule.slug === mappedCat.slug || topRule.score < 0.55) {
      // If product has at least minimal length or some clue, trust category-scoped discovery;
      // If title looks contradictory or gibberish / cross-category strong hit, lower confidence
      const strongOtherConflict = Boolean(topRule && topRule.slug !== mappedCat.slug && topRule.score >= 0.5);
      if (!strongOtherConflict && title.trim().length >= 5) {
        return {
          categoryId: mappedCat.id,
          categorySlug: mappedCat.slug,
          categoryName: mappedCat.name,
          confidence: 0.84,
          method: 'supplier_mapping',
          reason: `Verified via category-scoped AliExpress query mapped to "${mappedCat.name}".`,
          uncertain: false,
        };
      }
    }
  }

  // Case 4: Moderate deterministic rule match (unless it contradicts mapped discovery category at low score)
  const conflictWithMapped = Boolean(mappedCat && topRule && topRule.slug !== mappedCat.slug && topRule.score < 0.65);
  if (topRule && topRule.score >= 0.28 && !conflictWithMapped) {
    const targetCat = findMarketHubCategory(categories, topRule.slug);
    if (targetCat) {
      return {
        categoryId: targetCat.id,
        categorySlug: targetCat.slug,
        categoryName: targetCat.name,
        confidence: 0.72,
        method: 'deterministic_rules',
        reason: `Classified into "${targetCat.name}" from title/description terms.`,
        uncertain: false,
      };
    }
  }

  // Case 5: Optional Gemini fallback when GEMINI_API_KEY is configured
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  if (geminiKey && geminiKey !== 'MY_GEMINI_API_KEY' && categories.length > 0) {
    try {
      const ai = new GoogleGenAI({
        apiKey: geminiKey,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });
      const allowed = categories.map((c) => `${c.slug}: ${c.name}`).join('\n');
      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Classify this product into ONE MarketHub category slug from the list below. If uncertain, return confidence below 0.5.\nTitle: ${title}\nDescription: ${description.slice(0, 300)}\nSupplier hint: ${supplierCategoryHint}\nCategories:\n${allowed}`,
        system_instruction: 'Return strict JSON classification using only provided category slugs.',
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              slug: { type: 'string' },
              confidence: { type: 'number' },
              reason: { type: 'string' },
            },
            required: ['slug', 'confidence', 'reason'],
          },
        },
      });
      const raw = interaction.output_text?.trim();
      if (raw) {
        const parsed = JSON.parse(raw) as { slug: string; confidence: number; reason: string };
        const matchedCat = findMarketHubCategory(categories, parsed.slug);
        const conf = Number(Math.max(0, Math.min(1, parsed.confidence)).toFixed(2));
        if (matchedCat) {
          return {
            categoryId: matchedCat.id,
            categorySlug: matchedCat.slug,
            categoryName: matchedCat.name,
            confidence: conf,
            method: conf >= 0.55 ? 'gemini_ai' : 'uncertain',
            reason: parsed.reason || 'Gemini category classification.',
            uncertain: conf < 0.55,
          };
        }
      }
    } catch {
      // Fall through cleanly to uncertain exception queue if Gemini is unavailable
    }
  }

  // Case 6: Uncertain — queue for admin exception review instead of guessing wrong category
  const fallbackCat = mappedCat ?? categories[0] ?? {
    id: 'cat-smartphones',
    slug: 'smartphones',
    name: 'Smartphones & Tablets',
    sortOrder: 1,
  };
  return {
    categoryId: fallbackCat.id,
    categorySlug: fallbackCat.slug,
    categoryName: fallbackCat.name,
    confidence: 0.35,
    method: 'uncertain',
    reason: `Unable to confidently classify "${title}" into an existing MarketHub category; routed to Exception Review queue.`,
    uncertain: true,
  };
}

export interface UnifiedCatalogMatchOutcome {
  kind: 'exact_match' | 'ambiguous_match' | 'no_match';
  matchedProduct: Product | null;
  confidence: number;
  reason: string;
}

/**
 * Matches a discovered supplier product against existing canonical MarketHub products.
 * - High confidence (>= 0.80 or exact valid GTIN) -> attach as separate seller listing without altering vendor listings.
 * - Ambiguous (0.45 .. 0.79) -> hold in exception review queue so an admin decides merge vs separate product.
 * - Low (< 0.45 or incompatible specs like 256GB vs 512GB) -> create a separate canonical product.
 */
export function matchAgainstUnifiedCatalog(input: {
  title: string;
  gtin?: string | null;
  imageUrl?: string;
  existingProducts: Product[];
}): UnifiedCatalogMatchOutcome {
  const cleanGtin = validateGtin(input.gtin ?? undefined);
  if (cleanGtin) {
    const gtinHit = input.existingProducts.find(
      (p) => p.gtin && validateGtin(p.gtin) === cleanGtin,
    );
    if (gtinHit) {
      return {
        kind: 'exact_match',
        matchedProduct: gtinHit,
        confidence: 0.99,
        reason: `Exact GTIN match (${cleanGtin}) with canonical product "${gtinHit.name}".`,
      };
    }
  }

  let bestExact: { product: Product; confidence: number } | null = null;
  let bestAmbiguous: { product: Product; confidence: number } | null = null;

  for (const product of input.existingProducts) {
    if (!product.isApproved) continue;
    const score = computeProductMatchScore(input.title, product.name, {
      imageUrlA: input.imageUrl,
      imageUrlB: product.images[0],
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
      kind: 'exact_match',
      matchedProduct: bestExact.product,
      confidence: bestExact.confidence,
      reason: `Matched existing MarketHub canonical product "${bestExact.product.name}" (confidence ${(bestExact.confidence * 100).toFixed(0)}%).`,
    };
  }

  if (bestAmbiguous) {
    return {
      kind: 'ambiguous_match',
      matchedProduct: bestAmbiguous.product,
      confidence: bestAmbiguous.confidence,
      reason: `Possible match with "${bestAmbiguous.product.name}" (confidence ${(bestAmbiguous.confidence * 100).toFixed(0)}%); queued for exception review.`,
    };
  }

  return {
    kind: 'no_match',
    matchedProduct: null,
    confidence: 0,
    reason: 'No existing canonical MarketHub product matched; creating new canonical catalog product.',
  };
}
