export function youtubeId(url) {
  let u = String(url || "").trim();
  if (!u) return "";
  let m = u.match(/(?:youtube\.com\/watch\?(?:.*&)?v=)([\w-]{6,20})/) || u.match(/(?:youtu\.be\/)([\w-]{6,20})/) || u.match(/(?:youtube\.com\/(?:embed|shorts|v|live)\/)([\w-]{6,20})/);
  return m ? m[1] : "";
}
export function toEmbedUrl(url) {
  let u = String(url || "").trim();
  if (!u) return "";
  let yt = youtubeId(u);
  if (yt) return "https://www.youtube.com/embed/" + yt + "?rel=0";
  let gd = u.match(/drive\.google\.com\/file\/d\/([\w-]+)/);
  if (gd) return "https://drive.google.com/file/d/" + gd[1] + "/preview";
  let gdOpen = u.match(/drive\.google\.com\/open\?id=([\w-]+)/);
  if (gdOpen) return "https://drive.google.com/file/d/" + gdOpen[1] + "/preview";
  let vm = u.match(/vimeo\.com\/(?:video\/)?(\d{5,12})/);
  if (vm) return "https://player.vimeo.com/video/" + vm[1];
  return u;
}
export function isPlatformFile(url) {
  let u = String(url || "");
  return u.indexOf("/api/files/") === 0;
}
