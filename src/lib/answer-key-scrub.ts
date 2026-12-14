/* التحصين v3 (برومبت الأمن الحرفي): مفتاح الإجابات (correct /
   modelAnswer / acceptedAnswers) ما يوصلش لعميل الطالب أبدًا —
   الحذف بيتعمل على السيرفر في الـ GET نفسه (select صريح مش حذف
   بعد الإرجاع للواجهة). الأدمن بجلسة موقعة يشوف كل حاجة زي ما هي. */

var KEY_FIELDS = ["correct", "modelAnswer", "acceptedAnswers", "answerKey", "answer"];

function stripOne(q) {
  if (!q || typeof q !== "object") return q;
  var c = Object.assign({}, q);
  for (var i = 0; i < KEY_FIELDS.length; i++) {
    try {
      delete c[KEY_FIELDS[i]];
    } catch (e) {
    }
  }
  return c;
}

/* questions JSON string → نسخة من غير مفاتيح الإجابات */
export function stripQuestionsKeys(questionsStr) {
  try {
    if (!questionsStr || typeof questionsStr !== "string") return questionsStr;
    var parsed = JSON.parse(questionsStr);
    if (!Array.isArray(parsed)) return questionsStr;
    return JSON.stringify(parsed.map(stripOne));
  } catch (e) {
    return questionsStr;
  }
}

/* سجل امتحان/واجب كامل → نسخة الطالب من غير مفاتيح الإجابات */
export function scrubExamLikeForStudent(record) {
  if (!record || typeof record !== "object") return record;
  var c = Object.assign({}, record);
  if (typeof c.questions === "string") {
    c.questions = stripQuestionsKeys(c.questions);
  } else if (Array.isArray(c.questions)) {
    c.questions = c.questions.map(stripOne);
  }
  /* نماذج الامتحانات ومفاتيح التصحيح = للأدمن بس */
  c.models = "";
  c.modelMode = "";
  c.fixedModel = "";
  c.answerKeyPath = "";
  c.answerKeyType = "";
  return c;
}
