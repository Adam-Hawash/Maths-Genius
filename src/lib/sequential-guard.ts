import { db, withRetry } from "@/lib/db";
import { gradeVariants, normalizeGrade } from "@/lib/grade-names";
import { isSequenceLockEnabled } from "@/lib/video-guard-server";
import { resolveQuestionsForStudent } from "@/lib/exam-models";
function hasQuestions(questionsJson) {
  try {
    var qs = JSON.parse(String(questionsJson || "[]"));
    return Array.isArray(qs) && qs.length > 0;
  } catch (e) {
    return false;
  }
}
async function rowExists(table, studentId, itemId) {
  var col = table === "ExamResult" ? "examId" : "homeworkId";
  try {
    var rows = await withRetry(function() {
      return db.$queryRawUnsafe(
        "SELECT id FROM " + table + " WHERE studentId = ? AND " + col + " = ? LIMIT 1",
        studentId,
        itemId
      );
    }, 3, 300);
    return Array.isArray(rows) && rows.length > 0;
  } catch (e) {
    console.warn("[SequentialGuard] rowExists failed — failing OPEN (" + table + " " + itemId + "):", e);
    return true;
  }
}
function normalizeGradeSeq(grade) {
  return normalizeGrade(grade);
}
function parseTargetIds(raw) {
  try {
    var p = JSON.parse(String(raw || "[]"));
    return Array.isArray(p) ? p : [];
  } catch (e) {
    return [];
  }
}
async function studentGroupOf(studentId) {
  try {
    var rows = await db.$queryRawUnsafe("SELECT groupId FROM Student WHERE id = ? LIMIT 1", studentId);
    if (rows && rows.length > 0) return String(rows[0].groupId || "");
  } catch (e) {
  }
  return "";
}
function isVisibleToStudent(item, studentId, groupId) {
  var t = parseTargetIds(item && item.targetStudentIds);
  var g = parseTargetIds(item && item.targetGroupIds);
  if (t.length === 0 && g.length === 0) return true;
  var byStudent = !!studentId && t.indexOf(studentId) !== -1;
  var byGroup = !!groupId && g.indexOf(groupId) !== -1;
  return byStudent || byGroup;
}
function isScheduledAhead(item) {
  try {
    var s = item && item.scheduledAt ? new Date(item.scheduledAt).getTime() : 0;
    return !!s && s > Date.now();
  } catch (e) {
    return false;
  }
}
async function loadVisibleChain(kind, grade, studentId) {
  var table = kind === "homework" ? "Homework" : "Exam";
  var normalized = normalizeGradeSeq(grade);
  var firstWord = String(normalized || grade || "").trim().split(" ")[0] || "";
  var rows = [];
  try {
    var gv = gradeVariants(grade);
    var gvPh = gv.map(function() {
      return "?";
    }).join(", ");
    rows = await withRetry(function() {
      var sql = "SELECT id, title, questions, scheduledAt, targetStudentIds, targetGroupIds" + (kind === "exam" ? ", models, modelMode, fixedModel" : "") + " FROM " + table + " WHERE grade IN (" + gvPh + ") ORDER BY createdAt ASC";
      return db.$queryRawUnsafe.apply(null, [sql].concat(gv));
    }, 3, 300);
  } catch (e) {
    console.warn("[SequentialGuard] chain load failed — failing OPEN (" + table + "):", e);
    return [];
  }
  if (!Array.isArray(rows)) return [];
  var groupId = await studentGroupOf(studentId);
  return rows.filter(function(item) {
    if (isScheduledAhead(item)) return false;
    if (!isVisibleToStudent(item, studentId, groupId)) return false;
    if (kind === "exam") {
      try {
        var effQ = resolveQuestionsForStudent(item, studentId, item.id);
        if (!Array.isArray(effQ) || effQ.length === 0) return false;
      } catch (e) {
        if (!hasQuestions(item.questions)) return false;
      }
    } else if (!hasQuestions(item.questions)) {
      return false;
    }
    return true;
  });
}
async function sameTitleDone(chain, beforeIdx, title, table, studentId) {
  var t = String(title || "").trim();
  if (!t) return false;
  for (var i = 0; i < beforeIdx; i++) {
    if (String(chain[i] && chain[i].title || "").trim() !== t) continue;
    var ok = await rowExists(table, studentId, chain[i].id);
    if (ok) return true;
  }
  return false;
}
export async function checkHwSequential(homeworkId, studentId) {
  if (!studentId) return { ok: true };
  try {
    if (!await isSequenceLockEnabled()) return { ok: true };
  } catch (e) {
  }
  try {
    var hw = null;
    try {
      var hwRows = await withRetry(function() {
        return db.$queryRawUnsafe("SELECT id, title, grade FROM Homework WHERE id = ? LIMIT 1", homeworkId);
      }, 3, 300);
      hw = hwRows && hwRows.length > 0 ? hwRows[0] : null;
    } catch (e) {
      console.warn("[SequentialGuard] target homework load failed — failing OPEN:", e);
      return { ok: true };
    }
    if (!hw) return { ok: true };
    var chain = await loadVisibleChain("homework", String(hw.grade || ""), studentId);
    var idx = chain.findIndex(function(h) {
      return h.id === homeworkId;
    });
    if (idx <= 0) return { ok: true };
    for (var i = idx - 1; i >= 0; i--) {
      var prev = chain[i];
      var done = await rowExists("HomeworkResult", studentId, prev.id);
      if (!done) done = await sameTitleDone(chain, i, prev.title, "HomeworkResult", studentId);
      if (!done) {
        return {
          ok: false,
          code: 423,
          reason: "الواجب ده هيتفتح أول ما تسلّم الواجب اللي قبله"
        };
      }
      break;
    }
    return { ok: true };
  } catch (e) {
    console.warn("[SequentialGuard] checkHwSequential failed — failing OPEN:", e);
    return { ok: true };
  }
}
export async function checkExamSequential(examId, studentId) {
  if (!studentId) return { ok: true };
  try {
    if (!await isSequenceLockEnabled()) return { ok: true };
  } catch (e) {
  }
  try {
    var exam = null;
    try {
      var examRows = await withRetry(function() {
        return db.$queryRawUnsafe("SELECT id, title, grade FROM Exam WHERE id = ? LIMIT 1", examId);
      }, 3, 300);
      exam = examRows && examRows.length > 0 ? examRows[0] : null;
    } catch (e) {
      console.warn("[SequentialGuard] target exam load failed — failing OPEN:", e);
      return { ok: true };
    }
    if (!exam) return { ok: true };
    var chain = await loadVisibleChain("exam", String(exam.grade || ""), studentId);
    var idx = chain.findIndex(function(e2) {
      return e2.id === examId;
    });
    if (idx <= 0) return { ok: true };
    for (var i = idx - 1; i >= 0; i--) {
      var prev = chain[i];
      var done = await rowExists("ExamResult", studentId, prev.id);
      if (!done) done = await sameTitleDone(chain, i, prev.title, "ExamResult", studentId);
      if (!done) {
        return {
          ok: false,
          code: 423,
          reason: "الامتحان ده هيتفتح أول ما تاخد الامتحان اللي قبله"
        };
      }
      break;
    }
    return { ok: true };
  } catch (e) {
    console.warn("[SequentialGuard] checkExamSequential failed — failing OPEN:", e);
    return { ok: true };
  }
}
