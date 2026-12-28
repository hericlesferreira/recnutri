import { DurableObject } from 'cloudflare:workers'

export const PART_SIZE = 1024 * 1024
export const MAX_VIDEO_SIZE = 100 * PART_SIZE
const DAY = 86400_000

type Video = { title: string; size: number; expires: number; published: number }

export class SharedVideo extends DurableObject {
  private get sql() { return this.ctx.storage.sql }

  async start(title: string, size: number) {
    const expires = Date.now() + DAY
    await this.ctx.storage.setAlarm(expires)
    this.sql.exec('CREATE TABLE IF NOT EXISTS video (id INTEGER PRIMARY KEY, title TEXT, size INTEGER, expires INTEGER, published INTEGER)')
    this.sql.exec('CREATE TABLE IF NOT EXISTS parts (number INTEGER PRIMARY KEY, bytes BLOB NOT NULL)')
    this.sql.exec('INSERT INTO video VALUES (1, ?, ?, ?, 0)', title, size, expires)
  }

  private metadata() {
    const exists = this.sql.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='video'").toArray().length
    if (!exists) return null
    const video = this.sql.exec<Video>('SELECT title, size, expires, published FROM video WHERE id=1').toArray()[0]
    return video && video.expires > Date.now() ? video : null
  }

  info() {
    const video = this.metadata()
    return video?.published ? video : null
  }

  putPart(number: number, bytes: ArrayBuffer) {
    const video = this.metadata()
    if (!video || video.published) return false
    const remaining = video.size - (number - 1) * PART_SIZE
    if (remaining <= 0 || bytes.byteLength !== Math.min(PART_SIZE, remaining)) return false
    this.sql.exec('INSERT OR REPLACE INTO parts VALUES (?, ?)', number, bytes)
    return true
  }

  async publish() {
    const video = this.metadata()
    if (!video) return false
    if (video.published) return true
    const { count } = this.sql.exec<{ count: number }>('SELECT count(*) AS count FROM parts').one()
    if (count !== Math.ceil(video.size / PART_SIZE)) return false
    const expires = Date.now() + 7 * DAY
    const alarm = this.ctx.storage.setAlarm(expires)
    this.sql.exec('UPDATE video SET published=1, expires=? WHERE id=1', expires)
    await alarm
    return true
  }

  stream(offset: number, length: number): ReadableStream<Uint8Array> | null {
    const video = this.info()
    if (!video || offset + length > video.size) return null
    const end = offset + length
    return new ReadableStream({
      pull: (controller) => {
        if (offset >= end) {
          controller.close()
          return
        }
        const part = this.sql.exec<{ bytes: ArrayBuffer }>(
          'SELECT bytes FROM parts WHERE number=?', Math.floor(offset / PART_SIZE) + 1,
        ).toArray()[0]
        if (!part) {
          controller.error(new Error('Vídeo indisponível.'))
          return
        }
        const start = offset % PART_SIZE
        const size = Math.min(end - offset, part.bytes.byteLength - start)
        controller.enqueue(new Uint8Array(part.bytes, start, size))
        offset += size
      },
    })
  }

  async remove() {
    await this.ctx.storage.deleteAlarm()
    await this.ctx.storage.deleteAll()
  }

  async alarm() {
    await this.remove()
  }
}
