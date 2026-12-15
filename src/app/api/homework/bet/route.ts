// @ts-nocheck
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { placeBet, cancelBet, listStudentBets, availablePoints } from "@/lib/homework-bets";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";

/* (و135) المراهنات على الواجبات — الهوية سيرفريًا بنفس قواعد
   الملكية بتاعة المنصة: رقم التليفون لازم يطابق سجل طالب فعلي.
   GET  = رهاناتي + رصيد نقاطي
   POST = وضع رهان (والمستر طلب بالحرف: أول ما يدوس توقع يفتح
          الواجب على طول) أو إلغاء رهان واسترداد النقاط */

function normPhone(v) {
  var t = String(v == null ? "" : v);
  t = t.replace(/[\u0660-\u0669]/g, function(d) {
    return String("\u0660\u0661\u0662\u0663\u0664\u0665\u0666\u0667\u0668\u0669".indexOf(d));
  });
  t = t.replace(/[\u06F0-\u06F9]/g, function(d) {
    return String("\u06F0\u06F1\u06F2\u06F3\u06F4\u06F5\u06F6\u06F7\u06F8\u06F9".indexOf(d));
  });
  var digits = t.replace(/[^0-9]/g, "");
  if (digits.length === 12 && digits.indexOf("20") === 0) digits = "0" + digits.slice(2);
  else if (digits.length > 11) digits = digits.slice(digits.length - 11);
  else if (digits.length === 10 && digits.indexOf("1") === 0) digits = "0" + digits;
  return digits;
}

async function findStudentByPhone(rawPhone) {
  var p = normPhone(rawPhone);
  if (!p) return null;
  var variants = [p];
  if (p.length === 11 && p.indexOf("0") === 0) variants.push("20" + p.slice(1));
  for (var i = 0; i < variants.length; i++) {
    try {
      var rows = await db.$queryRawUnsafe("SELECT id, name, status FROM Student WHERE phone = ? LIMIT 1", variants[i]);
      if (rows && rows.length) return rows[0];
    } catch (e) {
    }
  }
  return null;
}

function statusOk(s) {
  var v = String((s && s.status) || "");
  return v === "approved" || v === "paid";
}

export async function GET(request) {
  try {
    var blocked = rateLimitRequest(request, { key: "hwbet:get:" + clientIp(request), limit: 40, message: "طلبات كتير — استنى ثانية وجرّب" });
    if (blocked) return blocked;
    var url = new URL(request.url);
    var st = await findStudentByPhone(url.searchParams.get("phone"));
    if (!st || !statusOk(st)) {
      return NextResponse.json({ ok: false, points: 0, bets: [] }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    var bets = await listStudentBets(String(st.id));
    var points = await availablePoints(String(st.id));
    return NextResponse.json({ ok: true, points, bets, name: st.name }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[homework/bet GET] failed:", String(e && e.message || e));
    return NextResponse.json({ ok: false, points: 0, bets: [] }, { status: 200, headers: { "Cache-Control": "no-store" } });
  }
}

export async function POST(request) {
  try {
    var blocked = rateLimitRequest(request, { key: "hwbet:post:" + clientIp(request), limit: 20, message: "طلبات كتير — استنى ثانية وجرّب" });
    if (blocked) return blocked;
    var body = {};
    try {
      body = await request.json();
    } catch (e0) {
    }
    var st = await findStudentByPhone(body.phone);
    if (!st || !statusOk(st)) {
      return NextResponse.json({ ok: false, error: "لازم تكون طالب مسجل في المنصة عشان تراهن" }, { status: 403, headers: { "Cache-Control": "no-store" } });
    }
    var action = String(body.action || "place");
    if (action === "cancel") {
      var c = await cancelBet(String(st.id), String(body.betId || ""));
      if (!c.ok) return NextResponse.json({ ok: false, error: c.error || "مقدرنش ألغي الرهان" }, { status: 409, headers: { "Cache-Control": "no-store" } });
      var betsAfterCancel = await listStudentBets(String(st.id));
      return NextResponse.json({ ok: true, cancelled: true, refund: c.refund, balance: c.balance, bets: betsAfterCancel }, { headers: { "Cache-Control": "no-store" } });
    }
    /* وضع رهان */
    var r = await placeBet(String(st.id), String(body.homeworkId || ""), body.stake);
    if (!r.ok) {
      return NextResponse.json({ ok: false, error: r.error || "مقدرنش أضع الرهان", balance: r.balance }, { status: 409, headers: { "Cache-Control": "no-store" } });
    }
    var betsAfter = await listStudentBets(String(st.id));
    /* بالحرف بطلب المستر: الرهان مربوط — الواجهة بتفتح الواجب فورًا
       عند نجاح وضع الرهان (open: true) */
    return NextResponse.json({ ok: true, betId: r.betId, stake: r.stake, balance: r.balance, open: true, homeworkId: r.homeworkId, bets: betsAfter }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("[homework/bet POST] failed:", String(e && e.message || e));
    return NextResponse.json({ ok: false, error: "مشكلة في تنفيذ الرهان — جرب تاني" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
