export type PlaceKind = 'town' | 'sight' | 'station' | 'airport' | 'food' | 'stay'
export type Tone = 'good' | 'warn' | 'meh' | 'info'
export type From = 'post' | 'comment' | 'editor'
export type TripKind = 'itinerary' | 'daytrip' | 'pilgrimage' | 'guide' | 'review' | 'question'

export interface Place {
  id: string
  name: string
  ja?: string
  kind: PlaceKind
  area: string
  at: [number, number]
  themes: string[]
  blurb?: string
  /** 日文地址：打车报地址、填宅急便单子用 */
  addr?: string
  /** 邮编，填运单用 */
  postal?: string
  /** 日本电话号码（带区号），0 点后联系酒店、订餐厅用 */
  tel?: string
  approx?: boolean
  /** 元町坡道这种有明显上下坡的地方，步行时间要放宽 */
  slope?: boolean
  offmap?: boolean
}

export interface Area { id: string; name: string; short: string; region: string | null }
export interface Region { id: string; name: string; en: string }

export interface Note { place: string; tone: Tone; text: string; from: From }
export interface Tip { topic: string; text: string; from: From }
export interface PlanDay { day: number; label?: string; title: string; stay?: string; stops: string[]; move?: string }
export interface Rating { place: string; score: number; label: string }

/** 交通方式。市电、地铁、缆车只在建议路线的每日交通里用 */
export type TransitMode = 'jr' | 'bus' | 'shuttle' | 'car' | 'charter' | 'tour' | 'flight' | 'taxi' | 'tram' | 'subway' | 'ropeway'
export interface LegNote { tone: Tone; text: string; from: From }
/** 两个区域之间怎么走：一种方案（mode + how），或者只是对这段路的经验（notes） */
export interface Leg {
  /** 两个区域的 id，按行进方向 */
  between: [string, string]
  day?: number
  mode?: TransitMode[]
  how?: string
  time?: string
  cost?: string
  /** 方案出自哪里，默认 post */
  from?: From
  notes?: LegNote[]
}

export interface TripAnno {
  kind: TripKind
  summary: string
  days?: number
  when?: string
  season?: string
  bases: string[]
  in?: string
  out?: string
  style?: string[]
  budget?: string
  partial?: string
  commercial?: boolean
  plan?: PlanDay[]
  photos?: { place: string; img: number[] }[]
  notes?: Note[]
  tips?: Tip[]
  ratings?: Rating[]
  legs?: Leg[]
}

export interface Source {
  title: string
  author: string
  publishTime: string
  /** 拿不到的计数是 null（例如刚发的帖子评论数） */
  counts: { liked: number; collected: number; comment: number | null; share: number | null }
  url: string
  tags: string[]
  images: { w: number; h: number; live: boolean }[]
  fetchedAt: string | null
}

export interface Segment { day: number; ids: string[] }

export interface Trip extends TripAnno {
  id: string
  src: Source
  /** 行程路线经过（stops + stay）的地点，按顺序去重 */
  route: string[]
  segments: Segment[]
  /** 所有提到的地点：路线 + 经验 + 照片 + 评分 */
  mentions: Set<string>
  areas: Set<string>
  regions: Set<string>
  /** 每张图片（1 起）对应的地点 */
  photoPlace: Map<number, string>
}

export interface PlaceVisit { trip: string; days: number[]; role: 'route' | 'mention' }
export interface PlaceNote extends Note { trip: string }

export interface TripLeg extends Leg { trip: string }

/** 城际图层的一条边：两个区域之间，所有帖子写过的方案和经验 */
export interface EdgeAgg {
  key: string
  /** 按 id 排序后的两个区域 */
  a: string
  b: string
  legs: TripLeg[]
  trips: string[]
}

export interface PlaceAgg {
  place: Place
  visits: PlaceVisit[]
  notes: PlaceNote[]
  photos: { trip: string; img: number }[]
  ratings: (Rating & { trip: string })[]
}

// —— 建议路线（atlas/plans/*.json）：综合帖子和评论排出的逐日行程，带应变分支 ——

export type SgSlot = 'am' | 'pm' | 'eve'
/** 分支在什么情况下启用：暴雪停运 / 阴天 / 没有雪 / 放晴 / 补前几天落下的 / 累了想歇 */
export type AltKind = 'snow' | 'cloud' | 'nosnow' | 'sunny' | 'makeup' | 'rest'

/** 帖子以外的出处：官网、时刻表等，写明查阅日期 */
export interface SgLink { name: string; url: string; date: string }

/** 已经订好的（机票、酒店、餐厅）或者正在订的；不写姓名、订单号、票号 */
export interface SgBooking {
  status: 'booked' | 'pending'
  what: string
  note?: string
  /** 免费取消截止（当地时间），「YYYY-MM-DD HH:mm」 */
  free?: string
}

/** 一段车停运（暴雪、大风）时怎么办：swap 换别的交通 / cancel 这一段直接不去了 / divert 改去附近的地方 */
export type SnowAct = 'swap' | 'cancel' | 'divert'
export interface SgRideSnow {
  act: SnowAct
  /** 换成什么交通（act 是 swap 时） */
  mode?: TransitMode
  /** 改去哪里（地点 id，act 是 divert 时） */
  to?: string
  text: string
  refs?: string[]
  links?: SgLink[]
}

/** 一条分步指引上要一眼扫到的标签：坑点 / 能用 / 要付钱 */
export type SgBadge = 'warn' | 'ok' | 'pay'

/** 一条分步指引。只写文字，或者带上实拍图：哪几张（帖子前 8 位 + 第几张）、图注、徽章 */
export interface SgStepObj {
  text: string
  /** 实拍图：帖子 id 前 8 位，图片从 1 开始，可以给好几张 */
  img?: [string, number][]
  /** 一句话说明这几张图看什么 */
  cap?: string
  badge?: SgBadge
}
/** 写文字就行；要配图或坑点标签就写成对象 */
export type SgStep = string | SgStepObj

/** 一条评论摘录：出处（帖子 / 评论区）和可选的小红书出处 */
export interface SgReview {
  text: string
  from: 'post' | 'comment' | 'editor'
  refs?: string[]
}

/** 一段交通顶部的速览胶囊：能不能刷卡、收不收大钞、末班几点 */
export interface SgChip {
  tone: 'warn' | 'ok' | 'pay' | 'time'
  text: string
}

/** 一天里一段主要的非步行交通：侧栏悬停时在地图上高亮，按钮跳到谷歌地图 */
export interface SgRide {
  from: string
  to: string
  mode: TransitMode
  /** 「8:30 → 9:05」「约 35 分钟」 */
  time?: string
  /** 坐什么、在哪上车、多少钱 */
  what: string
  /** 支付与坑点速览，折叠状态就能扫到 */
  chips?: SgChip[]
  /** 分步乘车指引：在哪上车、看什么标识、怎么付钱、在哪下车、下车往哪走 */
  steps?: SgStep[]
  /** 指引出自哪些帖子（前 8 位） */
  refs?: string[]
  /** 暴雪停运时怎么办 */
  snow?: SgRideSnow
}

/** 某个城市里某种交通的通用乘车方法（市电怎么刷卡、巴士怎么付钱），专注模式里配到同种交通的每一段 */
export interface SgHowto {
  id: string
  /** 区域 id */
  area: string
  mode: TransitMode
  title: string
  steps: SgStep[]
  /** 支付与坑点速览 */
  chips?: SgChip[]
  refs?: string[]
  links?: SgLink[]
}

/** 出发前要办的事。mail 是要发邮件或表单问清楚的，带要问的事和日文草稿 */
export interface SgTodo {
  id: string
  kind: 'mail' | 'task'
  title: string
  /** 最晚什么时候办，YYYY-MM-DD；不写就是尽早 */
  by?: string
  /** 和哪一天有关 */
  day?: number
  /** 寄箱任务的目的地（地点 id）：填了以后出发城市的「口袋」会自动带出这张卡 */
  dest?: string
  text?: string
  /** 联系方式：表单、官网 */
  links?: { name: string; url: string }[]
  /** 联系电话（酒店公开的号码） */
  tel?: string
  /** 要问清楚的事 */
  ask?: string[]
  /** 日文草稿；〈 〉里的自己填 */
  draft?: string
}

/**
 * 路线上的一个地点。只写地点 id 就是最简单的写法；要细到地点时写成对象：
 * 必去还是可跳过、停留多久、几点前后到，跳过以后后面怎么顺延或者改去哪里
 */
export interface SgStop {
  id: string
  /** must 必去 / skip 可跳过 */
  need: 'must' | 'skip'
  /** 停留多久，「40 分钟」「1–1.5 小时」 */
  stay?: string
  /** 大约几点到，「10:30」 */
  at?: string
  /** 折叠状态下的一行理由：为什么值得去、值不值得专门绕 */
  why?: string
  note?: string
  /** 评论摘录（逐级展开时看） */
  reviews?: SgReview[]
  /** 跳过时：后面的时间怎么顺延（text），或者改去哪里代替（instead，地点 id） */
  ifSkip?: { text: string; instead?: string }
}
export type SgStopRef = string | SgStop

export interface SgAlt {
  kind: AltKind
  /** 触发条件，例如「有云雾，或者大风缆车停运」 */
  if: string
  /** 时间轴上的短标签 */
  short: string
  title: string
  /** 分支从哪个地点出发；不写就从这个时段之前最后经过的地点出发 */
  from?: string
  stops: SgStopRef[]
  text: string
  /** 出处：帖子 ID（前 8 位即可） */
  refs?: string[]
  links?: SgLink[]
}

export interface SgSlotItem {
  slot: SgSlot
  time?: string
  short: string
  title: string
  stops: SgStopRef[]
  /** 这一段怎么去 */
  via?: string
  text: string
  refs?: string[]
  links?: SgLink[]
  booking?: SgBooking
  alts?: SgAlt[]
}

export interface SgMove {
  between: [string, string]
  mode: TransitMode[]
  time?: string
  how: string
  refs?: string[]
  links?: SgLink[]
  booking?: SgBooking
  /** 跨城这一段停运时怎么办 */
  snow?: SgRideSnow
}

/** 路线的一档：full 不懒 · 赶得上 / lazy 懒 · 赶不上 */
export type SgTierKey = 'full' | 'lazy'
export interface SgTier {
  /** 这一档和另一档差在哪 */
  note?: string
  slots: SgSlotItem[]
  /** 这一档主要的非步行交通，按顺序 */
  rides?: SgRide[]
}

/** 一天里一套路线：同一天的几套风格不同（例如「咖啡馆慢逛」「坡道教堂」），每套分两档 */
export interface SgRoute {
  /** 同一天里不重复的英文短名，写进网址 */
  id: string
  /** 「原计划」「咖啡馆慢逛」 */
  name: string
  /** 一句话说这套是什么风格、适合什么情况 */
  style?: string
  full: SgTier
  /** 懒 · 赶不上：不写就是这套只有一档 */
  lazy?: SgTier
  refs?: string[]
  links?: SgLink[]
}

/** 一顿饭：breakfast 早饭（路上吃的）/ lunch 午饭 / snack 傍晚垫一口 / dinner 晚饭 */
export type MealKind = 'breakfast' | 'lunch' | 'snack' | 'dinner'
/** 预约方式 */
export type BookWay = 'tablecheck' | 'tabelog' | 'omakase' | 'web' | 'tel' | 'none'
/** 候选 / 首选 / 已订 */
export type EateryStatus = 'option' | 'pick' | 'booked'

export interface SgEatery {
  /** 地点 id（atlas/places 里的 food 地点） */
  place: string
  /** 店名；不写就用地点的名字 */
  name?: string
  /** 菜系，「海鲜丼」「汤咖喱」 */
  cuisine: string
  /** 人均，「¥2,500–3,500」 */
  price: string
  /** 营业时间 */
  hours: string
  /** 定休日，「周三」「不定休」「无休」 */
  closed: string
  /** 排队情况 */
  queue: string
  /** 预约方式，可以有几种 */
  book: BookWay[]
  /** 余位怎么查：哪个页面、看什么、什么时候放位 */
  check: string
  /** 预约页、官网（不是出处，不写查阅日期） */
  reserve?: { name: string; url: string }[]
  /** 店的公开电话 */
  tel?: string
  /** 折叠状态下的一行结论：风评、远近、排队 */
  verdict?: string
  pros: string[]
  cons: string[]
  /** 帖子与评论区里的原话摘录（逐级展开时看） */
  reviews?: SgReview[]
  status: EateryStatus
  /** 已订或在订的详情；status 是 booked 时必写，不写姓名和预约 ID */
  booking?: SgBooking
  note?: string
  refs?: string[]
  links?: SgLink[]
}

export interface SgMeal {
  meal: MealKind
  /** 显示的名字，不写就按 meal：「午饭」「晚饭」 */
  label?: string
  /** 大约几点吃 */
  time?: string
  /** 在哪一带吃 */
  near?: string
  /** 只适用于哪几套路线（route id）；不写就所有路线都适用 */
  routes?: string[]
  /** 只适用于哪几档（full / lazy）；不写就两档都适用 */
  tiers?: SgTierKey[]
  /** 仅在对应天气/应变分支时启用（例如缆车停运时的应急晚饭） */
  altOnly?: AltKind
  note?: string
  options: SgEatery[]
}

export interface SgDay {
  day: number
  /** 日期，YYYY-MM-DD */
  date?: string
  title: string
  /** 时间轴上的短标签，一般是当晚住的城市 */
  short: string
  /** 当晚住的地点；最后一天没有 */
  stay?: string
  stayNote?: string
  stayRefs?: string[]
  stayLinks?: SgLink[]
  stayBooking?: SgBooking
  move?: SgMove
  /** 几套路线，第一套是默认的 */
  routes: SgRoute[]
  /** 这天要排的饭，每顿几家候选 */
  meals?: SgMeal[]
  /** 影响整天的分支：选中后换掉这一天所有时段（不管选的是哪套路线） */
  alts?: SgAlt[]
}

export interface SgRule { text: string; refs?: string[]; links?: SgLink[] }

export interface SgPlan {
  id: string
  title: string
  summary: string
  when?: string
  in: string
  out: string
  /** 用户回答过的偏好，问题 → 回答 */
  prefs: { q: string; a: string }[]
  /** 不针对某一天的应变规则，按主题分组 */
  rules: { title: string; kind: string; items: SgRule[] }[]
  days: SgDay[]
  /** 出发前要办的事（预订窗口里显示，勾选状态只存在本机） */
  todos?: SgTodo[]
  /** 各城市各种交通的通用乘车方法 */
  howtos?: SgHowto[]
}
