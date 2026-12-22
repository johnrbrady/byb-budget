import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

// A guided first-run tour. It opens once, after the welcome message, and can
// be taken again from Settings. People choose which parts to see before it
// starts, can go back, and can skip the whole tour from any step.
//
// Each step switches to its screen and points at a real control on it. When
// that control isn't on the screen (for example Reconcile before there's
// anything to reconcile), the step still shows, without the pointer.

export const TOUR_STEPS = [
  { id: "unallocated", view: "dashboard", target: "unallocated-balance", topic: "Unallocated money",
    title: "Unallocated money",
    body: "This is money that has come in but hasn't been given a job yet. Filling your envelopes moves it out of here. If it's above zero, find it a home." },
  { id: "income", view: "dashboard", target: "add-income-btn", topic: "Adding income",
    title: "Add income when money lands",
    body: "Tap Add Income whenever money comes in, like your pay. Pick where it came from, then keep it unallocated, fill your envelopes, or send it straight to the envelopes you choose." },
  { id: "spend", view: "dashboard", target: "tour-add-tx", topic: "Recording spending",
    title: "Record spending as it happens",
    body: "Tap Add Transaction each time you spend, so your envelopes stay true. The same form has Transfer, for moving money from one envelope to another." },
  { id: "reconcile", view: "dashboard", target: "reconcile-btn", topic: "Reconciling at month's end",
    title: "Reconcile at the end of the month",
    body: "Reconcile tidies up the month. Money left in everyday envelopes covers any that went over, then Unallocated covers what's still owed, and anything left owing carries into next month. You can undo it from Reports." },
  { id: "fill", view: "categories", target: "tour-fill-envelopes", topic: "Filling envelopes",
    title: "Fill your envelopes each month",
    body: "At the start of each month, tap Fill Envelopes. The first time, you can fill them all with sensible starting percentages, or set each amount yourself. BYB! warns you if the total is more than your monthly income." },
  { id: "savings", view: "categories", target: null, topic: "Your Savings envelope",
    title: "Your Savings envelope",
    body: "Savings builds up over time, sits at the bottom of every list and can't be deleted. Treat it as money you don't touch until you're ready." },
  { id: "transactions", view: "transactions", target: "tx-search", topic: "Finding transactions",
    title: "Find any transaction",
    body: "Search, or filter by envelope, person or dates, and BYB! shows the total for what you've picked. Tap a transaction to change or delete it." },
  { id: "bills", view: "recurring", target: "tour-add-bill", topic: "Setting up bills",
    title: "Set up your regular bills",
    body: "Add the payments that come round every week, fortnight or month. When one is due, Home tells you and one tap posts it. Nothing is posted on its own." },
  { id: "reports", view: "reports", target: "tour-net-worth", topic: "Reports and net worth",
    title: "See where you stand",
    body: "Reports shows where the money went, with monthly charts and trends for each envelope. Under Net worth, add things you own, like a bank balance or super, for the full picture." },
  { id: "settings", view: "dashboard", target: "settings-btn", topic: "Settings",
    title: "Settings",
    body: "Change your name, currency and appearance here. On iPhone you'll also find backups, Face ID and where your budget is kept. You can take this tour again from Settings at any time." },
];

export const tourDoneKey = (userId) => `byb_tour_done_${userId || "anyone"}`;

const findTarget = (name) => (name ? document.querySelector(`[data-testid="${name}"], [data-tour="${name}"]`) : null);

export function Tour({ userId, goToView, onClose, styles }) {
  const [chosen, setChosen] = useState(() => new Set(TOUR_STEPS.map((s) => s.id)));
  const [index, setIndex] = useState(-1); // -1: the start card where parts are chosen
  const [rect, setRect] = useState(null);
  const cardRef = useRef(null);
  // The parent's view switcher changes every render; keep the latest without
  // re-running the step effect for it.
  const goToViewRef = useRef(goToView);
  goToViewRef.current = goToView;
  const steps = TOUR_STEPS.filter((s) => chosen.has(s.id));
  const step = index >= 0 ? steps[index] : null;
  const last = index === steps.length - 1;

  const finish = useCallback(() => {
    try { localStorage.setItem(tourDoneKey(userId), "1"); } catch { /* private mode */ }
    onClose();
  }, [userId, onClose]);

  // Go to the step's screen, then find what it points at once that screen is up.
  useEffect(() => {
    if (!step) { setRect(null); return undefined; }
    goToViewRef.current?.(step.view);
    let live = true;
    const measure = () => {
      const el = findTarget(step.target);
      if (!live) return;
      if (!el) { setRect(null); return; }
      const r = el.getBoundingClientRect();
      setRect(r.width || r.height ? { top: r.top, left: r.left, width: r.width, height: r.height } : null);
    };
    const timer = setTimeout(() => {
      findTarget(step.target)?.scrollIntoView?.({ block: "center", behavior: "smooth" });
      setTimeout(measure, 350);
      measure();
    }, 60);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => { live = false; clearTimeout(timer); window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [step]);

  useLayoutEffect(() => { cardRef.current?.focus(); }, [index]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") finish(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [finish]);

  const toggle = (id) => setChosen((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  // The card sits at the bottom unless the highlighted control is down there.
  const atTop = rect && rect.top + rect.height / 2 > window.innerHeight / 2;
  const card = {
    position: "fixed", left: 12, right: 12, margin: "0 auto", maxWidth: 460, zIndex: 402,
    [atTop ? "top" : "bottom"]: atTop ? "calc(12px + env(safe-area-inset-top))" : "calc(12px + env(safe-area-inset-bottom))",
    background: styles.surface, color: styles.text, borderRadius: 14, padding: "18px 18px 14px",
    boxShadow: "0 8px 40px rgba(0,0,0,0.3)", boxSizing: "border-box", outline: "none",
    maxHeight: "70vh", overflowY: "auto",
  };
  const linkButton = { background: "none", border: "none", color: "var(--byb-primary-text)", font: "inherit", fontSize: 14, padding: "10px 4px", minHeight: 44, cursor: "pointer" };
  const pad = 6;

  return (
    <div data-testid="tour">
      {/* Dims the app and keeps taps on the tour while it's open. */}
      <div aria-hidden="true" style={{ position: "fixed", inset: 0, zIndex: 400, background: rect ? "transparent" : "rgba(0,0,0,0.55)" }} />
      {rect && (
        <div aria-hidden="true" data-testid="tour-highlight" style={{
          position: "fixed", zIndex: 401, pointerEvents: "none", borderRadius: 10,
          top: rect.top - pad, left: rect.left - pad, width: rect.width + pad * 2, height: rect.height + pad * 2,
          boxShadow: "0 0 0 3px var(--byb-primary), 0 0 0 9999px rgba(0,0,0,0.55)", transition: "all .25s ease",
        }} />
      )}

      <div ref={cardRef} role="dialog" aria-modal="true" aria-labelledby="tour-title" tabIndex={-1} style={card} data-testid="tour-card">
        {!step ? (
          <>
            <h2 id="tour-title" style={{ fontSize: 19, margin: "0 0 6px" }}>Take a quick tour?</h2>
            <p style={{ fontSize: 14, lineHeight: 1.55, margin: "0 0 12px", color: styles.textMuted }}>
              BYB! will show you around, one screen at a time. Untick anything you already know. You can skip the tour at any step, and take it again from Settings.
            </p>
            <fieldset style={{ border: "none", margin: "0 0 8px", padding: 0 }}>
              <legend style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>Show me</legend>
              {TOUR_STEPS.map((s) => (
                <label key={s.id} style={{ display: "flex", alignItems: "center", gap: 10, minHeight: 40, fontSize: 14 }}>
                  <input type="checkbox" checked={chosen.has(s.id)} onChange={() => toggle(s.id)} data-testid={`tour-pick-${s.id}`} style={{ width: 20, height: 20 }} />
                  {s.topic}
                </label>
              ))}
            </fieldset>
            <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
              <button type="button" style={linkButton} onClick={finish} data-testid="tour-skip">Skip tour</button>
              <button type="button" style={{ ...styles.button, minHeight: 44, padding: "10px 18px" }} disabled={steps.length === 0}
                onClick={() => setIndex(0)} data-testid="tour-start">Start tour</button>
            </div>
          </>
        ) : (
          <>
            <div style={{ fontSize: 12, color: styles.textMuted, marginBottom: 4 }} data-testid="tour-progress">Step {index + 1} of {steps.length}</div>
            <h2 id="tour-title" style={{ fontSize: 18, margin: "0 0 6px" }}>{step.title}</h2>
            <p style={{ fontSize: 14.5, lineHeight: 1.55, margin: "0 0 10px" }} data-testid="tour-body">{step.body}</p>
            <div style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "space-between" }}>
              <button type="button" style={linkButton} onClick={finish} data-testid="tour-skip">Skip tour</button>
              <div style={{ display: "flex", gap: 8 }}>
                <button type="button" style={{ ...styles.buttonGhost, minHeight: 44 }} onClick={() => setIndex((i) => i - 1)} data-testid="tour-back">Back</button>
                <button type="button" style={{ ...styles.button, minHeight: 44, padding: "10px 18px" }}
                  onClick={() => (last ? finish() : setIndex((i) => i + 1))} data-testid="tour-next">{last ? "Finish" : "Next"}</button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
