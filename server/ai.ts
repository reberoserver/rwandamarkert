import { GoogleGenAI } from '@google/genai';
import { computeProductMatchScore } from './domain.ts';

function getGeminiClient(): GoogleGenAI | null {
  const key = process.env.GEMINI_API_KEY?.trim();
  if (!key || key === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey: key,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

export interface AiMatchResult {
  shouldGroup: boolean;
  confidence: number;
  aiMode: 'gemini' | 'deterministic_fallback';
  normalizedCanonicalName: string;
  brand: string;
  model: string;
  rationale: string;
  mismatchReason: string | null;
}

export async function evaluateProductMatch(
  titleA: string,
  descriptionA: string,
  titleB: string,
  descriptionB: string,
  imageUrlA?: string,
  imageUrlB?: string,
): Promise<AiMatchResult & { imageSimilarity: number | null }> {
  // Always run deterministic spec compatibility first so materially different specs are never merged
  const deterministic = computeProductMatchScore(titleA, titleB, { imageUrlA, imageUrlB });
  if (!deterministic.compatible) {
    return {
      shouldGroup: false,
      confidence: deterministic.confidence,
      aiMode: 'deterministic_fallback',
      normalizedCanonicalName: titleA,
      brand: '',
      model: '',
      rationale: deterministic.mismatchReason ?? 'Specifications differ materially.',
      mismatchReason: deterministic.mismatchReason,
      imageSimilarity: deterministic.imageSimilarity,
    };
  }

  const ai = getGeminiClient();
  if (!ai) {
    return {
      shouldGroup: deterministic.shouldGroup,
      confidence: deterministic.confidence,
      aiMode: 'deterministic_fallback',
      normalizedCanonicalName: titleA,
      brand: '',
      model: '',
      rationale: deterministic.shouldGroup
        ? 'Deterministic brand, model, and capacity normalization confirmed equivalent product.'
        : 'Token and specification overlap below automatic grouping threshold.',
      mismatchReason: deterministic.mismatchReason,
      imageSimilarity: deterministic.imageSimilarity,
    };
  }

  const prompt = [
    'Compare these two e-commerce product listings for Rwanda MarketHub.',
    'Determine if they represent the EXACT same physical product specification (same brand, model, tier like Ultra/Pro, storage/RAM, and pack weight).',
    'Never group products with materially different storage capacities, screen sizes, weights, or model generations.',
    `Listing A Title: ${titleA}`,
    `Listing A Description: ${descriptionA}`,
    `Listing B Title: ${titleB}`,
    `Listing B Description: ${descriptionB}`,
  ].join('\n');

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction:
      'You are an e-commerce product catalog deduplication specialist. Be strict about hardware capacities and model tiers.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          shouldGroup: { type: 'boolean' },
          confidence: { type: 'number' },
          normalizedCanonicalName: { type: 'string' },
          brand: { type: 'string' },
          model: { type: 'string' },
          rationale: { type: 'string' },
          mismatchReason: { type: 'string' },
        },
        required: ['shouldGroup', 'confidence', 'normalizedCanonicalName', 'brand', 'model', 'rationale'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini API returned an empty matching response.');
  }

  const parsed = JSON.parse(rawText) as {
    shouldGroup: boolean;
    confidence: number;
    normalizedCanonicalName: string;
    brand: string;
    model: string;
    rationale: string;
    mismatchReason?: string;
  };

  const clampedConfidence = Number(Math.max(0, Math.min(1, parsed.confidence)).toFixed(2));
  return {
    shouldGroup: Boolean(parsed.shouldGroup && deterministic.compatible),
    confidence: clampedConfidence,
    aiMode: 'gemini',
    normalizedCanonicalName: parsed.normalizedCanonicalName || titleA,
    brand: parsed.brand || '',
    model: parsed.model || '',
    rationale: parsed.rationale,
    mismatchReason: parsed.mismatchReason || null,
    imageSimilarity: deterministic.imageSimilarity,
  };
}

export interface MarketBriefResult {
  aiMode: 'gemini' | 'deterministic_fallback';
  summary: string;
  opportunities: string[];
  pricingNote: string;
}

export async function generateMarketIntelligenceBrief(stats: {
  country: string;
  totalProducts: number;
  totalListings: number;
  topSearched: { name: string; searches: number }[];
  priceDrops: { name: string; dropPercent: number }[];
}): Promise<MarketBriefResult> {
  const ai = getGeminiClient();
  if (!ai) {
    const topItem = stats.topSearched[0]?.name ?? 'Flagship electronics';
    const topDrop = stats.priceDrops[0];
    return {
      aiMode: 'deterministic_fallback',
      summary: `Observed catalog telemetry for ${stats.country} covers ${stats.totalProducts} canonical products across ${stats.totalListings} verified and feed listings. Search interest is highest on ${topItem}.`,
      opportunities: [
        topDrop
          ? `${topDrop.name} recorded a ${topDrop.dropPercent}% observed price reduction, signaling active seller competition.`
          : 'Compare multi-seller spreads before stocking high-ticket electronics.',
        'Keep regional EAC listings normalized in RWF to spot cross-border arbitrage gaps.',
      ],
      pricingNote: 'Based strictly on observed listing prices and platform search logs; unverified external sales volumes are excluded.',
    };
  }

  const prompt = `Analyze these observed Rwanda MarketHub metrics (never invent sales volume numbers): ${JSON.stringify(stats)}`;

  const interaction = await ai.interactions.create({
    model: 'gemini-4-hydrogen',
    input: prompt,
    system_instruction:
      'You are a concise East African e-commerce market intelligence analyst. Only cite numbers present in the provided observed data.',
    store: false,
    response_format: {
      type: 'text',
      mime_type: 'application/json',
      schema: {
        type: 'object',
        properties: {
          summary: { type: 'string' },
          opportunities: { type: 'array', items: { type: 'string' } },
          pricingNote: { type: 'string' },
        },
        required: ['summary', 'opportunities', 'pricingNote'],
      },
    },
  });

  const rawText = interaction.output_text?.trim();
  if (!rawText) {
    throw new Error('Gemini API returned an empty market brief.');
  }
  const parsed = JSON.parse(rawText) as Omit<MarketBriefResult, 'aiMode'>;
  return {
    aiMode: 'gemini',
    summary: parsed.summary,
    opportunities: parsed.opportunities,
    pricingNote: parsed.pricingNote,
  };
}
