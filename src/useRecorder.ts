import { useCallback, useEffect, useRef, useState } from 'react'
import type { RecordingResult, RecordingStatus } from './types'

const WIDTH = 1280
const HEIGHT = 720
const VIDEO_BITS_PER_SECOND = 3_000_000

function supportedMimeType() {
  const candidates = [
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9,opus',
    'video/webm',
  ]
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
}

function stopTracks(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => track.stop())
}

export function useRecorder() {
  const [status, setStatus] = useState<RecordingStatus>('idle')
  const [elapsed, setElapsed] = useState(0)
  const [result, setResult] = useState<RecordingResult | null>(null)
  const [error, setError] = useState('')
  const [cameraReady, setCameraReady] = useState(false)
  const cameraRef = useRef<MediaStream | null>(null)
  const screenRef = useRef<MediaStream | null>(null)
  const recorderRef = useRef<MediaRecorder | null>(null)
  const audioContextRef = useRef<AudioContext | null>(null)
  const frameClockRef = useRef<Worker | null>(null)
  const timerRef = useRef<number | null>(null)
  const startedAtRef = useRef(0)
  const pausedAtRef = useRef(0)
  const pausedTotalRef = useRef(0)
  const cameraVideoRef = useRef<HTMLVideoElement | null>(null)

  const release = useCallback(() => {
    stopTracks(screenRef.current)
    stopTracks(cameraRef.current)
    screenRef.current = null
    cameraRef.current = null
    setCameraReady(false)
    frameClockRef.current?.terminate()
    frameClockRef.current = null
    if (timerRef.current) window.clearInterval(timerRef.current)
    void audioContextRef.current?.close()
    audioContextRef.current = null
  }, [])

  useEffect(() => release, [release])

  const prepareCamera = useCallback(async () => {
    setError('')
    try {
      stopTracks(cameraRef.current)
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      cameraRef.current = stream
      if (!cameraVideoRef.current) cameraVideoRef.current = document.createElement('video')
      const video = cameraVideoRef.current
      video.srcObject = stream
      video.muted = true
      video.playsInline = true
      await video.play()
      setCameraReady(true)
      return stream
    } catch (caught) {
      const message = caught instanceof DOMException && caught.name === 'NotAllowedError'
        ? 'A câmera ou o microfone foi bloqueado. Libere a permissão e tente novamente.'
        : 'Não foi possível abrir a câmera e o microfone.'
      setError(message)
      throw caught
    }
  }, [])

  const start = useCallback(async (canvas: HTMLCanvasElement) => {
    setStatus('preparing')
    setError('')
    setResult((previous) => {
      if (previous) URL.revokeObjectURL(previous.url)
      return null
    })

    try {
      const screen = await navigator.mediaDevices.getDisplayMedia({
        video: { frameRate: { ideal: 30, max: 30 } },
        audio: true,
      })
      screenRef.current = screen
      const camera = cameraRef.current ?? await prepareCamera()
      const screenVideo = document.createElement('video')
      screenVideo.srcObject = screen
      screenVideo.muted = true
      screenVideo.playsInline = true
      await screenVideo.play()

      canvas.width = WIDTH
      canvas.height = HEIGHT
      const context = canvas.getContext('2d', { alpha: false })
      if (!context) throw new Error('Canvas indisponível')

      const draw = () => {
        context.fillStyle = '#101513'
        context.fillRect(0, 0, WIDTH, HEIGHT)
        const sw = screenVideo.videoWidth || WIDTH
        const sh = screenVideo.videoHeight || HEIGHT
        const screenScale = Math.min(WIDTH / sw, HEIGHT / sh)
        const dw = sw * screenScale
        const dh = sh * screenScale
        context.drawImage(screenVideo, (WIDTH - dw) / 2, (HEIGHT - dh) / 2, dw, dh)

        const cameraVideo = cameraVideoRef.current
        if (cameraVideo?.videoWidth) {
          const cw = 270
          const ch = 180
          const x = WIDTH - cw - 28
          const y = HEIGHT - ch - 28
          const radius = 22
          context.save()
          context.beginPath()
          context.roundRect(x, y, cw, ch, radius)
          context.clip()
          context.translate(x + cw, y)
          context.scale(-1, 1)
          const sourceRatio = cameraVideo.videoWidth / cameraVideo.videoHeight
          const targetRatio = cw / ch
          let sx = 0
          let sy = 0
          let sourceWidth = cameraVideo.videoWidth
          let sourceHeight = cameraVideo.videoHeight
          if (sourceRatio > targetRatio) {
            sourceWidth = cameraVideo.videoHeight * targetRatio
            sx = (cameraVideo.videoWidth - sourceWidth) / 2
          } else {
            sourceHeight = cameraVideo.videoWidth / targetRatio
            sy = (cameraVideo.videoHeight - sourceHeight) / 2
          }
          context.drawImage(cameraVideo, sx, sy, sourceWidth, sourceHeight, 0, 0, cw, ch)
          context.restore()
          context.strokeStyle = 'rgba(255,255,255,.88)'
          context.lineWidth = 4
          context.beginPath()
          context.roundRect(x, y, cw, ch, radius)
          context.stroke()
        }
      }
      draw()
      const frameClock = new Worker(new URL('./frame-clock.ts', import.meta.url), { type: 'module' })
      frameClockRef.current = frameClock
      frameClock.onmessage = draw

      const audioContext = new AudioContext()
      audioContextRef.current = audioContext
      const destination = audioContext.createMediaStreamDestination()
      for (const stream of [camera, screen]) {
        if (stream.getAudioTracks().length) {
          const source = audioContext.createMediaStreamSource(stream)
          const gain = audioContext.createGain()
          gain.gain.value = stream === camera ? 1 : 0.75
          source.connect(gain).connect(destination)
        }
      }

      const output = canvas.captureStream(24)
      destination.stream.getAudioTracks().forEach((track) => output.addTrack(track))
      const mimeType = supportedMimeType()
      const recorder = new MediaRecorder(output, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: VIDEO_BITS_PER_SECOND,
        audioBitsPerSecond: 128_000,
      })
      recorderRef.current = recorder
      const chunks: Blob[] = []
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size) chunks.push(event.data)
      })
      recorder.addEventListener('stop', () => {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' })
        const durationSeconds = Math.max(1, Math.round((performance.now() - startedAtRef.current - pausedTotalRef.current) / 1000))
        setResult({ blob, url: URL.createObjectURL(blob), durationSeconds, createdAt: new Date() })
        setStatus('finished')
        release()
      })

      screen.getVideoTracks()[0].addEventListener('ended', () => {
        if (recorder.state === 'paused' && pausedAtRef.current) {
          pausedTotalRef.current += performance.now() - pausedAtRef.current
          pausedAtRef.current = 0
        }
        if (recorder.state !== 'inactive') recorder.stop()
      }, { once: true })

      pausedTotalRef.current = 0
      startedAtRef.current = performance.now()
      setElapsed(0)
      recorder.start(1000)
      setStatus('recording')
      timerRef.current = window.setInterval(() => {
        const currentPause = pausedAtRef.current ? performance.now() - pausedAtRef.current : 0
        setElapsed(Math.floor((performance.now() - startedAtRef.current - pausedTotalRef.current - currentPause) / 1000))
      }, 500)
    } catch (caught) {
      if (caught instanceof DOMException && caught.name === 'NotAllowedError') {
        setError('A seleção de tela foi cancelada ou bloqueada.')
      } else {
        setError('Não foi possível iniciar a gravação. Tente fechar outros gravadores e repetir.')
      }
      setStatus('idle')
      release()
    }
  }, [prepareCamera, release])

  const pause = useCallback(() => {
    const recorder = recorderRef.current
    if (!recorder) return
    if (recorder.state === 'recording') {
      recorder.pause()
      pausedAtRef.current = performance.now()
      setStatus('paused')
    } else if (recorder.state === 'paused') {
      pausedTotalRef.current += performance.now() - pausedAtRef.current
      pausedAtRef.current = 0
      recorder.resume()
      setStatus('recording')
    }
  }, [])

  const stop = useCallback(() => {
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') {
      if (recorder.state === 'paused' && pausedAtRef.current) {
        pausedTotalRef.current += performance.now() - pausedAtRef.current
        pausedAtRef.current = 0
      }
      recorder.stop()
    }
  }, [])

  const reset = useCallback(() => {
    if (result) URL.revokeObjectURL(result.url)
    setResult(null)
    setElapsed(0)
    setError('')
    setStatus('idle')
  }, [result])

  return { status, elapsed, result, error, cameraReady, prepareCamera, start, pause, stop, reset }
}
