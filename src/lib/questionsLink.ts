import { db } from "@/db";
import { businesses } from "@/db/schema";
import { and, eq, ne } from "drizzle-orm";

const MAX_LINK_DEPTH = 5;

type LinkRow = {
  id: string;
  name: string;
  adminId: string;
  questionsSourceId: string | null;
};

async function loadLinkRow(id: string): Promise<LinkRow | null> {
  const [row] = await db
    .select({
      id: businesses.id,
      name: businesses.name,
      adminId: businesses.adminId,
      questionsSourceId: businesses.questionsSourceId,
    })
    .from(businesses)
    .where(eq(businesses.id, id))
    .limit(1);
  return row ?? null;
}

/**
 * Follow the questionsSourceId chain to the business whose question set is
 * actually used. Chains are allowed (branch → parent → grandparent); depth is
 * capped so a stray cycle can never loop forever.
 */
export async function resolveQuestionsSource(business: {
  id: string;
  questionsSourceId: string | null;
}): Promise<{ sourceId: string; sourceName: string | null; linked: boolean }> {
  const seen = new Set<string>([business.id]);
  let current: { id: string; questionsSourceId: string | null } = business;
  let sourceName: string | null = null;

  for (let depth = 0; current.questionsSourceId && depth < MAX_LINK_DEPTH; depth++) {
    const nextId = current.questionsSourceId;
    if (seen.has(nextId)) break;
    seen.add(nextId);
    const next = await loadLinkRow(nextId);
    if (!next) break;
    sourceName = next.name;
    current = next;
  }

  return {
    sourceId: current.id,
    sourceName,
    linked: current.id !== business.id,
  };
}

/**
 * Validate setting business.questionsSourceId = sourceId.
 * Pass null/empty sourceId to unlink (always valid).
 * Returns an error message, or null when the link is allowed.
 */
export async function questionsLinkError(
  businessId: string,
  adminId: string,
  sourceId: string | null
): Promise<string | null> {
  if (!sourceId) return null;
  if (sourceId === businessId) {
    return "A business can't share questions with itself.";
  }

  const target = await loadLinkRow(sourceId);
  if (!target || target.adminId !== adminId) {
    return "That business was not found.";
  }

  // Walk the target's own chain — if it leads back to this business, linking
  // here would create a circle.
  const seen = new Set<string>([target.id]);
  let current = target;
  for (let depth = 0; current.questionsSourceId && depth < MAX_LINK_DEPTH; depth++) {
    const nextId = current.questionsSourceId;
    if (nextId === businessId) return "That would create a circular link.";
    if (seen.has(nextId)) break;
    seen.add(nextId);
    const next = await loadLinkRow(nextId);
    if (!next) break;
    current = next;
  }

  return null;
}

/** Other businesses under the same admin that can be picked as a questions source. */
export async function listLinkableBusinesses(adminId: string, excludeId: string) {
  return db
    .select({ id: businesses.id, name: businesses.name })
    .from(businesses)
    .where(and(eq(businesses.adminId, adminId), ne(businesses.id, excludeId)))
    .orderBy(businesses.name);
}

/** Names of businesses currently sharing this business's question set. */
export async function listLinkedBranchNames(businessId: string): Promise<string[]> {
  const rows = await db
    .select({ name: businesses.name })
    .from(businesses)
    .where(eq(businesses.questionsSourceId, businessId))
    .orderBy(businesses.name);
  return rows.map((r) => r.name);
}
