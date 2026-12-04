"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { handleRequest } = require("./lib/api");

const root = __dirname;
const dataDir = path.join(root, "data");
const port = Number(process.env.PORT) || 8080;
const files = {
  accounts: path.join(dataDir, "accounts.json"),
  platform: path.join(dataDir, "platform.json")
};

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (error) {
    return null;
  }
}

function writeJson(file, value) {
  fs.mkdirSync(dataDir, { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2));
  fs.renameSync(tmp, file);
}

let chain = Promise.resolve();
function locked(work) {
  const run = chain.then(work, work);
  chain = run.then(function () {}, function () {});
  return run;
}

const store = {
  read: function (key) {
    return locked(function () { return readJson(files[key]); });
  },
  write: function (key, value) {
    return locked(function () { writeJson(files[key], value); });
  }
};

function apiPath(urlPath) {
  const clean = decodeURIComponent(String(urlPath || "").split("?")[0]);
  const at = clean.indexOf("/api/");
  if (at >= 0) return clean.slice(at);
  return clean;
}

function readBody(req) {
  return new Promise(function (resolve, reject) {
    const chunks = [];
    let size = 0;
    req.on("data", function (chunk) {
      size += chunk.length;
      if (size > 2e6) {
        reject(new Error("payload too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", function () {
      if (!chunks.length) return resolve({});
      try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8"))); }
      catch (error) { reject(error); }
    });
    req.on("error", reject);
  });
}

function sendJson(res, status, body) {
  const raw = Buffer.from(JSON.stringify(body), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Content-Length": raw.length
  });
  res.end(raw);
}

const types = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".md": "text/plain; charset=utf-8"
};

function staticFile(urlPath) {
  let rel = decodeURIComponent(String(urlPath || "/").split("?")[0]);
  if (!rel || rel === "/") rel = "/index.html";
  rel = rel.replace(/^\/+/, "");
  if (rel.endsWith("/")) rel += "index.html";
  const full = path.resolve(root, rel);
  const rootFull = path.resolve(root);
  const dataFull = path.resolve(dataDir);
  if (!full.startsWith(rootFull)) return null;
  if (full.startsWith(dataFull)) return null;
  if (full.startsWith(path.resolve(root, "lib"))) return null;
  if (full.startsWith(path.resolve(root, "node_modules"))) return null;
  if (!fs.existsSync(full)) {
    const index = path.join(full, "index.html");
    if (fs.existsSync(index)) return index;
    return null;
  }
  if (fs.statSync(full).isDirectory()) {
    const index = path.join(full, "index.html");
    return fs.existsSync(index) ? index : null;
  }
  return full;
}

const server = http.createServer(async function (req, res) {
  try {
    const urlPath = req.url || "/";
    if (apiPath(urlPath).indexOf("/api/") === 0) {
      const body = req.method === "GET" || req.method === "HEAD" ? {} : await readBody(req);
      const result = await handleRequest({
        method: req.method,
        path: apiPath(urlPath),
        headers: req.headers,
        body: body
      }, store);
      sendJson(res, result.status, result.body);
      return;
    }
    const file = staticFile(urlPath);
    if (!file) {
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Not found");
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const bytes = fs.readFileSync(file);
    res.writeHead(200, {
      "Content-Type": types[ext] || "application/octet-stream",
      "Cache-Control": "no-store",
      "Content-Length": bytes.length
    });
    res.end(bytes);
  } catch (error) {
    sendJson(res, 500, { ok: false, message: "تعذر حفظ البيانات في قاعدة البيانات المركزية. لم يُقبل التغيير." });
  }
});

if (process.argv.indexOf("--selftest") !== -1) {
  const { memoryStore } = require("./lib/api");
  const mem = memoryStore();
  (async function () {
    const login = await handleRequest({ method: "POST", path: "/api/auth/login", headers: {}, body: { username: "mohamed", password: "112233" } }, mem);
    if (!login.body.ok) throw new Error("login failed");
    const saved = await handleRequest({
      method: "PUT",
      path: "/api/data",
      headers: { authorization: "Bearer " + login.body.token },
      body: {
        academy: {
          students: [{ id: "s1", n: "طالب جديد", s: "G1", phone: "0500000000", startDate: "2026-01-01", endDate: "2026-06-01", renewalDate: "2026-06-01", fees: 100, paidAmount: 40, remainingAmount: 60 }],
          teachers: [],
          classes: [],
          zoomLink: "https://zoom.us/j/123"
        }
      }
    }, mem);
    if (!saved.body.ok) throw new Error("save failed");
    const login2 = await handleRequest({ method: "POST", path: "/api/auth/login", headers: {}, body: { username: "teacher", password: "teacher123" } }, mem);
    const seen = await handleRequest({ method: "GET", path: "/api/data", headers: { authorization: "Bearer " + login2.body.token }, body: {} }, mem);
    if (!seen.body.academy.students.some(function (student) { return student.n === "طالب جديد"; })) throw new Error("second client missed the student");
    const wiped = await handleRequest({
      method: "PUT",
      path: "/api/data",
      headers: { authorization: "Bearer " + login2.body.token },
      body: { academy: { students: [], teachers: [], classes: [], zoomLink: "" } }
    }, mem);
    if (wiped.body.ok) throw new Error("teacher was allowed to wipe students");
    const again = await handleRequest({ method: "GET", path: "/api/data", headers: { authorization: "Bearer " + login.body.token }, body: {} }, mem);
    if (!again.body.academy.students.length) throw new Error("student record was lost");
    const first = await handleRequest({
      method: "POST",
      path: "/api/data/session-zoom",
      headers: { authorization: "Bearer " + login.body.token },
      body: { id: "sch-1", zoomLink: "https://zoom.us/j/111" }
    }, mem);
    const second = await handleRequest({
      method: "POST",
      path: "/api/data/session-zoom",
      headers: { authorization: "Bearer " + login.body.token },
      body: { id: "sch-2", zoomLink: "zoom.us/j/222" }
    }, mem);
    if (!first.body.ok || !second.body.ok) throw new Error("admin session zoom failed");
    const teacherZoom = await handleRequest({
      method: "POST",
      path: "/api/data/session-zoom",
      headers: { authorization: "Bearer " + login2.body.token },
      body: { id: "sch-1", zoomLink: "https://zoom.us/j/333" }
    }, mem);
    if (!teacherZoom.body.ok || teacherZoom.body.session.zoomLink !== "https://zoom.us/j/333") throw new Error("teacher session zoom failed");
    const current = await handleRequest({ method: "GET", path: "/api/data", headers: { authorization: "Bearer " + login.body.token }, body: {} }, mem);
    const portal = JSON.parse(JSON.stringify(current.body.portal));
    portal.classes.push({ id: "cls-other", name: "فصل آخر", teacherUsername: "parent" });
    portal.schedule.push({ id: "sch-x", classId: "cls-other", time: "13:00", subject: "العلوم", zoomLink: "https://zoom.us/j/999" });
    const replaced = await handleRequest({
      method: "PUT",
      path: "/api/data",
      headers: { authorization: "Bearer " + login.body.token },
      body: { portal: portal }
    }, mem);
    if (!replaced.body.ok) throw new Error("admin portal replace failed");
    const denied = await handleRequest({
      method: "POST",
      path: "/api/data/session-zoom",
      headers: { authorization: "Bearer " + login2.body.token },
      body: { id: "sch-x", zoomLink: "https://zoom.us/j/000" }
    }, mem);
    if (denied.status !== 403) throw new Error("teacher edited another class");
    const parentLogin = await handleRequest({ method: "POST", path: "/api/auth/login", headers: {}, body: { username: "parent", password: "parent123" } }, mem);
    const parentDenied = await handleRequest({
      method: "POST",
      path: "/api/data/session-zoom",
      headers: { authorization: "Bearer " + parentLogin.body.token },
      body: { id: "sch-2", zoomLink: "https://zoom.us/j/444" }
    }, mem);
    if (parentDenied.status !== 403) throw new Error("parent edited a zoom link");
    const listed = await handleRequest({ method: "GET", path: "/api/data/public", headers: {}, body: {} }, mem);
    const byId = {};
    listed.body.sessions.forEach(function (item) { byId[item.id] = item.zoomLink; });
    if (byId["sch-1"] !== "https://zoom.us/j/333") throw new Error("session one link was overwritten");
    if (byId["sch-2"] !== "https://zoom.us/j/222") throw new Error("session two link changed");
    if (byId["sch-x"] !== "https://zoom.us/j/999") throw new Error("other class link changed");
    const created = await handleRequest({
      method: "POST",
      path: "/api/auth/users",
      headers: { authorization: "Bearer " + login.body.token },
      body: { username: "teacher2", password: "teacher234", role: "المعلم" }
    }, mem);
    if (!created.body.ok) throw new Error("second teacher was not created");
    const assigned = await handleRequest({
      method: "POST",
      path: "/api/data/assign-teacher",
      headers: { authorization: "Bearer " + login.body.token },
      body: { classId: "cls-5b", teacherUsername: "teacher2" }
    }, mem);
    if (!assigned.body.ok) throw new Error("assign teacher failed");
    const moved = assigned.body.portal.schedule.find(function (item) { return item.id === "sch-2"; });
    const kept = assigned.body.portal.schedule.find(function (item) { return item.id === "sch-1"; });
    const room = assigned.body.portal.classes.find(function (item) { return item.id === "cls-5b"; });
    if (!moved || moved.teacherUsername !== "teacher2" || !moved.teacherId) throw new Error("session was not linked to the teacher");
    if (!kept || kept.teacherUsername !== "teacher") throw new Error("other class sessions were reassigned");
    if (!room || room.teacherUsername !== "teacher2" || room.teacherId !== moved.teacherId) throw new Error("class was not linked to the teacher id");
    if (moved.zoomLink !== "https://zoom.us/j/222") throw new Error("assignment changed a zoom link");
    const teacherBlocked = await handleRequest({
      method: "POST",
      path: "/api/data/session-zoom",
      headers: { authorization: "Bearer " + login2.body.token },
      body: { id: "sch-2", zoomLink: "https://zoom.us/j/555" }
    }, mem);
    if (teacherBlocked.status !== 403) throw new Error("unassigned teacher edited the session");
    const teacherAssign = await handleRequest({
      method: "POST",
      path: "/api/data/assign-teacher",
      headers: { authorization: "Bearer " + login2.body.token },
      body: { classId: "cls-3a", teacherUsername: "teacher" }
    }, mem);
    if (teacherAssign.status !== 403) throw new Error("teacher assigned a class");
    const login3 = await handleRequest({ method: "POST", path: "/api/auth/login", headers: {}, body: { username: "teacher2", password: "teacher234" } }, mem);
    const ownedZoom = await handleRequest({
      method: "POST",
      path: "/api/data/session-zoom",
      headers: { authorization: "Bearer " + login3.body.token },
      body: { id: "sch-2", zoomLink: "https://zoom.us/j/777" }
    }, mem);
    if (!ownedZoom.body.ok) throw new Error("assigned teacher could not edit the session");
    const student = await handleRequest({
      method: "POST",
      path: "/api/auth/users",
      headers: { authorization: "Bearer " + login.body.token },
      body: { username: "student1", password: "student123", role: "طالب" }
    }, mem);
    if (!student.body.ok) throw new Error("student account was not created");
    const studentLogin = await handleRequest({ method: "POST", path: "/api/auth/login", headers: {}, body: { username: "student1", password: "student123" } }, mem);
    if (studentLogin.body.user.portalRole !== "student") throw new Error("student role was not kept");
    const studentZoom = await handleRequest({
      method: "POST",
      path: "/api/data/session-zoom",
      headers: { authorization: "Bearer " + studentLogin.body.token },
      body: { id: "sch-1", zoomLink: "https://zoom.us/j/000" }
    }, mem);
    if (studentZoom.status !== 403) throw new Error("student edited a session");
    const adminStill = await handleRequest({ method: "POST", path: "/api/auth/login", headers: {}, body: { username: "mohamed", password: "112233" } }, mem);
    const teacherStill = await handleRequest({ method: "POST", path: "/api/auth/login", headers: {}, body: { username: "teacher", password: "teacher123" } }, mem);
    if (!adminStill.body.ok || adminStill.body.user.portalRole !== "admin") throw new Error("admin credentials changed");
    if (!teacherStill.body.ok || teacherStill.body.user.portalRole !== "teacher") throw new Error("teacher credentials changed");
    console.log("selftest-ok");
  })().catch(function (error) {
    console.error(error);
    process.exit(1);
  });
} else {
  server.listen(port, "0.0.0.0", function () {
    console.log("");
    console.log("Rokn Wajd shared records: data/accounts.json and data/platform.json");
    console.log("Open http://localhost:" + port + "/");
    console.log("Phones on the same network can use this computer's address on port " + port + ".");
    console.log("The live site rokn-wagd.com uses the same API after a Netlify deploy.");
    console.log("");
  });
}
