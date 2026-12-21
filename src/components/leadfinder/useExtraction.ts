import { useCallback, useEffect, useRef, useState } from "react";
import { type AgentRun, call, send } from "@/lib/leadFinderApi";
import { parseRecipients } from "./recipients";

const EXTRACTOR_URL = process.env.NEXT_PUBLIC_EXTRACTOR_URL ?? "http://127.0.0.1:8002";
export const xf = (path: string, init?: RequestInit) => fetch(`${EXTRACTOR_URL}${path}`, init);

const KEY = "lf-extraction";
const LIVE_MS = 4000;
const IDLE_MS = 30_000;

/** The extraction this browser started. Kept in localStorage so a refresh or another page doesn't lose it. */
type Tracked = { id: string; url: string; emailLimit: number; failed?: string };
export type LiveExtraction = { url: string; progress: number; paused: boolean };

const read = (): Tracked | null => {
  try { return JSON.parse(localStorage.getItem(KEY) ?? "null"); } catch { return null; }
};
const write = (t: Tracked | null) => {
  try { if (t) localStorage.setItem(KEY, JSON.stringify(t)); else localStorage.removeItem(KEY); } catch {}
};

/** What to do about a tracked extraction, given the extractor's status */
export function nextStep(t: Tracked | null, s: { status: string; batch_id?: string }): "none" | "lost" | "launch" | "failed" | "forget" {
  if (!t || t.failed) return "none";
  if (s.batch_id !== t.id) return "lost";
  if (s.status === "done") return "launch";
  if (s.status === "error") return "failed";
  return s.status === "stopped" ? "forget" : "none";
}

async function launch(emailLimit: number): Promise<{ run?: AgentRun; count: number; error?: string }> {
  const d = await (await xf("/api/results")).json();
  const lines: string[] = (d.results ?? []).flatMap((rec: { name?: string; email?: string; emails?: string[] }) => {
    // The scraped name is the company's, not a person's: "email,,Company" (separators in it would split the line)
    const company = (rec.name ?? "").replace(/[,;\t\r\n]/g, " ").trim();
    return (rec.emails ?? (rec.email ? [rec.email] : [])).map((e) => `${e},,${company}`);
  });
  const recipients = parseRecipients(lines.join("\n"));
  if (!recipients.length) return { count: 0, error: "No email addresses were found, so there was nobody to write to." };
  const res = await call<AgentRun>("/agent/runs", send("POST", {
    mode: "bulk", recipients, subject: "", message: "", by_category: true, forced_category: "", email_limit: emailLimit,
  }));
  return res.data ? { run: res.data, count: recipients.length } : { count: recipients.length, error: res.error ?? "The agent couldn't start." };
}

/** Follows the directory extraction from any page: shows it live, starts its sending agent when it's done, says why when it fails */
export function useExtraction(onLaunched: (runId: string, count: number) => void) {
  const [live, setLive] = useState<LiveExtraction | null>(null);
  const [failed, setFailed] = useState<{ url: string; reason: string } | null>(null);
  const launched = useRef(onLaunched);
  useEffect(() => { launched.current = onLaunched; });

  const check = useCallback(async () => {
    try {
      const t = read();
      const s = await (await xf("/api/status")).json();
      if (read()?.id !== t?.id) return; // another extraction was started meanwhile: this answer is about the old one
      const fail = (reason: string) => { if (t) { write({ ...t, failed: reason }); setFailed({ url: t.url, reason }); } };
      const step = nextStep(t, s);
      if (step === "launch" && t) {
        write(null); // claimed before anything is awaited, so a second tab or poll can't start it twice
        const r = await launch(t.emailLimit).catch(() => ({ count: 0, run: undefined, error: "Couldn't start the sending agent. Check your connection." }));
        if (r.run) launched.current(r.run.id, r.count);
        else fail(r.error ?? "The agent couldn't start.");
      } else if (step === "failed") {
        const l = await (await xf("/api/logs?after=0")).json();
        fail((l.logs ?? []).at(-1)?.trim() || "The extraction failed.");
      } else if (step === "lost") fail("The extractor restarted or began another job before this one was finished. Start it again.");
      else if (step === "forget") write(null);
      else setFailed(t?.failed ? { url: t.url, reason: t.failed } : null);
      setLive(s.status === "running" || s.status === "paused" ? { url: s.url, progress: s.progress ?? 0, paused: s.status === "paused" } : null);
    } catch {} // extractor unreachable: the next check tries again
  }, []);

  const isLive = !!live;
  useEffect(() => {
    const first = setTimeout(check, 0);
    const t = setInterval(check, isLive ? LIVE_MS : IDLE_MS);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [check, isLive]);

  const track = useCallback((id: string, url: string, emailLimit: number) => { write({ id, url, emailLimit }); setFailed(null); check(); }, [check]);
  const setEmailLimit = useCallback((n: number) => { const t = read(); if (t && !t.failed) write({ ...t, emailLimit: n }); }, []);
  const dismiss = useCallback(() => { write(null); setFailed(null); }, []);
  return { live, failed, track, setEmailLimit, dismiss };
}
export type Extraction = ReturnType<typeof useExtraction>;
