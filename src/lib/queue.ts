import type { QueuePatient } from '@/data/types'

/**
 * Shared live-queue semantics used by the Queue page and Dashboard so both
 * surfaces agree on who is being served and how many patients are waiting.
 *
 * Current patient prefers an active consultation, then a called patient.
 * A queue with only Waiting patients has no current patient (yet).
 */
export function getCurrentQueuePatient(queue: QueuePatient[]): QueuePatient | undefined {
  const ordered = [...queue].sort((a, b) => a.serial.localeCompare(b.serial))
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    if (ordered[i].status === 'In Consultation') return ordered[i]
  }
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    if (ordered[i].status === 'Called') return ordered[i]
  }
  return undefined
}

export function getWaitingQueuePatients(queue: QueuePatient[]): QueuePatient[] {
  return queue
    .filter((q) => q.status === 'Waiting')
    .sort((a, b) => a.serial.localeCompare(b.serial))
}
