export const GRADE_S1 = "أولى بكالوريا";
export const GRADE_S1_LEGACY = "أولى ثانوي";
export const PRIMARY_GRADE_FAMILIES = [
  {
    ar: "رابعة ابتدائي",
    en: "Grade 4",
    emoji: "4️⃣",
    short: "G4",
    bareSafe: true,
    keys: ["رابعة ابتدائي", "رابع ابتدائي", "ربعة ابتدائي", "الرابعة الابتدائي", "الرابع الابتدائي", "رابعة الابتدائي", "grade 4", "g4", "4", "٤", "رابعة", "رابع", "ربعة", "ربع"]
  },
  {
    ar: "خمسة ابتدائي",
    en: "Grade 5",
    emoji: "5️⃣",
    short: "G5",
    bareSafe: true,
    /* «خمسة» و«خمس» بدون ألف كمان — صيغ مصرية شائعة */
    keys: ["خمسة ابتدائي", "خامس ابتدائي", "خمس ابتدائي", "الخامسة الابتدائي", "الخامس الابتدائي", "خمسة الابتدائي", "grade 5", "g5", "5", "٥", "خامسة", "خامس", "خمسة", "خمس"]
  },
  {
    ar: "الصف السادس الابتدائي",
    en: "Grade 6",
    emoji: "6️⃣",
    short: "G6",
    bareSafe: true,
    keys: ["الصف السادس الابتدائي", "السادس الابتدائي", "السادسة الابتدائي", "سادس الابتدائي", "سادسة الابتدائي", "سادس ابتدائي", "سادسة ابتدائي", "grade 6", "g6", "6", "٦", "سادس", "سادسة"]
  },
  {
    ar: "الأول الابتدائي",
    en: "Grade 1",
    emoji: "1️⃣",
    short: "G1",
    bareSafe: false,
    keys: ["الاول الابتدائي", "اولي ابتدائي", "الاولي الابتدائي", "اول ابتدائي", "grade 1 primary", "g1 primary"]
  },
  {
    ar: "الثاني الابتدائي",
    en: "Grade 2",
    emoji: "2️⃣",
    short: "G2",
    bareSafe: false,
    keys: ["الثاني الابتدائي", "ثاني ابتدائي", "الثانية الابتدائي", "ثانية ابتدائي", "grade 2 primary", "g2 primary"]
  },
  {
    ar: "التالتة الابتدائي",
    en: "Grade 3",
    emoji: "3️⃣",
    short: "G3",
    bareSafe: false,
    keys: ["التالتة الابتدائي", "تالتة ابتدائي", "الثالثة الابتدائي", "ثالثة ابتدائي", "تالت ابتدائي", "grade 3 primary", "g3 primary"]
  }
];
function gradeKey(name) {
  var g = String(name || "");
  g = g.replace(/^\s*الصف\s+/u, "");
  g = g.replace(/[\u0623\u0625\u0622\u0671]/g, "ا");
  g = g.replace(/\u0649/g, "ي");
  g = g.replace(/\u0640/g, "");
  g = g.replace(/[\u064B-\u0652]/g, "");
  g = g.replace(/\s+/g, " ").trim().toLowerCase();
  return g;
}
function stripBare(key) {
  return key.replace(/^(ال)?/, "").replace(/\s*(ابتدائي|الابتدائي)$/, "").trim();
}
export function primaryGradeCanonical(name) {
  var key = gradeKey(name);
  if (!key) return null;
  var bare = stripBare(key);
  var hasIbtidai = key.indexOf("ابتدائي") !== -1;
  for (var i = 0; i < PRIMARY_GRADE_FAMILIES.length; i++) {
    var f = PRIMARY_GRADE_FAMILIES[i];
    for (var k = 0; k < f.keys.length; k++) {
      if (key === gradeKey(f.keys[k])) return f;
    }
    if (f.bareSafe || hasIbtidai) {
      for (var k2 = 0; k2 < f.keys.length; k2++) {
        var kk2 = stripBare(gradeKey(f.keys[k2]));
        if (bare && bare === kk2) return f;
      }
    }
  }
  return null;
}
export function normalizeGrade(grade) {
  if (!grade) return "";
  var raw = String(grade).trim();
  if (!raw) return "";
  var primary = primaryGradeCanonical(raw);
  if (primary) return primary.ar;
  var g = raw.replace(/^الصف\s+/i, "");
  g = g.replace(/الاعدادي/gi, "إعدادي");
  g = g.replace(/الإعدادي/gi, "إعدادي");
  g = g.replace(/البكالوريا/gi, "بكالوريا");
  g = g.replace(/بكالوريا/gi, "بكالوريا");
  if (g.includes("أولى") || g.includes("اولى") || g.includes("اولي") || g.includes("الأول")) g = "أولى";
  if (g.includes("تانية") || g.includes("الثاني")) g = "تانية";
  if (g.includes("تالتة") || g.includes("الثالث")) g = "تالتة";
  var fold = String(raw).replace(/[\u0623\u0625\u0622\u0671]/g, "ا").replace(/\u0649/g, "ي");
  if (g === "أولى" && fold.includes("عداد")) g = "أولى إعدادي";
  if (g === "تانية" && fold.includes("عداد")) g = "تانية إعدادي";
  if (g === "تالتة" && fold.includes("عداد")) g = "تالتة إعدادي";
  if (g === "أولى" && (fold.includes("كالور") || fold.includes("ثانوي"))) g = GRADE_S1;
  if (g === "أولى") g = GRADE_S1;
  return g;
}
export function gradeWhere(grade) {
  var vs = gradeVariants(grade);
  if (vs.length === 0) return normalizeGrade(grade);
  if (vs.length === 1) return vs[0];
  return { in: vs };
}
export function gradeVariants(grade) {
  var g = String(grade || "").trim();
  var n = normalizeGrade(g);
  var out = [];
  if (g) out.push(g);
  if (n) out.push(n);
  var fam = primaryGradeCanonical(g) || primaryGradeCanonical(n);
  if (fam) {
    out.push(fam.ar);
    for (var k = 0; k < fam.keys.length; k++) {
      var kk = String(fam.keys[k] || "").trim();
      if (kk) out.push(kk);
      var kb = stripBare(gradeKey(kk));
      if (kb) {
        out.push(kb);
        if (/[\u0600-\u06FF]/.test(kb)) out.push("ال" + kb);
      }
    }
    if (fam.ar.indexOf("الصف ") !== 0) out.push("الصف " + fam.ar);
  }
  if (n === GRADE_S1) {
    out.push(GRADE_S1_LEGACY);
    out.push("أولى");
  }
  if (n === "أولى إعدادي" || n === "تانية إعدادي" || n === "تالتة إعدادي") {
    var prepBase = n.split(" ")[0];
    out.push("ال" + prepBase + " الإعدادي");
    out.push(prepBase + " الاعدادي");
    out.push("الصف " + n);
  }
  var twin = function(v2) {
    return String(v2 || "").replace("ثانوي", "ثانوى").replace("إعدادي", "إعدادى");
  };
  var arr = out.slice();
  for (var i = 0; i < arr.length; i++) {
    var t = twin(arr[i]);
    if (t !== arr[i]) out.push(t);
  }
  var seen = {};
  var res = [];
  for (var j = 0; j < out.length; j++) {
    var v = out[j];
    if (v && !seen[v]) {
      seen[v] = true;
      res.push(v);
    }
  }
  return res;
}
export function displayGrade(grade) {
  var g = String(grade || "").trim();
  if (!g) return "";
  if (g.indexOf("كالوريا") !== -1) return GRADE_S1;
  var fam = primaryGradeCanonical(g);
  if (fam) return fam.ar;
  return g;
}
export function storeGrade(grade) {
  var g = normalizeGrade(String(grade || ""));
  return g || String(grade || "");
}
