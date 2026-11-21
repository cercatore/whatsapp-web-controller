import qrcode from "qrcode-terminal";
import fs from "fs";
import path from "path";

console.clear();
console.log(`\x1b[35m`);
console.log(`================================================================`);
console.log(`                WHATSAPP WEB - SEGRETERIA CALLS                `);
console.log(`     Ascolto continuo delle chiamate in arrivo su WhatsApp      `);
console.log(`================================================================\x1b[0m\n`);

console.log(`\x1b[34m[INFO]\x1b[0m Modalità: \x1b[1mwhatsapp-web.js\x1b[0m (senza Playwright).`);
console.log(`\x1b[34m[INFO]\x1b[0m Ogni chiamata in arrivo verrà loggata incrementale in incoming.txt.\n`);

(async () => {
  const incomingLogPath = path.resolve(process.cwd(), "incoming.txt");
  const cliStartTimeSec = Math.floor(Date.now() / 1000);

  console.log(`\x1b[34m[INFO]\x1b[0m Caricamento del pacchetto whatsapp-web.js...`);

  try {
    const pkg = await import("whatsapp-web.js");
    const client = new pkg.default.Client({
      authStrategy: new pkg.default.LocalAuth(),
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

    client.on("qr", (qr) => {
      console.clear();
      console.log(`\x1b[32m[QR CODE GENERATO]\x1b[0m`);
      console.log(`Scansiona il codice qui sotto con WhatsApp dal tuo telefono (Dispositivi collegati):\n`);

      qrcode.generate(qr, { small: true });

      console.log(`\nIn attesa del collegamento...`);
    });

    client.on("authenticated", () => {
      console.log(`\x1b[32m[AUTENTICATO]\x1b[0m Autenticazione riuscita!`);
    });

    client.on("auth_failure", (msg) => {
      console.log(`\x1b[31m[FALLIMENTO]\x1b[0m Errore di autenticazione: ${msg}`);
    });

    client.on("change_state", (state) => {
      console.log(`\x1b[34m[STATO]\x1b[0m Nuovo stato client: ${state}`);
    });

    client.on("disconnected", async (reason) => {
      console.log(`\x1b[31m[DISCONNESSO]\x1b[0m Motivo: ${reason}`);
      // Nota: evitare di richiamare initialize()/resetState() sulla stessa istanza in modo
      // aggressivo, perché whatsapp-web.js re-inietta gli hook JS nel page Puppeteer e
      // può provocare errori tipo "onQRChangedEvent already exists".
      // Qui ci limitiamo a notificare e lasciamo all'operatore il riavvio manuale.
    });

    client.on("ready", async () => {
      console.clear();
      console.log(`\x1b[32m[PRONTO]\x1b[0m Client connesso e pronto! Segreteria chiamate attiva.`);
      console.log(`\x1b[34m[INFO]\x1b[0m Log delle chiamate in arrivo: ${incomingLogPath}`);

      // Keep-alive interno ogni 5 minuti per monitorare lo stato senza re-iniettare script
      setInterval(async () => {
        try {
          const state = await client.getState();
          console.log(`\x1b[90m[KEEP-ALIVE]\x1b[0m Stato attuale: ${state}`);

          // Se lo stato non è CONNECTED, loggiamo solamente: il riavvio della CLI
          // è preferibile a un reset che può portare a reinizializzazioni multiple.
          if (state !== "CONNECTED") {
            console.log(`\x1b[33m[KEEP-ALIVE]\x1b[0m Stato non connesso (${state}), valuta un riavvio manuale della segreteria.`);
          }
        } catch (error: any) {
          console.error(`\x1b[31m[KEEP-ALIVE-ERRORE]\x1b[0m`, error?.message || error);
        }
      }, 300000); // 5 minuti
    });

    client.on("incoming_call", async (call: any) => {
      const nowMs = Date.now();
      const nowSec = Math.floor(nowMs / 1000);

      // Filtra eventuali eventi "vecchi" prima dell'avvio CLI
      if (nowSec < cliStartTimeSec) {
        return;
      }

      const timestampIso = new Date(nowMs).toISOString();
      const from = call?.from || "sconosciuto";
      const isGroup = call?.isGroup ? "true" : "false";
      const isVideo = call?.isVideo ? "true" : "false";
      const callId = call?.id?._serialized || call?.id || "n/a";

      const logLine = `[${timestampIso}] INCOMING_CALL from=${from} isGroup=${isGroup} isVideo=${isVideo} id=${callId}`;

      console.log(`\n\x1b[36m[CHIAMATA IN ARRIVO]\x1b[0m ${logLine}`);

      try {
        // Scrittura incrementale immediata senza tenere buffer in memoria
        fs.appendFileSync(incomingLogPath, logLine + "\n", "utf-8");
      } catch (err: any) {
        console.error(`\x1b[31m[ERRORE LOG incoming.txt]\x1b[0m`, err?.message || err);
      }
    });

    console.log(`\x1b[34m[INFO]\x1b[0m Inizializzazione client whatsapp-web.js...`);
    await client.initialize();
  } catch (err: any) {
    console.error(`\x1b[31m[ERRORE]\x1b[0m Fallimento whatsapp-web.js: ${err?.message || err}`);
    process.exit(1);
  }
})();
