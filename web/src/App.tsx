import { NavLink, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { IconCheck, IconChat, IconHome, IconLibrary, IconMic, IconSettings } from "./components/Icons";
import { useSession } from "./lib/auth";
import { Ask } from "./pages/Ask";
import { Home } from "./pages/Home";
import { Library } from "./pages/Library";
import { MeetingPage } from "./pages/Meeting";
import { Record } from "./pages/Record";
import { Settings } from "./pages/Settings";
import { Tasks } from "./pages/Tasks";
import { SignIn } from "./pages/SignIn";

const NAV = [
  { to: "/", label: "Home", icon: IconHome, end: true },
  { to: "/meetings", label: "Meetings", icon: IconLibrary },
  { to: "/tasks", label: "Tasks", icon: IconCheck },
  { to: "/ask", label: "Ask", icon: IconChat },
  { to: "/settings", label: "Settings", icon: IconSettings },
];

export function App() {
  const session = useSession();
  const location = useLocation();
  if (session === undefined) return <div className="boot" aria-busy="true" />;
  if (session === null) return <SignIn />;
  const recording = location.pathname.startsWith("/record");

  return (
    <div className={`shell${recording ? " shell--focus" : ""}`}>
      <aside className="rail" aria-label="Main">
        <div className="brand">
          <span className="brand__mark" aria-hidden>T</span>
          <span className="brand__name">TeamVoice</span>
        </div>
        <NavLink to="/record" className="rail__record">
          <IconMic /> New recording
        </NavLink>
        <nav className="rail__nav">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className="rail__link">
              <Icon /> {label}
            </NavLink>
          ))}
        </nav>
        <p className="rail__foot">Speech by Sarvam AI</p>
      </aside>

      <main className="main" id="main">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/meetings" element={<Library />} />
          <Route path="/tasks" element={<Tasks />} />
          <Route path="/record" element={<Record />} />
          <Route path="/m/:id" element={<MeetingPage />} />
          <Route path="/ask" element={<Ask />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      {!recording && (
        <nav className="tabbar" aria-label="Main">
          {NAV.slice(0, 2).map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className="tabbar__link">
              <Icon /> <span>{label}</span>
            </NavLink>
          ))}
          <NavLink to="/record" className="tabbar__record" aria-label="New recording">
            <IconMic width={24} height={24} />
          </NavLink>
          {NAV.slice(2).map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className="tabbar__link">
              <Icon /> <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}
