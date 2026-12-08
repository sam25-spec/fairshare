import { useState } from 'react'
import { supabase } from '../supabaseClient.js'

// Email magic-link sign-in. No passwords are stored in FairShare itself:
// Supabase sends a link to the email address; clicking it signs you in.
export default function Auth() {
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')

  async function sendLink(e) {
    e.preventDefault()
    setError('')
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: window.location.origin },
    })
    if (error) setError(error.message)
    else setSent(true)
  }

  if (sent) {
    return (
      <div className="card">
        <h2>Check your email</h2>
        <p>We sent a sign-in link to <strong>{email}</strong>. Click it to sign in — no password needed.</p>
        <p className="muted">The link expires, so open it soon. If it does not arrive, check spam.</p>
        <button className="btn ghost" onClick={() => setSent(false)}>Use a different email</button>
      </div>
    )
  }

  return (
    <div className="card">
      <h2>Sign in to FairShare</h2>
      <p>Enter your email and we will send you a magic sign-in link.</p>
      <form onSubmit={sendLink}>
        <label htmlFor="auth-email">Email address</label>
        <input id="auth-email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" />
        <p><button className="btn" type="submit">Email me a sign-in link</button></p>
      </form>
      {error && <p className="error">{error}</p>}
    </div>
  )
}
