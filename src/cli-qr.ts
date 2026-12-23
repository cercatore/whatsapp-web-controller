import { chromium } from "playwright";
import qrcode from "qrcode-terminal";
import fs from "fs";
import path from "path";
import dotenv from "dotenv";

dotenv.config({ path: path.resolve(process.cwd(), ".env") });

type EngineMode = "playwright" | "whatsapp-web.js";

function envOrDefault(key: string, fallback: string): string {
  const value = process.env[key];
  if (typeof value !== "string") {
    return fallback;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : fallback;
}

function parseBoolean(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return normalized === "1" || normalized === "true" || normalized === "yes" || normalized === "on";
}

const SILENT = parseBoolean(envOrDefault("SILENT", "true"));
const ENGINE_RAW = envOrDefault("ENGINE", "whatsapp-web.js").toLowerCase();
const ENGINE: EngineMode = ENGINE_RAW === "2" || ENGINE_RAW === "whatsapp-web.js" ? "whatsapp-web.js" : "playwright";

const CONTACTS_FILE_NAME = envOrDefault("contatti_name", envOrDefault("CONTATTI_NAME", "contatti.txt"));
const MESSAGE_BODY = envOrDefault("MESSAGE_BODY", "");
const DELAY_SEC_RAW = envOrDefault("DELAY_SEC", "3");
const CONTATTI_OFFSET_RAW = envOrDefault(
  "contatti_offset",
  envOrDefault("CONTATTI_OFFSET", envOrDefault("COTNATTI_OFFSET", "1"))
);
const MAX_ITER_RAW = envOrDefault("max_iter", envOrDefault("MAX_ITER", "10000"));

function infoLog(message: string) {
  if (!SILENT) {
    console.log(message);
  }
}

function alwaysLog(message: string) {
  console.log(message);
}

function getConfigOrExit() {
  if (!MESSAGE_BODY) {
    console.error("[ERRORE] Variabile .env mancante: MESSAGE_BODY");
    process.exit(1);
  }

  const filePath = path.resolve(process.cwd(), CONTACTS_FILE_NAME);
  if (!fs.existsSync(filePath)) {
    console.error(`[ERRORE] File contatti non trovato: ${CONTACTS_FILE_NAME}`);
    process.exit(1);
  }

  let delaySec = Number.parseFloat(DELAY_SEC_RAW);
  if (!Number.isFinite(delaySec) || delaySec < 3) {
    delaySec = 3;
  }

  let contattiOffset = Number.parseInt(CONTATTI_OFFSET_RAW, 10);
  if (!Number.isFinite(contattiOffset) || contattiOffset < 1) {
    contattiOffset = 1;
  }

  let maxIter = Number.parseInt(MAX_ITER_RAW, 10);
  if (!Number.isFinite(maxIter) || maxIter < 1) {
    maxIter = 10000;
  }

  return {
    filePath,
    delaySec,
    contattiOffset,
    maxIter,
  };
}

async function launchCampaignManager(clientOrPage: any, isPlaywright: boolean) {
  try {
    const cfg = getConfigOrExit();

    const fileContent = fs.readFileSync(cfg.filePath, "utf-8");
    const contacts = fileContent
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"));

    if (contacts.length === 0) {
      console.error(`[ERRORE] Nessun contatto valido in ${CONTACTS_FILE_NAME}`);
      process.exit(1);
    }

    const startIndex = Math.min(cfg.contattiOffset - 1, contacts.length - 1);
    const campaignContacts = contacts.slice(startIndex, startIndex + cfg.maxIter);

    if (campaignContacts.length === 0) {
      console.error("[ERRORE] Nessun contatto da processare con i parametri configurati.");
      process.exit(1);
    }

    if (!SILENT) {
      alwaysLog(
        `[INFO] Campagna avviata: totali=${campaignContacts.length}, offset=${cfg.contattiOffset}, max_iter=${cfg.maxIter}, delay=${cfg.delaySec}s`
      );
    }

    let successCount = 0;
    const successfulContacts: string[] = [];

    for (let i = 0; i < campaignContacts.length; i++) {
      const originalContact = campaignContacts[i];
      const cleanNum = originalContact.replace(/[^0-9]/g, "");
      const messageStartTime = Date.now();

      if (cleanNum) {
        try {
          if (isPlaywright) {
            const page = clientOrPage;
            const directUrl = `https://web.whatsapp.com/send?phone=${cleanNum}&text=${encodeURIComponent(MESSAGE_BODY)}`;
            await page.goto(directUrl, { waitUntil: "domcontentloaded" });
            await page.waitForTimeout(6500);

            const enterKey = await page.$('span[data-icon="send"]');
            if (enterKey) {
              await enterKey.click();
              successCount++;
              successfulContacts.push(originalContact);
            } else {
              const inputField = await page.$('div[contenteditable="true"]');
              if (inputField) {
                await page.keyboard.press("Enter");
                successCount++;
                successfulContacts.push(originalContact);
              }
            }
          } else {
            const client = clientOrPage;
            const formattedPhone = `${cleanNum}@c.us`;
            await client.sendMessage(formattedPhone, MESSAGE_BODY);
            successCount++;
            successfulContacts.push(originalContact);
          }
        } catch {
          // Campagna volutamente silenziosa: errori ignorati e ciclo continua.
        }
      }

      if ((i + 1) % 1000 === 0) {
        console.log(`SUCCESSI ${successCount} / ITER ${i + 1}`);
      }

      if (!SILENT && (i + 1) % 100 === 0) {
        alwaysLog(`[INFO] Progresso campagna: iter=${i + 1}/${campaignContacts.length}, successi=${successCount}`);
      }

      if (i < campaignContacts.length - 1) {
        const elapsedForMessage = (Date.now() - messageStartTime) / 1000;
        const remainingDelay = Math.max(cfg.delaySec - elapsedForMessage, 0);
        await new Promise((r) => setTimeout(r, remainingDelay * 1000));
      }
    }

    const okFilePath = path.resolve(process.cwd(), "contatti_okay.txt");
    fs.writeFileSync(okFilePath, successfulContacts.join("\n") + (successfulContacts.length > 0 ? "\n" : ""), "utf-8");
    alwaysLog(`[INFO] Salvati ${successfulContacts.length} contatti riusciti in contatti_okay.txt`);

    try {
      const html = `terminata whatsapp web tutti i contatti fatti con ${successCount} riusciti`;
      const mailerResponse = await fetch("http://localhost:8008/coglionzoMailer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ html }),
      });
      alwaysLog(`[INFO] coglionzoMailer: HTTP ${mailerResponse.status}`);
    } catch (mailerError: any) {
      console.error(`[ERRORE] Chiamata coglionzoMailer fallita: ${mailerError?.message || mailerError}`);
    }

    alwaysLog(`CAMPAGNA FINITA: successi=${successCount}, iterazioni=${campaignContacts.length}`);

    process.exit(0);
  } catch (error: any) {
    console.error(`[ERRORE DI SISTEMA] ${error?.message || error}`);
    process.exit(1);
  }
}

console.clear();
if (!SILENT) {
  console.log("================================================================");
  console.log("          WHATSAPP WEB - CORE COMMAND LINE WORKFLOW            ");
  console.log("================================================================\n");
}
alwaysLog(`[INFO] Engine attivo: ${ENGINE}`);

if (ENGINE === "playwright") {
  infoLog("[INFO] Avvio del browser Playwright...");

  try {
    const browser = await chromium.launch({
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
        "--user-agent=Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
      ],
    });

    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto("https://web.whatsapp.com", { waitUntil: "domcontentloaded", timeout: 60000 });

    let lastQRValue = "";

    const interval = setInterval(async () => {
      try {
        if (page.isClosed()) {
          clearInterval(interval);
          return;
        }

        const qrValAttr = await page.evaluate(() => {
          const container = document.querySelector("div[data-ref]");
          return container ? container.getAttribute("data-ref") : null;
        });

        if (qrValAttr && qrValAttr !== lastQRValue) {
          lastQRValue = qrValAttr;
          console.clear();
          console.log("[QR CODE]");
          qrcode.generate(qrValAttr, { small: true });
        }

        const loggedIn = await page.evaluate(() => {
          return !!document.querySelector('div[contenteditable="true"]') || !!document.querySelector("#pane-side");
        });

        if (loggedIn) {
          clearInterval(interval);
          await launchCampaignManager(page, true);
        }
      } catch {
        // polling silenzioso
      }
    }, 2000);
  } catch (e: any) {
    console.error(`[ERRORE] Fallimento Playwright: ${e?.message || e}`);
    process.exit(1);
  }
} else {
  let campaignStarted = false;

  const wwebjsModule: any = await import("whatsapp-web.js");
  const ClientCtor = wwebjsModule.Client ?? wwebjsModule.default?.Client;
  const LocalAuthCtor = wwebjsModule.LocalAuth ?? wwebjsModule.default?.LocalAuth;

  if (!ClientCtor || !LocalAuthCtor) {
    console.error("[ERRORE] Impossibile caricare Client/LocalAuth da whatsapp-web.js");
    process.exit(1);
  }

  const client = new ClientCtor({
    authStrategy: new LocalAuthCtor(),
    puppeteer: {
      headless: true,
      args: [
        "--no-sandbox",
        "--disable-setuid-sandbox",
        "--disable-gpu",
        "--disable-dev-shm-usage",
      ],
    },
  });

  client.on("qr", (qr: string) => {
    console.clear();
    console.log("[QR CODE]");
    qrcode.generate(qr, { small: true });
  });

  client.on("authenticated", () => {
    alwaysLog("[INFO] Autenticazione completata.");
  });

  client.on("ready", async () => {
    if (campaignStarted) {
      return;
    }
    campaignStarted = true;
    alwaysLog("[INFO] Client pronto. Avvio campagna...");
    await launchCampaignManager(client, false);
  });

  client.on("auth_failure", (msg: string) => {
    console.error(`[ERRORE AUTH] ${msg}`);
  });

  try {
    alwaysLog("[INFO] Inizializzazione whatsapp-web.js. In attesa QR...");
    await client.initialize();
  } catch (err: any) {
    console.error(`[ERRORE] Fallimento whatsapp-web.js: ${err?.message || err}`);
    process.exit(1);
  }
}
