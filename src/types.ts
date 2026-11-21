export enum EngineType {
  PLAYWRIGHT = "playwright",
  WHATSAPP_WEB_JS = "whatsapp-web.js"
}

export interface SessionLog {
  id: string;
  timestamp: string;
  level: "info" | "warn" | "error" | "success";
  message: string;
}

export interface SessionStatus {
  active: boolean;
  engine: EngineType | null;
  state: "STOPPED" | "LAUNCHING" | "SCANNING_QR" | "LOGGING_IN" | "READY" | "ERROR";
  qrCode: string | null; // DataURL or text
  qrValue: string | null; // Raw string value of QR
  screenshot: string | null; // Base64 JPEG string
  lastUpdate: string;
  errorMsg: string | null;
  autoResponderActive: boolean;
  autoReplyMessage: string;
  autoReplyCount: number;
  clientInfo?: {
    pushname?: string;
    platform?: string;
    battery?: number;
  };
}

export interface MessageRequest {
  phone: string;
  text: string;
}
