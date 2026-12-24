import { useMemo, useState } from 'react'
import { placeAgg, placeById } from '../data'
import { ALT_META, allSlots, altKey, altSpot, assignSlotRides, BOOK_LABEL, EATERY_LABEL, effDay, gmapPlace, gmapRide, MEAL_LABEL, mealsOf, refTrip, routePreviewKey, SLOT_LABEL, SNOW_LABEL, sortEateries, stopId, stopOf, TIER_LABEL, type EffDay, type RouteSel, type RouteSels } from '../plan'
import { areaName, MODE_LABEL } from '../transit'
import type { AltKind, SgAlt, SgBooking, SgDay, SgEatery, SgLink, SgMeal, SgPlan, SgRide, SgRideSnow, SgStopRef, SgTierKey } from '../types'
import { Section, SupRefs } from './bits'
import { ModeTags } from './Transit'

/** 外部出处：官网、时刻表等，在新窗口打开，标出查阅日期 */
export function LinkRefs({ links }: { links?: SgLink[] }) {
  if (!links?.length) return null
  return (
    <span className="refs refs-links">
      {links.map((l) => (
        <a key={l.url} className="ref" href={l.url} target="_blank" rel="noreferrer" title={`${l.date} 查阅`}>{l.name} ↗</a>
      ))}
    </span>
  )
}

/** 兼容旧调用：帖子出处用上标，官网链接留在行尾 */
export function Refs({ refs, links }: { refs?: string[]; links?: SgLink[]; onTrip?: (id: string) => void }) {
  const list = (refs ?? []).map(refTrip).filter((t): t is NonNullable<typeof t> => !!t)
  if (!list.length && !links?.length) return null
  return (
    <span className="refs">
      <SupRefs refs={refs} />
      {links?.map((l) => (
        <a key={l.url} className="ref" href={l.url} target="_blank" rel="noreferrer" title={`${l.date} 查阅`}>{l.name} ↗</a>
      ))}
    </span>
  )
}

/** 已订 / 在订：写订的是什么，不写姓名、订单号 */
export function Booking({ b, compact }: { b?: SgBooking; compact?: boolean }) {
  if (!b) return null
  return (
    <p className={`booking booking-${b.status}`}>
      <b>{b.status === 'booked' ? '已订' : '在订'}</b>
      <span>
        {b.what}
        {!compact && b.free && <small className="booking-free">免费取消截止 {b.free}（当地时间）</small>}
        {!compact && b.note && <small>{b.note}</small>}
      </span>
    </p>
  )
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六']
/** 「1/5 周一」 */
export const fmtDay = (date?: string) => {
  if (!date) return ''
  const d = new Date(`${date}T00:00:00Z`)
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} 周${WEEK[d.getUTCDay()]}`
}
const shortDate = (date?: string) => (date ? `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}` : '')

export function AltMark({ kind }: { kind: AltKind }) {
  const m = ALT_META[kind]
  return <span className={`alt-mark alt-${kind}`} aria-label={m.label} title={m.label}>{m.icon}</span>
}

const placeName = (id: string) => placeById.get(id)?.name ?? id

/** 一个地点的名字：地图上有的可以点开（就地看小红书调研和照片，不丢失当前行程） */
const StopName = ({ id, onPlace, cls = '' }: { id: string; onPlace: (id: string) => void; cls?: string }) => {
  const p = placeById.get(id)
  if (!p) return null
  return p.offmap
    ? <span className={`stop stop-${p.kind} stop-off ${cls}`}>{p.name}</span>
    : <button className={`stop stop-${p.kind} ${cls}`} onClick={() => onPlace(id)}>{p.name}</button>
}

/** 地图上定位按钮：手机端无 hover，点击直接高亮并平移地图 */
const PinBtn = ({ onClick, active, label }: { onClick: () => void; active?: boolean; label: string }) => (
  <button type="button" className={`pin-btn ${active ? 'on' : ''}`} onClick={(e) => { e.stopPropagation(); onClick() }} aria-label={label} title={label}>
    定位
  </button>
)

/** 小红书调研条数徽章，提醒「点名字可看帖子与避坑」 */
const PlaceHints = ({ id, onPlace }: { id: string; onPlace: (id: string) => void }) => {
  const agg = placeAgg.get(id)
  if (!agg || (!agg.visits.length && !agg.notes.length)) return null
  const warns = agg.notes.filter((n) => n.tone === 'warn').length
  return (
    <button type="button" className="xhs-hint" onClick={() => onPlace(id)} title="点开看小红书笔记、避坑和实拍图">
      {agg.visits.length} 篇{warns > 0 ? ` · ⚠${warns}` : ''}
    </button>
  )
}

/**
 * 时段经过的地点。只写了 id 的排成一行小标签；写了取舍的（必去 / 可跳过、停留多久、跳过以后怎么办）
 * 展开成一张小清单，一个地点一行
 */
const Stops = ({ list, onPlace, onHover, onLocate, pinnedPlace }: {
  list: SgStopRef[]
  onPlace: (id: string) => void
  onHover?: (id: string | null) => void
  onLocate?: (id: string) => void
  pinnedPlace?: string | null
}) => {
  if (!list.some((s) => stopOf(s))) {
    return <div className="stops">{list.map((s, k) => <StopName key={k} id={stopId(s)} onPlace={onPlace} />)}</div>
  }
  return (
    <ol className="stop-list">
      {list.map((s, k) => {
        const st = stopOf(s)
        const id = stopId(s)
        const pl = placeById.get(id)
        return (
          <li key={k} className={`stop-row ${st?.need === 'skip' ? 'is-skip' : 'is-must'} ${pinnedPlace === id ? 'is-pinned' : ''}`} onMouseEnter={() => onHover?.(id)} onMouseLeave={() => onHover?.(null)}>
            <span className="stop-at">{st?.at ?? ''}</span>
            <span className="stop-main">
              <span className="stop-h">
                <StopName id={id} onPlace={onPlace} />
                {st && <b className={`need need-${st.need}`}>{st.need === 'must' ? '必去' : '可跳过'}</b>}
                {st?.stay && <small className="stop-stay">停 {st.stay}</small>}
                <PlaceHints id={id} onPlace={onPlace} />
                {pl && !pl.offmap && onLocate && <PinBtn onClick={() => onLocate(id)} active={pinnedPlace === id} label={`在地图上定位 ${pl.name}`} />}
              </span>
              {st?.why && <small className="stop-why">{st.why}</small>}
              {st?.note && <small className="stop-note">{st.note}</small>}
              {st?.reviews?.length ? (
                <details className="stop-reviews">
                  <summary>评论摘录 · {st.reviews.length}</summary>
                  <ul>{st.reviews.map((r, ri) => <li key={ri}>{r.from === 'comment' ? '评论区：' : r.from === 'editor' ? '整理者注：' : ''}{r.text}<SupRefs refs={r.refs} /></li>)}</ul>
                </details>
              ) : null}
              {st?.ifSkip && (
                <small className="stop-ifskip">
                  跳过：{st.ifSkip.instead && (
                    <>
                      改去 <StopName id={st.ifSkip.instead} onPlace={onPlace} cls="stop-instead" />
                      {onLocate && !placeById.get(st.ifSkip.instead)?.offmap && (
                        <> <PinBtn onClick={() => onLocate(st.ifSkip!.instead!)} active={pinnedPlace === st.ifSkip.instead} label={`在地图上定位 ${placeName(st.ifSkip.instead)}`} /></>
                      )}
                      ，
                    </>
                  )}{st.ifSkip.text}
                </small>
              )}
            </span>
          </li>
        )
      })}
    </ol>
  )
}

/** 谷歌地图的小按钮，新窗口打开 */
const GMap = ({ href, label }: { href: string; label: string }) => (
  <a className="gmap" href={href} target="_blank" rel="noreferrer" aria-label={label} title={label}>
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.3" aria-hidden>
      <path d="M6 11s3.6-3.4 3.6-6.1A3.6 3.6 0 0 0 2.4 4.9C2.4 7.6 6 11 6 11Z" /><circle cx="6" cy="4.9" r="1.2" />
    </svg>
    地图
  </a>
)

/** 当天实际走的每个时段（按选的路线和档，换成备选的显示备选），给时间轴和单日详情共用 */
const useEff = (plan: SgPlan, picked: Set<string>, sel: RouteSels) => useMemo(() => new Map(plan.days.map((d) => [d.day, effDay(d, picked, sel)])), [plan, picked, sel])

/** 一天有没有可以切换的路线：两套以上，或者有懒档 */
const hasChoice = (d: SgDay) => d.routes.length > 1 || d.routes.some((r) => r.lazy)

/**
 * 全程时间轴：一行一天，三列是上午、下午、傍晚。
 * 换成备选的格子直接显示备选的内容、标上天气图标；还有备选可选的格子挂一个小点。
 */
function Timeline({ plan, eff, day, onDay, onHoverDay }: {
  plan: SgPlan
  eff: Map<number, EffDay>
  day: number | null
  onDay: (d: number) => void
  onHoverDay: (d: number | null) => void
}) {
  return (
    <ol className="tl" aria-label="逐日时间轴">
      <li className="tl-head" aria-hidden>
        <span />
        {(['am', 'pm', 'eve'] as const).map((s) => <span key={s}>{SLOT_LABEL[s]}</span>)}
        <span>住</span>
      </li>
      {plan.days.map((d) => {
        const e = eff.get(d.day)!
        const hasAlts = !!d.alts?.length || allSlots(d).some((s) => s.alts?.length)
        const rerouted = e.route !== d.routes[0] || e.tierKey === 'lazy'
        return (
          <li key={d.day} className={`tl-row ${day === d.day ? 'on' : ''} ${e.dayAlt ? 'swapped' : ''} ${rerouted ? 'rerouted' : ''}`}>
            <button className="tl-btn" onClick={() => onDay(d.day)} onMouseEnter={() => onHoverDay(d.day)} onMouseLeave={() => onHoverDay(null)}
              aria-label={`第 ${d.day} 天${d.date ? `（${fmtDay(d.date)}）` : ''}：${d.title}`}>
              <span className="tl-day">
                <b>D{d.day}</b>
                {d.date && <small className="tl-date">{shortDate(d.date)}</small>}
                {d.move && <small><ModeTags modes={d.move.mode.slice(0, 1)} /></small>}
                {hasChoice(d) && <small className="tl-routes" title={`${d.routes.length} 套路线`}>{rerouted ? `${e.route.name}${e.tierKey === 'lazy' ? '·懒' : ''}` : `${d.routes.length} 套`}</small>}
              </span>
              {(['am', 'pm', 'eve'] as const).map((sl) => {
                const items = e.slots.filter((s) => s.slot.slot === sl)
                if (!items.length) return <span key={sl} className="tl-cell empty" />
                // 整天换掉时，同一个备选只在第一格写一次
                return (
                  <span key={sl} className="tl-cell">
                    {items.map((s) => (
                      <span key={s.i} className={`tl-item ${s.alt ? 'swapped' : ''}`}>
                        {s.alt
                          ? e.dayAlt && s.i > 0 ? <span className="tl-cont">〃</span> : <><AltMark kind={s.alt.kind} />{s.alt.short}</>
                          : s.slot.short}
                      </span>
                    ))}
                  </span>
                )
              })}
              <span className="tl-stay">
                {d.stay ? d.short : '—'}
                {hasAlts && <i className="tl-has-alt" title="这一天有备选" aria-label="有备选" />}
                {!!d.meals?.length && <i className="tl-has-meal" title="这一天有候选餐厅" aria-label="有候选餐厅" />}
              </span>
            </button>
          </li>
        )
      })}
    </ol>
  )
}

/** 住宿的分段条：一段是连住的几晚，长度按晚数 */
function StayBar({ plan, day }: { plan: SgPlan; day: number | null }) {
  const runs: { area: string; from: number; n: number; status?: SgBooking['status'] }[] = []
  for (const d of plan.days) {
    if (!d.stay) continue
    const area = placeById.get(d.stay)?.area ?? d.stay
    const last = runs[runs.length - 1]
    if (last && last.area === area) last.n++
    else runs.push({ area, from: d.day, n: 1, status: d.stayBooking?.status })
  }
  const total = runs.reduce((s, r) => s + r.n, 0)
  return (
    <div className="staybar" role="list" aria-label="住宿">
      {runs.map((r) => (
        <span key={r.from} role="listitem" style={{ flexGrow: r.n }} className={`${day != null && day >= r.from && day < r.from + r.n ? 'on' : ''} ${r.status ? `st-${r.status}` : ''}`}>
          <b>{areaName(r.area)}</b><small>{r.n} 晚{r.status === 'booked' ? ' · 已订' : r.status === 'pending' ? ' · 在订' : ''}</small>
        </span>
      ))}
      <span className="staybar-n" aria-hidden>{total} 晚</span>
    </div>
  )
}

const ALT_ORDER: AltKind[] = ['snow', 'cloud', 'nosnow', 'sunny', 'makeup', 'rest']

/** 建议路线的总览：偏好、住宿条、逐日时间轴、应变规则。已订和待办在单独的窗口里 */
export function PlanOverview({ plan, picked, sel, day, onDay, onHoverDay, onReset, onBookings, todoLeft }: {
  plan: SgPlan
  picked: Set<string>
  sel: RouteSels
  day: number | null
  onDay: (d: number) => void
  onHoverDay: (d: number | null) => void
  onReset: () => void
  onBookings: () => void
  /** 还没办完的待办数 */
  todoLeft: number
}) {
  const eff = useEff(plan, picked, sel)
  const kinds = useMemo(() => {
    const s = new Set<AltKind>()
    for (const d of plan.days) {
      for (const a of d.alts ?? []) s.add(a.kind)
      for (const sl of allSlots(d)) for (const a of sl.alts ?? []) s.add(a.kind)
    }
    return ALT_ORDER.filter((k) => s.has(k))
  }, [plan])
  const nAlts = plan.days.reduce((n, d) => n + (d.alts?.length ?? 0) + allSlots(d).reduce((m, s) => m + (s.alts?.length ?? 0), 0), 0)
  const nRoutes = plan.days.reduce((n, d) => n + d.routes.length, 0)
  const nMeals = plan.days.reduce((n, d) => n + (d.meals?.length ?? 0), 0)
  const nRefs = useMemo(() => {
    const s = new Set<string>()
    const add = (x?: string[]) => x?.forEach((r) => s.add(r))
    for (const d of plan.days) {
      for (const sl of allSlots(d)) { add(sl.refs); sl.alts?.forEach((a) => add(a.refs)) }
      d.routes.forEach((r) => add(r.refs))
      d.meals?.forEach((m) => m.options.forEach((e) => add(e.refs)))
      add(d.move?.refs); add(d.stayRefs)
    }
    return s.size
  }, [plan])
  const changed = [...new Set([...sel.keys(), ...[...picked].map((k) => Number(k.split('.')[0]))])].sort((a, b) => a - b)
  const nBooked = plan.days.filter((d, i) => d.stayBooking?.status === 'booked' && plan.days[i - 1]?.stay !== d.stay).length

  return (
    <div className="detail plan">
      <header className="detail-h">
        <div className="kicker">建议路线 · 综合 {nRefs} 篇帖子和评论</div>
        <h2>{plan.title}</h2>
        <p className="lede">{plan.summary}</p>
        <dl className="facts">
          {plan.prefs.map((p) => <div key={p.q} className="facts-row"><dt>{p.q}</dt><dd>{p.a}</dd></div>)}
        </dl>
      </header>

      <Section title="住宿" aside={<button className="link aside-btn" onClick={onBookings}>预订 · 待办{todoLeft > 0 && <i className="count-badge">{todoLeft}</i>}</button>}>
        <StayBar plan={plan} day={day} />
        <p className="aside staybar-foot">{nBooked} 家已订；取消截止、要发的邮件和其他待办在「预订 · 待办」里</p>
      </Section>

      <Section title="逐日" aside={<span className="aside">{nRoutes > plan.days.length ? `${nRoutes} 套路线 · ` : ''}{nAlts} 个备选{nMeals ? ` · ${nMeals} 顿饭` : ''} · 点一天看细节</span>}>
        {changed.length > 0 && (
          <p className="picked-note">
            <span>已换路线或备选：{changed.map((d) => `D${d}`).join('、')}</span>
            <button className="link" onClick={onReset}>全部恢复默认</button>
          </p>
        )}
        <div className="alt-legend" aria-label="备选图例">
          {kinds.map((k) => <span key={k}><AltMark kind={k} />{ALT_META[k].label}</span>)}
          <span><i className="tl-has-alt" aria-hidden />这天有备选</span>
          {nMeals > 0 && <span><i className="tl-has-meal" aria-hidden />有候选餐厅</span>}
          {nRoutes > plan.days.length && <span><small className="tl-routes">2 套</small>可以换路线</span>}
        </div>
        <Timeline plan={plan} eff={eff} day={day} onDay={onDay} onHoverDay={onHoverDay} />
      </Section>

      <Section title="随机应变">
        <div className="rules">
          {plan.rules.map((g) => (
            <details key={g.title} className="rule" open={g.kind === 'blizzard'}>
              <summary>{g.title}<small>{g.items.length} 条</small></summary>
              <ul className="notes">
                {g.items.map((it, k) => (
                  <li key={k} className="note note-info">
                    <span className="tone tone-info" aria-hidden>·</span>
                    <div><p>{it.text}<SupRefs refs={it.refs} /></p><div className="note-meta"><LinkRefs links={it.links} /></div></div>
                  </li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      </Section>
    </div>
  )
}

/** 今天的情况：每个有备选的位置一行单选，「原计划」和各个备选并排；选中的实心，可选的空心 */
function AltPicker({ d, eff, onPick, onPreview }: {
  d: SgDay
  eff: EffDay
  onPick: (spot: string, key: string | null) => void
  onPreview: (key: string | null) => void
}) {
  const rows: { spot: string; label: string; alts: { key: string; alt: SgAlt }[]; cur: string | null; locked: boolean }[] = []
  if (d.alts?.length) rows.push({ spot: `${d.day}.d`, label: '全天', alts: d.alts.map((alt, k) => ({ key: altKey(d.day, 'd', k), alt })), cur: eff.dayAltKey, locked: false })
  eff.tier.slots.forEach((s, i) => {
    if (!s.alts?.length) return
    const e = eff.slots[i]
    rows.push({
      spot: `${d.day}.${i}`, label: `${SLOT_LABEL[s.slot]} · ${s.short}`,
      alts: s.alts.map((alt, k) => ({ key: altKey(d.day, i, k), alt })),
      cur: e.altKey && altSpot(e.altKey) === `${d.day}.${i}` ? e.altKey : null,
      locked: !!eff.dayAlt,
    })
  })
  if (!rows.length) return null
  return (
    <section className="picker" aria-label="今天的情况">
      <header><h3>今天的情况</h3><small>选了备选，下面的安排和地图都会跟着换</small></header>
      {rows.map((r) => (
        <div key={r.spot} className={`picker-row ${r.locked ? 'locked' : ''}`} role="radiogroup" aria-label={r.label}>
          <span className="picker-label">{r.label}</span>
          <span className="picker-opts">
            <button role="radio" aria-checked={!r.cur} className={`opt opt-main ${!r.cur ? 'on' : ''}`} disabled={r.locked} onClick={() => onPick(r.spot, null)}>
              <i aria-hidden />原计划
            </button>
            {r.alts.map(({ key, alt }) => (
              <button key={key} role="radio" aria-checked={r.cur === key} className={`opt ${r.cur === key ? 'on' : ''}`} disabled={r.locked}
                title={`如果${alt.if}`}
                onClick={() => onPick(r.spot, r.cur === key ? null : key)}
                onMouseEnter={() => onPreview(key)} onMouseLeave={() => onPreview(null)} onFocus={() => onPreview(key)} onBlur={() => onPreview(null)}>
                <i aria-hidden /><AltMark kind={alt.kind} />{alt.short}
              </button>
            ))}
          </span>
          {r.locked && <small className="picker-lock">已整天换成备选</small>}
        </div>
      ))}
    </section>
  )
}

/** 复制按钮（日文酒店名给司机看、电话等） */
function MiniCopy({ text, label = '复制日文' }: { text: string; label?: string }) {
  const [ok, setOk] = useState(false)
  const copy = async (e: React.MouseEvent) => {
    e.stopPropagation()
    try { await navigator.clipboard.writeText(text); setOk(true); setTimeout(() => setOk(false), 1400) } catch { /* ignore */ }
  }
  return <button type="button" className="mini-copy" onClick={copy}>{ok ? '已复制 ✓' : label}</button>
}

/** 统一的住处卡：酒店名、已订状态、给司机看的日文名一键复制、定位与谷歌地图，展开看入住/寄存/备注 */
function StayCard({ id, fromId, booking, note, refs, links, pinnedPlace, onHover, onLocate, onPlace }: {
  id?: string
  fromId?: string | null
  booking?: SgBooking
  note?: string
  refs?: string[]
  links?: SgLink[]
  pinnedPlace?: string | null
  onHover: (id: string | null) => void
  onLocate: (id: string) => void
  onPlace: (id: string) => void
}) {
  const p = id ? placeById.get(id) : null
  const from = fromId ? placeById.get(fromId) : null
  if (!p && !from) return null
  return (
    <section id="day-stay" className="stay-card" aria-label="住处">
      {from && (
        <div className="logi-row stay-from" onMouseEnter={() => onHover(from.id)} onMouseLeave={() => onHover(null)}>
          <span className="logi-k">出发</span>
          <span className="logi-v">
            {from.offmap ? <b>{from.name}</b> : <button className="logi-name" onClick={() => onPlace(from.id)}>{from.name}</button>}
          </span>
          <span className="logi-acts">
            {!from.offmap && <PinBtn onClick={() => onLocate(from.id)} active={pinnedPlace === from.id} label={`定位 ${from.name}`} />}
            <GMap href={gmapPlace(from.id)} label={`在谷歌地图里看 ${from.name}`} />
          </span>
        </div>
      )}
      {p && (
        <details className="stay-fold" onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)}>
          <summary>
            <div className="logi-row">
              <span className="logi-k">今晚</span>
              <span className="logi-v">
                <span className="stay-name">{p.name}</span>
                {booking && <small className={`logi-st st-${booking.status}`}>{booking.status === 'booked' ? '已订' : '在订'}</small>}
              </span>
              <span className="logi-acts">
                {!p.offmap && <PinBtn onClick={() => onLocate(p.id)} active={pinnedPlace === p.id} label={`定位 ${p.name}`} />}
                <GMap href={gmapPlace(p.id)} label={`在谷歌地图里看 ${p.name}`} />
              </span>
            </div>
            {p.ja && p.ja !== p.name && (
              <div className="stay-ja">
                <span>{p.ja}</span>
                <MiniCopy text={p.ja} label="复制日文（给司机看）" />
              </div>
            )}
          </summary>
          <div className="stay-body">
            <Booking b={booking} />
            {note && <p className="sg-text">{note}<SupRefs refs={refs} /></p>}
            <div className="stay-foot">
              {!p.offmap && <button className="link" onClick={() => onPlace(p.id)}>查看酒店小红书笔记 →</button>}
              <LinkRefs links={links} />
            </div>
          </div>
        </details>
      )}
    </section>
  )
}

/** 停运时怎么办：换什么交通、这段不去，还是改去附近哪里 */
export function SnowPlan({ sn, onPlace }: { sn?: SgRideSnow; onTrip?: (id: string) => void; onPlace?: (id: string) => void }) {
  if (!sn) return null
  return (
    <details className="ride-snow">
      <summary className="ride-snow-h">
        <AltMark kind="snow" />
        <b>停运时 · {SNOW_LABEL[sn.act]}</b>
        {sn.act === 'swap' && sn.mode && <span className={`mode mode-${sn.mode}`}>{MODE_LABEL[sn.mode]}</span>}
        {sn.act === 'divert' && sn.to && (onPlace ? <StopName id={sn.to} onPlace={onPlace} /> : <span>{placeName(sn.to)}</span>)}
      </summary>
      <div className="ride-snow-body">
        <small>{sn.text}<SupRefs refs={sn.refs} /></small>
        <LinkRefs links={sn.links} />
      </div>
    </details>
  )
}

/** 一段交通：可内嵌在对应时段里；桌面悬停、手机点「定位」都能在地图上高亮，按钮跳谷歌地图查路线 */
function RideLine({ r, k, day, pinnedRide, onHover, onLocate, onPlace }: {
  r: SgRide
  k: number
  day: number
  pinnedRide?: string | null
  onHover: (key: string | null) => void
  onLocate: (key: string, from: string, to: string) => void
  onPlace: (id: string) => void
}) {
  const a = placeById.get(r.from), b = placeById.get(r.to)
  const key = `${day}.${k}`
  const canMap = !!(a && !a.offmap && b && !b.offmap)
  return (
    <li className={`ride ${pinnedRide === key ? 'is-pinned' : ''}`} onMouseEnter={() => onHover(key)} onMouseLeave={() => onHover(null)}>
      <span className={`mode mode-${r.mode}`}>{MODE_LABEL[r.mode]}</span>
      <span className="ride-body">
        <span className="ride-top">
          <b>{a?.name ?? r.from} → {b?.name ?? r.to}</b>
          {r.time && <small className="ride-time">{r.time}</small>}
        </span>
        <small>{r.what}</small>
        <SnowPlan sn={r.snow} onPlace={onPlace} />
      </span>
      <span className="ride-acts">
        {canMap && <PinBtn onClick={() => onLocate(key, r.from, r.to)} active={pinnedRide === key} label={`在地图上高亮 ${a?.name} 到 ${b?.name}`} />}
        <GMap href={gmapRide(r)} label={`在谷歌地图里查 ${a?.name} 到 ${b?.name}`} />
      </span>
    </li>
  )
}

/**
 * 这天走哪套路线、哪一档。路线是风格不同的几套，档是同一套的「不懒 · 赶得上」和「懒 · 赶不上」。
 * 悬停一套没选的路线，地图上用虚线预览
 */
function RoutePicker({ d, eff, onRoute, onPreview }: {
  d: SgDay
  eff: EffDay
  onRoute: (s: RouteSel) => void
  onPreview: (key: string | null) => void
}) {
  if (!hasChoice(d)) return null
  const r = eff.route
  const other: SgTierKey = eff.tierKey === 'full' ? 'lazy' : 'full'
  return (
    <section className="routes" aria-label="选路线">
      <header><h3>今天走哪套</h3><small>换了以后下面的时段、交通、地图和时间轴一起换</small></header>
      {d.routes.length > 1 && (
        <div className="route-opts" role="radiogroup" aria-label="路线">
          {d.routes.map((x) => {
            const on = x.id === r.id
            return (
              <button key={x.id} role="radio" aria-checked={on} className={`route-opt ${on ? 'on' : ''}`}
                onClick={() => onRoute({ route: x.id, tier: x.lazy ? eff.tierKey : 'full' })}
                onMouseEnter={() => !on && onPreview(routePreviewKey(d.day, x.id, x.lazy ? eff.tierKey : 'full'))} onMouseLeave={() => onPreview(null)}
                onFocus={() => !on && onPreview(routePreviewKey(d.day, x.id, x.lazy ? eff.tierKey : 'full'))} onBlur={() => onPreview(null)}>
                <b>{x.name}</b>
                {x.style && <small>{x.style}</small>}
              </button>
            )
          })}
        </div>
      )}
      {d.routes.length === 1 && r.style && <p className="route-style">{r.style}</p>}
      {r.lazy && (
        <div className="tier-switch" role="radiogroup" aria-label="档">
          {(['full', 'lazy'] as const).map((t) => (
            <button key={t} role="radio" aria-checked={eff.tierKey === t} className={eff.tierKey === t ? 'on' : ''}
              onClick={() => onRoute({ route: r.id, tier: t })}
              onMouseEnter={() => t === other && onPreview(routePreviewKey(d.day, r.id, t))} onMouseLeave={() => onPreview(null)}>
              {TIER_LABEL[t]}
            </button>
          ))}
        </div>
      )}
      {eff.tier.note && <p className="tier-note">{eff.tier.note}</p>}
      <LinkRefs links={r.links} />
      <SupRefs refs={r.refs} />
    </section>
  )
}

const telHref = (tel: string) => `tel:+81${tel.replace(/^0/, '').replace(/-/g, '')}`

/** 手机现场速查标签：只收现金、预约方式、当天定休风险、小红书篇数 */
function eateryBadges(e: SgEatery, date?: string) {
  const blob = [e.check, e.note ?? '', ...e.cons].join(' ')
  const cashOnly = /只收现金|不能刷卡/.test(blob)
  const online = e.book.some((b) => b === 'tablecheck' || b === 'tabelog' || b === 'omakase' || b === 'web')
  const walkIn = e.book.length === 1 && e.book[0] === 'none'
  const telOnly = !online && e.book.includes('tel')
  let closedWarn: string | null = null
  if (date) {
    const wd = `周${WEEK[new Date(`${date}T00:00:00Z`).getUTCDay()]}`
    if (e.closed.includes(wd)) closedWarn = `⚠ 注意${wd}可能休`
    else if (e.closed.includes('不定休')) closedWarn = '不定休'
  }
  return { cashOnly, online, walkIn, telOnly, closedWarn }
}

/** 一家候选店：一行摘要（店名、状态、速查徽章、菜系、人均），展开看营业、排队、怎么订、优缺点 */
function Eatery({ e, date, pinnedPlace, onPlace, onHover, onLocate }: {
  e: SgEatery
  date?: string
  pinnedPlace?: string | null
  onPlace: (id: string) => void
  onHover: (id: string | null) => void
  onLocate: (id: string) => void
}) {
  const p = placeById.get(e.place)
  const name = e.name ?? p?.name ?? e.place
  const b = eateryBadges(e, date)
  const agg = placeAgg.get(e.place)
  return (
    <li className={`eat eat-${e.status} ${pinnedPlace === e.place ? 'is-pinned' : ''}`} onMouseEnter={() => onHover(e.place)} onMouseLeave={() => onHover(null)}>
      <details open={e.status !== 'option'}>
        <summary>
          <span className="eat-h">
            <b className="eat-name">{name}</b>
            <small className={`eat-st st-${e.status}`}>{EATERY_LABEL[e.status]}</small>
            {b.walkIn && <small className="eat-tag">Walk-in</small>}
            {b.online && <small className="eat-tag eat-tag-ok">网上可订</small>}
            {b.telOnly && <small className="eat-tag eat-tag-warn">需电话</small>}
            {b.cashOnly && <small className="eat-tag eat-tag-warn">只收现金</small>}
            {b.closedWarn && <small className="eat-tag eat-tag-warn">{b.closedWarn}</small>}
          </span>
          <span className="eat-sub">
            {e.cuisine} · {e.price} · {e.book.map((x) => BOOK_LABEL[x]).join(' / ')}
            {agg && agg.visits.length > 0 && <span className="eat-xhs"> · {agg.visits.length} 篇小红书</span>}
          </span>
          {e.verdict && <span className="eat-verdict">{e.verdict}</span>}
        </summary>
        <div className="eat-body">
          <dl className="eat-facts">
            <div><dt>营业</dt><dd>{e.hours}<span className="eat-closed">定休 {e.closed}</span></dd></div>
            <div><dt>排队</dt><dd>{e.queue}</dd></div>
            <div><dt>余位</dt><dd>{e.check}</dd></div>
          </dl>
          {(e.reserve?.length || e.tel || p) && (
            <div className="eat-links">
              {e.reserve?.map((l) => <a key={l.url} href={l.url} target="_blank" rel="noreferrer">{l.name} ↗</a>)}
              {e.tel && <a href={telHref(e.tel)}>☎ {e.tel}</a>}
              {p && !p.offmap && <PinBtn onClick={() => onLocate(e.place)} active={pinnedPlace === e.place} label={`在地图上定位 ${name}`} />}
              {p && !p.offmap && <button className="link" onClick={() => onPlace(e.place)}>小红书笔记</button>}
              {p && <GMap href={gmapPlace(e.place)} label={`在谷歌地图里看 ${name}`} />}
            </div>
          )}
          <div className="pc">
            {e.pros.length > 0 && <ul className="pc-pro" aria-label="优点">{e.pros.map((x, k) => <li key={k}>{x}</li>)}</ul>}
            {e.cons.length > 0 && <ul className="pc-con" aria-label="缺点">{e.cons.map((x, k) => <li key={k}>{x}</li>)}</ul>}
          </div>
          {e.note && <p className="eat-note">{e.note}</p>}
          {e.reviews && e.reviews.length > 0 && (
            <details className="eat-reviews">
              <summary>评论怎么说 · {e.reviews.length}</summary>
              <ul>{e.reviews.map((r, ri) => <li key={ri}>{r.from === 'comment' ? '评论区：' : r.from === 'editor' ? '整理者注：' : ''}{r.text}<SupRefs refs={r.refs} /></li>)}</ul>
            </details>
          )}
          <p className="eat-src"><SupRefs refs={e.refs} /></p>
          <Booking b={e.booking} />
          <LinkRefs links={e.links} />
        </div>
      </details>
    </li>
  )
}

/** 这天的饭：每顿一组候选，已订 → 首选 → 候选；仅应急停运的餐次平时折叠、触发对应备选时自动置顶展开 */
function Meals({ meals, date, activeAltKinds, pinnedPlace, onPlace, onHover, onLocate }: {
  meals: SgMeal[]
  date?: string
  activeAltKinds: Set<AltKind>
  pinnedPlace?: string | null
  onPlace: (id: string) => void
  onHover: (id: string | null) => void
  onLocate: (id: string) => void
}) {
  if (!meals.length) return null
  const normal = meals.filter((m) => !m.altOnly)
  const activeAlts = meals.filter((m) => m.altOnly && activeAltKinds.has(m.altOnly))
  const dormantAlts = meals.filter((m) => m.altOnly && !activeAltKinds.has(m.altOnly))
  const renderMeal = (m: SgMeal, k: string, hot = false) => (
    <section key={k} className={`meal ${hot ? 'meal-hot' : ''}`}>
      <header className="meal-h">
        {m.altOnly && <AltMark kind={m.altOnly} />}
        <b>{m.label ?? MEAL_LABEL[m.meal]}</b>
        {m.time && <small>{m.time}</small>}
        {m.near && <small>{m.near}</small>}
        <small className="meal-n">{m.options.length} 家</small>
      </header>
      {m.note && <p className="meal-note">{m.note}</p>}
      <ol className="eats">{sortEateries(m.options).map((e) => <Eatery key={e.place} e={e} date={date} pinnedPlace={pinnedPlace} onPlace={onPlace} onHover={onHover} onLocate={onLocate} />)}</ol>
    </section>
  )
  return (
    <div id="day-meals">
      <Section title="吃" aside={<span className="aside">已订 → 首选 → 候选 · 点「定位」在地图标出</span>}>
        <div className="meals">
          {activeAlts.map((m, k) => renderMeal(m, `a-${k}`, true))}
          {normal.map((m, k) => renderMeal(m, `n-${k}`))}
          {dormantAlts.map((m, k) => (
            <details key={`d-${k}`} className="meal-alt-fold">
              <summary>
                <AltMark kind={m.altOnly!} />
                <b>{m.label ?? MEAL_LABEL[m.meal]}</b>
                <small>{m.options.length} 家候选 · 平时不用看，停运时展开</small>
              </summary>
              {renderMeal(m, `di-${k}`)}
            </details>
          ))}
        </div>
      </Section>
    </div>
  )
}

/** 某一天：选路线和档、今天的情况（选备选）、住处卡、三个时段（含内嵌交通与停运预案）、吃 */
export function PlanDayDetail({ plan, d, picked, sel, pinnedPlace, pinnedRide, focusCityName, mapScope, onToggleScope, onEnterFocus, onBack, onDay, onPick, onPreview, onRoute, onHoverPlace, onHoverRide, onHoverEatery, onLocatePlace, onLocateRide, onPlace }: {
  plan: SgPlan
  d: SgDay
  picked: Set<string>
  sel: RouteSels
  pinnedPlace: string | null
  pinnedRide: string | null
  focusCityName: string | null
  mapScope: 'city' | 'all'
  onToggleScope: () => void
  onEnterFocus?: () => void
  onBack: () => void
  onDay: (d: number) => void
  onPick: (spot: string, key: string | null) => void
  onPreview: (key: string | null) => void
  onRoute: (s: RouteSel) => void
  onHoverPlace: (id: string | null) => void
  onHoverRide: (key: string | null) => void
  onHoverEatery: (id: string | null) => void
  onLocatePlace: (id: string) => void
  onLocateRide: (key: string, from: string, to: string) => void
  onPlace: (id: string) => void
}) {
  const first = plan.days[0].day, last = plan.days[plan.days.length - 1].day
  const eff = useMemo(() => effDay(d, picked, sel), [d, picked, sel])
  const meals = mealsOf(d, eff.route.id, eff.tierKey)
  const { bySlot: slotRides, unmatched: extraRides } = useMemo(() => assignSlotRides(eff), [eff])
  const activeAltKinds = useMemo(() => {
    const s = new Set<AltKind>()
    if (eff.dayAlt) s.add(eff.dayAlt.kind)
    for (const sl of eff.slots) if (sl.alt) s.add(sl.alt.kind)
    return s
  }, [eff])
  const prev = plan.days.find((x) => x.day === d.day - 1)
  // 连住的第二晚没写 booking，沿用第一晚的
  const bookingOf = (day?: SgDay) => {
    if (!day?.stay) return undefined
    let i = plan.days.indexOf(day)
    while (i > 0 && !plan.days[i].stayBooking && plan.days[i - 1].stay === day.stay) i--
    return plan.days[i].stayBooking
  }
  const from = prev?.stay && prev.stay !== d.stay ? prev.stay : null
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  const nOptions = meals.filter((m) => !m.altOnly).reduce((n, m) => n + m.options.length, 0)

  return (
    <div className="detail plan">
      <div className="detail-top">
        <button className="back" onClick={onBack}>← 全程</button>
        <span className="day-nav">
          <button disabled={d.day <= first} onClick={() => onDay(d.day - 1)} aria-label="前一天">‹</button>
          <span>D{d.day} / {last}</span>
          <button disabled={d.day >= last} onClick={() => onDay(d.day + 1)} aria-label="后一天">›</button>
        </span>
      </div>
      <header className="detail-h">
        <div className="kicker">第 {d.day} 天{d.date ? ` · ${fmtDay(d.date)}` : ''}{d.stay ? ` · 住${d.short}` : ''}</div>
        <h2>{d.title}</h2>
        <div className="day-jumps" role="navigation" aria-label="快速跳转">
          <button type="button" className="jump-pill" onClick={() => jump('day-slots')}>时段</button>
          {meals.length > 0 && <button type="button" className="jump-pill" onClick={() => jump('day-meals')}>吃{nOptions > 0 ? ` · ${nOptions}家` : ''}</button>}
          {(d.stay || from) && <button type="button" className="jump-pill" onClick={() => jump('day-stay')}>住</button>}
          {focusCityName && (
            <button type="button" className={`jump-pill scope-pill ${mapScope === 'city' ? 'on' : ''}`} onClick={onToggleScope}>
              {mapScope === 'city' ? `地图：已聚焦${focusCityName} · 看全程` : `地图：跨城全程 · 聚焦${focusCityName}`}
            </button>
          )}
          {onEnterFocus && (
            <button type="button" className="jump-pill focus-enter-pill" onClick={onEnterFocus}>
              {d.short} · 城市专注 →
            </button>
          )}
        </div>
      </header>

      <RoutePicker d={d} eff={eff} onRoute={onRoute} onPreview={onPreview} />

      <AltPicker d={d} eff={eff} onPick={onPick} onPreview={onPreview} />

      <StayCard
        id={d.stay} fromId={from} booking={bookingOf(d)} note={d.stayNote} refs={d.stayRefs} links={d.stayLinks}
        pinnedPlace={pinnedPlace} onHover={onHoverPlace} onLocate={onLocatePlace} onPlace={onPlace}
      />

      {d.move && (
        <div className="sg-move">
          <div className="leg-h">
            <ModeTags modes={d.move.mode} />
            <span className="leg-dir">{areaName(d.move.between[0])} → {areaName(d.move.between[1])}</span>
            {d.move.time && <span>⏱ {d.move.time}</span>}
          </div>
          <p className="leg-how">{d.move.how}<SupRefs refs={d.move.refs} /></p>
          <Booking b={d.move.booking} />
          <SnowPlan sn={d.move.snow} onPlace={onPlace} />
          <LinkRefs links={d.move.links} />
        </div>
      )}

      {extraRides.length > 0 && (
        <section className="logi" aria-label="其他主要交通">
          <ol className="rides">
            {extraRides.map(({ ride, k }) => (
              <RideLine key={k} r={ride} k={k} day={d.day} pinnedRide={pinnedRide} onHover={onHoverRide} onLocate={onLocateRide} onPlace={onPlace} />
            ))}
          </ol>
        </section>
      )}

      {eff.dayAlt && (
        <div className="swap-day">
          <p className="swap-h"><AltMark kind={eff.dayAlt.kind} /><b>整天换成：{eff.dayAlt.title}</b><button className="link" onClick={() => onPick(`${d.day}.d`, null)}>恢复原计划</button></p>
          <p className="swap-if">如果{eff.dayAlt.if}</p>
          {eff.dayAlt.stops.length > 0 && <Stops list={eff.dayAlt.stops} onPlace={onPlace} onHover={onHoverPlace} onLocate={onLocatePlace} pinnedPlace={pinnedPlace} />}
          <p className="sg-text">{eff.dayAlt.text}<SupRefs refs={eff.dayAlt.refs} /></p>
          <LinkRefs links={eff.dayAlt.links} />
        </div>
      )}

      <ol id="day-slots" className={`sg-slots ${eff.dayAlt ? 'day-swapped' : ''}`}>
        {eff.slots.map(({ i, slot: s, alt, altKey: ak }) => {
          const ridesHere = slotRides.get(i) ?? []
          // 整天换掉时，原来的时段只留一行标题，供对照
          if (eff.dayAlt) {
            return (
              <li key={i} className="sg-slot was">
                <div className="sg-when"><b>{SLOT_LABEL[s.slot]}</b>{s.time && <small>{s.time}</small>}</div>
                <p className="sg-was">原计划：{s.title}</p>
              </li>
            )
          }
          if (alt && ak) {
            return (
              <li key={i} className="sg-slot swapped">
                <div className="sg-when"><b>{SLOT_LABEL[s.slot]}</b>{s.time && <small>{s.time}</small>}</div>
                <div className="sg-body">
                  <p className="sg-tag"><AltMark kind={alt.kind} />备选 · {ALT_META[alt.kind].label}</p>
                  <p className="sg-title">{alt.title}</p>
                  <p className="swap-if">如果{alt.if}</p>
                  {alt.stops.length > 0 && <Stops list={alt.stops} onPlace={onPlace} onHover={onHoverPlace} onLocate={onLocatePlace} pinnedPlace={pinnedPlace} />}
                  <p className="sg-text">{alt.text}<SupRefs refs={alt.refs} /></p>
                  <LinkRefs links={alt.links} />
                  <p className="sg-was">原计划：{s.title}<button className="link" onClick={() => onPick(altSpot(ak), null)}>↺ 恢复</button></p>
                </div>
              </li>
            )
          }
          return (
            <li key={i} className="sg-slot">
              <div className="sg-when"><b>{SLOT_LABEL[s.slot]}</b>{s.time && <small>{s.time}</small>}</div>
              <div className="sg-body">
                <p className="sg-title">{s.title}</p>
                <Stops list={s.stops} onPlace={onPlace} onHover={onHoverPlace} onLocate={onLocatePlace} pinnedPlace={pinnedPlace} />
                {ridesHere.length > 0 ? (
                  <ol className="rides slot-rides" aria-label="本时段交通">
                    {ridesHere.map(({ ride, k }) => (
                      <RideLine key={k} r={ride} k={k} day={d.day} pinnedRide={pinnedRide} onHover={onHoverRide} onLocate={onLocateRide} onPlace={onPlace} />
                    ))}
                  </ol>
                ) : (
                  s.via && <p className="sg-via">🚃 {s.via}</p>
                )}
                <p className="sg-text">{s.text}<SupRefs refs={s.refs} /></p>
                <Booking b={s.booking} />
                <LinkRefs links={s.links} />
              </div>
            </li>
          )
        })}
      </ol>

      <Meals meals={meals} date={d.date} activeAltKinds={activeAltKinds} pinnedPlace={pinnedPlace} onPlace={onPlace} onHover={onHoverEatery} onLocate={onLocatePlace} />
    </div>
  )
}
