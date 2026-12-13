// @ts-nocheck
import { NextResponse } from "next/server";
import { db, safeWrite } from "@/lib/db";
import { ADMIN_COOKIE, createAdminToken, getSessionSecret } from "@/lib/admin-session";
import bcrypt from "bcryptjs";
export var maxDuration = 10;
var ADMIN_PHONE = String(process.env.ADMIN_PHONE || "11111111111").trim();
var failLog = {};
var FAIL_WINDOW = 10 * 60 * 1e3;
var FAIL_MAX = 6;
var LOCK_MS = 10 * 60 * 1e3;
function clientIp(request) {
  try {
    var xf = request.headers.get("x-forwarded-for") || "";
    if (xf) return String(xf.split(",")[0] || "").trim() || "local";
  } catch (e) {}
  return "local";
}
function squash(v) {
  return String(v || "").replace(/\s+/g, "").toLowerCase();
}
function looksHashed(s) {
  return /^\$2[aby]\$/.test(String(s || "")) || /^\$argon2/.test(String(s || ""));
}
function auditLog(action, details, ip) {
  try {
    db.$executeRawUnsafe(
      "INSERT INTO AuditLog (id, actor, actorId, action, target, ip, details, createdAt) VALUES (?, 'admin-gate', '', ?, '', ?, ?, CURRENT_TIMESTAMP)",
      require("node:crypto").randomBytes(16).toString("hex"),
      action,
      ip.slice(0, 60),
      String(details || "").slice(0, 300)
    ).catch(function() {});
  } catch (e) {}
}
export async function POST(request) {
  var body;
  try {
    body = await request.json();
  } catch (e) {
    body = {};
  }
  var phone = String(body && body.phone ? body.phone : "").trim();
  var password = String(body && body.password ? body.password : "");
  if (!phone || !password) {
    return NextResponse.json({ error: "الرقم وكلمة المرور مطلوبين" }, { status: 400 });
  }
  var ip = clientIp(request);
  try {
    var rec = failLog[ip];
    if (rec && rec.until > Date.now()) {
      var mins = Math.ceil((rec.until - Date.now()) / 6e4);
      return NextResponse.json({ error: "محاولات كتير غلط — استنى " + mins + " دقيقة وجرب تاني" }, { status: 429 });
    }
  } catch (eT) {}
  var deny = function(msg) {
    try {
      var now = Date.now();
      var r = failLog[ip];
      if (!r || now - r.firstAt > FAIL_WINDOW) {
        failLog[ip] = { n: 1, firstAt: now, until: 0 };
      } else {
        r.n++;
        if (r.n >= FAIL_MAX) r.until = now + LOCK_MS;
      }
    } catch (eF) {}
    auditLog("admin_gate_fail", phone.slice(0, 40), ip);
    return NextResponse.json({ error: msg || "الرقم أو كلمة المرور غلط" }, { status: 401 });
  };
  try {
    if (squash(phone) !== squash(ADMIN_PHONE)) return deny();
    var adminRows = [];
    try {
      adminRows = await db.$queryRawUnsafe("SELECT id, email, password, name, mustResetPassword FROM Admin");
    } catch (eQ) {
      adminRows = [];
    }
    adminRows = adminRows || [];
    var admin = null;
    var matchedRaw = "";
    for (var i = 0; i < adminRows.length; i++) {
      var stored = String(adminRows[i].password || "");
      if (looksHashed(stored)) {
        try {
          if (bcrypt.compareSync(squash(password), stored)) {
            admin = adminRows[i];
            break;
          }
        } catch (eB) {}
      } else if (squash(password) === squash(stored)) {
        admin = adminRows[i];
        matchedRaw = password;
        break;
      }
    }
    if (!admin) {
      var envEmail = String(process.env.ADMIN_EMAIL || "").trim();
      var envPassword = String(process.env.ADMIN_PASSWORD || "");
      if (adminRows.length === 0 && envEmail && envPassword.length >= 4 && squash(password) === squash(envPassword)) {
        var newId = require("node:crypto").randomBytes(16).toString("hex");
        await safeWrite(function() {
          return db.$executeRawUnsafe(
            "INSERT INTO Admin (id, email, password, name, createdAt, updatedAt) VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)",
            newId,
            envEmail,
            bcrypt.hashSync(squash(password), 10),
            "Admin"
          );
        });
        admin = { id: newId, email: envEmail, name: "Admin" };
        auditLog("admin_gate_bootstrap", "أول حساب أدمن انعمل من متغيرات البيئة", ip);
      } else if (adminRows.length > 0 && envPassword.length >= 4 && squash(password) === squash(envPassword)) {
        admin = adminRows[0];
      } else {
        return deny();
      }
    }
    if (admin && matchedRaw) {
      try {
        await safeWrite(function() {
          return db.$executeRawUnsafe(
            "UPDATE Admin SET password = ?, mustResetPassword = 0, updatedAt = CURRENT_TIMESTAMP WHERE id = ?",
            bcrypt.hashSync(squash(matchedRaw), 10),
            String(admin.id)
          );
        });
      } catch (eU) {}
    } else if (admin && admin.mustResetPassword) {
      try {
        await safeWrite(function() {
          return db.$executeRawUnsafe(
            "UPDATE Admin SET mustResetPassword = 0, updatedAt = CURRENT_TIMESTAMP WHERE id = ?",
            String(admin.id)
          );
        });
      } catch (eU2) {}
    }
    var secret = await getSessionSecret();
    var token = createAdminToken(String(admin.id), secret);
    var isHttps = false;
    try {
      isHttps = (request.headers.get("x-forwarded-proto") || "") === "https" || (new URL(request.url).protocol || "") === "https:";
    } catch (eU3) {}
    try {
      delete failLog[ip];
    } catch (eD) {}
    auditLog("admin_gate_login", "دخول أدمن من بوابة الرقم السري", ip);
    var res = NextResponse.json({
      ok: true,
      admin: { id: admin.id, email: admin.email, name: admin.name }
    });
    res.cookies.set({
      name: ADMIN_COOKIE,
      value: token,
      httpOnly: true,
      sameSite: "lax",
      path: "/",
      maxAge: 90 * 24 * 60 * 60,
      secure: isHttps
    });
    return res;
  } catch (error) {
    console.error("Admin gate error:", error);
    return NextResponse.json({ error: "خطأ في السيرفر" }, { status: 500 });
  }
}
