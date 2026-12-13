"use client";
var sessions = {};
var finalHandlers = { homework: null, exam: null };
var finalFired = {};
var USES_KEY = "mg_assist_uses_v1";
function loadUses() {
  try {
    var raw = typeof sessionStorage !== "undefined" ? sessionStorage.getItem(USES_KEY) : null;
    var parsed = raw ? JSON.parse(raw) : null;
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (e) {
    return {};
  }
}
function saveUses(u) {
  try {
    sessionStorage.setItem(USES_KEY, JSON.stringify(u));
  } catch (e) {
  }
}
export function penaltyFor(uses) {
  var n = Math.max(0, Math.min(Number(uses) || 0, 10));
  if (n < 2) return 0;
  return Math.min((n - 1) * 5, 10);
}
export function beginSession(kind, refId, label) {
  if (!refId) return;
  sessions[refId] = { kind, refId, label: label || (kind === "exam" ? "الامتحان" : "الواجب") };
}
export function endSession(refId) {
  if (refId && sessions[refId]) delete sessions[refId];
}
export function getActiveSession() {
  var ids = Object.keys(sessions);
  if (ids.length === 0) return null;
  return sessions[ids[ids.length - 1]] || null;
}
export function setFinalHandler(kind, fn) {
  finalHandlers[kind] = fn;
}
export function fireFinal() {
  var s = getActiveSession();
  if (!s) return;
  var fn = finalHandlers[s.kind];
  if (!fn) return;
  if (finalFired[s.refId]) return;
  finalFired[s.refId] = true;
  try {
    fn(s);
  } catch (e) {
  }
}
export function usesFor(refId) {
  if (!refId) return 0;
  var u = loadUses();
  return Math.max(0, Number(u[refId] || 0));
}
export function clearUses(refId) {
  if (!refId) return;
  var u = loadUses();
  delete u[refId];
  saveUses(u);
  try {
    delete finalFired[refId];
  } catch (e) {
  }
}
export function registerUse() {
  var s = getActiveSession();
  if (!s) return null;
  var u = loadUses();
  u[s.refId] = Math.max(0, Number(u[s.refId] || 0)) + 1;
  saveUses(u);
  var uses = Number(u[s.refId]);
  var final = uses >= 3 && !finalFired[s.refId];
  return {
    uses,
    penalty: penaltyFor(uses),
    kind: s.kind,
    refId: s.refId,
    label: s.label,
    final
  };
}
