import { createRoot } from 'react-dom/client';
import { ArrowRight, Eye, EyeOff, LockKeyhole } from 'lucide-react';
import { useEffect, useState } from 'react';

import { Workspace } from './workspace.jsx';
import { IconButton, Notice, rpc } from './shared.jsx';
import './styles.css';

function SignIn({ server, setServer, feedback, restore, signIn }) {
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [visible, setVisible] = useState(false);
    const [remember, setRemember] = useState(true);
    const [busy, setBusy] = useState(false);

    async function submit(event) {
        event.preventDefault();
        setBusy(true);
        try {
            await signIn(server.trim(), username.trim(), password, remember);
        } finally {
            setBusy(false);
        }
    }

    return (
        <div className="login-shell">
            <aside className="login-brand">
                <div>
                    <h2>Keep the conversation going.</h2>
                    <p>Channels, direct messages, and threads in one place.</p>
                </div>
            </aside>
            <main className="login-main">
                <form className="login-form" onSubmit={submit}>
                    <div className="login-heading">
                        <h1>Sign in to Mattermost</h1>
                        <p>Connect to your workspace.</p>
                    </div>
                    <fieldset disabled={busy}>
                        <label htmlFor="server">Server URL</label>
                        <input id="server" type="url" placeholder="https://mattermost.example.com" value={server}
                            onChange={event => setServer(event.target.value)} autoFocus={!server} required />
                        <label htmlFor="username">Username or email</label>
                        <input id="username" value={username} onChange={event => setUsername(event.target.value)}
                            autoComplete="username" autoFocus={Boolean(server)} required />
                        <label htmlFor="password">Password</label>
                        <div className="password-field">
                            <input id="password" type={visible ? 'text' : 'password'} value={password}
                                autoComplete="current-password" onChange={event => setPassword(event.target.value)} required />
                            <IconButton icon={visible ? EyeOff : Eye} label={visible ? 'Hide password' : 'Show password'}
                                onClick={() => setVisible(!visible)} />
                        </div>
                        <label className="remember">
                            <input type="checkbox" checked={remember} onChange={event => setRemember(event.target.checked)} />
                            Stay signed in
                        </label>
                        {feedback?.message && <Notice>{feedback.message}</Notice>}
                        <button className="primary login-submit" type="submit" disabled={busy}>
                            {busy ? 'Signing in…' : <>Sign in <ArrowRight size={17} /></>}
                        </button>
                        {feedback?.canRetry && <button className="retry-session" type="button" onClick={restore}>Retry saved session</button>}
                    </fieldset>
                    <p className="login-note"><LockKeyhole size={13} /> Your password is never saved.</p>
                </form>
            </main>
        </div>
    );
}

function App() {
    const [server, setServer] = useState('');
    const [session, setSession] = useState(null);
    const [opening, setOpening] = useState(true);
    const [feedback, setFeedback] = useState(null);

    async function restore() {
        setOpening(true);
        setFeedback(null);
        try {
            const result = await rpc('restore');
            if (result?.server)
                setServer(result.server);
            if (result?.user)
                setSession(result);
            else if (result?.warning)
                setFeedback({ message: result.warning });
        } catch (error) {
            setFeedback({ message: error.message, canRetry: true });
        } finally {
            setOpening(false);
        }
    }

    useEffect(() => { void restore(); }, []);

    async function signIn(...args) {
        setFeedback(null);
        try {
            const result = await rpc('signIn', ...args);
            setServer(result.server);
            setSession(result);
        } catch (error) {
            setFeedback({ message: error.message });
        }
    }

    async function signOut() {
        const result = await rpc('signOut');
        setSession(null);
        setFeedback(result?.warning ? { message: result.warning } : null);
    }

    if (opening)
        return <main className="startup"><p>Opening workspace…</p></main>;
    if (session)
        return <Workspace user={session.user} server={session.server || server} warning={session.warning} signOut={signOut} />;
    return <SignIn server={server} setServer={setServer} feedback={feedback} restore={restore} signIn={signIn} />;
}

createRoot(document.getElementById('root')).render(<App />);
