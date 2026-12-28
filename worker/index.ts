import { MAX_VIDEO_SIZE, PART_SIZE, SharedVideo } from './video'
export { SharedVideo } from './video'

interface Env {
  VIDEOS: DurableObjectNamespace<SharedVideo>
  ASSETS: Fetcher
  PUBLISH_KEY_HASH: string
}

const ID_PATTERN = /^[a-zA-Z0-9_-]{24}$/

function text(message: string, status = 400) {
  return new Response(message, { status, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' } })
}

async function authorized(request: Request, env: Env) {
  const supplied = request.headers.get('x-upload-password') ?? ''
  if (supplied.length < 24 || supplied.length > 100 || !env.PUBLISH_KEY_HASH) return false
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(supplied)))
  const expected = env.PUBLISH_KEY_HASH.match(/.{2}/g)?.map((pair) => parseInt(pair, 16))
  if (!expected || expected.length !== hash.length) return false
  return hash.reduce((diff, byte, index) => diff | (byte ^ expected[index]), 0) === 0
}

function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(18))
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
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
</style></head><body><main><header><span class="mark">●</span>RecNutri</header><section class="card"><video controls playsinline preload="metadata" controlslist="nodownload"><source src="/media/${id}" type="video/webm">Seu navegador não consegue reproduzir este vídeo.</video><h1>${safeTitle}</h1><p class="note">O link fica disponível por até sete dias.</p></section><footer>Este link é exclusivo. Não encaminhe sem autorização.</footer></main></body></html>`
}

function parseRange(header: string | null, size: number): { offset: number; length: number } | null {
  if (!header) return null
  const match = /^bytes=(\d*)-(\d*)$/.exec(header)
  if (!match) return null
  const [, startText, endText] = match
  if (!startText && !endText) return null
  if (!startText) {
    const suffix = Math.min(Number(endText), size)
    return suffix > 0 ? { offset: size - suffix, length: suffix } : null
  }
  const offset = Number(startText)
  if (!Number.isSafeInteger(offset) || offset >= size) return null
  const end = endText ? Math.min(Number(endText), size - 1) : size - 1
  if (!Number.isSafeInteger(end) || end < offset) return null
  return { offset, length: end - offset + 1 }
}

async function handleApi(request: Request, env: Env, url: URL): Promise<Response> {
  const origin = request.headers.get('origin')
  if (origin && origin !== url.origin) return text('Origem não autorizada.', 403)
  if (!(await authorized(request, env))) return text('Senha de publicação incorreta.', 401)

  if (request.method === 'POST' && url.pathname === '/api/uploads') {
    const body = await request.json<{ title?: string; size?: number }>().catch(() => null)
    if (!body || typeof body.size !== 'number' || !Number.isSafeInteger(body.size) ||
        body.size < 1 || body.size > MAX_VIDEO_SIZE) {
      return text(`A publicação aceita vídeos de até ${MAX_VIDEO_SIZE / PART_SIZE} MB.`, 413)
    }
    const id = randomId()
    const title = (typeof body.title === 'string' ? body.title.trim().slice(0, 100) : '') || 'Vídeo compartilhado'
    await env.VIDEOS.getByName(id).start(title, body.size)
    return Response.json({ shareId: id, partSize: PART_SIZE, shareUrl: url.origin + '/v/' + id })
  }

  const match = /^\/api\/uploads\/([\w-]{24})(?:\/(complete|parts\/(\d+)))?$/.exec(url.pathname)
  if (match) {
    const video = env.VIDEOS.getByName(match[1])
    if (request.method === 'PUT' && match[3]) {
      const number = Number(match[3])
      const size = Number(request.headers.get('content-length'))
      if (!Number.isSafeInteger(number) || number < 1 || number > MAX_VIDEO_SIZE / PART_SIZE ||
          !Number.isSafeInteger(size) || size < 1 || size > PART_SIZE) return text('Parte inválida.')
      const bytes = await request.arrayBuffer()
      if (bytes.byteLength !== size || !(await video.putPart(number, bytes))) return text('Parte inválida.')
      return new Response(null, { status: 204 })
    }
    if (request.method === 'POST' && match[2] === 'complete') {
      return await video.publish() ? new Response(null, { status: 204 }) : text('Envio incompleto.', 409)
    }
    if (request.method === 'DELETE' && !match[2]) {
      await video.remove()
      return new Response(null, { status: 204 })
    }
  }
  return text('Rota não encontrada.', 404)
}

async function handleViewer(id: string, env: Env) {
  if (!ID_PATTERN.test(id)) return text('Vídeo não encontrado.', 404)
  const object = await env.VIDEOS.getByName(id).info()
  if (!object) return text('Este vídeo não está mais disponível.', 404)
  return new Response(viewerHtml(id, object.title), {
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
  const video = env.VIDEOS.getByName(id)
  const head = await video.info()
  if (!head) return text('Vídeo não encontrado.', 404)
  const range = parseRange(request.headers.get('range'), head.size)
  if (request.headers.has('range') && !range) {
    return new Response(null, { status: 416, headers: { 'content-range': `bytes */${head.size}` } })
  }
  const headers = new Headers({
    'content-type': 'video/webm',
    'accept-ranges': 'bytes',
    'cache-control': 'private, no-store',
    'content-length': String(range?.length ?? head.size),
    'x-content-type-options': 'nosniff',
  })
  if (range) headers.set('content-range', `bytes ${range.offset}-${range.offset + range.length - 1}/${head.size}`)
  const stream = request.method === 'HEAD' ? null : await video.stream(range?.offset ?? 0, range?.length ?? head.size)
  if (!stream && request.method !== 'HEAD') return text('Vídeo não encontrado.', 404)
  return new Response(stream, { status: range ? 206 : 200, headers })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    try {
      if (url.pathname.startsWith('/api/')) return await handleApi(request, env, url)
      const viewer = /^\/v\/([^/]+)$/.exec(url.pathname)
      if (viewer && request.method === 'GET') return await handleViewer(viewer[1], env)
      const media = /^\/media\/([^/]+)$/.exec(url.pathname)
      if (media && ['GET', 'HEAD'].includes(request.method)) return await handleMedia(media[1], request, env)
      return env.ASSETS.fetch(request)
    } catch (error) {
      console.error(error instanceof Error ? error.name : 'Erro')
      return text('O serviço está indisponível ou atingiu o limite gratuito. Tente novamente mais tarde.', 503)
    }
  },
} satisfies ExportedHandler<Env>
