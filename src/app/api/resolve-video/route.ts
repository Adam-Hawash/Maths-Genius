import { NextResponse } from "next/server";
import { streamableId } from "@/lib/intro-video";
var CACHE_TTL = 60 * 60 * 1e3;
var resolveCache = /* @__PURE__ */ new Map();
export async function GET(request) {
  try {
    const { searchParams } = new URL(request.url);
    var raw = String(searchParams.get("url") || "");
    var id = streamableId(raw);
    if (!id) {
      return NextResponse.json({ ok: false, error: "لينك ستريمابل غير صالح" }, { status: 400 });
    }
    var hit = resolveCache.get(id);
    if (hit && Date.now() - hit.at < CACHE_TTL) {
      return NextResponse.json({ ok: true, mp4: hit.mp4, poster: hit.poster });
    }
    var res = await fetch("https://api.streamable.com/videos/" + encodeURIComponent(id), {
      cache: "no-store",
      headers: { "User-Agent": "Mozilla/5.0 (compatible; MathsGeniusPlatform/1.0)" }
    });
    if (!res.ok) {
      return NextResponse.json({ ok: false, error: "فشل جلب الفيديو من ستريمابل" }, { status: 502 });
    }
    var data = null;
    try {
      data = await res.json();
    } catch (e) {
      data = null;
    }
    var mp4 = data && data.files && data.files.mp4 && data.files.mp4.url;
    if (!mp4 || typeof mp4 !== "string") {
      return NextResponse.json(
        { ok: false, error: "الفيديو لسه بيتجهز على ستريمابل أو مش متاح" },
        { status: 404 }
      );
    }
    var poster = data && typeof data.thumbnail_url === "string" ? data.thumbnail_url : "";
    resolveCache.set(id, { mp4, poster, at: Date.now() });
    return NextResponse.json({ ok: true, mp4, poster });
  } catch (error) {
    console.error("resolve-video error:", error);
    return NextResponse.json({ ok: false, error: "فشل الاتصال بستريمابل" }, { status: 502 });
  }
}
