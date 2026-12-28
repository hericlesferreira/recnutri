export type RecordingStatus = 'idle' | 'preparing' | 'recording' | 'paused' | 'finished'

export interface RecordingResult {
  blob: Blob
  url: string
  durationSeconds: number
  createdAt: Date
}

export interface UploadSettings {
  apiUrl: string
  password: string
}

export interface UploadProgress {
  percent: number
  message: string
}
