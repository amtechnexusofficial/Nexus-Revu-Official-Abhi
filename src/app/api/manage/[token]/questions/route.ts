import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { businesses, questions } from "@/db/schema";
import {
  validateQuestionSet,
  type IncomingQuestion,
} from "@/lib/questions";
import { billingPublicStatus } from "@/lib/billing";
import { getSessionAdminId } from "@/lib/auth";
import { replaceBusinessQuestions } from "@/lib/replaceQuestions";
import {
  listLinkableBusinesses,
  listLinkedBranchNames,
  resolveQuestionsSource,
} from "@/lib/questionsLink";
import { eq } from "drizzle-orm";

async function loadByToken(token: string) {
  const [business] = await db
    .select()
    .from(businesses)
    .where(eq(businesses.manageToken, token));
  return business ?? null;
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const business = await loadByToken(token);
  if (!business) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // A linked branch reads the shared question set of its source business.
  const { sourceId, sourceName, linked } = await resolveQuestionsSource(business);

  const sessionAdminId = await getSessionAdminId();
  const isAdmin = sessionAdminId === business.adminId;

  const [rows, linkableBusinesses, linkedBranchNames] = await Promise.all([
    db
      .select()
      .from(questions)
      .where(eq(questions.businessId, sourceId))
      .orderBy(questions.position),
    isAdmin ? listLinkableBusinesses(business.adminId, business.id) : Promise.resolve([]),
    listLinkedBranchNames(business.id),
  ]);

  return NextResponse.json({
    business: {
      name: business.name,
      logoUrl: business.logoUrl,
      description: business.description,
      reviewThemes: business.reviewThemes,
      whatsappNumber: business.whatsappNumber,
      ...billingPublicStatus(business),
    },
    questions: rows,
    questionsSourceId: business.questionsSourceId,
    questionsSourceName: linked ? sourceName : null,
    linkableBusinesses,
    linkedBranchNames,
  });
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ token: string }> }
) {
  const { token } = await params;
  const business = await loadByToken(token);
  if (!business) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const { questions: incoming }: { questions: IncomingQuestion[] } = await req.json();
  const error = validateQuestionSet(incoming ?? []);
  if (error) return NextResponse.json({ error }, { status: 400 });

  // Writes go to the shared set when this business is linked to another.
  const { sourceId } = await resolveQuestionsSource(business);
  const saved = await replaceBusinessQuestions(sourceId, incoming ?? []);

  return NextResponse.json({ questions: saved });
}
