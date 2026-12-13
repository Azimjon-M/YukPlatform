// Boshqaruv markazi: chapda menyu (tor ekranda — yuqorida), o'ngda tanlangan sahifa.
import { Fragment, useEffect, useState, useSyncExternalStore } from "react";
import { AccountSettings } from "./AccountSettings.jsx";
import { get } from "./api.js";
import { errorText, unseenCount } from "./errorInfo.js";
import { onUncaughtError, useErrorsSeenAt, useLocalErrors } from "./errors.js";
import { ErrorBoundary, ErrorScreen } from "./ErrorScreen.jsx";
import { formatNumber, formatTime } from "./format.js";
import { useApi, useLiveStatus } from "./hooks.js";
import { Icon } from "./icons.jsx";
import { Link, usePathname } from "./navigation.jsx";
import { LoginPage } from "./LoginPage.jsx";
import { signOut, subscribeSession, sessionState } from "./session.js";
import { OVERVIEW_INTERVAL_MS, OverviewContext } from "./overview.js";
import { AdminsPage } from "./pages/AdminsPage.jsx";
import { AiPage } from "./pages/AiPage.jsx";
import { DriversPage } from "./pages/DriversPage.jsx";
import { ErrorsPage } from "./pages/ErrorsPage.jsx";
import { LoadsPage } from "./pages/LoadsPage.jsx";
import { OverviewPage } from "./pages/OverviewPage.jsx";
import { PlansPage } from "./pages/PlansPage.jsx";
import { StarsPage } from "./pages/StarsPage.jsx";
import { PromosPage } from "./pages/PromosPage.jsx";
import { ProcessesPage } from "./pages/ProcessesPage.jsx";
import { QueuePage } from "./pages/QueuePage.jsx";
import { SourcesPage } from "./pages/SourcesPage.jsx";
import { RequiredChatsPage } from "./pages/RequiredChatsPage.jsx";
import { AppPage } from "./pages/AppPage.jsx";
import { ROUTES, childFor, routeFor } from "./router.js";
import { PaymentPrompt } from "./PaymentPrompt.jsx";
import { PaymentsPage } from "./pages/PaymentsPage.jsx";
import { ToastProvider, useTitle, useToast } from "./ui.jsx";

const PAGES = {
  overview: OverviewPage,
  loads: LoadsPage,
  queue: QueuePage,
  drivers: DriversPage,
  app: AppPage,
  payments: PaymentsPage,
  plans: PlansPage,
  stars: StarsPage,
  promos: PromosPage,
  sources: SourcesPage,
  required: RequiredChatsPage,
  processes: ProcessesPage,
  ai: AiPage,
  errors: ErrorsPage,
  admins: AdminsPage,
};

function NotFound() {
  useTitle("Sahifa topilmadi");
  return <ErrorScreen kind="notfound" path={usePathname()} />;
}

// Kirish holati: serverga «men kirmishmanmi?» deb so'raladi (session.js). 401 chiqsa — qaytadan kirish sahifasi.
function useSession() {
  return useSyncExternalStore(subscribeSession, sessionState, sessionState);
}

// Yon paneldagi «Chiqish» — sessiya cookie'sini o'chiradi (parol o'zgarmaydi)
function SignOut() {
  const [busy, setBusy] = useState(false);
  return (
    <button type="button" className="link-button sidebar-exit" disabled={busy} onClick={async () => { setBusy(true); try { await signOut(); } finally { setBusy(false); } }}>
      Chiqish
    </button>
  );
}

// Tugma bosilganda / fonda chiqqan (ushlanmagan) xato — qizil xabarcha; batafsili «Xatolar» bo'limida
function UncaughtToasts() {
  const notify = useToast();
  useEffect(() => onUncaughtError((error) => notify(`Kutilmagan xato: ${errorText(error)} — batafsil «Xatolar» bo'limida`, "critical", { record: false })), [notify]);
  return null;
}

// Oxirgi marta «Xatolar» ochilgandan keyin chiqqan xatolar soni (server + brauzer; ogohlantirishlar sanalmaydi)
function useUnseenErrors(overview) {
  const seenAt = useErrorsSeenAt();
  const local = useLocalErrors();
  const server = overview.data?.errors?.errors ?? [];
  return unseenCount(server, seenAt) + unseenCount(local.filter((e) => e.level === "error").map((e) => e.last), seenAt);
}

function Sidebar({ current, child, overview }) {
  const [open, setOpen] = useState(false);
  useEffect(() => setOpen(false), [current, child]);
  // Kichik bo'limlar yonidagi son: ro'yxatdan o'tgan haydovchilar / yuk beruvchilar
  const roleTotals = { haydovchi: overview.data?.metrics?.drivers?.total, yuk_beruvchi: overview.data?.metrics?.shippers?.total };
  const waiting = overview.data?.metrics?.queue?.waiting;
  const failed = overview.data?.metrics?.queue?.failed ?? 0;
  const online = overview.data && !overview.error;
  const live = useLiveStatus();
  const unseen = useUnseenErrors(overview);
  // Tayinlangan admin «Adminlar» bo'limini ko'rmaydi (server ham 403 beradi)
  const isOwner = useSession().role !== "admin";

  return (
    <aside className={`sidebar ${open ? "is-open" : ""}`}>
      <div className="brand">
        <span className="brand-mark" aria-hidden="true">
          <Icon name="loads" size={18} />
        </span>
        <span className="brand-text">
          <strong>Yuk Ekspert</strong>
          <small>Boshqaruv markazi</small>
        </span>
        <button
          type="button"
          className="menu-button"
          aria-expanded={open}
          aria-controls="main-nav"
          aria-label={open ? "Menyuni yopish" : "Menyuni ochish"}
          onClick={() => setOpen((v) => !v)}
        >
          <Icon name={open ? "close" : "menu"} />
        </button>
      </div>
      <nav id="main-nav" className="nav" aria-label="Asosiy menyu">
        {ROUTES.filter((route) => isOwner || !route.ownerOnly).map((route) => (
          <Fragment key={route.id}>
            <Link to={route.path} className={`nav-link ${current?.id === route.id ? (child ? "is-open" : "is-active") : ""}`} aria-current={current?.id === route.id && !child ? "page" : undefined}>
              <Icon name={route.id} />
              <span>{route.title}</span>
              {route.id === "queue" && waiting != null && (
                <span className={`nav-count ${failed ? "has-failed" : ""}`} title={failed ? `${formatNumber(waiting)} ta navbatda · ${failed} ta xato` : `${formatNumber(waiting)} ta e'lon navbatda`}>
                  {formatNumber(waiting)}
                </span>
              )}
              {route.id === "errors" && unseen > 0 && (
                <span className="nav-count has-failed" title={`Oxirgi ko'rganingizdan keyin ${unseen} ta yangi xato`}>
                  {formatNumber(unseen)}
                </span>
              )}
            </Link>
            {route.children?.map((sub) => (
              <Link key={sub.path} to={sub.path} className={`nav-link nav-sub ${child?.path === sub.path ? "is-active" : ""}`} aria-current={child?.path === sub.path ? "page" : undefined}>
                <span>{sub.title}</span>
                {roleTotals[sub.role] != null && <span className="nav-count">{formatNumber(roleTotals[sub.role])}</span>}
              </Link>
            ))}
          </Fragment>
        ))}
      </nav>
      {/* Jonli — bot bazaga yozishi bilan sahifa o'zi yangilanadi (live.js); bo'lmasa — eskicha, har 10 s */}
      <div className="sidebar-foot" title={online && live !== "live" ? "Jonli ulanish yo'q — sahifalar har bir necha soniyada yangilanadi" : undefined}>
        <span
          className={`dot ${online ? "dot-good" : overview.error ? "dot-critical" : "dot-neutral"}${online && live === "live" ? " is-live" : ""}`}
          aria-hidden="true"
        />
        {online
          ? `${live === "live" ? "Jonli" : "Server ulangan"} · ${formatTime(overview.updatedAt, { seconds: true })}`
          : overview.error
            ? overview.error.kind === "timeout"
              ? "Server javob bermayapti"
              : overview.error.kind === "server"
                ? "Serverda xato"
                : "Server bilan aloqa yo'q"
            : "Ulanmoqda…"}
      </div>
      {/* Kirayotgan odamning logini ko'rinib turmaydi (xavfsizlik), shuning uchun Hisob oynasida ochiladi */}
      <div className="sidebar-exit-row">
        <AccountSettings />
        <SignOut />
      </div>
    </aside>
  );
}

// Kirish holati shu yerda tekshiriladi. MUHIM: panelning o'zini alohida komponentga (Shell) ajratdik —
// sababi hook'lar soni har renderda bir xil bo'lishi shart. Agar «if (!signedIn) return <LoginPage/>» dan
// keyin usePathname/useApi ishlatilsa, kirishdan keyingi renderda hook'lar ko'payib React #310 bilan yiqiladi
// (2026-11-11: dashboard paroldan keyin oq ekran bo'lgani aynan shu edi).
export function App() {
  const session = useSession();
  if (!session.signedIn) return <LoginPage />;
  return <Shell />;
}

function Shell() {
  const pathname = usePathname();
  const route = routeFor(pathname);
  const child = childFor(pathname);
  const overview = useApi(() => get("/api/overview"), [], {
    interval: OVERVIEW_INTERVAL_MS,
    // Bosh sahifa va yon panel: hamma narsa shu so'rovda (og'irroq) — jonli, lekin 3 s da bir martadan ko'p emas
    live: ["posts", "loads", "drivers", "ai", "processes", "errors"],
    liveGapMs: 3000,
  });
  const session = useSession();
  const Page = route && !(route.ownerOnly && session.role === "admin") ? PAGES[route.id] : NotFound;

  return (
    <OverviewContext.Provider value={overview}>
      <ToastProvider>
        <UncaughtToasts />
        {/* Tasdiq kutayotgan to'lov — qaysi sahifada bo'lsangiz ham modal bo'lib chiqadi */}
        <PaymentPrompt />
        <div className="app">
          <a className="skip-link" href="#main">
            Asosiy qismga o'tish
          </a>
          <Sidebar current={route} child={child} overview={overview} />
          <main id="main" className="main" tabIndex={-1}>
            {/* Sahifa yiqilsa — faqat shu qism xato sahifasiga almashadi, menyu ishlab turadi; boshqa bo'limga o'tsangiz — qaytadan */}
            <ErrorBoundary key={route?.id ?? "404"}>
              <Page />
            </ErrorBoundary>
          </main>
        </div>
      </ToastProvider>
    </OverviewContext.Provider>
  );
}
