interface Env {
  VIDEOS: R2Bucket
  ASSETS: Fetcher
  UPLOAD_PASSWORD: string
  APP_ORIGIN?: string
}

interface CompleteBody {
  parts: R2UploadedPart[]
}

const PART_SIZE = 8 * 1024 * 1024
const MAX_VIDEO_SIZE = 5 * 1024 * 1024 * 1024
const ID_PATTERN = /^[a-zA-Z0-9_-]{20,80}$/

function json(data: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers)
  headers.set('content-type', 'application/json; charset=utf-8')
  return new Response(JSON.stringify(data), { ...init, headers })
}

function text(message: string, status = 400) {
  return new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8' } })
}

function cors(request: Request, env: Env) {
  const origin = request.headers.get('origin')
  if (!origin) return {}
  const allowed = env.APP_ORIGIN?.replace(/\/$/, '')
  if (allowed && origin !== allowed && !origin.startsWith('http://localhost:')) return {}
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'access-control-allow-headers': 'content-type, x-upload-password',
    'access-control-max-age': '86400',
    vary: 'Origin',
  }
}

function withCors(response: Response, request: Request, env: Env) {
  const result = new Response(response.body, response)
  Object.entries(cors(request, env)).forEach(([key, value]) => result.headers.set(key, value))
  return result
}

function authorized(request: Request, env: Env) {
  const supplied = request.headers.get('x-upload-password') ?? ''
  return Boolean(env.UPLOAD_PASSWORD && supplied && supplied === env.UPLOAD_PASSWORD)
}

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

function videoKey(id: string) {
  return `videos/${id}.webm`
}

function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;',
  })[character]!)
}

function viewerHtml(id: string, title: string) {
  const safeTitle = escapeHtml(title || 'Vídeo compartilhado')
  return `<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow,noarchive"><meta name="theme-color" content="#173f35">
<title>${safeTitle} · RecNutri</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;min-height:100dvh;display:grid;place-items:center;padding:24px;background:#eef1e9;color:#18352d;font:16px system-ui,sans-serif}
main{width:min(980px,100%)}header{display:flex;align-items:center;gap:10px;margin-bottom:18px;font-weight:750}.mark{width:34px;height:34px;display:grid;place-items:center;border-radius:11px;background:#173f35;color:#d9ff80}
.card{padding:10px;border:1px solid rgb(0 0 0/.12);border-radius:24px;background:#fff;box-shadow:0 24px 70px rgb(22 55 44/.14)}video{width:100%;display:block;border-radius:14px;background:#101513}h1{margin:22px 8px 6px;font-size:clamp(22px,4vw,34px);letter-spacing:-.035em}.note{margin:0 8px 16px;color:#66736d;font-size:13px}footer{margin-top:18px;color:#738079;font-size:12px;text-align:center}
</style></head><body><main><header><span class="mark">●</span>RecNutri</header><section class="card"><video controls playsinline preload="metadata" controlslist="nodownload"><source src="/media/${id}" type="video/webm">Seu navegador não consegue reproduzir este vídeo.</video><h1>${safeTitle}</h1><p class="note">Conteúdo compartilhado de forma privada para você.</p></section><footer>Este link é exclusivo. Não encaminhe sem autorização.</footer></main></body></html>`
}

function parseRange(header: string | null, size: number): { offset: number; length: number } | null {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match) return null
  const [, startText, endText] = match
  if (!startText && !endText) return null
  if (!startText) {
    const suffix = Math.min(Number(endText), size)
    return { offset: size - suffix, length: suffix }
  }
  const offset = Number(startText)
  if (!Number.isSafeInteger(offset) || offset >= size) return null
  const end = endText ? Math.min(Number(endText), size - 1) : size - 1
  if (!Number.isSafeInteger(end) || end < offset) return null
  return { offset, length: end - offset + 1 }
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204 })
  if (!authorized(request, env)) return text('Senha de publicação incorreta.', 401)

  if (request.method === 'POST' && url.pathname === '/api/uploads') {
    const body = await request.json<{ title?: string; contentType?: string; size?: number }>().catch(() => null)
    if (!body || !Number.isFinite(body.size) || body.size! <= 0 || body.size! > MAX_VIDEO_SIZE) {
      return text('Tamanho de vídeo inválido ou acima de 5 GB.')
    }
    const id = randomId()
    const title = (body.title || 'Explicação do plano alimentar').trim().slice(0, 100)
    const multipart = await env.VIDEOS.createMultipartUpload(videoKey(id), {
      httpMetadata: { contentType: 'video/webm', cacheControl: 'private, max-age=3600' },
      customMetadata: { title, createdAt: new Date().toISOString() },
    })
    return json({
      shareId: id,
      uploadId: multipart.uploadId,
      partSize: PART_SIZE,
      shareUrl: `${url.origin}/v/${id}`,
    })
  }

  const partMatch = /^\/api\/uploads\/([^/]+)\/parts\/(\d+)$/.exec(url.pathname)
  if (request.method === 'PUT' && partMatch) {
    const [, id, partText] = partMatch
    const uploadId = url.searchParams.get('uploadId')
    const partNumber = Number(partText)
    if (!ID_PATTERN.test(id) || !uploadId || !Number.isInteger(partNumber) || partNumber < 1 || !request.body) {
      return text('Parte de upload inválida.')
    }
    try {
      const upload = env.VIDEOS.resumeMultipartUpload(videoKey(id), uploadId)
      const part = await upload.uploadPart(partNumber, request.body)
      return json(part)
    } catch (error) {
      return text(error instanceof Error ? error.message : 'Falha ao enviar parte.')
    }
  }

  const completeMatch = /^\/api\/uploads\/([^/]+)\/complete$/.exec(url.pathname)
  if (request.method === 'POST' && completeMatch) {
    const id = completeMatch[1]
    const uploadId = url.searchParams.get('uploadId')
    const body = await request.json<CompleteBody>().catch(() => null)
    if (!ID_PATTERN.test(id) || !uploadId || !body?.parts?.length) return text('Conclusão de upload inválida.')
    try {
      await env.VIDEOS.resumeMultipartUpload(videoKey(id), uploadId).complete(body.parts)
      return json({ ok: true, shareUrl: `${url.origin}/v/${id}` })
    } catch (error) {
      return text(error instanceof Error ? error.message : 'Falha ao concluir upload.')
    }
  }

  const abortMatch = /^\/api\/uploads\/([^/]+)$/.exec(url.pathname)
  if (request.method === 'DELETE' && abortMatch) {
    const id = abortMatch[1]
    const uploadId = url.searchParams.get('uploadId')
    if (!ID_PATTERN.test(id) || !uploadId) return text('Upload inválido.')
    await env.VIDEOS.resumeMultipartUpload(videoKey(id), uploadId).abort().catch(() => undefined)
    return new Response(null, { status: 204 })
  }

  const deleteMatch = /^\/api\/videos\/([^/]+)$/.exec(url.pathname)
  if (request.method === 'DELETE' && deleteMatch) {
    const id = deleteMatch[1]
    if (!ID_PATTERN.test(id)) return text('Vídeo inválido.')
    await env.VIDEOS.delete(videoKey(id))
    return new Response(null, { status: 204 })
  }

  return text('Rota não encontrada.', 404)
}

async function handleViewer(id: string, env: Env) {
  if (!ID_PATTERN.test(id)) return text('Vídeo não encontrado.', 404)
  const object = await env.VIDEOS.head(videoKey(id))
  if (!object) return text('Este vídeo não está mais disponível.', 404)
  return new Response(viewerHtml(id, object.customMetadata?.title ?? 'Vídeo compartilhado'), {
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'content-security-policy': "default-src 'none'; media-src 'self'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'",
      'referrer-policy': 'no-referrer',
    },
  })
}

async function handleMedia(id: string, request: Request, env: Env) {
  if (!ID_PATTERN.test(id)) return text('Vídeo não encontrado.', 404)
  const key = videoKey(id)
  const head = await env.VIDEOS.head(key)
  if (!head) return text('Vídeo não encontrado.', 404)
  const range = parseRange(request.headers.get('range'), head.size)
  if (request.headers.has('range') && !range) {
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${head.size}` } })
  }
  const object = await env.VIDEOS.get(key, range ? { range } : undefined)
  if (!object) return text('Vídeo não encontrado.', 404)
  const headers = new Headers({
    'content-type': 'video/webm',
    'accept-ranges': 'bytes',
    'cache-control': 'private, max-age=3600',
    'content-length': String(range?.length ?? head.size),
    'x-content-type-options': 'nosniff',
  })
  if (range) headers.set('content-range', `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`)
  return new Response(object.body, { status: range ? 206 : 200, headers })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    try {
      if (url.pathname.startsWith('/api/')) return withCors(await handleApi(request, env, url), request, env)
      const viewer = /^\/v\/([^/]+)$/.exec(url.pathname)
      if (viewer) return handleViewer(viewer[1], env)
      const media = /^\/media\/([^/]+)$/.exec(url.pathname)
      if (media) return handleMedia(media[1], request, env)
      return env.ASSETS.fetch(request)
    } catch (error) {
      console.error(error)
      return text('Ocorreu um erro inesperado.', 500)
    }
  },
} satisfies ExportedHandler<Env>
