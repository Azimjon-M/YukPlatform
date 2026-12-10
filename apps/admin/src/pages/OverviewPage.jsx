// Bosh sahifa: tizim holati, asosiy KPI ko'rsatkichlar, 24 soatlik oqim va tahlil, obuna/ilova/manbalar/tarqatish,
// jarayonlar va sozlamalar. Ma'lumot: GET /api/overview (App har 10 s + SSE orqali yangilaydi).
import { aiTotals } from "../aiStatus.js";
import { get } from "../api.js";
import { formatNumber, formatTime } from "../format.js";
import { useApi, useLiveStatus } from "../hooks.js";
import { HourlyChart } from "../HourlyChart.jsx";
import { configChecklist, throughput } from "../metrics.js";
import { Link } from "../navigation.jsx";
import { useOverview } from "../overview.js";
import { ProcessCard } from "../ProcessCard.jsx";
import { Async, Badge, Button, Card, PageHeader, useTitle } from "../ui.jsx";

const sum = (values = []) => values.reduce((a, b) => a + b, 0);
const percent = (part, total) => (total > 0 ? Math.round((part / total) * 100) : null);
const secondsLabel = (sec) => (sec == null ? "—" : sec < 90 ? `${formatNumber(sec)} s` : `${formatNumber(sec / 60, 1)} daq`);
const sumLabel = (amount) => `${formatNumber(amount)} so'm`;

function graceText(release) {
  if (!release) return "Joylanmagan";
  if (release.mandatory) return `v${release.version} · majburiy`;
  const h = Math.ceil((release.remainingMs ?? 0) / 3600_000);
  return h > 0 ? `v${release.version} · ${h}s o'tish davri` : `v${release.version}`;
}

const TONE_ICON = { good: "✓", warning: "!", serious: "!", critical: "✖", neutral: "•" };

function KpiCard({ label, value, unit, sub, pills = [], tone = "info", to }) {
  return (
    <section className={`dash-kpi dash-kpi-${tone}`}>
      <div className="dash-kpi-top">
        <span className="dash-kpi-label">{label}</span>
        {to && (
          <Link className="dash-kpi-link" to={to}>
            Ochish →
          </Link>
        )}
      </div>
      <div className="dash-kpi-value">
        {value}
        {unit && <span className="dash-kpi-unit">{unit}</span>}
      </div>
      {sub && <p className="dash-kpi-sub">{sub}</p>}
      {pills.length > 0 && (
        <div className="dash-kpi-pills">
          {pills.map((p) => (
            <Badge key={p.text} tone={p.tone ?? "neutral"}>
              {p.text}
            </Badge>
          ))}
        </div>
      )}
    </section>
  );
}

function MetricRows({ rows }) {
  return (
    <dl className="dash-rows">
      {rows.map((r) => (
        <div className="dash-row" key={r.label}>
          <dt>{r.label}</dt>
          <dd>{r.badge ? <Badge tone={r.tone ?? "neutral"}>{r.value}</Badge> : r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

function RatioBar({ parts }) {
  const total = parts.reduce((n, p) => n + (p.value || 0), 0);
  if (total <= 0) return null;
  return (
    <div className="dash-bar-wrap">
      <div className="dash-bar" aria-hidden="true">
        {parts.map((p) =>
          p.value > 0 ? <span key={p.label} className={`dash-bar-seg seg-${p.tone}`} style={{ width: `${(p.value / total) * 100}%` }} /> : null,
        )}
      </div>
      <div className="dash-bar-legend">
        {parts.map((p) => (
          <span key={p.label}>
            <i className={`seg-dot seg-${p.tone}`} />
            {p.label}: <strong>{formatNumber(p.value)}</strong>
          </span>
        ))}
      </div>
    </div>
  );
}

function HealthStrip({ metrics, processes, errorSummary }) {
  const t = throughput(metrics.lastHour, metrics.queue);
  const errorCount = (errorSummary?.errors?.length ?? 0) + (errorSummary?.warnings?.length ?? 0);
  const pendingPayments = metrics.plans?.pendingPayments ?? 0;
  const release = metrics.app?.latest;
  const runningProcs = processes.filter((p) => p.status === "running" || p.status === "external").length;

  return (
    <div className={`dash-health tone-${t.tone}`} role="status">
      <div className="dash-health-main">
        <span className="verdict-icon" aria-hidden="true">
          {TONE_ICON[t.tone]}
        </span>
        <div>
          <strong>{t.title}</strong>
          <p>{t.text}</p>
        </div>
      </div>
      <div className="dash-health-tags">
        <Link className="dash-tag" to="/jarayonlar">
          <Badge tone={runningProcs === processes.length ? "good" : "warning"}>
            Jarayonlar: {runningProcs}/{processes.length}
          </Badge>
        </Link>
        <Link className="dash-tag" to="/elonlar">
          <Badge tone={metrics.queue.waiting > 50 ? "warning" : "neutral"}>Navbat: {formatNumber(metrics.queue.waiting)}</Badge>
        </Link>
        <Link className="dash-tag" to={pendingPayments > 0 ? "/obuna" : "/xatolar"}>
          {pendingPayments > 0 ? (
            <Badge tone="warning">Cheklar: {formatNumber(pendingPayments)}</Badge>
          ) : (
            <Badge tone={errorCount > 0 ? "critical" : "good"}>Xatolar: {formatNumber(errorCount + metrics.queue.failed)}</Badge>
          )}
        </Link>
        {release && (
          <Link className="dash-tag" to="/ilova">
            <Badge tone={release.mandatory ? "info" : "warning"}>{graceText(release)}</Badge>
          </Link>
        )}
      </div>
    </div>
  );
}

// AI ulanishlari soni GET /api/ai dan (kalitlar endi AI sahifasida); ololmasa — .env dagi belgilar
function ConfigList({ config, processes }) {
  const ai = useApi(() => get("/api/ai"), [], { interval: 30_000, live: ["ai"], liveGapMs: 3000 });
  const botRunning = processes.some((p) => p.name === "bot" && (p.status === "running" || p.status === "external"));
  const totals = ai.data ? aiTotals(ai.data.keys, { botRunning }) : null;
  return (
    <ul className="checklist">
      {configChecklist(config, totals).map((row) => (
        <li key={row.id}>
          <Badge tone={row.ok === true ? "good" : row.ok === false ? "critical" : "neutral"} icon={row.ok === true ? "✓" : row.ok === false ? "✗" : "–"}>
            {row.ok === true ? "Bor" : row.ok === false ? "Yo'q" : "Ixtiyoriy"}
          </Badge>
          <span className="check-label">{row.href ? <Link to={row.href}>{row.label}</Link> : row.label}</span>
          <span className="check-value">{row.value}</span>
        </li>
      ))}
    </ul>
  );
}

export function OverviewPage() {
  useTitle("Bosh sahifa");
  const overview = useOverview();
  const live = useLiveStatus() === "live";

  return (
    <>
      <PageHeader
        title="Boshqaruv markazi"
        subtitle={
          overview.updatedAt
            ? `${live ? "Jonli — o'zgarish bilan yangilanadi" : "Har 10 soniyada yangilanadi"} · ${formatTime(overview.updatedAt, { seconds: true })}`
            : "Tizim holati bir qarashda"
        }
        actions={
          <Button onClick={overview.reload} busy={overview.loading && overview.data != null}>
            Yangilash
          </Button>
        }
      />
      <Async state={overview}>
        {({ metrics, processes, config, errors }) => {
          const totalPosts = sum(metrics.hourly?.posts);
          const verdictTotal = (metrics.verdict?.loads ?? 0) + (metrics.verdict?.chatter ?? 0);
          const loadShare = percent(metrics.verdict?.loads ?? 0, verdictTotal);
          const users = metrics.users ?? {};
          const plans = metrics.plans ?? {};
          const app = metrics.app ?? {};
          const chats = metrics.chats ?? {};
          const sources = metrics.sources ?? {};
          const tgAccounts = metrics.tgAccounts ?? {};
          const shares = metrics.shares ?? {};
          const parsedBy = metrics.parsedBy ?? {};

          return (
            <div className="stack">
              <HealthStrip metrics={metrics} processes={processes} errorSummary={errors} />

              <div className="dash-kpis">
                <KpiCard
                  label={`Kelgan e'lonlar (${metrics.hours} soat)`}
                  value={formatNumber(totalPosts)}
                  to="/elonlar"
                  tone="info"
                  sub={`oxirgi soatda ${formatNumber(metrics.lastHour.posts)} · takror ${formatNumber(metrics.lastHour.duplicates)}`}
                  pills={[
                    ...(loadShare != null ? [{ text: `Yuk e'loni ${loadShare}%`, tone: "good" }] : []),
                    { text: `Navbat ${formatNumber(metrics.queue.waiting)}`, tone: metrics.queue.waiting > 50 ? "warning" : "neutral" },
                  ]}
                />
                <KpiCard
                  label={`Haydovchiga yetdi (${metrics.hours} soat)`}
                  value={formatNumber(metrics.feed?.posts ?? 0)}
                  unit="e'lon"
                  to="/yuklar"
                  tone="good"
                  sub={`${formatNumber(metrics.feed?.sent ?? 0)} xabar · ${formatNumber(metrics.feed?.drivers ?? 0)} haydovchiga · tezlik ${secondsLabel(metrics.lastHour.feedDelaySec)}`}
                  pills={[
                    { text: `📞 Qo'ng'iroq ${formatNumber(metrics.feed?.calls ?? 0)}`, tone: "good" },
                    ...(metrics.feed?.failed ? [{ text: `Yetmadi ${formatNumber(metrics.feed.failed)}`, tone: "warning" }] : []),
                  ]}
                />
                <KpiCard
                  label="Foydalanuvchilar"
                  value={formatNumber(users.active24h ?? metrics.drivers.active)}
                  unit={`/ ${formatNumber(users.total ?? metrics.drivers.total)}`}
                  to="/foydalanuvchilar"
                  tone={plans.pendingPayments > 0 ? "warning" : "info"}
                  sub={`24s faol · haydovchi ${formatNumber(metrics.drivers.active)}/${formatNumber(metrics.drivers.total)} · yuk beruvchi ${formatNumber(metrics.shippers.active)}/${formatNumber(metrics.shippers.total)}`}
                  pills={[
                    { text: `Pro ${formatNumber(plans.pro ?? 0)}`, tone: "info" },
                    { text: `Max ${formatNumber(plans.max ?? 0)}`, tone: "good" },
                    ...(plans.pendingPayments ? [{ text: `Chek ${formatNumber(plans.pendingPayments)}`, tone: "warning" }] : []),
                  ]}
                />
                <KpiCard
                  label="Mobil ilova (YukApp)"
                  value={formatNumber(app.online ?? 0)}
                  unit={`/ ${formatNumber(app.users ?? 0)}`}
                  to="/ilova"
                  tone={app.outdated > 0 ? "warning" : "good"}
                  sub={`onlayn / jami foydalanuvchi · ${formatNumber(app.devices ?? 0)} qurilma · bugun ${formatNumber(app.today ?? 0)}`}
                  pills={[
                    { text: `Push ${formatNumber(app.pushUsers ?? 0)}`, tone: "neutral" },
                    ...(app.outdated > 0 ? [{ text: `Eskirgan ${formatNumber(app.outdated)}`, tone: "warning" }] : []),
                    { text: `Chat ${formatNumber(chats.messages24h ?? 0)}`, tone: "info" },
                  ]}
                />
              </div>

              <div className="dash-analytics">
                <Card title={`Oxirgi ${metrics.hours} soat — soatma-soat oqim`} actions={<Link to="/yuklar">Yuklar ro'yxati</Link>}>
                  <p className="muted small chart-hint">
                    Chiziqlar orasidagi farq — e'lon emas (reklama, suhbat) yoki haydovchilar filtriga tushmagan xabarlar. Takrorlar chiqarib tashlangan.
                  </p>
                  <HourlyChart hourly={metrics.hourly} now={metrics.now} />
                </Card>

                <Card title="Oxirgi soat va tahlil" actions={<Link to="/elonlar">Navbat</Link>}>
                  <div className="mini-stats">
                    <div>
                      <span className="mini-label">E'lonlar (1s)</span>
                      <strong>{formatNumber(metrics.lastHour.posts)}</strong>
                    </div>
                    <div>
                      <span className="mini-label">Takrorlar</span>
                      <strong>{formatNumber(metrics.lastHour.duplicates)}</strong>
                    </div>
                    <div>
                      <span className="mini-label">Yetkazildi</span>
                      <strong>{formatNumber(metrics.lastHour.feedPosts ?? 0)}</strong>
                    </div>
                    <div>
                      <span className="mini-label">Xato / Navbat</span>
                      <strong className={metrics.queue.failed ? "danger-text" : ""}>
                        {formatNumber(metrics.queue.failed)} / {formatNumber(metrics.queue.waiting)}
                      </strong>
                    </div>
                  </div>
                  <MetricRows
                    rows={[
                      { label: "Qoidaviy parser (rules)", value: formatNumber(parsedBy.rules ?? 0) },
                      { label: "Tezkor model (fast)", value: formatNumber(parsedBy.fast ?? 0) },
                      { label: "AI tahlil", value: formatNumber(parsedBy.ai ?? 0) },
                      { label: "Yuk beruvchilar yuki", value: formatNumber(parsedBy.shipper ?? 0), badge: true, tone: "info" },
                      { label: "Aloqa yo'q (yopildi)", value: formatNumber(parsedBy.noContact ?? 0) },
                      {
                        label: "Ovozli / dumaloq video",
                        value: `${formatNumber(metrics.media?.voice ?? 0)} / ${formatNumber(metrics.media?.round ?? 0)}`,
                      },
                    ]}
                  />
                </Card>
              </div>

              <div className="dash-modules">
                <Card title="Obuna va to'lovlar" actions={<Link to="/obuna">Boshqarish</Link>}>
                  <RatioBar
                    parts={[
                      { label: "Free", value: plans.free ?? 0, tone: "muted" },
                      { label: "Pro", value: plans.pro ?? 0, tone: "info" },
                      { label: "Max", value: plans.max ?? 0, tone: "good" },
                    ]}
                  />
                  <MetricRows
                    rows={[
                      {
                        label: "Tekshiruvdagi cheklar",
                        value: formatNumber(plans.pendingPayments ?? 0),
                        badge: true,
                        tone: plans.pendingPayments > 0 ? "warning" : "good",
                      },
                      { label: `Tasdiqlangan (${metrics.hours}s)`, value: `${formatNumber(plans.confirmed24h ?? 0)} ta` },
                      { label: `Tushum (${metrics.hours}s)`, value: sumLabel(plans.revenue24h ?? 0) },
                      { label: "Telefon raqami bor", value: formatNumber(users.withPhone ?? 0) },
                      { label: "Pauzadagi hisoblar", value: formatNumber(users.paused ?? 0) },
                    ]}
                  />
                </Card>

                <Card title="Manbalar va tarqatish" actions={<Link to="/manbalar">Manbalar</Link>}>
                  <MetricRows
                    rows={[
                      {
                        label: "Faol guruhlar",
                        value: `${formatNumber(sources.enabled ?? 0)} / ${formatNumber(sources.total ?? 0)}`,
                        badge: true,
                        tone: "good",
                      },
                      { label: "Sinov / tekshiruvda", value: formatNumber(sources.checking ?? 0) },
                      { label: "Qo'shilish navbati", value: formatNumber(sources.joinWanted ?? 0) },
                      {
                        label: "Telegram akkauntlar",
                        value: `${formatNumber(tgAccounts.ok ?? 0)} ishlayapti${tgAccounts.broken ? ` · ${tgAccounts.broken} xato` : ""}`,
                        badge: true,
                        tone: tgAccounts.broken > 0 ? "warning" : "good",
                      },
                      { label: "Tarqatish guruhlari", value: `${formatNumber(shares.readyTargets ?? 0)} / ${formatNumber(shares.targets ?? 0)}` },
                      {
                        label: `Tarqatildi (${metrics.hours}s)`,
                        value: `${formatNumber(shares.sent24h ?? 0)} · navbat ${formatNumber(shares.queued ?? 0)}`,
                      },
                    ]}
                  />
                </Card>

                <Card title="Ilova va shaxsiy chatlar" actions={<Link to="/ilova">Ilova</Link>}>
                  <MetricRows
                    rows={[
                      {
                        label: "APK versiyasi",
                        value: graceText(app.latest),
                        badge: true,
                        tone: app.latest ? (app.latest.mandatory ? "info" : "warning") : "neutral",
                      },
                      {
                        label: "Eskirgan ilovada",
                        value: formatNumber(app.outdated ?? 0),
                        badge: true,
                        tone: app.outdated > 0 ? "warning" : "good",
                      },
                      { label: `Shaxsiy xabarlar (${metrics.hours}s)`, value: formatNumber(chats.messages24h ?? 0) },
                      { label: `Ovozli xabarlar (${metrics.hours}s)`, value: formatNumber(chats.voice24h ?? 0) },
                      { label: "Faol suhbatlar", value: formatNumber(chats.pairs24h ?? 0) },
                      { label: "O'qilmagan xabarlar", value: formatNumber(chats.unread ?? 0) },
                    ]}
                  />
                </Card>
              </div>

              <div className="grid-2">
                <Card title="Jarayonlar" actions={<Link to="/jarayonlar">Loglar</Link>}>
                  <div className="process-list">
                    {processes.map((proc) => (
                      <ProcessCard key={proc.name} proc={proc} onChanged={overview.reload} />
                    ))}
                  </div>
                </Card>
                <Card title="Sozlamalar (.env)">
                  <ConfigList config={config} processes={processes} />
                  <p className="muted small">
                    Kalitlar xavfsizlik uchun yashirilgan. AI kalitlari — <Link to="/ai">AI sahifasida</Link>; qolganlari .env faylida.
                  </p>
                </Card>
              </div>
            </div>
          );
        }}
      </Async>
    </>
  );
}
