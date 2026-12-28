import { useEffect, useRef, useState } from 'react'
import {
  Camera,
  Check,
  CircleStop,
  Clipboard,
  CloudUpload,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  Laptop,
  Mic,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Sparkles,
  X,
} from 'lucide-react'
import { deleteRecording, uploadRecording } from './upload'
import { useRecorder } from './useRecorder'
import type { UploadSettings } from './types'

const API_DEFAULT = import.meta.env.VITE_API_URL ?? ''
const LOCAL_ONLY = import.meta.env.MODE === 'local-only'

function formatTime(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, '0')
  const rest = (seconds % 60).toString().padStart(2, '0')
  return `${minutes}:${rest}`
}

function formatBytes(bytes: number) {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

function loadSettings(): UploadSettings {
  return {
    apiUrl: localStorage.getItem('recnutri-api-url') ?? API_DEFAULT,
    password: sessionStorage.getItem('recnutri-upload-password') ?? '',
  }
}

export default function App() {
  const recorder = useRecorder()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [settings, setSettings] = useState<UploadSettings>(loadSettings)
  const [showPassword, setShowPassword] = useState(false)
  const [title, setTitle] = useState('Explicação do plano alimentar')
  const [uploadPercent, setUploadPercent] = useState(0)
  const [uploadMessage, setUploadMessage] = useState('')
  const [uploading, setUploading] = useState(false)
  const [share, setShare] = useState<{ shareUrl: string; shareId: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as BeforeInstallPromptEvent)
    }
    window.addEventListener('beforeinstallprompt', onPrompt)
    return () => window.removeEventListener('beforeinstallprompt', onPrompt)
  }, [])

  const saveSettings = () => {
    localStorage.setItem('recnutri-api-url', settings.apiUrl)
    sessionStorage.setItem('recnutri-upload-password', settings.password)
    setSettingsOpen(false)
  }

  const startRecording = async () => {
    if (canvasRef.current) await recorder.start(canvasRef.current)
  }

  const download = () => {
    if (!recorder.result) return
    const link = document.createElement('a')
    const day = recorder.result.createdAt.toISOString().slice(0, 10)
    link.href = recorder.result.url
    link.download = `recnutri-${day}.webm`
    link.click()
  }

  const publish = async () => {
    if (!recorder.result) return
    if (!settings.password) {
      setSettingsOpen(true)
      return
    }
    setUploading(true)
    setShare(null)
    try {
      const published = await uploadRecording(recorder.result.blob, title, settings, (progress) => {
        setUploadPercent(progress.percent)
        setUploadMessage(progress.message)
      })
      setShare(published)
    } catch (error) {
      setUploadMessage(error instanceof Error ? error.message : 'Não foi possível publicar o vídeo.')
    } finally {
      setUploading(false)
    }
  }

  const copyLink = async () => {
    if (!share) return
    await navigator.clipboard.writeText(share.shareUrl)
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  const removeOnline = async () => {
    if (!share || !window.confirm('Excluir este vídeo online? O link deixará de funcionar.')) return
    try {
      await deleteRecording(share.shareId, settings)
      setShare(null)
      setUploadMessage('Vídeo online excluído.')
    } catch (error) {
      setUploadMessage(error instanceof Error ? error.message : 'Não foi possível excluir.')
    }
  }

  const active = recorder.status === 'recording' || recorder.status === 'paused'

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="RecNutri, início">
          <span className="brand-mark"><Camera size={20} strokeWidth={2.5} /></span>
          <span>RecNutri</span>
        </a>
        <div className="top-actions">
          {installPrompt && (
            <button className="quiet-button" onClick={() => void installPrompt.prompt()}>
              <Download size={17} strokeWidth={2} /> Instalar aplicativo
            </button>
          )}
          {!LOCAL_ONLY && <button className="icon-button" onClick={() => setSettingsOpen(true)} aria-label="Configurações de publicação">
            <Settings size={20} strokeWidth={2} />
          </button>}
        </div>
      </header>

      <section className="hero">
        <div>
          <span className="eyebrow"><Sparkles size={15} strokeWidth={2} /> simples, privado e gratuito</span>
          <h1>Sua explicação,<br /><em>mais humana.</em></h1>
          <p>Grave a tela, seu rosto e sua voz juntos. Ideal para explicar o plano alimentar sem complicação.</p>
        </div>
        <div className="trust-note">
          <span className="trust-dot" />
          {LOCAL_ONLY ? 'A gravação fica no seu computador.' : 'O vídeo só sai do computador quando você escolhe publicar.'}
        </div>
      </section>

      <section className="recorder-card">
        {recorder.status !== 'finished' && <div className={`preview ${active ? 'is-recording' : ''}`}>
          <canvas ref={canvasRef} aria-hidden={!active} />
          {!active && (
            <div className="empty-preview">
              <div className="preview-orbit">
                <Laptop size={36} strokeWidth={1.75} />
                <span className="mini-camera"><Camera size={18} strokeWidth={2} /></span>
              </div>
              <strong>Sua gravação aparece aqui</strong>
              <span>Você escolherá qual tela ou janela compartilhar.</span>
            </div>
          )}
          {active && (
            <div className="recording-badge"><span /> {recorder.status === 'paused' ? 'PAUSADO' : 'GRAVANDO'} · {formatTime(recorder.elapsed)}</div>
          )}
        </div>}

        {recorder.status === 'finished' && recorder.result ? (
          <div className="result-layout">
            <div className="result-player">
              <video src={recorder.result.url} controls playsInline />
              <div className="result-meta">
                <span>{formatTime(recorder.result.durationSeconds)}</span>
                <span>{formatBytes(recorder.result.blob.size)}</span>
                <span>WebM</span>
              </div>
            </div>
            <div className="result-actions">
              <span className="success-label"><Check size={15} strokeWidth={2.5} /> Gravação concluída</span>
              <h2>Seu vídeo está pronto.</h2>
              {!LOCAL_ONLY && <label className="field">
                <span>Título para o paciente</span>
                <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} />
              </label>}
              <div className="action-stack">
                <button className="primary-button" onClick={download}>
                  <Download size={19} strokeWidth={2.5} /> Baixar no computador
                </button>
                {!LOCAL_ONLY && <button className="secondary-button" onClick={() => void publish()} disabled={uploading}>
                  <CloudUpload size={19} strokeWidth={2.5} /> {uploading ? 'Publicando…' : 'Publicar e criar link'}
                </button>}
              </div>
              {(uploading || uploadMessage) && (
                <div className="upload-status" role="status">
                  {uploading && <div className="progress"><span style={{ width: `${uploadPercent}%` }} /></div>}
                  <span>{uploadMessage}</span>
                </div>
              )}
              {share && (
                <div className="share-box">
                  <span>Link exclusivo do paciente</span>
                  <div>
                    <input readOnly value={share.shareUrl} aria-label="Link do vídeo" />
                    <button className="copy-button" onClick={() => void copyLink()} aria-label="Copiar link">
                      <Clipboard className={copied ? 'hidden-icon' : ''} size={18} strokeWidth={2} />
                      <Check className={copied ? '' : 'hidden-icon'} size={18} strokeWidth={2} />
                    </button>
                  </div>
                  <div className="share-links">
                    <a href={share.shareUrl} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Abrir link</a>
                    <button onClick={() => void removeOnline()}>Excluir da internet</button>
                  </div>
                </div>
              )}
              <button className="reset-button" onClick={() => { recorder.reset(); setShare(null); setUploadMessage('') }}>
                <RotateCcw size={16} strokeWidth={2} /> Fazer nova gravação
              </button>
            </div>
          </div>
        ) : (
          <div className="controls-area">
            <div className="source-pills">
              <span><Laptop size={17} strokeWidth={2} /> Tela</span>
              <span><Camera size={17} strokeWidth={2} /> Webcam</span>
              <span><Mic size={17} strokeWidth={2} /> Microfone</span>
            </div>
            {!active ? (
              <div className="start-zone">
                <button className="record-button" onClick={() => void startRecording()} disabled={recorder.status === 'preparing'}>
                  <span className="record-dot" /> {recorder.status === 'preparing' ? 'Preparando…' : 'Iniciar gravação'}
                </button>
                <span>Na próxima etapa, escolha a tela ou janela do plano alimentar.</span>
              </div>
            ) : (
              <div className="live-controls">
                <button className="pause-button" onClick={recorder.pause}>
                  {recorder.status === 'paused' ? <Play size={20} fill="currentColor" /> : <Pause size={20} fill="currentColor" />}
                  {recorder.status === 'paused' ? 'Continuar' : 'Pausar'}
                </button>
                <button className="stop-button" onClick={recorder.stop}>
                  <CircleStop size={20} fill="currentColor" /> Encerrar e salvar
                </button>
              </div>
            )}
            {recorder.error && <p className="error-message" role="alert">{recorder.error}</p>}
          </div>
        )}
      </section>

      <section className="steps" aria-label="Como funciona">
        <article><b>1</b><div><strong>Escolha a tela</strong><span>Uma janela específica ou a tela inteira.</span></div></article>
        <article><b>2</b><div><strong>Explique naturalmente</strong><span>Seu rosto fica no canto do vídeo.</span></div></article>
        <article><b>3</b><div><strong>{LOCAL_ONLY ? 'Baixe a gravação' : 'Baixe ou compartilhe'}</strong><span>{LOCAL_ONLY ? 'Salve o vídeo no computador.' : 'Salve o arquivo ou gere um link.'}</span></div></article>
      </section>

      {settingsOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={() => setSettingsOpen(false)}>
          <section className="modal" role="dialog" aria-modal="true" aria-labelledby="settings-title" onMouseDown={(event) => event.stopPropagation()}>
            <button className="modal-close" onClick={() => setSettingsOpen(false)} aria-label="Fechar"><X size={20} strokeWidth={2} /></button>
            <span className="modal-icon"><CloudUpload size={24} strokeWidth={2} /></span>
            <h2 id="settings-title">Publicação online</h2>
            <p>A senha protege sua área de envio. Ela fica salva apenas até você fechar o aplicativo.</p>
            <label className="field">
              <span>Endereço do servidor</span>
              <input
                value={settings.apiUrl}
                onChange={(event) => setSettings({ ...settings, apiUrl: event.target.value })}
                placeholder="Vazio quando publicado junto com o app"
              />
            </label>
            <label className="field">
              <span>Senha de publicação</span>
              <div className="password-field">
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={settings.password}
                  onChange={(event) => setSettings({ ...settings, password: event.target.value })}
                  placeholder="Sua senha secreta"
                />
                <button onClick={() => setShowPassword(!showPassword)} aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}>
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
            </label>
            <button className="primary-button" onClick={saveSettings}>Salvar configurações</button>
          </section>
        </div>
      )}
    </main>
  )
}
