var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// server.ts
var import_express = __toESM(require("express"), 1);
var import_path = __toESM(require("path"), 1);
var import_vite = require("vite");
var import_playwright = require("playwright");
var import_whatsapp_web = __toESM(require("whatsapp-web.js"), 1);
var import_qrcode = __toESM(require("qrcode"), 1);
var import_qrcode_terminal = __toESM(require("qrcode-terminal"), 1);
var { Client, LocalAuth } = import_whatsapp_web.default;
var app = (0, import_express.default)();
var PORT = 3e3;
app.use(import_express.default.json());
var DEFAULT_AUTO_REPLY = "sono un po occupato adesso, puoi richiamare alle ore 16.00? \u{1F44F} ";
var activeEngine = null;
var engineStartTimeSec = Math.floor(Date.now() / 1e3);
var currentStatus = {
  active: false,
  engine: null,
  state: "STOPPED",
  qrCode: null,
  qrValue: null,
  screenshot: null,
  lastUpdate: (/* @__PURE__ */ new Date()).toISOString(),
  errorMsg: null,
  autoResponderActive: true,
  autoReplyMessage: DEFAULT_AUTO_REPLY,
  autoReplyCount: 0
};
var logs = [];
function logMsg(message, level = "info") {
  const newLog = {
    id: Math.random().toString(36).substring(7),
    timestamp: (/* @__PURE__ */ new Date()).toLocaleTimeString(),
    level,
    message
  };
  logs.push(newLog);
  if (logs.length > 100) {
    logs.shift();
  }
  const prefix = `[WhatsApp Automation - ${level.toUpperCase()}]`;
  if (level === "error") {
    console.error(`\x1B[31m${prefix} ${message}\x1B[0m`);
  } else if (level === "success") {
    console.log(`\x1B[32m${prefix} ${message}\x1B[0m`);
  } else if (level === "warn") {
    console.warn(`\x1B[33m${prefix} ${message}\x1B[0m`);
  } else {
    console.log(`\x1B[34m${prefix} ${message}\x1B[0m`);
  }
}
var pwBrowser = null;
var pwContext = null;
var pwPage = null;
var screenshotInterval = null;
async function runPlaywrightEngine() {
  try {
    engineStartTimeSec = Math.floor(Date.now() / 1e3);
    currentStatus.state = "LAUNCHING";
    currentStatus.engine = "playwright" /* PLAYWRIGHT */;
    currentStatus.active = true;
    currentStatus.errorMsg = null;
    logMsg("Avvio motore Playwright Chromium...", "info");
    pwBrowser = await import_playwright.chromium.launch({
      headless: true,
      // headless works natively inside CI containers
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36"
      ]
    });
    pwContext = await pwBrowser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1
    });
    pwPage = await pwContext.newPage();
    logMsg("Connessione a WhatsApp Web...", "info");
    await pwPage.goto("https://web.whatsapp.com", { waitUntil: "domcontentloaded", timeout: 6e4 });
    logMsg("Pagina WhatsApp Web caricata in Playwright. Alla ricerca del QR Code...", "info");
    currentStatus.state = "SCANNING_QR";
    let qrLoggedToShell = false;
    let screenshotCounter = 0;
    screenshotInterval = setInterval(async () => {
      if (!pwPage || pwPage.isClosed()) return;
      try {
        screenshotCounter++;
        const buffer = await pwPage.screenshot({ type: "jpeg", quality: 50 });
        currentStatus.screenshot = `data:image/jpeg;base64,${buffer.toString("base64")}`;
        currentStatus.lastUpdate = (/* @__PURE__ */ new Date()).toISOString();
        const qrCanvas = await pwPage.$('canvas[aria-label="Scan me!"]');
        if (qrCanvas) {
          if (currentStatus.state !== "SCANNING_QR" && currentStatus.state !== "LAUNCHING") {
            currentStatus.state = "SCANNING_QR";
          }
          const qrValAttr = await pwPage.evaluate(() => {
            const container = document.querySelector("div[data-ref]");
            return container ? container.getAttribute("data-ref") : null;
          });
          if (qrValAttr && qrValAttr !== currentStatus.qrValue) {
            currentStatus.qrValue = qrValAttr;
            const qrDataUrl = await import_qrcode.default.toDataURL(qrValAttr);
            currentStatus.qrCode = qrDataUrl;
            logMsg("Nuovo QR Code rilevato nel browser Playwright!", "info");
            console.log("\n--- AGENT INSTRUCTION: QR CODE DA SHELL (PLAYWRIGHT) ---");
            import_qrcode_terminal.default.generate(qrValAttr, { small: true });
            console.log("------------------------------------------------------\n");
            logMsg("QR Code stampato in console. Scansiona con il tuo telefono!", "success");
          }
        } else {
          const searchBar = await pwPage.$('div[contenteditable="true"]');
          const paneSide = await pwPage.$("#pane-side");
          if (searchBar || paneSide) {
            if (currentStatus.state !== "READY") {
              currentStatus.state = "READY";
              currentStatus.qrCode = null;
              currentStatus.qrValue = null;
              logMsg("Autenticazione riuscita! WhatsApp Web Playwright \xE8 pronto.", "success");
            }
            if (currentStatus.autoResponderActive && screenshotCounter % 2 === 0) {
              try {
                const unreadBadge = await pwPage.$('#pane-side span[aria-label*="unread"], #pane-side span[aria-label*="non lett"], #pane-side span[aria-label*="non letti"], #pane-side [data-icon="unread-count"]');
                if (unreadBadge) {
                  logMsg("\u{1F4E9} Rilevato nuovo messaggio in arrivo non letto su WhatsApp Web Playwright!", "info");
                  await unreadBadge.click();
                  await pwPage.waitForTimeout(1e3);
                  const chatInput = await pwPage.$('div[contenteditable="true"]');
                  if (chatInput) {
                    await chatInput.fill(currentStatus.autoReplyMessage);
                    await pwPage.keyboard.press("Enter");
                    currentStatus.autoReplyCount++;
                    logMsg(`\u{1F916} Auto-Risposta inviata tramite Playwright: "${currentStatus.autoReplyMessage}"`, "success");
                  }
                }
              } catch (autoErr) {
              }
            }
          } else {
            const isClickableRetry = await pwPage.$('button :text("Click to reload")');
            if (isClickableRetry) {
              logMsg("Rilevato pulsante di ricaricamento QR. Ripristino...", "warn");
              await isClickableRetry.click();
            }
          }
        }
      } catch (err) {
      }
    }, 1500);
  } catch (err) {
    let customError = err.message;
    if (err.message.includes("Executable doesn't exist") || err.message.includes("playwright install")) {
      customError = "Playwright non ha trovato l'eseguibile del browser sul tuo computer locale. Per correggerlo, apri la cartella del progetto nel tuo terminale locale (Mac/Windows/Linux) ed esegui:\n\n\u{1F449}  npx playwright install\n\nUna volta completata l'installazione dei browser di Playwright, torna qui e premi nuovamente 'Avvia Motore'.";
    }
    logMsg(`Errore nell'avvio del driver Playwright: ${customError}`, "error");
    currentStatus.state = "ERROR";
    currentStatus.errorMsg = customError;
    await cleanupPlaywright();
  }
}
async function cleanupPlaywright() {
  if (screenshotInterval) {
    clearInterval(screenshotInterval);
    screenshotInterval = null;
  }
  try {
    if (pwPage) {
      await pwPage.close();
      pwPage = null;
    }
    if (pwContext) {
      await pwContext.close();
      pwContext = null;
    }
    if (pwBrowser) {
      await pwBrowser.close();
      pwBrowser = null;
    }
  } catch (e) {
  }
  logMsg("Processo Playwright terminato.", "info");
}
var wwebClient = null;
async function runWhatsAppWebJsEngine() {
  try {
    engineStartTimeSec = Math.floor(Date.now() / 1e3);
    currentStatus.state = "LAUNCHING";
    currentStatus.engine = "whatsapp-web.js" /* WHATSAPP_WEB_JS */;
    currentStatus.active = true;
    currentStatus.errorMsg = null;
    logMsg("Inizializzazione whatsapp-web.js...", "info");
    wwebClient = new Client({
      authStrategy: new LocalAuth({
        clientId: "whatsapp-client-session"
      }),
      puppeteer: {
        headless: true,
        args: [
          "--no-sandbox",
          "--disable-setuid-sandbox",
          "--disable-gpu",
          "--disable-dev-shm-usage",
          "--proxy-server=http://172.105.28.59:8080"
          // ADDED TO NOT FUCK ME CLAUDIO
        ]
      }
    });
    wwebClient.on("qr", async (qr) => {
      currentStatus.state = "SCANNING_QR";
      currentStatus.qrValue = qr;
      const qrDataUrl = await import_qrcode.default.toDataURL(qr);
      currentStatus.qrCode = qrDataUrl;
      logMsg("Nuovo QR Code generato da whatsapp-web.js", "info");
      console.log("\n--- AGENT INSTRUCTION: QR CODE DA SHELL (WHATSAPP-WEB.JS) ---");
      import_qrcode_terminal.default.generate(qr, { small: true });
      console.log("----------------------------------------------------------\n");
      logMsg("QR Code renderizzato in console. Scorrila qui sopra per inquadrarlo dal telefono!", "success");
    });
    wwebClient.on("authenticating", () => {
      currentStatus.state = "LOGGING_IN";
      currentStatus.qrCode = null;
      currentStatus.qrValue = null;
      logMsg("Collegamento a WhatsApp in corso...", "info");
    });
    wwebClient.on("authenticated", () => {
      logMsg("Autenticazione riuscita su WhatsApp!", "success");
    });
    wwebClient.on("auth_failure", (msg) => {
      currentStatus.state = "ERROR";
      currentStatus.errorMsg = msg;
      logMsg(`Errore autenticazione: ${msg}`, "error");
    });
    wwebClient.on("ready", () => {
      currentStatus.state = "READY";
      currentStatus.qrCode = null;
      currentStatus.qrValue = null;
      logMsg("WhatsApp Web Client \xE8 PRONTO a ricevere e inviare messaggi!", "success");
      if (wwebClient.info) {
        currentStatus.clientInfo = {
          pushname: wwebClient.info.pushname,
          platform: wwebClient.info.platform,
          battery: wwebClient.info.battery
        };
      }
    });
    wwebClient.on("message", async (msg) => {
      const msgTimestampSec = msg.timestamp && msg.timestamp > 1e10 ? Math.floor(msg.timestamp / 1e3) : msg.timestamp || Math.floor(Date.now() / 1e3);
      if (msgTimestampSec < engineStartTimeSec) {
        logMsg(`\u{1F47B} [GHOST FILTRATO] Messaggio da [${msg.from}] ricevuto il ${new Date(msgTimestampSec * 1e3).toLocaleString()} (antecedente all'avvio ${new Date(engineStartTimeSec * 1e3).toLocaleString()}). Ignorato per risposta automatica.`, "warn");
        return;
      }
      const from = msg.from || "";
      const body = (msg.body ?? "").toString();
      logMsg(`Messaggio in arrivo da [${from}]: "${body}"`, "info");
      if (currentStatus.autoResponderActive && !msg.fromMe) {
        if (from.includes("@lid") || body.trim().length === 0) {
          logMsg(`\u{1F916} [SKIP AUTO-REPLY] Messaggio tecnico o vuoto da [${from}], nessuna risposta automatica inviata.`, "warn");
          return;
        }
        try {
          await msg.reply(currentStatus.autoReplyMessage);
          currentStatus.autoReplyCount++;
          logMsg(`\u{1F916} Auto-Risposta inviata a [${from}]: "${currentStatus.autoReplyMessage}"`, "success");
        } catch (err) {
          logMsg(`Errore invio auto-risposta: ${err.message}`, "error");
        }
      } else if (body && body.toLowerCase() === "!ping") {
        await msg.reply("pong from automated AI Studio client!");
        logMsg("Inviata risposta automatica pong!", "success");
      }
    });
    wwebClient.on("disconnected", (reason) => {
      logMsg(`Client disconnesso: ${reason}`, "warn");
      stopActiveEngine();
    });
    await wwebClient.initialize();
  } catch (err) {
    logMsg(`Errore nell'avvio di whatsapp-web.js: ${err.message}`, "error");
    currentStatus.state = "ERROR";
    currentStatus.errorMsg = err.message;
    await stopActiveEngine();
  }
}
async function stopActiveEngine() {
  logMsg("Arresto motore in esecuzione...", "warn");
  await cleanupPlaywright();
  if (wwebClient) {
    try {
      await wwebClient.destroy();
    } catch (e) {
    }
    wwebClient = null;
  }
  activeEngine = null;
  currentStatus = {
    active: false,
    engine: null,
    state: "STOPPED",
    qrCode: null,
    qrValue: null,
    screenshot: null,
    lastUpdate: (/* @__PURE__ */ new Date()).toISOString(),
    errorMsg: null,
    autoResponderActive: currentStatus.autoResponderActive,
    autoReplyMessage: currentStatus.autoReplyMessage,
    autoReplyCount: currentStatus.autoReplyCount
  };
  logMsg("Tutti i motori sono stati spenti con successo.", "info");
}
app.get("/api/whatsapp/status", (req, res) => {
  res.json({
    status: currentStatus,
    logs
  });
});
app.post("/api/whatsapp/start", async (req, res) => {
  const { engine } = req.body;
  if (!engine || engine !== "playwright" /* PLAYWRIGHT */ && engine !== "whatsapp-web.js" /* WHATSAPP_WEB_JS */) {
    return res.status(400).json({ error: "Specificare un motore valido: playwright o whatsapp-web.js" });
  }
  if (activeEngine) {
    await stopActiveEngine();
  }
  activeEngine = engine;
  logMsg(`Richiesta attivazione motore: ${engine}`, "info");
  if (engine === "playwright" /* PLAYWRIGHT */) {
    runPlaywrightEngine();
  } else {
    runWhatsAppWebJsEngine();
  }
  res.json({ success: true, message: `Avvio del motore ${engine} in corso...` });
});
app.post("/api/whatsapp/autoresponder", (req, res) => {
  const { active, message } = req.body;
  if (typeof active === "boolean") {
    currentStatus.autoResponderActive = active;
  }
  if (typeof message === "string" && message.trim().length > 0) {
    currentStatus.autoReplyMessage = message;
  }
  logMsg(`Configurazione Auto-Risposta aggiornata: [${currentStatus.autoResponderActive ? "ATTIVO" : "DISATTIVATO"}] - Testo: "${currentStatus.autoReplyMessage}"`, "info");
  res.json({ success: true, status: currentStatus });
});
app.post("/api/whatsapp/stop", async (req, res) => {
  await stopActiveEngine();
  res.json({ success: true, message: "Motore arrestato con successo." });
});
app.post("/api/whatsapp/send", async (req, res) => {
  const { phone, text } = req.body;
  if (!phone || !text) {
    return res.status(400).json({ error: "Campi 'phone' e 'text' incompleti." });
  }
  let formattedPhone = phone.replace(/[^0-9]/g, "");
  if (!formattedPhone.endsWith("@c.us")) {
    formattedPhone = `${formattedPhone}@c.us`;
  }
  logMsg(`Invio messaggio in corso a ${formattedPhone}: "${text}"`, "info");
  if (activeEngine === "whatsapp-web.js" /* WHATSAPP_WEB_JS */ && wwebClient) {
    try {
      const response = await wwebClient.sendMessage(formattedPhone, text);
      logMsg(`Messaggio inviato con successo tramite whatsapp-web.js a ${formattedPhone}`, "success");
      return res.json({ success: true, response });
    } catch (err) {
      logMsg(`Errore di invio tramite whatsapp-web.js: ${err.message}`, "error");
      return res.status(500).json({ error: err.message });
    }
  } else if (activeEngine === "playwright" /* PLAYWRIGHT */ && pwPage) {
    try {
      const directUrl = `https://web.whatsapp.com/send?phone=${phone.replace(/[^0-9]/g, "")}&text=${encodeURIComponent(text)}`;
      logMsg(`Reindirizzamento della sessione Playwright alla chat: ${directUrl}`, "info");
      await pwPage.goto(directUrl, { waitUntil: "domcontentloaded" });
      logMsg("Attesa del caricamento della chat di invio...", "info");
      await pwPage.waitForTimeout(5e3);
      const enterKey = await pwPage.$('span[data-icon="send"]');
      if (enterKey) {
        await enterKey.click();
        logMsg("Pulsante invio cliccato su WhatsApp Web Playwright!", "success");
      } else {
        await pwPage.keyboard.press("Enter");
        logMsg("Premuto 'Invio' come alternativa su WhatsApp Web Playwright", "success");
      }
      return res.json({ success: true, message: "Inviato tramite automazione nativa browser Playwright." });
    } catch (err) {
      logMsg(`Errore di invio tramite Playwright: ${err.message}`, "error");
      return res.status(500).json({ error: err.message });
    }
  } else {
    return res.status(400).json({ error: "Nessun motore attivo pronto all'invio." });
  }
});
app.post("/api/whatsapp/refresh", async (req, res) => {
  if (activeEngine === "playwright" /* PLAYWRIGHT */ && pwPage) {
    try {
      logMsg("Ricaricamento della pagina Playwright...", "warn");
      await pwPage.reload({ waitUntil: "domcontentloaded" });
      return res.json({ success: true, message: "Navigazione ricaricata." });
    } catch (err) {
      return res.status(500).json({ error: err.message });
    }
  }
  res.status(400).json({ error: "Il ricaricamento manuale sfogliando \xE8 disponibile solo per il motore Playwright." });
});
async function startApp() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await (0, import_vite.createServer)({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  } else {
    const distPath = import_path.default.join(process.cwd(), "dist");
    app.use(import_express.default.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(import_path.default.join(distPath, "index.html"));
    });
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`
======================================================`);
    console.log(`WhatsApp controller server running on http://0.0.0.0:${PORT}`);
    console.log(`\xC8 possibile monitorare la sessione in tempo reale tramite UI.`);
    console.log(`======================================================
`);
  });
}
startApp();
//# sourceMappingURL=server.cjs.map
