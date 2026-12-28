import type { UploadProgress, UploadSettings } from './types'

interface UploadSession {
  shareId: string
  partSize: number
  shareUrl: string
}

async function checked(response: Response) {
  if (response.ok) return response
  const message = await response.text().catch(() => '')
  throw new Error(message || `Falha na publicação (${response.status})`)
}

export async function uploadRecording(
  blob: Blob,
  title: string,
  settings: UploadSettings,
  onProgress: (progress: UploadProgress) => void,
) {
  const headers = {
    'content-type': 'application/json',
    'x-upload-password': settings.password,
  }

  onProgress({ percent: 1, message: 'Preparando publicação…' })
  const startResponse = await checked(
    await fetch('/api/uploads', {
      method: 'POST',
      headers,
      body: JSON.stringify({ title, contentType: blob.type, size: blob.size }),
    }),
  )
  const session = (await startResponse.json()) as UploadSession
  const totalParts = Math.ceil(blob.size / session.partSize)

  try {
    for (let index = 0; index < totalParts; index += 1) {
      const partNumber = index + 1
      const part = blob.slice(index * session.partSize, Math.min((index + 1) * session.partSize, blob.size))
      await checked(
        await fetch(
          `/api/uploads/${session.shareId}/parts/${partNumber}`,
          {
            method: 'PUT',
            headers: { 'x-upload-password': settings.password },
            body: part,
          },
        ),
      )
      onProgress({
        percent: Math.round((partNumber / totalParts) * 94),
        message: `Enviando parte ${partNumber} de ${totalParts}…`,
      })
    }

    await checked(
      await fetch(
        `/api/uploads/${session.shareId}/complete`,
        {
          method: 'POST',
          headers,
        },
      ),
    )
    onProgress({ percent: 100, message: 'Link pronto!' })
    return { shareUrl: session.shareUrl, shareId: session.shareId }
  } catch (error) {
    void fetch(
      `/api/uploads/${session.shareId}`,
      { method: 'DELETE', headers: { 'x-upload-password': settings.password } },
    ).catch(() => undefined)
    throw error
  }
}

export async function deleteRecording(shareId: string, settings: UploadSettings) {
  await checked(
    await fetch(`/api/uploads/${shareId}`, {
      method: 'DELETE',
      headers: { 'x-upload-password': settings.password },
    }),
  )
}
