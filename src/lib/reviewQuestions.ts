import { db } from "@/db";
import { businesses, questions } from "@/db/schema";
import { resolveQuestionsSource } from "@/lib/questionsLink";
import { and, eq } from "drizzle-orm";
import type { QuestionType } from "@/lib/questionTypes";

export type ReviewQuestionBusiness = {
  id: string;
  name: string;
  slug: string;
  logoUrl: string | null;
  enabled: boolean;
  billingMode: string;
  razorpaySubscriptionStatus: string | null;
  paidUntil: Date | null;
};

export type ReviewQuestionPoolRow = {
  id: string;
  text: string;
  type: QuestionType;
  options: string[] | null;
  alwaysAsk: boolean;
};

const QUESTIONS_CACHE_TTL_MS = 15_000;
const questionsCache = new Map<
  string,
  { expiresAt: number; business: ReviewQuestionBusiness; pool: ReviewQuestionPoolRow[] }
>();

export async function loadBusinessQuestionPool(slug: string) {
  const cached = questionsCache.get(slug);
  if (cached && cached.expiresAt > Date.now()) return cached;

  const [business] = await db
    .select({
      id: businesses.id,
      name: businesses.name,
      slug: businesses.slug,
      logoUrl: businesses.logoUrl,
      enabled: businesses.enabled,
      billingMode: businesses.billingMode,
      razorpaySubscriptionStatus: businesses.razorpaySubscriptionStatus,
      paidUntil: businesses.paidUntil,
      questionsSourceId: businesses.questionsSourceId,
    })
    .from(businesses)
    .where(eq(businesses.slug, slug))
    .limit(1);

  if (!business) return null;

  // Branches may share a parent's question set — resolve the link first.
  const { sourceId } = await resolveQuestionsSource(business);

  const poolRows = await db
    .select({
      id: questions.id,
      text: questions.text,
      type: questions.type,
      options: questions.options,
      alwaysAsk: questions.alwaysAsk,
    })
    .from(questions)
    .where(and(eq(questions.businessId, sourceId), eq(questions.active, true)))
    .orderBy(questions.position);

  const pool: ReviewQuestionPoolRow[] = poolRows.map((q) => ({
    ...q,
    type: q.type as QuestionType,
  }));

  const businessInfo: ReviewQuestionBusiness = {
    id: business.id,
    name: business.name,
    slug: business.slug,
    logoUrl: business.logoUrl,
    enabled: business.enabled,
    billingMode: business.billingMode,
    razorpaySubscriptionStatus: business.razorpaySubscriptionStatus,
    paidUntil: business.paidUntil,
  };
  const entry = { expiresAt: Date.now() + QUESTIONS_CACHE_TTL_MS, business: businessInfo, pool };
  questionsCache.set(slug, entry);
  return entry;
}
