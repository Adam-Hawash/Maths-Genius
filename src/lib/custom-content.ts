export function emptyCustomItem() {
  return { titleAr: "", titleEn: "", descAr: "", descEn: "" };
}
export function parseCustomContent(raw) {
  var out = [];
  try {
    var parsed = typeof raw === "string" && raw.trim() !== "" ? JSON.parse(raw) : Array.isArray(raw) ? raw : null;
    if (!Array.isArray(parsed)) return out;
    for (var i = 0; i < parsed.length; i++) {
      var it = parsed[i];
      if (!it || typeof it !== "object" || Array.isArray(it)) continue;
      out.push({
        titleAr: typeof it.titleAr === "string" ? it.titleAr : "",
        titleEn: typeof it.titleEn === "string" ? it.titleEn : "",
        descAr: typeof it.descAr === "string" ? it.descAr : "",
        descEn: typeof it.descEn === "string" ? it.descEn : ""
      });
    }
  } catch (e) {
  }
  return out;
}
