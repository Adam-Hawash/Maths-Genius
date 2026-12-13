// @ts-nocheck
import { NextResponse } from "next/server";
import { gradeWritingSmart } from "@/lib/smart-grader";
import { verifyAdminRequest } from "@/lib/admin-session";
export const runtime = "nodejs";
export const maxDuration = 180;
export async function POST(request) {
  try {
    var admGate = await verifyAdminRequest();
    if (!admGate) {
      return NextResponse.json({ error: "غير مصرح — تسجيل دخول الأدمن مطلوب" }, { status: 401 });
    }
    var body = await request.json();
    var writingAnswers = body.writingAnswers || [];
    if (!writingAnswers || writingAnswers.length === 0) {
      return NextResponse.json({ success: true, graded: [], totalAwarded: 0, totalMax: 0 });
    }
    var totalMax = 0;
    writingAnswers.forEach(function(wa) {
      totalMax += wa.points || 0;
    });
    var outcome = await gradeWritingSmart(writingAnswers);
    var graded = outcome.graded;
    var totalAwarded = 0;
    for (var i = 0; i < graded.length; i++) {
      totalAwarded += graded[i].awardedPoints || 0;
    }
    return NextResponse.json({
      success: true,
      graded,
      totalAwarded,
      totalMax,
      aiUsed: outcome.aiUsed
    });
  } catch (error) {
    console.error("Grade writing error:", error);
    return NextResponse.json({ error: "Error: " + (error.message || "Unknown") }, { status: 500 });
  }
}
