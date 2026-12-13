export const WA_TEACHER_NAME = "Mr.Wael Khodair";
export function normalizeWaPhone(raw) {
  let d = String(raw || "").replace(/[\s+\-()\u200e\u200f]/g, "");
  d = d.replace(/[٠-٩]/g, (x) => String("٠١٢٣٤٥٦٧٨٩".indexOf(x)));
  if (/^0\d{10}$/.test(d)) return "20" + d.slice(1);
  if (/^20\d{10}$/.test(d)) return d;
  if (/^\d{11,15}$/.test(d)) return d;
  return "";
}
export const DEFAULT_PARENT_TEMPLATE = [
  "أهلاً حضرتكم 🌹",
  "الطالب/ة: {student}",
  "إحنا من منصة Maths Genius بنتابع معاكم خطوة بخطوة، ودي آخر حالة للمستوى:",
  "",
  "📘 الامتحانات:",
  "{exams}",
  "",
  "📝 الواجبات:",
  "{homework}",
  "",
  "🎥 نسبة مشاهدة الفيديوهات: {videos}",
  "",
  "{assessment}",
  "",
  "ولو حابب تشوف تفاصيل إجابات ابنك ونسبة مشاهدته للفيديوهات خطوة بخطوة، ادخل على حساب ولي الأمر في المنصة.",
  WA_TEACHER_NAME
].join("\n");
export function fillParentTemplate(tpl, data) {
  return String(tpl || "").split("{student}").join(data.student).split("{exams}").join(data.exams).split("{homework}").join(data.homework).split("{videos}").join(data.videos).split("{assessment}").join(data.assessment);
}
function pct(score, max) {
  const s = Number(score) || 0;
  const m = Number(max) || 0;
  if (m <= 0) return 0;
  return Math.round(s / m * 100);
}
export function buildParentMsgData(studentName, report) {
  const allExams = Array.isArray(report && report.allExams) ? report.allExams : [];
  const hw = Array.isArray(report && report.homework) ? report.homework : [];
  const hwTotal = Number(report && report.homeworkTotal) || hw.length;
  const avgVideoPercent = Number(report && report.summary && report.summary.avgPercent) || 0;
  var examLines = [];
  if (allExams.length) {
    allExams.forEach(function(e) {
      if (e && e.score !== null && e.score !== void 0) {
        examLines.push("• دخل امتحان " + String(e.title || "امتحان") + " وحصل على " + (Number(e.score) || 0) + " من " + (Number(e.maxScore) || 0) + " ✅");
      } else {
        examLines.push("• امتحان " + String(e && e.title || "امتحان") + ": لسه ما دخلهوش — لازم يدخله في أقرب وقت ⚠️");
      }
    });
  } else {
    examLines.push("• لا يوجد");
  }
  var homework;
  if (hw.length) {
    var lines = hw.map(function(h) {
      return "• " + String(h && h.title || "واجب") + ": " + (Number(h && h.score) || 0) + " من " + (Number(h && h.maxScore) || 0);
    });
    var avgHwPct = Math.round(hw.reduce(function(s, h) {
      return s + pct(h && h.score, h && h.maxScore);
    }, 0) / hw.length);
    var delivered = "سلم " + hw.length + " واجب" + (hwTotal > hw.length ? " من " + hwTotal : "");
    lines.push("• " + delivered + " — متوسط درجاته في الواجبات " + avgHwPct + "%");
    if (hwTotal > hw.length) {
      var missing = hwTotal - hw.length;
      var hwWord = missing === 1 ? "واجب" : missing === 2 ? "واجبين" : "واجبات";
      lines.push("• فيه " + missing + " " + hwWord + " لسه ما سلمهوش — لازم يسلّم في أقرب وقت");
    }
    homework = lines.join("\n");
  } else {
    homework = "• لسه ما سلمش أي واجب — لازم يسلّم في أقرب وقت";
  }
  var videos = avgVideoPercent + "%";
  if (avgVideoPercent < 50) videos += " — محتاج يكمل باقي الفيديوهات";
  else videos += " — برافو عليه، استمر";
  var pool = [];
  allExams.forEach(function(e) {
    if (e && e.score !== null && e.score !== void 0) pool.push(pct(e.score, e.maxScore));
  });
  hw.forEach(function(h) {
    pool.push(pct(h && h.score, h && h.maxScore));
  });
  var assessment;
  if (!pool.length) {
    assessment = "التقييم العام: لسه مفيش درجات كفاية للتقييم — لازم يدخل الامتحانات ويسلّم الواجبات";
  } else {
    var avg = Math.round(pool.reduce(function(s, p) {
      return s + p;
    }, 0) / pool.length);
    assessment = avg >= 60 ? "التقييم العام: مستواه كويس والحمد لله — استمر على كده 👏" : "التقييم العام: محتاج يحسّن مستواه 💪";
  }
  return {
    student: studentName || "",
    exams: examLines.join("\n"),
    homework,
    videos,
    assessment
  };
}
