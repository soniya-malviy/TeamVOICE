// Sign-in: Google through Supabase Auth (same project the API verifies tokens against), or the API's
// local-development token "dev" (DEV_AUTH=true on the server) when Supabase isn't configured.

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { useEffect, useState } from "react";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
const DEV_KEY = "teamvoice.devToken";

export const supabase: SupabaseClient | null = url && anonKey ? createClient(url, anonKey) : null;
export const googleAvailable = supabase !== null;

type Listener = () => void;
const listeners = new Set<Listener>();
const notify = () => listeners.forEach((l) => l());
supabase?.auth.onAuthStateChange(() => notify());

export interface Session { email: string | null; dev: boolean }

export async function getToken(): Promise<string | null> {
  const dev = localStorage.getItem(DEV_KEY);
  if (dev) return dev;
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function getSession(): Promise<Session | null> {
  if (localStorage.getItem(DEV_KEY)) return { email: null, dev: true };
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session ? { email: data.session.user.email ?? null, dev: false } : null;
}

export async function signInWithGoogle(): Promise<void> {
  if (!supabase) throw new Error("Google sign-in needs VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY");
  const { error } = await supabase.auth.signInWithOAuth({ provider: "google", options: { redirectTo: window.location.origin } });
  if (error) throw error;
}

export function signInDev(token = "dev"): void {
  localStorage.setItem(DEV_KEY, token);
  notify();
}

export async function signOut(): Promise<void> {
  localStorage.removeItem(DEV_KEY);
  await supabase?.auth.signOut();
  notify();
}

/** undefined while loading, null when signed out. */
export function useSession(): Session | null | undefined {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  useEffect(() => {
    const load = () => void getSession().then(setSession);
    load();
    listeners.add(load);
    return () => void listeners.delete(load);
  }, []);
  return session;
}
