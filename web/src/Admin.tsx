import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Download, FileText, Plug, QrCode, RefreshCw, Settings2, Speaker } from 'lucide-react'
import { mediaUrl, message, query, request, type Settings, type Speaker as Device } from './api'

type Section = 'account' | 'devices' | 'plugins' | 'downloads' | 'system' | 'logs'
const sections = [
  { id: 'account', title: '小米账号', icon: QrCode },
  { id: 'devices', title: '音箱', icon: Speaker },
  { id: 'plugins', title: '音源插件', icon: Plug },
  { id: 'downloads', title: '下载任务', icon: Download },
  { id: 'system', title: '系统', icon: Settings2 },
  { id: 'logs', title: '日志', icon: FileText },
] as const
type Session = { state: 'idle' | 'pending' | 'success' | 'expired' | 'failed'; speaker_session: boolean }
type Plugin = { name: string; enabled?: boolean; version?: string; description?: string }
type Task = { current_song?: string; dirname?: string; status: string; progress: number; completed: number; total: number }

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return <section className="panel"><h2>{title}</h2>{children}</section>
}

export function Admin({ onChange }: { onChange: () => Promise<void> }) {
  const [section, setSection] = useState<Section>('account')
  const [settings, setSettings] = useState<Settings>()
  const [session, setSession] = useState<Session>()
  const [qr, setQr] = useState('')
  const [version, setVersion] = useState('')
  const [discovered, setDiscovered] = useState<Device[]>([])
  const [selected, setSelected] = useState<string[]>([])
  const [plugins, setPlugins] = useState<Plugin[]>([])
  const [tasks, setTasks] = useState<Record<string, Task>>({})
  const [log, setLog] = useState('')
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<{ text: string; error: boolean }>()
  const [account, setAccount] = useState('')
  const [password, setPassword] = useState('')
  const [cookie, setCookie] = useState('')
  const [pluginUrl, setPluginUrl] = useState('')
  const [downloadUrl, setDownloadUrl] = useState('')
  const [downloadName, setDownloadName] = useState('')

  async function loadSettings() {
    const current = await request<Settings>('/getsetting')
    setSettings(current)
    setAccount(current.account || '')
    setSelected(current.mi_did?.split(',').map(value => value.trim()).filter(Boolean) || [])
  }

  useEffect(() => {
    void loadSettings().catch(error => setFeedback({ text: message(error), error: true }))
    request<{ version: string }>('/getversion').then(result => setVersion(result.version)).catch(() => {})
  }, [])

  useEffect(() => {
    if (section !== 'account') return
    let active = true
    let timer: number
    async function poll() {
      try {
        const data = await request<Session>('/api/ui/session')
        if (active) {
          setSession(data)
          if (data.state !== 'pending') setQr('')
        }
      } catch (error) {
        if (active) setFeedback({ text: message(error), error: true })
      }
      if (active) timer = window.setTimeout(poll, 1800)
    }
    void poll()
    return () => { active = false; window.clearTimeout(timer) }
  }, [section])

  useEffect(() => {
    let active = true
    let timer: number
    async function fetchSection() {
      try {
        if (section === 'plugins') {
          const data = await request<{ data: Plugin[] }>('/api/js-plugins')
          if (active) setPlugins(Array.isArray(data.data) ? data.data : [])
        }
        if (section === 'downloads') {
          const data = await request<{ tasks: Record<string, Task> }>('/download_progress')
          if (active) setTasks(data.tasks || {})
        }
        if (section === 'logs') {
          const data = await request<{ lines: string[] }>('/api/ui/log')
          if (active) setLog(data.lines.join('\n'))
        }
      } catch (error) {
        if (active) setFeedback({ text: message(error), error: true })
      }
      if (active && section === 'downloads') timer = window.setTimeout(fetchSection, 2200)
    }
    void fetchSection()
    return () => { active = false; window.clearTimeout(timer) }
  }, [section])

  async function act(action: () => Promise<void>, confirmation = '') {
    if (busy) return
    setBusy(true)
    setFeedback(undefined)
    try {
      await action()
      if (confirmation) setFeedback({ text: confirmation, error: false })
    } catch (error) {
      setFeedback({ text: message(error), error: true })
    } finally {
      setBusy(false)
    }
  }

  function saveAccount(e: FormEvent) {
    e.preventDefault()
    const patch: Record<string, string> = { account: account.trim() }
    if (password) patch.password = password
    if (cookie.trim()) patch.cookie = cookie.trim()
    void act(async () => {
      await request('/savesetting', patch)
      setPassword('')
      setCookie('')
      await loadSettings()
      await onChange()
    }, '账号设置已保存')
  }

  function findDevices() {
    void act(async () => {
      const result = await request<{ devices: Array<{ miotDID: string; name: string }> }>('/device_list')
      const devices = (result.devices || []).filter(item => item.miotDID).map(item => ({ did: String(item.miotDID), name: item.name }))
      setDiscovered(devices)
      if (!devices.length) throw new Error('没有发现音箱，请检查小米授权和设备网络')
    }, '已刷新可用音箱')
  }

  async function refreshPlugins() {
    const result = await request<{ data: Plugin[] }>('/api/js-plugins')
    setPlugins(result.data || [])
  }

  async function refreshTasks() {
    const result = await request<{ tasks: Record<string, Task> }>('/download_progress')
    setTasks(result.tasks || {})
  }

  const devices = new Map([...Object.values(settings?.devices || {}), ...discovered].filter(item => item.did).map(item => [item.did, item]))
  for (const id of selected) if (!devices.has(id)) devices.set(id, { did: id, name: '已配置的小爱音箱' })
  const qrStatus = session?.state === 'pending' ? '等待扫码' : session?.state === 'success' ? '已完成扫码授权' :
    session?.state === 'expired' ? '二维码已过期' : session?.state === 'failed' ? '扫码授权失败' :
    session?.speaker_session ? '小米服务会话已建立' : '等待小米授权'

  return <>
    <div className="page-heading"><div><h1>设置</h1></div></div>
    <nav className="tabs" aria-label="设置分类">{sections.map(({ id, title, icon: Icon }) => <button key={id}
      aria-current={id === section ? 'page' : undefined} type="button" onClick={() => { setFeedback(undefined); setSection(id) }}><Icon />{title}</button>)}</nav>
    {feedback && <div role={feedback.error ? 'alert' : 'status'} className={feedback.error ? 'notice' : 'success'}>{feedback.text}</div>}
    <div className="admin-grid">
      {section === 'account' && <>
        <Panel title="扫码授权">
          <p role="status">{qrStatus}</p>
          {qr && <img className="qr" alt="小米账号登录二维码" src={qr.startsWith('data:image/png;base64,') ? qr : mediaUrl(qr)} />}
          <button className="primary" type="button" disabled={busy} onClick={() => { void act(async () => {
            const result = await request<{ qrcode_url: string; already_logged_in?: boolean }>('/api/get_qrcode')
            setQr(result.qrcode_url)
            setSession(await request<Session>('/api/ui/session'))
          }) }}><QrCode /> 获取二维码</button>
        </Panel>
        <Panel title="账号登录">
          <form className="form" onSubmit={saveAccount}>
            <label>小米账号<input autoComplete="username" value={account} onChange={e => setAccount(e.target.value)} /></label>
            <label>密码<input type="password" autoComplete="current-password" placeholder="留空保留已保存的密码" value={password} onChange={e => setPassword(e.target.value)} /></label>
            <label>Cookie<input type="password" autoComplete="off" placeholder="留空保留已保存的 Cookie" value={cookie} onChange={e => setCookie(e.target.value)} /></label>
            <button type="submit" disabled={busy || !settings} className="primary">保存账号</button>
          </form>
        </Panel>
      </>}
      {section === 'devices' && <Panel title="选择可用音箱">
        <p>所选音箱会出现在播放器的设备菜单里。</p>
        <div className="form">{[...devices.values()].map(item => <label className="check" key={item.did}>
          <input type="checkbox" checked={selected.includes(item.did)} onChange={e => {
            setSelected(previous => e.target.checked ? [...previous, item.did] : previous.filter(id => id !== item.did))
          }} />{item.name}
        </label>)}</div>
        {!devices.size && <p className="empty">还没有可用音箱</p>}
        <div className="actions"><button type="button" disabled={busy} onClick={findDevices}><RefreshCw /> 搜索设备</button>
          <button className="primary" disabled={busy || !settings} type="button" onClick={() => { void act(async () => {
            await request('/savesetting', { mi_did: selected.join(',') }); await loadSettings(); await onChange()
          }, '音箱配置已保存') }}>保存选择</button></div>
      </Panel>}
      {section === 'plugins' && <>
        <Panel title="已安装插件">
          {!plugins.length && <p className="empty">没有可显示的音源插件</p>}
          {plugins.map(plugin => <div className="entry" key={plugin.name}><div><strong>{plugin.name}</strong><small>{plugin.version || plugin.description}</small></div>
            <div className="actions">
              <button type="button" disabled={busy} onClick={() => { void act(async () => {
                await request('/api/js-plugins/' + encodeURIComponent(plugin.name) + (plugin.enabled ? '/disable' : '/enable'), undefined, 'PUT')
                await refreshPlugins()
              }) }}>{plugin.enabled ? '停用' : '启用'}</button>
              <button type="button" className="danger" disabled={busy} onClick={() => {
                if (window.confirm(`卸载插件「${plugin.name}」？`)) void act(async () => {
                  await request('/api/js-plugins/' + encodeURIComponent(plugin.name) + '/uninstall', undefined, 'DELETE')
                  await refreshPlugins()
                })
              }}>卸载</button>
            </div>
          </div>)}
        </Panel>
        <Panel title="导入插件">
          <form className="form" onSubmit={e => { e.preventDefault(); if (window.confirm('安装这个音源插件？')) void act(async () => {
            await request('/api/js-plugins/import-online', { url: pluginUrl.trim() }); setPluginUrl(''); await refreshPlugins()
          }, '插件已导入') }}>
            <label>插件地址<input type="url" placeholder="https://…" required value={pluginUrl} onChange={e => setPluginUrl(e.target.value)} /></label>
            <button className="primary" type="submit" disabled={busy}>导入地址</button>
          </form>
          <label className="file-control">上传 JS 文件<input type="file" accept=".js" disabled={busy} onChange={e => {
            const file = e.target.files?.[0]
            e.target.value = ''
            if (!file || !window.confirm(`安装插件「${file.name}」？`)) return
            const data = new FormData()
            data.append('file', file)
            void act(async () => { await request('/api/js-plugins/upload', data); await refreshPlugins() }, '插件已上传')
          }} /></label>
        </Panel>
      </>}
      {section === 'downloads' && <>
        <Panel title="添加下载">
          <form className="form" onSubmit={e => { e.preventDefault(); void act(async () => {
            await request('/downloadonemusic', { name: downloadName.trim(), url: downloadUrl.trim() })
            setDownloadName(''); setDownloadUrl(''); await refreshTasks()
          }, '下载任务已提交') }}>
            <label>歌曲名称<input required value={downloadName} onChange={e => setDownloadName(e.target.value)} /></label>
            <label>音源地址<input type="url" required placeholder="https://…" value={downloadUrl} onChange={e => setDownloadUrl(e.target.value)} /></label>
            <button className="primary" type="submit" disabled={busy}>开始下载</button>
          </form>
        </Panel>
        <Panel title="任务列表">
          {!Object.keys(tasks).length && <p className="empty">暂无下载任务</p>}
          {Object.entries(tasks).map(([id, task]) => <div className="entry download-entry" key={id}><div>
            <strong>{task.current_song || task.dirname || '音乐下载'}</strong>
            <small>{({pending:'等待中',downloading:'下载中',paused:'已暂停',completed:'已完成',failed:'失败',stopped:'已停止'} as Record<string,string>)[task.status] || task.status} · {task.completed}/{task.total}</small>
            <progress max={100} value={task.progress} aria-label="下载进度" />
          </div><div className="actions">
            {(task.status === 'downloading' || task.status === 'pending') && <button disabled={busy} type="button" onClick={() => { void act(async () => { await request(query('/pause_download', { task_id: id }), {}); await refreshTasks() }) }}>暂停</button>}
            {task.status === 'paused' && <button disabled={busy} type="button" onClick={() => { void act(async () => { await request(query('/resume_download', { task_id: id }), {}); await refreshTasks() }) }}>继续</button>}
            {['stopped', 'failed'].includes(task.status) && <button disabled={busy} type="button" onClick={() => { void act(async () => { await request(query('/restart_download', { task_id: id }), {}); await refreshTasks() }) }}>重试</button>}
          </div></div>)}
        </Panel>
      </>}
      {section === 'system' && <>
        <Panel title="运行信息"><dl><dt>界面版本</dt><dd>XiaoMusic Music UI 1.0</dd><dt>服务版本</dt><dd>{version || '读取中'}</dd><dt>曲库目录</dt><dd>{settings?.music_path || '—'}</dd><dt>下载目录</dt><dd>{settings?.download_path || '—'}</dd></dl>
          <div className="actions"><a href="/classic">经典界面</a><a href="https://github.com/CosmicWalter/xiaomusic" target="_blank" rel="noreferrer">项目仓库</a></div>
        </Panel>
        {settings && <Panel title="运行设置"><form className="form" onSubmit={e => { e.preventDefault(); void act(async () => {
          await request('/api/system/modifiysetting', { enable_pull_ask: settings.enable_pull_ask, verbose: settings.verbose })
          await loadSettings()
        }, '系统设置已保存') }}>
          <label className="check"><input type="checkbox" checked={!!settings.enable_pull_ask} onChange={e => setSettings({ ...settings, enable_pull_ask: e.target.checked })} />轮询音箱语音指令</label>
          <label className="check"><input type="checkbox" checked={!!settings.verbose} onChange={e => setSettings({ ...settings, verbose: e.target.checked })} />详细日志</label>
          <button className="primary" type="submit" disabled={busy}>保存设置</button>
        </form></Panel>}
      </>}
      {section === 'logs' && <Panel title="最近日志">
        <div className="actions"><button disabled={busy} type="button" onClick={() => { void act(async () => {
          const result = await request<{ lines: string[] }>('/api/ui/log'); setLog(result.lines.join('\n'))
        }) }}><RefreshCw /> 刷新日志</button><a href="/downloadlog">下载完整日志</a></div>
        <pre className="log">{log || '暂无日志'}</pre>
      </Panel>}
    </div>
  </>
}
