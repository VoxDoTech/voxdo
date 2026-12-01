import type { RouterOutputs } from "@voxdo/api";

import { api } from "./api";
import type { RecordedAudio } from "./recorder";

type VoiceNote = RouterOutputs["note"]["createVoice"];

type VoiceUploadStatus = "queued" | "uploading" | "done" | "error";

export interface VoiceUploadItem {
  /** Also sent to the API as the idempotency key. */
  id: string;
  ownerId: string;
  folderId: string | null;
  mimeType: string;
  durationSec: number;
  createdAt: number;
  status: VoiceUploadStatus;
  attempts: number;
  error: string | null;
  note?: VoiceNote;
}

type StoredVoiceUpload = Omit<VoiceUploadItem, "note">;

interface StoredVoiceAudio {
  id: string;
  base64: string;
}

const DB_NAME = "voxdo-upload-queue";
const DB_VERSION = 1;
const ITEMS_STORE = "items";
const AUDIO_STORE = "audio";
const MAX_ATTEMPTS = 3;
const DONE_ITEMS_KEPT = 5;
const UPLOAD_TIMEOUT_MS = 3 * 60 * 1000;

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function transactionComplete(transaction: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction failed"));
    transaction.onabort = () =>
      reject(transaction.error ?? new Error("IndexedDB transaction aborted"));
  });
}

function openUploadDatabase(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === "undefined") return Promise.resolve(null);
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = indexedDB.open(DB_NAME, DB_VERSION);
    } catch {
      resolve(null);
      return;
    }
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(ITEMS_STORE)) {
        db.createObjectStore(ITEMS_STORE, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(AUDIO_STORE)) {
        db.createObjectStore(AUDIO_STORE, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });
}

function toStoredItem(item: VoiceUploadItem): StoredVoiceUpload {
  return {
    id: item.id,
    ownerId: item.ownerId,
    folderId: item.folderId,
    mimeType: item.mimeType,
    durationSec: item.durationSec,
    createdAt: item.createdAt,
    status: item.status,
    attempts: item.attempts,
    error: item.error,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error("Загрузка зависла — повторим автоматически"));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

function errorMessage(cause: unknown): string {
  return cause instanceof Error && cause.message
    ? cause.message
    : "Не удалось загрузить запись";
}

function createUploadId(): string {
  if (typeof crypto !== "undefined" && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex
    .slice(6, 8)
    .join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

class VoiceUploadQueue {
  private items: VoiceUploadItem[] = [];
  private listeners = new Set<() => void>();
  private noteListeners = new Set<(note: VoiceNote) => void>();
  private errorListeners = new Set<(item: VoiceUploadItem) => void>();
  private memoryAudio = new Map<string, string>();
  private currentUserId: string | null = null;
  private dbPromise: Promise<IDBDatabase | null> | null = null;
  private processing = false;
  private restored = false;

  constructor() {
    void this.restore();
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  subscribeNotes(listener: (note: VoiceNote) => void): () => void {
    this.noteListeners.add(listener);
    return () => this.noteListeners.delete(listener);
  }

  subscribeErrors(listener: (item: VoiceUploadItem) => void): () => void {
    this.errorListeners.add(listener);
    return () => this.errorListeners.delete(listener);
  }

  snapshot(): VoiceUploadItem[] {
    return this.items;
  }

  setCurrentUser(userId: string | null): void {
    if (this.currentUserId === userId) return;
    this.currentUserId = userId;
    void this.process();
  }

  async enqueue(input: {
    ownerId: string;
    audio: RecordedAudio;
    folderId: string | null;
  }): Promise<VoiceUploadItem> {
    const item: VoiceUploadItem = {
      id: createUploadId(),
      ownerId: input.ownerId,
      folderId: input.folderId,
      mimeType: input.audio.mimeType,
      durationSec: input.audio.durationSec,
      createdAt: Date.now(),
      status: "queued",
      attempts: 0,
      error: null,
    };
    this.memoryAudio.set(item.id, input.audio.base64);
    this.items = [...this.items, item];
    this.emit();
    void this.process();

    if (await this.persistNew(item, input.audio.base64)) {
      this.memoryAudio.delete(item.id);
    }
    return item;
  }

  retry(id: string): void {
    const item = this.items.find((entry) => entry.id === id);
    if (item?.status !== "error") return;
    this.patchItem(id, { status: "queued", attempts: 0, error: null });
    void this.process();
  }

  retryErrored(): void {
    let changed = false;
    this.items = this.items.map((item) => {
      if (item.status !== "error" || item.ownerId !== this.currentUserId) {
        return item;
      }
      changed = true;
      const next = {
        ...item,
        status: "queued" as const,
        attempts: 0,
        error: null,
      };
      void this.persistItem(next);
      return next;
    });
    if (changed) {
      this.emit();
      void this.process();
    }
  }

  remove(id: string): void {
    const item = this.items.find((entry) => entry.id === id);
    if (!item || item.status === "uploading") return;
    this.items = this.items.filter((entry) => entry.id !== id);
    this.memoryAudio.delete(id);
    void this.deleteStored(id);
    this.emit();
  }

  private emit(): void {
    for (const listener of this.listeners) listener();
  }

  private database(): Promise<IDBDatabase | null> {
    this.dbPromise ??= openUploadDatabase();
    return this.dbPromise;
  }

  private async restore(): Promise<void> {
    const db = await this.database();
    if (db) {
      try {
        const transaction = db.transaction(ITEMS_STORE, "readonly");
        const stored = await requestResult(
          transaction.objectStore(ITEMS_STORE).getAll() as IDBRequest<
            StoredVoiceUpload[]
          >,
        );
        const merged = new Map<string, VoiceUploadItem>();
        for (const item of stored) {
          const interrupted =
            item.status === "uploading" || item.status === "error";
          const restored: VoiceUploadItem = {
            ...item,
            status: interrupted ? "queued" : item.status,
            attempts: interrupted ? 0 : item.attempts,
            error: interrupted ? null : item.error,
          };
          merged.set(restored.id, restored);
          if (interrupted) void this.persistItem(restored);
        }
        for (const item of this.items) merged.set(item.id, item);
        this.items = [...merged.values()].sort(
          (left, right) => left.createdAt - right.createdAt,
        );
      } catch {
        // IndexedDB is best-effort: the in-memory queue still works.
      }
    }
    this.restored = true;
    this.emit();
    void this.process();
  }

  private async persistNew(
    item: VoiceUploadItem,
    base64: string,
  ): Promise<boolean> {
    const db = await this.database();
    if (!db) return false;
    try {
      const transaction = db.transaction(
        [ITEMS_STORE, AUDIO_STORE],
        "readwrite",
      );
      transaction.objectStore(ITEMS_STORE).put(toStoredItem(item));
      transaction
        .objectStore(AUDIO_STORE)
        .put({ id: item.id, base64 } satisfies StoredVoiceAudio);
      await transactionComplete(transaction);
      return true;
    } catch {
      return false;
    }
  }

  private async persistItem(item: VoiceUploadItem): Promise<boolean> {
    const db = await this.database();
    if (!db) return false;
    try {
      const transaction = db.transaction(ITEMS_STORE, "readwrite");
      transaction.objectStore(ITEMS_STORE).put(toStoredItem(item));
      await transactionComplete(transaction);
      return true;
    } catch {
      return false;
    }
  }

  private async deleteStored(id: string): Promise<void> {
    const db = await this.database();
    if (!db) return;
    try {
      const transaction = db.transaction(
        [ITEMS_STORE, AUDIO_STORE],
        "readwrite",
      );
      transaction.objectStore(ITEMS_STORE).delete(id);
      transaction.objectStore(AUDIO_STORE).delete(id);
      await transactionComplete(transaction);
    } catch {
      // A stale row only means one extra upload attempt after restart.
    }
  }

  private async readAudio(id: string): Promise<string | null> {
    const memory = this.memoryAudio.get(id);
    if (memory) return memory;
    const db = await this.database();
    if (!db) return null;
    try {
      const transaction = db.transaction(AUDIO_STORE, "readonly");
      const audio = await requestResult(
        transaction.objectStore(AUDIO_STORE).get(id) as IDBRequest<
          StoredVoiceAudio | undefined
        >,
      );
      return audio?.base64 ?? null;
    } catch {
      return null;
    }
  }

  private patchItem(
    id: string,
    patch: Partial<Pick<VoiceUploadItem, "status" | "attempts" | "error">>,
  ): void {
    const current = this.items.find((item) => item.id === id);
    if (!current) return;
    const next = { ...current, ...patch };
    this.items = this.items.map((item) => (item.id === id ? next : item));
    if (next.status !== "done") void this.persistItem(next);
    this.emit();
  }

  private completeItem(id: string, note: VoiceNote): void {
    this.items = this.items.map((item) =>
      item.id === id
        ? { ...item, status: "done" as const, error: null, note }
        : item,
    );
    const done = this.items
      .filter((item) => item.status === "done")
      .sort((left, right) => left.createdAt - right.createdAt);
    if (done.length > DONE_ITEMS_KEPT) {
      const removeIds = new Set(
        done.slice(0, done.length - DONE_ITEMS_KEPT).map((item) => item.id),
      );
      this.items = this.items.filter((item) => !removeIds.has(item.id));
    }
    this.memoryAudio.delete(id);
    void this.deleteStored(id);
    this.emit();
    for (const listener of this.noteListeners) {
      try {
        listener(note);
      } catch {
        // UI notification must not turn a successful upload into a retry.
      }
    }
  }

  private async process(): Promise<void> {
    if (!this.restored || this.processing || !this.currentUserId) return;
    this.processing = true;
    try {
      for (;;) {
        const ownerId = this.currentUserId;
        if (!ownerId) break;
        const next = this.items.find(
          (item) => item.ownerId === ownerId && item.status === "queued",
        );
        if (!next) break;

        this.patchItem(next.id, { status: "uploading", error: null });
        try {
          const base64 = await this.readAudio(next.id);
          if (!base64) throw new Error("Аудио записи не найдено на устройстве");
          const note = await withTimeout(
            api.note.createVoice({
              audioBase64: base64,
              mimeType: next.mimeType,
              durationSec: next.durationSec,
              folderId: next.folderId ?? undefined,
              clientUploadId: next.id,
            }),
            UPLOAD_TIMEOUT_MS,
          );
          this.completeItem(next.id, note);
        } catch (cause) {
          const attempts = next.attempts + 1;
          const message = errorMessage(cause);
          if (attempts < MAX_ATTEMPTS) {
            this.patchItem(next.id, {
              status: "queued",
              attempts,
              error: message,
            });
            await sleep(1200 * attempts);
          } else {
            this.patchItem(next.id, {
              status: "error",
              attempts,
              error: message,
            });
            const failed = this.items.find((item) => item.id === next.id);
            if (failed) {
              for (const listener of this.errorListeners) {
                try {
                  listener(failed);
                } catch {
                  // Error notification is best-effort; the queue must continue.
                }
              }
            }
          }
        }
      }
    } finally {
      this.processing = false;
    }
  }
}

const voiceUploadQueue = new VoiceUploadQueue();

export function subscribeVoiceUploads(listener: () => void): () => void {
  return voiceUploadQueue.subscribe(listener);
}

export function subscribeVoiceUploadNotes(
  listener: (note: VoiceNote) => void,
): () => void {
  return voiceUploadQueue.subscribeNotes(listener);
}

export function subscribeVoiceUploadErrors(
  listener: (item: VoiceUploadItem) => void,
): () => void {
  return voiceUploadQueue.subscribeErrors(listener);
}

export function getVoiceUploadsSnapshot(): VoiceUploadItem[] {
  return voiceUploadQueue.snapshot();
}

export function setVoiceUploadUser(userId: string | null): void {
  voiceUploadQueue.setCurrentUser(userId);
}

export function enqueueVoiceUpload(input: {
  ownerId: string;
  audio: RecordedAudio;
  folderId: string | null;
}): Promise<VoiceUploadItem> {
  return voiceUploadQueue.enqueue(input);
}

export function retryVoiceUpload(id: string): void {
  voiceUploadQueue.retry(id);
}

export function removeVoiceUpload(id: string): void {
  voiceUploadQueue.remove(id);
}

if (typeof window !== "undefined") {
  window.addEventListener("online", () => voiceUploadQueue.retryErrored());
}
