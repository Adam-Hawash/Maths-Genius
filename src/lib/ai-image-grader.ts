// @ts-nocheck
import { db } from "@/lib/db";
import { callGemini as callGeminiCentral, hasGeminiKey } from "@/lib/gemini";
import { repairModelJson, repairCorruptMath } from "@/lib/math-text";
import { sanitizeMathText, NOTATION_RULES, ENGLISH_TERMS_RULE } from "@/lib/math-sanitize";
async function callGrader(parts, timeoutMs) {
  var lastErr = "";
  var backoffs = [1500, 4e3];
  for (var attempt = 0; attempt < 3; attempt++) {
    var result = await callGeminiCentral({
      parts,
      /* 2026-و12 — توكنز أكتر + وقت أطول: صور الحل الكبيرة كانت بتقطع
         الـ JSON أو تطقطع التايم أوت فيرجع حكم غلط بدل تصحيح سليم */
      generationConfig: { temperature: 0.1, maxOutputTokens: 4096 },
      timeoutMs: timeoutMs || 35e3,
      thinking: "low"
    });
    if (result.ok) return { ok: true, text: result.text };
    lastErr = result.error || "unknown";
    if (attempt < 2) await new Promise(function(r) {
      setTimeout(r, backoffs[attempt]);
    });
  }
  return { ok: false, error: lastErr };
}
async function callVerifier(parts) {
  var lastErr = "";
  for (var attempt = 0; attempt < 2; attempt++) {
    var result = await callGeminiCentral({
      parts,
      generationConfig: { temperature: 0, maxOutputTokens: 1024 },
      timeoutMs: 2e4,
      thinking: "low"
    });
    if (result.ok) return { ok: true, text: result.text };
    lastErr = result.error || "unknown";
    if (attempt === 0) await new Promise(function(r) {
      setTimeout(r, 1500);
    });
  }
  return { ok: false, error: lastErr };
}
function parseAIJson(text) {
  if (!text || !text.trim()) return null;
  var jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    return JSON.parse(repairModelJson(jsonMatch[0]));
  } catch (e) {
    return null;
  }
}
export function normalizeFinalAnswer(s) {
  var out = String(s || "").toLowerCase();
  out = out.replace(/[٠-٩]/g, function(d) {
    return String("٠١٢٣٤٥٦٧٨٩".indexOf(d));
  });
  out = out.replace(/[۰-۹]/g, function(d) {
    return String("۰۱۲۳۴۵۶۷۸۹".indexOf(d));
  });
  out = out.replace(/٫/g, ".");
  out = out.replace(/(\d)\s*,\s*(\d)/g, "$1.$2");
  var supMap = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9" };
  out = out.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, function(m) {
    var r = "^";
    for (var i = 0; i < m.length; i++) r += supMap[m[i]] || "";
    return r;
  });
  for (var pass = 0; pass < 2; pass++) {
    out = out.replace(/\\frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, "$1/$2");
  }
  out = out.replace(/[×·]/g, "*");
  out = out.replace(/÷/g, "/");
  out = out.replace(/[\s{}$]/g, "");
  out = out.replace(/\\left|\\right/g, "");
  out = out.replace(/\\/g, "");
  out = out.replace(/([a-z])\1{2,}/g, function(m, ch) {
    return ch + "^" + m.length;
  });
  out = out.replace(/[.,;:]+$/, "");
  return out;
}
function finalPart(s) {
  var parts = String(s || "").split("=");
  return (parts[parts.length - 1] || "").trim();
}
export function isBareVariable(s) {
  return /^[a-z]{1,2}$/.test(normalizeFinalAnswer(s));
}
function finalAnswerCandidatesSingle(text) {
  var t = String(text || "").toLowerCase();
  var parts = t.split(/[=:]/);
  var segs = [];
  for (var i = 0; i < parts.length; i++) {
    var s = (parts[i] || "").trim();
    if (s) segs.push(s);
  }
  var out = [];
  if (segs.length === 0) {
    var whole = t.trim();
    if (whole) out.push(whole);
    return out;
  }
  out.push(segs[segs.length - 1]);
  if (segs.length === 2) {
    var lastBare = isBareVariable(segs[1]);
    var firstBare = isBareVariable(segs[0]);
    if (lastBare !== firstBare) {
      if (!firstBare && out.indexOf(segs[0]) === -1) out.push(segs[0]);
      if (!lastBare && out.indexOf(segs[1]) === -1) out.push(segs[1]);
    }
  }
  return out;
}
export function finalAnswerCandidates(text) {
  var t = String(text || "").toLowerCase();
  var alternatives = t.split(/\s+(?:أو|او|or)\s+|\s*\|\s*/).map(function(x) {
    return x.trim();
  }).filter(Boolean);
  if (alternatives.length === 0) alternatives = [t];
  var out = [];
  alternatives.forEach(function(alt) {
    finalAnswerCandidatesSingle(alt).forEach(function(c) {
      if (c && out.indexOf(c) === -1) out.push(c);
    });
  });
  return out;
}
export function anyFinalEquivalent(studentText, modelText, acceptedAnswers) {
  var sCands = finalAnswerCandidates(studentText);
  var mCands = finalAnswerCandidates(modelText);
  var all = mCands.slice();
  (acceptedAnswers || []).forEach(function(a) {
    if (a && all.indexOf(a) === -1) all.push(a);
  });
  for (var i = 0; i < sCands.length; i++) {
    var sc = sCands[i];
    if (!sc) continue;
    for (var j = 0; j < all.length; j++) {
      var cc = all[j];
      if (!cc) continue;
      if (isBareVariable(sc) && isBareVariable(cc)) continue;
      if (exactEquivalent(sc, cc)) return true;
    }
  }
  return false;
}
export function modelFinalCandidates(modelAnswer, acceptedAnswers) {
  var out = [];
  var push = function(v) {
    var t = String(v || "").trim();
    if (t && out.indexOf(t) === -1) out.push(t);
  };
  var m = String(modelAnswer || "");
  finalAnswerCandidates(m).forEach(push);
  var boxedM = m.match(/\\boxed\{([^}]+)\}/g) || [];
  for (var bi = 0; bi < boxedM.length; bi++) push(boxedM[bi].replace(/^\\boxed\{/, "").replace(/\}$/, ""));
  var jpM = m.match(/【([^】]+)】/g) || [];
  for (var ji = 0; ji < jpM.length; ji++) push(jpM[ji].replace(/[【】]/g, ""));
  (acceptedAnswers || []).forEach(push);
  return out;
}
export async function verifyFinalAnswerEqual(params) {
  if (!hasGeminiKey()) return false;
  var cut = function(v) {
    return String(v || "").trim().substring(0, 80);
  };
  var sVals = (params.studentFinals || []).map(cut).filter(Boolean).slice(0, 3);
  var mVals = (params.modelFinals || []).map(cut).filter(Boolean).slice(0, 3);
  if (sVals.length === 0 || mVals.length === 0) return false;
  var prompt = "You are checking ONE thing only: are the student final value(s) and the correct final value(s) the SAME mathematical VALUE?\n\n";
  prompt += "Compare ONLY the final numeric/algebraic values — variable names, sides of the equation, notation, order, units and formatting NEVER matter.\n";
  prompt += 'All of these are the SAME value: 2^5 = 32, 1/2 = 0.5 = ½ = 50%, x^6y^4 = y^4x^6, "1/4 = x" === "x = 1/4", √50 = 5√2, 3:4 = 3/4, 3,5 = 3.5, ٤٢ = 42.\n\n';
  if (params.question) {
    prompt += "Question (context only): " + String(params.question).substring(0, 300) + "\n";
  }
  prompt += "Student final value(s): " + sVals.join(" | ") + "\n";
  prompt += "Correct final value(s): " + mVals.join(" | ") + "\n\n";
  prompt += "Is ANY student value mathematically EQUAL to ANY correct value? Answer true only if a value truly matches; false if every student value is genuinely a different value.\n";
  prompt += 'Respond with ONLY this JSON — no other text:\n{"same": true}\nor\n{"same": false}\n';
  var result = await callVerifier([{ text: prompt }]);
  if (!result.ok || !result.text) return false;
  var parsed = parseAIJson(result.text);
  if (!parsed) return false;
  return parsed.same === true || parsed.verdict === true || parsed.equal === true;
}
function canonicalMonomial(s) {
  var t = normalizeFinalAnswer(s);
  if (!t || !/^[a-z0-9^*]+$/.test(t)) return "";
  var tokens = t.match(/[a-z](?:\^\d+)?|\d+(?:\^\d+)?/g);
  if (!tokens || tokens.length === 0) return "";
  tokens.sort();
  return tokens.join("*");
}
function tryNumeric(s) {
  var t = normalizeFinalAnswer(s);
  if (!t) return null;
  t = t.replace(/½/g, "(1/2)").replace(/¼/g, "(1/4)").replace(/¾/g, "(3/4)");
  t = t.replace(/⅓/g, "(1/3)").replace(/⅔/g, "(2/3)");
  t = t.replace(/%/g, "/100");
  t = t.replace(/√\s*\(?\s*([\d.]+)\s*\)?/g, "Math.sqrt($1)");
  t = t.replace(/π/g, "Math.PI");
  if (/^[\d.]+\s*:\s*[\d.]+$/.test(t.trim())) t = t.trim().replace(/:/, "/");
  t = t.replace(/\^/g, "**");
  if (!/\d/.test(t) && t.indexOf("Math.PI") === -1) return null;
  var check = t.replace(/Math\.sqrt/g, "").replace(/Math\.PI/g, "");
  if (!/^[\d+\-*/().\s]*$/.test(check)) return null;
  try {
    var v = Function('"use strict"; return (' + t + ")")();
    return typeof v === "number" && isFinite(v) ? v : null;
  } catch (e) {
    return null;
  }
}
export function exactEquivalent(a, b) {
  var na = normalizeFinalAnswer(a);
  var nb = normalizeFinalAnswer(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  var stripLabel = function(t) {
    return t.replace(/^[a-z]{1,4}[:=]/, "");
  };
  if (stripLabel(na) === stripLabel(nb)) return true;
  var ca = canonicalMonomial(a);
  var cb = canonicalMonomial(b);
  if (ca !== "" && cb !== "" && ca === cb) return true;
  var va = tryNumeric(a);
  var vb = tryNumeric(b);
  if (va !== null && vb !== null && Math.abs(va - vb) < 1e-9) return true;
  var stripPct = function(t) {
    return String(t || "").replace(/%/g, "");
  };
  var va2 = tryNumeric(stripPct(a));
  var vb2 = tryNumeric(stripPct(b));
  if (va2 !== null && vb2 !== null && Math.abs(va2 - vb2) < 1e-9) return true;
  return false;
}
function wordSimilarity(a, b) {
  var wa = String(a || "").toLowerCase().replace(/\s+/g, " ").split(" ").filter(function(w) {
    return w.length > 1;
  });
  var wb = String(b || "").toLowerCase().replace(/\s+/g, " ").split(" ").filter(function(w) {
    return w.length > 1;
  });
  if (wa.length === 0 || wb.length === 0) return 0;
  var setB = {};
  wb.forEach(function(w) {
    setB[w] = true;
  });
  var hit = 0;
  wa.forEach(function(w) {
    if (setB[w]) hit++;
  });
  return hit / Math.min(wa.length, wb.length);
}
function clampPoints(p, maxPoints) {
  var n = parseInt(String(p), 10);
  if (isNaN(n) || n < 0) n = 0;
  if (n > maxPoints) n = maxPoints;
  return n;
}
export async function gradeImageAnswer(params) {
  var rawMediaId = (params.mediaId || "").trim();
  var mediaId = rawMediaId;
  if (rawMediaId.indexOf("/") >= 0) {
    var lastSlash = rawMediaId.lastIndexOf("/");
    mediaId = rawMediaId.substring(lastSlash + 1).trim();
  }
  mediaId = mediaId.replace(/^["']|["']$/g, "");
  var question = params.question || "";
  var modelAnswer = params.modelAnswer || "";
  var acceptedAnswers = Array.isArray(params.acceptedAnswers) ? params.acceptedAnswers : [];
  var maxPoints = typeof params.maxPoints === "number" ? params.maxPoints : 5;
  var MANUAL = {
    extractedAnswer: "",
    isCorrect: false,
    awardedPoints: 0,
    maxPoints,
    feedback: "التصحيح الذكي مش متأكد من الإجابة دي — هتتراجع من الأستاذ",
    needsGrading: true
  };
  if (!mediaId) {
    return Object.assign({}, MANUAL, { feedback: "mediaId required", error: "mediaId required" });
  }
  if (!hasGeminiKey()) {
    return Object.assign({}, MANUAL, { feedback: "AI غير متاح — هتتراجع من الأستاذ", error: "no api key" });
  }
  var media = null;
  try {
    media = await db.media.findUnique({ where: { id: mediaId } });
  } catch (e) {
    try {
      var rows = await db.$queryRawUnsafe("SELECT id, filename, fileType, data FROM Media WHERE id = ? LIMIT 1", mediaId);
      media = rows && rows.length > 0 ? rows[0] : null;
    } catch (e2) {
      media = null;
    }
  }
  if (!media || !media.data) {
    return Object.assign({}, MANUAL, { feedback: "الصورة غير موجودة — هتتراجع من الأستاذ", error: "media not found" });
  }
  var mimeType = media.fileType || "image/jpeg";
  if (!mimeType.startsWith("image/")) {
    if (mimeType.includes("png") || (media.filename || "").endsWith(".png")) mimeType = "image/png";
    else if (mimeType.includes("webp") || (media.filename || "").endsWith(".webp")) mimeType = "image/webp";
    else mimeType = "image/jpeg";
  }
  var acceptedStr = acceptedAnswers.length > 0 ? "\nOther accepted final answers: " + acceptedAnswers.join(" | ") : "";
  var prompt = "You are an expert, STRICT math teacher grading one student submission.\n\n";
  prompt += "THE QUESTION the student answered:\n" + repairCorruptMath(question) + "\n\n";
  if (modelAnswer) {
    prompt += "MODEL SOLUTION:\n" + repairCorruptMath(modelAnswer) + "\n";
  }
  var typedPart = String(params.studentText || "").replace(/\[📷[^\]]*\]/g, "").trim();
  if (typedPart) {
    prompt += "TYPED PART (the student also wrote this part ON THE PLATFORM with the keyboard, e.g. table values):\n" + repairCorruptMath(typedPart) + "\n";
    prompt += "IMPORTANT: the final verdict must evaluate BOTH the typed part AND the drawing/photo TOGETHER as one submission — typed values matching the model earn their share, the drawn/graphed part earns the rest. Do NOT fail a correct typed table just because the drawing is approximate, and do NOT ignore the typed part because a photo exists.\n\n";
  }
  prompt += acceptedStr + "\n\n";
  prompt += "The student attached a PHOTO that is supposed to show THEIR OWN handwritten or typed solution to the question above.\n\n";
  prompt += "Follow these steps EXACTLY:\n";
  prompt += "STEP 1 — Look at the photo. Identify the STUDENT'S OWN work: handwriting/typing produced by the student (solution steps, calculations, a final answer).\n";
  prompt += "STEP 2 — IGNORE all pre-printed content: the question text itself, choice lists like (A) B) C) D)), headers, logos, other questions on the page. The student did not write those, and they are NOT their answer.\n";
  prompt += "STEP 3 — TOPIC CHECK (onTopic): does the photo actually contain the student's OWN solution attempt to THIS exact question? If it only shows the printed question, or a different question, or nothing at all → onTopic=false.\n";
  prompt += "STEP 4 — Find the student's FINAL ANSWER. Priority order:\n";
  prompt += "   (a) If ANY value is written inside a BOX / frame / مربع / circled / clearly boxed at the end → THAT is the final answer. Students are taught to box their final answer — the box is the answer, ALWAYS.\n";
  prompt += '   (b) If there is no box → the final answer is the LAST line they wrote (the value after the LAST "=").\n';
  prompt += "   CRITICAL: every intermediate step, every middle result, every scratched-out attempt is NOT the answer. Do NOT grade an intermediate value. Many students write wrong-looking middle steps and still end with the CORRECT boxed final answer — that is CORRECT, full marks. If you compare a middle step against the model answer instead of the boxed/last value, you FAIL.\n";
  prompt += '   Set answerSource = "boxed" if found in a box, "last-line" if from the last line, "unclear" if you truly cannot read any final value.\n';
  prompt += `STEP 5 — Compare the student's final answer VALUE with the model final answer and accepted answers. You are comparing MATHEMATICAL VALUES, not strings. The model answer may list MULTIPLE acceptable final answers separated by "أو" / "او" / "or" (like "x = 2 أو x = 1/4") — the student's final answer is CORRECT if it matches ANY ONE of those alternatives. All of these are the SAME answer: 2^7 = 128, 1/2 = 0.5 = ½ = 50%, n=6 = n = 6 = 6, x^4y^3 = y^3x^4, √50 = 5√2, 2^{n+2} = 2^n·4, 3:4 = 3/4, 3,5 = 3.5, ٤٢ = 42. Units and labels NEVER matter (12 سم = 12 cm = 12). "1/4 = x" and "x = 1/4" are the SAME answer — the variable name and its side/position NEVER matter; grade ONLY the final VALUE the student ended with (the LAST thing written). Simplify BOTH sides mentally before deciding.
`;
  prompt += "STEP 6 — A correct final answer with wrong/missing/unreadable steps is still CORRECT (full points). A genuinely DIFFERENT final value is WRONG even if the steps look nice. Never mark an answer wrong just because the handwriting is hard to read or the steps are messy — judge the final value.\n";
  prompt += 'STEP 6.5 — UNDERSTAND the solution like a human teacher (as if the student is explaining it to you), NEVER literal matching: a small SLIP in a MIDDLE step (sign slip like writing "-4x = 1" instead of "-4x = -1", a small arithmetic slip, a crossed-out attempt, a step the student self-corrected right after) does NOT make the work wrong when the student ENDED at the correct final answer. Students stumble mid-way and fix themselves — judge where they ENDED. Only the FINAL value decides correct/wrong.\n';
  prompt += "STEP 6.6 — READ HANDWRITING CAREFULLY (the worst failure is grading a CORRECT answer as wrong because you misread a digit): read every handwritten digit with FULL attention (4 vs 9, 1 vs 7, 5 vs 3, 0 vs 6, 2 vs 7). Re-read the final answer TWICE before deciding. If the final value you read equals the model value → it is CORRECT, full stop.\n";
  prompt += 'STEP 6.7 — CHAT-LIKE ANSWER UNDERSTANDING (2026-و39 — mandatory): the answer in the photo may be written like a CHAT MESSAGE: short, colloquial, incomplete, no formal math notation ("يعني 8", "الناتج ٢", "x تساوي 4", "هو 8 صح"). Judge the MEANING and the final VALUE, never the wording or format. If the wording differs from the model answer but the value/meaning is the same → CORRECT with full points; colloquial fillers (يعني/بص/تقريبا), missing punctuation or casual phrasing NEVER make a correct value wrong. If a phrase is ambiguous, pick the most plausible mathematical reading that matches the model answer before deciding wrong.\n';
  prompt += "STEP 6.8 — HAND-DRAWN GRAPHS / FIGURES (2026-و44 + و45 — mandatory, judged like a human teacher looking at a notebook): the student draws in a plain notebook WITHOUT grid lines or precise scaling, so the drawing is approximate BY NATURE. Grade the SHAPE and the MATHEMATICAL PROPERTY it demonstrates — NEVER exact coordinates:\n";
  prompt += '   • NEAREST-POINT TOLERANCE: a plotted POINT is CORRECT if it is the closest reasonable spot to the expected location and a teacher looking at the notebook would say "yes, that is the point" — even if it sits a noticeable distance away on paper. A point that is clearly ON the same curve/line/side/region as the expected one is CORRECT even if far in exact coordinates.\n';
  prompt += "   • SHAPE OVER COORDINATES: judge the curve FAMILY and its properties — correct direction of opening (up/down/left/right), monotonicity (increasing/decreasing where it should be), approximate intercepts crossing the axes near the right places, vertex/axis of symmetry roughly right, correct concavity. A wobbly, unscaled, slightly tilted curve with the RIGHT shape and RIGHT properties = FULL credit.\n";
  prompt += "   • A point placed far from the reference point but clearly on the same drawn curve or in the same required region is CORRECT.\n";
  prompt += "   • A triangle/shape is correct if it matches the required type and its labeled measurements are approximately honored.\n";
  prompt += "   • MISSING GRID SQUARES IS NEVER A PENALTY. Faint marks, uneven spacing, no ruler, slight tilt, points not exactly on printed positions — none of these make a correct drawing wrong.\n";
  prompt += "   • MARKED-POINTS IMAGES: if the image is the printed figure with the student’s points MARKED on it (interactive editor), check each marked point against where it SHOULD be using the same nearest-point tolerance — being roughly in the right area counts as right.\n";
  prompt += "   • FINAL RULE: if the drawing clearly demonstrates the required mathematical property (right shape, right direction, right relationship), grade it CORRECT — full points — even if coordinates, labels, or scale are imprecise. Only fail the drawing when the shape/property is fundamentally wrong (opens the wrong way, wrong curve type, point/shape clearly in the wrong region).\n\n";
  prompt += "STEP 7 — ALWAYS give a definite verdict (isCorrect true or false). Only say onTopic=false when the photo truly contains NO student work at all.\n\n";
  prompt += "awardedPoints: an integer from 0 to " + maxPoints + ". HARD RULE — no partial credit: if isCorrect=true then awardedPoints MUST be exactly " + maxPoints + " (NEVER deduct for messy/hard-to-read/unfinished-looking steps when the final answer is right); if isCorrect=false then awardedPoints MUST be 0.\n\n";
  prompt += "FEEDBACK STYLE (2026-و24 + 2026-و30 — the teacher wants STRONG teacher-style notes like a real chat with the student): LANGUAGE IS MANDATORY — write the feedback in عامية مصرية بسيطة (Egyptian COLLOQUIAL Arabic) — ممنوع منعًا باتًا الفصحى (لا «حدث/ثم/قمت ب/خطأ في») — use «بص، خلي بالك، اللي حصل إن، طبّق تاني، برافو، مش، عشان» talking DIRECTLY to the student (استخدم «إنت») — 2–3 short sentences. Correct → praise + say WHAT he did right (the method/rule + the final value): «برافو عليك! تبسيطك للأسس صح ووصلت للناتج بالظبط.» Wrong → (1) WHERE exactly the mistake happened (which step/rule), (2) the correct approach, (3) the correct final answer: «بص يا بطل، اللي حصل إنك في الخطوة التانية ضربت الأس غلط — الضرب بيجمّع الأسس a^6 × a^2 = a^8 مش a^4، خلي بالك وطبّق القاعدة تاني والصح a^4 b^6.» NEVER generic (ممنوع «إجابة غلط» لوحدها) وNEVER فصحى. (و44) BIDI ORDER RULE — mandatory: اكتب كل ملاحظة كجمل عربية متصلة من اليمين للشمال، وكل مقطع إنجليزي أو معادلة حطه بين قوسين ( ) في نص الجملة (مثال: «المحور هو (x = -1) والقيمة (f(-1) = 4)») — ممنوع تبدأ الجملة بمقطع إنجليزي أو تخلي المعادلة تقطع الجملة العربية.\n\nMATH NOTATION IN FEEDBACK (2026-و33 — mandatory, the platform renders these as real symbols for the student):\n" + NOTATION_RULES + "\n\nENGLISH MATH TERMS IN FEEDBACK (2026-و34 — mandatory, the teacher wants the platform lesson terms):\n" + ENGLISH_TERMS_RULE + "\n\n";
  prompt += "Respond with ONLY this JSON — no markdown, no extra text:\n";
  prompt += `{"onTopic": true, "extractedAnswer": "the student's own work, max 3 short lines", "finalAnswer": "only the final boxed/last value", "answerSource": "boxed", "isCorrect": true, "awardedPoints": ` + maxPoints + ', "confidence": "high", "feedback": "ملاحظة بالعامية المصرية للطالب: ليه صح أو ليه غلط — كأنك بتكلمه بجد (جملتين كحد أقصى)"}\n';
  var parts = [
    { text: prompt },
    { inlineData: { mimeType, data: media.data } }
  ];
  var result = await callGrader(parts, 6e4);
  if (!result.ok) {
    console.error("[gradeImageAnswer] Gemini failed:", result.error);
    return Object.assign({}, MANUAL, { error: result.error });
  }
  var parsed = parseAIJson(result.text || "");
  if (!parsed) {
    console.error("[gradeImageAnswer] Failed to parse:", (result.text || "").substring(0, 200));
    return Object.assign({}, MANUAL, { error: "parse failed" });
  }
  var onTopic = parsed.onTopic !== false;
  var confidence = String(parsed.confidence || "high").toLowerCase();
  var extractedAnswer = String(parsed.extractedAnswer || "").trim();
  var finalAns = String(parsed.finalAnswer || parsed.final_answer || "").trim();
  if (!finalAns && extractedAnswer) {
    var fromExtract = finalPart(extractedAnswer);
    if (fromExtract) finalAns = fromExtract;
  }
  var isCorrect = parsed.isCorrect === true;
  var awardedPoints = clampPoints(parsed.awardedPoints, maxPoints);
  var feedback2 = sanitizeMathText(String(parsed.feedback || "").trim());
  var needsGrading = false;
  var truncHay = (feedback2 + " \n " + extractedAnswer).toLowerCase();
  var truncHint = /(?:الصورة|الصوره|الصور|photo|image|picture|screenshot)[^\n.]{0,40}(?:مقطوع|مقصوص|متقطع|ناقص|ناقصة|غير كامل|مش كامل|مش مكتمل|غير مكتمل|cut|cropped|truncat|incomplete|partial)|(?:cut off|cut-off|truncated|incomplete|cropped|partially)[^\n.]{0,30}(?:photo|image|picture)|only (?:the )?(?:top|first|upper|beginning|part of)[^\n.]{0,40}(?:photo|image|visible|shown|page)/i.test(truncHay);
  if (!isCorrect && truncHint) {
    var fairAttempt = maxPoints > 0 ? Math.max(1, Math.ceil(maxPoints / 2)) : 0;
    return {
      extractedAnswer,
      finalAnswer: finalAns,
      isCorrect: false,
      awardedPoints: fairAttempt,
      maxPoints,
      feedback: feedback2 ? feedback2 + " — الصورة وصلت ناقصة (رفع قديم) فاتحسبت درجة محاولة عادلة؛ عدّلها يدويًا من هنا لو حل الطالب كامل وصحيح" : "الصورة وصلت ناقصة (رفع قديم قبل إصلاح الرفع) — اتحسبت نص الدرجة كمحاولة عادلة، عدّلها يدويًا من الأدمن لو الحل كامل وصحيح",
      onTopic: true,
      confidence: "low",
      needsGrading: false
    };
  }
  if (!onTopic) {
    return {
      extractedAnswer,
      finalAnswer: finalAns,
      isCorrect: false,
      awardedPoints: 0,
      maxPoints,
      feedback: feedback2 || "الصورة مفيهاش حل واضح للسؤال ده — لو ده حل الطالب صحّحه من الأدمن",
      onTopic: false,
      confidence,
      needsGrading: false
    };
  }
  if (question && extractedAnswer && !finalAns && wordSimilarity(extractedAnswer, question) >= 0.8) {
    return {
      extractedAnswer,
      finalAnswer: finalAns,
      isCorrect: false,
      awardedPoints: 0,
      maxPoints,
      feedback: "مفيش إجابة نهائية واضحة في الصورة — راجعها من الأدمن لو الطالب حصل حل",
      onTopic: true,
      confidence: "low",
      needsGrading: true
    };
  }
  if (!isCorrect && finalAns) {
    var candidates = [];
    if (modelAnswer) {
      var mCands3 = finalAnswerCandidates(modelAnswer);
      for (var m3 = 0; m3 < mCands3.length; m3++) candidates.push(mCands3[m3]);
      var boxedM = modelAnswer.match(/\\boxed\{([^}]+)\}/g) || [];
      for (var bi = 0; bi < boxedM.length; bi++) {
        var inner = boxedM[bi].replace(/^\\boxed\{/, "").replace(/\}$/, "");
        if (inner) candidates.push(inner);
      }
      var jpM = modelAnswer.match(/【([^】]+)】/g) || [];
      for (var ji = 0; ji < jpM.length; ji++) candidates.push(jpM[ji].replace(/[【】]/g, ""));
    }
    acceptedAnswers.forEach(function(a) {
      candidates.push(a);
    });
    var sCands3 = finalAnswerCandidates(finalAns);
    var flipped = false;
    for (var si = 0; si < sCands3.length && !flipped; si++) {
      var sc3 = sCands3[si];
      if (!sc3) continue;
      for (var ci = 0; ci < candidates.length; ci++) {
        var cc3 = candidates[ci];
        if (!cc3) continue;
        if (isBareVariable(sc3) && isBareVariable(cc3)) continue;
        if (exactEquivalent(sc3, cc3)) {
          isCorrect = true;
          awardedPoints = maxPoints;
          flipped = true;
          if (!feedback2 || feedback2.indexOf("غلط") >= 0 || feedback2.indexOf("خطأ") >= 0 || feedback2.indexOf("خاطئة") >= 0) {
            feedback2 = "إجابة صحيحة — الإجابة النهائية (الأخيرة) مطابقة للصحيحة";
          }
          break;
        }
      }
    }
  }
  if (!isCorrect && finalAns && (modelAnswer || acceptedAnswers.length > 0)) {
    try {
      var mCandsV = modelFinalCandidates(modelAnswer, acceptedAnswers).slice(0, 3);
      if (mCandsV.length > 0) {
        var sameImg = await verifyFinalAnswerEqual({ studentFinals: [finalAns], modelFinals: mCandsV, question });
        if (sameImg) {
          isCorrect = true;
          awardedPoints = maxPoints;
          needsGrading = false;
          if (!feedback2 || feedback2.indexOf("غلط") >= 0 || feedback2.indexOf("خطأ") >= 0 || feedback2.indexOf("خاطئة") >= 0) {
            feedback2 = "إجابة صحيحة — الإجابة النهائية (" + finalAns + ") مطابقة للصحيحة (اتأكدنا منها مرتين)";
          }
        }
      }
    } catch (verErr) {
      console.error("[gradeImageAnswer] verify error:", verErr);
    }
  }
  if (isCorrect) awardedPoints = maxPoints;
  if (!isCorrect) awardedPoints = 0;
  if (!isCorrect && (confidence === "low" || !finalAns)) {
    needsGrading = true;
    awardedPoints = 0;
    if (!feedback2) feedback2 = "التصحيح الذكي مش متأكد إنه قري الإجابة النهائية صح من الصورة — راجعها من هنا";
  }
  if (confidence === "low" && isCorrect && !feedback2) {
    feedback2 = "إجابة صحيحة (بثقة منخفضة — راجعها لو شكيت)";
  }
  var displayExtracted = extractedAnswer;
  if (finalAns && finalAns !== extractedAnswer) {
    displayExtracted = (extractedAnswer ? extractedAnswer + "\n" : "") + "الإجابة النهائية: " + finalAns;
  }
  return {
    extractedAnswer: displayExtracted,
    finalAnswer: finalAns,
    isCorrect,
    awardedPoints,
    maxPoints,
    feedback: feedback2 || (isCorrect ? "إجابة صحيحة" : "إجابة مختلفة عن الإجابة الصحيحة"),
    onTopic: true,
    confidence,
    needsGrading
  };
}
export function extractImageMediaIds(answerText) {
  if (!answerText || typeof answerText !== "string") return [];
  var matches = answerText.match(/\[📷[^\]]*\]?/g) || [];
  var ids = [];
  matches.forEach(function(m) {
    var pathMatch = m.match(/\/api\/files\/(c[a-z0-9]{8,})/i);
    var mediaId = pathMatch ? pathMatch[1] : "";
    if (!mediaId) {
      var idMatch = m.match(/[:\s]\s*([^\]]+)/);
      var raw = idMatch && idMatch[1] ? idMatch[1].trim().replace(/^["']+|["']+$/g, "") : "";
      if (raw) {
        var cuid = raw.match(/c[a-z0-9]{14,}/i);
        if (cuid) mediaId = cuid[0];
        else {
          var lastSlash = raw.lastIndexOf("/");
          mediaId = (lastSlash >= 0 ? raw.substring(lastSlash + 1) : raw).trim();
          mediaId = mediaId.replace(/[^\w\-].*$/, "").trim();
        }
      }
    }
    if (mediaId && ids.indexOf(mediaId) === -1) ids.push(mediaId);
  });
  return ids;
}
export async function gradeTextAnswer(params) {
  var question = params.question || "";
  var studentAnswer = params.studentAnswer || "";
  var modelAnswer = params.modelAnswer || "";
  var acceptedAnswers = Array.isArray(params.acceptedAnswers) ? params.acceptedAnswers : [];
  var maxPoints = typeof params.maxPoints === "number" ? params.maxPoints : 5;
  if (!studentAnswer || !modelAnswer && !question) return null;
  if (!hasGeminiKey()) return null;
  var acceptedStr = acceptedAnswers.length > 0 ? "\nOther accepted final answers: " + acceptedAnswers.join(" | ") : "";
  var prompt = "You are an expert, FAIR math teacher who grades by MATHEMATICAL VALUE — never by literal wording. Grade the student's typed answer.\n\n";
  prompt += "THE QUESTION:\n" + repairCorruptMath(question) + "\n\n";
  prompt += "STUDENT ANSWER:\n" + repairCorruptMath(studentAnswer) + "\n\n";
  prompt += "MODEL SOLUTION:\n" + (modelAnswer ? repairCorruptMath(modelAnswer) : "(none - SOLVE the question yourself step by step, find the correct final answer, then grade the student answer against YOUR solution. Grade on the final answer AND the solution steps: correct final → full points, correct method with small slip → about half)") + "\n";
  prompt += acceptedStr + "\n\n";
  prompt += "CORE PRINCIPLE — the student answer is CORRECT (full points) whenever its FINAL value is mathematically EQUAL to the model final value, even if written differently:\n";
  prompt += '- The model answer may list MULTIPLE acceptable final answers separated by "أو" / "او" / "or" (like "x = 2 أو x = 1/4") — the student answer is CORRECT if it matches ANY ONE of those alternatives\n';
  prompt += "- Different order: y^4x^6 = x^6y^4\n";
  prompt += '- REVERSED equation forms are the SAME answer: "1/4 = x" === "x = 1/4" — the variable name and its side/position NEVER matter\n';
  prompt += "- Different notation: a^7 = aaaaaaa (a multiplied 7 times), 2^10 = 1024, 1/2 = 0.5 = ½ = 50%, x^(1/2) = √x, √50 = 5√2, 3:4 = 3/4, 3,5 = 3.5\n";
  prompt += "- Arabic digits ٤٢ = 42; units and labels are IGNORED (12 سم = 12 cm = 12, x = 5 = 5); with or without × * · spaces or steps\n";
  prompt += "- The final value may be CONTAINED in the model solution (model shows steps, student wrote only the final result) → still CORRECT\n";
  prompt += "Rules:\n";
  prompt += `1. Extract the student's FINAL answer (after the last "=" or the last result written).
`;
  prompt += "2. Compare ONLY final values with the model final answer / accepted answers — accept all equivalent forms above.\n";
  prompt += "3. A correct final answer with wrong/missing steps is CORRECT. A genuinely different final value is WRONG.\n";
  prompt += "3b. UNDERSTAND the answer like you are talking with the student — interpret what they MEANT mathematically (never literal string matching). A small slip in a MIDDLE step (sign slip, arithmetic slip, self-corrected step) does NOT make the work wrong when the FINAL value is correct — students stumble mid-way and fix themselves; judge where they ENDED.\n";
  prompt += '4. If the student answer does not actually address the question (e.g. it is just the question text, or unrelated) → isCorrect=false and confidence="low".\n';
  prompt += '5. Never guess. If unsure → confidence="low".\n';
  prompt += "6. READ CAREFULLY (worst failure = a correct answer graded wrong): re-read the student final answer TWICE — read every digit carefully (4 vs 9, 1 vs 7, 5 vs 3, 0 vs 6). If the final value you read equals the model value → CORRECT, full stop.\n";
  prompt += '6b. CHAT-LIKE ANSWER UNDERSTANDING (2026-و39 — mandatory): the student answer may be written like a CHAT MESSAGE: short, colloquial, incomplete, no formal math notation ("يعني 8", "الناتج ٢", "x تساوي 4", "هو 8 صح", "الإجابة الرابعة"). Judge the MEANING and the final VALUE, never the wording or format. If the wording differs from the model answer but the value/meaning is the same → CORRECT with full points; colloquial fillers (يعني/بص/تقريبا/يعني كده), missing punctuation, spelling noise or casual phrasing NEVER make a correct value wrong. If a phrase is ambiguous, pick the most plausible mathematical reading that matches the model answer before deciding wrong.\n\n';
  prompt += "FEEDBACK STYLE (2026-و24 — STRONG teacher-style note like a real chat): Egyptian Arabic, talk to him directly (انت) — 2–3 short sentences. Correct → praise + WHAT he did right (the rule/method + final value): «برافو عليك! وزعت الأس صح ووصلت لـ a^4 b^6 — ده بالظبط المطلوب.» Wrong → (1) WHERE the mistake happened (which step/rule), (2) the correct approach, (3) the correct final answer: «في الخطوة التانية ضربت الأس غلط — الضرب بيجمّع الأسس a^6 × a^2 = a^8 مش a^4، طبّق القاعدة تاني والصح a^4 b^6.» NEVER generic.\n\nMATH NOTATION IN FEEDBACK (2026-و33 — mandatory, the platform renders these as real symbols for the student):\n" + NOTATION_RULES + "\n\nENGLISH MATH TERMS IN FEEDBACK (2026-و34 — mandatory, the teacher wants the platform lesson terms):\n" + ENGLISH_TERMS_RULE + "\n\n";
  prompt += "awardedPoints: integer 0 to " + maxPoints + ". HARD RULE — no partial credit: isCorrect=true ⇒ awardedPoints exactly " + maxPoints + "; isCorrect=false ⇒ 0.\n\n";
  prompt += "Respond with ONLY this JSON — no markdown:\n";
  prompt += '{"isCorrect": true, "awardedPoints": ' + maxPoints + ', "confidence": "high", "feedback": "ملاحظة بالمصري للطالب: ليه صح أو ليه غلط — كأنك بتكلمه بجد (جملتين كحد أقصى)"}\n';
  var result = await callGrader([{ text: prompt }]);
  if (!result.ok || !result.text) return null;
  var parsed = parseAIJson(result.text);
  if (!parsed) return null;
  var isCorrect = parsed.isCorrect === true;
  var confidence = String(parsed.confidence || "high").toLowerCase();
  var awardedPoints = clampPoints(parsed.awardedPoints, maxPoints);
  if (!isCorrect) {
    var candidates = [];
    var mCands4 = finalAnswerCandidates(modelAnswer);
    for (var m4 = 0; m4 < mCands4.length; m4++) candidates.push(mCands4[m4]);
    var boxedM = modelAnswer.match(/\\boxed\{([^}]+)\}/g) || [];
    for (var bi = 0; bi < boxedM.length; bi++) candidates.push(boxedM[bi].replace(/^\\boxed\{/, "").replace(/\}$/, ""));
    var jpM = modelAnswer.match(/【([^】]+)】/g) || [];
    for (var ji = 0; ji < jpM.length; ji++) candidates.push(jpM[ji].replace(/[【】]/g, ""));
    acceptedAnswers.forEach(function(a) {
      candidates.push(a);
    });
    var sCands4 = finalAnswerCandidates(studentAnswer);
    for (var si2 = 0; si2 < sCands4.length && !isCorrect; si2++) {
      var sc4 = sCands4[si2];
      if (!sc4) continue;
      for (var ci2 = 0; ci2 < candidates.length; ci2++) {
        var cc4 = candidates[ci2];
        if (!cc4) continue;
        if (isBareVariable(sc4) && isBareVariable(cc4)) continue;
        if (exactEquivalent(sc4, cc4)) {
          isCorrect = true;
          break;
        }
      }
    }
  }
  if (!isCorrect && (modelAnswer || acceptedAnswers.length > 0)) {
    try {
      var sCandsV = finalAnswerCandidates(studentAnswer).slice(0, 3);
      if (sCandsV.length > 0) {
        var mCandsV = modelFinalCandidates(modelAnswer, acceptedAnswers).slice(0, 3);
        if (mCandsV.length > 0) {
          var sameTxt = await verifyFinalAnswerEqual({ studentFinals: sCandsV, modelFinals: mCandsV, question });
          if (sameTxt) {
            isCorrect = true;
            awardedPoints = maxPoints;
            confidence = "high";
            feedback = "برافو عليك ✓ الإجابة النهائية (" + sCandsV[0] + ") مطابقة للإجابة الصحيحة — تم التأكد من القيمة مرتين";
          }
        }
      }
    } catch (verErr) {
      console.error("[gradeTextAnswer] verify error:", verErr);
    }
  }
  if (isCorrect && awardedPoints === 0) awardedPoints = maxPoints;
  if (!isCorrect) awardedPoints = 0;
  return {
    extractedAnswer: studentAnswer,
    isCorrect,
    awardedPoints,
    maxPoints,
    feedback: sanitizeMathText(String(parsed.feedback || "").trim()) || (isCorrect ? "إجابة صحيحة" : "إجابة مختلفة عن الإجابة الصحيحة"),
    confidence,
    needsGrading: !isCorrect && confidence === "low"
  };
}
