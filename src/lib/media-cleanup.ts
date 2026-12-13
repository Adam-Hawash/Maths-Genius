import { db } from "@/lib/db";
export function collectMediaIds(texts) {
  var ids = /* @__PURE__ */ new Set();
  var list = texts || [];
  for (var i = 0; i < list.length; i++) {
    var t = list[i];
    if (!t || typeof t !== "string") continue;
    var re = /c[a-z0-9]{14,}/gi;
    var m;
    while (m = re.exec(t)) {
      if (m[0]) ids.add(m[0]);
    }
  }
  return Array.from(ids);
}
export async function deleteMediaByIds(ids) {
  if (!ids || ids.length === 0) return 0;
  var deleted = 0;
  for (var i = 0; i < ids.length; i += 50) {
    var chunk = ids.slice(i, i + 50).filter(function(x) {
      return /^c[a-z0-9]{14,}$/i.test(x);
    });
    if (chunk.length === 0) continue;
    var list = chunk.map(function(x) {
      return "'" + x + "'";
    }).join(",");
    try {
      deleted += await db.$executeRawUnsafe("DELETE FROM Media WHERE id IN (" + list + ")");
    } catch (e) {
      console.error("deleteMediaByIds chunk failed:", e);
    }
  }
  return deleted;
}
export function examHomeworkMediaTexts(rec) {
  if (!rec) return [];
  return [
    rec.content,
    rec.filePath,
    rec.answerKeyPath,
    rec.thumbnail,
    rec.questions,
    rec.models
  ].filter(function(x) {
    return typeof x === "string" && x;
  });
}
