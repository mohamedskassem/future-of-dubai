/** Small charts for the words beside the map. Plain markup: values are always written out, never left to colour alone. */
export interface Row { name: string; value: number; label: string; id?: string; tone?: 'now' | 'blue' | 'gold' | 'you' | 'red' | 'goal'; note?: string }

const safe = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** Horizontal bars from a shared zero, each with its name and value in words. */
export function bars(rows: Row[], max = Math.max(...rows.map((r) => r.value))) {
  return `<ul class="bars">${rows.map((r) => `<li${r.id ? ` data-id="${safe(r.id)}" tabindex="0"` : ''} title="${safe(`${r.name}: ${r.label}`)}"><span>${safe(r.name)}${r.note ? ` <small>${safe(r.note)}</small>` : ''}</span><b>${safe(r.label)}</b><i class="${r.tone ?? 'now'}" style="width:${Math.max(0.6, (r.value / max) * 100).toFixed(1)}%"></i></li>`).join('')}</ul>`;
}

/** One square for each unit, in rows, so a total can be counted. */
export function squares(n: number, label: string) {
  return `<div class="squares" role="img" aria-label="${safe(label)}">${'<i></i>'.repeat(n)}</div>`;
}

/** Minutes at each stage of the network, on one scale: a dot for each year, joined by a line. */
export function ranges(rows: { name: string; values: number[]; label: string; id?: string }[], legend: string[]) {
  const all = rows.flatMap((r) => r.values), lo = Math.min(...all) * 0.8, hi = Math.max(...all) * 1.04, at = (v: number) => (((v - lo) / (hi - lo)) * 100).toFixed(1);
  const tones = ['now', 'blue', 'gold'];
  return `<p class="legend">${legend.map((l, i) => `<span><i class="${tones[i]}"></i>${safe(l)}</span>`).join('')}</p><ul class="ranges">${rows.map((r) => {
    const a = Math.min(...r.values), b = Math.max(...r.values);
    // Later years are drawn first, so where nothing changes the earliest year's dot is the one on top.
    return `<li${r.id ? ` data-id="${safe(r.id)}" tabindex="0"` : ''} title="${safe(`${r.name}: ${r.label}`)}"><span>${safe(r.name)}</span><b>${safe(r.label)}</b><div><s style="inset-inline-start:${at(a)}%;width:${(+at(b) - +at(a)).toFixed(1)}%"></s>${r.values.map((v, i) => `<i class="${tones[i]}" style="inset-inline-start:${at(v)}%"></i>`).reverse().join('')}</div></li>`;
  }).join('')}</ul>`;
}
