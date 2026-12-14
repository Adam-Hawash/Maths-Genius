/* (و132) إثبات قبول دخول الأدمن من البيئة بس — اختبار حي على قاعدة محلية حقيقية (Maths-Genius) */
process.env.DATABASE_URL = "file:/tmp/genius-e2e.db";
delete process.env.ADMIN_EMAIL;
delete process.env.ADMIN_PASSWORD;
delete process.env.ADMIN_PHONE;

const { POST } = await import("../src/app/api/admin/login/route.ts");
const { db } = await import("../src/lib/db.ts");

let pass = 0, fail = 0;
function eq(name, got, want) {
  if (String(got) === String(want)) { pass++; console.log("PASS |", name, "→", got); }
  else { fail++; console.log("FAIL |", name, "→ got:", got, "want:", want); }
}
const squash = (v) => String(v || "").replace(/\s+/g, "").toLowerCase();
async function login(body, env) {
  delete process.env.ADMIN_EMAIL;
  delete process.env.ADMIN_PASSWORD;
  delete process.env.ADMIN_PHONE;
  if (env) for (const k of Object.keys(env)) process.env[k] = env[k];
  const req = new Request("http://localhost/api/admin/login", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const res = await POST(req);
  let j = null;
  try { j = await res.json(); } catch (e) {}
  return { status: res.status, json: j };
}

/* 1 — جدول فاضي وبدون بيئة → 503 fail-closed */
var r1 = await login({ email: "x@y.com", password: "whatever1" });
eq("1) بدون إعداد → 503 fail-closed", r1.status, 503);

/* 2 — أول دخول من البيئة → 200 + bcrypt */
var r2 = await login({ email: "genius.admin@example.com", password: "G-Pass-2026" }, { ADMIN_EMAIL: "genius.admin@example.com", ADMIN_PASSWORD: "G-Pass-2026" });
eq("2) أول دخول من البيئة → 200", r2.status, 200);
var rows = await db.$queryRawUnsafe("SELECT email, password FROM Admin LIMIT 1");
eq("2) الحساب بالإيميل من البيئة", rows[0] && rows[0].email, "genius.admin@example.com");
eq("2) bcrypt", /^\$2[aby]\$/.test(String(rows[0] && rows[0].password || "")), true);

/* 3 — كلمة غلط → 401 */
var r3 = await login({ email: "genius.admin@example.com", password: "wrong" });
eq("3) غلط → 401", r3.status, 401);

/* 4 — الاسم القديم math genius + كلمة الحساب → 200 (اسم دخول بس) */
var r4 = await login({ email: "math genius", password: "G-Pass-2026" });
eq("4) الاسم القديم + كلمة الحساب → 200", r4.status, 200);

/* 5 — الكلمة القديمة المسربة (wael2026#) → 401 */
var r5 = await login({ email: "math genius", password: "wael2026#" });
eq("5) الكلمة القديمة المسربة ما بتشتغلش", r5.status, 401);

/* 6 — رقم من البيئة → 200 */
var r6 = await login({ email: "01200000000", password: "G-Pass-2026" }, { ADMIN_PHONE: "01200000000" });
eq("6) رقم من البيئة → 200", r6.status, 200);

/* 7 — تدوير بالبيئة → 200 + التجزئة اتحدثت */
var r7 = await login({ email: "genius.admin@example.com", password: "Rotated-G-8" }, { ADMIN_PASSWORD: "Rotated-G-8" });
eq("7) تدوير بالبيئة → 200", r7.status, 200);
var rows7 = await db.$queryRawUnsafe("SELECT password FROM Admin LIMIT 1");
var ok7 = await import("bcryptjs").then(b => b.default.compareSync(squash("Rotated-G-8"), String(rows7[0].password)));
eq("7) التجزئة اتحدثت", ok7, true);

console.log("\n=== النتيجة:", pass, "ناجح /", fail, "فاشل ===");
process.exit(fail > 0 ? 1 : 0);
