// FairShare money + rota maths. All money is integer pence — no float errors.
// Balances: positive = you are owed money, negative = you owe money.

export const toPence = (pounds) => Math.round(Number(pounds || 0) * 100)
export const toPounds = (pence) => (pence / 100).toFixed(2)
export const gbp = (pence) => `£${toPounds(pence)}`

/** Equal split of amountPence among n people.
 *  Remainder pennies go to the payer (explicit, never silently to person 1). */
export function splitShares(amountPence, count, payerIndex = 0) {
  if (count <= 0) return []
  const base = Math.floor(amountPence / count)
  const remainder = amountPence - base * count
  return Array.from({ length: count }, (_, i) => base + (i === payerIndex ? remainder : 0))
}

/** Net balance per housemate id from expenses minus settlements.
 *  Returns { [housemateId]: pence } — positive = owed to them. */
export function computeBalances(housemates, expenses, settlements) {
  const bal = Object.fromEntries(housemates.map((h) => [h.id, 0]))
  for (const e of expenses) {
    const ids = e.split_housemate_ids || []
    if (!ids.length) continue
    const payerIdx = ids.indexOf(e.payer_housemate_id)
    const shares = splitShares(e.amount_pence, ids.length, payerIdx < 0 ? 0 : payerIdx)
    ids.forEach((id, i) => {
      if (bal[id] !== undefined) bal[id] -= shares[i]
    })
    if (bal[e.payer_housemate_id] !== undefined) bal[e.payer_housemate_id] += e.amount_pence
  }
  for (const s of settlements || []) {
    if (bal[s.from_housemate_id] !== undefined) bal[s.from_housemate_id] += s.amount_pence
    if (bal[s.to_housemate_id] !== undefined) bal[s.to_housemate_id] -= s.amount_pence
  }
  return bal
}

/** Fewest payments to settle everyone up (greedy creditor/debtor matching). */
export function settleUp(balances) {
  const creditors = Object.entries(balances)
    .filter(([, v]) => v > 0)
    .map(([id, v]) => ({ id, amount: v }))
    .sort((a, b) => b.amount - a.amount)
  const debtors = Object.entries(balances)
    .filter(([, v]) => v < 0)
    .map(([id, v]) => ({ id, amount: -v }))
    .sort((a, b) => b.amount - a.amount)
  const payments = []
  let i = 0
  let j = 0
  while (i < creditors.length && j < debtors.length) {
    const pay = Math.min(creditors[i].amount, debtors[j].amount)
    payments.push({ from: debtors[j].id, to: creditors[i].id, amount_pence: pay })
    creditors[i].amount -= pay
    debtors[j].amount -= pay
    if (creditors[i].amount === 0) i++
    if (debtors[j].amount === 0) j++
  }
  return payments
}

/** Next housemate in the rota after currentId (wraps around). */
export function nextInRota(housemates, currentId) {
  if (!housemates.length) return null
  const idx = housemates.findIndex((h) => h.id === currentId)
  return housemates[(idx + 1) % housemates.length] || housemates[0]
}

/** Roll a due date forward from TODAY (not from the stale due date),
 *  by frequencyDays. Overdue chores therefore land in the future. */
export function rollForwardFromToday(frequencyDays, from = new Date()) {
  const d = new Date(from)
  d.setDate(d.getDate() + (frequencyDays || 7))
  return d.toISOString().slice(0, 10)
}

/** Next due date for a recurring bill, preserving its day of month.
 *  A bill due on the 1st, logged late on the 8th, is next due on the 1st
 *  of next month — not the 8th. Clamps to the last day of short months. */
export function nextMonthlyDue(dayOfMonth, from = new Date()) {
  const year = from.getFullYear()
  const month = from.getMonth() // 0-based; next month is month+1
  const lastDay = new Date(year, month + 2, 0).getDate()
  const day = Math.min(dayOfMonth, lastDay)
  return new Date(year, month + 1, day).toISOString().slice(0, 10)
}

export const todayISO = () => new Date().toISOString().slice(0, 10)
export const isOverdue = (dueDate) => dueDate < todayISO()
export const daysUntil = (dateStr) => {
  const ms = new Date(dateStr) - new Date(todayISO())
  return Math.round(ms / 86400000)
}
