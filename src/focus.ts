import { useCallback, useEffect, useMemo, useState } from 'react'
import { areaById, placeAgg, placeById } from './data'
import { effDay, MEAL_LABEL, mealsOf, routeOf, sortEateries, stopId, stopOf, type RouteSels } from './plan'
import type { AltKind, Place, SgBooking, SgDay, SgEatery, SgHowto, SgMeal, SgPlan, SgRide, SgSlotItem, SgStop, SgTierKey, TransitMode } from './types'

export type FocusTab = 'go' | 'swap' | 'eat' | 'pocket'
export type SceneTag = 'all' | 'indoor' | 'quiet' | 'cafe' | 'sea' | 'shop'

export interface FocusCity {
  id: string
  name: string
  short: string
  /** 归属到这个专注城市的区域 id（例如旭川包含美瑛，小樽包含小樽） */
  areas: string[]
  /** 行程里经过这座城市的天数 */
  days: number[]
  /** 冬季 1 月中下旬当地日落时间 HH:mm */
  sunset: string
  /** 住处地点 id（若有） */
  stay?: string
}

const EXTRA_AREAS: Record<string, string[]> = {
  asahikawa: ['asahikawa', 'biei'],
}

const CITY_SUNSET: Record<string, string> = {
  osaka: '17:15',
  hakodate: '16:34',
  toya: '16:33',
  sapporo: '16:33',
  otaru: '16:37',
  asahikawa: '16:31',
}

/** 从建议路线动态提取出所有停留城市（按行程顺序），每个城市只聚合自己的区域和天数 */
export function focusCities(plan: SgPlan): FocusCity[] {
  const cities: FocusCity[] = []
  const byId = new Map<string, FocusCity>()

  for (const d of plan.days) {
    const stayArea = d.stay ? placeById.get(d.stay)?.area : null
    if (stayArea && !byId.has(stayArea)) {
      const a = areaById.get(stayArea)
      const c: FocusCity = {
        id: stayArea,
        name: a?.name ?? d.short,
        short: a?.short ?? d.short.slice(0, 1),
        areas: EXTRA_AREAS[stayArea] ?? [stayArea],
        days: [],
        sunset: CITY_SUNSET[stayArea] ?? '16:35',
        stay: d.stay,
      }
      cities.push(c)
      byId.set(stayArea, c)
    }
  }

  for (const c of cities) {
    const areaSet = new Set(c.areas)
    for (const d of plan.days) {
      const touchesStay = d.stay && areaSet.has(placeById.get(d.stay)?.area ?? '')
      const touchesStops = d.routes.some((r) =>
        [r.full, r.lazy].some((t) =>
          t?.slots.some((s) => s.stops.some((st) => areaSet.has(placeById.get(stopId(st))?.area ?? ''))),
        ),
      )
      if (touchesStay || touchesStops) c.days.push(d.day)
    }
  }
  return cities
}

/** 按今天日期自动选出最合适的默认专注城市（非行程日期默认函馆） */
export function defaultFocusCity(plan: SgPlan, cities: FocusCity[]): string {
  const now = new Date()
  const ymd = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const hit = plan.days.find((d) => d.date === ymd)
  if (hit?.stay) {
    const a = placeById.get(hit.stay)?.area
    if (a && cities.some((c) => c.id === a)) return a
  }
  return cities.find((c) => c.id === 'hakodate')?.id ?? cities[0]?.id ?? 'hakodate'
}

/** 判断某天在这个城市是「下午」「全天」「上午」 */
export function cityDayTag(d: SgDay, city: FocusCity): string {
  const md = d.date ? `${Number(d.date.slice(5, 7))}/${Number(d.date.slice(8, 10))}` : `D${d.day}`
  const idx = city.days.indexOf(d.day)
  if (city.days.length === 1) return md
  if (idx === 0 && d.move) {
    // 从别的城市过来：按到了以后第一段在本城的行程开始时间说「上午 / 下午 / 晚上」，
    // 21:00 才落地关西的不能笼统写成「下午」
    const areaSet = new Set(city.areas)
    let first: number | null = null
    for (const r of d.routes) {
      for (const t of [r.full, r.lazy]) {
        for (const sl of t?.slots ?? []) {
          const inside = sl.stops.some((s) => areaSet.has(placeById.get(stopId(s))?.area ?? ''))
          if (!inside) continue
          const m = startMin(sl.time)
          if (m != null && (first == null || m < first)) first = m
        }
      }
    }
    if (first != null) {
      if (first >= 18 * 60) return `${md} 晚上`
      if (first >= 12 * 60) return `${md} 下午`
      return `${md} 上午`
    }
    return `${md} 下午`
  }
  if (idx === city.days.length - 1 && !d.stay) return `${md} 上午`
  if (idx === city.days.length - 1 && d.stay && !city.areas.includes(placeById.get(d.stay)?.area ?? '')) return `${md} 上午`
  return `${md} 全天`
}

// —— 距离计算（纯前端 GPS 定位用） ——

export function distMeters(a: [number, number], b: [number, number]): number {
  const R = 6371000
  const dLat = ((b[1] - a[1]) * Math.PI) / 180
  const dLon = ((b[0] - a[0]) * Math.PI) / 180
  const lat1 = (a[1] * Math.PI) / 180
  const lat2 = (b[1] * Math.PI) / 180
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** 按直线距离估算步行分钟：路不是直的，多算四分之一；坡道（元町）再多算一截，雪地按每分钟 70 米 */
export const walkMin = (m: number, slope = false) => Math.max(1, Math.round((m * (slope ? 1.6 : 1.25)) / 70))
/** 按直线距离估算打车分钟：市区平均 23km/h，再加上叫车、上下车 */
export const taxiMin = (m: number) => Math.round((m * 1.4) / 380) + 3
export const fmtKm = (m: number) => (m < 950 ? `${Math.round(m / 10) * 10}m` : `${(m / 1000).toFixed(1)}km`)

export function fmtDist(m: number, slope = false): string {
  if (m < 2500) return `${fmtKm(m)} · 步${walkMin(m, slope)}分`
  return fmtKm(m)
}

// —— 实时/模拟时间与日落倒计时 ——

export interface ClockTime {
  /** YYYY-MM-DD */
  date: string
  /** 0-6 (周日-周六) */
  weekday: number
  /** 分钟数 0-1439 */
  minutes: number
  /** HH:mm */
  hhmm: string
  simulated: boolean
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六']

/** 行程里的时刻都是日本时间：手机没切时区、人在国内时也要按 JST 算，否则日落和营业状态会差一小时 */
const JST_OFFSET = 9 * 60

/** 现在这一刻在东京是几点几分：日期、星期、分钟都按 JST，和手机所在时区无关 */
function nowInTokyo(): { date: string; weekday: number; minutes: number } {
  const now = new Date()
  const utcMs = now.getTime() + now.getTimezoneOffset() * 60_000
  const jst = new Date(utcMs + JST_OFFSET * 60_000)
  const y = jst.getFullYear(), m = jst.getMonth() + 1, day = jst.getDate()
  return {
    date: `${y}-${String(m).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
    weekday: jst.getDay(),
    minutes: jst.getHours() * 60 + jst.getMinutes(),
  }
}

export function parseClock(simIso: string | null, fallbackDate?: string): ClockTime {
  if (simIso) {
    const [dPart, tPart] = simIso.split('T')
    const [hh, mm] = (tPart ?? '14:00').split(':').map(Number)
    const dt = new Date(`${dPart}T00:00:00Z`)
    const minutes = (hh || 0) * 60 + (mm || 0)
    return {
      date: dPart,
      weekday: dt.getUTCDay(),
      minutes,
      hhmm: `${String(hh || 0).padStart(2, '0')}:${String(mm || 0).padStart(2, '0')}`,
      simulated: true,
    }
  }
  const tokyo = nowInTokyo()
  // 彩排某一天时，按那天的日期和星期显示，时刻仍用此刻在东京的钟点
  const date = fallbackDate ?? tokyo.date
  const weekday = fallbackDate ? new Date(`${fallbackDate}T00:00:00Z`).getUTCDay() : tokyo.weekday
  return {
    date,
    weekday,
    minutes: tokyo.minutes,
    hhmm: `${String(Math.floor(tokyo.minutes / 60)).padStart(2, '0')}:${String(tokyo.minutes % 60).padStart(2, '0')}`,
    simulated: false,
  }
}

export function sunsetInfo(city: FocusCity, clock: ClockTime): { tone: 'day' | 'golden' | 'blue' | 'night'; text: string } {
  const [sh, sm] = city.sunset.split(':').map(Number)
  const sunsetMin = sh * 60 + sm
  const diff = sunsetMin - clock.minutes
  if (diff > 180) return { tone: 'day', text: `${city.name}日落 ${city.sunset}` }
  if (diff > 90) return { tone: 'day', text: `日落 ${city.sunset} · 还有 ${Math.floor(diff / 60)} 小时 ${diff % 60} 分` }
  if (diff > 0) return { tone: 'golden', text: `日落 ${city.sunset} · 只剩 ${diff} 分钟` }
  if (diff >= -35) return { tone: 'blue', text: `蓝调时刻 · 拍夜景和点灯正好` }
  return { tone: 'night', text: `已天黑 · 日落 ${city.sunset}` }
}

// —— 餐厅实时营业状态判断 ——

export type OpenState = 'open' | 'closing' | 'closed-today' | 'closed-now' | 'unknown'

export function eateryOpenStatus(e: SgEatery, clock: ClockTime): { state: OpenState; label: string } {
  const wd = `周${WEEK[clock.weekday]}`
  if (e.closed.includes(wd)) {
    const maybe = /可能|不一|常/.test(e.closed)
    return { state: 'closed-today', label: maybe ? `${wd}常休` : `${wd}定休` }
  }
  const ranges: [number, number][] = []
  const re = /(\d{1,2}):(\d{2})\s*[–—\-~]\s*(\d{1,2}):(\d{2})/g
  let m: RegExpExecArray | null
  while ((m = re.exec(e.hours)) !== null) {
    const start = Number(m[1]) * 60 + Number(m[2])
    let end = Number(m[3]) * 60 + Number(m[4])
    if (end <= start) end += 24 * 60
    ranges.push([start, end])
  }
  if (!ranges.length) {
    if (e.closed.includes('不定休')) return { state: 'unknown', label: '不定休' }
    return { state: 'unknown', label: '营业看详情' }
  }
  const cur = clock.minutes
  for (const [s, end] of ranges) {
    if (cur >= s && cur < end) {
      const left = end - cur
      if (left <= 40) return { state: 'closing', label: `将截单（余 ${left} 分）` }
      return { state: 'open', label: '营业中' }
    }
  }
  const next = ranges.find(([s]) => s > cur)
  if (next) {
    const hh = Math.floor(next[0] / 60), mm = next[0] % 60
    return { state: 'closed-now', label: `${hh}:${String(mm).padStart(2, '0')} 开门` }
  }
  return { state: 'closed-now', label: '今日已打烊' }
}

export function eateryMetaFlags(e: SgEatery) {
  const blob = [e.check, e.note ?? '', ...e.cons].join(' ')
  const cashOnly = /只收现金|不能刷卡/.test(blob)
  const online = e.book.some((b) => b === 'tablecheck' || b === 'tabelog' || b === 'omakase' || b === 'web')
  const walkIn = e.book.length === 1 && e.book[0] === 'none'
  const telOnly = !online && e.book.includes('tel')
  return { cashOnly, online, walkIn, telOnly }
}

// —— 城市专属行程（严格剔除非本城景点，序号从 1 开始，支持现场跳过替换） ——

export interface FocusStopItem {
  key: string
  /** 原始 id（替换前） */
  origId: string
  /** 当前生效 id（若现场一键替换过，则为 instead id） */
  id: string
  place: Place
  slotIndex: number
  slot: SgSlotItem
  stop: SgStop | null
  seq: number
  swapped: boolean
  visited: boolean
  skipped: boolean
}

export function cityDayItinerary(
  d: SgDay,
  city: FocusCity,
  picked: Set<string>,
  sel: RouteSels,
  visited: Set<string>,
  skipped: Set<string>,
  swaps: Record<string, string>,
): {
  eff: ReturnType<typeof effDay>
  items: FocusStopItem[]
  rides: { ride: SgRide; k: number }[]
  hasCrossStart: boolean
  hasCrossEnd: boolean
} {
  const eff = effDay(d, picked, sel)
  const areaSet = new Set(city.areas)
  const items: FocusStopItem[] = []
  const seenSeq = new Set<string>()
  const usedKeys = new Set<string>()
  let seq = 0
  let hasCrossStart = false
  let hasCrossEnd = false

  eff.slots.forEach((es, idx) => {
    const rawStops = es.alt ? es.alt.stops : es.slot.stops
    for (const ref of rawStops) {
      const origId = stopId(ref)
      const origPlace = placeById.get(origId)
      if (!origPlace) continue
      if (!areaSet.has(origPlace.area)) {
        if (items.length === 0) hasCrossStart = true
        else hasCrossEnd = true
        continue
      }
      // 酒店也留在顺序里（时间线上画成住处，不占序号），这样前后交通才算得对
      // 同一时段里经过同一个地方两次（美瑛站 → 青池 → 美瑛站），第二次的 key 加上序号
      let key = `${d.day}:${idx}:${origId}`
      for (let n = 2; usedKeys.has(key); n++) key = `${d.day}:${idx}:${origId}#${n}`
      usedKeys.add(key)
      const swappedId = swaps[key]
      const activeId = swappedId && placeById.has(swappedId) ? swappedId : origId
      const activePlace = placeById.get(activeId)!
      const isSkipped = !swappedId && skipped.has(key)
      const isVisited = visited.has(key)
      let mySeq = 0
      if (!isSkipped && !activePlace.offmap && activePlace.kind !== 'stay' && !seenSeq.has(activeId)) {
        seenSeq.add(activeId)
        seq++
        mySeq = seq
      }
      items.push({
        key,
        origId,
        id: activeId,
        place: activePlace,
        slotIndex: idx,
        slot: es.slot,
        stop: stopOf(ref),
        seq: mySeq,
        swapped: !!swappedId,
        visited: isVisited,
        skipped: isSkipped,
      })
    }
  })

  // 只留起点或终点在本城内的市内交通
  const rides = (eff.tier.rides ?? [])
    .map((ride, k) => ({ ride, k }))
    .filter(({ ride }) => {
      const fa = placeById.get(ride.from)?.area ?? ''
      const ta = placeById.get(ride.to)?.area ?? ''
      return areaSet.has(fa) && areaSet.has(ta)
    })

  return { eff, items, rides, hasCrossStart, hasCrossEnd }
}

// —— 城市专注的时间线：地点、饭、住处按时间排好，相邻两站之间的交通现算 ——

/** 「14:05–14:50」「8:30」取开头的时刻，换成分钟 */
export function startMin(s?: string): number | null {
  const m = s?.match(/(\d{1,2}):(\d{2})/)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}

/** 现场的进度：去过 / 跳过 / 换成别的地点 / 每顿饭选了哪家（'-' 是这顿不吃了） */
export interface FocusProg {
  visited: Set<string>
  skipped: Set<string>
  swaps: Record<string, string>
  meals: Record<string, string>
}

export const mealKey = (day: number, idx: number) => `${day}:m${idx}`

interface TlBase {
  key: string
  /** 现在生效的地点（这顿饭跳过时是原来那家） */
  place: Place | null
  slotIndex: number
  skipped: boolean
  visited: boolean
  /** 时间线上显示的时刻 */
  time?: string
}
export interface TlStop extends TlBase { kind: 'stop'; item: FocusStopItem }
export interface TlMeal extends TlBase {
  kind: 'meal'
  meal: SgMeal
  /** 这顿在 d.meals 里的序号，存选择用 */
  idx: number
  label: string
  /** 候选，已订 → 首选 → 候选 */
  options: SgEatery[]
  /** 现在选的那家；从「觅食」放进来的店可能不在候选里 */
  chosen: SgEatery | null
  /** 默认的那家（候选第一家） */
  dflt: SgEatery | null
  /** 换过店 */
  changed: boolean
  /** 这顿饭本来就是行程里的一站（例如五棱郭的回转寿司），合并成一张卡 */
  stop: FocusStopItem | null
}
export interface TlStay extends TlBase { kind: 'stay'; role: 'start' | 'end' }
export type TlNode = TlStop | TlMeal | TlStay

/** 相邻两站之间怎么走：路线里写好的交通，或者按距离现算（步行 / 打车） */
export interface TlLeg {
  key: string
  from: TlNode
  to: TlNode
  fromPlace: Place
  toPlace: Place
  /** 路线里写好的那一段 */
  ride: SgRide | null
  mode: TransitMode | 'walk'
  /** 按直线距离估算的 */
  est: boolean
  meters: number
  /** 两端有一头在坡道上：估算的步行时间要放宽 */
  slope?: boolean
  /** 「约 20 分钟」「8:30 → 9:05」 */
  dur: string
  /** 为什么和原计划不一样：「跳过了 xx」「换成了 xx」 */
  why: string | null
}

export interface CityTimeline {
  eff: ReturnType<typeof effDay>
  nodes: TlNode[]
  /** 通往某个节点的那段交通，key 是节点的 key */
  legTo: Map<string, TlLeg>
  legs: TlLeg[]
  meals: TlMeal[]
  hasCrossStart: boolean
  hasCrossEnd: boolean
  /** 到这座城市的那段跨城交通（航班、北斗号），写在路线里的才有 */
  crossIn: SgRide[]
  /** 离开这座城市的那段，连同落地后接着坐的那一段（机场巴士、站前巴士） */
  crossOut: SgRide[]
}

/** 全部建议路线里出现过的餐厅，从「觅食」放进某顿饭时用 */
let eateryIndex: Map<string, SgEatery> | null = null
export function eateryByPlace(plan: SgPlan, place: string): SgEatery | null {
  if (!eateryIndex) {
    eateryIndex = new Map()
    for (const d of plan.days) for (const m of d.meals ?? []) for (const e of m.options) if (!eateryIndex.has(e.place)) eateryIndex.set(e.place, e)
  }
  return eateryIndex.get(place) ?? null
}

/** 这天实际生效的分支种类（选了哪些备选 + 暴雪应急） */
function activeAltKinds(eff: ReturnType<typeof effDay>, blizzard: boolean): Set<AltKind> {
  const s = new Set<AltKind>()
  if (blizzard) s.add('snow')
  if (eff.dayAlt) s.add(eff.dayAlt.kind)
  for (const sl of eff.slots) if (sl.alt) s.add(sl.alt.kind)
  return s
}

const isArea = (p: Place) => p.kind === 'town' || /湖$/.test(p.name)
const WALK_MAX = 1400
const SAME_SPOT = 120
const RIDE_SLACK = 700

function legBetween(a: TlNode, b: TlNode, allRides: SgRide[], used: Set<SgRide>, between: TlNode[]): TlLeg | null {
  const pa = a.place, pb = b.place
  if (!pa || !pb || pa.offmap || pb.offmap) return null
  const rides = allRides.filter((r) => !used.has(r))
  const meters = distMeters(pa.at, pb.at)
  let ride = rides.find((r) => r.from === pa.id && r.to === pb.id) ?? null
  // 一头是湖、温泉街这种一大片的地方：另一头对得上、这一头也在附近就算
  ride ??= rides.find((r) => {
    const f = placeById.get(r.from), t = placeById.get(r.to)
    if (!f || !t) return false
    return (isArea(pa) && r.to === pb.id && distMeters(f.at, pa.at) < 6000) || (isArea(pb) && r.from === pa.id && distMeters(t.at, pb.at) < 6000)
  }) ?? null
  if (!ride) {
    ride = rides.find((r) => {
      const f = placeById.get(r.from), t = placeById.get(r.to)
      return !!f && !!t && distMeters(f.at, pa.at) < RIDE_SLACK && distMeters(t.at, pb.at) < RIDE_SLACK
    }) ?? null
    // 终点对得上、起点在一公里内（例如从山顶餐厅下来再坐市电回酒店）
    ride ??= rides.find((r) => {
      const f = placeById.get(r.from)
      return r.to === pb.id && !!f && distMeters(f.at, pa.at) < 1200
    }) ?? null
    // 写好的交通比走过去还近，说明只是附近，不是这一段
    if (ride && meters < 500) ride = null
  }
  // 写好的交通明显比这一段长很多（美瑛站 ↔ 美瑛小镇配上了去美马牛的 JR），不算
  if (ride && !(ride.from === pa.id && ride.to === pb.id)) {
    const f = placeById.get(ride.from)!, t = placeById.get(ride.to)!
    if (distMeters(f.at, t.at) > meters * 3 + 1500) ride = null
  }
  if (!ride && meters < SAME_SPOT) return null
  // 湖、温泉街这类一大片的地方，坐标只是个中心点：没写交通就不瞎估
  if (!ride && (isArea(pa) || isArea(pb))) return null
  if (ride) used.add(ride)

  const skippedNames = between.filter((n) => n.skipped && n.place).map((n) => (n.kind === 'meal' ? n.label : n.place!.name))
  const swappedNames = [a, b]
    .filter((n) => (n.kind === 'stop' && n.item.swapped) || (n.kind === 'meal' && n.changed && !n.skipped))
    .map((n) => n.place!.name)
  const why = skippedNames.length ? `跳过了${skippedNames.join('、')}` : swappedNames.length ? `换成了${swappedNames.join('、')}` : null
  const slope = !!(pa.slope || pb.slope)

  let mode: TlLeg['mode']
  let dur: string
  if (ride) { mode = ride.mode; dur = ride.time ?? '' }
  else if (meters <= WALK_MAX) { mode = 'walk'; dur = `约 ${walkMin(meters, slope)} 分钟` }
  else { mode = 'taxi'; dur = `约 ${taxiMin(meters)} 分钟` }
  return {
    key: `leg:${pa.id}>${pb.id}:${mode}`,
    from: a, to: b, fromPlace: pa, toPlace: pb, ride, mode, est: !ride, meters, slope, dur, why,
  }
}

export function cityDayTimeline(
  plan: SgPlan,
  d: SgDay,
  city: FocusCity,
  picked: Set<string>,
  sel: RouteSels,
  prog: FocusProg,
  blizzard: boolean,
): CityTimeline {
  const it = cityDayItinerary(d, city, picked, sel, prog.visited, prog.skipped, prog.swaps)
  const eff = it.eff
  const areaSet = new Set(city.areas)
  const inCity = (id?: string) => !!id && areaSet.has(placeById.get(id)?.area ?? '')

  // 1. 地点
  let nodes: TlNode[] = it.items.map((item) => ({
    kind: 'stop', key: item.key, item, place: item.place, slotIndex: item.slotIndex,
    skipped: item.skipped, visited: item.visited, time: item.stop?.at,
  }))

  // 2. 饭：按当前路线和档，备选专属的那顿只在对应分支生效时出现
  const alts = activeAltKinds(eff, blizzard)
  const meals: TlMeal[] = []
  ;(d.meals ?? []).forEach((m, idx) => {
    if (!mealsOf(d, eff.route.id, eff.tierKey).includes(m)) return
    if (m.altOnly && !alts.has(m.altOnly)) return
    if (!m.options.some((e) => inCity(e.place))) return
    const options = sortEateries(m.options)
    const dflt = options[0] ?? null
    const key = mealKey(d.day, idx)
    const pick = prog.meals[key]
    const skipped = pick === '-'
    const chosen = !pick || skipped ? dflt : options.find((e) => e.place === pick) ?? eateryByPlace(plan, pick) ?? dflt
    meals.push({
      kind: 'meal', key, meal: m, idx, label: m.label ?? MEAL_LABEL[m.meal], options, chosen, dflt,
      changed: !!chosen && !!dflt && chosen.place !== dflt.place,
      stop: null, place: chosen ? placeById.get(chosen.place) ?? null : null,
      slotIndex: 0, skipped, visited: prog.visited.has(key), time: m.time,
    })
  })

  // 3. 默认那家本来就是行程里的一站：合并成一张饭卡，位置和时刻沿用那一站
  for (const ml of meals) {
    const at = nodes.findIndex((n) => n.kind === 'stop' && n.item.origId === ml.dflt?.place)
    if (at < 0) continue
    const st = nodes[at] as TlStop
    ml.stop = st.item
    ml.slotIndex = st.slotIndex
    ml.time = st.item.stop?.at ?? ml.time
    nodes[at] = ml
  }

  // 4. 其余的饭按时间插进去；写不出时刻的（「发车前 15 分钟」）放在离店最近的一站后面
  const sortKey: number[] = []
  const keyOf = (list: TlNode[]) => {
    sortKey.length = 0
    let last = -1
    for (const n of list) {
      const t = startMin(n.kind === 'meal' ? n.time : n.kind === 'stop' ? n.item.stop?.at : undefined) ?? startMin(eff.slots[n.slotIndex]?.slot.time) ?? last
      last = Math.max(last, t)
      sortKey.push(last)
    }
  }
  for (const ml of meals) {
    if (ml.stop) continue
    keyOf(nodes)
    const t = startMin(ml.meal.time)
    let pos: number
    if (t != null) {
      pos = sortKey.findIndex((k) => k > t)
      if (pos < 0) pos = nodes.length
    } else {
      const pt = ml.place && !ml.place.offmap ? ml.place.at : null
      let best = -1, bd = Infinity
      nodes.forEach((n, i) => {
        if (!pt || !n.place || n.place.offmap) return
        const dd = distMeters(pt, n.place.at)
        if (dd < bd) { bd = dd; best = i }
      })
      pos = best + 1
    }
    // 排到最后时，饭在回酒店之前
    if (pos === nodes.length && pos > 0 && nodes[pos - 1].place?.kind === 'stay') pos--
    ml.slotIndex = nodes[pos - 1]?.slotIndex ?? nodes[pos]?.slotIndex ?? 0
    nodes.splice(pos, 0, ml)
  }

  // 5. 从前一晚的住处出发、回今晚的住处
  const prevStay = plan.days.find((x) => x.day === d.day - 1)?.stay
  const first = nodes.find((n) => n.place)
  if (!it.hasCrossStart && prevStay && inCity(prevStay) && first && first.place?.id !== prevStay) {
    nodes.unshift({ kind: 'stay', role: 'start', key: `${d.day}:stay0`, place: placeById.get(prevStay)!, slotIndex: first.slotIndex, skipped: false, visited: false })
  }
  const lastNode = [...nodes].reverse().find((n) => n.place && !n.skipped)
  if (!it.hasCrossEnd && d.stay && inCity(d.stay) && lastNode && lastNode.place?.id !== d.stay) {
    nodes.push({ kind: 'stay', role: 'end', key: `${d.day}:stay1`, place: placeById.get(d.stay)!, slotIndex: lastNode.slotIndex, skipped: false, visited: false })
  }
  // 同一个地方连着出现两次（上一个时段的终点就是下一个时段的起点），只留一次
  nodes = nodes.filter((n, i) => {
    if (n.kind !== 'stop' || n.skipped) return true
    const prevLive = nodes.slice(0, i).reverse().find((x) => !x.skipped && x.place)
    return !(prevLive && prevLive.kind === 'stop' && prevLive.place?.id === n.place?.id)
  })
  // 合并、插入以后重新编号：只给生效的地点编号，饭和住处有自己的记号
  let seq = 0
  const seen = new Map<string, number>()
  for (const n of nodes) {
    if (n.kind !== 'stop') continue
    const pl = n.item.place
    if (n.skipped || pl.offmap || pl.kind === 'stay') { n.item = { ...n.item, seq: 0 }; continue }
    const s = seen.get(pl.id) ?? ++seq
    seen.set(pl.id, s)
    n.item = { ...n.item, seq: s }
  }

  // 6. 相邻两个生效的站之间的交通
  const rides = it.rides.map((x) => x.ride)
  const legs: TlLeg[] = []
  const legTo = new Map<string, TlLeg>()
  const used = new Set<SgRide>()
  let prev: TlNode | null = null
  let between: TlNode[] = []
  for (const n of nodes) {
    if (n.skipped || !n.place || n.place.offmap) { between.push(n); continue }
    if (prev) {
      const leg = legBetween(prev, n, rides, used, between)
      if (leg) { legs.push(leg); legTo.set(n.key, leg) }
    }
    prev = n
    between = []
  }

  // 7. 跨城那段：从城外进来的第一段；离开时从城里出去的那段，落在机场或车站的话连同接着坐的那段
  const tierRides = eff.tier.rides ?? []
  const crossIn: SgRide[] = []
  const crossOut: SgRide[] = []
  if (it.hasCrossStart) {
    const r = tierRides.find((x) => !inCity(x.from) && inCity(x.to))
    if (r) crossIn.push(r)
  }
  if (it.hasCrossEnd) {
    const i = tierRides.findIndex((x) => inCity(x.from) && !inCity(x.to))
    if (i >= 0) {
      const r = tierRides[i]
      crossOut.push(r)
      const next = tierRides[i + 1]
      const k = placeById.get(r.to)?.kind
      if (next && next.from === r.to && (k === 'airport' || k === 'station')) crossOut.push(next)
    }
  }

  return { eff, nodes, legTo, legs, meals, hasCrossStart: it.hasCrossStart, hasCrossEnd: it.hasCrossEnd, crossIn, crossOut }
}

/** 这座城市里某种交通的通用乘车方法 */
export function cityHowto(plan: SgPlan, city: FocusCity, mode: TransitMode | 'walk'): SgHowto | null {
  if (mode === 'walk') return null
  return (plan.howtos ?? []).find((h) => h.mode === mode && city.areas.includes(h.area)) ?? null
}

/**
 * 这一天的几套路线（不懒 / 懒两档）在这座城市里到底有没有区别。
 * 大阪 D2 上午只有一套走法，差的是下午函馆那两段：在关西看这个切换器只会让人以为大阪也有两套。
 */
export function cityRouteVariants(
  d: SgDay,
  city: FocusCity,
  cur: { route: string; tier: SgTierKey },
): { pickRoute: boolean; pickTier: boolean } {
  const areaSet = new Set(city.areas)
  // 某一套路线、某一档里，属于这座城市的地点和顺序；只比较看得见的部分
  const signature = (routeId: string, tierKey: SgTierKey) => {
    const r = d.routes.find((x) => x.id === routeId)
    const t = tierKey === 'lazy' ? r?.lazy ?? r?.full : r?.full
    if (!t) return ''
    const ids: string[] = []
    for (const sl of t.slots) {
      for (const s of sl.stops) {
        const id = stopId(s)
        if (areaSet.has(placeById.get(id)?.area ?? '')) ids.push(id)
      }
    }
    return ids.join('>')
  }
  const lazyOf = (routeId: string) => d.routes.find((x) => x.id === routeId)?.lazy
  if (d.routes.length < 2) return { pickRoute: false, pickTier: !!lazyOf(cur.route) }
  // 各套路线在「不懒」这一档下的本城顺序一样，就是本城没有第二条路可选
  const sigs = new Set(d.routes.map((r) => signature(r.id, 'full')))
  const pickRoute = sigs.size > 1
  // 本城会出现在哪一档上：只有那一档真的改了本城的走法才需要切
  const pickTier = d.routes.some((r) => r.lazy && signature(r.id, 'lazy') !== signature(r.id, 'full'))
  return { pickRoute, pickTier }
}

/** 一家店离今天的路线多近：最近的那一站和距离 */
export function nearestOnRoute(tl: CityTimeline | null, at: [number, number], self?: string): { node: TlNode; meters: number } | null {
  if (!tl) return null
  let best: { node: TlNode; meters: number } | null = null
  for (const n of tl.nodes) {
    if (n.skipped || !n.place || n.place.offmap || n.place.id === self) continue
    const m = distMeters(n.place.at, at)
    if (!best || m < best.meters) best = { node: n, meters: m }
  }
  return best
}

// —— 城市探索池（「换 · 探索」场景分类） ——

export interface ExploreSpot {
  place: Place
  tags: Set<SceneTag>
  visits: number
  good: number
  warn: number
  photo: { trip: string; i: number } | null
  /** 这张图不是给这个地点精标的，只是从提到它的帖子里借来的封面 */
  photoWeak?: boolean
  topNote: string | null
  inTodayRoute: boolean
}

export const SCENE_META: { id: SceneTag; label: string }[] = [
  { id: 'all', label: '全部' },
  { id: 'indoor', label: '躲雪室内' },
  { id: 'quiet', label: '人少平替' },
  { id: 'cafe', label: '咖啡歇脚' },
  { id: 'sea', label: '看海 · 雪景' },
  { id: 'shop', label: '购物 · 甜品' },
]

export function cityExploreSpots(city: FocusCity, todayStopIds: Set<string>): ExploreSpot[] {
  const areaSet = new Set(city.areas)
  const out: ExploreSpot[] = []
  for (const [, agg] of placeAgg) {
    const p = agg.place
    if (p.offmap || !areaSet.has(p.area)) continue
    if (p.kind === 'station' || p.kind === 'airport' || p.kind === 'stay') continue
    const selfText = `${p.name} ${p.blurb ?? ''}`
    const noteText = agg.notes.map((n) => n.text).join(' ')
    const tags = new Set<SceneTag>(['all'])
    if (/咖啡|喫茶|茶房|六花亭|冷菓|布丁|芝士|甜品|cafe|piero/i.test(selfText)) {
      tags.add('cafe')
      tags.add('indoor')
    }
    if (/室内|仓库|无印|商场|水族馆|纪念馆|博物馆|温泉|植物园|AOAO|大丸|塔|公会堂|教堂|摩周丸|朝市|市场|缆车/i.test(selfText)) {
      tags.add('indoor')
    }
    if (/人少|没人|清净|不通车|平替|小众|安静|几乎没人|日和坂|绿之岛|船魂|金堀/i.test(`${selfText} ${noteText}`)) {
      tags.add('quiet')
    }
    if (p.themes.includes('海') || p.themes.includes('湖') || p.themes.includes('雪景') || /海岸|海景|沙滩|港口/i.test(selfText)) {
      tags.add('sea')
    }
    if (p.themes.includes('购物') || /无印|药妆|古着|唱片|伴手礼|市场|六花亭|仓库/i.test(selfText)) {
      tags.add('shop')
    }
    // 普通餐厅归入「吃」Tab，探索页只保留景点 + 咖啡/甜品/朝市等可逛地点
    if (p.kind === 'food' && !tags.has('cafe') && !tags.has('shop') && !/朝市|市场/.test(p.name)) continue

    const goodNote = agg.notes.find((n) => n.tone === 'good') ?? agg.notes[0]
    // 没有精标到这个地点的图时，退一步用提到它的那篇帖子的封面（第 1 张），
    // 卡片上弱标一句「来自相关帖封面」，总比一个两字方块强
    const own = agg.photos[0]
    const cover = !own && agg.visits.length > 0 ? { trip: agg.visits[0].trip, i: 1 } : null
    out.push({
      place: p,
      tags,
      visits: agg.visits.length,
      good: agg.notes.filter((n) => n.tone === 'good').length,
      warn: agg.notes.filter((n) => n.tone === 'warn').length,
      photo: own ? { trip: own.trip, i: own.img } : cover,
      photoWeak: !own && !!cover,
      topNote: goodNote?.text ?? p.blurb ?? null,
      inTodayRoute: todayStopIds.has(p.id),
    })
  }
  out.sort((a, b) => Number(b.photo != null) - Number(a.photo != null) || b.visits - a.visits || b.good - a.good)
  return out
}

// —— 城市全部候选餐厅（「吃 · 觅食」雷达） ——

export interface CityEateryRow {
  eatery: SgEatery
  place: Place
  mealKind: SgMeal['meal']
  mealLabel: string
  near?: string
  day: number
  altOnly?: SgMeal['altOnly']
  forTodayRoute: boolean
  photo: { trip: string; i: number } | null
}

export function cityEateries(plan: SgPlan, city: FocusCity, activeDay: number, sel: RouteSels): CityEateryRow[] {
  const areaSet = new Set(city.areas)
  const out: CityEateryRow[] = []
  const seen = new Set<string>()

  const activeD = plan.days.find((x) => x.day === activeDay)
  const activeRouteIds = new Set<string>()
  if (activeD) {
    const { route, tierKey } = routeOf(activeD, sel)
    for (const m of mealsOf(activeD, route.id, tierKey)) {
      for (const e of m.options) activeRouteIds.add(`${m.meal}:${e.place}`)
    }
  }

  // 先扫描当前天，再扫描本城其他天（确保当日顺路和状态优先）
  const orderedDays = [
    ...city.days.filter((x) => x === activeDay),
    ...city.days.filter((x) => x !== activeDay),
  ]

  for (const dn of orderedDays) {
    const d = plan.days.find((x) => x.day === dn)
    if (!d) continue
    for (const m of d.meals ?? []) {
      for (const e of m.options) {
        const pl = placeById.get(e.place)
        if (!pl || !areaSet.has(pl.area)) continue
        const dedupKey = `${m.meal}:${e.place}`
        if (seen.has(dedupKey)) continue
        seen.add(dedupKey)
        const agg = placeAgg.get(e.place)
        out.push({
          eatery: e,
          place: pl,
          mealKind: m.meal,
          mealLabel: m.label ?? MEAL_LABEL[m.meal],
          near: m.near,
          day: dn,
          altOnly: m.altOnly,
          forTodayRoute: dn === activeDay && activeRouteIds.has(dedupKey),
          photo: agg?.photos[0] ? { trip: agg.photos[0].trip, i: agg.photos[0].img } : null,
        })
      }
    }
  }

  const rank = { booked: 0, pick: 1, option: 2 }
  out.sort(
    (a, b) =>
      Number(b.forTodayRoute) - Number(a.forTodayRoute) ||
      Number(!!a.altOnly) - Number(!!b.altOnly) ||
      rank[a.eatery.status] - rank[b.eatery.status],
  )
  return out
}

// —— 城市口袋卡（「袋」：出租车日文大字卡、已订、交通速查、应急日语） ——

export interface TaxiCardItem {
  id: string
  name: string
  ja: string
  role: string
  /** 日文地址：给司机看、填宅急便运单 */
  addr?: string
  postal?: string
  tel?: string
}

export interface PhraseCard {
  title: string
  zh: string
  ja: string
}

export const SURVIVAL_PHRASES: PhraseCard[] = [
  {
    title: '餐厅候位（2 位）',
    zh: '请问 2 位现在有位置吗？需要等多久？',
    ja: 'すみません、2名です。今、席は空いていますか？\nどのくらい待ちますか？',
  },
  {
    title: '询问刷卡 / 现金',
    zh: '请问这里可以刷信用卡吗？',
    ja: 'クレジットカードは使えますか？',
  },
  {
    title: '酒店提前寄存行李',
    zh: '我今天入住，请问可以先寄存行李吗？',
    ja: '本日宿泊予定の者です。\nチェックインまで荷物を預けてもよろしいですか？',
  },
  {
    title: '请前台代寄黑猫宅急便',
    zh: '我想把大箱子寄到下一家酒店，请问前台可以办理宅急便吗？',
    ja: '次のホテルまでスーツケースを宅急便（元払い）で送りたいのですが、\nフロントでお願いできますでしょうか？',
  },
  {
    title: '请酒店前台代打电话订餐厅',
    zh: '不好意思，我不会说日语，可以麻烦帮我打电话预约这家餐厅吗？',
    ja: 'すみません、日本語があまり話せないのですが、\nこちらのレストランの予約を電話でお願いできますでしょうか？',
  },
  {
    title: '巴士到站提醒',
    zh: '麻烦到 HERBIS 大阪（或 JAL 北航站楼）时叫我一下。',
    ja: 'すみません、HERBIS大阪に着いたら教えていただけますか。\n（伊丹：北ターミナルに着いたら教えてください。）',
  },
  {
    title: '深夜才到酒店',
    zh: '不好意思，我到得比较晚，现在想办入住。',
    ja: 'すみません、到着が遅くなりました。\nチェックインをお願いします。',
  },
  {
    title: '换 1,000 円零钱',
    zh: '不好意思，能把 1,000 日元换成零钱吗？',
    ja: 'すみません、1,000円札を小銭に両替していただけますか。',
  },
  {
    title: '买单',
    zh: '不好意思，请结账。',
    ja: 'すみません、お会計お願いします。',
  },
  {
    title: '点餐不要冰',
    zh: '不好意思，请不要加冰。',
    ja: 'すみません、氷なしでお願いします。',
  },
]

const CITY_TRANSIT_CHEAT: Record<string, { tips: string[]; fares: string[]; links: { name: string; url: string }[] }> = {
  hakodate: {
    // 市电怎么坐、票价多少由 plan.howtos 统一给（见「口袋」的「怎么坐」），这里不重复写，免得两处对不上
    tips: [
      '机场穿梭巴士：到达口左转 3 号站台，配合航班发车，约 20 分钟到函馆站，700円，可刷信用卡感应；现金不收 2,000円以上大钞。',
      '函馆巴士班次间隔长（错过常等 1 小时），市内优先坐市电或打车（Uber / GO 均可叫车）。',
    ],
    fares: ['站前 ↔ 十字街/红砖：约 10 分 · ~1,500円', '站前 ↔ 五棱郭塔：约 15 分 · ~2,000円', '站前 ↔ 汤之川/植物园：约 20 分 · ~3,000円', '站前 ↔ 函馆机场：约 20 分 · 2,500–3,500円'],
    links: [
      { name: '函馆山缆车实时运行', url: 'https://334.co.jp/mtinfo/' },
      { name: 'JR 北海道运行状况', url: 'https://www3.jrhokkaido.co.jp/webunkou/' },
      { name: '帝产机场巴士时刻', url: 'https://www.hakotaxi.co.jp/shuttlebus/' },
    ],
  },
  toya: {
    tips: [
      '洞爷站 ↔ 洞爷湖温泉：道南巴士约 20–26 分钟，后门上车拿整理券，约 400円；错过一班常等 40 分钟以上。',
      '1/22 去札幌坐乃之风 10:00 接驳车（需最晚提前 3 天官网预约，每人 1,000円）。',
    ],
    fares: ['洞爷站 ↔ 洞爷湖温泉：约 15 分 · 4,000–5,000円'],
    links: [{ name: 'JR 北海道运行状况', url: 'https://www3.jrhokkaido.co.jp/webunkou/' }],
  },
  sapporo: {
    tips: [
      '地铁（南北/东西/东丰线）可刷 Suica/ICOCA；大雪天优先走地下步行空间（札幌站—大通—薄野全程连通）。',
      '札幌站去小樽坐 JR 函馆本线快速 Airport / 普通，约 32–45 分钟，刷交通卡即可。',
    ],
    fares: ['札幌站 ↔ 中岛公园：约 10 分 · ~1,500円'],
    links: [{ name: 'JR 北海道运行状况', url: 'https://www3.jrhokkaido.co.jp/webunkou/' }],
  },
  otaru: {
    tips: [
      '小樽站 ↔ 朝里川温泉宏乐园：中央巴士 ⑬ 路，约 30 分钟；上车拿整理券或刷卡，留意末班车。',
      '天狗山缆车 + 巴士套票现场买，帖子提示备好现金。',
    ],
    fares: ['小樽站 ↔ 宏乐园：约 15–20 分 · ~2,500–3,500円'],
    links: [{ name: 'JR 北海道运行状况', url: 'https://www3.jrhokkaido.co.jp/webunkou/' }],
  },
  asahikawa: {
    tips: [
      '1/26 晴天去旭岳坐 66 路巴士（站前 9 号乘车处）；不晴改去美瑛。',
      '1/27 回程去旭川机场坐 77 路机场联络巴士（站前 9 号乘车处，约 40 分钟）。',
    ],
    fares: ['旭川站 ↔ 旭川机场：约 30 分 · ~5,000–6,000円'],
    links: [
      { name: '旭岳缆车运行状况', url: 'https://asahidake.hokkaido.jp/ja/' },
      { name: 'JR 北海道运行状况', url: 'https://www3.jrhokkaido.co.jp/webunkou/' },
    ],
  },
  osaka: {
    tips: [
      '关西 T1 一楼 5 号站台坐机场巴士到 HERBIS OSAKA（第二站，约 70 分钟，1,800円，末班 23:45）。',
      '次日 8:30 在大阪丸大厦坐巴士去伊丹机场北航站楼（JAL），约 35 分钟，730円；8:55 没上车直接打车。',
    ],
    fares: ['堂岛/梅田 ↔ 伊丹机场：约 30 分 · 7,000–8,000円'],
    links: [{ name: '关西机场→大阪站前时刻表', url: 'https://www.kate.co.jp/tcn/timetable/detail/UM' }],
  },
}

export function cityPocket(plan: SgPlan, city: FocusCity): {
  taxiCards: TaxiCardItem[]
  bookings: { day: number; kind: string; b: SgBooking }[]
  transit: { tips: string[]; fares: string[]; links: { name: string; url: string }[] }
  /** 本城每种交通的通用坐法，直接取 plan.howtos，不再另存一份 */
  howtos: SgHowto[]
} {
  const areaSet = new Set(city.areas)
  const taxiCards: TaxiCardItem[] = []
  const seenCard = new Set<string>()
  const addCard = (id: string, role: string, crossCity = false) => {
    if (seenCard.has(id)) return
    const p = placeById.get(id)
    // 寄箱目的地（函馆 → 小樽宏乐园）本来就在别的城市，不能按本城过滤
    if (!p || (!crossCity && !areaSet.has(p.area))) return
    seenCard.add(id)
    // 正名之外把日文地址、邮编、电话一起给出来：打车报地址、填宅急便单子、0 点后打电话都靠它
    taxiCards.push({ id, name: p.name, ja: p.ja ?? p.name, role, addr: p.addr, postal: p.postal, tel: p.tel })
  }

  if (city.stay) addCard(city.stay, '酒店')
  const bookings: { day: number; kind: string; b: SgBooking }[] = []
  const seenBk = new Set<string>()

  for (const dn of city.days) {
    const d = plan.days.find((x) => x.day === dn)
    if (!d) continue
    // 跨城那段的机票、车票也算「已经订好的」：JD365、JL2123 两段都是订好的
    if (d.move?.booking && !seenBk.has(d.move.booking.what)) {
      const between = d.move.between ?? []
      const touches = between.some((a) => city.areas.includes(a))
      if (touches) {
        seenBk.add(d.move.booking.what)
        bookings.push({ day: dn, kind: '跨城', b: d.move.booking })
      }
    }
    if (d.stay && areaSet.has(placeById.get(d.stay)?.area ?? '') && d.stayBooking && !seenBk.has(d.stayBooking.what)) {
      seenBk.add(d.stayBooking.what)
      bookings.push({ day: dn, kind: '住', b: d.stayBooking })
    }
    for (const r of d.routes) {
      for (const sl of r.full.slots) {
        if (sl.booking && !seenBk.has(sl.booking.what)) {
          const touches = sl.stops.some((s) => areaSet.has(placeById.get(stopId(s))?.area ?? ''))
          if (touches) {
            seenBk.add(sl.booking.what)
            bookings.push({ day: dn, kind: '已订', b: sl.booking })
          }
        }
        for (const s of sl.stops) {
          const id = stopId(s)
          const p = placeById.get(id)
          if (!p) continue
          if (p.kind === 'station' || p.kind === 'airport') addCard(id, '交通枢纽')
          else if (p.kind === 'sight') addCard(id, '景点')
          // 标了「必去」的餐厅（六花亭漁火通店这种要打车去的）也放进口袋，司机要看日文地址
          else if (p.kind === 'food' && stopOf(s)?.need === 'must') addCard(id, '必去餐厅')
        }
      }
    }
    for (const m of d.meals ?? []) {
      for (const e of m.options) {
        if (e.status === 'booked' || e.status === 'pick') addCard(e.place, e.status === 'booked' ? '已订餐厅' : '首选餐厅')
      }
    }
  }

  // 退房寄行李、打车要报的下一家酒店往往在别的城市（函馆 → 小樽宏乐园）：
  // 本城口袋里没有就补一张，收件地址和电话都在上面，填宅急便单子时不用再翻
  const lastDay = city.days[city.days.length - 1]
  const nextStay = lastDay != null ? plan.days.find((x) => x.day === lastDay + 1)?.stay : undefined
  const dest = nextStay ? placeById.get(nextStay) : undefined
  if (dest && !seenCard.has(dest.id)) {
    seenCard.add(dest.id)
    taxiCards.push({ id: dest.id, name: dest.name, ja: dest.ja ?? dest.name, role: '接下来住的', addr: dest.addr, postal: dest.postal, tel: dest.tel })
  }
  // 寄箱任务的目的地（函馆寄去小樽宏乐园）：下一晚住的不是它，但填运单、给司机看地址都要用
  for (const t of plan.todos ?? []) {
    if (!t.dest || t.day == null || !city.days.includes(t.day)) continue
    const dp = placeById.get(t.dest)
    if (!dp) continue
    addCard(dp.id, '箱子寄到', true)
  }

  // 卡片多的时候会截断：酒店、下一家酒店、寄箱目的地、要打车去的餐厅最要紧，排前面，
  // 不然「必去餐厅」排在景点后面会被裁掉
  const CARD_RANK: Record<string, number> = { 酒店: 0, 接下来住的: 1, 箱子寄到: 1, 必去餐厅: 2, 已订餐厅: 3, 首选餐厅: 4, 交通枢纽: 5, 景点: 6 }
  const ranked = taxiCards
    .map((c, i) => ({ c, i }))
    .sort((a, b) => (CARD_RANK[a.c.role] ?? 9) - (CARD_RANK[b.c.role] ?? 9) || a.i - b.i)
    .map((x) => x.c)

  return {
    taxiCards: ranked.slice(0, 16),
    bookings,
    transit: CITY_TRANSIT_CHEAT[city.id] ?? { tips: [], fares: [], links: [] },
    howtos: (plan.howtos ?? []).filter((h) => city.areas.includes(h.area)),
  }
}

// —— 本地状态（现场打勾/跳过替换 + 本城备忘） ——

interface ProgressState {
  visited: string[]
  skipped: string[]
  swaps: Record<string, string>
  /** 每顿饭选了哪家：key 是「天:m序号」，值是地点 id，'-' 是这顿不吃了 */
  meals: Record<string, string>
}

const PROG_KEY = 'hk.focus.prog.v1'

export function useFocusProgress() {
  const [st, setSt] = useState<ProgressState>(() => {
    try {
      const raw = JSON.parse(localStorage.getItem(PROG_KEY) ?? '{}')
      return {
        visited: Array.isArray(raw.visited) ? raw.visited : [],
        skipped: Array.isArray(raw.skipped) ? raw.skipped : [],
        swaps: raw.swaps && typeof raw.swaps === 'object' ? raw.swaps : {},
        meals: raw.meals && typeof raw.meals === 'object' ? raw.meals : {},
      }
    } catch {
      return { visited: [], skipped: [], swaps: {}, meals: {} }
    }
  })

  useEffect(() => {
    try { localStorage.setItem(PROG_KEY, JSON.stringify(st)) } catch { /* ignore */ }
  }, [st])

  const visited = useMemo(() => new Set(st.visited), [st.visited])
  const skipped = useMemo(() => new Set(st.skipped), [st.skipped])

  const toggleVisited = useCallback((key: string) => {
    setSt((cur) => {
      const v = new Set(cur.visited)
      const s = new Set(cur.skipped)
      if (v.has(key)) v.delete(key)
      else { v.add(key); s.delete(key) }
      return { ...cur, visited: [...v], skipped: [...s] }
    })
  }, [])

  const toggleSkipped = useCallback((key: string) => {
    setSt((cur) => {
      const v = new Set(cur.visited)
      const s = new Set(cur.skipped)
      const swaps = { ...cur.swaps }
      if (s.has(key)) s.delete(key)
      else { s.add(key); v.delete(key); delete swaps[key] }
      return { ...cur, visited: [...v], skipped: [...s], swaps }
    })
  }, [])

  const applySwap = useCallback((key: string, newId: string | null) => {
    setSt((cur) => {
      const s = new Set(cur.skipped)
      const swaps = { ...cur.swaps }
      if (newId) { swaps[key] = newId; s.delete(key) }
      else delete swaps[key]
      return { ...cur, skipped: [...s], swaps }
    })
  }, [])

  /** 换一家（place id）、这顿不吃了（'-'）、恢复默认（null） */
  const pickMeal = useCallback((key: string, place: string | null) => {
    setSt((cur) => {
      const meals = { ...cur.meals }
      if (place) meals[key] = place
      else delete meals[key]
      return { ...cur, meals }
    })
  }, [])

  return { visited, skipped, swaps: st.swaps, meals: st.meals, toggleVisited, toggleSkipped, applySwap, pickMeal }
}

export function useCityMemo(cityId: string) {
  const key = `hk.focus.memo.${cityId}`
  const [text, setText] = useState(() => {
    try { return localStorage.getItem(key) ?? '' } catch { return '' }
  })
  useEffect(() => {
    try { setText(localStorage.getItem(key) ?? '') } catch { setText('') }
  }, [key])
  const update = (v: string) => {
    setText(v)
    try { localStorage.setItem(key, v) } catch { /* ignore */ }
  }
  return { text, update }
}
