import { useSyncExternalStore } from "react";

import { formatClock, formatRelative } from "../lib/format";
import {
  getVoiceUploadsSnapshot,
  removeVoiceUpload,
  retryVoiceUpload,
  subscribeVoiceUploads,
  type VoiceUploadItem,
} from "../lib/upload-queue";
import { Icon } from "./Icon";

function statusText(item: VoiceUploadItem): string {
  if (item.status === "queued") {
    return item.attempts > 0 ? "Повторим автоматически" : "В очереди";
  }
  if (item.status === "uploading") return "Загружаем";
  if (item.status === "done") return "Отправлена на расшифровку";
  return "Не удалось загрузить";
}

export function UploadQueuePanel({ userId }: { userId: string }) {
  const allItems = useSyncExternalStore(
    subscribeVoiceUploads,
    getVoiceUploadsSnapshot,
    getVoiceUploadsSnapshot,
  );
  const items = allItems
    .filter((item) => item.ownerId === userId)
    .sort((left, right) => right.createdAt - left.createdAt);
  if (items.length === 0) return null;

  const active = items.filter(
    (item) => item.status === "queued" || item.status === "uploading",
  ).length;
  const failed = items.filter((item) => item.status === "error").length;
  const summary = active
    ? `${active} в работе`
    : failed
      ? `${failed} с ошибкой`
      : "Всё отправлено";

  return (
    <section className="upload-queue" aria-label="Фоновая загрузка записей">
      <div className="upload-queue-head">
        <span>Фоновая загрузка</span>
        <span>{summary}</span>
      </div>
      <ul className="upload-queue-list">
        {items.map((item) => (
          <li className={`upload-row ${item.status}`} key={item.id}>
            <span className="upload-icon" aria-hidden="true">
              {item.status === "uploading" ? (
                <span className="mini-spinner" />
              ) : item.status === "done" ? (
                <Icon name="check" size={16} strokeWidth={2.2} />
              ) : item.status === "error" ? (
                <Icon name="alert" size={16} strokeWidth={2.1} />
              ) : (
                <Icon name="clock" size={16} />
              )}
            </span>
            <span className="upload-body">
              <span className="upload-top">
                <span>Запись {formatClock(item.durationSec)}</span>
                <time>{formatRelative(new Date(item.createdAt))}</time>
              </span>
              <span className="upload-state">{statusText(item)}</span>
              {item.status === "error" && item.error && (
                <span className="upload-error">{item.error}</span>
              )}
            </span>
            <span className="upload-actions">
              {item.status === "error" && (
                <button
                  type="button"
                  className="upload-action"
                  onClick={() => retryVoiceUpload(item.id)}
                  aria-label="Повторить загрузку"
                >
                  <Icon name="refresh" size={15} />
                </button>
              )}
              {item.status !== "uploading" && (
                <button
                  type="button"
                  className="upload-action"
                  onClick={() => removeVoiceUpload(item.id)}
                  aria-label={
                    item.status === "done"
                      ? "Скрыть отправленную запись"
                      : "Удалить запись из очереди"
                  }
                >
                  <Icon
                    name={item.status === "done" ? "close" : "trash"}
                    size={15}
                  />
                </button>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
