// @ts-nocheck
import { NextResponse } from "next/server";
import { deleteParentPushSubscription, deleteStudentPushSubscription } from "@/lib/push";
export async function POST(request) {
  try {
    var body = null;
    try {
      body = await request.json();
    } catch (e) {
      body = null;
    }
    var endpoint = body ? String(body.endpoint || "") : "";
    if (!endpoint) return NextResponse.json({ ok: false, error: "طلب ناقص" }, { status: 400 });
    await deleteParentPushSubscription(endpoint);
    /* (و137) امسح من اشتراكات الطلاب برضه لو كان مسجّل من حساب طالب */
    await deleteStudentPushSubscription(endpoint);
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("[push] unsubscribe error:", e);
    return NextResponse.json({ ok: false, error: "حدث خطأ مؤقت" }, { status: 500 });
  }
}
