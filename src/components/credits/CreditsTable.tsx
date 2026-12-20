import type { Receipt } from "@/studio/contract";
import { creditTotal, credits, formatCost, formatMs, formatTotal } from "@/studio/format";
import { savings, servedModel } from "@/studio/prices";
import { ModelName } from "./Model";
import s from "./credits.module.css";

/**
 * Nexus's estimated savings: the same tokens at Claude Opus 5.5 list prices against what the calls
 * cost. Only calls with token counts take part; nothing shows when none have them.
 */
export function Savings({ receipts }: { receipts: Receipt[] }) {
  const v = savings(receipts);
  if (!v) return null;
  const pct = Math.round(v.saved * 100);
  // The saving is Nexus's only when Nexus served every call; direct Claude calls make it the studio's.
  const byNexus = !receipts.some((r) => r.provider === "anthropic");
  return (
    <div className={s.savingsWrap}>
      <p className={s.savings}>
        Same work on Claude Opus 5.5: <b>{formatTotal(v.baseline)}</b>
        <span className={s.dot} aria-hidden="true">
          ·
        </span>
        <strong>{byNexus ? "Nexus saved" : "Saved"} {pct}%</strong>
      </p>
      <p className={s.foot}>List prices; estimate</p>
    </div>
  );
}

/** The served model without the "accounts/fireworks/models/" prefix, each part of a "a → b" retry kept. */
const shortName = (model: string) => model.split("→").map(servedModel).join(" → ");

/**
 * Per department: the models that served it and how many calls each, elapsed time (calls
 * running side by side count once), summed work time, and cost. Skeleton work is code.
 */
export default function CreditsTable({ receipts, className }: { receipts: Receipt[]; className?: string }) {
  const rows = credits(receipts);
  const total = creditTotal(receipts);
  if (!rows.length || !total) return null;
  const nexus = receipts.some((r) => r.provider === "nexus");
  const anyCost = total.cost !== undefined;
  return (
    <table className={`${s.table} ${className ?? ""}`}>
      <thead>
        <tr>
          <th scope="col">{nexus ? "Nexus chose" : "Model"}</th>
          <th scope="col" className={s.num} title="Time from the first call starting to the last ending; calls in parallel count once">
            Elapsed
          </th>
          <th scope="col" className={s.num} title="Every call's time added up">
            Work
          </th>
          {anyCost ? (
            <th scope="col" className={s.num}>
              Cost
            </th>
          ) : null}
        </tr>
      </thead>
      {rows.map((r) => (
        <tbody key={r.department}>
          <tr className={s.dept}>
            <th scope="row">{r.label}</th>
            <td className={s.num}>{formatMs(r.wallMs)}</td>
            <td className={s.num}>{formatMs(r.ms)}</td>
            {anyCost ? <td className={s.num}>{formatCost(r.cost)}</td> : null}
          </tr>
          {r.models.map((m) => (
            <tr key={`${m.provider}:${m.model}`} className={s.model}>
              <td colSpan={2}>
                <div>
                  {m.provider === "code" ? <span>code</span> : <ModelName model={shortName(m.model)} provider={m.provider} />}
                  <em>
                    {m.calls} {m.calls === 1 ? "call" : "calls"}
                  </em>
                </div>
              </td>
              <td className={s.modelNum}>{formatMs(m.ms)}</td>
              {anyCost ? <td className={s.modelNum}>{formatCost(m.cost)}</td> : null}
            </tr>
          ))}
        </tbody>
      ))}
      <tfoot>
        <tr>
          <th scope="row">Total</th>
          <td className={s.num}>{formatMs(total.wallMs)}</td>
          <td className={s.num}>{formatMs(total.ms)}</td>
          {anyCost ? <td className={s.num}>{formatCost(total.cost)}</td> : null}
        </tr>
      </tfoot>
    </table>
  );
}
