import type { Feature, FeatureCollection, LineString, Point } from 'geojson'
import { areaById, elemOf, onCityMap, placeAgg, placeById, type Elem } from '../data'
import { areaAnchor, MODE_LABEL, type EdgeView } from '../transit'
import { ALT_META, altAnchor, altsOf, effDay, mainStops, MEAL_LABEL, mealsOf, routeOf, routePreviewPts, SLOT_LABEL, TIER_LABEL, type PlanStop, type RouteSels } from '../plan'
import type { SgPlan, SgRide, TransitMode, Trip } from '../types'

type LngLat = [number, number]
const onMap = (id: string) => { const p = placeById.get(id); return p && !p.offmap ? p : null }

/** 把一条行程的每天拼成一串地点，去掉相邻重复和北海道以外的地点（例如东京、大阪） */
export function legs(trip: Trip): [string, string][] {
  const onCity = (id: string) => { const p = placeById.get(id); return !!p && onCityMap(p) }
  const seq: string[] = []
  for (const s of trip.segments) for (const id of s.ids) if (onCity(id) && seq[seq.length - 1] !== id) seq.push(id)
  if (trip.in && onCity(trip.in) && seq[0] !== trip.in) seq.unshift(trip.in)
  const out: [string, string][] = []
  for (let i = 1; i < seq.length; i++) out.push([seq[i - 1], seq[i]])
  return out
}

/** 两点之间画一条弧线：弧度和长度成正比，bend 控制弯曲方向和程度 */
export function arc(a: LngLat, b: LngLat, bend = 0.14, n = 24): LngLat[] {
  const k = Math.cos((((a[1] + b[1]) / 2) * Math.PI) / 180) // 经度按纬度压缩，弧线在地图上才是对称的
  const dx = (b[0] - a[0]) * k
  const dy = b[1] - a[1]
  const mx = (a[0] + b[0]) / 2
  const my = (a[1] + b[1]) / 2
  const cx = mx + (-dy * bend) / k
  const cy = my + dx * bend
  const pts: LngLat[] = []
  for (let i = 0; i <= n; i++) {
    const t = i / n
    const u = 1 - t
    pts.push([u * u * a[0] + 2 * u * t * cx + t * t * b[0], u * u * a[1] + 2 * u * t * cy + t * t * b[1]])
  }
  return pts
}

/** 城市内图层的「走廊」：同一区域里两个地点之间被几篇（筛选后的）行程连着走过。跨区域的移动交给城际图层 */
export function corridors(trips: Trip[]): FeatureCollection<LineString> {
  const count = new Map<string, number>()
  for (const t of trips) {
    const seen = new Set<string>()
    for (const [a, b] of legs(t)) {
      if (placeById.get(a)!.area !== placeById.get(b)!.area) continue
      const key = a < b ? `${a}|${b}` : `${b}|${a}`
      if (seen.has(key)) continue
      seen.add(key)
      count.set(key, (count.get(key) ?? 0) + 1)
    }
  }
  const features: Feature<LineString>[] = []
  for (const [key, c] of count) {
    const [a, b] = key.split('|')
    features.push({
      type: 'Feature',
      properties: { count: c },
      geometry: { type: 'LineString', coordinates: arc(placeById.get(a)!.at, placeById.get(b)!.at, 0.12) },
    })
  }
  features.sort((x, y) => (x.properties!.count as number) - (y.properties!.count as number))
  return { type: 'FeatureCollection', features }
}

export interface RouteSpec { trip: Trip; color: string; bend: number; width: number; dash?: boolean }

export function routes(specs: RouteSpec[]): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = []
  for (const s of specs) {
    for (const [a, b] of legs(s.trip)) {
      features.push({
        type: 'Feature',
        properties: { color: s.color, width: s.width },
        geometry: { type: 'LineString', coordinates: arc(placeById.get(a)!.at, placeById.get(b)!.at, s.bend) },
      })
    }
  }
  return { type: 'FeatureCollection', features }
}

export interface PlacePointOpts {
  trips: Trip[]
  elems: Set<Elem>
  activePlaces: Set<string> | null
  highlight: Map<string, string>
  selected: string | null
}

/** 地点：景点的大小按「被几篇（筛选后的）帖子提到」；饮食、交通、住宿用固定大小的图标 */
export function placePoints(o: PlacePointOpts): FeatureCollection<Point> {
  const tripIds = new Set(o.trips.map((t) => t.id))
  const features: Feature<Point>[] = []
  for (const [id, agg] of placeAgg) {
    const p = agg.place
    if (!onCityMap(p)) continue
    const elem = elemOf(p.kind)
    const hl = o.highlight.get(id)
    // 关掉的元素不画；但正在看的行程经过它、或者选中了它，还是要画出来
    if (!o.elems.has(elem) && !hl && o.selected !== id) continue
    const n = agg.visits.filter((v) => tripIds.has(v.trip)).length
    const total = agg.visits.length
    if (total === 0) continue
    const active = o.activePlaces ? o.activePlaces.has(id) : n > 0
    features.push({
      type: 'Feature',
      properties: {
        id,
        name: p.name,
        n,
        total,
        elem,
        shop: elem !== 'sight',
        active,
        hl: hl ?? '',
        sel: o.selected === id,
        rank: (hl ? 1000 : 0) + (o.selected === id ? 2000 : 0) + n,
      },
      geometry: { type: 'Point', coordinates: p.at },
    })
  }
  features.sort((a, b) => (a.properties!.rank as number) - (b.properties!.rank as number))
  return { type: 'FeatureCollection', features }
}

export function boundsOf(ids: Iterable<string>): [LngLat, LngLat] | null {
  return boundsOfPts([...ids].map((id) => onMap(id)?.at).filter((x): x is LngLat => !!x))
}

export function boundsOfPts(pts: LngLat[]): [LngLat, LngLat] | null {
  if (!pts.length) return null
  let w = 180, s = 90, e = -180, n = -90
  for (const [x, y] of pts) {
    w = Math.min(w, x); e = Math.max(e, x)
    s = Math.min(s, y); n = Math.max(n, y)
  }
  return [[w, s], [e, n]]
}

/** 城市内图层的总览：按区域聚合的点，大小按经过它的帖子数 */
export function areaPoints(trips: Trip[], names: Map<string, string>): FeatureCollection<Point> {
  const count = new Map<string, number>()
  for (const t of trips) {
    // 机场只是中转，不计入区域热度
    const seen = new Set([...t.mentions].filter((id) => placeById.get(id)?.kind !== 'airport').map((id) => placeById.get(id)?.area))
    for (const a of seen) if (a) count.set(a, (count.get(a) ?? 0) + 1)
  }
  const features: Feature<Point>[] = []
  for (const [a, at] of areaAnchor) {
    const n = count.get(a) ?? 0
    features.push({ type: 'Feature', properties: { id: a, name: names.get(a) ?? a, n }, geometry: { type: 'Point', coordinates: at } })
  }
  features.sort((x, y) => (x.properties!.n as number) - (y.properties!.n as number))
  return { type: 'FeatureCollection', features }
}

// —— 城际图层 ——

export interface NetOpts {
  /** 选中的路段 */
  edge: string | null
  /** 高亮的路段（悬停、打开的帖子、选中的城市）；有高亮时其余路段变淡 */
  hl: Set<string>
  hover: string | null
}

/** 城际图层的边：粗细按经过的帖子数；有没有写「怎么走」分开画 */
export function netEdges(edges: Iterable<EdgeView>, o: NetOpts): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = []
  for (const e of edges) {
    const pa = areaAnchor.get(e.a), pb = areaAnchor.get(e.b)
    if (!pa || !pb) continue
    const lit = e.key === o.edge || e.key === o.hover || o.hl.has(e.key)
    features.push({
      type: 'Feature',
      properties: {
        key: e.key,
        a: e.a,
        b: e.b,
        count: e.trips.length,
        legs: new Set(e.legs.map((l) => l.trip)).size,
        warn: e.notes.filter((n) => n.tone === 'warn').length,
        sel: e.key === o.edge,
        lit,
        dim: (o.hl.size > 0 || !!o.edge) && !lit,
      },
      geometry: { type: 'LineString', coordinates: arc(pa, pb, 0.1) },
    })
  }
  features.sort((x, y) => Number(x.properties!.lit) - Number(y.properties!.lit) || (x.properties!.count as number) - (y.properties!.count as number))
  return { type: 'FeatureCollection', features }
}

/** 城际图层的城市：大小按经过它的帖子数 */
export function netNodes(edges: Iterable<EdgeView>, names: Map<string, string>, o: { city: string | null; lit: Set<string> }): FeatureCollection<Point> {
  const trips = new Map<string, Set<string>>()
  for (const e of edges) for (const a of [e.a, e.b]) {
    const s = trips.get(a) ?? new Set<string>()
    e.trips.forEach((t) => s.add(t))
    trips.set(a, s)
  }
  const features: Feature<Point>[] = []
  for (const [a, s] of trips) {
    const at = areaAnchor.get(a)
    if (!at) continue
    features.push({
      type: 'Feature',
      properties: { id: a, name: names.get(a) ?? a, n: s.size, sel: o.city === a, lit: o.lit.has(a), dim: o.lit.size > 0 && !o.lit.has(a) },
      geometry: { type: 'Point', coordinates: at },
    })
  }
  features.sort((x, y) => (x.properties!.n as number) - (y.properties!.n as number))
  return { type: 'FeatureCollection', features }
}

// —— 建议路线 ——

export interface PlanGeoOpts {
  /** 选中的一天；null 时看全程 */
  day: number | null
  /** 选中的备选（几天可以同时有） */
  picked: Set<string>
  /** 侧栏里悬停的备选：预览它的走法 */
  preview: string | null
  /** 侧栏里悬停的地点（住处、交通的两端） */
  hover: string | null
  /** 侧栏里悬停的一段交通：天.序号 */
  ride: string | null
  /** 每天选的路线和档 */
  sel: RouteSels
  /** 侧栏里悬停的候选餐厅（地点 id） */
  eatery: string | null
}

const distDeg = (a: LngLat, b: LngLat) => Math.hypot((a[0] - b[0]) * Math.cos(((a[1] + b[1]) * Math.PI) / 360), a[1] - b[1])
const rideKindOf = (m: TransitMode): 'transit' | 'ropeway' | 'taxi' =>
  m === 'ropeway' ? 'ropeway' : m === 'taxi' || m === 'car' || m === 'charter' ? 'taxi' : 'transit'

/** 尝试为一天内相邻两个地点匹配该天的非步行交通 */
function matchRide(aId: string, bId: string, aAt: LngLat, bAt: LngLat, rides: SgRide[]): SgRide | null {
  for (const r of rides) if (r.from === aId && r.to === bId) return r
  // 容忍酒店↔车站这类 500m 内的起终点微差
  for (const r of rides) {
    const fa = onMap(r.from)?.at, tb = onMap(r.to)?.at
    if (!fa || !tb) continue
    if (distDeg(aAt, fa) < 0.008 && distDeg(bAt, tb) < 0.008) return r
  }
  return null
}

/** 主路线：按实际走的顺序连起每个地点（选了备选的按备选），区分步行、市电/巴士/JR、缆车、打车和跨城 */
export function planLines(p: SgPlan, o: PlanGeoOpts): FeatureCollection<LineString> {
  const seq = mainStops(p, o.picked, o.sel)
  const ridesByDay = new Map<number, SgRide[]>()
  for (const d of p.days) ridesByDay.set(d.day, routeOf(d, o.sel).tier.rides ?? [])
  const features: Feature<LineString>[] = []
  for (let i = 1; i < seq.length; i++) {
    const a = seq[i - 1], b = seq[i]
    const cross = placeById.get(a.id)!.area !== placeById.get(b.id)!.area
    const lit = o.day == null || b.day === o.day
    const rides = ridesByDay.get(b.day) ?? []
    const matched = matchRide(a.id, b.id, a.at, b.at, rides)
    const d = distDeg(a.at, b.at)
    const mode = cross ? 'cross' : matched ? rideKindOf(matched.mode) : 'walk'
    const modeLabel = !lit || o.day == null ? '' : matched ? MODE_LABEL[matched.mode] : cross ? '跨城' : d >= 0.003 ? '步行' : ''
    features.push({
      type: 'Feature',
      properties: { day: b.day, cross, lit, dim: o.day != null && !lit, alt: b.alt, mode, modeLabel },
      geometry: { type: 'LineString', coordinates: arc(a.at, b.at, cross ? 0.1 : 0.16) },
    })
  }
  features.sort((x, y) => Number(x.properties!.lit) - Number(y.properties!.lit))
  return { type: 'FeatureCollection', features }
}

/** 没选的备选：只在看某一天时画这一天的，侧栏悬停的那个加粗。只是参考，地图上不能点。悬停另一套路线时也画在这里 */
export function planAlts(p: SgPlan, o: PlanGeoOpts): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = []
  const rp = routePreviewPts(p, o.preview, o.sel)
  if (rp) {
    const pts = rp.ids.map((id) => onMap(id)?.at).filter((x): x is LngLat => !!x)
    if (rp.from) pts.unshift(rp.from)
    for (let i = 1; i < pts.length; i++) {
      if (pts[i - 1][0] === pts[i][0] && pts[i - 1][1] === pts[i][1]) continue
      features.push({ type: 'Feature', properties: { key: o.preview, kind: 'route', hot: true }, geometry: { type: 'LineString', coordinates: arc(pts[i - 1], pts[i], -0.2) } })
    }
  }
  if (o.day == null && !o.preview) return { type: 'FeatureCollection', features }
  for (const r of altsOf(p, o.sel)) {
    if (o.picked.has(r.key)) continue
    const hot = r.key === o.preview
    if (!hot && r.day.day !== o.day) continue
    const from = altAnchor(p, r, o.sel)
    const pts = r.alt.stops.map((s) => onMap(typeof s === 'string' ? s : s.id)?.at).filter((x): x is LngLat => !!x)
    if (from) pts.unshift(from)
    for (let i = 1; i < pts.length; i++) {
      if (pts[i - 1][0] === pts[i][0] && pts[i - 1][1] === pts[i][1]) continue
      features.push({
        type: 'Feature',
        properties: { key: r.key, kind: r.alt.kind, hot },
        geometry: { type: 'LineString', coordinates: arc(pts[i - 1], pts[i], -0.2) },
      })
    }
  }
  features.sort((x, y) => Number(x.properties!.hot) - Number(y.properties!.hot))
  return { type: 'FeatureCollection', features }
}

/** 侧栏悬停的一段交通：从起点到终点画一条高亮线；两端都在地图外的不画 */
export function planRide(p: SgPlan, o: PlanGeoOpts): FeatureCollection<LineString> {
  const features: Feature<LineString>[] = []
  if (o.ride) {
    const [day, k] = o.ride.split('.').map(Number)
    const d = p.days.find((x) => x.day === day)
    const r = d && routeOf(d, o.sel).tier.rides?.[k]
    const a = r && onMap(r.from), b = r && onMap(r.to)
    if (r && a && b) features.push({ type: 'Feature', properties: { mode: r.mode }, geometry: { type: 'LineString', coordinates: arc(a.at, b.at, 0.12) } })
  }
  return { type: 'FeatureCollection', features }
}

/** 路线上的地点（住处单独画）：选中那天的点放大、标序号和名字；悬停/定位的地点也高亮 */
export function planStops(p: SgPlan, o: PlanGeoOpts): FeatureCollection<Point> {
  const features: Feature<Point>[] = []
  const seen = new Set<string>()
  const stays = new Set(p.days.map((d) => d.stay).filter(Boolean))
  const push = (id: string, day: number, when: string, alt: boolean, lit: boolean, rank: number, skip = false, seq = '') => {
    const pl = onMap(id)
    const k = `${id}|${day}`
    if (!pl || seen.has(k) || stays.has(id)) return
    seen.add(k)
    const hl = id === o.hover
    features.push({
      type: 'Feature',
      properties: { id, name: pl.name, day, when: skip ? `${when} · 可跳过` : when, alt, skip, seq, hl, lit: lit || hl, label: lit || hl, rank: rank + (hl ? 3 : 0) },
      geometry: { type: 'Point', coordinates: pl.at },
    })
  }
  for (const d of p.days) {
    const e = effDay(d, o.picked, o.sel)
    const rname = d.routes.length > 1 || e.route.lazy ? ` · ${e.route.name}${e.route.lazy ? `（${TIER_LABEL[e.tierKey]}）` : ''}` : ''
    let order = 0
    for (const s of e.slots) {
      const when = `D${d.day}${rname} · ${SLOT_LABEL[s.slot.slot]}${s.alt ? ` · ${ALT_META[s.alt.kind].label}` : ''}`
      for (const id of s.stops) {
        const isCurrent = d.day === o.day
        const pl = onMap(id)
        const countIt = isCurrent && pl && !stays.has(id) && !seen.has(`${id}|${d.day}`)
        if (countIt) order++
        push(id, d.day, when, false, isCurrent, isCurrent ? 1 : 0, s.skip.has(id), countIt ? String(order) : '')
      }
    }
    // 当天交通的两端（车站、机场）也画出来，悬停交通时看得到在哪
    if (d.day === o.day) for (const r of e.tier.rides ?? []) for (const id of [r.from, r.to]) push(id, d.day, `D${d.day} · 交通`, false, true, 1)
  }
  for (const r of altsOf(p, o.sel)) {
    if (r.key !== o.preview || o.picked.has(r.key)) continue
    for (const s of r.alt.stops) push(typeof s === 'string' ? s : s.id, r.day.day, `D${r.day.day} 备选 · ${ALT_META[r.alt.kind].label}`, true, true, 2)
  }
  const rp = routePreviewPts(p, o.preview, o.sel)
  if (rp) for (const id of rp.ids) push(id, rp.day, `D${rp.day} 另一套路线`, true, true, 2)
  // 正在定位的替换地点（如 ifSkip.instead）如果不在当天主线上，也临时画出来
  if (o.hover && o.day != null && !stays.has(o.hover) && !seen.has(`${o.hover}|${o.day}`)) {
    push(o.hover, o.day, `D${o.day} · 备选地点`, true, true, 3, true)
  }
  features.sort((x, y) => (x.properties!.rank as number) - (y.properties!.rank as number))
  return { type: 'FeatureCollection', features }
}

/** 住处：连住的几晚合成一个标记（「1–2」），再加上进出的机场 */
export function planStays(p: SgPlan, o: PlanGeoOpts, areaNames: Map<string, string>): FeatureCollection<Point> {
  const features: Feature<Point>[] = []
  let k = 0
  while (k < p.days.length) {
    const id = p.days[k].stay
    if (!id) { k++; continue }
    let j = k
    while (j + 1 < p.days.length && p.days[j + 1].stay === id) j++
    const pl = onMap(id)
    if (pl) {
      const first = p.days[k].day, last = p.days[j].day
      const lit = o.day == null || (o.day >= first && o.day <= last + 1)
      features.push({
        type: 'Feature',
        properties: {
          id, kind: 'stay', mark: first === last ? String(first) : `${first}–${last}`,
          name: pl.name, nights: last - first + 1, day: first, lit, dim: !lit, hl: id === o.hover,
          // 看全程时标区域和晚数，看某一天或者悬停时标酒店名
          label: o.day != null || id === o.hover ? pl.name : `${areaNames.get(pl.area) ?? pl.name} · ${last - first + 1} 晚`,
        },
        geometry: { type: 'Point', coordinates: pl.at },
      })
    }
    k = j + 1
  }
  // 进出北海道的机场：路线上第一个、最后一个北海道的机场
  const airports = mainStops(p, o.picked, o.sel).filter((s) => placeById.get(s.id)?.kind === 'airport' && areaById.get(placeById.get(s.id)!.area)?.region)
  const ends: [PlanStop | undefined, string][] = [[airports[0], '进'], [airports.at(-1), '出']]
  for (const [s, mark] of ends) {
    if (!s) continue
    const pl = onMap(s.id)!
    const lit = o.day == null || o.day === s.day
    features.push({ type: 'Feature', properties: { id: s.id, kind: 'end', mark, name: pl.name, label: pl.name, day: s.day, lit, dim: !lit, hl: s.id === o.hover }, geometry: { type: 'Point', coordinates: pl.at } })
  }
  return { type: 'FeatureCollection', features }
}

/** 选中那天的候选餐厅：菱形，已订/首选实心，候选空心；悬停或点击定位的那家放大 */
export function planMeals(p: SgPlan, o: PlanGeoOpts): FeatureCollection<Point> {
  const features: Feature<Point>[] = []
  const d = o.day != null ? p.days.find((x) => x.day === o.day) : null
  if (!d) return { type: 'FeatureCollection', features }
  const { route, tierKey } = routeOf(d, o.sel)
  const seen = new Set<string>()
  for (const m of mealsOf(d, route.id, tierKey)) {
    const ml = m.label ?? MEAL_LABEL[m.meal]
    for (const e of m.options) {
      const pl = onMap(e.place)
      if (!pl || seen.has(e.place)) continue
      seen.add(e.place)
      const hl = e.place === o.eatery || e.place === o.hover
      features.push({
        type: 'Feature',
        properties: {
          id: e.place,
          name: e.name ?? pl.name,
          day: d.day,
          status: e.status,
          solid: e.status !== 'option',
          hl,
          altOnly: !!m.altOnly,
          when: `${ml} · ${e.cuisine} · ${e.price}`,
        },
        geometry: { type: 'Point', coordinates: pl.at },
      })
    }
  }
  features.sort((x, y) => Number(x.properties!.hl) - Number(y.properties!.hl))
  return { type: 'FeatureCollection', features }
}
