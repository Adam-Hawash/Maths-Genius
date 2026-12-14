// @ts-nocheck
import { NextResponse } from "next/server";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import { gradeImageAnswer } from "@/lib/ai-image-grader";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(request) {
  try {
    /* التحصين v3: تحديد المعدّل على مسارات الـ AI — حماية التكلفة من الإساءة */
    var rlBlocked = rateLimitRequest(request, {
      key: "ai-grade-image:ip:" + clientIp(request),
      limit: 10,
      message: "طلبات كتيرة على المساعد الذكي — استنى دقيقة"
    });
    if (rlBlocked) return rlBlocked;
    var body = await request.json();
    var result = await gradeImageAnswer({
      mediaId: body.mediaId,
      question: body.question || "",
      modelAnswer: body.modelAnswer || "",
      acceptedAnswers: Array.isArray(body.acceptedAnswers) ? body.acceptedAnswers : [],
      maxPoints: typeof body.maxPoints === "number" ? body.maxPoints : 5
    });
    return NextResponse.json(result, { status: 200 });
  } catch (error) {
    console.error("[AI Grade Image] Error:", error);
    return NextResponse.json({
      extractedAnswer: "",
      isCorrect: false,
      feedback: "خطأ في التصحيح",
      awardedPoints: 0,
      maxPoints: 5,
      error: error.message || "Server error"
    }, { status: 200 });
  }
}
