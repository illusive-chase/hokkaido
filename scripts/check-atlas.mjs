#!/usr/bin/env node
// 校验 atlas/ 里的整理数据：字段是否合法、引用的地点和区域是否存在。
// 单独运行：node scripts/check-atlas.mjs
import { readFile, readdir } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { join } from 'node:path'

const ATLAS = new URL('../atlas', import.meta.url).pathname
const KINDS = new Set(['itinerary', 'daytrip', 'pilgrimage', 'guide', 'review', 'question'])
const PLACE_KINDS = new Set(['town', 'sight', 'station', 'airport', 'food', 'stay'])
const TONES = new Set(['good', 'warn', 'meh', 'info'])
const FROM = new Set(['post', 'comment', 'editor'])
const TRIP_KEYS = new Set(['read', 'topics', 'kind', 'summary', 'days', 'when', 'season', 'bases', 'in', 'out', 'style', 'budget', 'partial', 'commercial', 'plan', 'photos', 'notes', 'tips', 'ratings', 'legs'])
const TOPIC_KEYS = new Set(['id', 'name', 'alias', 'hint', 'areas', 'tips', 'kinds', 'themes', 'match', 'legs', 'allTips'])
const MODES = new Set(['jr', 'bus', 'shuttle', 'car', 'charter', 'tour', 'flight', 'taxi'])
/** 建议路线的每日交通还可以写市电、地铁、缆车 */
const RIDE_MODES = new Set([...MODES, 'tram', 'subway', 'ropeway'])
const LEG_KEYS = new Set(['between', 'day', 'mode', 'how', 'time', 'cost', 'from', 'notes'])
const SLOTS = new Set(['am', 'pm', 'eve'])
const ALT_KINDS = new Set(['snow', 'cloud', 'nosnow', 'sunny', 'makeup', 'rest'])
// 建议路线里细到地点、每套路线、每顿饭的字段
// slots、rides 是旧写法，下面单独报错
const DAY_KEYS = new Set(['day', 'date', 'title', 'short', 'stay', 'stayNote', 'stayRefs', 'stayLinks', 'stayBooking', 'move', 'routes', 'meals', 'alts', 'slots', 'rides'])
const ROUTE_KEYS = new Set(['id', 'name', 'style', 'full', 'lazy', 'refs', 'links'])
const TIER_KEYS = new Set(['note', 'slots', 'rides'])
const SLOT_KEYS = new Set(['slot', 'time', 'short', 'title', 'stops', 'via', 'text', 'refs', 'links', 'booking', 'alts'])
const ALT_KEYS = new Set(['kind', 'if', 'short', 'title', 'from', 'stops', 'text', 'refs', 'links'])
const STOP_KEYS = new Set(['id', 'need', 'stay', 'at', 'why', 'note', 'reviews', 'ifSkip'])
const RIDE_KEYS = new Set(['from', 'to', 'mode', 'time', 'what', 'chips', 'steps', 'refs', 'snow'])
const HOWTO_KEYS = new Set(['id', 'area', 'mode', 'title', 'chips', 'steps', 'refs', 'links'])
const SNOW_KEYS = new Set(['act', 'mode', 'to', 'text', 'refs', 'links'])
const SNOW_ACTS = new Set(['swap', 'cancel', 'divert'])
const MEALS = new Set(['breakfast', 'lunch', 'snack', 'dinner'])
const MEAL_KEYS = new Set(['meal', 'label', 'time', 'near', 'routes', 'tiers', 'altOnly', 'note', 'options'])
const TIER_IDS = new Set(['full', 'lazy'])
const EATERY_KEYS = new Set(['place', 'name', 'cuisine', 'price', 'hours', 'closed', 'queue', 'book', 'check', 'reserve', 'tel', 'verdict', 'pros', 'cons', 'reviews', 'status', 'booking', 'note', 'refs', 'links'])
const REVIEW_FROM = new Set(['post', 'comment', 'editor'])
const BOOK_WAYS = new Set(['tablecheck', 'tabelog', 'omakase', 'web', 'tel', 'none'])
const EATERY_STATUS = new Set(['option', 'pick', 'booked'])
/** 公共交通：这几种每段都要写暴雪停运时怎么办 */
const SNOW_MODES = new Set(['jr', 'bus', 'tram', 'subway', 'ropeway'])

const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'))

export async function validate() {
  const out = []
  const { areas, regions, themes } = await readJson(join(ATLAS, 'areas.json'))
  const areaIds = new Set(areas.map((a) => a.id))
  const away = new Set(areas.filter((a) => a.region === null).map((a) => a.id))
  const regionIds = new Set(regions.map((r) => r.id))
  const themeSet = new Set(themes)
  for (const a of areas) if (a.region !== null && !regionIds.has(a.region)) out.push(`区域 ${a.id}：未知大区 ${a.region}`)

  const places = new Map()
  for (const f of (await readdir(join(ATLAS, 'places'))).filter((f) => f.endsWith('.json'))) {
    for (const p of await readJson(join(ATLAS, 'places', f))) {
      const at = `places/${f} ${p.id}`
      if (places.has(p.id)) out.push(`${at}：id 重复`)
      places.set(p.id, p)
      if (!PLACE_KINDS.has(p.kind)) out.push(`${at}：kind 不合法 ${p.kind}`)
      if (!areaIds.has(p.area)) out.push(`${at}：未知区域 ${p.area}`)
      // 北海道的地点要在北海道范围内；北海道以外、要画在地图上的要在日本范围内；offmap 的不画，只要求是一对数字
      const [x, y] = Array.isArray(p.at) ? p.at : []
      const box = p.offmap ? null : away.has(p.area) ? [122, 154, 24, 46] : [139, 146, 35, 46]
      if (!Array.isArray(p.at) || p.at.length !== 2 || typeof x !== 'number' || typeof y !== 'number' || (box && (x < box[0] || x > box[1] || y < box[2] || y > box[3]))) out.push(`${at}：坐标不对 ${p.at}`)
      for (const t of p.themes ?? []) if (!themeSet.has(t)) out.push(`${at}：未知主题 ${t}`)
    }
  }

  // 主题：地方主题按区域分，北海道的每个区域都要归到一个地方主题里，免得新区域的帖子没处归
  const topicIds = new Set()
  const topicPath = join(ATLAS, 'topics.json')
  if (!existsSync(topicPath)) out.push('缺 atlas/topics.json')
  else {
    const tp = await readJson(topicPath)
    const owner = new Map()
    for (const [type, list] of [['place', tp.places ?? []], ['subject', tp.subjects ?? []]]) for (const t of list) {
      const at = `topics.json ${t.id}`
      if (!/^[a-z][a-z0-9-]*$/.test(t.id ?? '') || topicIds.has(t.id)) out.push(`${at}：id 应是不重复的英文短名`)
      topicIds.add(t.id)
      if (!t.name) out.push(`${at}：缺 name`)
      for (const k of Object.keys(t)) if (!TOPIC_KEYS.has(k)) out.push(`${at}：未知字段 ${k}`)
      if (t.match) try { new RegExp(t.match) } catch { out.push(`${at}：match 不是合法的正则`) }
      for (const k of t.kinds ?? []) if (!PLACE_KINDS.has(k)) out.push(`${at}：kinds 里的未知地点类型 ${k}`)
      for (const th of t.themes ?? []) if (!themeSet.has(th)) out.push(`${at}：themes 里的未知主题 ${th}`)
      if (type === 'place') {
        if (!t.areas?.length) out.push(`${at}：地方主题要写 areas`)
        for (const a of t.areas ?? []) {
          if (!areaIds.has(a)) out.push(`${at}：未知区域 ${a}`)
          else if (owner.has(a)) out.push(`${at}：区域 ${a} 已经归在 ${owner.get(a)} 下面`)
          owner.set(a, t.id)
        }
      } else if (t.areas) out.push(`${at}：专题不按区域分，不要写 areas`)
    }
    for (const a of areas) if (a.region !== null && !owner.has(a.id)) out.push(`topics.json：北海道的区域 ${a.id} 没有归到任何地方主题`)
  }

  const sources = existsSync(join(ATLAS, 'sources.json')) ? await readJson(join(ATLAS, 'sources.json')) : {}
  const place = (at, id) => { if (!places.has(id)) out.push(`${at}：未知地点 ${id}`) }
  for (const f of (await readdir(join(ATLAS, 'trips'))).filter((f) => f.endsWith('.json'))) {
    const id = f.slice(0, -5)
    const t = await readJson(join(ATLAS, 'trips', f))
    const at = `trips/${id}`
    if (!/^[0-9a-f]{24}$/.test(id)) out.push(`${at}：文件名应是 24 位笔记 ID`)
    if (!sources[id]) out.push(`${at}：sources.json 里没有这篇（先运行 npm run data）`)
    for (const k of Object.keys(t)) if (!TRIP_KEYS.has(k)) out.push(`${at}：未知字段 ${k}`)
    if (!KINDS.has(t.kind)) out.push(`${at}：kind 不合法 ${t.kind}`)
    if (!t.summary) out.push(`${at}：缺 summary`)
    if (!t.topics?.length) out.push(`${at}：缺 topics（atlas/topics.json 里的主题 id，至少一个）`)
    for (const x of t.topics ?? []) if (!topicIds.has(x)) out.push(`${at}：topics 里的未知主题 ${x}`)
    if (new Set(t.topics ?? []).size !== (t.topics ?? []).length) out.push(`${at}：topics 有重复`)
    if (t.read && (!/^\d{4}-\d{2}-\d{2}$/.test(t.read.at ?? '') || typeof t.read.comments !== 'number' || typeof t.read.ocr !== 'boolean')) out.push(`${at}：read 应是 { at: YYYY-MM-DD, comments: 数字, ocr: true/false }（用 npm run -s read -- done 写）`)
    for (const b of t.bases ?? []) if (!areaIds.has(b)) out.push(`${at}：bases 里的未知区域 ${b}`)
    if (t.in) place(at, t.in)
    if (t.out) place(at, t.out)
    for (const d of t.plan ?? []) {
      if (typeof d.day !== 'number') out.push(`${at}：plan 每一项需要数字 day`)
      if (d.stay) place(`${at} D${d.day}`, d.stay)
      for (const s of d.stops ?? []) place(`${at} D${d.day}`, s)
    }
    const nImg = sources[id]?.images?.length ?? Infinity
    for (const ph of t.photos ?? []) {
      place(at, ph.place)
      for (const i of ph.img) if (i < 1 || i > nImg) out.push(`${at}：photos 引用了不存在的第 ${i} 张图`)
    }
    for (const n of t.notes ?? []) {
      place(at, n.place)
      if (!TONES.has(n.tone)) out.push(`${at}：notes.tone 不合法 ${n.tone}`)
      if (!FROM.has(n.from)) out.push(`${at}：notes.from 不合法 ${n.from}`)
    }
    for (const n of t.tips ?? []) if (!FROM.has(n.from)) out.push(`${at}：tips.from 不合法 ${n.from}`)
    for (const r of t.ratings ?? []) place(at, r.place)
    for (const [k, l] of (t.legs ?? []).entries()) {
      const lt = `${at} legs[${k}]`
      for (const key of Object.keys(l)) if (!LEG_KEYS.has(key)) out.push(`${lt}：未知字段 ${key}`)
      if (!Array.isArray(l.between) || l.between.length !== 2) { out.push(`${lt}：between 应是两个区域`); continue }
      for (const a of l.between) if (!areaIds.has(a)) out.push(`${lt}：未知区域 ${a}`)
      if (l.between[0] === l.between[1]) out.push(`${lt}：起点和终点是同一个区域 ${l.between[0]}（区域内的交通写进 notes 或 tips）`)
      for (const m of l.mode ?? []) if (!MODES.has(m)) out.push(`${lt}：mode 不合法 ${m}`)
      if (l.from && !FROM.has(l.from)) out.push(`${lt}：from 不合法 ${l.from}`)
      if (l.notes && !l.notes.length) out.push(`${lt}：notes 是空数组，没有就不要写`)
      if (!l.how && !l.notes?.length) out.push(`${lt}：how 和 notes 至少要有一个`)
      for (const n of l.notes ?? []) {
        if (!TONES.has(n.tone)) out.push(`${lt}：notes.tone 不合法 ${n.tone}`)
        if (!FROM.has(n.from)) out.push(`${lt}：notes.from 不合法 ${n.from}`)
        if (!n.text) out.push(`${lt}：notes 缺 text`)
      }
    }
  }
  // 建议路线：地点、帖子出处、交通方式、分支类型都要能对上
  const tripIds = (await readdir(join(ATLAS, 'trips'))).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5))
  // 每篇帖子在 local/img/<id>/ 里有几张图（01.jpg 起），用来校验 steps 里引用的图号
  const LOCAL_IMG = new URL('../local/img', import.meta.url).pathname
  const tripImgs = new Map()
  if (existsSync(LOCAL_IMG)) {
    for (const id of await readdir(LOCAL_IMG)) {
      const dir = join(LOCAL_IMG, id)
      try {
        const files = await readdir(dir)
        tripImgs.set(id, new Set(files.filter((f) => /^\d+\.jpg$/.test(f)).map((f) => Number(f.slice(0, -4)))))
      } catch { /* 不是目录就跳过 */ }
    }
  }
  const ref = (at, r) => { if (tripIds.filter((id) => id.startsWith(r)).length !== 1) out.push(`${at}：出处 ${r} 对不上唯一一篇帖子`) }
  const refs = (at, list) => { for (const r of list ?? []) ref(at, r) }
  const links = (at, list) => {
    for (const l of list ?? []) {
      if (!l.name) out.push(`${at}：links 缺 name`)
      if (!/^https:\/\//.test(l.url ?? '')) out.push(`${at}：links 的 url 应以 https:// 开头 ${l.url}`)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(l.date ?? '')) out.push(`${at}：links 的 date 应写查阅日期 YYYY-MM-DD ${l.date}`)
    }
  }
  const cite = (at, x) => { refs(at, x.refs); links(at, x.links) }
  // 分步指引：一条文字，或者 { text, img, cap, badge }；img 里的图片要能对到帖子上的图
  const BADGES = new Set(['warn', 'ok', 'pay'])
  const steps = (at, list) => {
    if (!Array.isArray(list) || !list.length) { out.push(`${at}：steps 应是非空的数组`); return }
    for (const [i, s] of list.entries()) {
      const st = `${at} steps[${i}]`
      if (typeof s === 'string') { if (!s) out.push(`${st}：不能是空字符串`); continue }
      if (!s || typeof s !== 'object' || Array.isArray(s)) { out.push(`${st}：应是字符串或 { text, img, cap, badge }`); continue }
      for (const k of Object.keys(s)) if (!new Set(['text', 'img', 'cap', 'badge']).has(k)) out.push(`${st}：不认识的字段 ${k}`)
      if (!s.text) out.push(`${st}：缺 text`)
      if (s.badge != null && !BADGES.has(s.badge)) out.push(`${st}：badge 不合法 ${s.badge}`)
      if (s.cap != null && !s.img?.length) out.push(`${st}：写了 cap 却没有 img`)
      if (s.img != null) {
        if (!Array.isArray(s.img) || !s.img.length) out.push(`${st}：img 应是非空数组`)
        else for (const pair of s.img) {
          if (!Array.isArray(pair) || pair.length !== 2) { out.push(`${st}：img 的每一项应是 [帖子 id 前 8 位, 第几张]`); continue }
          const [tid, n] = pair
          if (!Number.isInteger(n) || n < 1) out.push(`${st}：img 的图号要从 1 开始 ${n}`)
          const hits = tripIds.filter((id) => id.startsWith(tid))
          if (hits.length !== 1) out.push(`${st}：img 的出处 ${tid} 对不上唯一一篇帖子`)
          else if (!tripImgs.get(hits[0])?.has(n)) out.push(`${st}：${tid} 没有第 ${n} 张图`)
        }
      }
    }
  }
  const chips = (at, list) => {
    if (list == null) return
    const TONES = new Set(['warn', 'ok', 'pay', 'time'])
    if (!Array.isArray(list) || !list.length) { out.push(`${at}：chips 应是非空数组，没有就不要写`); return }
    for (const c of list) {
      if (!c || typeof c !== 'object') { out.push(`${at}：chips 的每一项应是 { tone, text }`); continue }
      if (!TONES.has(c.tone)) out.push(`${at}：chips.tone 不合法 ${c.tone}`)
      if (!c.text) out.push(`${at}：chips 缺 text`)
    }
  }
  // 评论摘录：{ text, from, refs? }
  const reviews = (at, list) => {
    if (list == null) return
    if (!Array.isArray(list) || !list.length) { out.push(`${at}：reviews 应是非空数组，没有就不要写`); return }
    for (const [i, r] of list.entries()) {
      const rt = `${at} reviews[${i}]`
      if (!r || typeof r !== 'object') { out.push(`${rt}：应是 { text, from, refs? }`); continue }
      for (const k of Object.keys(r)) if (!new Set(['text', 'from', 'refs']).has(k)) out.push(`${rt}：不认识的字段 ${k}`)
      if (!r.text) out.push(`${rt}：缺 text`)
      if (!REVIEW_FROM.has(r.from)) out.push(`${rt}：from 不合法 ${r.from}`)
      refs(rt, r.refs)
    }
  }
  const BOOKING = new Set(['booked', 'pending'])
  const booking = (at, b) => {
    if (!b) return
    if (!BOOKING.has(b.status)) out.push(`${at}：booking.status 应是 booked 或 pending ${b.status}`)
    if (!b.what) out.push(`${at}：booking 缺 what`)
    if (b.free != null && !/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(b.free)) out.push(`${at}：booking.free 应写 YYYY-MM-DD HH:mm ${b.free}`)
  }
  // 联系方式和出处不同，只要求名字和 https 网址
  const contact = (at, list) => { for (const l of list ?? []) if (!l.name || !/^https:\/\//.test(l.url ?? '')) out.push(`${at}：links 要有 name 和 https 网址`) }
  const planDir = join(ATLAS, 'plans')
  for (const f of existsSync(planDir) ? (await readdir(planDir)).filter((f) => f.endsWith('.json')) : []) {
    const p = await readJson(join(planDir, f))
    const at = `plans/${f}`
    for (const k of ['title', 'summary', 'in', 'out', 'prefs', 'rules', 'days']) if (p[k] == null) out.push(`${at}：缺 ${k}`)
    place(at, p.in)
    place(at, p.out)
    for (const g of p.rules ?? []) for (const it of g.items ?? []) cite(`${at} rules`, it)
    const keys = (at, obj, allowed) => { for (const k of Object.keys(obj ?? {})) if (!allowed.has(k)) out.push(`${at}：未知字段 ${k}`) }
    // 地点可以只写 id，也可以写 { id, need, stay?, at?, note?, ifSkip? }
    const stops = (at, list) => {
      if (!Array.isArray(list)) { out.push(`${at}：stops 应是数组`); return }
      for (const s of list) {
        if (typeof s === 'string') { place(at, s); continue }
        const st = `${at} ${s?.id}`
        keys(st, s, STOP_KEYS)
        place(st, s?.id)
        if (s?.need !== 'must' && s?.need !== 'skip') out.push(`${st}：need 应是 must（必去）或 skip（可跳过）${s?.need}`)
        if (s?.at != null && !/^\d{1,2}:\d{2}$/.test(s.at)) out.push(`${st}：at 应写 H:mm ${s.at}`)
        if (s?.why != null && typeof s.why !== 'string') out.push(`${st}：why 应是字符串`)
        reviews(st, s?.reviews)
        if (s?.ifSkip) {
          if (s.need !== 'skip') out.push(`${st}：必去的地点不要写 ifSkip`)
          if (!s.ifSkip.text) out.push(`${st}：ifSkip 缺 text（跳过以后后面怎么顺延）`)
          if (s.ifSkip.instead) place(st, s.ifSkip.instead)
          keys(`${st} ifSkip`, s.ifSkip, new Set(['text', 'instead']))
        }
      }
    }
    const snow = (at, sn) => {
      if (!sn) return
      keys(`${at} snow`, sn, SNOW_KEYS)
      if (!SNOW_ACTS.has(sn.act)) out.push(`${at} snow：act 应是 swap / cancel / divert ${sn.act}`)
      if (!sn.text) out.push(`${at} snow：缺 text`)
      if (sn.act === 'swap' && sn.mode && !RIDE_MODES.has(sn.mode)) out.push(`${at} snow：mode 不合法 ${sn.mode}`)
      if (sn.act !== 'swap' && sn.mode) out.push(`${at} snow：只有 swap 才写 mode`)
      if (sn.act === 'divert' && !sn.to) out.push(`${at} snow：divert 要写 to（改去哪里）`)
      if (sn.act !== 'divert' && sn.to) out.push(`${at} snow：只有 divert 才写 to`)
      if (sn.to) place(`${at} snow`, sn.to)
      cite(`${at} snow`, sn)
    }
    const alt = (dt, a) => {
      keys(`${dt} 分支`, a, ALT_KEYS)
      if (!ALT_KINDS.has(a.kind)) out.push(`${dt}：分支 kind 不合法 ${a.kind}`)
      for (const k of ['if', 'short', 'title', 'text']) if (!a[k]) out.push(`${dt}：分支缺 ${k}`)
      if (a.from) place(dt, a.from)
      stops(dt, a.stops ?? [])
      cite(dt, a)
    }
    // 有几套路线、而且已经细到地点的天（写了取舍或停运预案），公共交通每段都要写停运时怎么办
    const tier = (tt, t, detailed) => {
      if (!t || typeof t !== 'object') { out.push(`${tt}：缺这一档`); return }
      keys(tt, t, TIER_KEYS)
      if (!Array.isArray(t.slots) || !t.slots.length) out.push(`${tt}：slots 不能是空的`)
      for (const s of t.slots ?? []) {
        const st = `${tt} ${s.slot}`
        keys(st, s, SLOT_KEYS)
        if (!SLOTS.has(s.slot)) out.push(`${tt}：slot 不合法 ${s.slot}`)
        for (const k of ['short', 'title', 'text']) if (!s[k]) out.push(`${st}：缺 ${k}`)
        stops(st, s.stops ?? [])
        cite(st, s)
        booking(st, s.booking)
        for (const a of s.alts ?? []) alt(st, a)
      }
      for (const [k, r] of (t.rides ?? []).entries()) {
        const rt = `${tt} rides[${k}]`
        keys(rt, r, RIDE_KEYS)
        place(rt, r.from)
        place(rt, r.to)
        if (!RIDE_MODES.has(r.mode)) out.push(`${rt}：mode 不合法 ${r.mode}`)
        if (!r.what) out.push(`${rt}：缺 what`)
        if (r.steps != null) steps(rt, r.steps)
        chips(rt, r.chips)
        refs(rt, r.refs)
        snow(rt, r.snow)
        if (detailed && SNOW_MODES.has(r.mode) && !r.snow) out.push(`${rt}：细到地点的路线，${r.mode} 这段要写 snow（暴雪停运时怎么办）`)
      }
    }
    for (const [i, d] of (p.days ?? []).entries()) {
      const dt = `${at} D${d.day}`
      if (d.day !== (p.days[0]?.day ?? 1) + i) out.push(`${dt}：day 应该连续`)
      if (d.date != null) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) out.push(`${dt}：date 应写 YYYY-MM-DD ${d.date}`)
        else if (i > 0 && p.days[i - 1].date && Date.parse(d.date) - Date.parse(p.days[i - 1].date) !== 864e5) out.push(`${dt}：date 应该比前一天晚一天 ${d.date}`)
      }
      if (d.stay) place(dt, d.stay)
      refs(dt, d.stayRefs)
      links(dt, d.stayLinks)
      booking(`${dt} 住`, d.stayBooking)
      keys(dt, d, DAY_KEYS)
      if (d.slots || d.rides) out.push(`${dt}：slots 和 rides 要写进 routes[].full / routes[].lazy`)
      if (d.move) {
        keys(`${dt} move`, d.move, new Set(['between', 'mode', 'time', 'how', 'refs', 'links', 'booking', 'snow']))
        for (const a of d.move.between ?? []) if (!areaIds.has(a)) out.push(`${dt} move：未知区域 ${a}`)
        for (const m of d.move.mode ?? []) if (!MODES.has(m)) out.push(`${dt} move：mode 不合法 ${m}`)
        cite(`${dt} move`, d.move)
        booking(`${dt} move`, d.move.booking)
        snow(`${dt} move`, d.move.snow)
      }
      // 几套路线：id 不重复，每套至少有不懒那一档
      if (!Array.isArray(d.routes) || !d.routes.length) out.push(`${dt}：缺 routes（至少一套路线）`)
      const routeIds = new Set()
      const detailed = (d.routes ?? []).some((r) => [r.full, r.lazy].some((t) => t?.slots?.some((s) => [...(s.stops ?? []), ...(s.alts ?? []).flatMap((a) => a.stops ?? [])].some((x) => typeof x === 'object')) || t?.rides?.some((x) => x.snow)))
      for (const r of d.routes ?? []) {
        const rt = `${dt} 路线 ${r.id}`
        keys(rt, r, ROUTE_KEYS)
        if (!/^[a-z][a-z0-9-]*$/.test(r.id ?? '') || routeIds.has(r.id)) out.push(`${rt}：id 应是同一天里不重复的英文短名`)
        routeIds.add(r.id)
        if (!r.name) out.push(`${rt}：缺 name`)
        if (d.routes.length > 1 && !r.style) out.push(`${rt}：有几套路线时，每套写一句 style 说明风格`)
        cite(rt, r)
        tier(`${rt} 不懒`, r.full, detailed)
        if (r.lazy) tier(`${rt} 懒`, r.lazy, detailed)
      }
      for (const a of d.alts ?? []) alt(`${dt} 整天`, a)
      // 每顿饭：候选店的字段齐全，已订的要写 booking
      for (const [k, m] of (d.meals ?? []).entries()) {
        const mt = `${dt} meals[${k}]`
        keys(mt, m, MEAL_KEYS)
        if (!MEALS.has(m.meal)) out.push(`${mt}：meal 应是 breakfast / lunch / snack / dinner ${m.meal}`)
        for (const r of m.routes ?? []) if (!routeIds.has(r)) out.push(`${mt}：routes 里没有这套路线 ${r}`)
        for (const tk of m.tiers ?? []) if (!TIER_IDS.has(tk)) out.push(`${mt}：tiers 应是 full 或 lazy ${tk}`)
        if (m.altOnly != null && !ALT_KINDS.has(m.altOnly)) out.push(`${mt}：altOnly 应是合法的分支类型 ${m.altOnly}`)
        if (!Array.isArray(m.options) || !m.options.length) { out.push(`${mt}：options 不能是空的`); continue }
        if ((m.meal === 'lunch' || m.meal === 'dinner') && m.options.length < 3 && !m.options.some((e) => e.status === 'booked')) out.push(`${mt}：午饭、晚饭至少 3 家候选（已经订好的除外）`)
        const seen = new Set()
        for (const e of m.options) {
          const et = `${mt} ${e.place}`
          keys(et, e, EATERY_KEYS)
          place(et, e.place)
          if (seen.has(e.place)) out.push(`${et}：同一顿饭里重复`)
          seen.add(e.place)
          for (const f of ['cuisine', 'price', 'hours', 'closed', 'queue', 'check']) if (!e[f]) out.push(`${et}：缺 ${f}`)
          if (!Array.isArray(e.book) || !e.book.length) out.push(`${et}：book 至少写一种预约方式`)
          for (const b of e.book ?? []) if (!BOOK_WAYS.has(b)) out.push(`${et}：book 不合法 ${b}（tablecheck / tabelog / omakase / web / tel / none）`)
          if (e.book?.includes('none') && e.book.length > 1) out.push(`${et}：book 写了 none 就不要再写别的`)
          if (e.book?.includes('tel') && !e.tel) out.push(`${et}：电话预约要写 tel`)
          if (e.verdict != null && (typeof e.verdict !== 'string' || !e.verdict)) out.push(`${et}：verdict 应是非空字符串`)
          reviews(et, e.reviews)
          if (!Array.isArray(e.pros) || !e.pros.length) out.push(`${et}：pros 至少一条`)
          if (!Array.isArray(e.cons) || !e.cons.length) out.push(`${et}：cons 至少一条`)
          if (!EATERY_STATUS.has(e.status)) out.push(`${et}：status 应是 option / pick / booked ${e.status}`)
          if (e.status === 'booked' && e.booking?.status !== 'booked') out.push(`${et}：已订的要写 booking，status 是 booked`)
          if (e.status !== 'booked' && e.booking?.status === 'booked') out.push(`${et}：booking 是 booked，status 也要改成 booked`)
          if (e.status === 'option' && e.booking) out.push(`${et}：候选店不写 booking（首选在订可以写 pending）`)
          booking(et, e.booking)
          contact(et, e.reserve)
          cite(et, e)
        }
        if (m.options.filter((e) => e.status === 'booked').length > 1) out.push(`${mt}：同一顿饭订了不止一家`)
      }
    }
    // 某个城市里某种交通的通用乘车指引（市电怎么刷卡、巴士怎么付钱）
    const howtoIds = new Set()
    for (const h of p.howtos ?? []) {
      const ht = `${at} howtos ${h.id}`
      keys(ht, h, HOWTO_KEYS)
      if (!h.id || howtoIds.has(h.id)) out.push(`${ht}：id 缺失或重复`)
      howtoIds.add(h.id)
      if (!areaIds.has(h.area)) out.push(`${ht}：未知区域 ${h.area}`)
      if (!RIDE_MODES.has(h.mode)) out.push(`${ht}：mode 不合法 ${h.mode}`)
      if (!h.title) out.push(`${ht}：缺 title`)
      steps(ht, h.steps)
      chips(ht, h.chips)
      cite(ht, h)
    }
    const todoIds = new Set()
    for (const t of p.todos ?? []) {
      const tt = `${at} todos ${t.id}`
      if (!t.id || todoIds.has(t.id)) out.push(`${tt}：id 缺失或重复`)
      todoIds.add(t.id)
      if (t.kind !== 'mail' && t.kind !== 'task') out.push(`${tt}：kind 应是 mail 或 task ${t.kind}`)
      if (!t.title) out.push(`${tt}：缺 title`)
      if (t.by != null && !/^\d{4}-\d{2}-\d{2}$/.test(t.by)) out.push(`${tt}：by 应写 YYYY-MM-DD ${t.by}`)
      if (t.day != null && !(p.days ?? []).some((d) => d.day === t.day)) out.push(`${tt}：没有第 ${t.day} 天`)
      if (t.dest != null) place(tt, t.dest)
      contact(tt, t.links)
    }
  }
  return out
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const problems = await validate()
  for (const p of problems) console.error('- ' + p)
  console.log(problems.length ? `${problems.length} 个问题` : 'atlas 校验通过')
  process.exit(problems.length ? 1 : 0)
}
