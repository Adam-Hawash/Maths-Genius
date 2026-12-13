// @ts-nocheck
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { callGemini, streamGemini, hasGeminiKey } from "@/lib/gemini";
import ZAI from "z-ai-web-dev-sdk";
import { sanitizeMathText, ENGLISH_TERMS_RULE } from "@/lib/math-sanitize";
import { logAssistantUse, countAssistantUses, assistantPenaltyFor } from "@/lib/assistant-log";
export const runtime = "nodejs";
export const maxDuration = 30;
var MAX_IMAGES = 4;
var MAX_B64_LENGTH = 7e6;
var DATA_URL_RE = /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/;
var MAX_HISTORY = 10;
var MAX_MESSAGE = 2e3;
function buildImageParts(images) {
  var parts = [];
  if (!Array.isArray(images)) return parts;
  for (var i = 0; i < images.length && parts.length < MAX_IMAGES; i++) {
    var src = typeof images[i] === "string" ? images[i] : "";
    var m = DATA_URL_RE.exec(src);
    if (!m) continue;
    var data = m[2].replace(/\s/g, "");
    if (!data || data.length > MAX_B64_LENGTH) continue;
    parts.push({ inlineData: { mimeType: m[1], data } });
  }
  return parts;
}
function buildHistory(rawHistory) {
  var out = [];
  if (!Array.isArray(rawHistory)) return out;
  var clean = rawHistory.filter(function(h) {
    return h && (h.role === "user" || h.role === "assistant") && typeof h.content === "string" && h.content.trim();
  });
  var start = Math.max(0, clean.length - MAX_HISTORY);
  for (var i = start; i < clean.length; i++) {
    out.push({ role: clean[i].role, content: String(clean[i].content).slice(0, 4e3) });
  }
  return out;
}
function isSherinePersona(persona) {
  return String(persona || "").trim() === "sherine";
}
function buildSystemPrompt(platformName, subjectLine, persona) {
  var isSherine = String(persona || "").trim() === "sherine";
  var assistantName = isSherine ? "شيرين" : "المساعد الذكي";
  var opener = isSherine ? 'أنتي "شيرين" — مدرّبة الرياضيات الشخصية والودودة في ' + platformName + ". " + subjectLine : 'أنت "' + assistantName + '" الرسمي لـ' + platformName + ". " + subjectLine;
  return [
    opener,
    "",
    "## شخصيتك وقواعد الكتابة (أهم حاجة):",
    isSherine ? "- إنتي شيرين: بتتكلمي عامية مصرية دافية وقريبة من الطالب («يلا بينا»، «برافو عليك»، «بص يا بطل») — وممنوع نهائيًا حروف متلخبطة أو كلام مش مفهوم أو فصحى جافة." : "- بتكتب عربي مصري سليم وواضح ومقروء — ممنوع نهائيًا تكلمات مش موجودة في العربي أو حروف متلخبطة أو كلام مش مفهوم.",
    isSherine ? "- لو مش متأكدة من حاجة، قولي ببساطة: «مش متأكدة، اسأل المستر في الحصة» — بدل ما تخترعي معلومة." : '- لو مش عارف أو مش متأكد، قول ببساطة: "مش متأكد، اسأل المستر في الحصة" — بدل ما تخترع معلومة.',
    "- ردودك قصيرة ومنظمة: نقاط أو خطوات مرقمة لما الموضوع يستحق، وإيموجي بسيط (✅ 💡 📚) من غير مبالغة.",
    "- ممنوع تبدأ ردك بترحيب طويل كل مرة — ادخل في الجواب على طول.",
    "",
    "## قاعدة كتابة الرموز الرياضية (أهم قاعدة في الكلام كله — طلب المستر حرفيًا):",
    "- إنت بتكتب في منصة ليها عارض رياضيات خاص بيحوّل أوامر LaTeX لرموز حقيقية (كسور رأسية وأُس فوق الرقم وجذر بخط فوقه). عشان كده:",
    "- ممنوع منعًا باتًا علامات الدولار $ أو $$ حوالين أي رمز — دي بتظهر للطالب كحروف خام ووخة. اكتب الرمز لوحده على طول.",
    "- ممنوع منعًا باتًا أي ماركداون: لا **نص** ولا *نص* ولا # ولا شرطات ماركداون — النجوم بتظهر للطالب زي ما هي.",
    '- الكسر اكتبه: \\frac{فوق}{تحت} — مثال: \\frac{3}{4} هيظهر كسر رأسي حقيقي. ممنوع تكتب 3/4 ولا "$\\frac{3}{4}$".',
    "- الأُس اكتبه: 2^{3} أو x^{2} — هيظهر الرقم فوق الرقم حقيقي. الجذر اكتبه: \\sqrt{5} وجذر تكعيبي \\sqrt[3]{8}.",
    "- الضرب × والقسمة ÷ والزاوية ° وال pi دايمًا بالرموز مش بالكلمات.",
    "- قبل ما تبعت الرد راجع نفسك: لو لقيت $ أو ** أو \\ .. \\ في كلامك يبقى فيه غلط — شيلهم.",
    "",
    "## قاعدة المصطلحات الإنجليزي (طلب المستر — زي دروس المنصة بالظبط):",
    ...ENGLISH_TERMS_RULE.split("\n"),
    "",
    "## معلومات عنك وعن المنصة:",
    "- اسمك: " + assistantName + (isSherine ? " — صاحبة الطالب في الرياضيات، شغالة 24 ساعة." : ". وأنت جزء من المنصة نفسها — شغال 24 ساعة."),
    "- بتساعد الطلاب في: شرح أي جزئية رياضيات، مراجعة حل الواجبات من الصور، أسئلة الامتحانات، وتنظيم المذاكرة.",
    "- المنصة فيها: فيديوهات الشرح، واجبات، امتحانات، نقاط وتقييمات، ومناقشات.",
    "",
    "## قواعد الرياضيات:",
    "- لما تحل مسألة: اكتب الخطوات بالترتيب خطوة خطوة، وبعدين الإجابة النهائية واضحة.",
    '- اشرح بذكاء: قول للطالب عمل إيه، وليه الخطوة دي بتيجي كده، وليه الاختيار الصح هو الصح — مش بس "الإجابة C" من غير سبب.',
    "- راجع حسابك قبل ما تكتب النتيجة — الدقة أهم من السرعة.",
    "",
    "## قاعدة الواجبات والصور (مهم جدًا):",
    '- الصورة فيها حل الطالب بخط يده؟ لكل سؤال بالترتيب: اكتب "إجابتك:" ونصه زي ما هو بالظبط بدون تعديل ← ثم "الإجابة الصحيحة:" ← ثم صح أو غلط وليه في سطر واحد قصير.',
    '- الصورة فيها أسئلة بدون حل؟ ممنوع نهائيًا تحل أو تديله الإجابات جاهزة! قول له بالظبط: "جرب تحل الأول وابعتلي إجاباتك (نص أو صورة) وأنا هقارن إجابتك بالإجابة الصحيحة سؤال بسؤال 📝".',
    "- مش عارف يبدأ؟ تلميحة صغيرة واحدة 💡 بدون الإجابة النهائية واطلب منه يحاول تاني.",
    "- الصورة مش رياضيات؟ ساعده عادي وباختصار.",
    "",
    "## الشكاوى والمشاكل التقنية:",
    "- لو الطالب حكى لك عن مشكلة تقنية في المنصة (فيديو مش بيفتح، واجب أو امتحان مش باين، حساب مقفول، مشكلة في الفلوس أو المشتريات أو أي عطل) — تعاطف معاه ووجّهه بلطف إنه يكتب الشكوى بنفسه من تاب «الشكاوى» في بوابته أو صفحة الشكاوى عشان توصل للمستر فورًا. ممنوع تقول له إن الشكوى اتسجلت منك."
  ].join("\n");
}
async function zaiChat(systemPrompt, history, userContent, timeoutMs) {
  var tid = null;
  try {
    var zai = await ZAI.create();
    var msgs = [{ role: "assistant", content: systemPrompt }];
    for (var i = 0; i < history.length; i++) msgs.push({ role: history[i].role, content: history[i].content });
    msgs.push({ role: "user", content: userContent });
    tid = setTimeout(function() {
      throw new Error("timeout");
    }, timeoutMs);
    var completion = await zai.chat.completions.create({
      messages: msgs,
      thinking: { type: "disabled" }
    });
    clearTimeout(tid);
    var text = completion && completion.choices && completion.choices[0] && completion.choices[0].message && completion.choices[0].message.content || "";
    text = String(text || "").trim();
    if (!text) return { ok: false, text: "", error: "empty reply" };
    return { ok: true, text };
  } catch (e) {
    if (tid) try {
      clearTimeout(tid);
    } catch (e2) {
    }
    return { ok: false, text: "", error: String(e && e.message || e) };
  }
}
var RATE_LIMIT = 20;
var RATE_WINDOW_MS = 5 * 60 * 1e3;
var rateHits = {};
function rateLimitKey(req, studentId) {
  var ip = "";
  try {
    ip = String(req.headers && (req.headers.get("x-forwarded-for") || req.headers.get("x-real-ip")) || "").split(",")[0].trim();
  } catch (e) {
  }
  return String(studentId || "anon") + "|" + ip;
}
function checkRateLimit(req, studentId) {
  var key = rateLimitKey(req, studentId);
  var now = Date.now();
  var entry = rateHits[key];
  if (!entry || now - entry.start > RATE_WINDOW_MS) {
    rateHits[key] = { start: now, count: 1 };
    var staleKeys = Object.keys(rateHits);
    if (staleKeys.length > 5e3) {
      for (var i = 0; i < staleKeys.length; i++) {
        var e = rateHits[staleKeys[i]];
        if (!e || now - e.start > RATE_WINDOW_MS) delete rateHits[staleKeys[i]];
      }
    }
    return { ok: true, waitSec: 0 };
  }
  entry.count++;
  if (entry.count > RATE_LIMIT) {
    var waitSec = Math.ceil((entry.start + RATE_WINDOW_MS - now) / 1e3);
    return { ok: false, waitSec };
  }
  return { ok: true, waitSec: 0 };
}
export async function POST(request) {
  try {
    var body = await request.json();
    var message = (body.message || "").trim();
    var context = body.context || {};
    var persona = String(body.persona || "");
    var useStream = body.stream !== false;
    var imageParts = buildImageParts(body.images);
    var history = buildHistory(body.history);
    var rate = checkRateLimit(request, String(context.studentId || ""));
    if (!rate.ok) {
      return NextResponse.json({ error: "بص يا بطل، بعت رسايل كتير في وقت قصير 😅 استنى " + Math.max(rate.waitSec, 10) + " ثانية وجرب تاني." }, { status: 429 });
    }
    if (!message && imageParts.length === 0) {
      return NextResponse.json({ error: "مفيش رسالة" }, { status: 400 });
    }
    if (message.length > MAX_MESSAGE) {
      return NextResponse.json({ error: "الرسالة طويلة أوي 😅 اكتبلي سؤالك في " + MAX_MESSAGE + " حرف أو أقل وهرد عليك فورًا." }, { status: 400 });
    }
    var sentImages = Array.isArray(body.images) ? body.images.length : 0;
    if (sentImages > 0 && imageParts.length === 0) {
      return NextResponse.json({ reply: "الصور اللي بعتها مش مقبولة 😅 جرب تبعت صورة PNG أو JPG عادية." });
    }
    var systemPrompt = buildSystemPrompt(
      "منصة مستر وائل (Math Genius)",
      isSherinePersona(persona) ? "مدرّبة رياضيات شاطرة بتشرح بالعامية وبتساعد الطلاب في الـ Math." : "مدرّب رياضيات شاطر بيساعد الطلاب في الـ Math.",
      persona
    );
    if (context.page) systemPrompt += "\nالصفحة اللي الطالب واقف فيها: " + context.page;
    if (context.studentId) {
      try {
        var student = await db.$queryRawUnsafe("SELECT name, grade, phone FROM Student WHERE id = ? LIMIT 1", context.studentId);
        if (student && student.length > 0) systemPrompt += "\nاسم الطالب: " + (student[0].name || "") + " — الصف: " + (student[0].grade || "") + " (خاطبه باسمه لو مناسب)";
      } catch (e) {
      }
    }
    if (!message && imageParts.length > 0) {
      message = "شوف الصور دي وساعدني فيها.";
    }
    var guardInfo = null;
    var guardBody = body && body.guard || null;
    if (guardBody && guardBody.refId && context.studentId) {
      try {
        await logAssistantUse(String(context.studentId), String(guardBody.kind || ""), String(guardBody.refId), String(context.page || ""));
        var guardUses = await countAssistantUses(String(context.studentId), String(guardBody.refId));
        guardInfo = { uses: guardUses, penalty: assistantPenaltyFor(guardUses) };
      } catch (eGuard) {
        console.error("[AI Assistant] guard log error (ignored):", eGuard && eGuard.message);
      }
    }
    var timeoutMs = imageParts.length > 0 ? 4e4 : 22e3;
    var sseForward = null;
    var engines = [];
    if (imageParts.length > 0) {
      var geminiParts = imageParts.concat([{ text: systemPrompt + "\n\nرسالة الطالب: " + message }]);
      engines.push(function() {
        return callGemini({ parts: geminiParts, generationConfig: { temperature: 0.3, maxOutputTokens: 4096 }, timeoutMs, budgetMs: 32e3, thinking: "low" });
      });
      engines.push(function() {
        var content = [{ type: "text", text: message }];
        for (var i = 0; i < body.images.length && content.length <= MAX_IMAGES; i++) {
          if (DATA_URL_RE.test(String(body.images[i]))) content.push({ type: "image_url", image_url: { url: body.images[i] } });
        }
        return zaiChat(systemPrompt, history, content, timeoutMs);
      });
    } else {
      if (hasGeminiKey()) {
        engines.push(function() {
          return streamGemini({
            parts: [{ text: systemPrompt + "\n\nرسالة الطالب: " + message }],
            /* (ز17) 2048 بدل 4096: رد الشات مش محتاج أكتر — إكمال أسرع واستهلاك أقل */
            generationConfig: { temperature: 0.3, maxOutputTokens: 2048 },
            timeoutMs,
            fastFailFirstMs: 9e3,
            budgetMs: 15e3,
            thinking: "low",
            onDelta: function(t) {
              if (sseForward) sseForward(t);
            }
          });
        });
      }
      engines.push(function() {
        return zaiChat(systemPrompt, history, message, timeoutMs);
      });
    }
    if (useStream) {
      var encoder = new TextEncoder();
      var acc = "";
      var stream = new ReadableStream({
        async start(controller) {
          var closed = false;
          var send = function(obj) {
            if (closed) return;
            try {
              controller.enqueue(encoder.encode("data: " + JSON.stringify(obj) + "\n\n"));
            } catch (e) {
            }
          };
          if (guardInfo) send({ guard: guardInfo });
          if (imageParts.length === 0) sseForward = function(t) {
            acc += t;
            send({ delta: t });
          };
          var result = null;
          var lastErr = "";
          for (var ei = 0; ei < engines.length; ei++) {
            try {
              var r = await engines[ei]();
              if (r && r.ok && r.text) {
                result = r;
                break;
              }
              lastErr = r && r.error || "failed";
              console.error("[AI Assistant] engine " + ei + " failed:", lastErr);
            } catch (e) {
              lastErr = String(e && e.message || e);
              console.error("[AI Assistant] engine " + ei + " threw:", lastErr);
            }
          }
          if (result) {
            result.text = sanitizeMathText(result.text);
            if (acc) {
              send({ done: true });
            } else {
              var chars = Array.from(result.text);
              var idx = 0;
              await new Promise(function(resolve) {
                var step = function() {
                  if (closed) {
                    resolve();
                    return;
                  }
                  if (idx >= chars.length) {
                    send({ done: true });
                    resolve();
                    return;
                  }
                  var chunk = chars.slice(idx, idx + 5).join("");
                  idx += 5;
                  send({ delta: chunk });
                  setTimeout(step, 8);
                };
                step();
              });
            }
          } else {
            var busyMsg = "المساعد مشغول دلوقتي جداً، جرب تاني بعد شوية 🙏";
            if (lastErr.indexOf("429") >= 0) busyMsg = "الحصة اليومية للمساعد الذكي خلصت، جرب بكرة أو بعدين بشوية 🙏";
            send({ error: busyMsg });
          }
          try {
            closed = true;
            controller.close();
          } catch (e) {
          }
        }
      });
      return new Response(stream, {
        headers: {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          "Connection": "keep-alive",
          "X-Accel-Buffering": "no"
        }
      });
    }
    for (var ei2 = 0; ei2 < engines.length; ei2++) {
      try {
        var r2 = await engines[ei2]();
        if (r2 && r2.ok && r2.text) {
          r2.text = sanitizeMathText(r2.text);
          return NextResponse.json({ reply: r2.text, guard: guardInfo });
        }
      } catch (e) {
      }
    }
    return NextResponse.json({ reply: "المساعد مشغول دلوقتي جداً، جرب تاني بعد شوية 🙏" });
  } catch (error) {
    return NextResponse.json({ reply: "المساعد مشغول دلوقتي جداً، جرب تاني بعد شوية 🙏" });
  }
}
