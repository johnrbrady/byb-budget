import React from "react";
import { PALETTE } from "../lib/constants.js";
import { fmtAUD, todayISO, formatShortDate } from "../lib/utils.js";
import { RuleForm } from "../components/forms.jsx";
import { askConfirm } from "../components/ConfirmDialog.jsx";
import { EmptyState } from "../components/EmptyState.jsx";
import { IconRepeat } from "../components/Icons.jsx";

export function RecurringView({ recurring, categories, users, categoriesById, activeUserId, editingRule, setEditingRule, ruleFormOpen, setRuleFormOpen, saveRule, deleteRule, postDueRecurrences, styles }) {
  const due = recurring.filter((r) => r.nextDueDate <= todayISO());
  const mobile = styles.isMobile;

  const confirmDelete = async (id) => {
    const ok = await askConfirm({ title: "Delete this recurring rule?", message: "Already-posted transactions are kept.", confirmLabel: "Delete", danger: true });
    if (ok) deleteRule(id);
  };

  return (
    <div>
      {due.length > 0 && (
        <div className="byb-panel" style={{ ...styles.card, background: PALETTE.secondary + "44", borderColor: PALETTE.primary, display: "flex", flexDirection: mobile ? "column" : "row", justifyContent: "space-between", alignItems: mobile ? "stretch" : "center", marginBottom: 16, gap: 10 }} data-testid="due-banner">
          <div><strong>{due.length}</strong> {due.length === 1 ? "bill is" : "bills are"} due. They are not posted until you press the button. Posting catches up every missed occurrence through today.</div>
          <button style={styles.button} onClick={postDueRecurrences} data-testid="post-due">Post due transactions</button>
        </div>
      )}
      {!mobile && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 16 }}>
          <button data-tour="tour-add-bill" style={styles.button} onClick={() => { setEditingRule(null); setRuleFormOpen(true); }}>Add bill</button>
        </div>
      )}
      {(ruleFormOpen || editingRule) && <RuleForm key={editingRule?.id || "new"} rule={editingRule} categories={categories} users={users} activeUserId={activeUserId} onSave={saveRule} onCancel={() => { setRuleFormOpen(false); setEditingRule(null); }}
        onDelete={editingRule ? async () => { const id = editingRule.id; const ok = await askConfirm({ title: "Delete this bill?", message: "Already-posted transactions are kept.", confirmLabel: "Delete", danger: true }); if (ok) { deleteRule(id); setEditingRule(null); } } : undefined}
        styles={styles} />}
      {mobile ? (
        <>
          {!ruleFormOpen && !editingRule && (
            <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
              <button data-tour="tour-add-bill" style={{ ...styles.button, flex: 1, fontSize: 15, fontWeight: 700 }} onClick={() => { setEditingRule(null); setRuleFormOpen(true); }}>
                + Add bill
              </button>
            </div>
          )}
          {recurring.map((r) => {
            const cat = categoriesById[r.categoryId];
            const overdue = r.nextDueDate <= todayISO();
            return (
              <div key={r.id} style={{ ...styles.txCard, borderLeft: overdue ? `3px solid var(--byb-low)` : styles.txCard.borderLeft }} onClick={() => { setEditingRule(r); setRuleFormOpen(false); }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <span style={{ fontWeight: 600, fontSize: 15 }}>{r.label}</span>
                  <span style={{ fontVariantNumeric: "tabular-nums", fontWeight: 700, fontSize: 16, color: r.type === "income" ? "var(--byb-ok-text)" : styles.text }}>
                    {r.type === "income" ? "+" : "−"}{fmtAUD(r.amount)}
                  </span>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <span style={styles.pill(cat?.colour || "#999")}>{cat?.name || "?"}</span>
                  <span style={{ fontSize: 13, color: styles.textMuted }}>{r.frequency}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", fontSize: 12, color: styles.textMuted }}>
                  <span style={overdue ? { color: "var(--byb-low-text)", fontWeight: 600 } : undefined}>{overdue ? "Due now" : `Next: ${formatShortDate(r.nextDueDate)}`}</span>
                </div>
              </div>
            );
          })}
          {recurring.length === 0 && (
            <div style={{ ...styles.card, padding: 0 }}>
              <EmptyState icon={IconRepeat} title="No recurring rules yet." hint="Add your regular bills and income here. When one falls due, Home and this screen say so, and one tap posts it." styles={styles} />
            </div>
          )}
        </>
      ) : (
        <div style={styles.card}>
          <table style={styles.table}>
            <thead>
              <tr>
                <th style={styles.th}>Label</th><th style={styles.th}>Type</th><th style={{ ...styles.th, textAlign: "right" }}>Amount</th>
                <th style={styles.th}>Category</th><th style={styles.th}>Frequency</th><th style={styles.th}>Next due</th><th style={styles.th}></th>
              </tr>
            </thead>
            <tbody>
              {recurring.map((r) => {
                const cat = categoriesById[r.categoryId];
                return (
                  <tr key={r.id} className="byb-hover-row">
                    <td style={styles.td}>{r.label}</td>
                    <td style={styles.td}>{r.type}</td>
                    <td style={{ ...styles.td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{fmtAUD(r.amount)}</td>
                    <td style={styles.td}><span style={styles.pill(cat?.colour || "#999")}>{cat?.name || "?"}</span></td>
                    <td style={styles.td}>{r.frequency}</td>
                    <td style={styles.td}>{r.nextDueDate}</td>
                    <td style={{ ...styles.td, textAlign: "right" }}>
                      <button style={styles.buttonGhost} onClick={() => { setEditingRule(r); setRuleFormOpen(false); }}>Edit</button>
                      <button style={{ ...styles.buttonDanger, marginLeft: 6 }} onClick={() => confirmDelete(r.id)}>Delete</button>
                    </td>
                  </tr>
                );
              })}
              {recurring.length === 0 && (
                <tr><td style={{ ...styles.td, padding: 0 }} colSpan={7}>
                  <EmptyState icon={IconRepeat} title="No recurring rules yet." hint="Add your regular bills and income here. When one falls due, Home and this screen say so, and one tap posts it." styles={styles} />
                </td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
