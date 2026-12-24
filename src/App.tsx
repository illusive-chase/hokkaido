import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import MapView, { type Focus, type Layer } from './map/MapView'
import type { FocusGeoOpts, RouteSpec } from './map/geo'
import { areaById, areas, ELEM_LABEL, ELEMS, onCityMap, placeAgg, placeById, tripById, trips, type Elem } from './data'
import { filterPlaces, filterTransit, filterTrips, type PlaceFilter, type TransitFilter, type TripFilter } from './filters'
import { allEdges, areaAnchor, buildEdges, tripTransit } from './transit'
import { PALETTES, useTheme } from './theme'
import { TripCard, TripFilters } from './components/TripList'
import TripDetail from './components/TripDetail'
import { PlaceDetail, PlaceFilters, PlaceList } from './components/PlacePanels'
import { CityDetail, EdgeDetail, EdgeList, TransitCard, TransitFilters, TransitTrip } from './components/Transit'
import Compare from './components/Compare'
import { PlanDayDetail, PlanOverview } from './components/Plan'
import Bookings, { useTodoDone } from './components/Bookings'
import CityFocusPanel, { BigJaModal, CityFocusTabs, CityFocusTopBar, type BigCard } from './components/CityFocus'
import { altSpot, altsOf, dayFocusInfo, isDefaultSel, mainStops, pickAlt, plans, readRouteSels, routeOf, writeRouteSels, type RouteSel, type RouteSels } from './plan'
import { cityDayTimeline, cityEateries, cityExploreSpots, defaultFocusCity, distMeters, focusCities, parseClock, useFocusProgress, type FocusTab, type SceneTag } from './focus'
import { Chip, XhsConfirmProvider } from './components/bits'
import { forget, sealed } from './vault'
import type { Place } from './types'

type Tab = 'trips' | 'places'
type TTab = 'trips' | 'edges'
type SheetSnap = 'min' | 'mid' | 'max'
type Peek = { kind: 'place' | 'trip'; id: string }
/** rt 是每天选的路线和档（只记改过的）；alt 是选中的备选，几天可以同时有；focus/ftab 是城市专注模式 */
type View = {
  layer: Layer
  tab: Tab
  ttab: TTab
  trip: string | null
  place: string | null
  edge: string | null
  city: string | null
  day: number | null
  rt: RouteSels
  alt: string[]
  book: boolean
  focusCity: string | null
  ftab: FocusTab
}

const regionOf = (p: Place) => areaById.get(p.area)?.region ?? null
const areaNames = new Map(areas.map((a) => [a.id, a.name]))
const LAYER_LABEL: Record<Exclude<Layer, 'focus'>, string> = { plan: '建议路线', transit: '城际通行', city: '城市内' }
const LAYERS: Exclude<Layer, 'focus'>[] = ['plan', 'transit', 'city']
/** 目前只有一份建议路线 */
const plan = plans[0] ?? null
const allFocusCities = plan ? focusCities(plan) : []
const focusCityById = new Map(allFocusCities.map((c) => [c.id, c]))
const FOCUS_TABS = new Set<FocusTab>(['go', 'swap', 'eat', 'pocket'])

/** 换了某天的路线：这天各时段的备选序号对不上了，清掉；整天的备选不受影响 */
function setRoute(v: View, day: number, s: RouteSel): Partial<View> {
  const d = plan!.days.find((x) => x.day === day)!
  const rt = new Map(v.rt)
  if (isDefaultSel(d, s)) rt.delete(day)
  else rt.set(day, s)
  const cur = v.rt.get(day)
  const sameRoute = (cur?.route ?? d.routes[0].id) === s.route && (cur?.tier ?? 'full') === s.tier
  const alt = sameRoute ? v.alt : v.alt.filter((k) => Number(k.split('.')[0]) !== day || k.split('.')[1] === 'd')
  return { rt, alt }
}

/** 视图状态写进 URL hash，方便分享和前进后退；手机端无 hash 访问时默认直达城市专注模式 */
function readHash(): View {
  const raw = location.hash.slice(1)
  const h = new URLSearchParams(raw)
  const trip = h.get('trip')
  const place = h.get('place')
  const edge = h.get('edge')
  const city = h.get('city')
  const focusParam = h.get('focus')
  const lp = h.get('layer')
  const cityKeys = ['trip', 'place', 'cmp', 'tab'].some((k) => h.has(k))
  const autoMobileFocus = !raw && plan && allFocusCities.length > 0 && window.innerWidth < 860

  let layer: Layer
  if (focusParam && focusCityById.has(focusParam)) layer = 'focus'
  else if (lp === 'transit' || lp === 'city' || lp === 'plan' || lp === 'focus') layer = lp
  else if (autoMobileFocus) layer = 'focus'
  else layer = plan && !cityKeys ? 'plan' : 'city'

  const fcId = layer === 'focus'
    ? (focusParam && focusCityById.has(focusParam) ? focusParam : defaultFocusCity(plan!, allFocusCities))
    : null
  const fcObj = fcId ? focusCityById.get(fcId) ?? null : null
  const ftabRaw = h.get('ftab') as FocusTab | null
  const ftab: FocusTab = ftabRaw && FOCUS_TABS.has(ftabRaw) ? ftabRaw : 'go'

  const dayNum = Number(h.get('day'))
  const hasPlanLike = layer === 'plan' || layer === 'focus'
  const rt: RouteSels = hasPlanLike && plan ? readRouteSels(plan, h.get('rt') ?? '') : new Map()
  const altKeys = new Set(plan ? altsOf(plan, rt).map((r) => r.key) : [])
  const alt = (h.get('alt') ?? '').split(',').filter((k) => altKeys.has(k))
  const resolvedDay = layer === 'focus'
    ? (fcObj?.days.includes(dayNum) ? dayNum : fcObj?.days[0] ?? null)
    : layer === 'plan' && plan?.days.some((d) => d.day === dayNum) ? dayNum : null

  return {
    layer,
    tab: h.get('tab') === 'places' ? 'places' : 'trips',
    ttab: h.get('ttab') === 'edges' ? 'edges' : 'trips',
    trip: trip && tripById.has(trip) ? trip : null,
    place: layer === 'city' && place && placeById.has(place) ? place : null,
    edge: layer === 'transit' && edge && allEdges.has(edge) ? edge : null,
    city: layer === 'transit' && city && areaAnchor.has(city) ? city : null,
    day: resolvedDay,
    rt,
    alt: hasPlanLike ? alt.reduce<string[]>((cur, k) => pickAlt(cur, altSpot(k), k), []) : [],
    book: layer === 'plan' && h.has('book'),
    focusCity: fcId,
    ftab,
  }
}
function writeHash(v: View, cmp: string[], replace = false) {
  const h = new URLSearchParams()
  if (v.layer === 'focus' && v.focusCity) {
    h.set('focus', v.focusCity)
    if (v.day != null) h.set('day', String(v.day))
    if (v.ftab !== 'go') h.set('ftab', v.ftab)
    if (v.rt.size) h.set('rt', writeRouteSels(v.rt))
    if (v.alt.length) h.set('alt', v.alt.join(','))
  } else {
    if (v.layer !== 'plan' || !plan) h.set('layer', v.layer)
    if (v.layer === 'plan' && v.day != null) h.set('day', String(v.day))
    if (v.layer === 'plan' && v.rt.size) h.set('rt', writeRouteSels(v.rt))
    if (v.layer === 'plan' && v.alt.length) h.set('alt', v.alt.join(','))
    if (v.layer === 'plan' && v.book) h.set('book', '')
    if (v.layer === 'city' && v.tab !== 'trips') h.set('tab', v.tab)
    if (v.layer === 'transit' && v.ttab !== 'trips') h.set('ttab', v.ttab)
    if (v.trip) h.set('trip', v.trip)
    if (v.place) h.set('place', v.place)
    if (v.edge) h.set('edge', v.edge)
    if (v.city) h.set('city', v.city)
    if (cmp.length) h.set('cmp', cmp.join(','))
  }
  const s = h.toString()
  if (s !== location.hash.slice(1)) history[replace ? 'replaceState' : 'pushState'](null, '', s ? `#${s}` : location.pathname)
}
const readCmp = () => (new URLSearchParams(location.hash.slice(1)).get('cmp') ?? '').split(',').filter((id) => tripById.has(id)).slice(0, 3)

export default function App() {
  const { theme, toggle } = useTheme()
  const palette = PALETTES[theme]
  const [view, setView] = useState<View>(readHash)
  const [cmp, setCmp] = useState<string[]>(readCmp)
  const [cmpOpen, setCmpOpen] = useState(() => readCmp().length > 1)
  const [tf, setTf] = useState<TripFilter>({ kinds: new Set(), regions: new Set(), days: 'any', q: '', sort: 'collected' })
  const [pf, setPf] = useState<PlaceFilter>({ theme: null, regions: new Set(), q: '' })
  const [xf, setXf] = useState<TransitFilter>({ q: '', modes: new Set(), regions: new Set() })
  const [elems, setElems] = useState<Set<Elem>>(() => new Set<Elem>(['sight', 'transport']))
  const [hoverTrip, setHoverTrip] = useState<string | null>(null)
  const [hoverPlace, setHoverPlace] = useState<string | null>(null)
  const [hoverEdge, setHoverEdge] = useState<string | null>(null)
  const [hoverDay, setHoverDay] = useState<number | null>(null)
  const [hoverAlt, setHoverAlt] = useState<string | null>(null)
  const [hoverStay, setHoverStay] = useState<string | null>(null)
  const [hoverRide, setHoverRide] = useState<string | null>(null)
  const [hoverEatery, setHoverEatery] = useState<string | null>(null)
  /** 手机端点击「定位」锁定的地点或交通段，以及就地查看的小红书地点/帖子栈（不丢失当天路线和备选） */
  const [pinnedPlace, setPinnedPlace] = useState<string | null>(null)
  const [pinnedRide, setPinnedRide] = useState<string | null>(null)
  const [peekStack, setPeekStack] = useState<Peek[]>([])
  const [mapScope, setMapScope] = useState<'city' | 'all'>('city')
  const [pinFocus, setPinFocus] = useState<Focus | null>(null)
  /** 城市专注模式状态：暴雪一键应急、探索场景、模拟时间、GPS 实时定位、全屏大字日文卡 */
  const [blizzard, setBlizzard] = useState(false)
  const [sceneTag, setSceneTag] = useState<SceneTag>('all')
  const [simIso, setSimIso] = useState<string | null>(null)
  const [gpsOn, setGpsOn] = useState(false)
  const [userLoc, setUserLoc] = useState<[number, number] | null>(null)
  const [gpsError, setGpsError] = useState<string | null>(null)
  const [bigJa, setBigJa] = useState<BigCard | null>(null)
  /** 行程里展开的那顿饭：地图上摆出这顿的其他候选 */
  const [openMeal, setOpenMeal] = useState<string | null>(null)
  const prog = useFocusProgress()
  const scrollRef = useRef<HTMLDivElement>(null)
  const todo = useTodoDone()
  const [narrow, setNarrow] = useState(() => window.innerWidth < 860)
  const [sheet, setSheet] = useState<SheetSnap>('mid')
  // 从地图上点开的详情不移动地图；从面板里点开的才把它带进视野
  const [pickedOnMap, setPickedOnMap] = useState(false)

  useEffect(() => {
    if (!gpsOn) { setUserLoc(null); setGpsError(null); return }
    if (!('geolocation' in navigator)) { setGpsError('当前浏览器不支持 GPS 定位'); return }
    const wid = navigator.geolocation.watchPosition(
      (pos) => { setUserLoc([pos.coords.longitude, pos.coords.latitude]); setGpsError(null) },
      (err) => setGpsError(err.code === 1 ? '未授权定位权限' : '暂时获取不到位置'),
      { enableHighAccuracy: true, maximumAge: 15000, timeout: 10000 },
    )
    return () => navigator.geolocation.clearWatch(wid)
  }, [gpsOn])

  useEffect(() => {
    const on = () => { setView(readHash()); setCmp(readCmp()); setPickedOnMap(false); setPeekStack([]); setPinnedPlace(null); setPinnedRide(null); setPinFocus(null) }
    window.addEventListener('popstate', on)
    const rs = () => setNarrow(window.innerWidth < 860)
    window.addEventListener('resize', rs)
    return () => { window.removeEventListener('popstate', on); window.removeEventListener('resize', rs) }
  }, [])

  const go = useCallback((v: Partial<View>, fromMap = false) => {
    setView((cur) => {
      const next = { ...cur, ...v }
      // 只换备选、换路线不算新的一步，免得后退要按很多次
      writeHash(next, cmp, Object.keys(v).every((k) => k === 'alt' || k === 'rt'))
      return next
    })
    setPickedOnMap(fromMap)
    setPinFocus(null)
    if ('day' in v || 'layer' in v) {
      setPeekStack([])
      setPinnedPlace(null)
      setPinnedRide(null)
      setMapScope('city')
    }
    setSheet((cur) => (cur === 'min' ? 'mid' : cur))
  }, [cmp])

  const switchLayer = (layer: Layer) => {
    if (layer === view.layer) return
    setHoverEdge(null); setHoverPlace(null); setHoverTrip(null); setHoverDay(null); setHoverAlt(null); setHoverStay(null); setHoverRide(null); setHoverEatery(null)
    setPeekStack([]); setPinnedPlace(null); setPinnedRide(null); setPinFocus(null)
    go({ layer, place: null, edge: null, city: null, book: false })
  }

  /** 在建议路线里原地打开地点或小红书帖子（支持层层跳转，一键回到当天，不清空路线/备选） */
  const pushPeek = useCallback((p: Peek, fromMap = false) => {
    setPeekStack((cur) => {
      const top = cur[cur.length - 1]
      if (top && top.kind === p.kind && top.id === p.id) return cur
      return [...cur, p]
    })
    if (p.kind === 'place') {
      setPinnedPlace(p.id)
      setPinnedRide(null)
      const pl = placeById.get(p.id)
      if (!fromMap && pl && !pl.offmap) setPinFocus({ key: `peek:${p.id}:${Date.now()}`, pts: [pl.at], mode: 'reveal' })
    }
    setSheet((cur) => (cur === 'min' ? 'mid' : cur))
  }, [])

  /** 手机/桌面通用：点击「定位」高亮地点或餐厅并把地图平移过去，手机端自动半屏方便看图 */
  const locatePlace = useCallback((id: string) => {
    setPinnedPlace((cur) => (cur === id ? null : id))
    setPinnedRide(null)
    const pl = placeById.get(id)
    if (pl && !pl.offmap) setPinFocus({ key: `pin:${id}:${Date.now()}`, pts: [pl.at], mode: 'reveal' })
    if (narrow) setSheet('mid')
  }, [narrow])

  /** 手机/桌面通用：点击「定位」高亮一段交通并把地图对焦到起点和终点 */
  const locateRide = useCallback((key: string, from: string, to: string) => {
    setPinnedRide((cur) => (cur === key ? null : key))
    setPinnedPlace(null)
    const pts = [from, to].map((id) => placeById.get(id)).filter((p): p is Place => !!p && !p.offmap).map((p) => p.at)
    if (pts.length) setPinFocus({ key: `pinr:${key}:${Date.now()}`, pts, mode: 'reveal' })
    if (narrow) setSheet('mid')
  }, [narrow])

  const toggleCmp = (id: string) => {
    setCmp((cur) => {
      const next = cur.includes(id) ? cur.filter((x) => x !== id) : cur.length >= 3 ? cur : [...cur, id]
      writeHash(view, next)
      if (next.length >= 2 && !cur.includes(id)) setCmpOpen(true)
      if (next.length < 1) setCmpOpen(false)
      return next
    })
  }

  const enterFocus = useCallback((cityId?: string, day?: number | null) => {
    if (!plan || !allFocusCities.length) return
    const cid = cityId && focusCityById.has(cityId) ? cityId : defaultFocusCity(plan, allFocusCities)
    const c = focusCityById.get(cid) ?? allFocusCities[0]
    const d = day != null && c.days.includes(day) ? day : c.days[0] ?? null
    setPeekStack([]); setPinnedPlace(null); setPinnedRide(null); setPinFocus(null); setSceneTag('all')
    go({ layer: 'focus', focusCity: c.id, day: d, ftab: 'go', book: false })
  }, [go])

  const picked = useMemo(() => new Set(view.alt), [view.alt])
  const isFocus = view.layer === 'focus' && !!plan && !!view.focusCity && focusCityById.has(view.focusCity)
  const focusCityObj = isFocus ? focusCityById.get(view.focusCity!)! : null
  const focusDayNum = isFocus ? (view.day && focusCityObj!.days.includes(view.day) ? view.day : focusCityObj!.days[0] ?? 1) : null
  const focusDayObj = isFocus && plan && focusDayNum != null ? plan.days.find((x) => x.day === focusDayNum) ?? null : null
  const clock = useMemo(() => parseClock(simIso, focusDayObj?.date), [simIso, focusDayObj?.date])

  /** 今天在这座城市的时间线：地点、饭、住处，相邻两站之间的交通按跳过、替换、换店现算 */
  const focusTl = useMemo(() => {
    if (!isFocus || !plan || !focusCityObj || !focusDayObj) return null
    return cityDayTimeline(plan, focusDayObj, focusCityObj, picked, view.rt, prog, blizzard)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFocus, focusCityObj, focusDayObj, picked, view.rt, prog.visited, prog.skipped, prog.swaps, prog.meals, blizzard])

  const focusExploreAll = useMemo(() => {
    if (!focusTl || !focusCityObj) return []
    const todayIds = new Set(focusTl.nodes.filter((x) => !x.skipped && x.place).map((x) => x.place!.id))
    return cityExploreSpots(focusCityObj, todayIds)
  }, [focusTl, focusCityObj])

  const focusExploreFiltered = useMemo(
    () => (sceneTag === 'all' ? focusExploreAll : focusExploreAll.filter((sp) => sp.tags.has(sceneTag))),
    [focusExploreAll, sceneTag],
  )

  const focusEateryRows = useMemo(
    () => (isFocus && plan && focusCityObj && focusDayNum != null ? cityEateries(plan, focusCityObj, focusDayNum, view.rt) : []),
    [isFocus, focusCityObj, focusDayNum, view.rt],
  )

  const focusGeoOpts = useMemo<FocusGeoOpts | null>(() => {
    if (!isFocus || !focusCityObj || focusDayNum == null) return null
    return {
      city: focusCityObj,
      day: focusDayNum,
      tab: view.ftab,
      tl: focusTl,
      openMeal,
      blizzard,
      hoverPlace: hoverStay ?? pinnedPlace,
      hoverRide: hoverRide ?? pinnedRide,
      exploreSpots: focusExploreFiltered,
      eateries: focusEateryRows,
    }
  }, [isFocus, focusCityObj, focusDayNum, view.ftab, focusTl, openMeal, blizzard, hoverStay, pinnedPlace, hoverRide, pinnedRide, focusExploreFiltered, focusEateryRows])

  // 专注模式换 Tab、换天、换城市：面板回到顶上，收起展开的那顿饭
  useEffect(() => { if (isFocus) scrollRef.current?.scrollTo({ top: 0 }); setOpenMeal(null) }, [isFocus, view.ftab, focusDayNum, view.focusCity])

  const isCity = view.layer === 'city'
  const filtered = useMemo(() => filterTrips(tf), [tf])
  const inScope = useMemo(() => new Set(filtered.map((t) => t.id)), [filtered])
  const placeRows = useMemo(() => filterPlaces(pf, elems, filtered, regionOf), [pf, elems, filtered])
  const transitList = useMemo(() => filterTransit(xf), [xf])
  const edgeMap = useMemo(() => buildEdges(transitList, xf.modes), [transitList, xf.modes])
  const edgeList = useMemo(() => [...edgeMap.values()].sort((a, b) => b.trips.length - a.trips.length || b.legs.length - a.legs.length), [edgeMap])
  const cmpTrips = cmp.map((id) => tripById.get(id)!).filter(Boolean)
  const openTrip = view.trip ? tripById.get(view.trip)! : null
  const comparing = isCity && cmpOpen && cmpTrips.length > 0
  // 选中的路段在当前筛选里可能没有，回退到全部帖子统计的那一条
  const openEdge = view.edge ? edgeMap.get(view.edge) ?? allEdges.get(view.edge) ?? null : null

  // —— 城市内图层：地图要画什么 ——
  const routeSpecs = useMemo<RouteSpec[]>(() => {
    if (!isCity) return []
    if (comparing) return cmpTrips.map((t, k) => ({ trip: t, color: palette.compare[k], bend: [0.1, -0.12, 0.22][k], width: 2.4 }))
    const t = openTrip ?? (hoverTrip ? tripById.get(hoverTrip)! : null)
    return t ? [{ trip: t, color: palette.accent, bend: 0.14, width: openTrip ? 2.6 : 2 }] : []
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCity, comparing, cmp, openTrip, hoverTrip, palette])

  const highlight = useMemo(() => {
    const m = new Map<string, string>()
    if (comparing) {
      cmpTrips.forEach((t, k) => t.route.forEach((p) => { if (!m.has(p)) m.set(p, palette.compare[k]) }))
    } else if (openTrip) {
      openTrip.route.forEach((p) => m.set(p, palette.accent))
    } else if (hoverTrip) {
      tripById.get(hoverTrip)!.route.forEach((p) => m.set(p, palette.accent))
    }
    if (hoverPlace) m.set(hoverPlace, m.get(hoverPlace) ?? palette.accent)
    return m
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comparing, cmp, openTrip, hoverTrip, hoverPlace, palette])

  const activePlaces = useMemo(() => {
    if (view.tab === 'places' && !view.place) return new Set(placeRows.map((r) => r.place.id))
    if (openTrip && !comparing) return openTrip.mentions
    return null
  }, [view, placeRows, openTrip, comparing])

  // —— 城际图层：高亮哪些路段和城市 ——
  const litEdges = useMemo(() => {
    const s = new Set<string>()
    const t = openTrip ?? (hoverTrip ? tripById.get(hoverTrip) : null)
    if (t) tripTransit.get(t.id)!.edges.forEach((k) => s.add(k))
    if (view.city && !t) for (const e of edgeMap.values()) if (e.a === view.city || e.b === view.city) s.add(e.key)
    return s
  }, [openTrip, hoverTrip, view.city, edgeMap])
  const litCities = useMemo(() => {
    const s = new Set<string>()
    for (const k of [...litEdges, view.edge, hoverEdge]) if (k) k.split('~').forEach((a) => s.add(a))
    if (view.city) s.add(view.city)
    return s
  }, [litEdges, view.edge, hoverEdge, view.city])

  // —— 视野 ——
  const dayFocus = useMemo(
    () => (view.layer === 'plan' && plan && view.day != null ? dayFocusInfo(plan, view.day, picked, view.rt) : null),
    [view.layer, view.day, picked, view.rt],
  )
  const activeRouteSig = useMemo(() => {
    if (!plan || view.day == null) return ''
    const d = plan.days.find((x) => x.day === view.day)
    if (!d) return ''
    const { route, tierKey } = routeOf(d, view.rt)
    return `${route.id}.${tierKey}`
  }, [view.day, view.rt])

  const focus = useMemo<Focus | null>(() => {
    // 城市内图层只框北海道的地点；只写了大阪、羽田的帖子不移动地图
    const at = (ids: Iterable<string>) => [...ids].map((id) => placeById.get(id)).filter((p) => p && onCityMap(p)).map((p) => p!.at)
    const areasAt = (ids: Iterable<string>) => [...ids].map((a) => areaAnchor.get(a)).filter((x): x is [number, number] => !!x)
    if (isFocus && plan && focusCityObj && focusDayNum != null) {
      const pts: [number, number][] = []
      const push = (id?: string) => { const p = id ? placeById.get(id) : null; if (p && !p.offmap) pts.push(p.at) }
      push(focusCityObj.stay)
      if (view.ftab === 'swap') for (const sp of focusExploreFiltered) pts.push(sp.place.at)
      else if (view.ftab === 'eat') for (const er of focusEateryRows) if (!er.place.offmap) pts.push(er.place.at)
      else for (const n of focusTl?.nodes ?? []) if (!n.skipped && n.place && !n.place.offmap) pts.push(n.place.at)
      // 落地那天机场离住的城市几十公里（关西机场到堂岛 37km）：机场点照样画，
      // 但取景以当晚住处为中心，太远的点（机场）不参与框视野，不然城市被缩成一个点
      const stayPlace = focusCityObj.stay ? placeById.get(focusCityObj.stay) : null
      let fitPts = pts
      if (stayPlace && pts.length > 1) {
        const near = pts.filter((pt) => distMeters(pt, stayPlace.at) <= 25000)
        if (near.length >= 2) fitPts = near
      }
      return { key: `fc:${focusCityObj.id}:${focusDayNum}:${view.ftab}:${activeRouteSig}:${sceneTag}`, pts: fitPts, mode: 'fit', maxZoom: 13.8 }
    }
    if (view.layer === 'plan') {
      if (!plan) return null
      if (view.day != null && dayFocus) {
        const pts = mapScope === 'city' && dayFocus.isWide ? dayFocus.city : dayFocus.all
        return { key: `pd:${view.day}:${activeRouteSig}:${mapScope}`, pts, mode: 'fit', maxZoom: mapScope === 'city' ? 13.4 : 12.5 }
      }
      // 全程只框北海道：北海道以外的那几天点进去再飞过去
      return { key: 'pa', pts: mainStops(plan, picked, view.rt).filter((x) => areaById.get(placeById.get(x.id)!.area)?.region).map((x) => x.at), mode: 'fit' }
    }
    if (isCity) {
      // 点地图上的单个地点：不缩放；从列表里点开的，只在它不在视野里时平移过去
      if (view.place) return { key: `p:${view.place}`, pts: at([view.place]), mode: 'reveal' }
      if (comparing) return { key: `c:${cmp.join()}`, pts: at(cmpTrips.flatMap((t) => t.route)), mode: 'fit' }
      if (openTrip) return { key: `t:${openTrip.id}`, pts: at(openTrip.route.length ? openTrip.route : openTrip.mentions), mode: 'fit' }
      return null
    }
    if (view.edge) return { key: `e:${view.edge}`, pts: areasAt(view.edge.split('~')), mode: 'reveal' }
    if (view.city) return { key: `a:${view.city}`, pts: areasAt([view.city]), mode: 'reveal' }
    if (openTrip) return { key: `xt:${openTrip.id}`, pts: areasAt(tripTransit.get(openTrip.id)!.chain), mode: 'reveal' }
    return null
    // eslint-disable-next-line react-hooks/exhaustive-deps
    // 换备选不移动地图，免得一直跳；换路线、切换聚焦范围或专注 Tab 时重新对焦
  }, [isFocus, focusCityObj?.id, focusDayNum, view.ftab, sceneTag, isCity, view.layer, view.day, activeRouteSig, mapScope, view.place, view.edge, view.city, comparing, cmp, openTrip])
  const mapFocus = pinFocus ?? (pickedOnMap ? null : focus)

  const padding = narrow
    ? { left: 20, right: 20, top: isFocus ? 96 : 66, bottom: sheet === 'min' ? (isFocus ? 128 : 88) : Math.round(window.innerHeight * 0.52) }
    : { left: 470, right: view.layer === 'plan' && view.book ? 500 : 40, top: isFocus ? 96 : 70, bottom: comparing ? Math.round(window.innerHeight * 0.48) : 40 }

  const pickPlace = (id: string, fromMap = false) => go({ place: id }, fromMap)
  const maxN = placeRows[0]?.n ?? 1

  let panel: React.ReactNode
  const planDay = plan && view.day != null ? plan.days.find((d) => d.day === view.day) ?? null : null
  const peekTop = (view.layer === 'plan' || isFocus) && peekStack.length > 0 ? peekStack[peekStack.length - 1] : null
  if (isFocus && plan && focusCityObj && focusDayNum != null) {
    const toTrip = (id: string) => pushPeek({ kind: 'trip', id })
    const toPlace = (id: string) => pushPeek({ kind: 'place', id })
    const retLabel = `回到${focusCityObj.name}`
    if (peekTop) {
      const popPeek = () => setPeekStack((cur) => {
        const next = cur.slice(0, -1)
        const top = next[next.length - 1]
        setPinnedPlace(top?.kind === 'place' ? top.id : null)
        return next
      })
      const backLabel = peekStack.length > 1 ? '上一页' : retLabel
      const inner = peekTop.kind === 'place' && placeAgg.has(peekTop.id) ? (
        <PlaceDetail
          key={`pk-p-${peekTop.id}`} id={peekTop.id} inScope={new Set(trips.map((t) => t.id))}
          onBack={popPeek} onTrip={toTrip} onPlace={toPlace} backLabel={backLabel}
        />
      ) : peekTop.kind === 'trip' && tripById.has(peekTop.id) ? (
        <TripDetail
          key={`pk-t-${peekTop.id}`} t={tripById.get(peekTop.id)!}
          onBack={popPeek} onPlace={toPlace} onHoverPlace={setHoverStay}
          onCompare={() => toggleCmp(peekTop.id)} compareSlot={cmp.indexOf(peekTop.id)} compareFull={cmp.length >= 3}
          backLabel={backLabel}
        />
      ) : null
      panel = (
        <div className="peek-wrap">
          {peekStack.length > 1 && (
            <div className="peek-crumb">
              <span>小红书调研详情</span>
              <button className="link" onClick={() => { setPeekStack([]); setPinnedPlace(null) }}>✕ {retLabel}</button>
            </div>
          )}
          {inner}
        </div>
      )
    } else {
      panel = (
        <CityFocusPanel
          plan={plan} cities={allFocusCities} city={focusCityObj} day={focusDayNum} tab={view.ftab}
          picked={picked} sel={view.rt} blizzard={blizzard} sceneTag={sceneTag}
          clock={clock} simIso={simIso} userLoc={userLoc} gpsOn={gpsOn} gpsError={gpsError}
          pinnedPlace={pinnedPlace} pinnedRide={pinnedRide}
          exploreSpots={focusExploreFiltered} eateries={focusEateryRows}
          tl={focusTl} openMeal={openMeal} onOpenMeal={setOpenMeal}
          onPickMeal={prog.pickMeal}
          onCity={(cid) => enterFocus(cid)}
          onDay={(dn) => { setPinFocus(null); setPinnedPlace(null); setPinnedRide(null); go({ day: dn }) }}
          onTab={(t) => { setPinFocus(null); go({ ftab: t }) }}
          onBlizzard={() => setBlizzard((v) => !v)}
          onSceneTag={(t) => { setPinFocus(null); setSceneTag(t) }}
          onSim={setSimIso}
          onToggleGps={() => setGpsOn((v) => !v)}
          onRoute={(s) => { setPinFocus(null); go(setRoute(view, focusDayNum, s)) }}
          onPickAlt={(spot, k) => go({ alt: pickAlt(view.alt, spot, k) })}
          onToggleVisited={prog.toggleVisited}
          onToggleSkipped={prog.toggleSkipped}
          onApplySwap={prog.applySwap}
          onLocatePlace={locatePlace}
          onLocateRide={locateRide}
          onHoverPlace={setHoverStay}
          onHoverRide={setHoverRide}
          onPeekPlace={toPlace}
          onPeekTrip={toTrip}
          onShowBigJa={setBigJa}
          onExitFocus={() => go({ layer: 'plan', day: focusDayNum })}
        />
      )
    }
  } else if (view.layer === 'plan') {
    const toTrip = (id: string) => pushPeek({ kind: 'trip', id })
    const toPlace = (id: string) => pushPeek({ kind: 'place', id })
    const dayReturnLabel = planDay ? `回到 D${planDay.day}` : '回到全程'
    if (peekTop) {
      const popPeek = () => setPeekStack((cur) => {
        const next = cur.slice(0, -1)
        const top = next[next.length - 1]
        setPinnedPlace(top?.kind === 'place' ? top.id : null)
        return next
      })
      const backLabel = peekStack.length > 1 ? '上一页' : dayReturnLabel
      const inner = peekTop.kind === 'place' && placeAgg.has(peekTop.id) ? (
        <PlaceDetail
          key={`pk-p-${peekTop.id}`} id={peekTop.id} inScope={new Set(trips.map((t) => t.id))}
          onBack={popPeek} onTrip={toTrip} onPlace={toPlace} backLabel={backLabel}
        />
      ) : peekTop.kind === 'trip' && tripById.has(peekTop.id) ? (
        <TripDetail
          key={`pk-t-${peekTop.id}`} t={tripById.get(peekTop.id)!}
          onBack={popPeek} onPlace={toPlace} onHoverPlace={setHoverStay}
          onCompare={() => toggleCmp(peekTop.id)} compareSlot={cmp.indexOf(peekTop.id)} compareFull={cmp.length >= 3}
          backLabel={backLabel}
        />
      ) : null
      panel = (
        <div className="peek-wrap">
          {peekStack.length > 1 && (
            <div className="peek-crumb">
              <span>小红书调研详情</span>
              <button className="link" onClick={() => { setPeekStack([]); setPinnedPlace(null) }}>✕ {dayReturnLabel}</button>
            </div>
          )}
          {inner}
        </div>
      )
    } else if (!plan) panel = <p className="empty">atlas/plans 里还没有建议路线。</p>
    else if (planDay) {
      panel = (
        <PlanDayDetail
          key={planDay.day} plan={plan} d={planDay} picked={picked} sel={view.rt}
          pinnedPlace={pinnedPlace} pinnedRide={pinnedRide}
          focusCityName={dayFocus?.isWide ? dayFocus.cityName : null}
          mapScope={mapScope} onToggleScope={() => { setPinFocus(null); setMapScope((s) => (s === 'city' ? 'all' : 'city')) }}
          onEnterFocus={(() => {
            const stayArea = planDay.stay ? placeById.get(planDay.stay)?.area : null
            const fc = stayArea && focusCityById.has(stayArea) ? stayArea : allFocusCities.find((c) => c.days.includes(planDay.day))?.id
            return fc ? () => enterFocus(fc, planDay.day) : undefined
          })()}
          onBack={() => go({ day: null })} onDay={(d) => go({ day: d })}
          onPick={(spot, k) => { setHoverAlt(null); go({ alt: pickAlt(view.alt, spot, k) }) }} onPreview={setHoverAlt}
          onRoute={(s) => { setHoverAlt(null); setPinFocus(null); go(setRoute(view, planDay.day, s)) }}
          onHoverPlace={setHoverStay} onHoverRide={setHoverRide} onHoverEatery={setHoverEatery}
          onLocatePlace={locatePlace} onLocateRide={locateRide}
          onPlace={toPlace}
        />
      )
    } else {
      panel = (
        <PlanOverview
          plan={plan} picked={picked} sel={view.rt} day={hoverDay}
          onDay={(d) => go({ day: d })} onHoverDay={setHoverDay}
          onReset={() => go({ alt: [], rt: new Map() })} onBookings={() => go({ book: true })}
          todoLeft={(plan.todos ?? []).filter((t) => !todo.done.has(t.id)).length}
        />
      )
    }
  } else if (isCity) {
    const backLabel = view.trip ? '回到帖子' : view.tab === 'places' ? '全部地点' : '全部帖子'
    if (view.place) {
      panel = <PlaceDetail key={view.place} id={view.place} inScope={inScope} onBack={() => go({ place: null })} onTrip={(id) => go({ trip: id, place: null })} onPlace={pickPlace} backLabel={backLabel} />
    } else if (openTrip) {
      panel = (
        <TripDetail
          key={openTrip.id} t={openTrip}
          onBack={() => go({ trip: null })} onPlace={pickPlace} onHoverPlace={setHoverPlace}
          onCompare={() => toggleCmp(openTrip.id)} compareSlot={cmp.indexOf(openTrip.id)} compareFull={cmp.length >= 3}
          onTransit={tripTransit.get(openTrip.id)!.chain.length > 1 ? () => go({ layer: 'transit', place: null }) : undefined}
        />
      )
    } else if (view.tab === 'trips') {
      panel = (
        <>
          <TripFilters f={tf} set={setTf} count={filtered.length} />
          <div className="cards">
            {filtered.map((t) => (
              <TripCard
                key={t.id} t={t}
                compareSlot={cmp.indexOf(t.id)} compareFull={cmp.length >= 3}
                onOpen={() => go({ trip: t.id })}
                onCompare={() => toggleCmp(t.id)}
                onHover={(on) => setHoverTrip(on ? t.id : null)}
              />
            ))}
            {filtered.length === 0 && <p className="empty">没有符合条件的帖子。</p>}
          </div>
        </>
      )
    } else {
      panel = (
        <>
          <PlaceFilters f={pf} set={setPf} count={placeRows.length} />
          {inScope.size < trips.length && <p className="scope-note">只统计「帖子」页筛选后的 {inScope.size} 篇</p>}
          <PlaceList rows={placeRows} max={maxN} onPick={(id) => pickPlace(id)} onHover={setHoverPlace} />
        </>
      )
    }
  } else {
    const backLabel = view.trip ? '回到帖子' : view.city && view.edge ? '回到城市' : view.ttab === 'edges' ? '全部路段' : '全部帖子'
    const back = () => {
      if (view.edge) go({ edge: null })
      else if (view.city) go({ city: null })
      else go({ trip: null })
    }
    if (openEdge) {
      panel = <EdgeDetail key={openEdge.key} e={openEdge} onBack={back} backLabel={backLabel} onTrip={(id) => go({ trip: id, edge: null, city: null })} onCity={(id) => go({ city: id, edge: null })} />
    } else if (view.city) {
      panel = <CityDetail key={view.city} id={view.city} edges={edgeList} onBack={back} backLabel={view.trip ? '回到帖子' : view.ttab === 'edges' ? '全部路段' : '全部帖子'} onEdge={(k) => go({ edge: k })} onHoverEdge={setHoverEdge} />
    } else if (openTrip) {
      panel = (
        <TransitTrip
          key={openTrip.id} t={openTrip}
          onBack={() => go({ trip: null })} backLabel={view.ttab === 'edges' ? '全部路段' : '全部帖子'}
          onEdge={(k) => go({ edge: k })} onHoverEdge={setHoverEdge}
          onFull={() => go({ layer: 'city' })}
        />
      )
    } else if (view.ttab === 'trips') {
      panel = (
        <>
          <TransitFilters f={xf} set={setXf} count={transitList.length} unit="篇" />
          <div className="cards">
            {transitList.map((t) => <TransitCard key={t.id} t={t} onOpen={() => go({ trip: t.id })} onHover={(on) => setHoverTrip(on ? t.id : null)} />)}
            {transitList.length === 0 && <p className="empty">没有符合条件的帖子。</p>}
          </div>
        </>
      )
    } else {
      panel = (
        <>
          <TransitFilters f={xf} set={setXf} count={edgeList.length} unit="段" />
          <EdgeList edges={edgeList} onPick={(k) => go({ edge: k })} onHover={setHoverEdge} />
        </>
      )
    }
  }

  const showTabs = view.layer === 'plan' || isFocus ? false : isCity ? !view.trip && !view.place : !view.trip && !view.edge && !view.city
  const cycleSheet = () => setSheet((s) => (s === 'mid' ? 'max' : s === 'max' ? 'min' : 'mid'))

  return (
    <XhsConfirmProvider>
    <div className={`app ${narrow ? 'narrow' : ''} sheet-${sheet} ${comparing ? 'comparing' : ''} ${isFocus ? 'in-focus' : ''} ${blizzard && isFocus ? 'in-blizzard' : ''}`}>
      <MapView
        palette={palette}
        layer={view.layer}
        areaNames={areaNames}
        padding={padding}
        focus={mapFocus}
        overview={!openTrip && !view.place && !comparing}
        trips={filtered}
        routeSpecs={routeSpecs}
        dimCorridors={!!openTrip || comparing}
        elems={elems}
        activePlaces={activePlaces}
        highlight={highlight}
        selectedPlace={view.place}
        onPickPlace={(id) => pickPlace(id, true)}
        onHoverPlace={setHoverPlace}
        edges={edgeList}
        selectedEdge={view.edge}
        hoverEdge={hoverEdge}
        litEdges={litEdges}
        litCities={litCities}
        selectedCity={view.city}
        onPickEdge={(k) => go({ edge: k }, true)}
        onHoverEdge={setHoverEdge}
        onPickCity={(id) => go({ city: id, edge: null }, true)}
        plan={plan}
        planDay={view.day ?? hoverDay}
        planPicked={picked}
        planPreview={hoverAlt}
        planHover={hoverStay ?? pinnedPlace}
        planRide={hoverRide ?? pinnedRide}
        planSel={view.rt}
        planEatery={hoverEatery ?? pinnedPlace}
        onPickPlanDay={(d) => go({ day: d }, true)}
        onPickPlanPlace={(id) => {
          // 觅食页：点地图上的店只是选中它（列表滚过去、地图高亮），不跳走
          if (isFocus && view.ftab === 'eat') { setPinnedPlace((cur) => (cur === id ? null : id)); setPinnedRide(null); return }
          pushPeek({ kind: 'place', id }, true)
        }}
        focusOpts={focusGeoOpts}
        userLoc={userLoc}
      />

      {isFocus && plan && focusCityObj && focusDayNum != null ? (
        <CityFocusTopBar
          plan={plan} cities={allFocusCities} city={focusCityObj} day={focusDayNum}
          blizzard={blizzard} clock={clock} simIso={simIso} gpsOn={gpsOn} gpsError={gpsError}
          onCity={(cid) => enterFocus(cid)}
          onDay={(dn) => { setPinFocus(null); setPinnedPlace(null); setPinnedRide(null); go({ day: dn }) }}
          onBlizzard={() => setBlizzard((v) => !v)}
          onSim={setSimIso}
          onToggleGps={() => setGpsOn((v) => !v)}
          onExitFocus={() => go({ layer: 'plan', day: focusDayNum })}
        />
      ) : (
        <header className="masthead">
          <div className="brand">
            <h1>雪国手帖</h1>
            <span>北海道 · {trips.length} 篇小红书攻略 · {placeAgg.size} 个地点</span>
          </div>
          <div className="mast-actions">
            {plan && allFocusCities.length > 0 && (
              <button className="pill focus-go" onClick={() => enterFocus(planDay?.stay ? placeById.get(planDay.stay)?.area : undefined, planDay?.day)}>
                城市专注
              </button>
            )}
            {view.layer === 'plan' && plan?.todos && (
              <button className={`pill ${view.book ? 'on' : ''}`} onClick={() => go({ book: !view.book })} aria-pressed={view.book}>
                预订 · 待办
                {(() => { const n = plan.todos!.filter((t) => !todo.done.has(t.id)).length; return n > 0 ? <i className="count-badge">{n}</i> : null })()}
              </button>
            )}
            {isCity && cmpTrips.length > 0 && !cmpOpen && (
              <button className="pill" onClick={() => setCmpOpen(true)}>
                对比 {cmpTrips.map((_, k) => <i key={k} style={{ background: palette.compare[k] }} />)} {cmpTrips.length}
              </button>
            )}
            {sealed() && (
              <button className="pill icon" onClick={() => { forget(); location.reload() }} aria-label="锁上：这台设备不再记住密码" title="锁上">
                <svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden>
                  <rect x="3" y="7" width="10" height="7" rx="1.5" />
                  <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
                </svg>
              </button>
            )}
            <button className="pill icon" onClick={toggle} aria-label={theme === 'dark' ? '切换到雪地主题' : '切换到蓝调主题'} title={theme === 'dark' ? '雪地' : '蓝调时刻'}>
              {theme === 'dark' ? (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
                  <circle cx="8" cy="8" r="3" />
                  <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" />
                </svg>
              ) : (
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden>
                  <path d="M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1Z" />
                </svg>
              )}
            </button>
          </div>
        </header>
      )}

      <aside className={`panel ${isFocus ? 'focus-panel' : ''}`} aria-label="内容面板">
        {narrow && (
          <div className="sheet-bar">
            <button className="sheet-handle" onClick={cycleSheet} aria-label="切换面板高度"><i /></button>
            <div className="sheet-snaps" role="group" aria-label="视图切换">
              <button className={sheet === 'min' ? 'on' : ''} onClick={() => setSheet('min')}>地图</button>
              <button className={sheet === 'mid' ? 'on' : ''} onClick={() => setSheet('mid')}>半屏</button>
              <button className={sheet === 'max' ? 'on' : ''} onClick={() => setSheet('max')}>手册</button>
            </div>
          </div>
        )}
        {!isFocus && (
          <div className="layer-switch" role="radiogroup" aria-label="图层">
            {LAYERS.map((l) => (
              <button key={l} role="radio" aria-checked={view.layer === l} className={view.layer === l ? 'on' : ''} onClick={() => switchLayer(l)}>
                {LAYER_LABEL[l]}
              </button>
            ))}
          </div>
        )}
        {showTabs && (
          <nav className="tabs" role="tablist">
            {isCity ? <>
              <button role="tab" aria-selected={view.tab === 'trips'} className={view.tab === 'trips' ? 'on' : ''} onClick={() => go({ tab: 'trips' })}>
                帖子 <small>{filtered.length}</small>
              </button>
              <button role="tab" aria-selected={view.tab === 'places'} className={view.tab === 'places' ? 'on' : ''} onClick={() => go({ tab: 'places' })}>
                地点 <small>{placeRows.length}</small>
              </button>
            </> : <>
              <button role="tab" aria-selected={view.ttab === 'trips'} className={view.ttab === 'trips' ? 'on' : ''} onClick={() => go({ ttab: 'trips' })}>
                帖子 <small>{transitList.length}</small>
              </button>
              <button role="tab" aria-selected={view.ttab === 'edges'} className={view.ttab === 'edges' ? 'on' : ''} onClick={() => go({ ttab: 'edges' })}>
                路段 <small>{edgeList.length}</small>
              </button>
            </>}
          </nav>
        )}
        <div className="panel-scroll" ref={scrollRef}>{panel}</div>
        {isFocus && !peekTop && (
          <CityFocusTabs tab={view.ftab} blizzard={blizzard} onTab={(t) => { setPinFocus(null); go({ ftab: t }) }} />
        )}
      </aside>

      {isFocus && (
        <div className="f-map-ctrls">
          <button className={`pill icon ${gpsOn ? 'on' : ''}`} onClick={() => setGpsOn((v) => !v)} title={gpsOn ? '关掉 GPS 定位' : '打开 GPS 定位'} aria-label="GPS 定位" aria-pressed={gpsOn}>
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
              <circle cx="8" cy="8" r="4.6" />
              <circle cx="8" cy="8" r="1.6" fill="currentColor" stroke="none" />
              <path d="M8 1v2M8 13v2M1 8h2M13 8h2" />
            </svg>
          </button>
          <button className="pill icon" onClick={toggle} aria-label={theme === 'dark' ? '切换到雪地主题' : '切换到蓝调主题'} title={theme === 'dark' ? '雪地' : '蓝调时刻'}>
            {theme === 'dark' ? (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden>
                <circle cx="8" cy="8" r="3" />
                <path d="M8 1.5v1.6M8 12.9v1.6M1.5 8h1.6M12.9 8h1.6M3.4 3.4l1.1 1.1M11.5 11.5l1.1 1.1M3.4 12.6l1.1-1.1M11.5 4.5l1.1-1.1" />
              </svg>
            ) : (
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" aria-hidden>
                <path d="M13.5 9.6A5.6 5.6 0 0 1 6.4 2.5a5.6 5.6 0 1 0 7.1 7.1Z" />
              </svg>
            )}
          </button>
        </div>
      )}

      {bigJa && <BigJaModal card={bigJa} onClose={() => setBigJa(null)} />}

      {isCity && (
        <div className="elem-bar" role="group" aria-label="地图上显示的元素">
          {ELEMS.map((e) => (
            <Chip key={e} on={elems.has(e)} onClick={() => setElems((cur) => { const n = new Set(cur); if (n.has(e)) n.delete(e); else n.add(e); return n })}>
              <i className={`elem-ic elem-${e}`} aria-hidden />{ELEM_LABEL[e]}
            </Chip>
          ))}
        </div>
      )}

      {view.layer === 'plan' && plan && view.book && (
        <Bookings plan={plan} done={todo.done} onToggle={todo.toggle} onDay={(d) => go({ day: d })} onClose={() => go({ book: false })} />
      )}

      {view.layer === 'plan' && dayFocus?.isWide && dayFocus.cityName && (
        <div className="scope-float">
          <button className="pill" onClick={() => { setPinFocus(null); setMapScope((s) => (s === 'city' ? 'all' : 'city')) }}>
            {mapScope === 'city' ? `聚焦${dayFocus.cityName} · 切到跨城全程` : `跨城全程 · 聚焦${dayFocus.cityName}`}
          </button>
        </div>
      )}

      {view.layer === 'plan' && (
        <div className="legend" aria-hidden>
          <span><i className="lg-line lg-plan" /> 市电·巴士·JR</span>
          <span><i className="lg-line lg-walk" /> 步行</span>
          <span><i className="lg-line lg-plan lg-dash" /> 跨城</span>
          <span><i className="lg-line lg-swap" /> 已换成备选</span>
          {view.day != null && <span><i className="lg-line lg-alt" /> 还可以选的备选</span>}
          {planDay && planDay.routes.some((r) => [r.full, r.lazy].some((t) => t?.slots.some((sl) => sl.stops.some((x) => typeof x !== 'string')))) && <span><i className="lg-skip" /> 可跳过</span>}
          {view.day != null && planDay?.meals?.length ? <span><i className="lg-meal" /> 候选餐厅</span> : null}
          <span><i className="lg-stay" /> 住宿（第几晚）</span>
        </div>
      )}

      {comparing && (
        <div className="cmp-dock">
          <Compare
            list={cmpTrips}
            colors={palette.compare}
            onRemove={toggleCmp}
            onTrip={(id) => go({ trip: id, place: null })}
            onPlace={(id) => pickPlace(id)}
            onHoverPlace={setHoverPlace}
            onClose={() => setCmpOpen(false)}
          />
        </div>
      )}

      {isCity && !openTrip && !view.place && !comparing && (
        <div className="legend" aria-hidden>
          <span><i className="lg-line" /> 线越粗，越多攻略在这一段连着走</span>
          <span><i className="lg-dot" /> 点越大，越多帖子提到</span>
        </div>
      )}
      {view.layer === 'transit' && !view.edge && (
        <div className="legend" aria-hidden>
          <span><i className="lg-line" /> 有帖子写了怎么走</span>
          <span><i className="lg-line lg-dash" /> 只是行程经过</span>
          <span>线越粗，经过的帖子越多 · 点一条线看走法</span>
        </div>
      )}
    </div>
    </XhsConfirmProvider>
  )
}
