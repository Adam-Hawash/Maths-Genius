import { callGemini as callGeminiCentral, hasGeminiKey } from "@/lib/gemini";
import { repairModelJson } from "@/lib/math-text";
import { sanitizeMathText, NOTATION_RULES, ENGLISH_TERMS_RULE } from "@/lib/math-sanitize";
export function mcqNoteKey(item) {
  var raw = String(item.question || "").slice(0, 120) + "|" + String(item.correctAnswerText || "").slice(0, 60);
  var h = 0;
  for (var i = 0; i < raw.length; i++) h = h * 31 + raw.charCodeAt(i) >>> 0;
  return "k2" + h.toString(36);
}
function buildNotesPrompt(items) {
  var lines = [];
  lines.push("أنت معلم مصري شاطر وخبير في المادة اللي هو بيلمها الطالب، بيشرح للطلاب بالمصري العامي البسيط.");
  lines.push("الطالب حل اختبار اختيارات وغلط في الأسئلة اللي جاية. لكل سؤال اكتب ملاحظة قصيرة (سطر لسطرين بحد أقصى) تشرح للطالب:");
  lines.push("1) ليه الإجابة الصحيحة هي الصح (الحل المختصر اللي يوصله لها — بالخطوات المختصرة جدًا).");
  lines.push("2) الغلط الشائع اللي غالبًا وقع فيه اللي خلاه يختار إجابته (لو ماجابش إجابة خالص قول له إزاي يبدأ).");
  lines.push("");
  lines.push("قواعد الدقة الإلزامية:");
  lines.push("- ممنوع منعًا اختراع خطوات أو أرقام أو معلومات مش موجودة في السؤال نفسه — اشرح باللي موجود قدامك بس.");
  lines.push("- لو السؤال مش كافي إنك تحسم الحل بثقة، اكتب إرشاد عام مفيد (إزاي يفكر في السؤال ده) من غير ما تقول حاجة غلط.");
  lines.push("- اتأكد إنك بتشرح الإجابة الصحيحة المكتوبة تحت (مش إجابة تانية) — دي الإجابة المعتمدة من المعلم.");
  lines.push("- الخطة والأسلوب مناسبين لطالب في الابتداي/الإعدادي — كلام بسيط ومحفّز من غير تطويل.");
  lines.push("");
  lines.push(NOTATION_RULES);
  lines.push("");
  lines.push(ENGLISH_TERMS_RULE);
  lines.push("");
  lines.push("ممنوع منعًا باتًا الفصحى — كلام عادي زي ما بتتكلم مع طالب في السادس/الإعدادي: بص، خلي بالك، اللي حصل إن، طبّق تاني، برافو.");
  lines.push("ممنوع تطول — الملاحظة سطر لسطرين كحد أقصى لكل سؤال.");
  lines.push("(و44) قاعدة ترتيب إلزامية: اكتب جملة عربية متصلة، وكل مقطع إنجليزي أو معادلة بين قوسين ( ) وسط الجملة — مثال: «المحور هو (x = -1) والقيمة (f(-1) = 4)» — ممنوع تبدأ بالإنجليزي أو تقطّع الجملة العربية.");
  lines.push("");
  lines.push("ردك لازم يكون JSON فقط من غير أي كلام تاني: مصفوفة نصوص بنفس عدد وترتيب الأسئلة بالظبط.");
  lines.push('مثال للشكل: ["برافو الفكرة إنك..., بس اللي حصل إنك...، الصح \\frac{3}{4} لأن...", "..."]');
  lines.push("");
  lines.push("الأسئلة:");
  for (var i = 0; i < items.length; i++) {
    var it = items[i];
    lines.push("---");
    lines.push("السؤال " + (i + 1) + ": " + String(it.question || "").slice(0, 400));
    for (var oi = 0; oi < (it.options || []).length; oi++) {
      lines.push("  " + String.fromCharCode(65 + oi) + ") " + String(it.options[oi] || "").slice(0, 120));
    }
    lines.push("  إجابة الطالب: " + String(it.studentAnswerText || "لم يتم الإجابة").slice(0, 120));
    lines.push("  الإجابة الصحيحة: " + String(it.correctAnswerText || "").slice(0, 120));
  }
  return lines.join("\n");
}
function fallbackNote(item) {
  var ans = String(item.studentAnswerText || "");
  if (!ans.trim() || ans === "لم يتم الإجابة") {
    return "السؤال ده ماجبتله إجابة — الإجابة الصح: " + String(item.correctAnswerText || "") + " — جرب تحله تاني وأنت مركز في المعطيات";
  }
  return "إجابتك كانت: " + ans + " — الصح: " + String(item.correctAnswerText || "") + " — راجع خطوات السؤال دي مع الشرح وهتلاقيها سهلة";
}
export async function generateMcqNotes(items) {
  var out = [];
  for (var i = 0; i < items.length; i++) out.push(fallbackNote(items[i]));
  if (!items.length) return { notes: out, aiUsed: false };
  if (!hasGeminiKey()) return { notes: out, aiUsed: false };
  var prompt = buildNotesPrompt(items);
  var result = await callGeminiCentral({
    parts: [{ text: prompt }],
    generationConfig: { temperature: 0.2, maxOutputTokens: 4096 },
    timeoutMs: 55e3
  });
  if (!result.ok) {
    try {
      await new Promise(function(r) {
        setTimeout(r, 1500);
      });
    } catch (e) {
    }
    result = await callGeminiCentral({
      parts: [{ text: prompt }],
      generationConfig: { temperature: 0.2, maxOutputTokens: 4096 },
      timeoutMs: 55e3
    });
  }
  if (!result.ok || !result.text) return { notes: out, aiUsed: false };
  try {
    var parsed = JSON.parse(repairModelJson(result.text));
    var arr = Array.isArray(parsed) ? parsed : parsed && Array.isArray(parsed.notes) ? parsed.notes : null;
    if (!arr) return { notes: out, aiUsed: false };
    for (var n = 0; n < items.length; n++) {
      var note = arr[n];
      if (typeof note === "string" && note.trim()) out[n] = sanitizeMathText(note);
      else if (note && typeof note === "object" && typeof note.note === "string" && note.note.trim()) out[n] = sanitizeMathText(note.note);
    }
    return { notes: out, aiUsed: true };
  } catch (e) {
    return { notes: out, aiUsed: false };
  }
}
