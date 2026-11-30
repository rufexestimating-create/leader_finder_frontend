"use client";

import React, { useState } from "react";
import { Gauge, Inbox, Mail, MessageSquareText, Minus, Plus, RotateCcw, SlidersHorizontal, Trash2, UserSearch } from "lucide-react";
import {
  COMPANY_TYPES,
  DEFAULT_ROLES,
  DEFAULT_SETTINGS,
  type FinderSettings,
  type LineTemplate,
  MESSAGE_CATEGORIES,
  SAMPLE_CATEGORY_MESSAGES,
  TEMPLATE_VARIABLES,
  type ToolId,
  fillTemplate,
} from "@/lib/leadFinder";
import type { ConfirmRequest } from "@/components/dashboard/ConfirmDialog";
import { Pagination, usePagination } from "@/components/dashboard/Pagination";
import type { Mailbox } from "@/lib/leadFinderApi";
import { ChipInput } from "./Chips";
import { Select } from "./Dropdown";
import { MailboxSettings } from "./MailboxSettings";
import { ToolKeys } from "./ToolKeys";

/** The company each template is tried on, so you can see how a line reads */
const EXAMPLE = { name: "Saffron Line Architects", city: "Lahore", industry: "Architecture", foundedYear: 2009, rating: 4.8, reviews: 126 };
const EXAMPLE_NO_RATING = { ...EXAMPLE, name: "Indus Build Co.", city: "Karachi", industry: "Construction", foundedYear: 1998, rating: null, reviews: null };
const MAX_TEMPLATES = 8;
const ROLE_SUGGESTIONS = ["Owner", "President", "CEO", "Estimator", "Chief Estimator", "Preconstruction Manager", "Project Manager", "Operations Manager", "Business Development", "Principal", "Partner"];
const ROLE_GROUPS = [{ id: "default", label: "Any company" }, ...COMPANY_TYPES.filter((t) => t.id !== "other").map((t) => ({ id: t.id, label: t.label }))];
const SPEEDS: [number, string][] = [[1, "Slow"], [2, "Balanced"], [3, "Fast"], [5, "Fastest"]];
const clampDaily = (n: number) => Math.min(500, Math.max(1, Math.round(n)));
const same = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x, i) => x === b[i]);

export type SettingsSection = "people" | "mailbox" | "messages" | "lines" | "limits" | "advanced";
type Section = SettingsSection;

/** Everything a non-technical user changes day to day, one topic at a time */
export function FinderSettingsPanel({
  settings,
  toolStatus,
  onSave,
  notify,
  confirm,
  onKeysChanged,
  mailbox,
  onMailbox,
  initialSection = "people",
  onSection,
}: {
  settings: FinderSettings;
  toolStatus: Record<ToolId, { connected: boolean; on: boolean }>;
  onSave: (s: FinderSettings) => void;
  notify: (msg: string, isError?: boolean) => void;
  confirm: (r: ConfirmRequest) => void;
  onKeysChanged: () => void;
  mailbox: Mailbox | null;
  onMailbox: (mb: Mailbox) => void;
  initialSection?: SettingsSection;
  onSection?: (s: SettingsSection) => void;
}) {
  const withSamples = (s: FinderSettings): FinderSettings => {
    const filled = { ...s.categoryMessages };
    for (const c of MESSAGE_CATEGORIES) filled[c.id] = SAMPLE_CATEGORY_MESSAGES[c.id];
    return { ...s, categoryMessages: filled };
  };
  const [draft, setDraft] = useState<FinderSettings>(() => withSamples(settings));
  // When the saved settings change (after Save or a reload), start the draft from them again
  const [base, setBase] = useState(settings);
  if (base !== settings) {
    setBase(settings);
    setDraft(withSamples(settings));
  }
  const [tried, setTried] = useState(false);
  const [section, setSectionState] = useState<Section>(initialSection);
  const setSection = (s: Section) => {
    setSectionState(s);
    onSection?.(s);
  };
  const [roleType, setRoleType] = useState("default");
  const [openCats, setOpenCats] = useState<string[]>([]);
  const catPager = usePagination(MESSAGE_CATEGORIES, "messages", 5);
  const allPageCatsOpen = catPager.pageItems.every((c) => openCats.includes(c.id));
  const toggleCat = (id: string) =>
    setOpenCats((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const set = <K extends keyof FinderSettings>(k: K, v: FinderSettings[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const setCat = (id: string, patch: Partial<{ subject: string; message: string }>) =>
    set("categoryMessages", { ...draft.categoryMessages, [id]: { ...(draft.categoryMessages[id] ?? { subject: "", message: "" }), ...patch } });
  const catsSet = MESSAGE_CATEGORIES.filter((c) => draft.categoryMessages[c.id]?.message?.trim()).length;
  const setTemplate = (id: string, patch: Partial<LineTemplate>) => set("templates", draft.templates.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  const dirty = JSON.stringify(draft) !== JSON.stringify(settings);
  const noRoles = !draft.roles.default?.length;
  const roleList = draft.roles[roleType] ?? [];
  const toolList: ToolId[] = ["hunter", "verifier", "serper", "ai", "apollo", "pdl"];
  const connectedTools = toolList.filter((t) => toolStatus[t].connected).length;
  const activeLines = draft.templates.filter((t) => t.enabled && t.text.trim()).length;

  const sections: { id: Section; icon: React.ReactNode; title: string; sub: string }[] = [
    { id: "people", icon: <UserSearch size={18} />, title: "Who to look for", sub: `${draft.roles.default?.length ?? 0} job titles` },
    { id: "mailbox", icon: <Inbox size={18} />, title: "Your mailbox", sub: mailbox?.connected ? mailbox.email ?? "Connected" : "Not connected" },
    { id: "messages", icon: <Mail size={18} />, title: "Category messages", sub: catsSet ? `${catsSet} of ${MESSAGE_CATEGORIES.length} written` : "Without enrichment" },
    { id: "lines", icon: <MessageSquareText size={18} />, title: "Personal lines", sub: `${activeLines} in use` },
    { id: "limits", icon: <Gauge size={18} />, title: "Daily limits", sub: `${draft.dailyLimit} a day, ${draft.atOnce} at once` },
    { id: "advanced", icon: <SlidersHorizontal size={18} />, title: "Connect your tools", sub: toolStatus.hunter.connected ? `${connectedTools} of ${toolList.length} connected` : "Hunter key needed" },
  ];

  const save = () => {
    setTried(true);
    if (noRoles) {
      setSection("people");
      setRoleType("default");
      return;
    }
    onSave({ ...draft, templates: draft.templates.filter((t) => t.text.trim()) });
    setTried(false);
  };

  const saveCategory = (id: string) => {
    const updated = draft.categoryMessages[id] ?? { subject: "", message: "" };
    onSave({
      ...settings,
      categoryMessages: {
        ...settings.categoryMessages,
        [id]: updated,
      },
    });
  };


  return (
    <div className="lf-set">
      <aside className="lf-set-nav" aria-label="Settings sections">
        <span className="lf-dash-eyebrow">Settings</span>
        <ul>
          {sections.map((s) => (
            <li key={s.id}>
              <button type="button" className={section === s.id ? "active" : ""} aria-current={section === s.id ? "true" : undefined} onClick={() => setSection(s.id)}>
                <span className="lf-set-nav-icon" aria-hidden="true">{s.icon}</span>
                <span className="lf-set-nav-text">
                  <strong>{s.title}</strong>
                  <span>{s.sub}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="lf-set-reset" onClick={() => setDraft(DEFAULT_SETTINGS)}>
          <RotateCcw size={14} aria-hidden="true" /> Reset everything to defaults
        </button>
      </aside>

      <div key={section} className="card lf-set-panel">
        {section === "people" && (
          <>
            <header className="lf-set-head">
              <h3>Who to look for</h3>
              <p>The job titles we search for at each company, most important first.</p>
            </header>
            <label className="field lf-set-narrow">
              <span className="field-label">Kind of company</span>
              <Select value={roleType} onChange={setRoleType}
                options={ROLE_GROUPS.map((g) => ({ value: g.id, label: `${g.label} (${draft.roles[g.id]?.length ?? 0})` }))} />
              <span className="field-hint">Start with &ldquo;Any company&rdquo;. Change a specific kind only if it needs different people.</span>
            </label>
            <ChipInput
              key={roleType}
              id="lf-roles"
              label="Job titles"
              values={roleList}
              onChange={(v) => set("roles", { ...draft.roles, [roleType]: v })}
              placeholder="Type a title and press Enter"
              suggestions={ROLE_SUGGESTIONS}
              hint={
                <>
                  {roleType !== "default" && !roleList.length ? "Empty, so the “Any company” list is used. " : ""}
                  {DEFAULT_ROLES[roleType] && !same(roleList, DEFAULT_ROLES[roleType]) && (
                    <button type="button" className="link-btn" onClick={() => set("roles", { ...draft.roles, [roleType]: DEFAULT_ROLES[roleType] })}>
                      Reset this list
                    </button>
                  )}
                </>
              }
            />
            {tried && noRoles && <span className="lf-error" role="alert">Add at least one job title for &ldquo;Any company&rdquo;.</span>}
          </>
        )}

        {section === "mailbox" && (
          <>
            <header className="lf-set-head">
              <h3>Your mailbox</h3>
              <p>The address your emails are sent from. A copy of each goes to its Sent folder, and replies arrive in its inbox.</p>
            </header>
            <MailboxSettings mailbox={mailbox} onChange={onMailbox} notify={notify} confirm={confirm} />
          </>
        )}

        {section === "messages" && (
          <>
            <header className="lf-set-head">
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "0.75rem", flexWrap: "wrap" }}>
                <h3>Category messages <span className="lf-set-count">{catsSet} of {MESSAGE_CATEGORIES.length} written</span></h3>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => {
                    const ids = catPager.pageItems.map((c) => c.id);
                    setOpenCats((prev) =>
                      allPageCatsOpen ? prev.filter((x) => !ids.includes(x)) : Array.from(new Set([...prev, ...ids]))
                    );
                  }}
                >
                  {allPageCatsOpen ? "Collapse all" : "Show all messages"}
                </button>
              </div>
              <p>The email sent <strong>without enrichment</strong>, one per kind of company. The agent picks the matching message for each company it finds — by the kind you chose, or by the company&apos;s name for a directory. Anything left blank falls back to your default message.</p>
            </header>
            <ul className="lf-cats">
              {catPager.pageItems.map((c) => {
                const m = draft.categoryMessages[c.id] ?? { subject: "", message: "" };
                const savedM = settings.categoryMessages[c.id] ?? { subject: "", message: "" };
                const catDirty = m.subject !== savedM.subject || m.message !== savedM.message;
                const written = !!m.message.trim();
                const open = openCats.includes(c.id);
                return (
                  <li key={c.id} className={open ? "is-open" : undefined}>
                    <button type="button" className="lf-cat-head" aria-expanded={open} onClick={() => toggleCat(c.id)}>
                      <span className="lf-cat-name">{c.label}</span>
                      <span className={`lf-cat-badge${written ? " is-set" : ""}`}>{written ? "Written" : "Not set"}</span>
                      <Plus size={16} className="lf-cat-chevron" aria-hidden="true" />
                    </button>
                    {open && (
                      <div className="lf-cat-body">
                        <label className="ag-field">
                          <span className="field-label">Subject</span>
                          <input className="input" value={m.subject} maxLength={200}
                            onChange={(e) => setCat(c.id, { subject: e.target.value })} placeholder="e.g. Drafting support for {{company}}" />
                        </label>
                        <label className="ag-field">
                          <span className="field-label">Message</span>
                          <textarea className="input textarea" rows={9} value={m.message} maxLength={5000}
                            onChange={(e) => setCat(c.id, { message: e.target.value })} placeholder="{{greeting}}&#10;&#10;Write the message for this kind of company." />
                        </label>
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem", marginTop: "0.5rem" }}>
                          {catDirty && (
                            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setCat(c.id, savedM)}>
                              Discard
                            </button>
                          )}
                          <button type="button" className="btn btn-primary btn-sm" disabled={!catDirty} onClick={() => saveCategory(c.id)}>
                            Save message
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
            <Pagination {...catPager} noun="categories" />
            <p className="field-hint">
              You can use <code>{"{{greeting}}"}</code>, <code>{"{{first_name}}"}</code>, <code>{"{{company}}"}</code>. Blank ones use your default message.
            </p>
          </>
        )}

        {section === "lines" && (
          <>
            <header className="lf-set-head">
              <h3>Personal lines</h3>
              <p>The friendly opening line for each person. We use the first one whose details we found, so it never guesses.</p>
            </header>
            <ol className="lf-lines">
              {draft.templates.map((t, i) => {
                const example = fillTemplate(t.text, EXAMPLE) ?? fillTemplate(t.text, EXAMPLE_NO_RATING);
                return (
                  <li key={t.id} className={t.enabled ? undefined : "is-off"}>
                    <span className="lf-lines-num" aria-hidden="true">{i + 1}</span>
                    <div className="lf-lines-main">
                      <label className="sr-only" htmlFor={`lf-t-${t.id}`}>Line {i + 1}</label>
                      <textarea id={`lf-t-${t.id}`} className="input textarea lf-line" rows={2} value={t.text} onChange={(e) => setTemplate(t.id, { text: e.target.value })} placeholder="e.g. Congrats on {{reviews}} great reviews in {{city}}." />
                      {example && <span className="lf-lines-example">&ldquo;{example}&rdquo;</span>}
                    </div>
                    <div className="lf-lines-side">
                      <label className="switch" title={t.enabled ? "In use" : "Not used"}>
                        <input type="checkbox" checked={t.enabled} onChange={(e) => setTemplate(t.id, { enabled: e.target.checked })} aria-label={`Use line ${i + 1}`} />
                        <span className="switch-track" aria-hidden="true" />
                      </label>
                      <button type="button" className="icon-btn danger" aria-label={`Delete line ${i + 1}`} onClick={() => set("templates", draft.templates.filter((x) => x.id !== t.id))}>
                        <Trash2 size={15} aria-hidden="true" />
                      </button>
                    </div>
                  </li>
                );
              })}
            </ol>
            <div className="lf-set-foot">
              <button type="button" className="btn btn-secondary btn-sm" disabled={draft.templates.length >= MAX_TEMPLATES}
                onClick={() => set("templates", [...draft.templates, { id: `t-${Date.now().toString(36)}`, text: "", enabled: true }])}>
                <Plus size={14} aria-hidden="true" /> Add a line
              </button>
              <span className="field-hint">
                You can use {TEMPLATE_VARIABLES.map((v, i) => <React.Fragment key={v}>{i ? ", " : ""}<code>{`{{${v}}}`}</code></React.Fragment>)}.
              </span>
            </div>
          </>
        )}

        {section === "limits" && (
          <>
            <header className="lf-set-head">
              <h3>Daily limits</h3>
              <p>Keeps your search credits under control.</p>
            </header>
            <div className="lf-limits">
              <div className="lf-limit">
                <div className="lf-limit-head">
                  <label className="field-label" htmlFor="lf-daily">Companies per day</label>
                  <span className="field-hint">The rest wait until tomorrow.</span>
                </div>
                <div className="lf-stepper">
                  <button type="button" aria-label="Fewer companies per day" disabled={draft.dailyLimit <= 1}
                    onClick={() => set("dailyLimit", clampDaily(draft.dailyLimit - 10))}><Minus size={18} aria-hidden="true" /></button>
                  <input id="lf-daily" className="lf-stepper-value" type="number" min={1} max={500} inputMode="numeric" value={draft.dailyLimit}
                    onChange={(e) => set("dailyLimit", clampDaily(Number(e.target.value) || 1))} />
                  <button type="button" aria-label="More companies per day" disabled={draft.dailyLimit >= 500}
                    onClick={() => set("dailyLimit", clampDaily(draft.dailyLimit + 10))}><Plus size={18} aria-hidden="true" /></button>
                </div>
                <div className="lf-presets" role="group" aria-label="Quick picks">
                  {[25, 50, 100, 200].map((n) => (
                    <button key={n} type="button" className={draft.dailyLimit === n ? "on" : ""} aria-pressed={draft.dailyLimit === n} onClick={() => set("dailyLimit", n)}>{n}</button>
                  ))}
                </div>
              </div>

              <div className="lf-limit">
                <div className="lf-limit-head">
                  <span className="field-label" id="lf-atonce">Looked into at the same time</span>
                  <span className="field-hint">More is faster but uses credits quicker.</span>
                </div>
                <div className="lf-speed" role="group" aria-labelledby="lf-atonce">
                  {SPEEDS.map(([n, label]) => (
                    <button key={n} type="button" className={draft.atOnce === n ? "on" : ""} aria-pressed={draft.atOnce === n} onClick={() => set("atOnce", n)}>
                      <strong>{n}</strong>
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            <p className="lf-limit-summary">
              Up to <strong>{draft.dailyLimit}</strong> compan{draft.dailyLimit === 1 ? "y" : "ies"} a day, about{" "}
              <strong>{(draft.dailyLimit * 30).toLocaleString()}</strong> a month, with <strong>{draft.atOnce}</strong> running at once.
            </p>
            <div className="lf-limit">
              <div className="lf-limit-head">
                <span className="field-label">Emails per day without enrichment</span>
                <span className="field-hint">Without enrichment, the agent stops at this many real emails a day and sends the rest tomorrow. Test emails don&apos;t count.</span>
              </div>
              <div className="lf-presets" role="group" aria-label="Emails per day">
                {[10, 20, 30, 50, 100].map((n) => (
                  <button key={n} type="button" className={draft.emailsPerDay === n ? "on" : ""} aria-pressed={draft.emailsPerDay === n}
                    onClick={() => set("emailsPerDay", n)}>{n}</button>
                ))}
              </div>
            </div>
          </>
        )}

        {section === "advanced" && (
          <>
            <header className="lf-set-head">
              <h3>Connect your tools</h3>
              <p>ReachAgent finds and checks details through these services. Turn one off and its step is skipped.</p>
            </header>
            <ToolKeys
              tools={draft.tools}
              onTool={(tool, on) => set("tools", { ...draft.tools, [tool]: on })}
              notify={notify}
              confirm={confirm}
              onChanged={onKeysChanged}
            />
            <div className="lf-set-divider" />
            <ChipInput id="lf-skip" label="Websites to skip" values={draft.skipSites} onChange={(v) => set("skipSites", v)} placeholder="e.g. olx.com.pk"
              hint="Directories and social sites are never taken as a company's own website." />
          </>
        )}
      </div>

      <div className={`lf-set-save${dirty ? " is-shown" : ""}`} aria-hidden={!dirty}>
        <span>You have unsaved changes</span>
        <button type="button" className="btn btn-ghost btn-sm" tabIndex={dirty ? 0 : -1} onClick={() => setDraft(settings)}>Discard</button>
        <button type="button" className="btn btn-primary btn-sm" tabIndex={dirty ? 0 : -1} onClick={save}>Save changes</button>
      </div>
    </div>
  );
}
