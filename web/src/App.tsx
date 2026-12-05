import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { AudioLines, ChevronDown, Library, ListMusic, Music2, Pause, Play, Plus, Search, Settings2, SkipBack, SkipForward, Speaker as SpeakerIcon, Square, Volume2 } from 'lucide-react'
import { Art, IconButton } from './components'
import { Admin } from './Admin'
import { clock, mediaUrl, message, query, request, type OnlineTrack, type Playing, type PlaylistMap, type Settings, type Speaker, type Track } from './api'

type View = 'library' | 'playlists' | 'search' | 'settings'
const sections = [
  { id: 'library', name: '曲库', icon: Library },
  { id: 'playlists', name: '歌单', icon: ListMusic },
  { id: 'search', name: '搜索', icon: Search },
  { id: 'settings', name: '设置', icon: Settings2 },
] as const
const browser = 'browser'
const blank: Playing = { cur_music: '', cur_playlist: '', is_playing: false, offset: 0, duration: 0 }

export function App() {
  const [view, setView] = useState<View>('library')
  const [list, setList] = useState('')
  const [lists, setLists] = useState<PlaylistMap>({})
  const [custom, setCustom] = useState<string[]>([])
  const [tracks, setTracks] = useState<Record<string, Track>>({})
  const [configured, setConfigured] = useState<Speaker[]>([])
  const [device, setDevice] = useState('')
  const [speakerState, setSpeakerState] = useState<Playing>(blank)
  const [speakerError, setSpeakerError] = useState('')
  const [browserState, setBrowserState] = useState<Playing>(blank)
  const [volume, setVolume] = useState(75)
  const [filter, setFilter] = useState('')
  const [online, setOnline] = useState<OnlineTrack[]>([])
  const [searched, setSearched] = useState(false)
  const [loading, setLoading] = useState(true)
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [queueShown, setQueueShown] = useState(false)
  const [visible, setVisible] = useState(60)
  const [metadata, setMetadata] = useState<Record<string, Track>>({})
  const audio = useRef<HTMLAudioElement>(null)
  const queue = useRef<string[]>([])
  const pending = useRef(false)
  const main = useRef<HTMLElement>(null)
  const wasHidden = useRef(false)
  const selected = useRef('')
  selected.current = device
  const local = !device || device === browser
  const state = local ? browserState : speakerState
  const all = [...new Set(Object.values(lists).flat())]
  const listNames = Object.keys(lists)
  const items = list ? lists[list] || [] : all
  const normalized = filter.trim().toLocaleLowerCase()
  const filtered = (view === 'search' ? all : items).filter(name =>
    !normalized || [name, tracks[name]?.tags?.artist, tracks[name]?.tags?.album, tracks[name]?.tags?.title].some(
      value => value?.toLocaleLowerCase().includes(normalized)
    ))
  const current = metadata[state.cur_music] || tracks[state.cur_music]

  const reload = useCallback(async () => {
    const [catalog, playlists] = await Promise.all([
      request<PlaylistMap>('/musiclist'),
      request<{ names: string[] }>('/playlistnames'),
    ])
    setLists(Object.fromEntries(Object.entries(catalog).filter(([, songs]) => Array.isArray(songs))))
    setCustom(playlists.names || [])
  }, [])

  const refreshDevices = useCallback(async () => {
    const settings = await request<Settings>('/getsetting')
    const ids = settings.mi_did?.split(',').map(id => id.trim()).filter(Boolean) || []
    const options = ids.map(id => Object.values(settings.devices || {}).find(speaker => speaker.did === id) || { did: id, name: '小爱音箱' })
    setConfigured(options)
    setDevice(previous => {
      const saved = previous || localStorage.getItem('xiaomusic-output')
      if (saved === browser || options.some(option => option.did === saved)) return saved!
      return options[0]?.did || browser
    })
  }, [])

  useEffect(() => {
    Promise.all([reload(), refreshDevices()]).catch(error => setNotice(message(error))).finally(() => setLoading(false))
  }, [reload, refreshDevices])

  const readSpeaker = useCallback(async (id: string) => {
    try {
      const result = await request<Playing>(query('/playingmusic', { did: id }))
      if (selected.current === id) {
        setSpeakerState(result)
        setSpeakerError('')
      }
    } catch (error) {
      if (selected.current === id) setSpeakerError(message(error))
    }
  }, [])

  useEffect(() => {
    setSpeakerState(blank)
    setSpeakerError('')
    if (!device || device === browser) return
    let active = true
    let timer: number
    async function poll() {
      if (!document.hidden) await readSpeaker(device)
      if (active) timer = window.setTimeout(poll, 2200)
    }
    void poll()
    request<{ volume: number }>(query('/getvolume', { did: device })).then(result => {
      if (active) setVolume(result.volume)
    }).catch(() => {})
    return () => { active = false; window.clearTimeout(timer) }
  }, [device, readSpeaker])

  const metaNames = JSON.stringify(filtered.slice(0, visible).slice(0, 180))
  useEffect(() => {
    const names = JSON.parse(metaNames) as string[]
    if (!names.length) return
    let active = true
    request<Track[]>('/musicinfos', { name: names, musictag: true }).then(result => {
      if (active) setTracks(previous => ({ ...previous, ...Object.fromEntries(result.map(track => [track.name, track])) }))
    }).catch(() => {})
    return () => { active = false }
  }, [metaNames])

  useEffect(() => {
    const name = state.cur_music
    if (!name || metadata[name] || tracks[name]) return
    let active = true
    request<Track>(query('/musicinfo', { name, musictag: 'true' })).then(track => {
      if (active) setMetadata(previous => ({ ...previous, [name]: track }))
    }).catch(() => {})
    return () => { active = false }
  }, [state.cur_music, tracks, metadata])

  async function run(action: () => Promise<void>) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setNotice('')
    try { await action() } catch (error) { setNotice(message(error)) }
    finally { pending.current = false; setBusy(false) }
  }

  function navigate(next: View, name = '') {
    setView(next)
    setList(name)
    setFilter('')
    setOnline([])
    setSearched(false)
    setVisible(60)
    main.current?.scrollTo(0, 0)
  }

  function changeDevice(id: string) {
    if (id !== browser) audio.current?.pause()
    setDevice(id)
    localStorage.setItem('xiaomusic-output', id)
    if (id === browser) setVolume(Math.round((audio.current?.volume ?? .75) * 100))
  }

  async function startAudio(name: string, url: string, playingList = '') {
    const element = audio.current
    const source = mediaUrl(url)
    if (!element || !source) throw new Error('未取得可播放音源')
    element.src = source
    setBrowserState({ ...blank, cur_music: name, cur_playlist: playingList })
    await element.play()
  }

  function play(name: string, names = filtered, group = list) {
    return run(async () => {
      if (!name) return
      if (local) {
        const track = tracks[name]?.url ? tracks[name] : await request<Track>(query('/musicinfo', { name }))
        queue.current = names
        await startAudio(name, track.url || '', group)
      } else {
        await request(group ? '/playmusiclist' : '/playmusic', group ?
          { did: device, listname: group, musicname: name } : { did: device, musicname: name })
        await readSpeaker(device)
      }
    })
  }

  function next(direction: number) {
    if (!local) return run(async () => {
      await request('/cmd', { did: device, cmd: direction > 0 ? '下一首' : '上一首' })
      for (let attempt = 0; attempt < 8; attempt++) {
        await new Promise(resolve => window.setTimeout(resolve, 250))
        const result = await request<{ status: string }>('/cmdstatus')
        if (result.status === 'finish') break
      }
      await readSpeaker(device)
    })
    const names = queue.current
    const target = names[names.indexOf(state.cur_music) + direction]
    if (target) return play(target, names, state.cur_playlist)
  }

  function toggle() {
    if (!state.cur_music) { if (filtered[0]) void play(filtered[0]); return }
    if (local) {
      const element = audio.current
      if (element?.paused) void run(async () => { await element.play() })
      else element?.pause()
    } else if (state.is_playing) {
      void run(async () => { await request('/device/stop', { did: device }); await readSpeaker(device) })
    } else void play(state.cur_music, filtered, state.cur_playlist)
  }

  function audioStatus() {
    const element = audio.current
    if (!element) return
    setBrowserState(previous => ({
      ...previous, is_playing: !element.paused && !element.ended,
      offset: element.currentTime, duration: Number.isFinite(element.duration) ? element.duration : 0,
    }))
  }

  function updateVolume(value: number) {
    setVolume(value)
    if (local && audio.current) audio.current.volume = value / 100
  }

  function commitVolume() {
    if (!local) void run(async () => { await request('/setvolume', { did: device, volume }) })
  }

  function searchOnline(event: FormEvent) {
    event.preventDefault()
    if (!filter.trim()) return
    setOnline([])
    setSearched(false)
    void run(async () => {
      const data = await request<{ data: OnlineTrack[] }>(query('/api/search/online', { keyword: filter.trim() }))
      setOnline(Array.isArray(data.data) ? data.data : [])
      setSearched(true)
    })
  }

  function playOnline(track: OnlineTrack) {
    return run(async () => {
      if (!local) {
        await request('/api/device/pushUrl', { ...track, did: device })
        await readSpeaker(device)
      } else {
        const result = await request<{ url?: string; data?: { url?: string } }>('/api/play/getMediaSource', track)
        queue.current = []
        await startAudio(track.title || track.name || '在线歌曲', result.url || result.data?.url || '')
      }
    })
  }

  function create() {
    const name = window.prompt('歌单名称')?.trim()
    if (name) void run(async () => { await request('/playlistadd', { name }); await reload(); navigate('playlists', name) })
  }

  function editList(action: 'rename' | 'delete') {
    if (!custom.includes(list)) return
    if (action === 'delete') {
      if (!window.confirm(`移除歌单「${list}」？歌曲文件会保留。`)) return
      void run(async () => { await request('/playlistdel', { name: list }); await reload(); navigate('playlists') })
    } else {
      const value = window.prompt('新的歌单名称', list)?.trim()
      if (value && value !== list) void run(async () => {
        await request('/playlistupdatename', { oldname: list, newname: value })
        await reload()
        navigate('playlists', value)
      })
    }
  }

  function reorder(name: string, direction: number) {
    const names = [...items]
    const index = names.indexOf(name)
    if (index < 0 || !names[index + direction]) return
    ;[names[index], names[index + direction]] = [names[index + direction], names[index]]
    void run(async () => { await request('/playlistupdatemusic', { name: list, music_list: names }); await reload() })
  }

  const navigation = (className: string) => <nav className={className} aria-label="主导航">
    {sections.map(({ id, name, icon: Icon }) => <button key={id} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => navigate(id)}><Icon />{name}</button>)}
  </nav>
  const output = <label className="output"><SpeakerIcon /><span className="sr-only">播放设备</span><select
    value={device || browser} onChange={e => changeDevice(e.target.value)}>
    {configured.map(option => <option key={option.did} value={option.did}>{option.name}</option>)}
    <option value={browser}>本机浏览器</option>
  </select></label>
  const controls = <div className="transport">
    <IconButton label="上一首" disabled={busy || !state.cur_music} onClick={() => { void next(-1) }}><SkipBack /></IconButton>
    <IconButton label={state.is_playing ? (local ? '暂停' : '停止') : '播放'} disabled={busy || (!state.cur_music && !filtered.length)} onClick={toggle}>
      {state.is_playing ? (local ? <Pause fill="currentColor" /> : <Square fill="currentColor" />) : <Play fill="currentColor" />}
    </IconButton>
    <IconButton label="下一首" disabled={busy || !state.cur_music} onClick={() => { void next(1) }}><SkipForward /></IconButton>
  </div>
  const progress = <label className="progress">
    <span>{clock(state.offset)}</span><span className="sr-only">播放进度</span>
    <input type="range" min="0" max={state.duration || 1} step=".1" value={Math.min(state.offset || 0, state.duration || 1)}
      disabled={!local || !state.duration} onChange={e => { if (audio.current) audio.current.currentTime = Number(e.target.value) }} />
    <span>{clock(state.duration)}</span>
  </label>
  const volumeControl = <label className="volume"><Volume2 /><span className="sr-only">音量</span>
    <input type="range" min="0" max="100" value={volume} onChange={e => updateVolume(Number(e.target.value))}
      onPointerUp={commitVolume} onKeyUp={commitVolume} />
  </label>
  const showCards = view === 'playlists' && !list || view === 'library' && !list && !normalized
  const playingQueue = local ? queue.current : lists[state.cur_playlist] || []

  return <div className="shell">
    <aside className="sidebar">
      <button type="button" className="brand" onClick={() => navigate('library')}><span><Music2 /></span>XiaoMusic</button>
      {navigation('desktop-nav')}
      <div className="sidebar-list">
        <div><strong>歌单</strong><IconButton label="新建歌单" onClick={create}><Plus /></IconButton></div>
        {listNames.slice(0, 20).map(name => <button className={list === name ? 'selected' : ''} type="button" key={name} onClick={() => navigate('playlists', name)}><ListMusic />{name}</button>)}
      </div>
    </aside>
    <main id="content" className="main" ref={main}>
      <header className="topbar"><span className="mobile-brand"><Music2 /> XiaoMusic</span><button type="button" className="search-link" onClick={() => navigate('search')}><Search /> 搜索音乐</button>{output}</header>
      {notice && <div className="notice" role="alert">{notice}<button type="button" onClick={() => setNotice('')}>关闭</button></div>}
      {speakerError && !local && <div className="notice" role="status">音箱状态不可用 · {speakerError}<button type="button" onClick={() => navigate('settings')}>检查设备</button></div>}
      {view === 'settings' ? <Admin onChange={refreshDevices} /> : <>
        <div className={'page-heading' + (list ? ' playlist-heading' : '')}>
          {list && <Art name={list} picture={tracks[items[0]]?.tags?.picture} />}
          <div><h1>{list || sections.find(section => section.id === view)?.name}</h1>
            {view !== 'search' && <p>{view === 'playlists' && !list ? listNames.length + ' 个歌单' : items.length + ' 首歌曲'}</p>}
            {list && <div className="actions">
              <button className="primary" type="button" disabled={busy || !items.length} onClick={() => { void play(items[0], items, list) }}><Play fill="currentColor" /> 播放</button>
              {custom.includes(list) && <><button type="button" onClick={() => editList('rename')}>重命名</button><button className="danger" type="button" onClick={() => editList('delete')}>移除歌单</button></>}
            </div>}
          </div>
          {view === 'playlists' && !list && <button className="primary new-list" type="button" onClick={create}><Plus /> 新建歌单</button>}
        </div>
        {(view === 'search' || view === 'library') && <form className="search" onSubmit={searchOnline}>
          <Search /><input type="search" aria-label="搜索歌曲、艺人或专辑" placeholder="歌曲、艺人或专辑" value={filter}
            onChange={e => { setFilter(e.target.value); setVisible(60); setSearched(false); setOnline([]) }} />
          {view === 'search' && <button type="submit" disabled={!normalized || busy}>搜索在线音源</button>}
          {view === 'library' && <button type="button" onClick={() => { void run(async () => { await request('/api/music/refreshlist', {}); await reload() }) }}>扫描曲库</button>}
        </form>}
        {loading && <p className="muted" role="status">正在载入曲库…</p>}
        {showCards && listNames.length > 0 && <section className="collection">
          {view === 'library' && <div className="section-title"><h2>歌单</h2><button type="button" onClick={() => navigate('playlists')}>查看全部</button></div>}
          <div className="cards">{(view === 'library' ? listNames.slice(0, 5) : listNames).map(name => <button className="card" key={name} type="button" onClick={() => navigate('playlists', name)}>
            <Art name={name} picture={tracks[lists[name][0]]?.tags?.picture} /><strong>{name}</strong><small>{lists[name].length} 首歌曲</small>
          </button>)}</div>
        </section>}
        {(view !== 'playlists' || !!list) && <section className="songs">
          <div className="section-title"><h2>{view === 'search' ? '本地歌曲' : '歌曲'}</h2>{view !== 'search' && filtered.length > 0 && <button type="button" onClick={() => { void play(filtered[0]) }}>播放全部</button>}</div>
          {!loading && !filtered.length && <p className="empty">{normalized ? '没有匹配的本地歌曲' : '这里还没有歌曲'}</p>}
          {filtered.slice(0, visible).map((name, index) => {
            const tags = tracks[name]?.tags
            return <div className={'song' + (state.cur_music === name ? ' current' : '')} key={name}>
              <button className="song-main" type="button" disabled={busy} onClick={() => { void play(name) }}>
                <span className="track-number">{state.cur_music === name ? <AudioLines /> : index + 1}</span>
                <Art name={name} picture={tags?.picture} /><span className="track-copy"><strong>{tags?.title || name}</strong><small>{[tags?.artist, tags?.album].filter(Boolean).join(' · ')}</small></span><Play className="row-play" />
              </button>
              <details className="song-menu"><summary aria-label={`${name} 的更多操作`}>···</summary><div>
                {custom.length > 0 && <label>添加到歌单<select value="" onChange={event => {
                  const destination = event.target.value
                  if (destination) void run(async () => { await request('/playlistaddmusic', { name: destination, music_list: [name] }); await reload() })
                }}><option value="">选择歌单</option>{custom.map(item => <option key={item}>{item}</option>)}</select></label>}
                {custom.includes(list) && <>
                  <button type="button" onClick={() => reorder(name, -1)}>上移</button>
                  <button type="button" onClick={() => reorder(name, 1)}>下移</button>
                  <button type="button" onClick={() => { void run(async () => { await request('/playlistdelmusic', { name: list, music_list: [name] }); await reload() }) }}>从歌单移除</button>
                </>}
                <button className="danger" type="button" onClick={() => {
                  if (window.confirm(`从 NAS 删除「${name}」的音乐文件？`)) void run(async () => { await request('/delmusic', { name }); await reload() })
                }}>删除文件</button>
              </div></details>
            </div>
          })}
          {filtered.length > visible && <button className="more" type="button" onClick={() => setVisible(value => value + 60)}>显示更多歌曲</button>}
        </section>}
        {view === 'search' && searched && <section className="songs"><div className="section-title"><h2>在线音源</h2></div>
          {!online.length && <p className="empty">当前音源没有返回结果</p>}
          {online.map((track, index) => <div className="song" key={(track.id || '') + index}><button className="song-main" type="button" disabled={busy} onClick={() => { void playOnline(track) }}>
            <Art name={track.title || track.name || ''} picture={track.artwork} />
            <span className="track-copy"><strong>{track.title || track.name}</strong><small>{[track.artist, track.album].filter(Boolean).join(' · ')}</small></span><Play className="row-play" />
          </button></div>)}
        </section>}
      </>}
    </main>
    <audio ref={element => { audio.current = element; if (element && !wasHidden.current) { element.volume = .75; wasHidden.current = true } }}
      onPlay={audioStatus} onPause={audioStatus} onTimeUpdate={audioStatus} onLoadedMetadata={audioStatus} onEnded={() => { audioStatus(); void next(1) }}
      onError={() => setNotice('浏览器无法播放这个音源')} />
    {queueShown && <aside className="queue" aria-label="播放队列"><div className="section-title"><h2>播放队列</h2><button type="button" onClick={() => setQueueShown(false)}>关闭</button></div>
      {playingQueue.length ? playingQueue.map(name => <button className={state.cur_music === name ? 'selected' : ''} key={name} type="button" onClick={() => { void play(name, playingQueue, state.cur_playlist) }}>{name}</button>) : <p className="muted">暂无可显示的队列</p>}
    </aside>}
    <footer className="player">
      <button className="now-title" type="button" onClick={() => setExpanded(true)}><Art name={state.cur_music} picture={current?.tags?.picture} />
        <span><strong>{current?.tags?.title || state.cur_music || '未在播放'}</strong><small>{current?.tags?.artist || (!local ? configured.find(item => item.did === device)?.name : '本机浏览器')}</small></span>
      </button>
      <div className="player-center">{controls}{progress}</div>
      <div className="player-actions">{volumeControl}<IconButton label="播放队列" onClick={() => setQueueShown(value => !value)}><ListMusic /></IconButton></div>
    </footer>
    {navigation('mobile-nav')}
    {expanded && <div className="now-full" role="dialog" aria-modal="true" aria-label="正在播放" onKeyDown={e => { if (e.key === 'Escape') setExpanded(false) }}>
      <div className="now-top"><button type="button" autoFocus onClick={() => setExpanded(false)}><ChevronDown /> 收起</button>{output}</div>
      <div className="now-body"><Art name={state.cur_music} picture={current?.tags?.picture} /><h2>{current?.tags?.title || state.cur_music || '未在播放'}</h2>
        <p>{current?.tags?.artist || state.cur_playlist}</p>{progress}{controls}{volumeControl}
        <button type="button" onClick={() => { setExpanded(false); setQueueShown(true) }}><ListMusic /> 播放队列</button>
      </div>
    </div>}
  </div>
}
