import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { chromium, Browser, BrowserContext, Page } from "playwright";
import pkg from "whatsapp-web.js";
const { Client, LocalAuth } = pkg;
import qrcode from "qrcode";
import qrcodeTerminal from "qrcode-terminal";
import { EngineType, SessionStatus, SessionLog } from "./src/types";

const app = express();
const PORT = 3000;

app.use(express.json());

const DEFAULT_AUTO_REPLY = "sono un po occupato adesso, puoi richiamare alle ore 16.00? 👏 ";

// Global controller states
let activeEngine: EngineType | null = null;
let engineStartTimeSec: number = Math.floor(Date.now() / 1000);

let currentStatus: SessionStatus = {
  active: false,
  engine: null,
  state: "STOPPED",
  qrCode: null,
  qrValue: null,
  screenshot: null,
  lastUpdate: new Date().toISOString(),
  errorMsg: null,
  autoResponderActive: true,
  autoReplyMessage: DEFAULT_AUTO_REPLY,
  autoReplyCount: 0,
};

let logs: SessionLog[] = [];

// Helper to add logs and trigger automatic stdout reporting
function logMsg(message: string, level: "info" | "warn" | "error" | "success" = "info") {
  const newLog: SessionLog = {
    id: Math.random().toString(36).substring(7),
    timestamp: new Date().toLocaleTimeString(),
    level,
    message,
  };
  logs.push(newLog);
  if (logs.length > 100) {
    logs.shift();
  }
  
  // Color code terminal stdout logs
  const prefix = `[WhatsApp Automation - ${level.toUpperCase()}]`;
  if (level === "error") {
    console.error(`\x1b[31m${prefix} ${message}\x1b[0m`);
  } else if (level === "success") {
    console.log(`\x1b[32m${prefix} ${message}\x1b[0m`);
  } else if (level === "warn") {
    console.warn(`\x1b[33m${prefix} ${message}\x1b[0m`);
  } else {
    console.log(`\x1b[34m${prefix} ${message}\x1b[0m`);
  }
}

// --------------------------------------------------------------------
// PLAYWRIGHT ENGINE (Direct automation and live screenshot stream)
// --------------------------------------------------------------------
let pwBrowser: Browser | null = null;
let pwContext: BrowserContext | null = null;
let pwPage: Page | null = null;
let screenshotInterval: NodeJS.Timeout | null = null;

async function runPlaywrightEngine() {
  try {
    engineStartTimeSec = Math.floor(Date.now() / 1000);
    currentStatus.state = "LAUNCHING";
    currentStatus.engine = EngineType.PLAYWRIGHT;
    currentStatus.active = true;
    currentStatus.errorMsg = null;
    logMsg("Avvio motore Playwright Chromium...", "info");

    pwBrowser = await chromium.launch({
      headless: true, // headless works natively inside CI containers
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      ]
    });

    pwContext = await pwBrowser.newContext({
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 1,
    });

    pwPage = await pwContext.newPage();
    logMsg("Connessione a WhatsApp Web...", "info");
    
    await pwPage.goto("https://web.whatsapp.com", { waitUntil: "domcontentloaded", timeout: 60000 });
    logMsg("Pagina WhatsApp Web caricata in Playwright. Alla ricerca del QR Code...", "info");
    currentStatus.state = "SCANNING_QR";

    // Setup periodic snapshots and QR detection
    let qrLoggedToShell = false;
    let screenshotCounter = 0;

    screenshotInterval = setInterval(async () => {
      if (!pwPage || pwPage.isClosed()) return;
      try {
        screenshotCounter++;
        // Capture screenshot of the whatsapp web page
        const buffer = await pwPage.screenshot({ type: "jpeg", quality: 50 });
        currentStatus.screenshot = `data:image/jpeg;base64,${buffer.toString("base64")}`;
        currentStatus.lastUpdate = new Date().toISOString();

        // Attempt to find the QR code canvas/element in the DOM
        const qrCanvas = await pwPage.$('canvas[aria-label="Scan me!"]');
        if (qrCanvas) {
          // If a QR canvas exists, we keep status as SCANNING_QR
          if (currentStatus.state !== "SCANNING_QR" && currentStatus.state !== "LAUNCHING") {
            currentStatus.state = "SCANNING_QR";
          }
          
          // Also look for the data-ref attribute containing the QR raw code if possible, or print instructions
          const qrValAttr = await pwPage.evaluate(() => {
            const container = document.querySelector('div[data-ref]');
            return container ? container.getAttribute('data-ref') : null;
          });

          if (qrValAttr && qrValAttr !== currentStatus.qrValue) {
            currentStatus.qrValue = qrValAttr;
            const qrDataUrl = await qrcode.toDataURL(qrValAttr);
            currentStatus.qrCode = qrDataUrl;
            
            logMsg("Nuovo QR Code rilevato nel browser Playwright!", "info");
            
            // Print to stdout terminal shell as user requested: "workflow per ottenere il qr code da shell"
            console.log("\n--- AGENT INSTRUCTION: QR CODE DA SHELL (PLAYWRIGHT) ---");
            qrcodeTerminal.generate(qrValAttr, { small: true });
            console.log("------------------------------------------------------\n");
            
            logMsg("QR Code stampato in console. Scansiona con il tuo telefono!", "success");
          }
        } else {
          // No QR canvas. Let's inspect if we are already logged in
          const searchBar = await pwPage.$('div[contenteditable="true"]');
          const paneSide = await pwPage.$('#pane-side');
          
          if (searchBar || paneSide) {
            if (currentStatus.state !== "READY") {
              currentStatus.state = "READY";
              currentStatus.qrCode = null;
              currentStatus.qrValue = null;
              logMsg("Autenticazione riuscita! WhatsApp Web Playwright è pronto.", "success");
            }

            // Monitor and auto-reply to unread incoming messages in Playwright
            if (currentStatus.autoResponderActive && screenshotCounter % 2 === 0) {
              try {
                const unreadBadge = await pwPage.$('#pane-side span[aria-label*="unread"], #pane-side span[aria-label*="non lett"], #pane-side span[aria-label*="non letti"], #pane-side [data-icon="unread-count"]');
                if (unreadBadge) {
                  logMsg("📩 Rilevato nuovo messaggio in arrivo non letto su WhatsApp Web Playwright!", "info");
                  await unreadBadge.click();
                  await pwPage.waitForTimeout(1000);
                  
                  const chatInput = await pwPage.$('div[contenteditable="true"]');
                  if (chatInput) {
                    await chatInput.fill(currentStatus.autoReplyMessage);
                    await pwPage.keyboard.press("Enter");
                    currentStatus.autoReplyCount++;
                    logMsg(`🤖 Auto-Risposta inviata tramite Playwright: "${currentStatus.autoReplyMessage}"`, "success");
                  }
                }
              } catch (autoErr: any) {
                // Ignore transient DOM lookup errors
              }
            }
          } else {
            // Check if there is some load indicator or error
            const isClickableRetry = await pwPage.$('button :text("Click to reload")');
            if (isClickableRetry) {
              logMsg("Rilevato pulsante di ricaricamento QR. Ripristino...", "warn");
              await isClickableRetry.click();
            }
          }
        }
      } catch (err: any) {
        // Suppress common transient closing/screenshot errors
      }
    }, 1500);

  } catch (err: any) {
    let customError = err.message;
    if (err.message.includes("Executable doesn't exist") || err.message.includes("playwright install")) {
      customError = "Playwright non ha trovato l'eseguibile del browser sul tuo computer locale. Per correggerlo, apri la cartella del progetto nel tuo terminale locale (Mac/Windows/Linux) ed esegui:\n\n👉  npx playwright install\n\nUna volta completata l'installazione dei browser di Playwright, torna qui e premi nuovamente 'Avvia Motore'.";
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
    // Ignore cleanup errors
  }
  logMsg("Processo Playwright terminato.", "info");
}

// --------------------------------------------------------------------
// WHATSAPP-WEB.JS ENGINE (Automated API and listener)
// --------------------------------------------------------------------
let wwebClient: any = null;

async function runWhatsAppWebJsEngine() {
  try {
    engineStartTimeSec = Math.floor(Date.now() / 1000);
    currentStatus.state = "LAUNCHING";
    currentStatus.engine = EngineType.WHATSAPP_WEB_JS;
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
          "--proxy-server=http://172.105.28.59:8080" // ADDED TO NOT FUCK ME CLAUDIO
        ],
      }
    });

    wwebClient.on("qr", async (qr: string) => {
      currentStatus.state = "SCANNING_QR";
      currentStatus.qrValue = qr;
      const qrDataUrl = await qrcode.toDataURL(qr);
      currentStatus.qrCode = qrDataUrl;
      
      logMsg("Nuovo QR Code generato da whatsapp-web.js", "info");
      
      // Print to terminal shell workflow
      console.log("\n--- AGENT INSTRUCTION: QR CODE DA SHELL (WHATSAPP-WEB.JS) ---");
      qrcodeTerminal.generate(qr, { small: true });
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

    wwebClient.on("auth_failure", (msg: string) => {
      currentStatus.state = "ERROR";
      currentStatus.errorMsg = msg;
      logMsg(`Errore autenticazione: ${msg}`, "error");
    });

    wwebClient.on("ready", () => {
      currentStatus.state = "READY";
      currentStatus.qrCode = null;
      currentStatus.qrValue = null;
      logMsg("WhatsApp Web Client è PRONTO a ricevere e inviare messaggi!", "success");

      // Set user info if available
      if (wwebClient.info) {
        currentStatus.clientInfo = {
          pushname: wwebClient.info.pushname,
          platform: wwebClient.info.platform,
          battery: wwebClient.info.battery,
        };
      }
    });

    wwebClient.on("message", async (msg: any) => {
      // Extract UNIX timestamp in seconds
      const msgTimestampSec = msg.timestamp && msg.timestamp > 10000000000
        ? Math.floor(msg.timestamp / 1000)
        : (msg.timestamp || Math.floor(Date.now() / 1000));

      // Ghost message filter: only respond if message arrived AFTER or AT engine startup time
      if (msgTimestampSec < engineStartTimeSec) {
        logMsg(`👻 [GHOST FILTRATO] Messaggio da [${msg.from}] ricevuto il ${new Date(msgTimestampSec * 1000).toLocaleString()} (antecedente all'avvio ${new Date(engineStartTimeSec * 1000).toLocaleString()}). Ignorato per risposta automatica.`, "warn");
        return;
      }

      const from: string = msg.from || "";
      const body: string = (msg.body ?? "").toString();

      logMsg(`Messaggio in arrivo da [${from}]: "${body}"`, "info");
      
      if (currentStatus.autoResponderActive && !msg.fromMe) {
        // Filtra messaggi "spuri" o tecnici per evitare risposte automatiche indesiderate
        if (from.includes("@lid") || body.trim().length === 0) {
          logMsg(`🤖 [SKIP AUTO-REPLY] Messaggio tecnico o vuoto da [${from}], nessuna risposta automatica inviata.`, "warn");
          return;
        }

        try {
          await msg.reply(currentStatus.autoReplyMessage);
          currentStatus.autoReplyCount++;
          logMsg(`🤖 Auto-Risposta inviata a [${from}]: "${currentStatus.autoReplyMessage}"`, "success");
        } catch (err: any) {
          logMsg(`Errore invio auto-risposta: ${err.message}`, "error");
        }
      } else if (body && body.toLowerCase() === "!ping") {
        await msg.reply("pong from automated AI Studio client!");
        logMsg("Inviata risposta automatica pong!", "success");
      }
    });

    wwebClient.on("disconnected", (reason: string) => {
      logMsg(`Client disconnesso: ${reason}`, "warn");
      stopActiveEngine();
    });

    await wwebClient.initialize();

  } catch (err: any) {
    logMsg(`Errore nell'avvio di whatsapp-web.js: ${err.message}`, "error");
    currentStatus.state = "ERROR";
    currentStatus.errorMsg = err.message;
    await stopActiveEngine();
  }
}

async function stopActiveEngine() {
  logMsg("Arresto motore in esecuzione...", "warn");
  
  // Clean up Playwright
  await cleanupPlaywright();

  // Clean up whatsapp-web.js
  if (wwebClient) {
    try {
      await wwebClient.destroy();
    } catch (e) {
      // Ignore destroy errors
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
    lastUpdate: new Date().toISOString(),
    errorMsg: null,
    autoResponderActive: currentStatus.autoResponderActive,
    autoReplyMessage: currentStatus.autoReplyMessage,
    autoReplyCount: currentStatus.autoReplyCount,
  };
  logMsg("Tutti i motori sono stati spenti con successo.", "info");
}

// --------------------------------------------------------------------
// EXPRESS API ROUTING
// --------------------------------------------------------------------

// Endpoint status
app.get("/api/whatsapp/status", (req, res) => {
  res.json({
    status: currentStatus,
    logs: logs,
  });
});

// Launch custom engine
app.post("/api/whatsapp/start", async (req, res) => {
  const { engine } = req.body;
  if (!engine || (engine !== EngineType.PLAYWRIGHT && engine !== EngineType.WHATSAPP_WEB_JS)) {
    return res.status(400).json({ error: "Specificare un motore valido: playwright o whatsapp-web.js" });
  }

  if (activeEngine) {
    await stopActiveEngine();
  }

  activeEngine = engine as EngineType;
  logMsg(`Richiesta attivazione motore: ${engine}`, "info");

  if (engine === EngineType.PLAYWRIGHT) {
    runPlaywrightEngine();
  } else {
    runWhatsAppWebJsEngine();
  }

  res.json({ success: true, message: `Avvio del motore ${engine} in corso...` });
});

// Toggle or update auto-responder settings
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

// Stop current engine
app.post("/api/whatsapp/stop", async (req, res) => {
  await stopActiveEngine();
  res.json({ success: true, message: "Motore arrestato con successo." });
});

// Send custom message
app.post("/api/whatsapp/send", async (req, res) => {
  const { phone, text } = req.body;
  if (!phone || !text) {
    return res.status(400).json({ error: "Campi 'phone' e 'text' incompleti." });
  }

  // Format phone to standard WhatsApp formatting
  let formattedPhone = phone.replace(/[^0-9]/g, "");
  if (!formattedPhone.endsWith("@c.us")) {
    formattedPhone = `${formattedPhone}@c.us`;
  }

  logMsg(`Invio messaggio in corso a ${formattedPhone}: "${text}"`, "info");

  if (activeEngine === EngineType.WHATSAPP_WEB_JS && wwebClient) {
    try {
      const response = await wwebClient.sendMessage(formattedPhone, text);
      logMsg(`Messaggio inviato con successo tramite whatsapp-web.js a ${formattedPhone}`, "success");
      return res.json({ success: true, response });
    } catch (err: any) {
      logMsg(`Errore di invio tramite whatsapp-web.js: ${err.message}`, "error");
      return res.status(500).json({ error: err.message });
    }
  } else if (activeEngine === EngineType.PLAYWRIGHT && pwPage) {
    try {
      // In Playwright mode, we can search the chat bar or open directly the chat page link
      const directUrl = `https://web.whatsapp.com/send?phone=${phone.replace(/[^0-9]/g, "")}&text=${encodeURIComponent(text)}`;
      logMsg(`Reindirizzamento della sessione Playwright alla chat: ${directUrl}`, "info");
      await pwPage.goto(directUrl, { waitUntil: "domcontentloaded" });
      
      // Wait for send button and click it
      logMsg("Attesa del caricamento della chat di invio...", "info");
      await pwPage.waitForTimeout(5000); // Give time to load chat composition
      
      // Look for send button icon or press Enter on chat box
      const enterKey = await pwPage.$('span[data-icon="send"]');
      if (enterKey) {
        await enterKey.click();
        logMsg("Pulsante invio cliccato su WhatsApp Web Playwright!", "success");
      } else {
        // Fallback: search for chat-input, click and press Enter
        await pwPage.keyboard.press("Enter");
        logMsg("Premuto 'Invio' come alternativa su WhatsApp Web Playwright", "success");
      }

      return res.json({ success: true, message: "Inviato tramite automazione nativa browser Playwright." });
    } catch (err: any) {
      logMsg(`Errore di invio tramite Playwright: ${err.message}`, "error");
      return res.status(500).json({ error: err.message });
    }
  } else {
    return res.status(400).json({ error: "Nessun motore attivo pronto all'invio." });
  }
});

// Trigger a refresh of the page (useful if session is stuck or disconnected)
app.post("/api/whatsapp/refresh", async (req, res) => {
  if (activeEngine === EngineType.PLAYWRIGHT && pwPage) {
    try {
      logMsg("Ricaricamento della pagina Playwright...", "warn");
      await pwPage.reload({ waitUntil: "domcontentloaded" });
      return res.json({ success: true, message: "Navigazione ricaricata." });
    } catch (err: any) {
      return res.status(500).json({ error: err.message });
    }
  }
  res.status(400).json({ error: "Il ricaricamento manuale sfogliando è disponibile solo per il motore Playwright." });
});

// Setup dynamic build script loading
async function startApp() {
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), "dist");
    app.use(express.static(distPath));
    app.get("*", (req, res) => {
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`\n======================================================`);
    console.log(`WhatsApp controller server running on http://0.0.0.0:${PORT}`);
    console.log(`È possibile monitorare la sessione in tempo reale tramite UI.`);
    console.log(`======================================================\n`);
  });
}

startApp();
