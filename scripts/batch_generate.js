const fs = require("fs");
const http = require("http");
const path = require("path");
const { spawn } = require("child_process");

const rootDir = path.resolve(__dirname, "..");
const libraryPath = path.join(rootDir, "layouts", "layout-library.json");
const defaultOut = path.join(rootDir, "output", "samples");

function parseArgs(argv) {
  const args = { count: 30, out: defaultOut, seed: Date.now() };
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--count" || arg === "-n") args.count = Number(argv[++i] || args.count);
    else if (arg === "--out" || arg === "-o") args.out = path.resolve(argv[++i] || args.out);
    else if (arg === "--seed") args.seed = Number(argv[++i] || args.seed);
    else if (arg === "--chrome") args.chrome = argv[++i];
  }
  args.count = Number.isFinite(args.count) && args.count > 0 ? Math.floor(args.count) : 30;
  return args;
}

function mulberry32(seed) {
  return function random() {
    let t = seed += 0x6d2b79f5;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(random, values) {
  return values[Math.floor(random() * values.length)];
}

function int(random, min, max) {
  return Math.round(min + random() * (max - min));
}

function money(random) {
  return String(int(random, 850, 9800)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function fillTemplate(text, context) {
  return String(text).replace(/\{\{(\w+)\}\}/g, (_, key) => context[key] ?? "");
}

function normalizeLocale(locale) {
  if (locale === "en" || locale === "en-US" || locale === "english") return "en";
  if (locale === "zh-TW" || locale === "zh-Hant" || locale === "tw") return "zh-TW";
  return "zh-CN";
}

function findChrome(explicit) {
  const candidates = [
    explicit,
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe"
  ].filter(Boolean);
  const found = candidates.find(file => fs.existsSync(file));
  if (!found) throw new Error("未找到 Chrome 或 Edge，可用 --chrome 指定浏览器路径。");
  return found;
}

function mimeFor(file) {
  const ext = path.extname(file).toLowerCase();
  if (ext === ".html") return "text/html; charset=utf-8";
  if (ext === ".js") return "text/javascript; charset=utf-8";
  if (ext === ".css") return "text/css; charset=utf-8";
  if (ext === ".json") return "application/json; charset=utf-8";
  if (ext === ".png") return "image/png";
  if (ext === ".ttf") return "font/ttf";
  return "application/octet-stream";
}

function startServer() {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://127.0.0.1");
    let filePath = path.normalize(path.join(rootDir, decodeURIComponent(url.pathname)));
    if (!filePath.startsWith(rootDir)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }
    if (fs.statSync(rootDir).isDirectory() && url.pathname === "/") filePath = path.join(rootDir, "index.html");
    fs.readFile(filePath, (error, data) => {
      if (error) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      res.writeHead(200, { "Content-Type": mimeFor(filePath), "Cache-Control": "no-store" });
      res.end(data);
    });
  });
  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => resolve(server));
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForJson(url, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const response = await fetch(url);
      if (response.ok) return await response.json();
    } catch {
      await sleep(120);
    }
  }
  throw new Error(`等待 Chrome DevTools 超时：${url}`);
}

async function openCdp(wsUrl) {
  const socket = new WebSocket(wsUrl);
  const pending = new Map();
  let id = 0;
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message || JSON.stringify(message.error)));
    else resolve(message.result);
  });
  return {
    call(method, params = {}) {
      const messageId = ++id;
      socket.send(JSON.stringify({ id: messageId, method, params }));
      return new Promise((resolve, reject) => pending.set(messageId, { resolve, reject }));
    },
    close() {
      socket.close();
    }
  };
}

async function captureWithChrome(chrome, url, outputPath, profileDir) {
  const port = 30000 + Math.floor(Math.random() * 20000);
  fs.mkdirSync(profileDir, { recursive: true });
  const chromeArgs = [
    "--headless=new",
    "--disable-gpu",
    "--disable-extensions",
    "--disable-background-networking",
    "--disable-sync",
    "--disable-dev-shm-usage",
    "--hide-scrollbars",
    "--no-first-run",
    "--no-default-browser-check",
    `--user-data-dir=${profileDir}`,
    `--remote-debugging-port=${port}`,
    "--force-device-scale-factor=1",
    "--window-size=794,1123",
    "about:blank"
  ];
  const child = spawn(chrome, chromeArgs, { stdio: "ignore" });
  let cdp;
  try {
    const targets = await waitForJson(`http://127.0.0.1:${port}/json/list`, 12000);
    const pageTarget = targets.find(target => target.type === "page") || targets[0];
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error("未找到可调试页面。");
    cdp = await openCdp(pageTarget.webSocketDebuggerUrl);
    await cdp.call("Page.enable");
    await cdp.call("Runtime.enable");
    await cdp.call("Emulation.setDeviceMetricsOverride", {
      width: 794,
      height: 1123,
      deviceScaleFactor: 1,
      mobile: false
    });
    await cdp.call("Page.navigate", { url });

    const started = Date.now();
    while (Date.now() - started < 15000) {
      const ready = await cdp.call("Runtime.evaluate", {
        expression: "document.readyState === 'complete' && window.__batchReady === true",
        returnByValue: true
      });
      if (ready.result.value === true) break;
      await sleep(160);
    }
    await sleep(250);
    const screenshot = await cdp.call("Page.captureScreenshot", {
      format: "png",
      fromSurface: true,
      captureBeyondViewport: false,
      clip: { x: 0, y: 0, width: 794, height: 1123, scale: 1 }
    });
    fs.writeFileSync(outputPath, Buffer.from(screenshot.data, "base64"));
  } finally {
    if (cdp) cdp.close();
    child.kill("SIGKILL");
    await sleep(100);
  }
}

function buildConfig(random, library, index) {
  const template = pick(random, library.templates);
  const locale = normalizeLocale(template.locale);
  const names = locale === "en" ? library.englishNames : locale === "zh-TW" ? library.traditionalNames : library.names;
  const departments = locale === "en" ? library.englishDepartments : locale === "zh-TW" ? library.traditionalDepartments : library.departments;
  const stampTypes = locale === "en" ? library.englishStampTypes : locale === "zh-TW" ? library.traditionalStampTypes : library.stampTypes;
  const fallbackFonts = locale === "en" ? library.latinFonts : locale === "zh-TW" ? library.traditionalFonts : library.simplifiedFonts;
  const fontPool = template.fonts || fallbackFonts || library.cjkFonts || library.fonts;
  const name = pick(random, names);
  const approver = pick(random, names.filter(item => item !== name));
  const department = pick(random, departments);
  const stampType = pick(random, stampTypes);
  const context = { name, approver, department, stampType, amount: money(random) };
  const fontSizeBase = template.docType === "exam" ? [23, 28] : template.docType === "approval" ? [27, 34] : [24, 36];
  const lineBase = template.docType === "exam" ? [145, 175] : template.docType === "approval" ? [150, 178] : [145, 205];
  return {
    id: `${String(index + 1).padStart(4, "0")}_${template.id}`,
    templateId: template.id,
    locale,
    docType: template.docType,
    paperSize: "a4",
    paperStyle: template.paperStyle || pick(random, library.paperStyles),
    fontFamily: pick(random, fontPool),
    title: fillTemplate(template.title, context),
    date: fillTemplate(template.date, context),
    name: fillTemplate(template.name, context),
    body: fillTemplate(template.body, context),
    fontSize: int(random, fontSizeBase[0], fontSizeBase[1]),
    lineHeight: int(random, lineBase[0], lineBase[1]),
    slant: Number((-2.2 + random() * 4.4).toFixed(1)),
    jitter: Number((0.06 + random() * 0.3).toFixed(2)),
    variation: int(random, 70, 165),
    noise: int(random, 16, 58),
    ink: pick(random, library.inkColors),
    paperTone: pick(random, library.paperTones)
  };
}

async function main() {
  const args = parseArgs(process.argv);
  const random = mulberry32(args.seed >>> 0);
  const library = JSON.parse(fs.readFileSync(libraryPath, "utf8"));
  const chrome = findChrome(args.chrome);
  fs.mkdirSync(args.out, { recursive: true });
  const configDir = path.join(args.out, "configs");
  fs.mkdirSync(configDir, { recursive: true });
  const metadataPath = path.join(args.out, "metadata.jsonl");
  fs.writeFileSync(metadataPath, "", "utf8");

  const server = await startServer();
  const port = server.address().port;
  console.log(`Server: http://127.0.0.1:${port}/index.html`);
  console.log(`Output: ${args.out}`);
  console.log(`Count: ${args.count}`);

  try {
    for (let i = 0; i < args.count; i++) {
      const config = buildConfig(random, library, i);
      const filename = `${config.id}.png`;
      const outputPath = path.join(args.out, filename);
      const configPath = path.join(configDir, `${config.id}.json`);
      const profileDir = path.join(args.out, ".chrome-profile", config.id);
      fs.writeFileSync(configPath, JSON.stringify(config, null, 2), "utf8");

      const url = `http://127.0.0.1:${port}/index.html?config=${encodeURIComponent(JSON.stringify(config))}`;
      await captureWithChrome(chrome, url, outputPath, profileDir);
      if (!fs.existsSync(outputPath)) throw new Error(`生成失败 ${config.id}`);
      fs.appendFileSync(metadataPath, JSON.stringify({ file: filename, config: path.relative(args.out, configPath), ...config }) + "\n", "utf8");
      console.log(`[${String(i + 1).padStart(3, "0")}/${args.count}] ${filename}`);
    }
  } finally {
    server.close();
  }
  console.log("Done.");
}

main().catch(error => {
  console.error(error.message || error);
  process.exit(1);
});
