const CHUNK_SIZE = 3 * 1024 * 1024;
const PARALLEL_UPLOADS = 3;
const UPLOAD_TIMEOUT = 3e5;
const MAX_FILE_MB = 120;
function uploadWithTimeout(url, options) {
  return Promise.race([
    fetch(url, options),
    new Promise(
      (_, reject) => setTimeout(() => reject(new Error("انتهت مهلة الرفع - حاول ملف أصغر")), UPLOAD_TIMEOUT)
    )
  ]);
}
async function uploadChunkWithRetry(url, options, attempts = 2) {
  var lastErr = null;
  for (var i = 0; i < attempts; i++) {
    try {
      var res = await uploadWithTimeout(url, options);
      if (res.status >= 500 && i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 900));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 900));
    }
  }
  throw lastErr || new Error("فشل الرفع");
}
function verifySize(data, expected) {
  if (data && typeof data.size === "number" && data.size !== expected) {
    throw new Error("SIZE_MISMATCH:" + data.size + "/" + expected);
  }
}
function buildChunkForm(file, uploadId, index, total, category) {
  var start = index * CHUNK_SIZE;
  var end = Math.min(start + CHUNK_SIZE, file.size);
  var chunk = file.slice(start, end);
  var fd = new FormData();
  fd.append("file", chunk, file.name);
  fd.append("uploadId", uploadId);
  fd.append("chunkIndex", String(index));
  fd.append("totalChunks", String(total));
  fd.append("fileName", file.name);
  fd.append("category", category);
  return fd;
}
async function readJsonSafe(res) {
  try {
    return await res.json();
  } catch (e) {
    throw new Error("السيرفر رد برد غير متوقع (كود " + res.status + ") — جرب تاني");
  }
}
async function uploadOnce(file, category, onProgress, statusMsg) {
  const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
  const uploadId = crypto.randomUUID();
  var doneResult = null;
  var completed = 0;
  var markDone = function(data) {
    if (data && data.done && data.filePath && !doneResult) {
      doneResult = {
        filePath: data.filePath,
        fileType: data.fileType || file.type || "application/octet-stream",
        filename: data.filename || file.name,
        size: typeof data.size === "number" ? data.size : file.size,
        done: true
      };
    }
  };
  if (totalChunks <= 1) {
    if (statusMsg) statusMsg("جاري الرفع...");
    var res0 = await uploadChunkWithRetry("/api/upload/chunk", { method: "POST", body: buildChunkForm(file, uploadId, 0, 1, category) });
    var data0 = await readJsonSafe(res0);
    if (!res0.ok) throw new Error(data0.error || "فشل الرفع");
    markDone(data0);
    if (!doneResult) await finalizeUpload(uploadId, file, category, markDone);
    if (!doneResult) throw new Error("فشل الرفع - الملف ما اتخزنش");
    verifySize(doneResult, file.size);
    if (onProgress) onProgress(100);
    if (statusMsg) statusMsg("تم الرفع بنجاح!");
    return doneResult;
  }
  var nextIndex = 0;
  var worker = async function() {
    for (; ; ) {
      var i = nextIndex;
      nextIndex++;
      if (i >= totalChunks || doneResult) return;
      var fd = buildChunkForm(file, uploadId, i, totalChunks, category);
      var res = await uploadChunkWithRetry("/api/upload/chunk", { method: "POST", body: fd });
      var data = await readJsonSafe(res);
      if (!res.ok) throw new Error(data.error || "خطأ في رفع الجزء " + (i + 1));
      markDone(data);
      completed++;
      if (onProgress) onProgress(Math.min(95, Math.round(completed / totalChunks * 95)));
      if (statusMsg) statusMsg("جاري رفع أجزاء الملف... " + completed + " من " + totalChunks);
    }
  };
  var workers = [];
  for (var w = 0; w < Math.min(PARALLEL_UPLOADS, totalChunks); w++) workers.push(worker());
  await Promise.all(workers);
  if (!doneResult) await finalizeUpload(uploadId, file, category, markDone);
  if (!doneResult) throw new Error("فشل الرفع - لم يتم استلام كل الأجزاء");
  verifySize(doneResult, file.size);
  if (onProgress) onProgress(100);
  if (statusMsg) statusMsg("تم الرفع بنجاح!");
  return doneResult;
}
async function finalizeUpload(uploadId, file, category, markDone) {
  try {
    var resF = await uploadWithTimeout("/api/upload/chunk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ finalize: true, uploadId, fileName: file.name, category })
    });
    var dataF = await readJsonSafe(resF);
    if (resF.ok) markDone(dataF);
  } catch (e) {
  }
}
export async function chunkedUpload(file, category, onProgress, statusMsg) {
  var sizeMb = file.size / 1024 / 1024;
  if (sizeMb > MAX_FILE_MB) {
    throw new Error("الملف أكبر من " + MAX_FILE_MB + " ميجا — استخدم وضع «لينك خارجي» للكتب الأكبر");
  }
  try {
    return await uploadOnce(file, category, onProgress, statusMsg);
  } catch (err) {
    const msg = String(err && err.message ? err.message : "");
    if (msg.indexOf("SIZE_MISMATCH") === 0) {
      if (statusMsg) statusMsg("بنرجّع الرفع من الأول عشان الملف يوصل كاملة...");
      const retry = await uploadOnce(file, category, onProgress, statusMsg);
      verifySize(retry, file.size);
      return retry;
    }
    throw err;
  }
}
