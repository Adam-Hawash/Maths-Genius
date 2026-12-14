// @ts-nocheck
import { NextResponse } from "next/server";
import { after } from "next/server";
import { db } from "@/lib/db";
import { gradeImageAnswer, gradeTextAnswer, extractImageMediaIds, finalAnswerCandidates } from "@/lib/ai-image-grader";
import { quickSmartMatch, gradeFallbackDecisive } from "@/lib/smart-grader";
import { runGradePool } from "@/lib/grade-pool";
import { normalizeCorrectKey } from "@/lib/correct-key";
import { checkExamSequential } from "@/lib/sequential-guard";
import { parseQuestions, resolveQuestionsForStudent } from "@/lib/exam-models";
import { isWritingQuestion } from "@/lib/question-figures";
import { notifyParentsOfResult } from "@/lib/parent-notify";
import { countAssistantUses, assistantPenaltyFor } from "@/lib/assistant-log";
import { verifyStudentRequest } from "@/lib/student-session";
export const runtime = "nodejs";
export const maxDuration = 300;
var _examResultReady = null;
async function ensureTable() {
  if (!_examResultReady) {
    _examResultReady = async function() {
      try {
        await db.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS ExamResult (
        id TEXT PRIMARY KEY,
        examId TEXT NOT NULL,
        studentId TEXT NOT NULL,
        score REAL NOT NULL DEFAULT 0,
        maxScore REAL NOT NULL DEFAULT 100,
        answers TEXT DEFAULT '',
        writingGrades TEXT DEFAULT '',
        submittedAt DATETIME DEFAULT CURRENT_TIMESTAMP
      )
    `);
        try {
          await db.$executeRawUnsafe('ALTER TABLE ExamResult ADD COLUMN answers TEXT DEFAULT ""');
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe('ALTER TABLE ExamResult ADD COLUMN writingGrades TEXT DEFAULT ""');
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe('ALTER TABLE ExamResult ADD COLUMN writingResults TEXT DEFAULT ""');
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe('ALTER TABLE ExamResult ADD COLUMN gradeOverrides TEXT DEFAULT ""');
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE ExamResult ADD COLUMN submittedAt DATETIME DEFAULT CURRENT_TIMESTAMP");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN showResult INTEGER DEFAULT 0");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN timeLimitMin INTEGER DEFAULT 0");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN scheduledAt DATETIME");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE Homework ADD COLUMN scheduledAt DATETIME");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN targetStudentIds TEXT DEFAULT ''");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE Exam ADD COLUMN targetGroupIds TEXT DEFAULT ''");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE ExamResult ADD COLUMN cheatStrikes INTEGER DEFAULT 0");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE ExamResult ADD COLUMN autoSubmitted INTEGER DEFAULT 0");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE ExamResult ADD COLUMN penaltyPoints INTEGER DEFAULT 0");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE ExamResult ADD COLUMN assistantUses INTEGER DEFAULT 0");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE ExamResult ADD COLUMN assistantPenalty REAL DEFAULT 0");
        } catch (e) {
        }
      } catch (e) {
        console.error("Ensure ExamResult table error:", e);
      }
    }();
  }
  await _examResultReady;
}
export async function POST(request) {
  try {
    let lookupAnswer = function(ans, idx) {
      try {
        if (Array.isArray(ans)) return ans[idx];
        if (ans !== null && typeof ans === "object") {
          return ans[idx] !== void 0 ? ans[idx] : ans[String(idx)];
        }
      } catch (e) {
      }
      return void 0;
    };
    var body = await request.json();
    /* التحصين v3: تسليم الامتحان باسم الطالب من الجلسة الموقعة —
       body.studentId بيتتجاهل. من غير جلسة → 401. */
    var sessStudent = "";
    try {
      sessStudent = await verifyStudentRequest();
    } catch (eSess) {
      sessStudent = "";
    }
    if (!sessStudent) {
      return NextResponse.json({ error: "سجل الدخول الأول" }, { status: 401, headers: { "Cache-Control": "no-store" } });
    }
    var studentId = sessStudent;
    var examId = body.examId;
    var answers = body.answers;
    var cheatStrikes = Math.max(0, Math.min(Number(body.cheatStrikes) || 0, 20));
    var autoSubmittedCheat = Number(body.autoSubmitted) ? 1 : 0;
    var penaltyPoints = Math.max(0, Math.min(Number(body.penaltyPoints) || 0, 100));
    var clientAssistUsesEx = Math.max(0, Math.min(Number(body.assistantUses) || 0, 10));
    if (!studentId || !examId || answers === void 0 || answers === null) {
      return NextResponse.json({ error: "بيانات مفقودة" }, { status: 400 });
    }
    await ensureTable();
    try {
      var existing = await db.$queryRawUnsafe(
        "SELECT id FROM ExamResult WHERE studentId = ? AND examId = ? LIMIT 1",
        studentId,
        examId
      );
      if (existing && existing.length > 0) {
        return NextResponse.json({ alreadySubmitted: true, submitted: true, blocked: true }, { status: 200 });
      }
    } catch (e) {
      console.error("Check existing exam result error:", e);
    }
    try {
      var seqCheck = await checkExamSequential(examId, studentId);
      if (!seqCheck.ok) {
        return NextResponse.json({ error: seqCheck.reason, sequentialLocked: true }, { status: seqCheck.code || 423 });
      }
    } catch (e) {
    }
    var exam = null;
    try {
      var examRows = await db.$queryRawUnsafe(
        "SELECT id, title, questions, passScore, models, modelMode, fixedModel, showResult, endsAt, targetStudentIds, targetGroupIds FROM Exam WHERE id = ? LIMIT 1",
        examId
      );
      exam = examRows && examRows.length > 0 ? examRows[0] : null;
    } catch (e) {
      console.error("Fetch exam error:", e);
      return NextResponse.json({ error: "الامتحان غير موجود" }, { status: 404 });
    }
    if (!exam) {
      return NextResponse.json({ error: "الامتحان غير موجود" }, { status: 404 });
    }
    try {
      var endsMs115 = exam.endsAt ? new Date(exam.endsAt).getTime() : 0;
      if (endsMs115 && Date.now() > endsMs115) {
        return NextResponse.json({ error: "مدة الامتحان خلصت", ended: true }, { status: 410 });
      }
    } catch (e115) {
    }
    try {
      var tParsed = JSON.parse(String(exam.targetStudentIds || "[]"));
      var gParsed = [];
      try {
        var gpX = JSON.parse(String(exam.targetGroupIds || "[]"));
        if (Array.isArray(gpX)) gParsed = gpX;
      } catch (e) {
      }
      var allowedHere = true;
      var studentGroupHere = "";
      if (Array.isArray(tParsed) && tParsed.length > 0 || gParsed.length > 0) {
        allowedHere = false;
        if (Array.isArray(tParsed) && tParsed.indexOf(String(studentId)) !== -1) allowedHere = true;
        if (!allowedHere && gParsed.length > 0) {
          try {
            var sgRowsHere = await db.$queryRawUnsafe("SELECT groupId FROM Student WHERE id = ? LIMIT 1", studentId);
            if (sgRowsHere && sgRowsHere.length > 0) studentGroupHere = String(sgRowsHere[0].groupId || "");
            if (studentGroupHere && gParsed.indexOf(studentGroupHere) !== -1) allowedHere = true;
          } catch (sgErr) {
          }
        }
      }
      if (!allowedHere) {
        return NextResponse.json({ error: "الامتحان ده مش موجه ليك — كلمني لو فيه غلط" }, { status: 403 });
      }
    } catch (e) {
    }
    var questions = resolveQuestionsForStudent(exam, studentId, examId);
    if (questions.length === 0) {
      questions = parseQuestions(exam.questions);
    }
    if (questions.length === 0) {
      return NextResponse.json({ error: "لا توجد أسئلة في هذا الامتحان" }, { status: 400 });
    }
    var mcqQuestions = [];
    var writingQuestions = [];
    questions.forEach(function(q, idx) {
      var isWriting = isWritingQuestion(q);
      if (isWriting) writingQuestions.push({ q, origIdx: idx });
      else mcqQuestions.push({ q, origIdx: idx });
    });
    var score = 0;
    var maxScore = 0;
    var keylessMcq = [];
    mcqQuestions.forEach(function(item, i) {
      var q = item.q;
      var origIdx = item.origIdx;
      var pts2 = typeof q.points === "number" && q.points > 0 ? q.points : 1;
      maxScore += pts2;
      var opts = Array.isArray(q.options) ? q.options : [];
      var correctIdx = normalizeCorrectKey(q, opts);
      if (correctIdx < 0 || correctIdx >= opts.length) {
        keylessMcq.push({
          index: origIdx,
          question: String(q.question || q.q || "السؤال " + (origIdx + 1)),
          points: pts2,
          studentAnswer: lookupAnswer(answers, origIdx)
        });
        return;
      }
      var studentAnswer = lookupAnswer(answers, origIdx);
      if (studentAnswer !== void 0 && studentAnswer !== null && Number(studentAnswer) === correctIdx) {
        score += pts2;
      }
    });
    var textWorkload = [];
    var imageWorkload = [];
    var pendingGrades = [];
    var ptsByOrig = {};
    for (var wi = 0; wi < writingQuestions.length; wi++) {
      var wItem = writingQuestions[wi];
      var wq = wItem.q;
      var wOrigIdx = wItem.origIdx;
      var pts = typeof wq.points === "number" && wq.points > 0 ? wq.points : 5;
      maxScore += pts;
      ptsByOrig[wOrigIdx] = pts;
      var lookedUp = lookupAnswer(answers, wOrigIdx);
      var studentText = lookedUp !== void 0 && lookedUp !== null ? String(lookedUp) : "";
      var wEntry = {
        origIdx: wOrigIdx,
        question: wq.question || wq.q || "",
        modelAnswer: wq.modelAnswer || wq.answer || "",
        acceptedAnswers: Array.isArray(wq.acceptedAnswers) ? wq.acceptedAnswers : [],
        points: pts,
        studentText
      };
      pendingGrades.push({
        origIdx: wOrigIdx,
        question: wEntry.question,
        answer: studentText,
        modelAnswer: wEntry.modelAnswer,
        awardedPoints: 0,
        maxPoints: pts,
        isCorrect: false,
        feedback: "التصحيح الذكي جاري — هتظهر درجتك كاملة بعد لحظات",
        gradingStatus: "pending"
      });
      var mediaIds = extractImageMediaIds(studentText);
      if (mediaIds.length > 0) imageWorkload.push(wEntry);
      else textWorkload.push(wEntry);
    }
    for (var ki = 0; ki < keylessMcq.length; ki++) {
      var km = keylessMcq[ki];
      pendingGrades.push({
        origIdx: km.index,
        question: km.question,
        answer: km.studentAnswer !== void 0 && km.studentAnswer !== null ? String(km.studentAnswer) : "",
        modelAnswer: "⚠ السؤال ده من غير إجابة مؤكدة في مفتاح الدرجات — المستر هيحدد الإجابة الصحيحة ويعيد التصحيح",
        awardedPoints: 0,
        maxPoints: km.points,
        isCorrect: false,
        feedback: "⚠ السؤال ده محتاج مراجعة المستر — إجابته مش مؤكدة في مفتاح الدرجات",
        gradingStatus: "graded",
        needsManualKey: true
      });
    }
    if (maxScore === 0) {
      maxScore = questions.length;
    }
    var resultId = "exr_" + Date.now() + "_" + Math.random().toString(36).substr(2, 9);
    var answersJson = "";
    if (answers !== void 0 && answers !== null) {
      var storedAnswers = answers;
      try {
        if (body && body.tableAnswers && typeof body.tableAnswers === "object" && !Array.isArray(body.tableAnswers) && Object.keys(body.tableAnswers).length > 0) {
          storedAnswers = Object.assign({}, answers, { __tableAnswers: body.tableAnswers });
        }
      } catch (eTa) {
      }
      try {
        answersJson = JSON.stringify(storedAnswers);
      } catch (e) {
        answersJson = "";
      }
    }
    var writingGradesJson = "";
    try {
      writingGradesJson = JSON.stringify(pendingGrades);
    } catch (e) {
      writingGradesJson = "";
    }
    try {
      var assistantUses = clientAssistUsesEx;
      try {
        var srvAssistUsesEx = await countAssistantUses(studentId, examId);
        if (srvAssistUsesEx > assistantUses) assistantUses = srvAssistUsesEx;
      } catch (eAUx) {
      }
      var assistantPenalty = assistantPenaltyFor(assistantUses);
      if (penaltyPoints > 0 && score > 0) {
        score = Math.max(0, score - penaltyPoints);
      }
      if (assistantPenalty > 0 && score > 0) {
        score = Math.max(0, score - assistantPenalty);
      }
      await db.$executeRawUnsafe(
        "INSERT INTO ExamResult (id, studentId, examId, score, maxScore, answers, writingGrades, writingResults, cheatStrikes, autoSubmitted, penaltyPoints, assistantUses, assistantPenalty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        resultId,
        studentId,
        examId,
        score,
        maxScore,
        answersJson,
        writingGradesJson,
        writingGradesJson,
        cheatStrikes,
        autoSubmittedCheat,
        penaltyPoints,
        assistantUses,
        assistantPenalty
      );
    } catch (insertErr) {
      console.error("Insert exam result error:", insertErr);
      try {
        await db.$executeRawUnsafe(
          "INSERT INTO ExamResult (id, studentId, examId, score, maxScore, answers, writingGrades) VALUES (?, ?, ?, ?, ?, ?, ?)",
          resultId,
          studentId,
          examId,
          score,
          maxScore,
          answersJson,
          writingGradesJson
        );
      } catch (retryErr) {
        console.error("Retry insert exam result error:", retryErr);
        return NextResponse.json({ error: "حدث خطأ أثناء تسليم الامتحان" }, { status: 500 });
      }
    }
    var examHasWriting96 = textWorkload.length > 0 || imageWorkload.length > 0;
    var examScoreNotified = false;
    var examTitle96 = String(exam.title || "امتحان");
    var examOrigin96 = "";
    try {
      examOrigin96 = new URL(request.url).origin;
    } catch (roErr96) {
    }
    if (!examHasWriting96) {
      examScoreNotified = true;
      after(async function() {
        try {
          await notifyParentsOfResult({
            studentId,
            kind: "exam",
            title: examTitle96,
            score: Number(score) || 0,
            maxScore: Number(maxScore) || 0,
            siteUrl: examOrigin96
          });
        } catch (e96) {
          console.error("[exam-submit] instant parent score notify error (ignored):", e96);
        }
      });
    } else {
      after(async function() {
        try {
          await notifyParentsOfSubmission({
            studentId,
            kind: "exam",
            title: examTitle96,
            siteUrl: examOrigin96
          });
        } catch (e96) {
          console.error("[exam-submit] instant parent submit notify error (ignored):", e96);
        }
      });
    }
    after(async () => {
      var textGraded = [];
      var imageGraded = [];
      var persistExamGrades = async function(isFinal) {
        try {
          var gradesByOrig = {};
          for (var tx = 0; tx < textWorkload.length; tx++) {
            var tg = textGraded[tx];
            if (tg) gradesByOrig[textWorkload[tx].origIdx] = tg;
          }
          for (var ix = 0; ix < imageWorkload.length; ix++) {
            var ig = imageGraded[ix];
            if (ig) gradesByOrig[imageWorkload[ix].origIdx] = ig;
          }
          var writingScore = 0;
          var finalGrades = [];
          for (var pi = 0; pi < pendingGrades.length; pi++) {
            var pg = pendingGrades[pi];
            var gr = gradesByOrig[pg.origIdx];
            if (gr) {
              writingScore += Number(gr.awardedPoints) || 0;
              finalGrades.push({
                origIdx: pg.origIdx,
                question: gr.question || pg.question,
                answer: gr.answer !== void 0 ? gr.answer : pg.answer,
                modelAnswer: gr.modelAnswer || pg.modelAnswer,
                awardedPoints: gr.awardedPoints,
                maxPoints: gr.maxPoints || pg.maxPoints,
                isCorrect: gr.isCorrect,
                feedback: gr.feedback,
                gradingStatus: gr.gradingStatus || "graded",
                needsGrading: gr.needsGrading === true ? true : void 0,
                aiExtractedAnswer: gr.aiExtractedAnswer || ""
              });
            } else if (pg.needsManualKey || pg.gradingStatus !== "pending") {
              finalGrades.push(pg);
            } else if (!isFinal) {
              finalGrades.push(pg);
            } else if ((pg.answer || "").trim()) {
              if (/\[📷/.test(pg.answer || "")) {
                var imHalf = Math.ceil((pg.maxPoints || 1) / 2);
                writingScore += imHalf;
                finalGrades.push({
                  origIdx: pg.origIdx,
                  question: pg.question,
                  answer: pg.answer,
                  modelAnswer: pg.modelAnswer,
                  awardedPoints: imHalf,
                  maxPoints: pg.maxPoints,
                  isCorrect: false,
                  feedback: "صورة الحل اترفعت — درجة مؤقتة لحد ما المستر يراجعها وعدّلها من لوحته",
                  gradingStatus: "graded",
                  aiExtractedAnswer: "(صورة الحل مقدرناش نقراها بدقة)"
                });
              } else {
                var fbD = gradeFallbackDecisive({
                  question: pg.question,
                  answer: pg.answer,
                  modelAnswer: pg.modelAnswer || "",
                  acceptedAnswers: [],
                  points: pg.maxPoints || 1
                });
                writingScore += Number(fbD.awardedPoints) || 0;
                finalGrades.push({
                  origIdx: pg.origIdx,
                  question: pg.question,
                  answer: pg.answer,
                  modelAnswer: pg.modelAnswer,
                  awardedPoints: fbD.awardedPoints,
                  maxPoints: fbD.maxPoints,
                  isCorrect: fbD.isCorrect,
                  feedback: fbD.feedback,
                  gradingStatus: "graded"
                });
              }
            } else {
              finalGrades.push({
                origIdx: pg.origIdx,
                question: pg.question,
                answer: pg.answer,
                modelAnswer: pg.modelAnswer,
                awardedPoints: 0,
                maxPoints: pg.maxPoints,
                isCorrect: false,
                feedback: "لم يتم الإجابة",
                gradingStatus: "graded"
              });
            }
          }
          var finalScore = score + writingScore;
          var finalJson = "";
          try {
            finalJson = JSON.stringify(finalGrades);
          } catch (e) {
            finalJson = writingGradesJson;
          }
          await db.$executeRawUnsafe(
            "UPDATE ExamResult SET score = ?, writingGrades = ?, writingResults = ? WHERE id = ?",
            finalScore,
            finalJson,
            finalJson,
            resultId
          );
        } catch (pErr) {
          console.error("Exam persist grades error:", pErr);
        }
      };
      var gradeTasks = [];
      var _tw2;
      for (_tw2 = 0; _tw2 < textWorkload.length; _tw2++) {
        (function(tw) {
          gradeTasks.push(async function() {
            try {
              var twItem = textWorkload[tw];
              var twAnswer = twItem.studentText || "";
              var graded1 = null;
              if (!twAnswer.trim() || twAnswer.trim() === "[📷 صورة مرفقة]") {
                graded1 = {
                  question: twItem.question,
                  answer: twAnswer,
                  modelAnswer: twItem.modelAnswer,
                  awardedPoints: 0,
                  maxPoints: twItem.points,
                  isCorrect: false,
                  feedback: "لم يتم الإجابة",
                  gradingStatus: "graded"
                };
              } else if (quickSmartMatch(twAnswer, twItem.modelAnswer || "", twItem.acceptedAnswers || []) === true) {
                var stNote = (finalAnswerCandidates(twAnswer)[0] || twAnswer.trim() || "").slice(0, 40);
                graded1 = {
                  question: twItem.question,
                  answer: twAnswer,
                  modelAnswer: twItem.modelAnswer,
                  awardedPoints: twItem.points,
                  maxPoints: twItem.points,
                  isCorrect: true,
                  feedback: "برافو عليك ✓ الإجابة النهائية (" + stNote + ") مطابقة للإجابة الصحيحة",
                  gradingStatus: "graded"
                };
              } else {
                var tGrade = null;
                try {
                  tGrade = await gradeTextAnswer({
                    question: twItem.question,
                    studentAnswer: twAnswer,
                    modelAnswer: twItem.modelAnswer || "",
                    acceptedAnswers: twItem.acceptedAnswers || [],
                    maxPoints: twItem.points
                  });
                } catch (tgErr) {
                  console.error("[exam-submit] text grade error:", tgErr);
                }
                if (tGrade && !tGrade.needsGrading) {
                  graded1 = {
                    question: twItem.question,
                    answer: twAnswer,
                    modelAnswer: twItem.modelAnswer,
                    awardedPoints: tGrade.awardedPoints || 0,
                    maxPoints: twItem.points,
                    isCorrect: tGrade.isCorrect === true,
                    feedback: tGrade.feedback || (tGrade.isCorrect ? "إجابة صحيحة" : "إجابة مختلفة عن الإجابة الصحيحة"),
                    gradingStatus: "graded"
                  };
                } else {
                  graded1 = gradeFallbackDecisive({
                    question: twItem.question,
                    answer: twAnswer,
                    modelAnswer: twItem.modelAnswer || "",
                    acceptedAnswers: twItem.acceptedAnswers || [],
                    points: twItem.points
                  });
                }
              }
              textGraded[tw] = graded1;
              await persistExamGrades(false);
            } catch (twErr) {
              console.error("[exam-submit] text task error:", twErr);
            }
          });
        })(_tw2);
      }
      var _im2;
      for (_im2 = 0; _im2 < imageWorkload.length; _im2++) {
        (function(im) {
          gradeTasks.push(async function() {
            var iw = imageWorkload[im];
            var mediaIds2 = extractImageMediaIds(iw.studentText);
            var gradeData = null;
            try {
              gradeData = await gradeImageAnswer({
                mediaId: mediaIds2[0],
                question: iw.question,
                modelAnswer: iw.modelAnswer,
                acceptedAnswers: iw.acceptedAnswers,
                maxPoints: iw.points,
                /* (و44) النص الكامل للإجابة — عشان «الجدول: …» المكتوب بالكيبورد
                   يتحسب مع الرسمة المصورة في نفس الحكم (المستر: التصحيح من الاثنين) */
                studentText: iw.studentText || ""
              });
            } catch (imErr) {
              console.error("Exam writing image grade error:", imErr);
            }
            if (gradeData && gradeData.needsGrading !== true) {
              var imAwarded = Math.min(Math.max(Math.round(Number(gradeData.awardedPoints) || (gradeData.isCorrect ? iw.points : 0)), 0), iw.points);
              imageGraded[im] = {
                question: iw.question,
                answer: iw.studentText,
                modelAnswer: iw.modelAnswer,
                awardedPoints: imAwarded,
                maxPoints: iw.points,
                isCorrect: imAwarded >= Math.ceil(iw.points * 0.5) && imAwarded > 0,
                feedback: gradeData.feedback || (imAwarded > 0 ? "تم تصحيح صورة الحل" : "الحل مش مطابق"),
                gradingStatus: "graded",
                aiExtractedAnswer: gradeData.extractedAnswer || ""
              };
            } else {
              var hasRealWork = iw.studentText.replace(/\[📷[^\]]*\]/g, "").trim().length > 0;
              imageGraded[im] = {
                question: iw.question,
                answer: iw.studentText,
                modelAnswer: iw.modelAnswer,
                awardedPoints: hasRealWork ? Math.ceil(iw.points / 2) : 0,
                maxPoints: iw.points,
                isCorrect: false,
                feedback: hasRealWork ? "صورة الحل اترفعت — درجة مؤقتة لحد ما تراجعها وعدّلها من لوحتك" : "لم يتم الإجابة",
                gradingStatus: "graded",
                aiExtractedAnswer: hasRealWork ? "(صورة الحل مقدرناش نقراها بدقة)" : ""
              };
            }
            await persistExamGrades(false);
          });
        })(_im2);
      }
      try {
        await runGradePool(gradeTasks, 2, 400);
      } catch (grErr) {
        console.error("Exam writing grade error:", grErr);
      }
      for (var twF = 0; twF < textWorkload.length; twF++) {
        if (!textGraded[twF]) {
          textGraded[twF] = gradeFallbackDecisive({
            question: textWorkload[twF].question,
            answer: textWorkload[twF].studentText,
            modelAnswer: textWorkload[twF].modelAnswer || "",
            acceptedAnswers: textWorkload[twF].acceptedAnswers || [],
            points: textWorkload[twF].points
          });
        }
      }
      await persistExamGrades(false);
      await persistExamGrades(true);
      try {
        var exFin = await db.$queryRawUnsafe("SELECT score, maxScore FROM ExamResult WHERE id = ? LIMIT 1", resultId);
        exFin = exFin || [];
        if (exFin.length > 0 && !examScoreNotified) {
          var requestOrigin = "";
          try {
            requestOrigin = new URL(request.url).origin;
          } catch (roErr) {
          }
          await notifyParentsOfResult({
            studentId,
            kind: "exam",
            title: String(exam.title || "امتحان"),
            score: Number(exFin[0].score) || 0,
            maxScore: Number(exFin[0].maxScore) || 0,
            siteUrl: requestOrigin
          });
        }
      } catch (pnErr) {
        console.error("[exam-submit] parent notify error (ignored):", pnErr);
      }
      console.log("[exam-submit] background AI grading done:", resultId);
    });
    var mcqMaxScore = 0;
    mcqQuestions.forEach(function(item) {
      var pts2 = typeof item.q.points === "number" && item.q.points > 0 ? item.q.points : 1;
      mcqMaxScore += pts2;
    });
    var showResultOn = exam.showResult === 1 || exam.showResult === true;
    if (showResultOn) {
      var mcqResults = mcqQuestions.map(function(item) {
        var q = item.q;
        var origIdx = item.origIdx;
        var pts2 = typeof q.points === "number" && q.points > 0 ? q.points : 1;
        var opts = Array.isArray(q.options) ? q.options : [];
        var correctIdx = normalizeCorrectKey(q, opts);
        var keyless = correctIdx < 0 || correctIdx >= opts.length;
        var raw = lookupAnswer(answers, origIdx);
        var isNum = raw !== void 0 && raw !== null && raw !== "" && !isNaN(Number(raw));
        var studentText2 = "";
        if (raw !== void 0 && raw !== null) {
          studentText2 = isNum ? String(opts[Number(raw)] ?? raw) : String(raw);
        }
        var isCorrect = !keyless && raw !== void 0 && raw !== null && Number(raw) === correctIdx;
        var entry = {
          origIdx,
          question: String(q.question || q.q || "السؤال " + (origIdx + 1)),
          studentAnswer: studentText2,
          correctAnswer: keyless ? "" : String(opts[correctIdx] || ""),
          isCorrect,
          points: pts2
        };
        if (keyless) {
          entry.needsManualKey = true;
          entry.internalNote = "⚠ السؤال ده من غير إجابة مؤكدة في مفتاح الدرجات — المستر هيحدد الإجابة الصحيحة ويعيد التصحيح";
        }
        return entry;
      });
      return NextResponse.json({
        success: true,
        submitted: true,
        showResult: true,
        message: "تم تسليم الامتحان بنجاح",
        /* (2026-و33) معرف النتيجة — بيتستخدم كاش ملاحظات الاختيارات الذكية */
        resultId,
        mcqScore: score,
        maxScore,
        /* (2026-و110) شفافية خصم المساعد الذكي */
        assistantUses,
        assistantPenalty,
        mcqMaxScore,
        writingPending: writingQuestions.length > 0,
        mcqResults
      });
    }
    return NextResponse.json({
      success: true,
      submitted: true,
      message: "تم تسليم الامتحان بنجاح — انتظر النتيجة من المستر",
      /* (2026-و110) شفافية خصم المساعد الذكي */
      assistantUses,
      assistantPenalty
    });
  } catch (error) {
    console.error("Exam submit error:", error);
    return NextResponse.json({ error: "حدث خطأ أثناء تسليم الامتحان" }, { status: 500 });
  }
}
