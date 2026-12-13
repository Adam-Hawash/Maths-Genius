// @ts-nocheck
import { NextResponse } from "next/server";
import { checkExamSequential, checkHwSequential } from "@/lib/sequential-guard";
export const runtime = "nodejs";
export async function GET(request) {
  try {
    var sp = new URL(request.url).searchParams;
    var kind = sp.get("kind") === "homework" ? "homework" : "exam";
    var id = String(sp.get("id") || "");
    var studentId = String(sp.get("studentId") || "");
    if (!id || !studentId) return NextResponse.json({ ok: true, reason: "" });
    var res = kind === "homework" ? await checkHwSequential(id, studentId) : await checkExamSequential(id, studentId);
    return NextResponse.json({ ok: !!res.ok, reason: String(res.reason || ""), code: Number(res.code || 0) });
  } catch (e) {
    return NextResponse.json({ ok: true, reason: "" });
  }
}
