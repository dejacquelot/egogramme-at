import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { isAdminEmail } from "@/lib/admin-config";
import teamLogo from "@/assets/team-performance-logo.png";

const PUBLIC_LINKS = [
  { to: "/", label: "🧠 Test" },
  { to: "/duo", label: "👩‍❤️‍👨 Couple" },
  { to: "/famille", label: "🏡 Famille" },
  { to: "/orientation", label: "🧭 Orientation" },
  { to: "/scout", label: "Scout" },
  { to: "/apel", label: "🏛️ Association" },
  { to: "/equipe", label: "👥👥 Équipe" },
] as const;

const ADMIN_EXTRA = [
  { to: "/admin", label: "⚙️ Admin" },
  { to: "/stats", label: "📊 Statistiques" },
  { to: "/utilisateurs", label: "👥 Utilisateurs" },
] as const;

type UserInfo = { email: string; name: string } | null;

export function NavBar() {
  const [user, setUser] = useState<UserInfo>(null);
  const [authLoaded, setAuthLoaded] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      if (data.user) {
        const meta = data.user.user_metadata ?? {};
        setUser({
          email: data.user.email ?? "",
          name: (meta.full_name as string) ?? (meta.given_name as string) ?? data.user.email ?? "",
        });
      }
      setAuthLoaded(true);
    });
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_e, session) => {
      if (session?.user) {
        const meta = session.user.user_metadata ?? {};
        setUser({
          email: session.user.email ?? "",
          name:
            (meta.full_name as string) ?? (meta.given_name as string) ?? session.user.email ?? "",
        });
      } else {
        setUser(null);
      }
    });
    return () => subscription.unsubscribe();
  }, []);

  const admin = isAdminEmail(user?.email);

  const handleOAuth = async (provider: "google" | "linkedin_oidc") => {
    await supabase.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: window.location.href,
        ...(provider === "google" ? { queryParams: { prompt: "select_account" } } : {}),
      },
    });
  };

  const handleSignOut = async () => {
    await supabase.auth.signOut();
  };

  return (
    <nav
      aria-label="Navigation principale"
      className="z-50 w-full border-b border-gray-200 bg-white/90 backdrop-blur-sm shadow-sm sm:sticky sm:top-0"
    >
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-2 px-4 pt-2">
        <Link
          to="/"
          search={{ ref: undefined, inv: undefined, contexte: undefined, duo: undefined }}
          className="mr-2 flex shrink-0 items-center gap-2 hover:opacity-80 transition-opacity sm:mr-4"
        >
          <img src={teamLogo} alt="Team Performance" className="h-7 w-7 rounded" />
          <span className="hidden text-sm font-bold text-gray-700 tracking-tight sm:inline">
            Test de personnalité
          </span>
        </Link>

        {/* Auth zone — right side */}
        {authLoaded && (
          <div className="flex min-w-0 items-center gap-2">
            {user ? (
              <>
                <span className="hidden truncate text-xs text-gray-500 sm:inline">{user.name}</span>
                <button
                  onClick={handleSignOut}
                  className="rounded-md px-3 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 transition-colors"
                >
                  Déconnexion
                </button>
              </>
            ) : (
              <div className="relative flex items-center gap-1.5">
                <button
                  aria-label="Se connecter avec Google"
                  onClick={() => handleOAuth("google")}
                  className="inline-flex items-center gap-1.5 rounded-md bg-white border border-gray-300 hover:bg-gray-50 px-3 py-1.5 text-sm font-medium text-gray-700 transition-colors cursor-pointer"
                >
                  <svg viewBox="0 0 48 48" className="h-4 w-4" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.2.5 24 .5 14.6.5 6.5 5.8 2.6 13.5l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.5 24.5c0-1.6-.15-3.2-.45-4.7H24v9h12.6c-.55 2.9-2.2 5.4-4.7 7.1l7.6 5.9c4.4-4.1 7-10.1 7-17.3z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.5 19.6a14.6 14.6 0 000 8.8l-7.9 6.1A23.5 23.5 0 01.5 24c0-3.8.9-7.4 2.1-10.5l7.9 6.1z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 47.5c6.2 0 11.5-2 15.5-5.7l-7.6-5.9c-2.1 1.4-4.8 2.3-7.9 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.2 14.6 47.5 24 47.5z"
                    />
                  </svg>
                  <span className="hidden sm:inline">Google</span>
                </button>
                <button
                  aria-label="Se connecter avec LinkedIn"
                  onClick={() => handleOAuth("linkedin_oidc")}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#0A66C2] hover:bg-[#004182] px-3 py-1.5 text-sm font-medium text-white transition-colors cursor-pointer"
                >
                  <svg viewBox="0 0 24 24" className="h-4 w-4 fill-white" aria-hidden="true">
                    <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 01-2.063-2.065 2.064 2.064 0 112.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
                  </svg>
                  <span className="hidden sm:inline">LinkedIn</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-1 px-2 py-2 sm:px-4">
        {PUBLIC_LINKS.map((link) => (
          <Link
            key={link.to}
            to={link.to}
            className="whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900"
            activeOptions={{ exact: true }}
            activeProps={{ className: "bg-indigo-100 text-indigo-700" }}
          >
            {link.to === "/scout" && (
              <svg
                aria-hidden="true"
                focusable="false"
                width="20"
                height="20"
                viewBox="0 0 32 32"
                className="mr-1 inline-block align-middle"
              >
                <path fill="#315744" d="M3 32q1-9 13-9t13 9" />
                <path fill="#cc9167" d="M10 14h12v4q0 7-6 7t-6-7z" />
                <path fill="#d99c36" d="m9 24 7 3 7-3-7 8z" />
                <path fill="#806042" d="m6 13 3-8 4 1 3-4 4 4 3-1 3 8z" />
                <path fill="#453e30" d="M2 13q14-3 28 0v2q-14 3-28 0z" />
              </svg>
            )}
            {link.label}
          </Link>
        ))}
        {user && (
          <Link
            to="/mon-espace"
            className="ml-auto whitespace-nowrap rounded-md px-2.5 py-1.5 text-sm font-medium text-gray-600 hover:bg-gray-100"
            activeProps={{ className: "bg-indigo-100 text-indigo-700" }}
          >
            👥 Mon Espace
          </Link>
        )}
      </div>
      {admin && (
        <div role="group" aria-label="Administration" className="border-t border-gray-200">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-1 px-2 py-1 sm:px-4">
            {ADMIN_EXTRA.map(({ to, label }) => (
              <Link
                key={to}
                to={to}
                className="rounded-md px-2 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-100"
                activeProps={{ className: "bg-indigo-100 text-indigo-700" }}
              >
                {label}
              </Link>
            ))}
          </div>
        </div>
      )}
    </nav>
  );
}
