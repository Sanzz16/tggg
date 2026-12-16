require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const multer = require("multer");
const AdmZip = require("adm-zip");
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const crypto = require("crypto");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const ROOT = __dirname;
const DATA = path.join(ROOT, "data");
const PROJECTS = path.join(DATA, "projects");
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
let sessionToken = null;
let runtimeWokwiToken = process.env.WOKWI_CLI_TOKEN || "";
const running = new Map();

fs.mkdirSync(PROJECTS, { recursive: true });
app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(ROOT, "public")));

function safeName(name) {
  return String(name || "project").normalize("NFKD").replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "project";
}
function projectDir(id) {
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) throw new Error("ID project tidak valid.");
  const dir = path.resolve(PROJECTS, id);
  if (!dir.startsWith(path.resolve(PROJECTS) + path.sep)) throw new Error("Path tidak valid.");
  return dir;
}
function auth(req, res, next) {
  const configured = process.env.DASHBOARD_PASSWORD;
  if (!configured) return res.status(503).json({ error: "Atur DASHBOARD_PASSWORD di .env terlebih dahulu." });
  if (req.path === "/api/login") return next();
  if (!sessionToken || req.headers.authorization !== `Bearer ${sessionToken}`) return res.status(401).json({ error: "Silakan login kembali." });
  next();
}
app.post("/api/login", (req, res) => {
  if (!process.env.DASHBOARD_PASSWORD) return res.status(503).json({ error: "Atur DASHBOARD_PASSWORD di .env." });
  if (req.body.password !== process.env.DASHBOARD_PASSWORD) return res.status(401).json({ error: "Password dashboard salah." });
  sessionToken = crypto.randomBytes(32).toString("hex");
  res.json({ token: sessionToken });
});
app.use("/api", auth);

app.get("/api/status", (req, res) => res.json({
  authenticated: true,
  tokenConfigured: Boolean(runtimeWokwiToken),
  cli: process.env.WOKWI_CLI_BIN || "wokwi-cli",
  projectCount: fs.readdirSync(PROJECTS, { withFileTypes: true }).filter(x => x.isDirectory()).length
}));
app.post("/api/wokwi-token", (req, res) => {
  const token = String(req.body.token || "").trim();
  if (!/^wok_[A-Za-z0-9_-]{40}$/.test(token)) return res.status(400).json({ error: "Format token tidak sesuai. Periksa token Wokwi CI kamu." });
  runtimeWokwiToken = token;
  res.json({ ok: true });
});
app.post("/api/upload", upload.single("project"), (req, res) => {
  try {
    if (!req.file || !req.file.originalname.toLowerCase().endsWith(".zip")) return res.status(400).json({ error: "Pilih file ZIP project." });
    const zip = new AdmZip(req.file.buffer);
    const entries = zip.getEntries();
    if (entries.length > 500) return res.status(400).json({ error: "ZIP berisi terlalu banyak file (maksimal 500)." });
    let total = 0;
    for (const entry of entries) {
      const name = entry.entryName.replace(/\\/g, "/");
      if (name.startsWith("/") || name.split("/").includes("..")) return res.status(400).json({ error: "ZIP berisi path yang tidak aman." });
      total += entry.header.size || 0;
      if (total > 50 * 1024 * 1024) return res.status(400).json({ error: "Ukuran hasil ekstrak terlalu besar (maksimal 50 MB)." });
    }
    const id = `${safeName(path.basename(req.file.originalname, ".zip"))}-${crypto.randomBytes(3).toString("hex")}`;
    const dest = projectDir(id);
    fs.mkdirSync(dest, { recursive: true });
    zip.extractAllTo(dest, true);
    res.json({ ok: true, id, name: path.basename(req.file.originalname, ".zip") });
  } catch (e) { res.status(400).json({ error: e.message || "ZIP tidak bisa dibaca." }); }
});
app.get("/api/projects", (req, res) => {
  const items = fs.readdirSync(PROJECTS, { withFileTypes: true }).filter(x => x.isDirectory()).map(x => {
    const dir = path.join(PROJECTS, x.name);
    const all = walk(dir, dir);
    return { id: x.name, name: x.name.replace(/-[a-f0-9]{6}$/, "").replace(/-/g, " "), files: all.length, hasDiagram: all.includes("diagram.json"), hasSketch: all.some(f => f.endsWith(".ino")), hasConfig: all.includes("wokwi.toml") };
  }).sort((a,b) => a.name.localeCompare(b.name));
  res.json(items);
});
function walk(dir, root) {
  let out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out = out.concat(walk(full, root));
    else out.push(path.relative(root, full).replace(/\\/g, "/"));
  }
  return out;
}
function safeFile(dir, rel) {
  const clean = String(rel || "").replace(/\\/g, "/");
  if (!clean || clean.startsWith("/") || clean.split("/").includes("..")) throw new Error("Path file tidak valid.");
  const full = path.resolve(dir, clean);
  if (!full.startsWith(path.resolve(dir) + path.sep)) throw new Error("Path file tidak valid.");
  return full;
}
app.get("/api/projects/:id/files", (req, res) => {
  try { const dir = projectDir(req.params.id); if (!fs.existsSync(dir)) return res.status(404).json({error:"Project tidak ditemukan."}); res.json(walk(dir, dir)); }
  catch(e) { res.status(400).json({error:e.message}); }
});
app.get("/api/projects/:id/file", (req, res) => {
  try {
    const dir = projectDir(req.params.id), file = safeFile(dir, req.query.path);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.status(404).json({error:"File tidak ditemukan."});
    if (fs.statSync(file).size > 1024 * 1024) return res.status(413).json({error:"File terlalu besar untuk editor."});
    res.json({ path: req.query.path, content: fs.readFileSync(file, "utf8") });
  } catch(e) { res.status(400).json({error:e.message}); }
});
app.put("/api/projects/:id/file", (req, res) => {
  try {
    const dir = projectDir(req.params.id), file = safeFile(dir, req.body.path);
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return res.status(404).json({error:"File tidak ditemukan."});
    if (Buffer.byteLength(String(req.body.content || "")) > 1024 * 1024) return res.status(413).json({error:"File melebihi 1 MB."});
    fs.writeFileSync(file, String(req.body.content || ""), "utf8");
    res.json({ok:true});
  } catch(e) { res.status(400).json({error:e.message}); }
});
app.get("/api/projects/:id/export", (req, res) => {
  try {
    const dir = projectDir(req.params.id), zip = new AdmZip();
    if (!fs.existsSync(dir)) return res.status(404).json({error:"Project tidak ditemukan."});
    zip.addLocalFolder(dir);
    res.setHeader("Content-Type", "application/zip");
    res.setHeader("Content-Disposition", `attachment; filename="${req.params.id}.zip"`);
    res.send(zip.toBuffer());
  } catch(e) { res.status(400).json({error:e.message}); }
});
app.delete("/api/projects/:id", (req, res) => {
  try {
    const dir = projectDir(req.params.id);
    if (running.has(req.params.id)) return res.status(409).json({error:"Hentikan simulasi sebelum menghapus project."});
    fs.rmSync(dir, { recursive: true, force: true });
    res.json({ok:true});
  } catch(e) { res.status(400).json({error:e.message}); }
});
app.post("/api/projects/:id/simulate", (req, res) => {
  try {
    if (!runtimeWokwiToken) return res.status(400).json({error:"Masukkan Wokwi CI token terlebih dahulu."});
    const dir = projectDir(req.params.id);
    if (!fs.existsSync(dir)) return res.status(404).json({error:"Project tidak ditemukan."});
    if (running.has(req.params.id)) return res.status(409).json({error:"Simulasi project ini sedang berjalan."});
    if (!fs.existsSync(path.join(dir, "wokwi.toml"))) return res.status(400).json({error:"wokwi.toml belum ada. Tambahkan konfigurasi Wokwi dan firmware hasil compile terlebih dahulu."});
    if (!fs.existsSync(path.join(dir, "diagram.json"))) return res.status(400).json({error:"diagram.json belum ada."});
    const child = spawn(process.env.WOKWI_CLI_BIN || "wokwi-cli", [dir, "--timeout", "30000"], {
      env: { ...process.env, WOKWI_CLI_TOKEN: runtimeWokwiToken }, shell: false
    });
    const job = { id: crypto.randomBytes(5).toString("hex"), output: "", status: "running", startedAt: Date.now(), child };
    running.set(req.params.id, job);
    const append = chunk => { job.output = (job.output + chunk.toString()).slice(-20000); };
    child.stdout.on("data", append); child.stderr.on("data", append);
    child.on("error", e => { append(`\n${e.message}\nPastikan Wokwi CLI sudah terpasang dan tersedia di PATH.`); job.status = "error"; });
    child.on("close", code => { job.status = code === 0 ? "success" : "finished"; job.exitCode = code; job.endedAt = Date.now(); });
    res.json({ok:true, jobId:job.id});
  } catch(e) { res.status(400).json({error:e.message}); }
});
app.get("/api/projects/:id/simulation", (req, res) => {
  const job = running.get(req.params.id);
  if (!job) return res.json({status:"idle", output:"Belum ada simulasi pada sesi ini."});
  res.json({jobId:job.id,status:job.status,output:job.output,exitCode:job.exitCode});
});
app.post("/api/projects/:id/simulation/stop", (req, res) => {
  const job = running.get(req.params.id);
  if (!job || job.status !== "running") return res.status(400).json({error:"Tidak ada simulasi yang sedang berjalan."});
  job.child.kill("SIGTERM"); job.status = "stopped"; res.json({ok:true});
});
app.listen(PORT, "0.0.0.0", () => console.log(`Wokwi Glass Manager: http://localhost:${PORT}`));
