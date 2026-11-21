import { useState, useEffect, useRef, FormEvent } from "react";
import { 
  Play, 
  Square, 
  RefreshCw, 
  Send, 
  Terminal, 
  QrCode, 
  Tv, 
  Settings2, 
  Activity, 
  Check, 
  AlertCircle, 
  AlertTriangle,
  Info,
  Phone,
  MessageSquareCode,
  Copy,
  CheckCircle2,
  Bot,
  Zap
} from "lucide-react";
import { EngineType, SessionStatus, SessionLog } from "./types";

export default function App() {
  const [status, setStatus] = useState<SessionStatus>({
    active: false,
    engine: null,
    state: "STOPPED",
    qrCode: null,
    qrValue: null,
    screenshot: null,
    lastUpdate: new Date().toISOString(),
    errorMsg: null,
  });
  
  const [logs, setLogs] = useState<SessionLog[]>([]);
  const [selectedEngine, setSelectedEngine] = useState<EngineType>(EngineType.PLAYWRIGHT);
  const [loading, setLoading] = useState(false);
  
  // Message inputs
  const [phoneNumber, setPhoneNumber] = useState("");
  const [messageText, setMessageText] = useState("Ciao, questo è un messaggio automatico di prova dal nostro pannello Playwright!");
  const [sendMessageStatus, setSendMessageStatus] = useState<{ type: "success" | "error" | null; msg: string | null }>({ type: null, msg: null });
  const [sendingMsg, setSendingMsg] = useState(false);

  // Shell command copying state
  const [copied, setCopied] = useState(false);

  // Auto-responder state
  const [autoReplyMsgInput, setAutoReplyMsgInput] = useState("sono un po occupato adesso, puoi richiamare alle ore 16.00? 👏 ");
  const [savingAutoReply, setSavingAutoReply] = useState(false);

  // Sync autoReplyMsgInput when status loads
  useEffect(() => {
    if (status.autoReplyMessage) {
      setAutoReplyMsgInput(status.autoReplyMessage);
    }
  }, [status.autoReplyMessage]);

  const handleToggleAutoResponder = async (newActiveState: boolean) => {
    try {
      await fetch("/api/whatsapp/autoresponder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: newActiveState, message: autoReplyMsgInput }),
      });
    } catch (err) {
      console.error("Errore aggiornamento auto-risposta:", err);
    }
  };

  const handleSaveAutoReplyMessage = async (e: FormEvent) => {
    e.preventDefault();
    setSavingAutoReply(true);
    try {
      await fetch("/api/whatsapp/autoresponder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active: status.autoResponderActive ?? true, message: autoReplyMsgInput }),
      });
    } catch (err) {
      console.error("Errore salvataggio messaggio auto-risposta:", err);
    } finally {
      setSavingAutoReply(false);
    }
  };

  const logsEndRef = useRef<HTMLDivElement>(null);

  // Fetch session status periodically
  useEffect(() => {
    const fetchStatus = async () => {
      try {
        const response = await fetch("/api/whatsapp/status");
        if (response.ok) {
          const data = await response.json();
          setStatus(data.status);
          setLogs(data.logs);
        }
      } catch (err) {
        console.error("Errore nel caricamento dello stato backend:", err);
      }
    };

    fetchStatus(); // First fetch
    const interval = setInterval(fetchStatus, 1500); // Poll status every 1.5s
    return () => clearInterval(interval);
  }, []);

  // Start engine
  const handleStart = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/whatsapp/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ engine: selectedEngine }),
      });
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || "Impossibile avviare il motore.");
      }
    } catch (err: any) {
      alert(`Errore: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Stop active engine
  const handleStop = async () => {
    setLoading(true);
    try {
      const response = await fetch("/api/whatsapp/stop", { method: "POST" });
      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || "Impossibile arrestare il motore.");
      }
    } catch (err: any) {
      alert(`Errore: ${err.message}`);
    } finally {
      setLoading(false);
    }
  };

  // Reload page for Playwright exclusive
  const handleRefreshPage = async () => {
    try {
      await fetch("/api/whatsapp/refresh", { method: "POST" });
    } catch (err) {
      console.error(err);
    }
  };

  // Send interactive message
  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!phoneNumber.trim()) {
      setSendMessageStatus({ type: "error", msg: "Specificare un numero di telefono corretto!" });
      return;
    }
    if (!messageText.trim()) {
      setSendMessageStatus({ type: "error", msg: "Specificare il testo del messaggio!" });
      return;
    }

    setSendingMsg(true);
    setSendMessageStatus({ type: null, msg: null });

    try {
      const response = await fetch("/api/whatsapp/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phone: phoneNumber, text: messageText }),
      });

      const data = await response.json();
      if (response.ok) {
        setSendMessageStatus({ type: "success", msg: "Messaggio inoltrato all'automazione con successo!" });
        setPhoneNumber("");
      } else {
        setSendMessageStatus({ type: "error", msg: data.error || "Errore sconosciuto durante l'invio." });
      }
    } catch (err: any) {
      setSendMessageStatus({ type: "error", msg: `Errore di connessione: ${err.message}` });
    } finally {
      setSendingMsg(false);
    }
  };

  const copyShellCommand = () => {
    navigator.clipboard.writeText("npx tsx src/cli-qr.ts");
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  // Determine state labels and badge classes
  const getBadgeStyle = (state: string) => {
    switch (state) {
      case "STOPPED": return "bg-zinc-800 text-zinc-400 border-zinc-700";
      case "LAUNCHING": return "bg-cyan-950 text-cyan-400 border-cyan-800 animate-pulse";
      case "SCANNING_QR": return "bg-amber-950 text-amber-400 border-amber-800 animate-pulse";
      case "LOGGING_IN": return "bg-indigo-950 text-indigo-400 border-indigo-800";
      case "READY": return "bg-emerald-950 text-emerald-400 border-emerald-800";
      case "ERROR": return "bg-rose-950 text-rose-400 border-rose-800";
      default: return "bg-zinc-800 text-zinc-400 border-zinc-700";
    }
  };

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col font-sans selection:bg-teal-500 selection:text-white">
      {/* HEADER BAR */}
      <header className="border-b border-zinc-800 bg-zinc-900/60 backdrop-blur px-6 py-4 sticky top-0 z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="bg-emerald-500 p-2 rounded-lg text-black font-semibold shadow-[0_0_15px_rgba(16,185,129,0.3)]">
            <MessageSquareCode className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white flex items-center gap-2">
              WhatsApp Web Automation <span className="text-xs bg-zinc-800 text-teal-400 border border-teal-500/20 px-2 py-0.5 rounded font-mono font-normal">Playwright Sandbox</span>
            </h1>
            <p className="text-xs text-zinc-400">Pannello per l'inquadratura del QR Code e ispezione visiva automatica in tempo reale</p>
          </div>
        </div>

        <div className="flex items-center gap-3 self-end md:self-auto">
          {/* Shell Guide link or help */}
          <div className="hidden sm:flex items-center gap-2 bg-zinc-800/40 px-3 py-1.5 rounded-md border border-zinc-700 text-xs">
            <span className="text-zinc-500">Run Shell workflow:</span>
            <code className="text-emerald-400 font-mono">npm run cli-qr</code>
          </div>
          
          <div className="flex items-center gap-2 bg-emerald-500/10 px-3 py-1.5 rounded-md border border-emerald-500/20">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping"></span>
            <span className="text-xs text-emerald-400 font-medium">Servizio Attivo</span>
          </div>
        </div>
      </header>

      {/* BODY WORKSPACE */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 md:p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 leading-relaxed">
        
        {/* LEFT COLUMN: CONTROL & SETTINGS (4 Cols) */}
        <div className="lg:col-span-4 flex flex-col gap-6">
          
          {/* CORE CONTROL MODULE */}
          <section className="bg-zinc-900 border border-zinc-850 rounded-xl p-5 shadow-lg flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h2 className="font-semibold text-zinc-100 flex items-center gap-2">
                <Settings2 className="w-4 h-4 text-zinc-400" />
                Configurazione Sessione
              </h2>
              <span className={`text-xs px-2.5 py-0.5 rounded-full border ${getBadgeStyle(status.state)} font-semibold font-mono`}>
                {status.state}
              </span>
            </div>

            {/* Select Engine Option */}
            <div className="flex flex-col gap-2">
              <label className="text-xs text-zinc-400 font-semibold uppercase tracking-wider">Scegli Motore Automazione</label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={status.active}
                  onClick={() => setSelectedEngine(EngineType.PLAYWRIGHT)}
                  className={`flex flex-col items-center justify-center p-3 rounded-lg border text-center transition-all ${
                    selectedEngine === EngineType.PLAYWRIGHT
                      ? "border-teal-500 bg-teal-500/10 text-white shadow-[0_0_10px_rgba(20,184,166,0.1)]"
                      : "border-zinc-800 bg-zinc-950/40 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  } disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                  <span className="font-semibold text-sm">Playwright</span>
                  <span className="text-[10px] text-zinc-500 mt-0.5">Live Viewport Mirror</span>
                </button>

                <button
                  type="button"
                  disabled={status.active}
                  onClick={() => setSelectedEngine(EngineType.WHATSAPP_WEB_JS)}
                  className={`flex flex-col items-center justify-center p-3 rounded-lg border text-center transition-all ${
                    selectedEngine === EngineType.WHATSAPP_WEB_JS
                      ? "border-teal-500 bg-teal-500/10 text-white shadow-[0_0_10px_rgba(20,184,166,0.1)]"
                      : "border-zinc-800 bg-zinc-950/40 text-zinc-400 hover:border-zinc-700 hover:text-zinc-200"
                  } disabled:opacity-50 disabled:cursor-not-allowed`}
                >
                  <span className="font-semibold text-sm">whatsapp-web.js</span>
                  <span className="text-[10px] text-zinc-500 mt-0.5">Libreria Standard API</span>
                </button>
              </div>
              {status.active && (
                <p className="text-[11px] text-amber-400 flex items-center gap-1 mt-1 font-medium">
                  <Info className="w-3.5 h-3.5 flex-shrink-0" />
                  Spegni il motore attuale per poter cambiare ambiente.
                </p>
              )}
            </div>

            {/* Start / Stop Buttons */}
            <div className="flex flex-col gap-2 pt-2">
              {!status.active ? (
                <button
                  onClick={handleStart}
                  disabled={loading}
                  className="w-full bg-emerald-600 hover:bg-emerald-500 text-white py-3 px-4 rounded-lg font-semibold flex items-center justify-center gap-2 shadow-lg transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  <Play className="w-4 h-4 fill-current" />
                  Avvia Motore {selectedEngine === EngineType.PLAYWRIGHT ? "Playwright" : "WWebJS"}
                </button>
              ) : (
                <button
                  onClick={handleStop}
                  disabled={loading}
                  className="w-full bg-rose-600 hover:bg-rose-500 text-white py-3 px-4 rounded-lg font-semibold flex items-center justify-center gap-2 shadow-lg transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  <Square className="w-4 h-4 fill-current" />
                  Spegni Automazione
                </button>
              )}
              
              {status.active && status.engine === EngineType.PLAYWRIGHT && (
                <button
                  onClick={handleRefreshPage}
                  className="w-full bg-zinc-800 hover:bg-zinc-700 text-zinc-200 border border-zinc-700 py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all active:scale-[0.98]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Ricarica Pagina (Browser Refresh)
                </button>
              )}
            </div>

            {/* Error Message banner if any */}
            {status.errorMsg && (
              <div className="bg-rose-950/40 border border-rose-900/50 p-3 rounded-lg flex items-start gap-2.5 text-xs text-rose-300">
                <AlertCircle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <div className="flex-1">
                  <p className="font-bold">Errore di Sessione</p>
                  <p className="mt-0.5">{status.errorMsg}</p>
                </div>
              </div>
            )}
          </section>

          {/* AUTO-RESPONDER MODULE */}
          <section className="bg-zinc-900 border border-zinc-850 rounded-xl p-5 shadow-lg flex flex-col gap-4">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
              <h2 className="font-semibold text-zinc-100 flex items-center gap-2">
                <Bot className="w-4 h-4 text-emerald-400" />
                Risposta Automatica Messaggi
              </h2>
              <button
                onClick={() => handleToggleAutoResponder(!status.autoResponderActive)}
                className={`text-xs px-2.5 py-1 rounded-full font-semibold flex items-center gap-1.5 transition-all ${
                  status.autoResponderActive
                    ? "bg-emerald-950 text-emerald-400 border border-emerald-800"
                    : "bg-zinc-800 text-zinc-400 border border-zinc-700"
                }`}
              >
                <span className={`w-2 h-2 rounded-full ${status.autoResponderActive ? "bg-emerald-400 animate-pulse" : "bg-zinc-500"}`}></span>
                {status.autoResponderActive ? "ATTIVO" : "DISATTIVATO"}
              </button>
            </div>

            <p className="text-xs text-zinc-400 leading-relaxed">
              In caso di messaggio ricevuto al numero registrato tramite QR code, l'app risponderà automaticamente:
            </p>

            <form onSubmit={handleSaveAutoReplyMessage} className="flex flex-col gap-3">
              <div className="bg-zinc-950 border border-zinc-800 rounded-lg p-3 text-xs text-emerald-300 font-mono leading-relaxed relative">
                <span className="text-[10px] text-zinc-500 block mb-1 uppercase tracking-wider">Testo Risposta Automatica:</span>
                <textarea
                  value={autoReplyMsgInput}
                  onChange={(e) => setAutoReplyMsgInput(e.target.value)}
                  rows={2}
                  className="w-full bg-transparent border-none text-xs text-emerald-300 font-mono focus:outline-none resize-none"
                />
              </div>

              <div className="flex items-center justify-between text-xs text-zinc-400">
                <span className="flex items-center gap-1 text-[11px]">
                  <Zap className="w-3.5 h-3.5 text-amber-400" />
                  Risposte inviate: <strong className="text-white font-mono ml-1">{status.autoReplyCount || 0}</strong>
                </span>
                <button
                  type="submit"
                  disabled={savingAutoReply}
                  className="bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 px-3 py-1 rounded text-[11px] font-semibold transition-all"
                >
                  {savingAutoReply ? "Salvataggio..." : "Salva Messaggio"}
                </button>
              </div>
            </form>
          </section>
          <section className="bg-zinc-900 border border-zinc-850 rounded-xl p-5 shadow-lg flex flex-col gap-4">
            <h2 className="font-semibold text-zinc-100 flex items-center gap-2 border-b border-zinc-800 pb-3">
              <Terminal className="w-4 h-4 text-zinc-400" />
              Workflow Shell Container
            </h2>
            <p className="text-xs text-zinc-400">
              Vuoi inquadrare il QR Code direttamente dalla shell della riga di comando? Abbiamo preparato un workflow integrato con <code className="text-amber-400 font-mono">qrcode-terminal</code>!
            </p>

            <div className="relative group">
              <div className="bg-zinc-950 px-4 py-3 rounded-lg border border-zinc-800 font-mono text-xs flex items-center justify-between text-teal-400 overflow-x-auto">
                <span>npm run cli-qr</span>
                <button
                  onClick={copyShellCommand}
                  className="p-1 hover:bg-zinc-800 rounded transition-colors text-zinc-500 hover:text-white"
                  title="Copia comando"
                >
                  {copied ? <CheckCircle2 className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="text-[11px] text-zinc-500 space-y-1.5 list-disc pl-1">
              <p className="font-bold text-zinc-400 uppercase tracking-wider text-[10px] mb-1">Passi suggeriti:</p>
              <p>🖵 <strong>1.</strong> Fai clic sopra per copiare o digita il comando nel tuo terminale.</p>
              <p>⚡ <strong>2.</strong> Verrà lanciato un headless browser che catturerà la chiave QR.</p>
              <p>🎨 <strong>3.</strong> Il QR Code verrà stampato direttamente a blocchi ANSI sulla tua shell!</p>
            </div>
          </section>

          {/* INTERACTIVE SENDING FORM */}
          <section className="bg-zinc-900 border border-zinc-850 rounded-xl p-5 shadow-lg flex flex-col gap-4">
            <h2 className="font-semibold text-zinc-100 flex items-center gap-2 border-b border-zinc-800 pb-3">
              <Send className="w-4 h-4 text-emerald-400" />
              Invia Messaggio Test
            </h2>
            <form onSubmit={handleSendMessage} className="flex flex-col gap-3">
              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-zinc-400 font-medium">Numero Destinatario (con prefisso nazione)</label>
                <div className="relative">
                  <Phone className="w-4 h-4 absolute left-3 top-3 text-zinc-500" />
                  <input
                    type="text"
                    value={phoneNumber}
                    disabled={status.state !== "READY" && status.state !== "SCANNING_QR" && status.state !== "LOGGING_IN"}
                    onChange={(e) => setPhoneNumber(e.target.value)}
                    placeholder="E.g. 393471234567, 1555123456"
                    className="w-full bg-zinc-950 border border-zinc-800 placeholder-zinc-600 rounded-lg py-2.5 pl-9 pr-3 text-xs text-white focus:outline-none focus:border-emerald-500 disabled:opacity-50"
                  />
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <label className="text-[11px] text-zinc-400 font-medium font-mono">Messaggio di testo</label>
                <textarea
                  value={messageText}
                  disabled={status.state !== "READY" && status.state !== "SCANNING_QR" && status.state !== "LOGGING_IN"}
                  onChange={(e) => setMessageText(e.target.value)}
                  rows={3}
                  className="w-full bg-zinc-950 border border-zinc-800 placeholder-zinc-650 rounded-lg p-2.5 text-xs text-white focus:outline-none focus:border-emerald-500 resize-none disabled:opacity-50"
                />
              </div>

              <button
                type="submit"
                disabled={sendingMsg || (status.state !== "READY" && status.state !== "SCANNING_QR" && status.state !== "LOGGING_IN")}
                className="w-full bg-emerald-700 hover:bg-emerald-600 disabled:bg-zinc-800 hover:text-white disabled:text-zinc-600 py-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 disabled:cursor-not-allowed"
              >
                {sendingMsg ? (
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Send className="w-3.5 h-3.5" />
                )}
                Invia Messaggio via {status.engine || "Selezionato"}
              </button>

              {sendMessageStatus.msg && (
                <div className={`mt-1 text-[11px] p-2.5 rounded-lg border flex items-start gap-2 ${
                  sendMessageStatus.type === "success" 
                    ? "bg-emerald-950/30 border-emerald-900/50 text-emerald-400" 
                    : "bg-rose-950/30 border-rose-900/50 text-rose-400"
                }`}>
                  {sendMessageStatus.type === "success" ? <Check className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" /> : <AlertTriangle className="w-3.5 h-3.5 mt-0.5 flex-shrink-0" />}
                  <span>{sendMessageStatus.msg}</span>
                </div>
              )}
              {status.state !== "READY" && (
                <p className="text-[10px] text-zinc-500 leading-relaxed italic text-center">
                  * È consigliabile scansionare prima il QR ed attendere lo stato "READY" affinché l'invio vada a buon fine, sebbene Playwright proverà a navigare autonomamente!
                </p>
              )}
            </form>
          </section>

        </div>

        {/* RIGHT COLUMN: TERMINAL & VISUALIZATION (8 Cols) */}
        <div className="lg:col-span-8 flex flex-col gap-6">
          
          {/* TOP HALF: SCANNING WORKSPACE WITH MIRROR & QR */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            
            {/* MODULE 1: THE QR CODE PORT */}
            <section className="bg-zinc-900 border border-zinc-850 rounded-xl p-5 shadow-lg flex flex-col gap-4">
              <h2 className="font-semibold text-zinc-100 flex items-center gap-2 border-b border-zinc-800 pb-3">
                <QrCode className="w-4 h-4 text-amber-400" />
                Inquadra QR Code
              </h2>

              <div className="flex-1 flex flex-col items-center justify-center min-h-[250px] bg-zinc-950/50 rounded-xl border border-dashed border-zinc-800 p-4 relative overflow-hidden">
                {status.qrCode ? (
                  <div className="flex flex-col items-center gap-3">
                    <div className="bg-white p-3 rounded-lg shadow-2xl transition-transform hover:scale-105 duration-300">
                      <img src={status.qrCode} alt="WhatsApp Web QR Code" className="w-40 h-40 object-contain block" referrerPolicy="no-referrer" />
                    </div>
                    <span className="text-xs text-amber-400 font-mono font-bold animate-pulse flex items-center gap-1.5 mt-1">
                      <Activity className="w-3.5 h-3.5" /> READY TO SCAN FROM MOBILE
                    </span>
                    <p className="text-[11px] text-zinc-500 text-center max-w-[200px]">
                      Apri WhatsApp dal tuo smartphone → Dispositivi collegati → Collega un dispositivo.
                    </p>
                  </div>
                ) : status.state === "READY" ? (
                  <div className="text-center p-6 flex flex-col items-center gap-3">
                    <div className="w-16 h-16 bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 rounded-full flex items-center justify-center shadow-[0_0_20px_rgba(16,185,129,0.1)]">
                      <Check className="w-8 h-8" />
                    </div>
                    <div>
                      <h3 className="font-bold text-emerald-400 text-sm">Sessione Connessa!</h3>
                      <p className="text-xs text-zinc-400 mt-1">IL client di automazione è sincronizzato.</p>
                      {status.clientInfo && (
                        <div className="mt-3 bg-zinc-900 border border-zinc-800 rounded p-2 text-[11px] font-mono text-left inline-block">
                          {status.clientInfo.pushname && <div>👤 Nome: <span className="text-white">{status.clientInfo.pushname}</span></div>}
                          {status.clientInfo.platform && <div>🖳 Platform: <span className="text-white">{status.clientInfo.platform}</span></div>}
                        </div>
                      )}
                    </div>
                  </div>
                ) : status.state === "LAUNCHING" ? (
                  <div className="text-center p-6 flex flex-col items-center gap-3">
                    <RefreshCw className="w-8 h-8 text-cyan-400 animate-spin" />
                    <div>
                      <h3 className="font-semibold text-cyan-400 text-xs font-mono uppercase tracking-wider">Avvio in corso...</h3>
                      <p className="text-[11px] text-zinc-500 mt-1">Lancio del browser Chromium headless...</p>
                    </div>
                  </div>
                ) : (
                  <div className="text-center p-6 flex flex-col items-center gap-2.5 text-zinc-500">
                    <QrCode className="w-12 h-12 text-zinc-700" />
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-widest leading-normal">Ambiente Spento</h3>
                      <p className="text-[11px] text-zinc-500 mt-1 max-w-[200px] mx-auto">
                        Inizia una sessione a sinistra caricando Playwright o WhatsApp-Web.js per visualizzare qui il codice QR.
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </section>

            {/* MODULE 2: RECURSIVE SCREENSHOT MIRROR DEVISE */}
            <section className="bg-zinc-900 border border-zinc-850 rounded-xl p-5 shadow-lg flex flex-col gap-4">
              <h2 className="font-semibold text-zinc-100 flex items-center justify-between border-b border-zinc-800 pb-3">
                <span className="flex items-center gap-2">
                  <Tv className="w-4 h-4 text-teal-400" />
                  Live Viewport Mirror
                </span>
                <span className="text-[10px] bg-zinc-800 text-zinc-400 px-2 py-0.5 rounded font-mono">
                  {status.engine === EngineType.PLAYWRIGHT ? "Playwright Attivo" : "No Mirror"}
                </span>
              </h2>

              <div className="flex-1 flex flex-col items-center justify-center min-h-[250px] bg-zinc-950 rounded-xl border border-zinc-800 relative group overflow-hidden">
                {status.engine === EngineType.PLAYWRIGHT && status.screenshot ? (
                  <div className="relative w-full h-full flex flex-col justify-between p-1">
                    <img 
                      src={status.screenshot} 
                      alt="WhatsApp Web Live Viewport" 
                      className="w-full h-auto aspect-video object-contain rounded-lg border border-zinc-800 bg-zinc-900 block"
                      referrerPolicy="no-referrer"
                    />
                    <div className="absolute top-3 left-3 bg-zinc-950/80 backdrop-blur px-2.5 py-1 rounded text-[10px] font-mono text-zinc-400 border border-zinc-800 flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-teal-400 animate-pulse"></span>
                      LIVE SCREEN MONITOR
                    </div>
                  </div>
                ) : status.engine === EngineType.WHATSAPP_WEB_JS ? (
                  <div className="text-center p-6 flex flex-col items-center gap-3 text-zinc-500">
                    <Info className="w-10 h-10 text-zinc-700" />
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-widest">WWeb.js Attivo</h3>
                      <p className="text-[11px] text-zinc-500 mt-1 max-w-[200px] mx-auto">
                        Il motore whatsapp-web.js opera esclusivamente tramite socket API. Per visualizzare le schermate del browser live, seleziona il motore <strong>Playwright</strong>!
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="text-center p-6 flex flex-col items-center gap-2.5 text-zinc-500">
                    <Tv className="w-12 h-12 text-zinc-700" />
                    <div>
                      <h3 className="text-xs font-semibold text-zinc-400 uppercase tracking-widest">Nessun segnale visivo</h3>
                      <p className="text-[11px] text-zinc-500 mt-1 max-w-[220px] mx-auto">
                        Nessun browser virtuale avviato. Avvia il workflow <strong>Playwright</strong> per abilitare la cattura del monitor!
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </section>
          </div>

          {/* BOTTOM HALF: REAL-TIME CONSOLE SHELL ENGINE */}
          <section className="bg-zinc-900 border border-zinc-850 rounded-xl p-5 shadow-lg flex flex-col gap-3 flex-1 min-h-[300px]">
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2">
              <h2 className="font-semibold text-zinc-100 flex items-center gap-2">
                <Terminal className="w-4 h-4 text-teal-400" />
                Console Shell Output & Event Logger
              </h2>
              <span className="text-[10px] text-zinc-500 font-mono">
                Linee log caricate: {logs.length}
              </span>
            </div>

            <div className="flex-1 bg-zinc-950 rounded-lg p-4 font-mono text-xs overflow-y-auto leading-relaxed border border-zinc-850 min-h-[220px] max-h-[350px] shadow-inner">
              <div className="text-zinc-500 border-b border-zinc-900 pb-2 mb-2 italic">
                # WhatsApp Server Logs Terminal Emulator - Active polling initialized ok
              </div>
              
              {logs.length === 0 ? (
                <div className="text-zinc-600 italic">In attesa di eventi dal server... Avvia un motore per vedere cosa succede.</div>
              ) : (
                <div className="space-y-1">
                  {logs.map((log) => {
                    let textClass = "text-zinc-300";
                    if (log.level === "error") textClass = "text-rose-400";
                    if (log.level === "success") textClass = "text-emerald-400";
                    if (log.level === "warn") textClass = "text-amber-400";
                    
                    return (
                      <div key={log.id} className="flex items-start gap-2 hover:bg-zinc-900/60 p-0.5 rounded transition-colors group">
                        <span className="text-zinc-500 select-none text-[10px] mt-0.5">[{log.timestamp}]</span>
                        <span className={`flex-1 break-all ${textClass}`}>{log.message}</span>
                      </div>
                    );
                  })}
                  <div ref={logsEndRef} />
                </div>
              )}
            </div>

            <div className="text-[11px] text-zinc-500 flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-green-500"></span>
              <span>I log mostrano l'esatto output della shell. Puoi copiare ed incollarlo per analizzare i comportamenti del browser Playwright.</span>
            </div>
          </section>

        </div>

      </main>

      {/* FOOTER */}
      <footer className="border-t border-zinc-900 bg-zinc-950 py-6 px-6 mt-12 text-center text-xs text-zinc-500 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <span>Google AI Studio Applet • Sviluppato in React 19 + Esbuild compiler</span>
        </div>
        <div className="flex items-center gap-4 justify-center">
          <span className="text-[10px] font-mono text-zinc-600">Built using native Chromium Drivers</span>
        </div>
      </footer>
    </div>
  );
}
