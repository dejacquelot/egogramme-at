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
  const [mobileOpen, setMobileOpen] = useState(false);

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
    } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session?.user) {
        const meta = session.user.user_metadata ?? {};
        setUser({
          email: session.user.email ?? "",
          name:
            (meta.full_name as string) ?? (meta.given_name as string) ?? session.user.email ?? "",
        });
      } else setUser(null);
    });
    return () => subscription.unsubscribe();
  }, []);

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
    setMobileOpen(false);
  };
  const links = (mobile = false) =>
    PUBLIC_LINKS.map((link) => (
      <Link
        key={link.to}
        to={link.to}
        onClick={() => setMobileOpen(false)}
        className={`${mobile ? "block px-4 py-3" : "whitespace-nowrap px-2 py-2"} rounded-md text-sm font-medium text-gray-700 hover:bg-gray-100`}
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
    ));
  const login = (
    <div className="flex items-center gap-2">
      <button
        onClick={() => void handleOAuth("google")}
        className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50"
      >
        Google
      </button>
      <button
        onClick={() => void handleOAuth("linkedin_oidc")}
        className="rounded-md bg-[#0A66C2] px-3 py-2 text-sm font-medium text-white hover:bg-[#004182]"
      >
        LinkedIn
      </button>
    </div>
  );
  return (
    <nav
      aria-label="Navigation principale"
      className="sticky top-0 z-50 w-full border-b border-gray-200 bg-white shadow-sm"
    >
      <div className="mx-auto flex min-h-16 max-w-screen-2xl items-center gap-2 px-4">
        <Link
          to="/"
          search={{ ref: undefined, inv: undefined, contexte: undefined, duo: undefined }}
          aria-label="Accueil"
          className="shrink-0 rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-indigo-600"
        >
          <img src={teamLogo} alt="" className="h-8 w-8 rounded" />
        </Link>
        <div className="hidden items-center gap-1 xl:flex">{links()}</div>
        <div className="ml-auto hidden xl:block">
          {authLoaded &&
            (user ? (
              <details className="relative">
                <summary className="cursor-pointer list-none rounded-md bg-indigo-700 px-3 py-2 text-sm font-medium text-white hover:bg-indigo-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600">
                  👥 Mon Espace ▾
                </summary>
                <div className="absolute right-0 top-full mt-2 w-56 rounded-lg border border-gray-200 bg-white p-2 shadow-lg">
                  <p className="truncate px-3 py-2 text-xs text-gray-500">{user.name}</p>
                  <Link
                    to="/mon-espace"
                    onClick={(event) => {
                      const details = event.currentTarget.closest("details");
                      if (details) details.open = false;
                    }}
                    className="block rounded-md px-3 py-2 text-sm text-gray-700 hover:bg-gray-100"
                  >
                    Ouvrir Mon Espace
                  </Link>
                  <button
                    onClick={() => void handleSignOut()}
                    className="w-full rounded-md px-3 py-2 text-left text-sm text-gray-700 hover:bg-gray-100"
                  >
                    Déconnexion
                  </button>
                </div>
              </details>
            ) : (
              login
            ))}
        </div>
        <button
          type="button"
          aria-expanded={mobileOpen}
          aria-controls="mobile-navigation"
          onClick={() => setMobileOpen(!mobileOpen)}
          className="ml-auto rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 xl:hidden"
        >
          {mobileOpen ? "Fermer ✕" : "☰ Menu"}
        </button>
      </div>
      {mobileOpen && (
        <div
          id="mobile-navigation"
          className="max-h-[70vh] overflow-y-auto border-t border-gray-200 bg-white p-2 xl:hidden"
        >
          {links(true)}
          {authLoaded &&
            (user ? (
              <div className="mt-2 border-t border-gray-200 pt-2">
                <Link
                  to="/mon-espace"
                  onClick={() => setMobileOpen(false)}
                  className="block rounded-md px-4 py-3 text-sm font-medium text-indigo-700 hover:bg-indigo-50"
                >
                  👥 Mon Espace
                </Link>
                <button
                  onClick={() => void handleSignOut()}
                  className="w-full rounded-md px-4 py-3 text-left text-sm text-gray-700 hover:bg-gray-100"
                >
                  Déconnexion
                </button>
              </div>
            ) : (
              <div className="px-4 py-3">{login}</div>
            ))}
        </div>
      )}
      {isAdminEmail(user?.email) && (
        <div role="group" aria-label="Administration" className="border-t border-gray-200">
          <div className="mx-auto flex max-w-screen-2xl flex-wrap items-center gap-1 px-2 py-1 sm:px-4">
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
