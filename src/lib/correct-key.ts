export function normalizeCorrectKey(q, opts) {
  var correctIdx = -1;
  if (!q) return correctIdx;
  var options = Array.isArray(opts) ? opts : [];
  if (typeof q.correct === "number") correctIdx = q.correct;
  else if (typeof q.correct === "string") {
    var cTrim = q.correct.trim();
    if (/^[0-9]+$/.test(cTrim)) {
      var n = parseInt(cTrim, 10);
      if (n >= 0 && n < options.length) correctIdx = n;
      else if (options.length > 0) {
        var tn = options.indexOf(q.correct);
        if (tn >= 0) correctIdx = tn;
      }
    } else if (/^[A-Za-z]$/.test(cTrim)) correctIdx = cTrim.toUpperCase().charCodeAt(0) - 65;
    else if (options.length > 0) {
      var t = options.indexOf(q.correct);
      if (t >= 0) correctIdx = t;
    }
  }
  return correctIdx;
}
