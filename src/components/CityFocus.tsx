import { useEffect, useMemo, useRef, useState } from 'react'
import { areaById, placeAgg, placeById, tripById } from '../data'
const areaName = (id: string) => areaById.get(id)?.name ?? ''
import {
  cityDayTag,
  cityHowto,
  cityPocket,
  cityRouteVariants,
  distMeters,
  eateryMetaFlags,
  eateryOpenStatus,
  fmtDist,
  fmtKm,
  nearestOnRoute,
  SCENE_META,
  sunsetInfo,
  SURVIVAL_PHRASES,
  useCityMemo,
  walkMin,
  type CityEateryRow,
  type CityTimeline,
  type ClockTime,
  type ExploreSpot,
  type FocusCity,
  type FocusStopItem,
  type FocusTab,
  type SceneTag,
  type TlLeg,
  type TlMeal,
  type TlNode,
  type TlStay,
} from '../focus'
import { altKey, altSpot, BOOK_LABEL, EATERY_LABEL, gmapDir, gmapPlace, gmapRide, MEAL_LABEL, refTrip, SLOT_LABEL, SNOW_LABEL, type RouteSel, type RouteSels } from '../plan'
import { MODE_LABEL } from '../transit'
import type { AltKind, Place, SgBadge, SgBooking, SgChip, SgDay, SgHowto, SgPlan, SgRide, SgStep } from '../types'
import { Img, SupRefs, useLightbox, type MediaItem } from './bits'
import { AltMark, Booking, LinkRefs } from './Plan'

export interface BigCard {
  title: string
  ja: string
  sub?: string
  gmap?: string
}

const telHref = (tel: string) => `tel:+81${tel.replace(/^0/, '').replace(/-/g, '')}`

/** 全屏大字日文卡：给日本出租车司机或店员直接看 */
export function BigJaModal({ card, onClose }: { card: BigCard; onClose: () => void }) {
  const [copied, setCopied] = useState(false)
  const copy = async () => {
    try { await navigator.clipboard.writeText(card.ja); setCopied(true); setTimeout(() => setCopied(false), 1400) } catch { /* ignore */ }
  }
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div className="bigja-mask" role="dialog" aria-modal="true" aria-label={card.title} onClick={onClose}>
      <div className="bigja-card" onClick={(e) => e.stopPropagation()}>
        <div className="bigja-top">
          <span className="bigja-tag">{card.title}</span>
          <button className="bigja-x" onClick={onClose} aria-label="关闭">×</button>
        </div>
        <p className="bigja-text" lang="ja">{card.ja}</p>
        {card.sub && <p className="bigja-sub">{card.sub}</p>}
        <div className="bigja-acts">
          <button className="bigja-btn" onClick={copy}>{copied ? '已复制 ✓' : '复制日文'}</button>
          {card.gmap && <a className="bigja-btn primary" href={card.gmap} target="_blank" rel="noreferrer">谷歌地图 ↗</a>}
        </div>
      </div>
    </div>
  )
}

/** 模拟时间 / GPS 定位小浮层 */
function TimeGpsPopover({
  city,
  dayObj,
  clock,
  simIso,
  onSim,
  gpsOn,
  gpsError,
  onToggleGps,
  onClose,
}: {
  city: FocusCity
  dayObj?: SgDay
  clock: ClockTime
  simIso: string | null
  onSim: (v: string | null) => void
  gpsOn: boolean
  gpsError: string | null
  onToggleGps: () => void
  onClose: () => void
}) {
  const baseDate = dayObj?.date ?? '2027-01-18'
  const presets = ['09:30', '13:50', '16:10', '17:45']
  return (
    <div className="f-pop" role="dialog" aria-label="定位与时间">
      <div className="f-pop-h">
        <h3>定位与时间</h3>
        <button className="bk-close" onClick={onClose} aria-label="关闭">×</button>
      </div>
      <div className="f-pop-row">
        <div>
          <b>GPS 定位</b>
          <small>{gpsOn ? '地图上显示蓝点，列表里算出步行距离' : '打开后，备选景点和餐厅会标出离你多远'}</small>
          {gpsError && <small className="f-err">{gpsError}</small>}
        </div>
        <button className={`f-toggle ${gpsOn ? 'on' : ''}`} role="switch" aria-checked={gpsOn} onClick={onToggleGps}>
          <i aria-hidden />
        </button>
      </div>
      <div className="f-pop-row f-pop-col">
        <div className="f-pop-line">
          <b>模拟时间<small>彩排用：营业状态、日落提示都按这个时间算</small></b>
        </div>
        <div className="f-pop-time">
          <div className="tier-switch f-presets" role="radiogroup" aria-label="常用时间">
            {presets.map((t) => (
              <button key={t} role="radio" aria-checked={clock.simulated && clock.hhmm === t} className={clock.simulated && clock.hhmm === t ? 'on' : ''} onClick={() => onSim(`${baseDate}T${t}`)}>
                {t}
              </button>
            ))}
          </div>
          <input
            type="time"
            className="f-time-in"
            value={clock.hhmm}
            onChange={(e) => e.target.value && onSim(`${baseDate}T${e.target.value}`)}
            aria-label="自定义模拟时间"
          />
        </div>
        <small>
          {clock.simulated ? '模拟' : '现在'} {clock.date} {clock.hhmm} · {city.name}日落 {city.sunset}
          {simIso && <> · <button className="link" onClick={() => onSim(null)}>回到真实时间</button></>}
        </small>
      </div>
    </div>
  )
}

export interface CityFocusProps {
  plan: SgPlan
  cities: FocusCity[]
  city: FocusCity
  day: number
  tab: FocusTab
  picked: Set<string>
  sel: RouteSels
  blizzard: boolean
  sceneTag: SceneTag
  clock: ClockTime
  simIso: string | null
  userLoc: [number, number] | null
  gpsOn: boolean
  gpsError: string | null
  pinnedPlace: string | null
  pinnedRide: string | null
  exploreSpots: ExploreSpot[]
  eateries: CityEateryRow[]
  /** 今天在这座城市的时间线 */
  tl: CityTimeline | null
  openMeal: string | null
  onOpenMeal: (key: string | null) => void
  /** 换一家（place id）、这顿不吃了（'-'）、恢复默认（null） */
  onPickMeal: (key: string, place: string | null) => void
  onCity: (id: string) => void
  onDay: (day: number) => void
  onTab: (tab: FocusTab) => void
  onBlizzard: () => void
  onSceneTag: (tag: SceneTag) => void
  onSim: (v: string | null) => void
  onToggleGps: () => void
  onRoute: (s: RouteSel) => void
  onPickAlt: (spot: string, key: string | null) => void
  onToggleVisited: (key: string) => void
  onToggleSkipped: (key: string) => void
  onApplySwap: (key: string, newId: string | null) => void
  onLocatePlace: (id: string) => void
  onLocateRide: (key: string, from: string, to: string) => void
  onHoverPlace: (id: string | null) => void
  onHoverRide: (key: string | null) => void
  onPeekPlace: (id: string) => void
  onPeekTrip: (id: string) => void
  onShowBigJa: (card: BigCard) => void
  onExitFocus: () => void
}

export function CityFocusTopBar({
  plan,
  cities,
  city,
  day,
  blizzard,
  clock,
  simIso,
  gpsOn,
  gpsError,
  onCity,
  onDay,
  onBlizzard,
  onSim,
  onToggleGps,
  onExitFocus,
}: Pick<
  CityFocusProps,
  'plan' | 'cities' | 'city' | 'day' | 'blizzard' | 'clock' | 'simIso' | 'gpsOn' | 'gpsError' | 'onCity' | 'onDay' | 'onBlizzard' | 'onSim' | 'onToggleGps' | 'onExitFocus'
>) {
  const [popOpen, setPopOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const dayObj = plan.days.find((d) => d.day === day)
  const sun = sunsetInfo(city, clock)

  // 浮层：点外面或按 Esc 收起
  useEffect(() => {
    if (!popOpen) return
    const onDown = (e: PointerEvent) => { if (rootRef.current && !rootRef.current.contains(e.target as Node)) setPopOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setPopOpen(false) }
    document.addEventListener('pointerdown', onDown)
    window.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey) }
  }, [popOpen])

  return (
    <div className="f-top" ref={rootRef}>
      <div className="f-bar">
        <label className="f-city-pick">
          <select value={city.id} onChange={(e) => onCity(e.target.value)} aria-label="切换城市">
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <div className="f-days" role="tablist" aria-label="在这座城市的日子">
          {city.days.map((dn) => {
            const dObj = plan.days.find((x) => x.day === dn)
            if (!dObj) return null
            return (
              <button key={dn} role="tab" aria-selected={dn === day} className={dn === day ? 'on' : ''} onClick={() => onDay(dn)}>
                {cityDayTag(dObj, city)}
              </button>
            )
          })}
        </div>
        <button className={`f-ic ${blizzard ? 'snow-on' : ''}`} onClick={onBlizzard} title={blizzard ? '关掉暴雪应急' : '暴雪 · 停运应急'} aria-label="暴雪应急" aria-pressed={blizzard}>
          ❄
        </button>
        <button className="f-exit" onClick={onExitFocus} title="回到 11 天建议路线">规划</button>
      </div>

      <div className="f-status-row">
        <button className={`f-sun tone-${sun.tone}`} onClick={() => setPopOpen((v) => !v)} aria-expanded={popOpen}>
          <i className="f-sun-dot" aria-hidden />
          <span>{sun.text}</span>
          {clock.simulated && <em className="f-sim-tag">模拟 {clock.hhmm}</em>}
          {gpsOn && <em className="f-gps-tag">GPS</em>}
        </button>
      </div>

      {popOpen && (
        <TimeGpsPopover
          city={city} dayObj={dayObj} clock={clock} simIso={simIso}
          onSim={onSim} gpsOn={gpsOn} gpsError={gpsError} onToggleGps={onToggleGps}
          onClose={() => setPopOpen(false)}
        />
      )}
    </div>
  )
}

/** 专注模式底部 4 个 Tab：和面板顶上的图层切换一个样子 */
export function CityFocusTabs({ tab, onTab, blizzard }: { tab: FocusTab; onTab: (t: FocusTab) => void; blizzard: boolean }) {
  const items: { id: FocusTab; label: string }[] = [
    { id: 'go', label: '行程' },
    { id: 'swap', label: blizzard ? '躲雪' : '备选' },
    { id: 'eat', label: '觅食' },
    { id: 'pocket', label: '口袋' },
  ]
  return (
    <nav className="f-tabs" role="tablist" aria-label="城市专注">
      {items.map((it) => (
        <button key={it.id} role="tab" aria-selected={tab === it.id} className={tab === it.id ? 'on' : ''} onClick={() => onTab(it.id)}>
          {it.label}
        </button>
      ))}
    </nav>
  )
}

/** 单站卡片（L1 一行紧凑 -> L2 轻触展开照片、跳过替换与小红书笔记） */
function GoStopCard({
  item,
  userLoc,
  pinnedPlace,
  onToggleVisited,
  onToggleSkipped,
  onApplySwap,
  onLocatePlace,
  onHoverPlace,
  onPeekPlace,
  onShowBigJa,
}: {
  item: FocusStopItem
  userLoc: [number, number] | null
  pinnedPlace: string | null
  onToggleVisited: (k: string) => void
  onToggleSkipped: (k: string) => void
  onApplySwap: (k: string, newId: string | null) => void
  onLocatePlace: (id: string) => void
  onHoverPlace: (id: string | null) => void
  onPeekPlace: (id: string) => void
  onShowBigJa: (card: BigCard) => void
}) {
  const [open, setOpen] = useState(false)
  const lb = useLightbox()
  const agg = placeAgg.get(item.id)
  const allPhotos: MediaItem[] = (agg?.photos ?? []).map((ph) => ({ trip: ph.trip, i: ph.img, cap: item.place.name }))
  const photos = allPhotos.slice(0, 4)
  const isStay = item.place.kind === 'stay'
  // 住处的警告只留和住宿本身有关的（退房、寄存、代收、早餐、电话）；
  // 帖子挂在酒店名下的「附近小店」提醒不该顶在酒店卡片上，那是另一件事
  const STAY_WARN = /退房|入住|寄存|宅急便|代收|早餐|前台|行李|房|电话|押金|停运/
  const warnNote = (agg?.notes ?? []).find((n) =>
    n.tone === 'warn' && (!isStay || STAY_WARN.test(n.text)),
  )
  const dist = userLoc && !item.place.offmap ? fmtDist(distMeters(userLoc, item.place.at), !!item.place.slope) : null
  const insteadId = item.stop?.ifSkip?.instead
  const insteadPlace = insteadId ? placeById.get(insteadId) : null

  return (
    <li
      className={`f-card ${item.visited ? 'is-done' : ''} ${item.skipped ? 'is-skipped' : ''} ${item.swapped ? 'is-swapped' : ''} ${pinnedPlace === item.id ? 'is-pinned' : ''}`}
      onMouseEnter={() => onHoverPlace(item.id)}
      onMouseLeave={() => onHoverPlace(null)}
    >
      <div className="f-card-head" onClick={() => setOpen((v) => !v)} role="button" tabIndex={0} aria-expanded={open}
        onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen((v) => !v) } }}>
        {isStay && !item.visited && !item.skipped ? (
          <span className="f-seq f-seq-stay" aria-label="住处">住</span>
        ) : (
          <span className={`f-seq ${item.stop?.need === 'skip' && !item.swapped ? 'skip' : ''} ${item.visited ? 'done' : ''}`}>
            {item.visited ? '✓' : item.skipped ? '—' : item.seq || '·'}
          </span>
        )}
        <div className="f-card-mid">
          <div className="f-card-title">
            <b>{item.place.name}</b>
            {item.swapped && <em className="need need-swap">已替换</em>}
            {!item.swapped && item.stop && !isStay && <em className={`need need-${item.stop.need}`}>{item.stop.need === 'must' ? '必去' : '可跳'}</em>}
          </div>
          <div className="f-card-meta">
            {item.stop?.at && <span>{item.stop.at}</span>}
            {item.stop?.stay && <span>{isStay ? item.stop.stay : `停 ${item.stop.stay}`}</span>}
            {item.place.approx && <span className="f-approx-tag" title="坐标是按街区估的">位置大致</span>}
            {dist && <span className="f-dist">{dist}</span>}
            {!dist && !isStay && agg && agg.visits.length > 0 && <span>{agg.visits.length} 篇小红书</span>}
          </div>
          {item.stop?.why && <p className="f-card-why">{item.stop.why}</p>}
        </div>
        <div className="f-card-right" onClick={(e) => e.stopPropagation()}>
          {!item.place.offmap && (
            <button className={`pin-btn ${pinnedPlace === item.id ? 'on' : ''}`} onClick={() => onLocatePlace(item.id)}>定位</button>
          )}
          <span className={`f-chev ${open ? 'open' : ''}`} aria-hidden>▸</span>
        </div>
      </div>

      {/* 标了「跳过」且有预设替换点时，直接浮出「一键替换」提示 */}
      {item.skipped && insteadPlace && (
        <div className="f-swap-prompt">
          <span>跳过后改去 <b>{insteadPlace.name}</b>？</span>
          <button className="f-btn-sm primary" onClick={() => onApplySwap(item.key, insteadPlace.id)}>一键替换</button>
        </div>
      )}

      {open && (
        <div className="f-card-body">
          {photos.length > 0 && (
            <div className="f-strip">
              {photos.map((ph, k) => (
                <button key={k} className="f-thumb" onClick={() => lb.open(allPhotos, k, (it) => tripById.get(it.trip)?.src.title ?? item.place.name)} title={`点开放大 · 共 ${allPhotos.length} 张`}>
                  <Img trip={ph.trip} i={ph.i} thumb alt={item.place.name} />
                  {k === 3 && allPhotos.length > 4 && <span className="f-thumb-more">+{allPhotos.length - 4}</span>}
                </button>
              ))}
            </div>
          )}

          {item.stop?.note && <p className="f-note">{item.stop.note}</p>}
          {!item.stop?.note && item.place.blurb && <p className="f-note">{item.place.blurb}</p>}
          {item.stop?.reviews?.length ? (
            <details className="f-reviews">
              <summary>评论怎么说 · {item.stop.reviews.length}</summary>
              <ul>
                {item.stop.reviews.map((r, ri) => (
                  <li key={ri}>{r.from === 'comment' ? '评论区：' : r.from === 'editor' ? '整理者注：' : ''}{r.text}<SupRefs refs={r.refs} /></li>
                ))}
              </ul>
            </details>
          ) : null}
          {item.place.approx && !item.place.offmap && (
            <p className="f-approx-hint">位置是按街区估的，导航到附近后以路口和招牌为准。</p>
          )}
          {warnNote && <p className="f-warn"><span className="tone tone-warn" aria-hidden>▲</span>{warnNote.text}</p>}

          {item.stop?.ifSkip && !item.swapped && (
            <p className="f-ifskip">
              跳过方案：{item.stop.ifSkip.text}
              {insteadPlace && (
                <> <button className="link" onClick={() => onApplySwap(item.key, insteadPlace.id)}>改去{insteadPlace.name}</button></>
              )}
            </p>
          )}
          {item.swapped && (
            <p className="f-ifskip">
              已临时换成 {item.place.name} · <button className="link" onClick={() => onApplySwap(item.key, null)}>↺ 换回原来的</button>
            </p>
          )}

          <div className="f-actions">
            <button className={`f-btn-sm ${item.visited ? 'on' : ''}`} onClick={() => onToggleVisited(item.key)}>
              {item.visited ? '✓ 去过了' : '标为去过'}
            </button>
            {!isStay && (
              <button className={`f-btn-sm ${item.skipped ? 'warn' : ''}`} onClick={() => onToggleSkipped(item.key)}>
                {item.skipped ? '↺ 不跳了' : '跳过'}
              </button>
            )}
            {!item.place.offmap && !isStay && (
              <button className="f-btn-sm" onClick={() => onPeekPlace(item.id)}>小红书笔记</button>
            )}
            <button
              className="f-btn-sm"
              onClick={() => onShowBigJa({ title: item.place.name, ja: item.place.ja ?? item.place.name, sub: item.place.blurb, gmap: gmapPlace(item.id) })}
            >
              日文卡
            </button>
            <a className="f-btn-sm primary" href={gmapPlace(item.id)} target="_blank" rel="noreferrer">导航 ↗</a>
          </div>
        </div>
      )}
      {lb.el}
    </li>
  )
}

const legModeLabel = (m: TlLeg['mode']) => (m === 'walk' ? '步行' : MODE_LABEL[m])

/**
 * 时间线上的住处行：点开就能拿到当天要用的酒店信息——入住 / 退房时间、早餐、
 * 给司机看的日文卡、导航。以前这里只有一个「定位」，还得切去「口袋」才找得到。
 */
function StayRow({ node, day, p }: { node: TlStay; day: SgDay; p: CityFocusProps }) {
  const [open, setOpen] = useState(false)
  const place = node.place
  if (!place) return null
  const b = day.stay === place.id ? day.stayBooking : undefined
  return (
    <li className={`f-stay-row ${p.pinnedPlace === place.id ? 'is-pinned' : ''} ${open ? 'open' : ''}`}
      onMouseEnter={() => p.onHoverPlace(place.id)} onMouseLeave={() => p.onHoverPlace(null)}>
      <button className="f-stay-main" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="f-seq f-seq-stay" aria-hidden>住</span>
        <span className="f-stay-t"><small>{node.role === 'start' ? '从住处出发' : '回住处'}</small>{place.name}</span>
        <span className={`f-chev ${open ? 'open' : ''}`} aria-hidden>▸</span>
      </button>
      {open && (
        <div className="f-stay-body">
          {place.blurb && <p className="f-note">{place.blurb}</p>}
          {b && <Booking b={b} />}
          {day.stayNote && <p className="f-note">{day.stayNote}</p>}
          <div className="f-actions">
            <button className="f-btn-sm" onClick={() => p.onLocatePlace(place.id)}>定位</button>
            <button
              className="f-btn-sm"
              onClick={() => p.onShowBigJa({ title: place.name, ja: place.ja ?? place.name, sub: [place.postal && `〒${place.postal}`, place.addr, place.tel && `TEL ${place.tel}`].filter(Boolean).join(' ') || place.blurb, gmap: gmapPlace(place.id) })}
            >
              日文卡
            </button>
            <a className="f-btn-sm primary" href={gmapPlace(place.id)} target="_blank" rel="noreferrer">导航 ↗</a>
          </div>
        </div>
      )}
    </li>
  )
}

/** 两站之间的交通：一行写方式、时长、距离，点开看怎么坐、停运怎么办 */
/** 一步指引上的坑点标签：不能刷西瓜卡、能刷 Visa、只收千元钞 */
const BADGE_LABEL: Record<SgBadge, string> = { warn: '注意', ok: '可以', pay: '付钱' }

/**
 * 每一步：文字，或者「文字 + 实拍图 + 一句话图注 + 徽章」。
 * 点图先在灯箱里放大，可左右翻看这一段的所有图；要看原帖点灯箱里的「原帖」或段落末尾的上标。
 */
function GuideStep({ step, media, mediaStart, onOpenMedia, trailing }: {
  step: SgStep
  media?: MediaItem[]
  mediaStart?: number
  onOpenMedia?: (items: MediaItem[], start: number) => void
  trailing?: React.ReactNode
}) {
  if (typeof step === 'string') return <>{step}{trailing}</>
  const own: MediaItem[] = (step.img ?? []).flatMap(([prefix, i]) => {
    const trip = refTrip(prefix)
    return trip ? [{ trip: trip.id, i, cap: step.cap }] : []
  })
  const gallery = media?.length ? media : own
  const startBase = media?.length ? mediaStart ?? 0 : 0
  return (
    <span className="f-step-obj">
      {step.badge && <em className={`f-badge f-badge-${step.badge}`}>{BADGE_LABEL[step.badge]}</em>}
      <span className="f-step-text">{step.text}{trailing}</span>
      {own.length > 0 && (
        <span className="f-step-imgs">
          {step.img?.map(([prefix, i], k) => {
            // 数据里写的是帖子 id 前 8 位，Img 要完整的 id 才能拼出图片路径
            const trip = refTrip(prefix)
            if (!trip) return null
            return (
              <button key={`${prefix}-${i}-${k}`} className="f-step-img" onClick={() => onOpenMedia?.(gallery, startBase + k)} title="点开放大，可左右翻看这一段的所有实拍">
                <Img trip={trip.id} i={i} thumb alt={step.cap ?? step.text} />
              </button>
            )
          })}
          {step.cap && <small className="f-step-cap">{step.cap}</small>}
        </span>
      )}
    </span>
  )
}

/** 把一组步骤里的所有配图按顺序摊平，给灯箱当一整段可翻的图集 */
function stepMedia(steps?: SgStep[]): { media: MediaItem[]; start: Map<number, number> } {
  const media: MediaItem[] = []
  const start = new Map<number, number>()
  steps?.forEach((st, si) => {
    if (typeof st === 'string' || !st.img?.length) return
    start.set(si, media.length)
    for (const [prefix, i] of st.img) {
      const trip = refTrip(prefix)
      if (trip) media.push({ trip: trip.id, i, cap: st.cap })
    }
  })
  return { media, start }
}

/** 分步乘车指引：这一段写好的步骤 + 本城这种交通的通用坐法（折叠） */
function RideGuide({ steps, refs, howto, chips }: {
  steps?: SgStep[]
  refs?: string[]
  howto: SgHowto | null
  chips?: SgChip[]
}) {
  const lb = useLightbox()
  const allChips = [...(chips ?? []), ...(howto?.chips ?? [])].filter((c, i, arr) => arr.findIndex((x) => x.text === c.text) === i)
  const sm = stepMedia(steps)
  const hm = stepMedia(howto?.steps)
  const openLb = (items: MediaItem[], start: number) => lb.open(items, start, (it) => tripById.get(it.trip)?.src.title ?? '')
  if (!steps?.length && !howto && !allChips.length) return null
  return (
    <div className="f-guide">
      {allChips.length > 0 && (
        <div className="f-chips" aria-label="支付与坑点">
          {allChips.map((c, k) => <span key={k} className={`f-chip f-chip-${c.tone}`}>{c.text}</span>)}
        </div>
      )}
      {steps && steps.length > 0 && (
        <>
          <ol className="f-steps">
            {steps.map((x, i) => (
              <li key={i}>
                <GuideStep step={x} media={sm.media} mediaStart={sm.start.get(i) ?? 0} onOpenMedia={openLb}
                  trailing={i === steps.length - 1 ? <SupRefs refs={refs} /> : null} />
              </li>
            ))}
          </ol>
        </>
      )}
      {howto && (
        <details className="f-howto" open={!steps?.length}>
          <summary>{howto.title}</summary>
          <ol className="f-steps">
            {howto.steps.map((x, i) => (
              <li key={i}>
                <GuideStep step={x} media={hm.media} mediaStart={hm.start.get(i) ?? 0} onOpenMedia={openLb}
                  trailing={i === howto.steps.length - 1 ? <SupRefs refs={howto.refs} /> : null} />
              </li>
            ))}
          </ol>
          <LinkRefs links={howto.links} />
        </details>
      )}
      {lb.el}
    </div>
  )
}

/** 「11:10 → 12:40」拆成出发、到达；写不出来就原样 */
function splitTime(t?: string): { dep: string; arr: string } | null {
  const m = t?.match(/^(\d{1,2}:\d{2})\s*→\s*(\d{1,2}:\d{2})/)
  return m ? { dep: m[1], arr: m[2] } : null
}

/** 跨城那段（航班、特急、接驳车）：出发、到达时刻放大，点开看分步指引、订单和停运预案 */
function CrossCard({ title, rides, booking, howto, blizzard }: {
  title: string
  rides: SgRide[]
  booking?: SgBooking
  howto: (r: SgRide) => SgHowto | null
  blizzard: boolean
  onPeekTrip: (id: string) => void
}) {
  // 进到这一天，先把第一段写了分步指引的跨城/接驳（通常就是最慌的那段：落地入境、赶末班车）
  // 展开，现场不用先点 3 层才看到流程。航班本身没步骤就往后找一段
  const [open, setOpen] = useState<number | null>(() => {
    const k = rides.findIndex((r) => r.steps?.length)
    return k >= 0 ? k : null
  })
  return (
    <section className="f-cross" aria-label={title}>
      <header className="f-cross-h"><b>{title}</b></header>
      {rides.map((r, i) => {
        const a = placeById.get(r.from), b = placeById.get(r.to)
        const t = splitTime(r.time)
        const isOpen = open === i
        return (
          <div key={i} className={`f-cross-ride ${isOpen ? 'open' : ''}`}>
            <button className="f-cross-row" onClick={() => setOpen(isOpen ? null : i)} aria-expanded={isOpen}>
              <span className={`mode mode-${r.mode}`}>{MODE_LABEL[r.mode]}</span>
              {t ? (
                <span className="f-cross-times">
                  <span><b>{t.dep}</b><small>{a?.name ?? r.from}</small></span>
                  <i aria-hidden>→</i>
                  <span><b>{t.arr}</b><small>{b?.name ?? r.to}</small></span>
                </span>
              ) : (
                <span className="f-cross-times">
                  <span><small>{a?.name ?? r.from} → {b?.name ?? r.to}</small><b className="f-cross-dur">{r.time ?? ''}</b></span>
                </span>
              )}
              <span className={`f-chev ${isOpen ? 'open' : ''}`} aria-hidden>▸</span>
            </button>
            <p className="f-cross-what">{r.what}</p>
            {isOpen && (
              <div className="f-leg-body">
                {i === 0 && booking && <Booking b={booking} />}
                <RideGuide steps={r.steps} refs={r.refs} chips={r.chips} howto={howto(r)} />
                {r.snow && (
                  <details className="ride-snow" open={blizzard}>
                    <summary className="ride-snow-h">
                      <AltMark kind="snow" />
                      <b>停运时 · {SNOW_LABEL[r.snow.act]}</b>
                      {r.snow.mode && <span className={`mode mode-${r.snow.mode}`}>{MODE_LABEL[r.snow.mode]}</span>}
                    </summary>
                    <div className="ride-snow-body">
                      <small>{r.snow.text}<SupRefs refs={r.snow.refs} /></small>
                      <LinkRefs links={r.snow.links} />
                    </div>
                  </details>
                )}
                <div className="f-ride-btns">
                  <a className="gmap" href={gmapRide(r)} target="_blank" rel="noreferrer">谷歌地图 ↗</a>
                </div>
              </div>
            )}
          </div>
        )
      })}
    </section>
  )
}

function LegCard({ leg, howto, blizzard, pinnedRide, onHoverRide, onLocateRide, defaultOpen = false }: {
  leg: TlLeg
  howto: SgHowto | null
  blizzard: boolean
  pinnedRide: string | null
  onHoverRide: (key: string | null) => void
  onLocateRide: (key: string, from: string, to: string) => void
  onPeekTrip: (id: string) => void
  /** 这天最该先看的一段（落地后的接驳、末班车），进来就展开 */
  defaultOpen?: boolean
}) {
  const [open, setOpen] = useState(defaultOpen)
  const r = leg.ride
  const pinned = pinnedRide === leg.key
  const gmap = r
    ? gmapRide(r)
    : gmapDir(leg.fromPlace.id, leg.toPlace.id, leg.mode === 'walk' ? 'walking' : 'driving')
  const short = leg.mode === 'walk' && leg.meters < 330
  return (
    <li
      className={`f-leg mode-k-${leg.mode === 'walk' ? 'walk' : 'ride'} ${open ? 'open' : ''} ${pinned ? 'is-pinned' : ''} ${leg.why ? 'is-changed' : ''}`}
      onMouseEnter={() => onHoverRide(leg.key)}
      onMouseLeave={() => onHoverRide(null)}
    >
      <button className="f-leg-h" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className={`mode mode-${leg.mode}`}>{legModeLabel(leg.mode)}</span>
        <span className="f-leg-t">
          {leg.dur}
          {!short && <small> · {fmtKm(leg.meters)}</small>}
          {r?.snow && blizzard && <small className="f-leg-snow"> · 停运预案</small>}
        </span>
        {leg.why && <span className="f-leg-why">{leg.why}</span>}
        <span className={`f-chev ${open ? 'open' : ''}`} aria-hidden>▸</span>
      </button>
      {open && (
        <div className="f-leg-body">
          <b className="f-leg-route">{leg.fromPlace.name} → {leg.toPlace.name}</b>
          {r ? (
            <>
              <p>{r.what}</p>
              <RideGuide steps={r.steps} refs={r.refs} chips={r.chips} howto={howto} />
            </>
          ) : leg.mode === 'walk' ? (
            <p>没有写好的交通，按直线距离估的步行时间；{leg.slope ? '这一段是坡道，时间已经按上坡放宽' : '雪天路滑，多留几分钟'}。</p>
          ) : (
            <>
              <p>路线里没有写这一段（{leg.why ? '因为改了行程' : '原计划步行串起来'}）。直线 {fmtKm(leg.meters)}，走过去约 {walkMin(leg.meters, !!leg.slope)} 分钟，建议打车，或在谷歌地图查公交。</p>
              <RideGuide howto={howto} />
            </>
          )}
          {r?.snow && (
            <details className="ride-snow" open={blizzard}>
              <summary className="ride-snow-h">
                <AltMark kind="snow" />
                <b>停运时 · {SNOW_LABEL[r.snow.act]}</b>
                {r.snow.mode && <span className={`mode mode-${r.snow.mode}`}>{MODE_LABEL[r.snow.mode]}</span>}
              </summary>
              <div className="ride-snow-body">
                <small>{r.snow.text}<SupRefs refs={r.snow.refs} /></small>
                <LinkRefs links={r.snow.links} />
              </div>
            </details>
          )}
          <div className="f-ride-btns">
            <button className={`pin-btn ${pinned ? 'on' : ''}`} onClick={() => onLocateRide(leg.key, leg.fromPlace.id, leg.toPlace.id)}>看路段</button>
            <a className="gmap" href={gmap} target="_blank" rel="noreferrer">谷歌路线 ↗</a>
            {!r && leg.mode !== 'walk' && (
              <a className="gmap" href={gmapDir(leg.fromPlace.id, leg.toPlace.id, 'transit')} target="_blank" rel="noreferrer">查公交 ↗</a>
            )}
          </div>
        </div>
      )}
    </li>
  )
}

/** 一顿饭：时间线上一站。默认是首选那家；展开可以横向对比各家、看评价，或在「这顿不吃」 */
function MealCard({ node, prevPlace, p }: { node: TlMeal; prevPlace: Place | null; p: CityFocusProps }) {
  const open = p.openMeal === node.key
  const lb = useLightbox()
  const e = node.chosen
  const pl = node.place
  const name = e ? e.name ?? pl?.name ?? e.place : '没有候选'
  const closed = e ? eateryOpenStatus(e, p.clock) : null
  const offDay = closed?.state === 'closed-today' ? closed.label : null
  const flags = e ? eateryMetaFlags(e) : null
  const fromPrev = (id: string) => {
    const q = placeById.get(id)
    return prevPlace && q && !q.offmap && !prevPlace.offmap ? distMeters(prevPlace.at, q.at) : null
  }
  const setOpen = (v: boolean) => p.onOpenMeal(v ? node.key : null)
  // 放进来的店不在候选里时，也列在最前面
  const opts = e && !node.options.some((x) => x.place === e.place) ? [e, ...node.options] : node.options
  const chosenPhotos: MediaItem[] = (e ? placeAgg.get(e.place)?.photos ?? [] : []).slice(0, 3).map((ph) => ({ trip: ph.trip, i: ph.img, cap: name }))

  return (
    <li
      className={`f-card f-meal ${node.skipped ? 'is-skipped' : ''} ${node.visited ? 'is-done' : ''} ${node.changed ? 'is-swapped' : ''} ${pl && p.pinnedPlace === pl.id ? 'is-pinned' : ''}`}
      onMouseEnter={() => pl && p.onHoverPlace(pl.id)}
      onMouseLeave={() => p.onHoverPlace(null)}
    >
      <div className="f-card-head" onClick={() => setOpen(!open)} role="button" tabIndex={0} aria-expanded={open}
        onKeyDown={(ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); setOpen(!open) } }}>
        <span className={`f-seq f-seq-meal ${node.visited ? 'done' : ''}`} aria-hidden>{node.visited ? '✓' : ''}</span>
        <div className="f-card-mid">
          <div className="f-card-title">
            <span className="f-meal-k">{node.label}</span>
            {node.skipped ? <b>这顿不吃了</b> : <b>{name}</b>}
            {!node.skipped && e && node.changed && <em className="need need-swap">已换</em>}
            {!node.skipped && e && !node.changed && e.status !== 'option' && <em className={`eat-st st-${e.status}`}>{EATERY_LABEL[e.status]}</em>}
          </div>
          <div className="f-card-meta">
            {node.time && <span>{node.time}</span>}
            {!node.skipped && e && <span>{e.cuisine} · {e.price}</span>}
            {!node.skipped && offDay && <span className="f-warn-t">{offDay}</span>}
            {!node.skipped && opts.length > 1 && <span>{opts.length - 1} 家可换</span>}
          </div>
          {!node.skipped && e && (e.verdict ?? e.pros[0]) && <p className="f-card-why">{e.verdict ?? e.pros[0]}</p>}
        </div>
        <div className="f-card-right" onClick={(ev) => ev.stopPropagation()}>
          {pl && !pl.offmap && !node.skipped && (
            <button className={`pin-btn ${p.pinnedPlace === pl.id ? 'on' : ''}`} onClick={() => p.onLocatePlace(pl.id)}>定位</button>
          )}
          <span className={`f-chev ${open ? 'open' : ''}`} aria-hidden>▸</span>
        </div>
      </div>

      {open && (
        <div className="f-card-body">
          {node.meal.near && <p className="f-meal-near">在{node.meal.near}一带吃</p>}
          {!node.skipped && e && (
            <>
              {chosenPhotos.length > 0 && (
                <div className="f-strip">
                  {chosenPhotos.map((ph, k) => (
                    <button key={k} className="f-thumb" onClick={() => lb.open(chosenPhotos, k, (it) => tripById.get(it.trip)?.src.title ?? name)} title="点开放大">
                      <Img trip={ph.trip} i={ph.i} thumb alt={name} />
                    </button>
                  ))}
                </div>
              )}
              {flags && (flags.cashOnly || flags.telOnly || flags.walkIn) && (
                <div className="f-etags">
                  {flags.walkIn && <span className="eat-tag">Walk-in</span>}
                  {flags.telOnly && <span className="eat-tag eat-tag-warn">需电话</span>}
                  {flags.cashOnly && <span className="eat-tag eat-tag-warn">只收现金</span>}
                </div>
              )}
              <details className="f-more">
                <summary>营业 · 排队 · 预约{e.reviews?.length ? ` · ${e.reviews.length} 条评价` : ''}</summary>
                <dl className="eat-facts">
                  <div><dt>营业</dt><dd>{e.hours}<span className="eat-closed">定休 {e.closed}</span></dd></div>
                  <div><dt>排队</dt><dd>{e.queue}</dd></div>
                  <div><dt>预约</dt><dd>{e.check}</dd></div>
                  {e.booking && <div><dt>预订</dt><dd><Booking b={e.booking} compact /></dd></div>}
                </dl>
                <div className="pc">
                  <ul className="pc-pro">{e.pros.map((x, k) => <li key={k}>{x}</li>)}</ul>
                  <ul className="pc-con">{e.cons.map((x, k) => <li key={k}>{x}</li>)}</ul>
                </div>
                {e.reviews?.length ? (
                  <ul className="eat-reviews-list">
                    {e.reviews.map((r, ri) => (
                      <li key={ri}>{r.from === 'comment' ? '评论区：' : r.from === 'editor' ? '整理者注：' : ''}{r.text}<SupRefs refs={r.refs} /></li>
                    ))}
                  </ul>
                ) : null}
                <LinkRefs links={e.links} />
                <p className="eat-src"><SupRefs refs={e.refs} /></p>
              </details>
              <div className="f-actions">
                <button className={`f-btn-sm ${node.visited ? 'on' : ''}`} onClick={() => p.onToggleVisited(node.key)}>{node.visited ? '✓ 吃过了' : '标为吃过'}</button>
                <button className="f-btn-sm" onClick={() => p.onPeekPlace(e.place)}>小红书笔记</button>
                <button className="f-btn-sm" onClick={() => p.onShowBigJa({ title: name, ja: pl?.ja ?? name, sub: `${e.cuisine} · ${e.hours}`, gmap: gmapPlace(e.place) })}>日文卡</button>
                {e.tel && <a className="f-btn-sm" href={telHref(e.tel)}>☎ 电话</a>}
                <a className="f-btn-sm primary" href={gmapPlace(e.place)} target="_blank" rel="noreferrer">导航 ↗</a>
              </div>
            </>
          )}

          {opts.length > 0 && (
            <div className="f-meal-opts" role="radiogroup" aria-label={`${node.label}换一家`}>
              <span className="f-meal-opts-h">
                换一家 · 横向对比{prevPlace ? <small>距离按离上一站「{prevPlace.name}」算 · 地图上空心菱形</small> : <small>地图上空心菱形</small>}
              </span>
              <div className="eat-compare" role="table" aria-label="候选餐厅对比">
                <div className="eat-compare-row eat-compare-head" role="row">
                  <span role="columnheader">选</span>
                  <span role="columnheader">店</span>
                  <span role="columnheader">亮点</span>
                  <span role="columnheader">不足</span>
                  <span role="columnheader" className="ec-d">距离</span>
                </div>
                {opts.map((o) => {
                  const on = !node.skipped && e?.place === o.place
                  const m = fromPrev(o.place)
                  const st = eateryOpenStatus(o, p.clock)
                  const oName = o.name ?? placeById.get(o.place)?.name ?? o.place
                  return (
                    <div
                      key={o.place}
                      role="row"
                      className={`eat-compare-row eat-compare-item ${on ? 'on' : ''}`}
                      onMouseEnter={() => p.onHoverPlace(o.place)}
                      onMouseLeave={() => p.onHoverPlace(pl?.id ?? null)}
                    >
                      <button
                        role="radio" aria-checked={on} className="ec-pick" aria-label={`选 ${oName}`}
                        onClick={() => p.onPickMeal(node.key, o.place === node.dflt?.place ? null : o.place)}
                      >
                        <i aria-hidden />
                      </button>
                      <span role="cell" className="ec-shop">
                        <b>{oName}</b>
                        <small>{o.cuisine} · {o.price}</small>
                        {st.state === 'closed-today' && <em className="f-warn-t">{st.label}</em>}
                        {on && <em className="ec-on">当前</em>}
                      </span>
                      <span role="cell" className="ec-pro">{o.verdict ?? o.pros[0]}</span>
                      <span role="cell" className="ec-con">{o.cons[0]}</span>
                      <span role="cell" className="ec-d">{m != null ? fmtDist(m) : ''}</span>
                      <details className="ec-detail">
                        <summary>详情</summary>
                        <dl className="eat-facts">
                          <div><dt>营业</dt><dd>{o.hours}<span className="eat-closed">定休 {o.closed}</span></dd></div>
                          <div><dt>排队</dt><dd>{o.queue}</dd></div>
                          <div><dt>预约</dt><dd>{o.check}</dd></div>
                        </dl>
                        <div className="pc">
                          <ul className="pc-pro">{o.pros.map((x, k) => <li key={k}>{x}</li>)}</ul>
                          <ul className="pc-con">{o.cons.map((x, k) => <li key={k}>{x}</li>)}</ul>
                        </div>
                        {o.reviews?.length ? (
                          <ul className="eat-reviews-list">
                            {o.reviews.map((r, ri) => (
                              <li key={ri}>{r.from === 'comment' ? '评论区：' : r.from === 'editor' ? '整理者注：' : ''}{r.text}<SupRefs refs={r.refs} /></li>
                            ))}
                          </ul>
                        ) : null}
                        <p className="eat-src"><SupRefs refs={o.refs} /></p>
                        <LinkRefs links={o.links} />
                        <div className="f-actions">
                          <button className="f-btn-sm" onClick={() => p.onPeekPlace(o.place)}>小红书笔记</button>
                          {o.tel && <a className="f-btn-sm" href={telHref(o.tel)}>☎ 电话</a>}
                          <a className="f-btn-sm" href={gmapPlace(o.place)} target="_blank" rel="noreferrer">导航 ↗</a>
                        </div>
                      </details>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
          <div className="f-meal-foot">
            {node.skipped ? (
              <button className="link" onClick={() => p.onPickMeal(node.key, null)}>↺ 还是要吃</button>
            ) : (
              <button className="link" onClick={() => p.onPickMeal(node.key, '-')}>这顿不吃了</button>
            )}
            {node.changed && !node.skipped && <button className="link" onClick={() => p.onPickMeal(node.key, null)}>↺ 换回{node.dflt?.name ?? placeById.get(node.dflt?.place ?? '')?.name}</button>}
            <button className="link" onClick={() => p.onTab('eat')}>本城全部餐厅 →</button>
          </div>
        </div>
      )}
      {lb.el}
    </li>
  )
}

/** Tab 1：行程 · 今天在这座城市的时间线：地点、饭、住处和中间的交通 */
function TabGo(p: CityFocusProps) {
  const [altDrawer, setAltDrawer] = useState(false)
  const d = p.plan.days.find((x) => x.day === p.day)
  const tl = p.tl

  const altRows = useMemo(() => {
    const out: { spot: string; label: string; alts: { key: string; short: string; kind: AltKind; ifText: string }[]; cur: string | null }[] = []
    if (!d || !tl) return out
    const eff = tl.eff
    if (d.alts?.length) {
      out.push({
        spot: `${d.day}.d`,
        label: '整天',
        alts: d.alts.map((a, k) => ({ key: altKey(d.day, 'd', k), short: a.short, kind: a.kind, ifText: a.if })),
        cur: eff.dayAltKey,
      })
    }
    eff.tier.slots.forEach((s, i) => {
      if (!s.alts?.length) return
      const e = eff.slots[i]
      out.push({
        spot: `${d.day}.${i}`,
        label: `${SLOT_LABEL[s.slot]} · ${s.short}`,
        alts: s.alts.map((a, k) => ({ key: altKey(d.day, i, k), short: a.short, kind: a.kind, ifText: a.if })),
        cur: e.altKey && altSpot(e.altKey) === `${d.day}.${i}` ? e.altKey : null,
      })
    })
    return out
  }, [d, tl])

  // 按时段分组：连续同一时段的节点放一组
  const groups = useMemo(() => {
    const g: { slotIndex: number; nodes: TlNode[] }[] = []
    for (const n of tl?.nodes ?? []) {
      const last = g[g.length - 1]
      if (last && last.slotIndex === n.slotIndex) last.nodes.push(n)
      else g.push({ slotIndex: n.slotIndex, nodes: [n] })
    }
    return g
  }, [tl])

  if (!d || !tl) return <p className="empty">这天没有行程数据。</p>
  const eff = tl.eff
  const activeAltCount = altRows.filter((r) => r.cur).length
  const counted = tl.nodes.filter((x) => x.kind !== 'stay' && !(x.kind === 'stop' && x.item.place.kind === 'stay') && !x.skipped)
  const doneCount = counted.filter((x) => x.visited).length
  const totalCount = counted.length
  const prevPlaceOf = (key: string) => {
    const i = tl.nodes.findIndex((n) => n.key === key)
    for (let k = i - 1; k >= 0; k--) { const n = tl.nodes[k]; if (!n.skipped && n.place && !n.place.offmap) return n.place }
    return null
  }
  const seenSlot = new Set<number>()
  // 路线 / 懒不懒这两档，只有本城这段真的会变才让人选；大阪 D2 上午和函馆无关
  const { pickRoute: showRoutePick, pickTier: showTierPick } = cityRouteVariants(d, p.city, {
    route: eff.route.id,
    tier: eff.tierKey,
  })
  // 这天最该先看的一段：既有跨城段本身（航班、北斗号）、也有落地后的接驳，
  // 挑第一个写了分步指引的；一处都不写就交给跨城卡自己的默认展开
  const autoLeg = tl.legs.find((l) => l.ride?.steps?.length)?.key ?? null
  // 跨城那段落地以后的那种交通，按到达那头的城市找通用坐法
  const howtoOf = (r: SgRide) => {
    const area = placeById.get(r.mode === 'flight' ? r.from : r.to)?.area
    const c = p.cities.find((x) => x.areas.includes(area ?? '')) ?? p.city
    return r.mode === 'flight' ? null : cityHowto(p.plan, c, r.mode)
  }

  return (
    <div className="f-pane">
      {p.blizzard && (
        <div className="f-snow-banner">
          <span><b>暴雪应急</b>停运预案已全部展开</span>
          <button className="link" onClick={() => { p.onSceneTag('indoor'); p.onTab('swap') }}>看室内躲雪 →</button>
        </div>
      )}

      <div className="f-ctrl-bar">
        {showRoutePick ? (
          <label className="f-select">
            <select
              aria-label="今天走哪套"
              value={eff.route.id}
              onChange={(e) => {
                const r = d.routes.find((x) => x.id === e.target.value)!
                p.onRoute({ route: r.id, tier: r.lazy ? eff.tierKey : 'full' })
              }}
            >
              {d.routes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>
        ) : (
          <span className="f-route-name">{eff.route.name}</span>
        )}
        {showTierPick && (
          <div className="tier-switch" role="radiogroup" aria-label="档">
            {(['full', 'lazy'] as const).map((t) => (
              <button key={t} role="radio" aria-checked={eff.tierKey === t} className={eff.tierKey === t ? 'on' : ''}
                title={t === 'full' ? '不懒 · 赶得上' : '懒 · 赶不上'}
                onClick={() => p.onRoute({ route: eff.route.id, tier: t })}>
                {t === 'full' ? '不懒' : '懒'}
              </button>
            ))}
          </div>
        )}
      </div>

      {altRows.length > 0 && (
        <div className={`f-alt-box ${altDrawer ? 'open' : ''}`}>
          <button className="f-alt-h" onClick={() => setAltDrawer((v) => !v)} aria-expanded={altDrawer}>
            <b>今天的情况</b>
            {activeAltCount > 0
              ? <small className="f-alt-on">已换 {activeAltCount} 处备选</small>
              : <small>天气不好、累了，在这里换备选</small>}
            <span className={`f-chev ${altDrawer ? 'open' : ''}`} aria-hidden>▸</span>
          </button>
          {altDrawer && altRows.map((r) => (
            <div key={r.spot} className="picker-row" role="radiogroup" aria-label={r.label}>
              <span className="picker-label">{r.label}</span>
              <span className="picker-opts">
                <button role="radio" aria-checked={!r.cur} className={`opt opt-main ${!r.cur ? 'on' : ''}`} onClick={() => p.onPickAlt(r.spot, null)}>
                  <i aria-hidden />原计划
                </button>
                {r.alts.map((a) => (
                  <button key={a.key} role="radio" aria-checked={r.cur === a.key} className={`opt ${r.cur === a.key ? 'on' : ''}`} title={`如果${a.ifText}`}
                    onClick={() => p.onPickAlt(r.spot, r.cur === a.key ? null : a.key)}>
                    <i aria-hidden /><AltMark kind={a.kind} />{a.short}
                  </button>
                ))}
              </span>
            </div>
          ))}
        </div>
      )}

      {tl.hasCrossStart && tl.crossIn.length > 0 && (
        <CrossCard title={`到${p.city.name}`} rides={tl.crossIn} booking={d.move?.booking} howto={howtoOf}
          blizzard={p.blizzard} onPeekTrip={p.onPeekTrip} />
      )}
      {tl.hasCrossStart && !tl.crossIn.length && d.move && (
        <div className="f-edge-hint">
          <span><b>到{p.city.name}之前</b>{d.move.time ?? '跨城移动'}</span>
          <button className="link" onClick={() => p.onTab('pocket')}>交通速查 →</button>
        </div>
      )}

      {totalCount > 0 && (
        <div className="f-progress" aria-label={`今天已去 ${doneCount} / ${totalCount} 站`}>
          <span className="f-progress-bar"><i style={{ width: `${(doneCount / totalCount) * 100}%` }} /></span>
          <small>已去 {doneCount} / {totalCount}</small>
        </div>
      )}

      {groups.map((g, gi) => {
        const es = eff.slots[g.slotIndex]
        const slot = es?.slot
        const firstOfSlot = !seenSlot.has(g.slotIndex)
        seenSlot.add(g.slotIndex)
        return (
          <section key={gi} className="f-slot-sec">
            {slot && firstOfSlot && (
              <header className="f-slot-h">
                <b>{SLOT_LABEL[slot.slot]}</b>
                {slot.time && <small>{slot.time}</small>}
                <span className="f-slot-short">{es.alt?.title ?? slot.short}</span>
              </header>
            )}
            {slot?.booking && firstOfSlot && <Booking b={slot.booking} compact />}
            <ol className="f-cards f-tl">
              {g.nodes.map((n) => {
                const leg = tl.legTo.get(n.key)
                const legEl = leg && (
                  <LegCard key={`l-${n.key}`} leg={leg} howto={cityHowto(p.plan, p.city, leg.mode)} blizzard={p.blizzard} pinnedRide={p.pinnedRide}
                    defaultOpen={!!autoLeg && leg.key === autoLeg}
                    onHoverRide={p.onHoverRide} onLocateRide={p.onLocateRide} onPeekTrip={p.onPeekTrip} />
                )
                if (n.kind === 'meal') return [legEl, <MealCard key={n.key} node={n} prevPlace={prevPlaceOf(n.key)} p={p} />]
                if (n.kind === 'stay') {
                  return [legEl, (
                    <StayRow key={n.key} node={n} day={d} p={p} />
                  )]
                }
                return [legEl, (
                  <GoStopCard
                    key={n.key} item={n.item} userLoc={p.userLoc} pinnedPlace={p.pinnedPlace}
                    onToggleVisited={p.onToggleVisited} onToggleSkipped={p.onToggleSkipped} onApplySwap={p.onApplySwap}
                    onLocatePlace={p.onLocatePlace} onHoverPlace={p.onHoverPlace}
                    onPeekPlace={p.onPeekPlace} onShowBigJa={p.onShowBigJa}
                  />
                )]
              })}
            </ol>
            {slot && firstOfSlot && (() => {
              // 换过备选就展示备选那段写的攻略；没有备选，或者备选没单独写，才退回原计划
              const alt = es.alt
              const body = alt ? (alt.text || alt.refs?.length ? alt : slot) : slot
              if (!body.text && !body.refs?.length) return null
              return (
                <details className="f-slot-more" open={!!alt}>
                  <summary>{alt ? `备用方案的详细攻略 · ${alt.short}` : '这个时段的详细攻略'}</summary>
                  {alt && <p className="f-slot-altif"><AltMark kind={alt.kind} />如果{alt.if}</p>}
                  <p className="sg-text">{body.text}<SupRefs refs={body.refs} /></p>
                  <LinkRefs links={body.links} />
                </details>
              )
            })()}
          </section>
        )
      })}

      {tl.hasCrossEnd && tl.crossOut.length > 0 && (
        <CrossCard title={`离开${p.city.name}`} rides={tl.crossOut} booking={d.move?.booking} howto={howtoOf}
          blizzard={p.blizzard} onPeekTrip={p.onPeekTrip} />
      )}
      {tl.hasCrossEnd && !tl.crossOut.length && d.move && (
        <div className="f-edge-hint">
          <span><b>离开{p.city.name}</b>{d.move.time ?? '跨城出发'}</span>
          <button className="link" onClick={() => p.onTab('pocket')}>寄存 · 车次 →</button>
        </div>
      )}
    </div>
  )
}

/** Tab 2：备选 · 本城调研过的去处（实拍图 + 场景筛选 + GPS 距离），临时想换景点时看 */
function TabSwap(p: CityFocusProps) {
  const [sortDist, setSortDist] = useState(false)
  const [q, setQ] = useState('')
  const lb = useLightbox()

  const list = useMemo(() => {
    const query = q.trim().toLowerCase()
    const filtered = p.exploreSpots.filter((sp) => {
      if (query && !`${sp.place.name} ${sp.place.ja ?? ''} ${sp.place.blurb ?? ''}`.toLowerCase().includes(query)) return false
      return true
    })
    if (sortDist && p.userLoc) {
      return [...filtered].sort((a, b) => distMeters(p.userLoc!, a.place.at) - distMeters(p.userLoc!, b.place.at))
    }
    return filtered
  }, [p.exploreSpots, q, sortDist, p.userLoc])

  return (
    <div className="f-pane">
      <div className="f-filters">
        <input className="search" type="search" placeholder={`搜${p.city.name}的景点、咖啡馆、躲雪的地方`} value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="frow">
          {SCENE_META.map((sc) => (
            <button key={sc.id} className={`chip ${p.sceneTag === sc.id ? 'on' : ''}`} aria-pressed={p.sceneTag === sc.id} onClick={() => p.onSceneTag(sc.id)}>
              {sc.label}
            </button>
          ))}
        </div>
        <div className="frow frow-foot">
          <span className="count">{list.length} 个去处 · 点开看小红书实拍</span>
          {p.userLoc && (
            <label className="toggle"><input type="checkbox" checked={sortDist} onChange={(e) => setSortDist(e.target.checked)} />离我近的在前</label>
          )}
        </div>
      </div>
      <ul className="f-vgrid">
        {list.map((sp) => {
          const dist = p.userLoc ? fmtDist(distMeters(p.userLoc, sp.place.at)) : null
          const own = (placeAgg.get(sp.place.id)?.photos ?? []).map((ph) => ({ trip: ph.trip, i: ph.img, cap: sp.place.name }))
          const allPhotos: MediaItem[] = own.length ? own : sp.photo ? [{ ...sp.photo, cap: sp.place.name }] : []
          return (
            <li
              key={sp.place.id}
              className={`f-vcard ${p.pinnedPlace === sp.place.id ? 'is-pinned' : ''}`}
              onMouseEnter={() => p.onHoverPlace(sp.place.id)}
              onMouseLeave={() => p.onHoverPlace(null)}
            >
              <div className="f-vcard-main">
                <button
                  className="f-vpic-btn"
                  onClick={() => allPhotos.length && lb.open(allPhotos, 0, (it) => tripById.get(it.trip)?.src.title ?? sp.place.name)}
                  title={allPhotos.length ? `点开放大 · 共 ${allPhotos.length} 张` : sp.place.name}
                  aria-label={`查看 ${sp.place.name} 的实拍图`}
                >
                  {sp.photo ? (
                    <Img trip={sp.photo.trip} i={sp.photo.i} thumb className="f-vpic" />
                  ) : (
                    <span className="f-vpic f-vpic-empty">{sp.place.name.slice(0, 2)}</span>
                  )}
                  {allPhotos.length > 1 && <span className="f-pic-count">{allPhotos.length} 张</span>}
                </button>
                <button className="f-vinfo-btn" onClick={() => p.onPeekPlace(sp.place.id)}>
                  <div className="f-vinfo">
                    <div className="f-vhead">
                      <b>{sp.place.name}</b>
                      {sp.inTodayRoute && <em className="need need-must">在今天行程里</em>}
                    </div>
                    {sp.topNote && <p className="f-vnote">{sp.topNote}</p>}
                    <div className="f-vmeta">
                      <span>{sp.visits} 篇</span>
                      {sp.photoWeak && <span className="f-weak-tag">来自相关帖封面</span>}
                      {sp.warn > 0 && <span className="f-warn-t"><span className="tone tone-warn" aria-hidden>▲</span>{sp.warn}</span>}
                      {dist && <span className="f-dist">{dist}</span>}
                    </div>
                  </div>
                </button>
              </div>
              <div className="f-vacts">
                <button className={`pin-btn ${p.pinnedPlace === sp.place.id ? 'on' : ''}`} onClick={() => p.onLocatePlace(sp.place.id)}>定位</button>
                <button
                  className="pin-btn"
                  onClick={() => p.onShowBigJa({ title: sp.place.name, ja: sp.place.ja ?? sp.place.name, sub: sp.place.blurb, gmap: gmapPlace(sp.place.id) })}
                >
                  日文卡
                </button>
                <a className="gmap" href={gmapPlace(sp.place.id)} target="_blank" rel="noreferrer">导航 ↗</a>
              </div>
            </li>
          )
        })}
        {list.length === 0 && (
          <li className="empty">
            {p.exploreSpots.length === 0
              ? `${p.city.name}还没整理过备选去处。落地后想临时换，直接点地图上的点，或者问酒店前台要一张观光地图。`
              : '没有符合这个筛选的地方，换个场景筛试试。'}
          </li>
        )}
      </ul>
      {lb.el}
    </div>
  )
}

/** Tab 3：觅食 · 本城调研过的餐厅，按此刻时间推算营业状态 */
function TabEat(p: CityFocusProps) {
  const lb = useLightbox()
  const [mealFilter, setMealFilter] = useState<'all' | 'lunch' | 'dinner' | 'other'>('all')
  const [onlyOpen, setOnlyOpen] = useState(false)
  const [onlyWalkIn, setOnlyWalkIn] = useState(false)
  const [onlyCard, setOnlyCard] = useState(false)
  const [onlyRoute, setOnlyRoute] = useState(false)
  const [sortNear, setSortNear] = useState(false)

  const rows = useMemo(() => {
    return p.eateries
      .map((row) => ({
        row,
        open: eateryOpenStatus(row.eatery, p.clock),
        flags: eateryMetaFlags(row.eatery),
        dist: p.userLoc ? distMeters(p.userLoc, row.place.at) : null,
        near: row.place.offmap ? null : nearestOnRoute(p.tl, row.place.at, row.place.id),
      }))
      .filter(({ row, open, flags }) => {
        if (mealFilter === 'lunch' && row.mealKind !== 'lunch') return false
        if (mealFilter === 'dinner' && row.mealKind !== 'dinner') return false
        if (mealFilter === 'other' && (row.mealKind === 'lunch' || row.mealKind === 'dinner')) return false
        if (onlyOpen && open.state !== 'open' && open.state !== 'closing') return false
        if (onlyWalkIn && !flags.walkIn) return false
        if (onlyCard && flags.cashOnly) return false
        if (onlyRoute && !row.forTodayRoute) return false
        return true
      })
      .sort((a, b) => {
        if (p.blizzard) {
          const as = a.row.altOnly === 'snow' ? 1 : 0
          const bs = b.row.altOnly === 'snow' ? 1 : 0
          if (as !== bs) return bs - as
        }
        if (a.open.state === 'closed-today' && b.open.state !== 'closed-today') return 1
        if (b.open.state === 'closed-today' && a.open.state !== 'closed-today') return -1
        if (sortNear) {
          const da = a.dist ?? a.near?.meters ?? Infinity, db = b.dist ?? b.near?.meters ?? Infinity
          return da - db
        }
        return 0
      })
  }, [p.eateries, p.clock, p.userLoc, p.blizzard, p.tl, mealFilter, onlyOpen, onlyWalkIn, onlyCard, onlyRoute, sortNear])

  // 今天在这座城市要吃的几顿：放进行程用；哪家店现在排在哪顿
  const todayMeals = p.tl?.meals ?? []
  const inMeal = new Map<string, TlMeal>()
  for (const m of todayMeals) if (!m.skipped && m.chosen) inMeal.set(m.chosen.place, m)

  // 地图上点了一家：滚到它
  useEffect(() => {
    if (!p.pinnedPlace) return
    document.getElementById(`f-eat-${p.pinnedPlace}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [p.pinnedPlace])

  return (
    <div className="f-pane">
      <div className="f-filters">
        <div className="frow">
          <span className="flabel">哪顿</span>
          {([['all', '全部'], ['lunch', MEAL_LABEL.lunch], ['dinner', MEAL_LABEL.dinner], ['other', '早饭 · 点心']] as const).map(([id, lb]) => (
            <button key={id} className={`chip ${mealFilter === id ? 'on' : ''}`} aria-pressed={mealFilter === id} onClick={() => setMealFilter(id)}>{lb}</button>
          ))}
        </div>
        <div className="frow">
          <span className="flabel">只看</span>
          <button className={`chip ${onlyOpen ? 'on' : ''}`} aria-pressed={onlyOpen} onClick={() => setOnlyOpen((v) => !v)}>正在营业</button>
          <button className={`chip ${onlyWalkIn ? 'on' : ''}`} aria-pressed={onlyWalkIn} onClick={() => setOnlyWalkIn((v) => !v)}>不用预约</button>
          <button className={`chip ${onlyCard ? 'on' : ''}`} aria-pressed={onlyCard} onClick={() => setOnlyCard((v) => !v)}>能刷卡</button>
          <button className={`chip ${onlyRoute ? 'on' : ''}`} aria-pressed={onlyRoute} onClick={() => setOnlyRoute((v) => !v)}>今天顺路</button>
        </div>
        <div className="frow frow-foot">
          <span className="count">{rows.length} 家 · 营业按 {p.clock.simulated ? '模拟' : '现在'} {p.clock.hhmm} 推算</span>
          {(p.userLoc || p.tl) && (
            <label className="toggle"><input type="checkbox" checked={sortNear} onChange={(e) => setSortNear(e.target.checked)} />{p.userLoc ? '离我近的在前' : '离路线近的在前'}</label>
          )}
        </div>
      </div>

      <ul className="f-eats">
        {rows.map(({ row, open, flags, dist, near }) => {
          const e = row.eatery
          const name = e.name ?? row.place.name
          const hotSnow = p.blizzard && row.altOnly === 'snow'
          const myMeal = inMeal.get(row.place.id)
          // 能放进哪几顿：同类的排前面
          const targets = [...todayMeals].sort((a, b) => Number(b.meal.meal === row.mealKind) - Number(a.meal.meal === row.mealKind))
          return (
            <li
              key={`${row.mealKind}:${row.place.id}`}
              id={`f-eat-${row.place.id}`}
              className={`f-eat ${open.state === 'closed-today' ? 'is-closed' : ''} ${hotSnow ? 'is-snow' : ''} ${p.pinnedPlace === row.place.id ? 'is-pinned' : ''}`}
              onMouseEnter={() => p.onHoverPlace(row.place.id)}
              onMouseLeave={() => p.onHoverPlace(null)}
            >
              <details>
                <summary>
                  {row.photo ? (
                    <button
                      className="f-epic-btn"
                      onClick={(ev) => {
                        ev.preventDefault(); ev.stopPropagation()
                        const own = (placeAgg.get(row.place.id)?.photos ?? []).map((ph) => ({ trip: ph.trip, i: ph.img, cap: name }))
                        lb.open(own.length ? own : [{ ...row.photo!, cap: name }], 0, (it) => tripById.get(it.trip)?.src.title ?? name)
                      }}
                      title="点开放大"
                      aria-label={`查看 ${name} 的实拍图`}
                    >
                      <Img trip={row.photo.trip} i={row.photo.i} thumb className="f-epic" />
                    </button>
                  ) : (
                    <span className="f-epic f-vpic-empty">{name.slice(0, 2)}</span>
                  )}
                  <div className="f-einfo">
                    <div className="f-ehead">
                      <b>{name}</b>
                      <em className={`eat-st st-${e.status}`}>{EATERY_LABEL[e.status]}</em>
                    </div>
                    <span className={`f-open st-${open.state}`}>{open.label}</span>
                    <div className="f-esub">{row.mealLabel} · {e.cuisine} · {e.price}</div>
                    {(e.verdict ?? e.pros[0]) && <p className="eat-verdict">{e.verdict ?? e.pros[0]}</p>}
                    <div className="f-eloc">
                      {row.place.offmap ? (
                        <span>{row.near ?? '地图上没有位置'}</span>
                      ) : dist != null ? (
                        <span className="f-dist">离你 {fmtDist(dist)}</span>
                      ) : near ? (
                        <span>离{near.node.kind === 'meal' ? near.node.label : ''}<b>{near.node.place!.name}</b> {fmtDist(near.meters)}</span>
                      ) : (
                        <span>{row.near ?? areaName(row.place.area)}</span>
                      )}
                      {!row.place.offmap && (
                        <button
                          className={`pin-btn ${p.pinnedPlace === row.place.id ? 'on' : ''}`}
                          onClick={(ev) => { ev.preventDefault(); ev.stopPropagation(); p.onLocatePlace(row.place.id) }}
                        >定位</button>
                      )}
                    </div>
                    <div className="f-etags">
                      {myMeal && <span className="eat-tag eat-tag-ok">今天{myMeal.label}</span>}
                      {hotSnow && <span className="eat-tag eat-tag-warn">停运时的备用</span>}
                      {!myMeal && row.forTodayRoute && <span className="eat-tag eat-tag-ok">今天的候选</span>}
                      {flags.walkIn && <span className="eat-tag">Walk-in</span>}
                      {flags.online && <span className="eat-tag eat-tag-ok">网上可订</span>}
                      {flags.telOnly && <span className="eat-tag eat-tag-warn">需电话</span>}
                      {flags.cashOnly && <span className="eat-tag eat-tag-warn">只收现金</span>}
                    </div>
                  </div>
                </summary>
                <div className="f-ebody">
                  <div className="pc">
                    <ul className="pc-pro">{e.pros.map((x, k) => <li key={k}>{x}</li>)}</ul>
                    <ul className="pc-con">{e.cons.map((x, k) => <li key={k}>{x}</li>)}</ul>
                  </div>
                  {targets.length > 0 && (
                    <div className="f-put">
                      <span>放进今天的</span>
                      {targets.map((m) => {
                        const on = m === myMeal
                        return (
                          <button key={m.key} className={`f-btn-sm ${on ? 'on' : ''}`}
                            onClick={() => p.onPickMeal(m.key, on ? null : row.place.id === m.dflt?.place ? null : row.place.id)}>
                            {on ? `✓ ${m.label}` : m.label}{m.time && !on ? <small> {m.time.split('–')[0]}</small> : null}
                          </button>
                        )
                      })}
                      {myMeal && <button className="link" onClick={() => p.onTab('go')}>去行程看 →</button>}
                    </div>
                  )}
                  <div className="f-actions">
                    <button className="f-btn-sm" onClick={() => p.onPeekPlace(row.place.id)}>小红书笔记</button>
                    <button className="f-btn-sm" onClick={() => p.onShowBigJa({ title: name, ja: row.place.ja ?? name, sub: `${e.cuisine} · ${e.hours}`, gmap: gmapPlace(row.place.id) })}>日文卡</button>
                    {e.tel && <a className="f-btn-sm" href={telHref(e.tel)}>☎ {e.tel}</a>}
                    <a className="f-btn-sm primary" href={gmapPlace(row.place.id)} target="_blank" rel="noreferrer">导航 ↗</a>
                  </div>
                  <details className="f-more eat-deep">
                    <summary>营业 · 怎么订 · 评价{e.reviews?.length ? ` · ${e.reviews.length} 条` : ''}</summary>
                    <dl className="eat-facts">
                      <div><dt>营业</dt><dd>{e.hours}<span className="eat-closed">定休 {e.closed}</span></dd></div>
                      <div><dt>排队</dt><dd>{e.queue}</dd></div>
                      <div><dt>余位</dt><dd>{e.check}</dd></div>
                      <div><dt>方式</dt><dd>{e.book.map((b) => BOOK_LABEL[b]).join(' / ')}</dd></div>
                    </dl>
                    {e.note && <p className="eat-note">{e.note}</p>}
                    {e.reviews?.length ? (
                      <ul className="eat-reviews-list">
                        {e.reviews.map((r, ri) => (
                          <li key={ri}>{r.from === 'comment' ? '评论区：' : r.from === 'editor' ? '整理者注：' : ''}{r.text}<SupRefs refs={r.refs} /></li>
                        ))}
                      </ul>
                    ) : null}
                    {e.reserve?.map((l) => <a key={l.url} className="f-btn-sm" href={l.url} target="_blank" rel="noreferrer">{l.name} ↗</a>)}
                    <p className="eat-src"><SupRefs refs={e.refs} /></p>
                    <LinkRefs links={e.links} />
                  </details>
                </div>
              </details>
            </li>
          )
        })}
        {rows.length === 0 && (
          <li className="empty">
            {p.eateries.length === 0
              ? `${p.city.name}只待一晚，没有整理过本城的餐厅。深夜饿了找楼下便利店（Lawson / 7-11 / FamilyMart），或者问前台要最近的深夜食堂。`
              : '没有符合这组条件的餐厅，少勾几个条件试试。'}
          </li>
        )}
      </ul>
      {lb.el}
    </div>
  )
}

/** Tab 4：口袋 · 随身卡片（打车日文卡、本城已订、交通速查、应急日语、随手记） */
function TabPocket(p: CityFocusProps) {
  const pocket = useMemo(() => cityPocket(p.plan, p.city), [p.plan, p.city])
  const memo = useCityMemo(p.city.id)
  const lb = useLightbox()

  return (
    <div className="f-pane f-pocket">
      <section className="f-pk-sec">
        <h3>打车日文卡<small>点一下全屏放大，直接给司机看</small></h3>
        <div className="f-taxi-grid">
          {pocket.taxiCards.map((c) => (
            <div key={c.id} className="f-taxi-cell">
              <button
                className="f-taxi-btn"
                onClick={() => p.onShowBigJa({ title: `${c.role} · ${c.name}`, ja: c.ja, sub: [c.postal && `〒${c.postal}`, c.addr, c.tel && `TEL ${c.tel}`].filter(Boolean).join(' '), gmap: gmapPlace(c.id) })}
              >
                <small>{c.role}</small>
                <b>{c.name}</b>
                <span lang="ja">{c.ja}</span>
              </button>
              {(c.addr || c.tel) && (
                <div className="f-taxi-jp" lang="ja">
                  {c.postal && <span>〒{c.postal}</span>}
                  {c.addr && <span>{c.addr}</span>}
                </div>
              )}
              {c.tel && <a className="f-taxi-tel" href={telHref(c.tel)}>☎ 打电话</a>}
            </div>
          ))}
        </div>
      </section>

      {pocket.bookings.length > 0 && (
        <section className="f-pk-sec">
          <h3>这里已经订好的</h3>
          <div className="f-pk-list">
            {pocket.bookings.map((x, k) => (
              <div key={k} className="f-pk-item">
                <span className="f-pk-k">D{x.day} · {x.kind}</span>
                <Booking b={x.b} />
              </div>
            ))}
          </div>
        </section>
      )}

      {(pocket.howtos.length > 0 || pocket.transit.tips.length > 0 || pocket.transit.fares.length > 0) && (
        <section className="f-pk-sec">
          <h3>{p.city.name}交通 · 打车速查</h3>
          {pocket.transit.links.length > 0 && (
            <div className="f-live-links">
              {pocket.transit.links.map((l) => (
                <a key={l.url} href={l.url} target="_blank" rel="noreferrer">{l.name} ↗</a>
              ))}
            </div>
          )}
          {/* 市电、巴士怎么坐：和行程里那些交通卡共用同一份 howto，两处不会打架 */}
          {pocket.howtos.map((h) => {
            const hm = stepMedia(h.steps)
            return (
              <details key={h.id} className="f-howto f-pk-howto">
                <summary>{h.title}</summary>
                {h.chips && h.chips.length > 0 && (
                  <div className="f-chips">
                    {h.chips.map((c, k) => <span key={k} className={`f-chip f-chip-${c.tone}`}>{c.text}</span>)}
                  </div>
                )}
                <ol className="f-steps">
                  {h.steps.map((x, i) => (
                    <li key={i}>
                      <GuideStep step={x} media={hm.media} mediaStart={hm.start.get(i) ?? 0}
                        onOpenMedia={(items, start) => lb.open(items, start, (it) => tripById.get(it.trip)?.src.title ?? '')} />
                    </li>
                  ))}
                </ol>
                <SupRefs refs={h.refs} />
                <LinkRefs links={h.links} />
              </details>
            )
          })}
          <ul className="f-pk-ul">
            {pocket.transit.tips.map((t, k) => <li key={k}>{t}</li>)}
          </ul>
          {pocket.transit.fares.length > 0 && (
            <div className="f-fares">
              <b>打车估价</b>
              <ul>{pocket.transit.fares.map((f, k) => <li key={k}>{f}</li>)}</ul>
            </div>
          )}
        </section>
      )}

      <section className="f-pk-sec">
        <h3>应急日语<small>点开全屏给店员、前台看</small></h3>
        <div className="f-phrase-list">
          {SURVIVAL_PHRASES.map((ph) => (
            <button key={ph.title} className="f-phrase-btn" onClick={() => p.onShowBigJa({ title: ph.title, ja: ph.ja, sub: ph.zh })}>
              <b>{ph.title}</b>
              <small>{ph.zh}</small>
            </button>
          ))}
        </div>
      </section>

      {lb.el}
      <section className="f-pk-sec">
        <h3>{p.city.name}随手记<small>只存在这台设备的浏览器里：房号、早餐时间、寄存牌号</small></h3>
        <textarea
          className="f-memo"
          rows={3}
          placeholder="例如：房间 812 · 早餐 6:30 起 · 寄存牌 A-17"
          value={memo.text}
          onChange={(e) => memo.update(e.target.value)}
        />
      </section>
    </div>
  )
}

export default function CityFocusPanel(props: CityFocusProps) {
  if (props.tab === 'go') return <TabGo {...props} />
  if (props.tab === 'swap') return <TabSwap {...props} />
  if (props.tab === 'eat') return <TabEat {...props} />
  return <TabPocket {...props} />
}
