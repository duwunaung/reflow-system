import { STORAGE_KEYS } from '../config'

export interface DemoProgress {
  sectionIndex: number
  page: number
  percent: number
}

const DEFAULT_PROGRESS: DemoProgress = { sectionIndex: 0, page: 0, percent: 0 }

/** Reading position for the bundled demo book (localStorage, phone-local). */
export function loadDemoProgress(): DemoProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.demoProgress)
    if (!raw) return DEFAULT_PROGRESS
    const parsed = JSON.parse(raw) as Partial<DemoProgress>
    const sectionIndex = Number.isInteger(parsed.sectionIndex) && (parsed.sectionIndex as number) >= 0 ? (parsed.sectionIndex as number) : 0
    const page = Number.isInteger(parsed.page) && (parsed.page as number) >= 0 ? (parsed.page as number) : 0
    const percent = Number.isFinite(parsed.percent) ? Math.min(100, Math.max(0, Math.round(parsed.percent as number))) : 0
    return { sectionIndex, page, percent }
  } catch {
    return DEFAULT_PROGRESS
  }
}

export function saveDemoProgress(progress: DemoProgress): void {
  try {
    localStorage.setItem(STORAGE_KEYS.demoProgress, JSON.stringify(progress))
  } catch {
    // storage can be unavailable — progress just won't persist
  }
}
