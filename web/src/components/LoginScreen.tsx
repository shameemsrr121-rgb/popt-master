import React, { useState } from 'react';
import { Lock, User as UserIcon, ArrowRight, ShieldCheck } from 'lucide-react';
import { User } from '../types';
import { supabase, hashPassword } from '../lib/supabase';

interface LoginScreenProps {
  onLoginSuccess: (user: User, rememberMe: boolean) => void;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState(() => localStorage.getItem('popt_remembered_username') || '');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(() => !!localStorage.getItem('popt_remembered_username'));
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState('');
  const [loginAttempts, setLoginAttempts] = useState(() => {
    const saved = sessionStorage.getItem('popt_login_attempts');
    return saved ? Number(saved) || 0 : 0;
  });
  const [lockoutUntil, setLockoutUntil] = useState<number | null>(() => {
    const saved = sessionStorage.getItem('popt_login_lockout');
    const ts = saved ? Number(saved) : 0;
    return ts > Date.now() ? ts : null;
  });

  const completeLogin = (user: User, sanitizedUser: string) => {
    setLoginAttempts(0);
    setLockoutUntil(null);
    sessionStorage.removeItem('popt_login_attempts');
    sessionStorage.removeItem('popt_login_lockout');
    if (rememberMe) {
      localStorage.setItem('popt_remembered_username', sanitizedUser);
    } else {
      localStorage.removeItem('popt_remembered_username');
    }
    onLoginSuccess(user, rememberMe);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();

    // Rate-limiting check: Prevent brute-force password guessing
    if (lockoutUntil && Date.now() < lockoutUntil) {
      const remainingSec = Math.ceil((lockoutUntil - Date.now()) / 1000);
      setErrorMessage(`Too many failed attempts. Please wait ${remainingSec} seconds.`);
      return;
    }

    setIsLoading(true);
    setErrorMessage('');

    try {
      const sanitizedUser = username.trim().toLowerCase();
      const sanitizedPass = password.trim();
      const hashedPass = await hashPassword(sanitizedPass);

      // Prefer server-side RPC so public.users password_hash is never exposed to the client
      const { data: rpcData, error: rpcError } = await supabase
        .rpc('verify_user_login_v2', {
          p_username: sanitizedUser,
          p_password_hash: hashedPass,
        });

      if (!rpcError && Array.isArray(rpcData)) {
        if (rpcData.length === 0) {
          handleFailedAttempt();
          setIsLoading(false);
          return;
        }
        completeLogin(rpcData[0] as User, sanitizedUser);
        return;
      }

      // Fallback if verify_user_login RPC has not yet been deployed to Supabase
      const { data, error } = await supabase
        .from('users')
        .select('id, username, full_name, role, is_admin, show_procurement, show_inventory, show_admin_panel, password_hash')
        .eq('username', sanitizedUser)
        .single();

      if (error || !data) {
        handleFailedAttempt();
        setIsLoading(false);
        return;
      }

      const isHashedMatch = data.password_hash === hashedPass;
      const isLegacyPlaintextMatch = data.password_hash === sanitizedPass;

      if (!isHashedMatch && !isLegacyPlaintextMatch) {
        handleFailedAttempt();
        setIsLoading(false);
        return;
      }

      // Automatically upgrade legacy plaintext password rows to SHA-256
      if (isLegacyPlaintextMatch && !isHashedMatch) {
        await supabase
          .from('users')
          .update({ password_hash: hashedPass })
          .eq('id', data.id);
      }

      // Sanitize user object to never hold password_hash in memory
      const safeUser = { ...data };
      delete (safeUser as any).password_hash;

      completeLogin(safeUser as User, sanitizedUser);
    } catch (err: any) {
      setErrorMessage('Login failed. Please check network connectivity.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleFailedAttempt = () => {
    const nextCount = loginAttempts + 1;
    setLoginAttempts(nextCount);
    sessionStorage.setItem('popt_login_attempts', String(nextCount));
    if (nextCount >= 5) {
      const until = Date.now() + 30000;
      setLockoutUntil(until); // 30-second lockout
      sessionStorage.setItem('popt_login_lockout', String(until));
      setErrorMessage('Too many failed attempts. Account locked for 30 seconds.');
    } else {
      setErrorMessage('Invalid username or password. Please try again.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-900 flex items-center justify-center p-4 relative overflow-hidden">
      {/* Background Glow */}
      <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-96 h-96 bg-indigo-500/20 rounded-full blur-3xl pointer-events-none" />

      <div className="bg-slate-800/90 border border-slate-700/80 rounded-3xl max-w-md w-full p-8 shadow-2xl backdrop-blur-xl relative z-10">
        {/* Logo & Header */}
        <div className="text-center mb-8">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-gradient-to-tr from-indigo-600 to-violet-500 flex items-center justify-center font-black text-2xl text-white shadow-xl shadow-indigo-500/40 mb-4">
            P
          </div>
          <h1 className="text-2xl font-black text-white tracking-tight">POPT Master</h1>
          <p className="text-xs text-slate-400 mt-1">Purchase Order Master, Sourcing Planner & Receiving</p>
        </div>

        {errorMessage && (
          <div className="mb-5 p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-semibold text-center">
            {errorMessage}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Username
            </label>
            <div className="relative">
              <UserIcon className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter username"
                autoComplete="username"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="w-full pl-10 pr-4 py-2.5 bg-slate-900/80 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                autoComplete="current-password"
                className="w-full pl-10 pr-4 py-2.5 bg-slate-900/80 border border-slate-700 rounded-xl text-sm text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                required
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none pt-0.5">
            <input
              type="checkbox"
              checked={rememberMe}
              onChange={(e) => setRememberMe(e.target.checked)}
              className="w-4 h-4 rounded border-slate-600 bg-slate-900 text-indigo-600 focus:ring-indigo-500"
            />
            <span className="text-xs font-semibold text-slate-300">Remember Me</span>
          </label>

          <button
            type="submit"
            disabled={isLoading}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-500 hover:to-indigo-600 text-white font-bold text-sm shadow-lg shadow-indigo-600/30 transition-all flex items-center justify-center gap-2 mt-2 disabled:opacity-50"
          >
            {isLoading ? 'Signing In...' : 'Sign In to Dashboard'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>
      </div>
    </div>
  );
};
