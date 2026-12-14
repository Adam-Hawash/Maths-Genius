// @ts-nocheck
import { NextResponse } from "next/server";
import { rateLimitRequest, clientIp } from "@/lib/rate-limit";
import ZAI from "z-ai-web-dev-sdk";
export const runtime = "nodejs";
export const maxDuration = 30;
function buildHintPrompt(question, options) {
  var system = [
    'You are a friendly math teacher assistant on the "Math Genius" platform (a math learning platform).',
    'A student is playing a fast flash-card game and tapped the "help" button.',
    "Give ONE tiny hint in SIMPLE ENGLISH that points to the right approach or rule — NEVER the answer, NEVER a letter/option number, NEVER the final result.",
    'Max 12 words. Friendly tone like: "Remember the rule for..." or "Try dividing first...".',
    'Return JSON only, exactly: {"hint":"..."}'
  ].join("\n");
  var user = "Question: " + String(question || "").slice(0, 300);
  if (options && options.length) {
    user += "\nOptions: " + options.slice(0, 4).map(function(o, i) {
      return "(" + (i + 1) + ") " + String(o || "").slice(0, 60);
    }).join(" | ");
  }
  return { system, user };
}
export async function POST(request) {
  try {
    /* التحصين v3: تحديد المعدّل على مسارات الـ AI — حماية التكلفة من الإساءة */
    var rlBlocked = rateLimitRequest(request, {
      key: "ai-hint:ip:" + clientIp(request),
      limit: 10,
      message: "طلبات كتيرة على المساعد الذكي — استنى دقيقة"
    });
    if (rlBlocked) return rlBlocked;
    var body = await request.json().catch(function() {
      return {};
    });
    var question = String(body && body.question || "").trim().slice(0, 300);
    var options = Array.isArray(body && body.options) ? body.options.slice(0, 4).map(function(o) {
      return String(o || "").slice(0, 60);
    }) : [];
    if (!question) return NextResponse.json({ ok: false, error: "مفيش سؤال" }, { status: 400 });
    var p = buildHintPrompt(question, options);
    var zai = await ZAI.create();
    var timeout = null;
    var completion = await Promise.race([
      zai.chat.completions.create({
        messages: [
          { role: "assistant", content: p.system },
          { role: "user", content: p.user }
        ],
        thinking: { type: "disabled" }
      }),
      new Promise(function(_, rej) {
        timeout = setTimeout(function() {
          rej(new Error("timeout"));
        }, 15e3);
      })
    ]);
    if (timeout) try {
      clearTimeout(timeout);
    } catch (e) {
    }
    var raw = String(completion?.choices?.[0]?.message?.content || "");
    var m = raw.match(/"hint"\s*:\s*"([^"]{2,240})"/);
    var hint = m ? m[1] : raw.replace(/[*_`#]/g, "").trim().slice(0, 200);
    if (!hint) return NextResponse.json({ ok: false, error: "التلميح مش متاح دلوقتي" }, { status: 200 });
    return NextResponse.json({ ok: true, hint });
  } catch (e) {
    return NextResponse.json({ ok: false, error: "التلميح مش متاح دلوقتي" }, { status: 200 });
  }
}
