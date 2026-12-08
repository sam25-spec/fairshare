import { useEffect, useMemo, useState } from 'react'
import { supabase, isConfigured } from './supabaseClient.js'
import Auth from './components/Auth.jsx'
import {
  computeBalances, settleUp, nextInRota, rollForwardFromToday,
  nextMonthlyDue, toPence, gbp, todayISO, isOverdue, daysUntil,
} from './lib/fairshare.js'

export const LAUNCH_STEPS = [
  { key: 'problem', label: 'Talk to 10 households before you build anything else' },
  { key: 'mvp', label: 'Ship the MVP' },
  { key: 'testers', label: 'Get testers — 3 to 5 households trying it for real' },
  { key: 'landing', label: 'Make a landing page' },
  { key: 'pricing', label: 'Set per-household pricing' },
  { key: 'launch', label: 'Launch it' },
  { key: 'sell', label: 'Grow it or sell it' },
]

function randomCode() {
  return Math.random().toString(36).slice(2, 8).toUpperCase()
}

export default function App() {
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [tab, setTab] = useState('home')
  const [house, setHouse] = useState(null)
  const [housemates, setHousemates] = useState([])
  const [chores, setChores] = useState([])
  const [completions, setCompletions] = useState([])
  const [expenses, setExpenses] = useState([])
  const [settlements, setSettlements] = useState([])
  const [recurring, setRecurring] = useState([])
  const [launch, setLaunch] = useState({})
  const [invite, setInvite] = useState('')

  // Form state
  const [houseName, setHouseName] = useState('')
  const [joinCode, setJoinCode] = useState('')
  const [newMate, setNewMate] = useState('')
  const [choreName, setChoreName] = useState('')
  const [choreAssignee, setChoreAssignee] = useState('')
  const [choreFreq, setChoreFreq] = useState(7)
  const [billDesc, setBillDesc] = useState('')
  const [billAmount, setBillAmount] = useState('')
  const [billPayer, setBillPayer] = useState('')
  const [billSplit, setBillSplit] = useState([])
  const [recName, setRecName] = useState('')
  const [recAmount, setRecAmount] = useState('')
  const [recDay, setRecDay] = useState(1)
  const [recPayer, setRecPayer] = useState('')
  const [price, setPrice] = useState(4.99)
  const [households, setHouseholds] = useState(10)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setLoading(false) })
    const { data: listener } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => listener.subscription.unsubscribe()
  }, [])

  useEffect(() => { if (session) loadHouse() }, [session]) // eslint-disable-line react-hooks/exhaustive-deps

  async function loadHouse() {
    setLoading(true)
    const { data: memberships } = await supabase
      .from('house_members').select('house_id').eq('user_id', session.user.id)
    if (memberships?.length) {
      const houseId = memberships[0].house_id
      const { data: h } = await supabase.from('houses').select('*').eq('id', houseId).single()
      setHouse(h)
      setPrice(Number(h?.pricing_per_house || 4.99))
      await loadAll(houseId)
    }
    setLoading(false)
  }

  async function loadAll(houseId) {
    const [m, c, cc, e, s, r, l] = await Promise.all([
      supabase.from('housemates').select('*').eq('house_id', houseId).order('created_at'),
      supabase.from('chores').select('*').eq('house_id', houseId).order('due_date'),
      supabase.from('chore_completions').select('*').eq('house_id', houseId).order('completed_at', { ascending: false }).limit(50),
      supabase.from('expenses').select('*').eq('house_id', houseId).order('created_at', { ascending: false }),
      supabase.from('settlements').select('*').eq('house_id', houseId).order('created_at', { ascending: false }),
      supabase.from('recurring_bills').select('*').eq('house_id', houseId).order('next_due_date'),
      supabase.from('launch_checks').select('*').eq('house_id', houseId),
    ])
    setHousemates(m.data || []); setChores(c.data || []); setCompletions(cc.data || [])
    setExpenses(e.data || []); setSettlements(s.data || []); setRecurring(r.data || [])
    const map = {}
    for (const row of l.data || []) map[row.step_key] = row.done
    // Seed the Launch guide on first load: MVP already done, the rest open.
    if (!Object.keys(map).length) {
      await supabase.from('launch_checks').upsert(
        LAUNCH_STEPS.map((s) => ({ house_id: houseId, step_key: s.key, done: s.key === 'mvp' }))
      )
      map.mvp = true
    }
    setLaunch(map)
  }

  const balances = useMemo(
    () => computeBalances(housemates, expenses, settlements),
    [housemates, expenses, settlements]
  )
  const payments = useMemo(() => settleUp(balances), [balances])
  const nameOf = (id) => housemates.find((h) => h.id === id)?.name || '—'
  const doneThisWeek = completions.filter((c) => new Date(c.completed_at) > new Date(Date.now() - 7 * 864e5))
  const spentThisMonth = expenses
    .filter((e) => new Date(e.created_at).getMonth() === new Date().getMonth())
    .reduce((s, e) => s + e.amount_pence, 0)

  async function createHouse(e) {
    e.preventDefault()
    setError('')
    const { data: h, error: err } = await supabase.from('houses')
      .insert({ name: houseName || 'Our house', created_by: session.user.id }).select().single()
    if (err) return setError(err.message)
    await supabase.from('house_members').insert({ house_id: h.id, user_id: session.user.id, role: 'owner' })
    setHouse(h); await loadAll(h.id)
  }

  async function joinHouse(e) {
    e.preventDefault()
    setError('')
    const { data: codes } = await supabase.from('invite_codes')
      .select('*').eq('code', joinCode.trim().toUpperCase()).is('used_at', null).gt('expires_at', new Date().toISOString())
    if (!codes?.length) return setError('That invite code is not valid or has expired. Ask the house owner for a new one.')
    const code = codes[0]
    await supabase.from('house_members').insert({ house_id: code.house_id, user_id: session.user.id })
    await supabase.from('invite_codes').update({ used_at: new Date().toISOString(), used_by: session.user.id }).eq('id', code.id)
    await loadHouse()
  }

  async function makeInvite() {
    const code = randomCode()
    const { error: err } = await supabase.from('invite_codes').insert({
      house_id: house.id, code, created_by: session.user.id,
      expires_at: new Date(Date.now() + 7 * 864e5).toISOString(),
    })
    if (err) return setError(err.message)
    setInvite(code)
  }

  async function addHousemate(e) {
    e.preventDefault()
    if (!newMate.trim()) return
    const { data } = await supabase.from('housemates')
      .insert({ house_id: house.id, name: newMate.trim() }).select().single()
    if (data) setHousemates([...housemates, data])
    setNewMate('')
  }

  async function renameHousemate(id, current) {
    const name = window.prompt('New name for this housemate:', current)
    if (!name || name === current) return
    await supabase.from('housemates').update({ name }).eq('id', id)
    setHousemates(housemates.map((h) => (h.id === id ? { ...h, name } : h)))
  }

  async function addChore(e) {
    e.preventDefault()
    if (!choreName.trim()) return
    const { data } = await supabase.from('chores').insert({
      house_id: house.id, name: choreName.trim(),
      assignee_housemate_id: choreAssignee || null,
      frequency_days: Number(choreFreq) || 7, due_date: todayISO(),
    }).select().single()
    if (data) setChores([...chores, data])
    setChoreName(''); setChoreAssignee('')
  }

  async function completeChore(chore) {
    // Who did it? The assignee — or, for "Anyone", the first housemate in
    // the rota, who then becomes the assignee so the rota keeps turning.
    const doer = chore.assignee_housemate_id
      ? housemates.find((h) => h.id === chore.assignee_housemate_id)
      : housemates[0]
    if (!doer) return setError('Add a housemate first, so someone can do the chore.')
    const next = nextInRota(housemates, doer.id)
    await supabase.from('chore_completions').insert({
      house_id: house.id, chore_id: chore.id, chore_name: chore.name,
      completed_by_housemate_id: doer.id, completed_by_name: doer.name,
    })
    // Roll forward from TODAY, not from the stale due date.
    await supabase.from('chores').update({
      due_date: rollForwardFromToday(chore.frequency_days),
      assignee_housemate_id: next?.id || null,
    }).eq('id', chore.id)
    await loadAll(house.id)
  }

  async function addExpense(e) {
    e.preventDefault()
    const split = billSplit.length ? billSplit : housemates.map((h) => h.id)
    if (!billDesc.trim() || !billAmount || !billPayer || !split.length) {
      return setError('Fill in the bill, amount, who paid, and who is splitting it.')
    }
    const { data } = await supabase.from('expenses').insert({
      house_id: house.id, description: billDesc.trim(), amount_pence: toPence(billAmount),
      payer_housemate_id: billPayer, payer_name: nameOf(billPayer), split_housemate_ids: split,
    }).select().single()
    if (data) setExpenses([data, ...expenses])
    setBillDesc(''); setBillAmount(''); setBillSplit([])
  }

  async function markPaid(p) {
    await supabase.from('settlements').insert({
      house_id: house.id, from_housemate_id: p.from, from_name: nameOf(p.from),
      to_housemate_id: p.to, to_name: nameOf(p.to), amount_pence: p.amount_pence,
    })
    await loadAll(house.id)
  }

  async function addRecurring(e) {
    e.preventDefault()
    if (!recName.trim() || !recAmount || !recPayer) return setError('Fill in the bill, amount and who pays it.')
    const day = Number(recDay) || 1
    const { data } = await supabase.from('recurring_bills').insert({
      house_id: house.id, name: recName.trim(), amount_pence: toPence(recAmount),
      payer_housemate_id: recPayer, payer_name: nameOf(recPayer),
      day_of_month: day, next_due_date: nextMonthlyDue(day),
      split_housemate_ids: housemates.map((h) => h.id),
    }).select().single()
    if (data) setRecurring([...recurring, data].sort((a, b) => a.next_due_date.localeCompare(b.next_due_date)))
    setRecName(''); setRecAmount('')
  }

  async function logRecurring(bill) {
    // File the split expense, then advance the next due date, keeping its
    // day of the month even when logged late.
    await supabase.from('expenses').insert({
      house_id: house.id, description: bill.name, amount_pence: bill.amount_pence,
      payer_housemate_id: bill.payer_housemate_id, payer_name: bill.payer_name,
      split_housemate_ids: bill.split_housemate_ids,
    })
    await supabase.from('recurring_bills').update({
      next_due_date: nextMonthlyDue(bill.day_of_month),
    }).eq('id', bill.id)
    await loadAll(house.id)
  }

  async function saveHouse(patch) {
    const { data } = await supabase.from('houses').update(patch).eq('id', house.id).select().single()
    if (data) setHouse(data)
  }

  async function toggleLaunch(stepKey, done) {
    await supabase.from('launch_checks')
      .upsert({ house_id: house.id, step_key: stepKey, done }, { onConflict: 'house_id,step_key' })
    setLaunch({ ...launch, [stepKey]: done })
  }

  if (!isConfigured) {
    return (
      <div className="app">
        <h1>FairShare</h1>
        <div className="notice">
          <strong>Supabase is not connected yet.</strong>
          <p>Copy <code>.env.example</code> to <code>.env</code> and set <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> — or add them in Vercel &gt; Environment Variables. See README.md.</p>
        </div>
      </div>
    )
  }
  if (loading) return <div className="app"><p>Loading FairShare…</p></div>
  if (!session) {
    return (
      <div className="app">
        <header><h1>FairShare</h1><span className="muted">chores and bills, sorted</span></header>
        <p>One shared house for housemates: a fair chore rota, split bills, and who owes who — all saved, so nothing resets.</p>
        <Auth />
      </div>
    )
  }
  if (!house) {
    return (
      <div className="app">
        <header><h1>FairShare</h1><button className="btn ghost small" onClick={() => supabase.auth.signOut()}>Sign out</button></header>
        <div className="card">
          <h2>Create your house</h2>
          <form onSubmit={createHouse}>
            <label htmlFor="house-name">House name</label>
            <input id="house-name" value={houseName} onChange={(e) => setHouseName(e.target.value)} placeholder="e.g. Brooke's house" />
            <p><button className="btn" type="submit">Create house</button></p>
          </form>
        </div>
        <div className="card">
          <h2>Or join a house with an invite code</h2>
          <form onSubmit={joinHouse}>
            <label htmlFor="join-code">Invite code</label>
            <input id="join-code" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} placeholder="e.g. A1B2C3" />
            <p><button className="btn" type="submit">Join house</button></p>
          </form>
        </div>
        {error && <p className="error">{error}</p>}
      </div>
    )
  }

  const doneSteps = LAUNCH_STEPS.filter((s) => launch[s.key]).length
  return (
    <div className="app">
      <header>
        <h1>{house.name}</h1>
        <span className="muted">FairShare · signed in as {session.user.email}</span>
      </header>
      <div className="row">
        <button className="btn ghost small" onClick={() => supabase.auth.signOut()}>Sign out</button>
        <span className="pill">{housemates.length} housemate{housemates.length === 1 ? '' : 's'}</span>
        <span className="pill">{chores.filter((c) => isOverdue(c.due_date) || c.due_date === todayISO()).length} chores due</span>
        <span className="pill">{doneSteps} of {LAUNCH_STEPS.length} launch steps done</span>
      </div>

      <div className="tabs">
        {[['home', 'Home'], ['chores', 'Chores'], ['bills', 'Bills'], ['house', 'House'], ['launch', 'Launch guide']].map(([k, label]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      {error && <p className="error">{error}</p>}

      {tab === 'home' && (
        <div>
          <div className="card">
            <h2>This week at home</h2>
            <div className="strip">
              <div><strong>{doneThisWeek.length}</strong><br />chores done this week</div>
              <div><strong>{gbp(spentThisMonth)}</strong><br />spent together this month</div>
              <div><strong>{recurring.filter((r) => daysUntil(r.next_due_date) <= 7).length}</strong><br />regular bills coming up</div>
            </div>
          </div>
          <div className="card">
            <h2>Who owes who</h2>
            {payments.length === 0
              ? <p className="muted">Everyone is settled up. 🎉</p>
              : <ul className="clean">{payments.map((p, i) => (
                <li key={i} className="row">
                  <span>{nameOf(p.from)} pays {nameOf(p.to)} <strong>{gbp(p.amount_pence)}</strong></span>
                  <button className="btn small" onClick={() => markPaid(p)}>Mark paid</button>
                </li>))}</ul>}
            <h3>Balances</h3>
            <ul className="clean">{housemates.map((h) => (
              <li key={h.id}>{h.name}: {balances[h.id] > 0 ? `is owed ${gbp(balances[h.id])}` : balances[h.id] < 0 ? `owes ${gbp(-balances[h.id])}` : 'settled up'}</li>
            ))}</ul>
          </div>
          <div className="card">
            <h2>Chores due</h2>
            <ul className="clean">{chores.filter((c) => c.due_date <= todayISO()).map((c) => (
              <li key={c.id} className="row">
                <span><strong>{c.name}</strong> — {c.assignee_housemate_id ? nameOf(c.assignee_housemate_id) : 'Anyone'} · due {c.due_date} {isOverdue(c.due_date) && <span className="pill warn">overdue</span>}</span>
                <button className="btn small" onClick={() => completeChore(c)}>Done</button>
              </li>))}
              {chores.filter((c) => c.due_date <= todayISO()).length === 0 && <li className="muted">Nothing due right now.</li>}
            </ul>
          </div>
        </div>
      )}

      {tab === 'chores' && (
        <div>
          <div className="card">
            <h2>Add a chore</h2>
            <form onSubmit={addChore}>
              <label htmlFor="chore-name">Chore</label>
              <input id="chore-name" value={choreName} onChange={(e) => setChoreName(e.target.value)} placeholder="e.g. Take the bins out" />
              <label htmlFor="chore-assignee">Who is it for?</label>
              <select id="chore-assignee" value={choreAssignee} onChange={(e) => setChoreAssignee(e.target.value)}>
                <option value="">Anyone (joins the rota when it is first done)</option>
                {housemates.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
              <label htmlFor="chore-freq">Repeat every (days)</label>
              <input id="chore-freq" type="number" min="1" value={choreFreq} onChange={(e) => setChoreFreq(e.target.value)} />
              <p><button className="btn" type="submit">Add chore</button></p>
            </form>
            <p className="muted">When a chore is done, it moves to the next housemate and rolls forward from today — so an overdue chore never stays stuck in the past.</p>
          </div>
          <div className="card">
            <h2>Chore rota</h2>
            <ul className="clean">{chores.map((c) => (
              <li key={c.id} className="row">
                <span><strong>{c.name}</strong> — {c.assignee_housemate_id ? nameOf(c.assignee_housemate_id) : 'Anyone'} · due {c.due_date} {isOverdue(c.due_date) && <span className="pill warn">overdue</span>}</span>
                <button className="btn small" onClick={() => completeChore(c)}>Done</button>
              </li>))}
              {chores.length === 0 && <li className="muted">No chores yet — add one above.</li>}
            </ul>
          </div>
          <div className="card">
            <h2>Fairness record — who did what</h2>
            <ul className="clean">{completions.map((c) => (
              <li key={c.id}>{c.chore_name} — {c.completed_by_name} · {new Date(c.completed_at).toLocaleDateString('en-GB')}</li>
            ))}
              {completions.length === 0 && <li className="muted">No chores completed yet.</li>}
            </ul>
            <h3>Chores done per housemate</h3>
            <ul className="clean">{housemates.map((h) => (
              <li key={h.id}>{h.name}: {completions.filter((c) => c.completed_by_housemate_id === h.id).length}</li>
            ))}</ul>
          </div>
        </div>
      )}

      {tab === 'bills' && (
        <div>
          <div className="card">
            <h2>Add a bill</h2>
            <form onSubmit={addExpense}>
              <label htmlFor="bill-desc">What was it for?</label>
              <input id="bill-desc" value={billDesc} onChange={(e) => setBillDesc(e.target.value)} placeholder="e.g. Weekly shop" />
              <label htmlFor="bill-amount">Amount (£)</label>
              <input id="bill-amount" type="number" min="0.01" step="0.01" value={billAmount} onChange={(e) => setBillAmount(e.target.value)} placeholder="e.g. 36.00" />
              <label htmlFor="bill-payer">Who paid?</label>
              <select id="bill-payer" value={billPayer} onChange={(e) => setBillPayer(e.target.value)}>
                <option value="">Choose…</option>
                {housemates.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
              <label>Split between (leave all ticked to split equally)</label>
              {housemates.map((h) => (
                <label key={h.id} className="check" style={{ fontWeight: 'normal' }}>
                  <input type="checkbox" checked={billSplit.length === 0 || billSplit.includes(h.id)}
                    onChange={(e) => {
                      const base = billSplit.length ? billSplit : housemates.map((x) => x.id)
                      setBillSplit(e.target.checked ? [...base, h.id] : base.filter((id) => id !== h.id))
                    }} /> {h.name}
                </label>
              ))}
              <p><button className="btn" type="submit">Add bill</button></p>
            </form>
            <p className="muted">Split unevenly? The odd pennies go to the person who paid, so the total always adds up to the penny.</p>
          </div>
          <div className="card">
            <h2>Settle up — fewest payments</h2>
            {payments.length === 0
              ? <p className="muted">Everyone is settled up. 🎉</p>
              : <ul className="clean">{payments.map((p, i) => (
                <li key={i} className="row">
                  <span>{nameOf(p.from)} pays {nameOf(p.to)} <strong>{gbp(p.amount_pence)}</strong></span>
                  <button className="btn small" onClick={() => markPaid(p)}>Mark paid</button>
                </li>))}</ul>}
            <h3>All bills</h3>
            <ul className="clean">{expenses.map((e) => (
              <li key={e.id}>{e.description} — {gbp(e.amount_pence)} · paid by {e.payer_name} · {new Date(e.created_at).toLocaleDateString('en-GB')}</li>
            ))}
              {expenses.length === 0 && <li className="muted">No bills yet.</li>}
            </ul>
          </div>
          <div className="card">
            <h2>Regular bills</h2>
            <form onSubmit={addRecurring}>
              <label htmlFor="rec-name">Bill</label>
              <input id="rec-name" value={recName} onChange={(e) => setRecName(e.target.value)} placeholder="e.g. Broadband" />
              <label htmlFor="rec-amount">Amount (£)</label>
              <input id="rec-amount" type="number" min="0.01" step="0.01" value={recAmount} onChange={(e) => setRecAmount(e.target.value)} />
              <label htmlFor="rec-day">Day of the month</label>
              <input id="rec-day" type="number" min="1" max="31" value={recDay} onChange={(e) => setRecDay(e.target.value)} />
              <label htmlFor="rec-payer">Who pays it?</label>
              <select id="rec-payer" value={recPayer} onChange={(e) => setRecPayer(e.target.value)}>
                <option value="">Choose…</option>
                {housemates.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
              <p><button className="btn" type="submit">Add regular bill</button></p>
            </form>
            <ul className="clean">{recurring.map((r) => (
              <li key={r.id} className="row">
                <span><strong>{r.name}</strong> — {gbp(r.amount_pence)} · {r.payer_name} · next due {r.next_due_date} {daysUntil(r.next_due_date) <= 7 && <span className="pill warn">coming up</span>}</span>
                <button className="btn small" onClick={() => logRecurring(r)}>Log as paid</button>
              </li>))}
              {recurring.length === 0 && <li className="muted">No regular bills yet.</li>}
            </ul>
          </div>
        </div>
      )}

      {tab === 'house' && (
        <div>
          <div className="card">
            <h2>House</h2>
            <label htmlFor="house-name-edit">House name</label>
            <input id="house-name-edit" defaultValue={house.name} onBlur={(e) => { if (e.target.value && e.target.value !== house.name) saveHouse({ name: e.target.value }) }} />
            <label htmlFor="house-notes">Shared notes — bin day, landlord, boiler codes…</label>
            <textarea id="house-notes" rows="4" defaultValue={house.notes} onBlur={(e) => saveHouse({ notes: e.target.value })} />
            <p className="muted">Changes save when you click away from the box.</p>
          </div>
          <div className="card">
            <h2>Housemates</h2>
            <ul className="clean">{housemates.map((h) => (
              <li key={h.id} className="row">
                <span>{h.name} · chores done: {completions.filter((c) => c.completed_by_housemate_id === h.id).length} · money fronted: {gbp(expenses.filter((e) => e.payer_housemate_id === h.id).reduce((s, e) => s + e.amount_pence, 0))}</span>
                <button className="btn ghost small" onClick={() => renameHousemate(h.id, h.name)}>Rename</button>
              </li>))}
              {housemates.length === 0 && <li className="muted">No housemates yet.</li>}
            </ul>
            <form onSubmit={addHousemate}>
              <label htmlFor="housemate-name">Housemate name</label>
              <input id="housemate-name" value={newMate} onChange={(e) => setNewMate(e.target.value)} placeholder="e.g. Alex" />
              <p><button className="btn" type="submit">Add housemate</button></p>
            </form>
          </div>
          <div className="card">
            <h2>Invite housemates</h2>
            <p>Share a single-use invite code — it expires in 7 days. New housemates sign in with a magic email link, then enter the code to join this house.</p>
            <p><button className="btn" onClick={makeInvite}>Create invite code</button></p>
            {invite && <p><strong>Invite code: {invite}</strong> (valid 7 days, one use)</p>}
          </div>
          <div className="card">
            <h2>Pricing — per house, per month</h2>
            <label htmlFor="price">Price per house (£/month): £{price.toFixed(2)}</label>
            <input id="price" type="range" min="0" max="10" step="0.5" value={price}
              onChange={(e) => { setPrice(Number(e.target.value)); saveHouse({ pricing_per_house: Number(e.target.value) }) }} />
            <label htmlFor="households">Paying households</label>
            <input id="households" type="range" min="1" max="100" step="1" value={households} onChange={(e) => setHouseholds(Number(e.target.value))} />
            <p>{households} households × £{price.toFixed(2)} = <strong>£{(price * households).toFixed(2)}/month</strong> (£{(price * households * 12).toFixed(2)}/year)</p>
            <label htmlFor="pricing-notes">Pricing notes</label>
            <textarea id="pricing-notes" rows="3" defaultValue={house.pricing_notes} onBlur={(e) => saveHouse({ pricing_notes: e.target.value })} />
          </div>
        </div>
      )}

      {tab === 'launch' && (
        <div className="card">
          <h2>Launch guide</h2>
          <p>{doneSteps} of {LAUNCH_STEPS.length} steps done.</p>
          {LAUNCH_STEPS.map((s) => (
            <label key={s.key} className="check">
              <input type="checkbox" checked={!!launch[s.key]} onChange={(e) => toggleLaunch(s.key, e.target.checked)} />
              <span style={{ textDecoration: launch[s.key] ? 'line-through' : 'none' }}>{s.label}</span>
            </label>
          ))}
          <p className="muted">Step 1 means talking to 10 households about the problem — the last chore argument and the last awkward money chat are good prompts. Do not tick it until that is actually done.</p>
        </div>
      )}
    </div>
  )
}
