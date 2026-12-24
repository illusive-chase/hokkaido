import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { imgPath, placeById, thumbPath, tripById, TONE_LABEL } from '../data'
import { refTrip } from '../plan'
import type { Note, Tone } from '../types'
import { knownMedia, mediaUrl } from '../vault'

export function Img({ trip, i, thumb, alt, className }: { trip: string; i: number; thumb?: boolean; alt?: string; className?: string }) {
  const path = thumb ? thumbPath(trip, i) : imgPath(trip, i)
  // 部署出去的图片是密文，要先下载、解密；undefined 是还在解，null 是没有这张图
  const [src, setSrc] = useState(() => knownMedia(path))
  useEffect(() => {
    let live = true
    const known = knownMedia(path)
    setSrc(known)
    if (known === undefined) mediaUrl(path).then((u) => { if (live) setSrc(u) })
    return () => { live = false }
  }, [path])
  if (src === undefined) return <div className={`img-missing loading ${className ?? ''}`} aria-label="正在解密图片" />
  if (src === null) return <div className={`img-missing ${className ?? ''}`} aria-label="本地没有这张图" />
  return (
    <img
      className={className}
      src={src}
      alt={alt ?? ''}
      loading="lazy"
      decoding="async"
      onError={() => setSrc(null)}
    />
  )
}

const TONE_MARK: Record<Tone, string> = { good: '◆', warn: '▲', meh: '◇', info: '·' }

export function ToneMark({ tone }: { tone: Tone }) {
  return <span className={`tone tone-${tone}`} title={TONE_LABEL[tone]} aria-label={TONE_LABEL[tone]}>{TONE_MARK[tone]}</span>
}

export function NoteLine({ note, place, trip, onPlace, onTrip }: {
  note: Note
  place?: boolean
  trip?: string
  onPlace?: (id: string) => void
  onTrip?: (id: string) => void
}) {
  const p = placeById.get(note.place)
  const t = trip ? tripById.get(trip) : null
  return (
    <li className={`note note-${note.tone}`}>
      <ToneMark tone={note.tone} />
      <div>
        {place && p && (
          <button className="link note-place" onClick={() => onPlace?.(p.id)}>{p.name}</button>
        )}
        <p>{note.text}</p>
        <div className="note-meta">
          {note.from === 'comment' && <span>评论区</span>}
          {note.from === 'editor' && <span>整理者注</span>}
          {t && (
            <button className="link" onClick={() => onTrip?.(t.id)}>
              {t.src.author} ·《{t.src.title}》
            </button>
          )}
        </div>
      </div>
    </li>
  )
}

// —— 图片灯箱 ——

export interface MediaItem { trip: string; i: number; cap?: string }

export function Lightbox({ items, start, onClose, caption }: {
  items: MediaItem[]
  start: number
  onClose: () => void
  caption?: (it: MediaItem, index: number) => ReactNode
}) {
  const [k, setK] = useState(() => Math.max(0, Math.min(items.length - 1, start)))
  const askXhs = useXhsConfirm()
  const touch = useRef<{ x: number; y: number } | null>(null)
  const stripRef = useRef<HTMLDivElement>(null)

  useEffect(() => { setK(Math.max(0, Math.min(items.length - 1, start))) }, [start, items.length])

  const go = useCallback((d: number) => setK((x) => Math.max(0, Math.min(items.length - 1, x + d))), [items.length])

  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
      if (e.key === 'ArrowRight') go(1)
      if (e.key === 'ArrowLeft') go(-1)
    }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [go, onClose])

  // 灯箱打开时锁住背景滚动
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  // 当前缩略图滚到可视区域中间
  useEffect(() => {
    const el = stripRef.current?.querySelector<HTMLElement>(`[data-k="${k}"]`)
    el?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' })
  }, [k])

  const it = items[k]
  if (!it) return null
  const t = tripById.get(it.trip)
  const capText = caption ? caption(it, k) : (t ? `${t.src.author}《${t.src.title}》` : null)

  return createPortal(
    <div
      className="lightbox"
      role="dialog"
      aria-modal="true"
      aria-label="图片预览"
      onClick={onClose}
      onTouchStart={(e) => { const p = e.touches[0]; touch.current = { x: p.clientX, y: p.clientY } }}
      onTouchEnd={(e) => {
        const s = touch.current
        touch.current = null
        if (!s) return
        const p = e.changedTouches[0]
        const dx = p.clientX - s.x, dy = p.clientY - s.y
        if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1)
      }}
    >
      <figure onClick={(e) => e.stopPropagation()}>
        <div className="lb-stage">
          <Img trip={it.trip} i={it.i} alt={it.cap ?? capText?.toString() ?? ''} />
          {k > 0 && <button className="lb-nav lb-prev" aria-label="上一张" onClick={() => go(-1)}>‹</button>}
          {k < items.length - 1 && <button className="lb-nav lb-next" aria-label="下一张" onClick={() => go(1)}>›</button>}
        </div>
        <figcaption>
          <span className="lb-cap">
            {it.cap && <b>{it.cap}</b>}
            {capText && <span>{capText}</span>}
          </span>
          <span className="lb-side">
            {t && (
              <button className="lb-xhs" onClick={() => askXhs(t.id)} title="打开这篇小红书原帖">
                原帖 ↗
              </button>
            )}
            <span className="lb-count">{k + 1} / {items.length}</span>
          </span>
        </figcaption>
        {items.length > 1 && (
          <div className="lb-strip" ref={stripRef} role="tablist" aria-label="全部图片">
            {items.map((x, j) => (
              <button
                key={`${x.trip}-${x.i}-${j}`}
                data-k={j}
                role="tab"
                aria-selected={j === k}
                aria-label={`第 ${j + 1} 张，共 ${items.length} 张`}
                className={`lb-thumb ${j === k ? 'on' : ''}`}
                onClick={() => setK(j)}
              >
                <Img trip={x.trip} i={x.i} thumb alt="" />
              </button>
            ))}
          </div>
        )}
      </figure>
      <button className="lb-close" aria-label="关闭" onClick={onClose}>×</button>
    </div>,
    document.body,
  )
}

export function useLightbox() {
  const [st, setSt] = useState<{ items: MediaItem[]; start: number; caption?: (it: MediaItem, index: number) => ReactNode } | null>(null)
  const open = useCallback((items: MediaItem[], start = 0, caption?: (it: MediaItem, index: number) => ReactNode) => {
    if (items.length) setSt({ items, start, caption })
  }, [])
  const el = st ? <Lightbox items={st.items} start={st.start} caption={st.caption} onClose={() => setSt(null)} /> : null
  return { open, el }
}

// —— 小红书出处：段落里的数字上标 + 确认框 ——

const XhsCtx = createContext<(tripId: string) => void>(() => {})

export const useXhsConfirm = () => useContext(XhsCtx)

/** 点段落里的上标先弹确认框，确认后才在新标签页打开小红书原帖 */
export function XhsConfirmProvider({ children }: { children: ReactNode }) {
  const [id, setId] = useState<string | null>(null)
  const ask = useCallback((tripId: string) => setId(tripId), [])
  const t = id ? tripById.get(id) : null
  useEffect(() => {
    if (!id) return
    const on = (e: KeyboardEvent) => { if (e.key === 'Escape') setId(null) }
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [id])
  return (
    <XhsCtx.Provider value={ask}>
      {children}
      {t && createPortal(
        <div className="xhs-confirm-mask" role="dialog" aria-modal="true" aria-label="打开小红书原帖" onClick={() => setId(null)}>
          <div className="xhs-confirm" onClick={(e) => e.stopPropagation()}>
            <div className="bigja-top">
              <span className="bigja-tag">小红书原帖</span>
              <button className="bigja-x" onClick={() => setId(null)} aria-label="关闭">×</button>
            </div>
            <p className="xhs-confirm-title">《{t.src.title}》</p>
            <p className="xhs-confirm-meta">
              {t.src.author}
              {t.src.counts.liked != null && <> · {t.src.counts.liked} 赞</>}
              {t.src.counts.collected != null && <> · {t.src.counts.collected} 收藏</>}
            </p>
            <p className="xhs-confirm-note">将在新标签页打开小红书，可能需要登录才能看全文。</p>
            <div className="bigja-acts">
              <button className="bigja-btn" onClick={() => setId(null)}>取消</button>
              <a className="bigja-btn primary" href={t.src.url} target="_blank" rel="noreferrer" onClick={() => setId(null)}>打开小红书 ↗</a>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </XhsCtx.Provider>
  )
}

/** 段落末尾的数字上标：¹ ² ³，点一下弹确认框再跳小红书 */
export function SupRefs({ refs }: { refs?: string[] }) {
  const ask = useXhsConfirm()
  const list = (refs ?? []).map(refTrip).filter((t): t is NonNullable<typeof t> => !!t)
  if (!list.length) return null
  return (
    <sup className="xhs-sup" aria-label="出处">
      {list.map((t, k) => (
        <button
          key={`${t.id}-${k}`}
          type="button"
          className="xhs-sup-ref"
          title={`出处 ${k + 1}：${t.src.author}《${t.src.title}》`}
          aria-label={`打开出处 ${k + 1}：${t.src.author}《${t.src.title}》`}
          onClick={(e) => { e.preventDefault(); e.stopPropagation(); ask(t.id) }}
        >
          {k + 1}
        </button>
      ))}
    </sup>
  )
}

export function Chip({ on, onClick, children, title }: { on?: boolean; onClick: () => void; children: ReactNode; title?: string }) {
  return (
    <button className={`chip ${on ? 'on' : ''}`} aria-pressed={!!on} onClick={onClick} title={title}>{children}</button>
  )
}

export function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="sec">
      <header className="sec-h"><h3>{title}</h3>{aside}</header>
      {children}
    </section>
  )
}
