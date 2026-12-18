import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { businesses } from "@/db/schema";
import { questionsLinkError, resolveQuestionsSource } from "@/lib/questionsLink";
import { getSessionAdminId } from "@/lib/auth";
import { eq } from "drizzle-orm";

async function loadByToken(token: string) {
  const [business] = await db
    .select()
    .from(businesses)
    .where(eq(businesses.manageToken, token));
  return business ?? null;
}

/**
 * Link/unlink this business's question set to another business under the same
 * admin (branch sharing). Body: { questionsSourceId: string | null }.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const business = await loadByToken(token);
  if (!business) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const sessionAdminId = await getSessionAdminId();
  if (sessionAdminId !== business.adminId) {
    return NextResponse.json(
      { error: "Only the admin can change shared questions." },
      { status: 403 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as {
    questionsSourceId?: string | null;
  };
  const sourceId =
    typeof body.questionsSourceId === "string" && body.questionsSourceId.trim()
      ? body.questionsSourceId.trim()
      : null;

  const error = await questionsLinkError(business.id, business.adminId, sourceId);
  if (error) return NextResponse.json({ error }, { status: 400 });

  await db
    .update(businesses)
    .set({ questionsSourceId: sourceId })
    .where(eq(businesses.id, business.id));

  const resolved = await resolveQuestionsSource({
    id: business.id,
    questionsSourceId: sourceId,
  });

  return NextResponse.json({
    ok: true,
    questionsSourceId: sourceId,
    questionsSourceName: resolved.linked ? resolved.sourceName : null,
  });
}
