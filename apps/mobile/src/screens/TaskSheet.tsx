import { useEffect, useRef, useState } from "react";

import type { Task } from "../App";
import { Icon } from "../components/Icon";
import { Sheet } from "../components/Sheet";
import { useToast } from "../components/Toast";
import { api } from "../lib/api";

type DateMode = "none" | "today" | "tomorrow" | "custom";

interface Props {
  open: boolean;
  task: Task | null;
  defaultDateMode: DateMode;
  onClose: () => void;
  onSaved: (task: Task) => void;
  onDeleted: (id: string) => void;
  onOpenNote: (noteId: string) => void;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function dateInputValue(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function timeInputValue(date: Date): string {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + days);
  return copy;
}

function dayDiff(date: Date): number {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const target = new Date(date);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - start.getTime()) / 86_400_000);
}

export function TaskSheet({
  open,
  task,
  defaultDateMode,
  onClose,
  onSaved,
  onDeleted,
  onOpenNote,
}: Props) {
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [priority, setPriority] = useState<"normal" | "important">("normal");
  const [dateMode, setDateMode] = useState<DateMode>("none");
  const [customDate, setCustomDate] = useState(dateInputValue(new Date()));
  const [time, setTime] = useState("");
  const [busy, setBusy] = useState(false);
  const [deleteArmed, setDeleteArmed] = useState(false);
  const titleRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setTitle(task?.title ?? "");
    setDetails(task?.details ?? "");
    setPriority(task?.priority === "important" ? "important" : "normal");
    setBusy(false);
    setDeleteArmed(false);

    if (task?.dueAt) {
      const due = new Date(task.dueAt);
      const diff = dayDiff(due);
      setDateMode(diff === 0 ? "today" : diff === 1 ? "tomorrow" : "custom");
      setCustomDate(dateInputValue(due));
      setTime(task.allDay ? "" : timeInputValue(due));
    } else {
      setDateMode(task ? "none" : defaultDateMode);
      setCustomDate(dateInputValue(new Date()));
      setTime("");
    }

    const timer = setTimeout(() => titleRef.current?.focus(), 260);
    return () => clearTimeout(timer);
  }, [open, task, defaultDateMode]);

  const dateForMode = (): Date => {
    if (dateMode === "today") return new Date();
    if (dateMode === "tomorrow") return addDays(new Date(), 1);
    return new Date(`${customDate}T12:00:00`);
  };

  const buildDueAt = (): { dueAt: string | null; allDay: boolean } => {
    if (dateMode === "none") return { dueAt: null, allDay: true };
    const base = dateForMode();
    const datePart = dateInputValue(base);
    const due = time
      ? new Date(`${datePart}T${time}:00`)
      : new Date(`${datePart}T12:00:00`);
    return { dueAt: due.toISOString(), allDay: !time };
  };

  const save = async () => {
    const trimmed = title.trim();
    if (!trimmed || busy) return;
    setBusy(true);
    try {
      const due = buildDueAt();
      const payload = {
        title: trimmed,
        details: details.trim(),
        priority,
        dueAt: due.dueAt,
        allDay: due.allDay,
      };
      const saved = task
        ? await api.task.update({ id: task.id, ...payload })
        : await api.task.create(payload);
      onSaved(saved);
      toast.show(task ? "Дело обновлено" : "Дело добавлено", "success");
      onClose();
    } catch (error) {
      toast.show(
        error instanceof Error ? error.message : "Не удалось сохранить дело",
        "error",
      );
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!task || busy) return;
    if (!deleteArmed) {
      setDeleteArmed(true);
      return;
    }
    setBusy(true);
    try {
      await api.task.delete({ id: task.id });
      onDeleted(task.id);
      toast.show("Дело удалено", "success");
      onClose();
    } catch (error) {
      toast.show(
        error instanceof Error ? error.message : "Не удалось удалить дело",
        "error",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={task ? "Изменить дело" : "Новое дело"}
      description={task ? "Дата, время и важность" : "Что нужно сделать?"}
    >
      <input
        ref={titleRef}
        className="sheet-title-input"
        placeholder="Например, позвонить в банк"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
      />
      <textarea
        className="sheet-editor task-details"
        placeholder="Подробности (необязательно)"
        rows={3}
        value={details}
        onChange={(event) => setDetails(event.target.value)}
      />

      <p className="field-label">Когда</p>
      <div className="chips chips-wrap">
        <button
          type="button"
          className={dateMode === "none" ? "chip active" : "chip"}
          onClick={() => setDateMode("none")}
        >
          Без даты
        </button>
        <button
          type="button"
          className={dateMode === "today" ? "chip active" : "chip"}
          onClick={() => setDateMode("today")}
        >
          Сегодня
        </button>
        <button
          type="button"
          className={dateMode === "tomorrow" ? "chip active" : "chip"}
          onClick={() => setDateMode("tomorrow")}
        >
          Завтра
        </button>
        <button
          type="button"
          className={dateMode === "custom" ? "chip active" : "chip"}
          onClick={() => setDateMode("custom")}
        >
          <Icon name="calendar" size={14} />
          Дата
        </button>
      </div>

      {dateMode !== "none" && (
        <div className="task-date-grid">
          <label>
            <span>Дата</span>
            <input
              type="date"
              value={
                dateMode === "custom"
                  ? customDate
                  : dateInputValue(dateForMode())
              }
              disabled={dateMode !== "custom"}
              onChange={(event) => setCustomDate(event.target.value)}
            />
          </label>
          <label>
            <span>Время</span>
            <input
              type="time"
              value={time}
              onChange={(event) => setTime(event.target.value)}
            />
          </label>
        </div>
      )}

      <p className="field-label">Важность</p>
      <div className="chips chips-wrap">
        <button
          type="button"
          className={priority === "normal" ? "chip active" : "chip"}
          onClick={() => setPriority("normal")}
        >
          Обычное
        </button>
        <button
          type="button"
          className={priority === "important" ? "chip active" : "chip"}
          onClick={() => setPriority("important")}
        >
          <Icon name="sparkles" size={14} />
          Важное
        </button>
      </div>

      {task?.noteId && (
        <button
          type="button"
          className="btn btn-ghost btn-large task-source-button"
          onClick={() => onOpenNote(task.noteId ?? "")}
        >
          <Icon name="file" size={17} />
          Открыть исходную заметку
        </button>
      )}

      <div className="sheet-actions task-sheet-actions">
        {task ? (
          <button
            type="button"
            className={deleteArmed ? "btn btn-danger" : "btn btn-ghost"}
            disabled={busy}
            onClick={() => void remove()}
          >
            <Icon name="trash" size={17} />
            {deleteArmed ? "Точно удалить?" : "Удалить"}
          </button>
        ) : (
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Отмена
          </button>
        )}
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !title.trim()}
          onClick={() => void save()}
        >
          {busy ? "Сохраняем…" : "Сохранить"}
        </button>
      </div>
    </Sheet>
  );
}
