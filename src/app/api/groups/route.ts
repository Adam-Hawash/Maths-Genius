import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { isAdmin } from "@/lib/video-guard-server";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
var ddlReady = null;
function ensureGroupsSchema() {
  if (!ddlReady) {
    ddlReady = async function() {
      try {
        await db.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS StudentGroup (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            meetingTime TEXT DEFAULT '',
            createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);
        try {
          await db.$executeRawUnsafe("ALTER TABLE StudentGroup ADD COLUMN meetingTime TEXT DEFAULT ''");
        } catch (e) {
        }
        await db.$executeRawUnsafe(`
          CREATE TABLE IF NOT EXISTS VideoGroupSchedule (
            id TEXT PRIMARY KEY,
            videoId TEXT NOT NULL,
            groupId TEXT NOT NULL,
            unlockAt DATETIME,
            createdAt DATETIME DEFAULT CURRENT_TIMESTAMP
          )
        `);
        try {
          await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_vgs_video ON VideoGroupSchedule(videoId)");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_vgs_group ON VideoGroupSchedule(groupId)");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("ALTER TABLE Student ADD COLUMN groupId TEXT DEFAULT ''");
        } catch (e) {
        }
        try {
          await db.$executeRawUnsafe("CREATE INDEX IF NOT EXISTS idx_student_group ON Student(groupId)");
        } catch (e) {
        }
      } catch (e) {
        console.error("Ensure groups schema error:", e);
      }
    }();
  }
  return ddlReady;
}
export async function GET(request) {
  try {
    await ensureGroupsSchema();
    const { searchParams } = new URL(request.url);
    const admin = await isAdmin(searchParams.get("adminId"));
    if (!admin) {
      return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
    }
    var groupRows = [];
    var studentRows = [];
    try {
      var r1 = await db.$queryRawUnsafe("SELECT id, name, meetingTime, createdAt FROM StudentGroup ORDER BY createdAt ASC");
      groupRows = r1 || [];
    } catch (e) {
    }
    try {
      var r2 = await db.$queryRawUnsafe("SELECT id, name, phone, grade, groupId, status FROM Student WHERE groupId != '' ORDER BY name ASC");
      studentRows = r2 || [];
    } catch (e) {
    }
    var membersByGroup = {};
    for (var si = 0; si < studentRows.length; si++) {
      var st = studentRows[si];
      var g = String(st.groupId || "");
      if (!membersByGroup[g]) membersByGroup[g] = [];
      membersByGroup[g].push({ id: st.id, name: st.name, phone: st.phone, grade: st.grade, status: st.status });
    }
    var mainTime = "";
    try {
      var mtRes = await db.$queryRawUnsafe("SELECT value FROM SiteConfig WHERE key = 'main_group_meeting_time' LIMIT 1");
      if (mtRes && mtRes.length > 0) mainTime = String(mtRes[0].value || "");
    } catch (e) {
    }
    var groups = groupRows.map(function(r) {
      return { id: r.id, name: r.name, meetingTime: String(r.meetingTime || ""), createdAt: r.createdAt, members: membersByGroup[r.id] || [] };
    });
    var unassigned = [];
    try {
      var r3 = await db.$queryRawUnsafe("SELECT id, name, phone, grade, status FROM Student WHERE groupId = '' OR groupId IS NULL ORDER BY name ASC");
      unassigned = r3 || [];
    } catch (e) {
    }
    return NextResponse.json({
      groups,
      mainGroupTime: mainTime,
      unassigned: unassigned.map(function(r) {
        return { id: r.id, name: r.name, phone: r.phone, grade: r.grade, status: r.status };
      })
    });
  } catch (error) {
    console.error("Groups GET error:", error);
    return NextResponse.json({ error: "حدث خطأ في تحميل المجموعات" }, { status: 500 });
  }
}
export async function POST(request) {
  try {
    await ensureGroupsSchema();
    var body = await request.json();
    var admin = await isAdmin(body.adminId);
    if (!admin) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
    var name = String(body.name || "").trim();
    var meetingTime = String(body.meetingTime || "").trim();
    if (!name) return NextResponse.json({ error: "اكتب اسم المجموعة" }, { status: 400 });
    if (!meetingTime) return NextResponse.json({ error: "لازم تحدد وقت المجموعة — زي: السبت 4 عصرًا" }, { status: 400 });
    var dup = [];
    try {
      var dRows = await db.$queryRawUnsafe("SELECT id FROM StudentGroup WHERE name = ? LIMIT 1", name);
      dup = dRows || [];
    } catch (e) {
    }
    if (dup.length > 0) {
      return NextResponse.json({ error: "فيه مجموعة بنفس الاسم بالفعل" }, { status: 400 });
    }
    var id = "grp_" + Date.now() + "_" + Math.random().toString(36).substr(2, 9);
    await db.$executeRawUnsafe("INSERT INTO StudentGroup (id, name, meetingTime, createdAt) VALUES (?, ?, ?, CURRENT_TIMESTAMP)", id, name, meetingTime);
    return NextResponse.json({ message: "تم إنشاء المجموعة", group: { id, name, meetingTime, members: [] } }, { status: 201 });
  } catch (error) {
    console.error("Groups POST error:", error);
    return NextResponse.json({ error: "حدث خطأ أثناء إنشاء المجموعة" }, { status: 500 });
  }
}
export async function PATCH(request) {
  try {
    await ensureGroupsSchema();
    var body = await request.json();
    var admin = await isAdmin(body.adminId);
    if (!admin) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
    var id = String(body.id || "");
    var name = String(body.name || "").trim();
    var meetingTime = String(body.meetingTime === void 0 || body.meetingTime === null ? "" : body.meetingTime).trim();
    if (id === "__main__") {
      if (!meetingTime) return NextResponse.json({ error: "اكتب وقت المجموعة الرئيسية" }, { status: 400 });
      var exists = [];
      try {
        exists = await db.$queryRawUnsafe("SELECT id FROM SiteConfig WHERE key = 'main_group_meeting_time' LIMIT 1");
      } catch (e) {
      }
      if (exists && exists.length > 0) {
        await db.$executeRawUnsafe("UPDATE SiteConfig SET value = ?, updatedAt = CURRENT_TIMESTAMP WHERE key = 'main_group_meeting_time'", meetingTime);
      } else {
        await db.$executeRawUnsafe("INSERT INTO SiteConfig (id, key, value) VALUES (?, 'main_group_meeting_time', ?)", "cfg_mgt_" + Date.now().toString(36), meetingTime);
      }
      return NextResponse.json({ message: "تم تحديد وقت المجموعة الرئيسية" });
    }
    if (!id) return NextResponse.json({ error: "بيانات ناقصة" }, { status: 400 });
    if (name && meetingTime) {
      await db.$executeRawUnsafe("UPDATE StudentGroup SET name = ?, meetingTime = ? WHERE id = ?", name, meetingTime, id);
      return NextResponse.json({ message: "تم تحديث المجموعة" });
    }
    if (meetingTime) {
      await db.$executeRawUnsafe("UPDATE StudentGroup SET meetingTime = ? WHERE id = ?", meetingTime, id);
      return NextResponse.json({ message: "تم تحديد وقت المجموعة" });
    }
    if (!name) return NextResponse.json({ error: "بيانات ناقصة" }, { status: 400 });
    await db.$executeRawUnsafe("UPDATE StudentGroup SET name = ? WHERE id = ?", name, id);
    return NextResponse.json({ message: "تم تحديث اسم المجموعة" });
  } catch (error) {
    console.error("Groups PATCH error:", error);
    return NextResponse.json({ error: "حدث خطأ أثناء تعديل المجموعة" }, { status: 500 });
  }
}
export async function DELETE(request) {
  try {
    await ensureGroupsSchema();
    const { searchParams } = new URL(request.url);
    var admin = await isAdmin(searchParams.get("adminId"));
    if (!admin) return NextResponse.json({ error: "غير مصرح" }, { status: 401 });
    var id = searchParams.get("id") || "";
    if (!id) return NextResponse.json({ error: "بيانات ناقصة" }, { status: 400 });
    await db.$executeRawUnsafe("UPDATE Student SET groupId = '' WHERE groupId = ?", id);
    await db.$executeRawUnsafe("DELETE FROM VideoGroupSchedule WHERE groupId = ?", id);
    await db.$executeRawUnsafe("DELETE FROM StudentGroup WHERE id = ?", id);
    return NextResponse.json({ message: "تم حذف المجموعة — الطلاب اللي كانوا فيها بقوا من غير مجموعة" });
  } catch (error) {
    console.error("Groups DELETE error:", error);
    return NextResponse.json({ error: "حدث خطأ أثناء حذف المجموعة" }, { status: 500 });
  }
}
