"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Layers, Pause, Play, Square, Terminal, Zap } from "lucide-react";

const EXTRACTOR_URL = process.env.NEXT_PUBLIC_EXTRACTOR_URL ?? "http://127.0.0.1:8002";

const xf = (path: string, init?: RequestInit) => fetch(`${EXTRACTOR_URL}${path}`, init);

const pageNum = (v: string) => { const n = parseInt(v, 10); return n > 0 ? n : null; };

type Stat = { total: number; with_website: number; with_email: number; with_phone: number; with_license: number };
const EMPTY: Stat = { total: 0, with_website: 0, with_email: 0, with_phone: 0, with_license: 0 };

export function DirectoryExtractor({ onSendEmails, onRunningChange }: {
  onSendEmails?: (list: string, count: number, category: string) => void;
  onRunningChange?: (running: boolean, url: string) => void;
}) {
  const [url, setUrl] = useState("");
  const [fast, setFast] = useState(true);
  const [pageFrom, setPageFrom] = useState("");
  const [pageTo, setPageTo] = useState("");
  const [running, setRunning] = useState(false);
  const [paused, setPaused] = useState(false);
  const [done, setDone] = useState(false);
  const [progress, setProgress] = useState(0);
  const [stats, setStats] = useState<Stat>(EMPTY);
  const [logs, setLogs] = useState<string[]>([]);
  const logOff = useRef(0);
  const pollId = useRef<ReturnType<typeof setInterval> | null>(null);
  const logEnd = useRef<HTMLLIElement | null>(null);

  const stopPoll = () => { if (pollId.current) { clearInterval(pollId.current); pollId.current = null; } };
  useEffect(() => stopPoll, []);

  // On mount, check if an extraction is already running on the backend (user navigated away and came back)
  useEffect(() => {
    (async () => {
      try {
        const sRes = await xf("/api/status");
        const s = await sRes.json();
        if (s.status === "running" || s.status === "paused") {
          setRunning(true);
          setPaused(s.status === "paused");
          setProgress(s.progress ?? 0);
          if (s.stats) setStats(s.stats);
          if (s.url) setUrl(s.url);
          if (typeof s.fast === "boolean") setFast(s.fast);
          onRunningChange?.(true, s.url || "");
          const lRes = await xf("/api/logs?after=0");
          const l = await lRes.json();
          if (l.logs?.length) { setLogs(l.logs); logOff.current = l.total; }
          pollId.current = setInterval(poll, 1200);
        }
      } catch {}
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const poll = useCallback(async () => {
    try {
      const [sRes, lRes] = await Promise.all([
        xf("/api/status"),
        xf(`/api/logs?after=${logOff.current}`),
      ]);
      const s = await sRes.json();
      const l = await lRes.json();
      setProgress(s.progress ?? 0);
      if (s.stats) setStats(s.stats);
      if (l.logs?.length) { setLogs((p) => [...p, ...l.logs]); logOff.current = l.total; }
      setPaused(s.status === "paused");
      if (s.status !== "running" && s.status !== "paused") { setRunning(false); setDone(s.status === "done"); stopPoll(); onRunningChange?.(false, url); }
    } catch {}
  }, []);

  useEffect(() => { logEnd.current?.scrollIntoView({ behavior: "smooth" }); }, [logs]);

  // Auto-launch when extraction finishes and emails were found
  useEffect(() => {
    if (!done || !stats.with_email || !onSendEmails) return;
    (async () => {
      try {
        const r = await xf("/api/results");
        const d = await r.json();
        const lines: string[] = (d.results ?? []).flatMap((rec: Record<string, unknown>) => {
          const emails = (rec.emails as string[] | undefined) ?? (rec.email ? [rec.email as string] : []);
          // The scraped name is the company's, not a person's: "email,,Company" (separators in it would split the line)
          const company = ((rec.name as string) || "").replace(/[,;\t\r\n]/g, " ").trim();
          return emails.map((e) => `${e},,${company}`);
        });
        onSendEmails(lines.join("\n"), lines.length, "");
      } catch {}
    })();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [done]);

  const start = async () => {
    if (!url.trim()) return;
    const from = pageNum(pageFrom), to = pageNum(pageTo);
    if (from && to && from > to) { setLogs(["The From page must be less than or equal to the To page."]); return; }
    setLogs([]); logOff.current = 0; setProgress(0); setStats(EMPTY); setRunning(true); setPaused(false); setDone(false);
    onRunningChange?.(true, url.trim());
    try {
      const res = await xf("/api/extract", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), fast, max_pages: to, start_page: from }),
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        setLogs([typeof body.detail === "string" ? body.detail : "Could not start the extraction."]);
        setRunning(false); onRunningChange?.(false, url.trim());
        return;
      }
      pollId.current = setInterval(poll, 1200);
    } catch { setRunning(false); onRunningChange?.(false, url.trim()); }
  };

  const stop = async () => {
    try { await xf("/api/stop", { method: "POST" }); } catch {}
    onRunningChange?.(false, url.trim());
  };

  const togglePause = async () => {
    try {
      const res = await xf(paused ? "/api/resume" : "/api/pause", { method: "POST" });
      if (res.ok) setPaused(!paused);
    } catch {}
  };

  return (
    <div className="dx">
      <div className="dx-controls">
        <label className="ag-field">
          <span className="ag-label">Directory URL</span>
          <input className="input" type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)}
            disabled={running} placeholder="https://www.theconstructionusa.com/directory/?region=texas" />
        </label>

        <div className="dx-row">
          <div className="ag-source dx-modes" role="radiogroup" aria-label="Extraction mode">
            <button type="button" role="radio" aria-checked={fast} className={fast ? "is-on" : ""}
              onClick={() => setFast(true)} disabled={running}>
              <Zap size={16} aria-hidden="true" />
              <span><strong>Fast Mode</strong><em>Name, website, email, phone</em></span>
            </button>
            <button type="button" role="radio" aria-checked={!fast} className={!fast ? "is-on" : ""}
              onClick={() => setFast(false)} disabled={running}>
              <Layers size={16} aria-hidden="true" />
              <span><strong>Deep Mode</strong><em>All data + website crawl for emails</em></span>
            </button>
          </div>

          <div className="dx-range" role="group" aria-label="Pages to extract">
            <label className="dx-pages">
              <span className="ag-label">From page</span>
              <input className="input" type="number" min={1} inputMode="numeric" value={pageFrom} placeholder="1"
                disabled={running} onChange={(e) => setPageFrom(e.target.value)} />
            </label>
            <label className="dx-pages">
              <span className="ag-label">To page</span>
              <input className="input" type="number" min={1} inputMode="numeric" value={pageTo} placeholder="All"
                disabled={running} onChange={(e) => setPageTo(e.target.value)} />
            </label>
          </div>
        </div>

        <div className="dx-actions">
          <button type="button" className={`ag-launch${running ? " dx-stop" : ""}`}
            onClick={running ? stop : start} disabled={!running && !url.trim()}>
            {running
              ? <><Square size={16} aria-hidden="true" /> Stop</>
              : <><Zap size={16} aria-hidden="true" /> Start Extraction</>}
          </button>
          {running && (
            <button type="button" className="ag-launch dx-pause" onClick={togglePause}>
              {paused
                ? <><Play size={16} aria-hidden="true" /> Resume</>
                : <><Pause size={16} aria-hidden="true" /> Pause</>}
            </button>
          )}
        </div>
      </div>

      {logs.length > 0 && (
        <div className="dx-results">
          <ul className="dx-stats" role="list">
            <li><strong>{stats.with_website}</strong><span>Websites</span></li>
            <li><strong>{stats.with_email}</strong><span>Emails</span></li>
            <li><strong>{stats.with_phone}</strong><span>Phones</span></li>
            <li><strong>{stats.with_license}</strong><span>Licenses</span></li>
            <li><strong>{stats.total}</strong><span>Total</span></li>
          </ul>

          {running && (
            <div className="dx-progress">
              <div className="dx-bar"><i style={{ width: `${Math.max(progress, 1)}%` }} /></div>
              <span className="dx-pct">{Math.round(progress)}%</span>
            </div>
          )}

          <div className="ag-panel ag-term">
            <div className="ag-panel-head">
              <span><Terminal size={15} aria-hidden="true" /> Activity</span>
              {running && <span className="ag-live"><i className={`ag-dot${paused ? "" : " is-live"}`} aria-hidden="true" /> {paused ? "Paused" : "Live"}</span>}
            </div>
            <ol className="ag-log" aria-live="polite">
              {logs.map((line, i) => (
                <li key={i}><time>--</time><span>{line}</span></li>
              ))}
              <li ref={logEnd} style={{ height: 0 }} aria-hidden="true" />
            </ol>
          </div>
        </div>
      )}
    </div>
  );
}
