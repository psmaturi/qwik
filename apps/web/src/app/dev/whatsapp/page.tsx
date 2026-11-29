"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { List, RotateCcw, Send } from "lucide-react";
import { Button, Field, Input, Logo, cx } from "@/components/ui";
import { ApiError, api } from "@/lib/api";

interface ChatEntry {
  id: string;
  direction: "in" | "out";
  at: string;
  text: string;
  buttons?: { id: string; title: string }[];
  list?: { button: string; rows: { id: string; title: string; description?: string }[] };
}

/**
 * Development WhatsApp simulator. Every message goes through the real webhook
 * pipeline (signed Meta-format payload → de-duplication → worker → bot), so
 * this is the same flow customers get on a real phone.
 */
export default function WhatsAppSimulator() {
  const [phone, setPhone] = useState("+91 98765 43210");
  const [name, setName] = useState("Asha Verma");
  const [code, setCode] = useState("BR-DEMO");
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [text, setText] = useState("");
  const [openList, setOpenList] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [info, setInfo] = useState<{ messagingProvider: string } | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const digits = phone.replace(/\D/g, "");

  useEffect(() => {
    api<{ messagingProvider: string }>("/dev/info", { auth: false })
      .then(setInfo)
      .catch(() => setError("The simulator is turned off on this server (ENABLE_DEV_TOOLS)."));
  }, []);

  const poll = useCallback(async () => {
    if (digits.length < 8) return;
    try {
      const r = await api<{ messages: ChatEntry[] }>(`/dev/whatsapp/${digits}`, { auth: false });
      setMessages((prev) => (prev.length === r.messages.length && prev.at(-1)?.id === r.messages.at(-1)?.id ? prev : r.messages));
    } catch {
      /* keep last state */
    }
  }, [digits]);

  useEffect(() => {
    void poll();
    const t = setInterval(() => void poll(), 800);
    return () => clearInterval(t);
  }, [poll]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length]);

  async function send(body: { text?: string; replyId?: string; replyTitle?: string }) {
    setSending(true);
    setError(null);
    setOpenList(null);
    try {
      await api("/dev/whatsapp/send", { method: "POST", auth: false, body: { from: digits, profileName: name, ...body } });
      await poll();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Couldn't send.");
    } finally {
      setSending(false);
    }
  }

  async function reset() {
    await api(`/dev/whatsapp/${digits}`, { method: "DELETE", auth: false });
    setMessages([]);
  }

  const lastOut = [...messages].reverse().find((m) => m.direction === "out");

  return (
    <div className="grid min-h-dvh grid-cols-[minmax(0,1fr)] lg:grid-cols-[360px_minmax(0,1fr)]">
      <aside className="flex flex-col gap-6 border-line bg-surface p-6 lg:border-r">
        <Logo />
        <div>
          <h1 className="font-board text-2xl font-extrabold">WhatsApp simulator</h1>
          <p className="mt-2 text-[15px] text-muted">
            Test the bot without a phone. Messages go through the real webhook, worker and bot.
            {info && (
              <>
                {" "}
                Sending through: <span className="font-bold text-ink">{info.messagingProvider === "dev-outbox" ? "simulator outbox" : "real WhatsApp"}</span>.
              </>
            )}
          </p>
        </div>
        <Field label="Your phone number" htmlFor="sim-phone" hint="Use a different number to be a different customer.">
          <Input id="sim-phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
        </Field>
        <Field label="WhatsApp profile name" htmlFor="sim-name">
          <Input id="sim-name" value={name} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Branch code on the QR" htmlFor="sim-code">
          <Input id="sim-code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
        </Field>
        <Button variant="go" onClick={() => void send({ text: `JOIN ${code}` })} loading={sending}>
          Scan the QR code
        </Button>
        <Button variant="ghost" onClick={() => void reset()}>
          <RotateCcw className="size-4" aria-hidden />
          Clear this chat
        </Button>
        {error && <p className="text-sm font-bold text-stop">{error}</p>}
      </aside>

      <main className="flex justify-center bg-paper p-4 sm:p-8">
        <div className="flex h-[min(820px,calc(100dvh-4rem))] w-full max-w-[400px] flex-col overflow-hidden rounded-[28px] border-8 border-ink bg-[#ece9e2] shadow-xl">
          <div className="flex items-center gap-3 bg-ink px-4 py-3 text-white">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/brand/qwik-whatsapp-profile.svg" alt="" className="size-9 rounded-full" />
            <div>
              <p className="font-bold leading-tight">Qwik</p>
              <p className="text-xs text-white/70">Business account</p>
            </div>
          </div>

          <div className="flex-1 space-y-2 overflow-y-auto px-3 py-4" aria-live="polite">
            {messages.length === 0 && <p className="mx-auto mt-10 max-w-[26ch] text-center text-sm text-muted">Tap “Scan the QR code” to start, or type HI.</p>}
            {messages.map((m) => (
              <div key={m.id} className={cx("flex", m.direction === "in" ? "justify-end" : "justify-start")}>
                <div className={cx("max-w-[85%] rounded-xl px-3 py-2 text-[14.5px] shadow-sm", m.direction === "in" ? "bg-[#d9f7c8]" : "bg-white")}>
                  <p className="whitespace-pre-wrap break-words">{renderBold(m.text)}</p>
                  <p className="mt-1 text-right text-[11px] text-muted">{new Date(m.at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</p>
                  {m.buttons && m.buttons.length > 0 && (
                    <div className="-mx-3 mt-1 border-t border-line-2">
                      {m.buttons.map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          disabled={m.id !== lastOut?.id || sending}
                          onClick={() => void send({ replyId: b.id, replyTitle: b.title })}
                          className="block w-full cursor-pointer border-b border-line-2 py-2 text-center font-bold text-info last:border-0 disabled:cursor-default disabled:text-muted"
                        >
                          {b.title}
                        </button>
                      ))}
                    </div>
                  )}
                  {m.list && (
                    <div className="-mx-3 mt-1 border-t border-line-2">
                      <button
                        type="button"
                        disabled={m.id !== lastOut?.id}
                        onClick={() => setOpenList(openList === m.id ? null : m.id)}
                        className="flex w-full cursor-pointer items-center justify-center gap-2 py-2 font-bold text-info disabled:cursor-default disabled:text-muted"
                      >
                        <List className="size-4" aria-hidden />
                        {m.list.button}
                      </button>
                      {openList === m.id && (
                        <ul className="border-t border-line-2">
                          {m.list.rows.map((r) => (
                            <li key={r.id}>
                              <button type="button" onClick={() => void send({ replyId: r.id, replyTitle: r.title })} className="block w-full cursor-pointer px-3 py-2 text-left hover:bg-line-2">
                                <span className="block font-bold">{r.title}</span>
                                {r.description && <span className="block text-xs text-muted">{r.description}</span>}
                              </button>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))}
            <div ref={bottom} />
          </div>

          <form
            className="flex gap-2 bg-[#f6f4ef] p-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (!text.trim()) return;
              void send({ text: text.trim() });
              setText("");
            }}
          >
            <label htmlFor="sim-text" className="sr-only">
              Message
            </label>
            <input id="sim-text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message" className="h-11 flex-1 rounded-full border border-line bg-white px-4" />
            <button type="submit" aria-label="Send" disabled={sending} className="grid size-11 cursor-pointer place-items-center rounded-full bg-go text-white disabled:opacity-50">
              <Send className="size-4" aria-hidden />
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}

/** WhatsApp-style *bold* rendering. */
function renderBold(text: string) {
  return text.split(/(\*[^*\n]+\*)/g).map((part, i) =>
    part.startsWith("*") && part.endsWith("*") && part.length > 2 ? (
      <strong key={i}>{part.slice(1, -1)}</strong>
    ) : (
      <span key={i}>{part.replace(/_([^_\n]+)_/g, "$1")}</span>
    ),
  );
}
