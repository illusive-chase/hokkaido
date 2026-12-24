import { areaById, placeById, trips } from './data'
import type { AltKind, BookWay, EateryStatus, MealKind, SgAlt, SgDay, SgEatery, SgMeal, SgPlan, SgRide, SgRoute, SgSlot, SgSlotItem, SgStop, SgStopRef, SgTier, SgTierKey, SnowAct, Trip } from './types'
import { atlas } from './vault'

type LngLat = [number, number]

export const plans: SgPlan[] = Object.entries(atlas().plans).map(([id, p]) => ({ ...p, id }))
export const planById = new Map(plans.map((p) => [p.id, p]))

export const SLOT_LABEL: Record<SgSlot, string> = { am: '上午', pm: '下午', eve: '傍晚' }
export const SLOTS: SgSlot[] = ['am', 'pm', 'eve']

/** 分支的图标和名字：图标和文字一起出现，不只靠颜色区分 */
export const ALT_META: Record<AltKind, { icon: string; label: string }> = {
  snow: { icon: '❄', label: '暴雪·停运' },
  cloud: { icon: '☁', label: '阴天' },
  nosnow: { icon: '◌', label: '没有雪' },
  sunny: { icon: '☀', label: '放晴' },
  makeup: { icon: '↺', label: '补上前几天' },
  rest: { icon: '☕', label: '累了就歇' },
}

export const TIER_LABEL: Record<SgTierKey, string> = { full: '不懒 · 赶得上', lazy: '懒 · 赶不上' }
export const MEAL_LABEL: Record<MealKind, string> = { breakfast: '早饭', lunch: '午饭', snack: '傍晚垫一口', dinner: '晚饭' }
export const BOOK_LABEL: Record<BookWay, string> = { tablecheck: 'TableCheck', tabelog: '食べログ', omakase: 'OMAKASE / 一休', web: '官网表单', tel: '电话', none: '不接预约' }
export const EATERY_LABEL: Record<EateryStatus, string> = { option: '候选', pick: '首选', booked: '已订' }
export const SNOW_LABEL: Record<SnowAct, string> = { swap: '换交通', cancel: '这段不去', divert: '改去附近' }

/** 地点可以只写 id，也可以写成带取舍的对象 */
export const stopId = (s: SgStopRef) => (typeof s === 'string' ? s : s.id)
export const stopIds = (list: SgStopRef[]) => list.map(stopId)
export const stopOf = (s: SgStopRef): SgStop | null => (typeof s === 'string' ? null : s)
const skipOf = (list: SgStopRef[]) => new Set(list.filter((s) => typeof s !== 'string' && s.need === 'skip').map(stopId))

// —— 每天选哪套路线、哪一档 ——
// 每天一项，默认第一套、不懒那一档；URL 里只写改过的：rt=3.cafe,5.main.lazy

export interface RouteSel { route: string; tier: SgTierKey }
export type RouteSels = Map<number, RouteSel>

/** 这一天实际走的路线和档：选的路线没有懒档时，用不懒那一档 */
export function routeOf(d: SgDay, sel: RouteSels): { route: SgRoute; tierKey: SgTierKey; tier: SgTier } {
  const s = sel.get(d.day)
  const route = d.routes.find((r) => r.id === s?.route) ?? d.routes[0]
  const tierKey: SgTierKey = s?.tier === 'lazy' && route.lazy ? 'lazy' : 'full'
  return { route, tierKey, tier: tierKey === 'lazy' ? route.lazy! : route.full }
}
export const isDefaultSel = (d: SgDay, s: RouteSel) => s.route === d.routes[0].id && s.tier === 'full'

export function readRouteSels(p: SgPlan, raw: string): RouteSels {
  const out: RouteSels = new Map()
  for (const part of raw.split(',')) {
    const [dn, route, tier] = part.split('.')
    const d = p.days.find((x) => x.day === Number(dn))
    const r = d?.routes.find((x) => x.id === route)
    if (!d || !r) continue
    const s: RouteSel = { route: r.id, tier: tier === 'lazy' && r.lazy ? 'lazy' : 'full' }
    if (!isDefaultSel(d, s)) out.set(d.day, s)
  }
  return out
}
export const writeRouteSels = (sel: RouteSels) =>
  [...sel].sort((a, b) => a[0] - b[0]).map(([d, s]) => `${d}.${s.route}${s.tier === 'lazy' ? '.lazy' : ''}`).join(',')

/** 路线预览在悬停状态里的写法，和备选的 key 区分开：r:天.路线.档 */
export const routePreviewKey = (day: number, route: string, tier: SgTierKey) => `r:${day}.${route}.${tier}`
export function parseRoutePreview(p: SgPlan, key: string | null): { d: SgDay; tier: SgTier; route: SgRoute; tierKey: SgTierKey } | null {
  if (!key?.startsWith('r:')) return null
  const [dn, rid, tk] = key.slice(2).split('.')
  const d = p.days.find((x) => x.day === Number(dn))
  const route = d?.routes.find((r) => r.id === rid)
  if (!d || !route) return null
  const tierKey: SgTierKey = tk === 'lazy' && route.lazy ? 'lazy' : 'full'
  return { d, route, tierKey, tier: tierKey === 'lazy' ? route.lazy! : route.full }
}

/** 这一天要排的饭：按当前路线和档过滤 */
export const mealsOf = (d: SgDay, route: string, tier?: SgTierKey): SgMeal[] =>
  (d.meals ?? []).filter((m) => (!m.routes || m.routes.includes(route)) && (!tier || !m.tiers || m.tiers.includes(tier)))
/** 候选店按 已订 → 首选 → 候选 排 */
const ST_RANK: Record<EateryStatus, number> = { booked: 0, pick: 1, option: 2 }
export const sortEateries = (list: SgEatery[]) => [...list].sort((a, b) => ST_RANK[a.status] - ST_RANK[b.status])

/** 一天里所有路线、所有档的时段（统计出处、找预订用） */
export const allSlots = (d: SgDay) => d.routes.flatMap((r) => [...r.full.slots, ...(r.lazy?.slots ?? [])])

/** 出处写的是帖子 ID 前缀，展开成帖子 */
export function refTrip(prefix: string): Trip | null {
  const hit = trips.filter((t) => t.id.startsWith(prefix))
  return hit.length === 1 ? hit[0] : null
}

/** 分支在 URL 里的写法：天.时段序号.分支序号；整天的分支时段写 d */
export const altKey = (day: number, slot: number | 'd', k: number) => `${day}.${slot}.${k}`

export interface AltRef { key: string; day: SgDay; slot: number | null; alt: SgAlt }

/** 当前路线下所有的备选：时段的备选跟着选中的路线和档走 */
export function altsOf(p: SgPlan, sel: RouteSels): AltRef[] {
  const out: AltRef[] = []
  for (const d of p.days) {
    routeOf(d, sel).tier.slots.forEach((s, i) => (s.alts ?? []).forEach((alt, k) => out.push({ key: altKey(d.day, i, k), day: d, slot: i, alt })))
    ;(d.alts ?? []).forEach((alt, k) => out.push({ key: altKey(d.day, 'd', k), day: d, slot: null, alt }))
  }
  return out
}

// —— 选了哪些备选 ——
// 每个时段最多选一个，整天的备选会换掉这一天所有时段；几天的选择同时生效。
// 选择用一组 key 表示（URL 里 alt=3.2.0,8.1.0），「位置」是 天.时段 或 天.d。

/** key 所在的位置：「3.2」或「3.d」 */
export const altSpot = (key: string) => key.split('.').slice(0, 2).join('.')
export const altDay = (key: string) => Number(key.split('.')[0])

/** 选中一个备选：同一位置的旧选择换掉；选整天的清掉这天各时段的，选时段的清掉这天整天的。传 null 是恢复原计划 */
export function pickAlt(cur: string[], spot: string, key: string | null): string[] {
  const day = spot.split('.')[0]
  const whole = spot.endsWith('.d')
  const next = cur.filter((k) => {
    if (altSpot(k) === spot) return false
    if (key && altDay(k) === Number(day) && (whole || altSpot(k) === `${day}.d`)) return false
    return true
  })
  return key ? [...next, key].sort() : next
}

/** 这一时段实际走的：原计划，或者选中的备选 */
export interface EffSlot {
  i: number
  slot: SgSlotItem
  /** 选中的备选（时段的或整天的）；null 是原计划 */
  alt: SgAlt | null
  altKey: string | null
  /** 这一时段实际经过的地点 */
  stops: string[]
  /** 可以跳过的地点 */
  skip: Set<string>
}
export interface EffDay {
  d: SgDay
  /** 这天选的路线和档 */
  route: SgRoute
  tierKey: SgTierKey
  tier: SgTier
  slots: EffSlot[]
  dayAlt: SgAlt | null
  dayAltKey: string | null
}

export function effDay(d: SgDay, picked: Set<string>, sel: RouteSels): EffDay {
  const { route, tierKey, tier } = routeOf(d, sel)
  const dk = (d.alts ?? []).findIndex((_, k) => picked.has(altKey(d.day, 'd', k)))
  const dayAlt = dk >= 0 ? d.alts![dk] : null
  const slots = tier.slots.map((slot, i): EffSlot => {
    if (dayAlt) return { i, slot, alt: dayAlt, altKey: altKey(d.day, 'd', dk), stops: i === 0 ? stopIds(dayAlt.stops) : [], skip: i === 0 ? skipOf(dayAlt.stops) : new Set() }
    const k = (slot.alts ?? []).findIndex((_, j) => picked.has(altKey(d.day, i, j)))
    if (k < 0) return { i, slot, alt: null, altKey: null, stops: stopIds(slot.stops), skip: skipOf(slot.stops) }
    const alt = slot.alts![k]
    const ids = stopIds(alt.stops)
    return { i, slot, alt, altKey: altKey(d.day, i, k), stops: alt.from ? [alt.from, ...ids] : ids, skip: skipOf(alt.stops) }
  })
  return { d, route, tierKey, tier, slots, dayAlt, dayAltKey: dayAlt ? altKey(d.day, 'd', dk) : null }
}

/** 一个地点在路线上的位置：第几天、哪个时段 */
export interface PlanStop { id: string; day: number; slot: SgSlot | 'stay'; at: LngLat; stay: boolean; alt: boolean }

const at = (id: string) => { const p = placeById.get(id); return p && !p.offmap ? p.at : null }

/** 实际走的路线按顺序经过的地点：每天从前一晚的住处出发，依次经过各时段（选了备选的按备选），最后到当晚的住处 */
export function mainStops(p: SgPlan, picked: Set<string>, sel: RouteSels): PlanStop[] {
  const out: PlanStop[] = []
  const push = (id: string, day: number, slot: PlanStop['slot'], alt: boolean, stay = false) => {
    const pt = at(id)
    if (!pt) return
    if (out.length && out[out.length - 1].id === id) { if (stay) out[out.length - 1].stay = true; return }
    out.push({ id, day, slot, at: pt, stay, alt })
  }
  for (const d of p.days) {
    for (const s of effDay(d, picked, sel).slots) for (const id of s.stops) push(id, d.day, s.slot.slot, !!s.alt)
    if (d.stay) push(d.stay, d.day, 'stay', false, true)
  }
  return out
}

/** 没选的备选从哪里接出去：这个时段之前最后经过的地点（按当前选的路线、不算备选） */
export function altAnchor(p: SgPlan, ref: AltRef, sel: RouteSels): LngLat | null {
  if (ref.alt.from) return at(ref.alt.from)
  return lastBefore(p, ref.day.day, ref.slot ?? 0, sel)
}

/** 某天第几个时段之前最后经过、画得出来的地点 */
function lastBefore(p: SgPlan, day: number, slot: number, sel: RouteSels): LngLat | null {
  const seq: string[] = []
  for (const d of p.days) {
    const slots = routeOf(d, sel).tier.slots
    if (d.day === day) {
      for (const s of slots.slice(0, slot)) seq.push(...stopIds(s.stops))
      break
    }
    for (const s of slots) seq.push(...stopIds(s.stops))
    if (d.stay) seq.push(d.stay)
  }
  for (let i = seq.length - 1; i >= 0; i--) { const pt = at(seq[i]); if (pt) return pt }
  return null
}

/** 一天经过的所有地点（含前一晚住处、当天交通的两端），用来调整视野 */
/** 悬停预览的那套路线：从前一晚住处出发，经过它每个时段的地点 */
export function routePreviewPts(p: SgPlan, key: string | null, sel: RouteSels): { day: number; ids: string[]; from: LngLat | null } | null {
  const r = parseRoutePreview(p, key)
  if (!r) return null
  return { day: r.d.day, ids: r.tier.slots.flatMap((s) => stopIds(s.stops)), from: lastBefore(p, r.d.day, 0, sel) }
}

export function dayPoints(p: SgPlan, day: number, picked: Set<string>, sel: RouteSels): LngLat[] {
  const d = p.days.find((x) => x.day === day)
  if (!d) return []
  const prev = p.days.find((x) => x.day === day - 1)?.stay
  const e = effDay(d, picked, sel)
  const mealIds = mealsOf(d, e.route.id, e.tierKey).flatMap((m) => m.options.map((o) => o.place))
  const ids = [prev, ...e.slots.flatMap((s) => s.stops), d.stay, ...(e.tier.rides ?? []).flatMap((r) => [r.from, r.to]), ...mealIds]
  return ids.filter((x): x is string => !!x).map(at).filter((x): x is LngLat => !!x)
}

/**
 * 跨城日（如大阪→函馆、函馆→洞爷）默认优先聚焦当天主要游玩城市，避免地图缩成全本州/全北海道。
 * 同时返回整天跨城点位，供一键切换「聚焦市区 / 看跨城全程」
 */
export function dayFocusInfo(p: SgPlan, day: number, picked: Set<string>, sel: RouteSels): {
  all: LngLat[]
  city: LngLat[]
  cityName: string | null
  isWide: boolean
} {
  const d = p.days.find((x) => x.day === day)
  if (!d) return { all: [], city: [], cityName: null, isWide: false }
  const all = dayPoints(p, day, picked, sel)
  if (all.length < 2) return { all, city: all, cityName: null, isWide: false }
  let minX = 180, maxX = -180, minY = 90, maxY = -90
  for (const [x, y] of all) {
    if (x < minX) minX = x; if (x > maxX) maxX = x
    if (y < minY) minY = y; if (y > maxY) maxY = y
  }
  const isWide = Math.max(maxX - minX, maxY - minY) > 0.45
  if (!isWide) return { all, city: all, cityName: null, isWide: false }

  const e = effDay(d, picked, sel)
  const mealIds = mealsOf(d, e.route.id, e.tierKey).flatMap((m) => m.options.map((o) => o.place))
  const dayIds = [...e.slots.flatMap((s) => s.stops), ...(d.stay ? [d.stay] : []), ...mealIds]
  const byArea = new Map<string, LngLat[]>()
  const seenByArea = new Map<string, Set<string>>()
  for (const id of dayIds) {
    const pl = placeById.get(id)
    if (!pl || pl.offmap) continue
    if (!areaById.get(pl.area)?.region) continue
    const seen = seenByArea.get(pl.area) ?? new Set<string>()
    if (seen.has(id)) continue
    seen.add(id); seenByArea.set(pl.area, seen)
    const arr = byArea.get(pl.area) ?? []
    arr.push(pl.at)
    byArea.set(pl.area, arr)
  }
  const stayArea = d.stay ? placeById.get(d.stay)?.area : null
  let bestArea: string | null = stayArea && (byArea.get(stayArea)?.length ?? 0) >= 2 ? stayArea : null
  if (!bestArea) {
    let bestN = 0
    for (const [a, pts] of byArea) if (pts.length > bestN) { bestN = pts.length; bestArea = a }
  }
  const city = bestArea ? byArea.get(bestArea) ?? all : all
  if (city.length < 2 || city.length >= all.length) return { all, city: all, cityName: null, isWide: false }
  return { all, city, cityName: areaById.get(bestArea!)?.name ?? null, isWide: true }
}

/** 把一天的非步行交通分配到对应时段，手机上看到哪个时段就能直接看这一段怎么坐、停运怎么办 */
export function assignSlotRides(eff: EffDay): {
  bySlot: Map<number, { ride: SgRide; k: number }[]>
  unmatched: { ride: SgRide; k: number }[]
} {
  const bySlot = new Map<number, { ride: SgRide; k: number }[]>()
  const unmatched: { ride: SgRide; k: number }[] = []
  const rides = eff.tier.rides ?? []
  if (!rides.length || !eff.slots.length) return { bySlot, unmatched }

  const slotStops = eff.slots.map((s) => new Set(s.stops))
  const slotAreas = eff.slots.map((s) => new Set(s.stops.map((id) => placeById.get(id)?.area).filter(Boolean)))
  let cursor = 0

  rides.forEach((ride, k) => {
    let hit = -1
    // 1. 起点终点都在同一时段
    for (let i = cursor; i < eff.slots.length; i++) {
      if (slotStops[i].has(ride.from) && slotStops[i].has(ride.to)) { hit = i; break }
    }
    // 2. 终点落在该时段
    if (hit < 0) {
      for (let i = cursor; i < eff.slots.length; i++) {
        if (slotStops[i].has(ride.to)) { hit = i; break }
      }
    }
    // 3. 起点落在该时段（例如回酒店的最后一段）
    if (hit < 0) {
      for (let i = cursor; i < eff.slots.length; i++) {
        if (slotStops[i].has(ride.from)) { hit = i; break }
      }
    }
    // 4. 终点所在区域落在该时段（例如洞爷站 → 乃之风 落在洞爷湖下午时段）
    if (hit < 0) {
      const toArea = placeById.get(ride.to)?.area
      if (toArea) {
        for (let i = cursor; i < eff.slots.length; i++) {
          if (slotAreas[i].has(toArea)) { hit = i; break }
        }
      }
    }
    if (hit >= 0) {
      cursor = hit
      const list = bySlot.get(hit) ?? []
      list.push({ ride, k })
      bySlot.set(hit, list)
    } else {
      unmatched.push({ ride, k })
    }
  })

  return { bySlot, unmatched }
}

// —— 谷歌地图 ——

/** 有日文名就用日文名搜，比中文名准 */
const q = (id: string) => { const p = placeById.get(id); return p ? p.ja ?? p.name : id }
/** 在谷歌地图里看一个地点 */
export const gmapPlace = (id: string) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q(id))}`
const TRAVEL: Partial<Record<SgRide['mode'], string>> = { taxi: 'driving', shuttle: 'driving', car: 'driving' }
/** 在谷歌地图里查两个地点之间怎么走：walking / transit / driving */
export const gmapDir = (from: string, to: string, mode: 'walking' | 'transit' | 'driving') =>
  `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(q(from))}&destination=${encodeURIComponent(q(to))}&travelmode=${mode}`
/** 在谷歌地图里查一段路怎么走；飞机查不了路线，只看目的地 */
export function gmapRide(r: SgRide) {
  if (r.mode === 'flight') return gmapPlace(r.to)
  const mode = TRAVEL[r.mode] ?? 'transit'
  return `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(q(r.from))}&destination=${encodeURIComponent(q(r.to))}&travelmode=${mode}`
}
