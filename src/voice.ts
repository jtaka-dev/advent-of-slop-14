// Voice command recognition via the Web Speech API.

export type Command =
  | 'start'
  | 'restart'
  | 'gas'
  | 'brake'
  | 'stop'
  | 'left'
  | 'right'
  | 'straight'
  | 'boost';

type Recognition = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { resultIndex: number; results: { length: number; [i: number]: { isFinal: boolean; 0: { transcript: string } } } }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

const KEYWORDS: [RegExp, Command][] = [
  [/\b(restart|reset|start over)\b/, 'restart'],
  [/\b(start|begin|race)\b/, 'start'],
  [/\b(gas|accelerate|go|faster|speed)\b/, 'gas'],
  [/\b(brake|slow)\b/, 'brake'],
  [/\b(stop|halt)\b/, 'stop'],
  [/\b(left)\b/, 'left'],
  [/\b(right)\b/, 'right'],
  [/\b(straight|center|middle)\b/, 'straight'],
  [/\b(boost|nitro|turbo)\b/, 'boost'],
];

export function parseCommand(text: string): Command | null {
  const t = text.toLowerCase();
  for (const [re, cmd] of KEYWORDS) if (re.test(t)) return cmd;
  return null;
}

export class Voice {
  supported: boolean;
  listening = false;
  private rec: Recognition | null = null;
  private wantListening = false;

  constructor(
    public onCommand: (cmd: Command, heard: string) => void,
    public onHeard: (text: string, isFinal: boolean) => void,
  ) {
    const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
    const Ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    this.supported = Ctor !== undefined;
    if (Ctor === undefined) return;
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';
    rec.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i]!;
        const text = r[0]!.transcript;
        this.onHeard(text, r.isFinal);
        if (r.isFinal) {
          const cmd = parseCommand(text);
          if (cmd !== null) this.onCommand(cmd, text.trim());
        }
      }
    };
    rec.onend = () => {
      // Chrome ends recognition after silence; restart while the user wants it on.
      if (this.wantListening) {
        try {
          rec.start();
        } catch {
          /* already started */
        }
      } else {
        this.listening = false;
      }
    };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') this.wantListening = false;
    };
    this.rec = rec;
  }

  listen() {
    this.wantListening = true;
    if (this.rec === null || this.listening) return;
    try {
      this.rec.start();
      this.listening = true;
    } catch {
      /* already started */
    }
  }

  mute() {
    this.wantListening = false;
    this.rec?.stop();
    this.listening = false;
  }
}