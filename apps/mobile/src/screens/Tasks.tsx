import { useCallback, useEffect, useState } from "react";

import type { Folder, Note, Task } from "../App";
import { Icon } from "../components/Icon";
import { useToast } from "../components/Toast";
import { api } from "../lib/api";
import { formatTime } from "../lib/format";
import { TaskSheet } from "./TaskSheet";

type View = "today" | "upcoming" | "all";

interface Props {
  reloadKey: number;
  onOpenNote: (note: Note) => void;
  onRecord: () => void;
}

interface Section {
  key: string;
  label: string;
  tasks: Task[];
  completed?: boolean;
}

const dayMs = 86_400_000;

function startOfDay(date: Date): Date {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

function diffDays(value: string | Date): number {
  const now = startOfDay(new Date());
  const date = startOfDay(new Date(value));
  return Math.round((date.getTime() - now.getTime()) / dayMs);
}

function sameDay(left: string | Date, right: Date): boolean {
  return startOfDay(new Date(left)).getTime() === startOfDay(right).getTime();
}

function dayName(diff: number, date: Date): string {
  if (diff === 0) return "Сегодня";
  if (diff === 1) return "Завтра";
  if (diff === -1) return "Вчера";
  if (diff > 1 && diff < 7) {
    const label = new Intl.DateTimeFormat("ru-RU", { weekday: "long" }).format(
      date,
    );
    return label.charAt(0).toUpperCase() + label.slice(1);
  }
  return new Intl.DateTimeFormat("ru-RU", {
    day: "numeric",
    month: "long",
  }).format(date);
}

function dueText(task: Task): string | null {
  if (!task.dueAt) return null;
  const date = new Date(task.dueAt);
  const label = dayName(diffDays(date), date).toLowerCase();
  return task.allDay ? label : `${label}, ${formatTime(date)}`;
}

function groupByDay(tasks: Task[]): Section[] {
  const groups = new Map<number, Section>();
  for (const task of tasks) {
    if (!task.dueAt) continue;
    const date = new Date(task.dueAt);
    const diff = diffDays(date);
    const key = startOfDay(date).getTime();
    const existing = groups.get(key);
    if (existing) {
      existing.tasks.push(task);
    } else {
      groups.set(key, {
        key: `day-${key}`,
        label: dayName(diff, date),
        tasks: [task],
      });
    }
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left - right)
    .map(([, section]) => section);
}

function buildSections(tasks: Task[], view: View): Section[] {
  const active = tasks.filter((task) => !task.completedAt);
  const completed = tasks.filter((task) => task.completedAt);
  const overdue = active.filter(
    (task) => task.dueAt && diffDays(task.dueAt) < 0,
  );
  const today = active.filter(
    (task) => task.dueAt && diffDays(task.dueAt) === 0,
  );
  const future = active.filter(
    (task) => task.dueAt && diffDays(task.dueAt) > 0,
  );
  const undated = active.filter((task) => !task.dueAt);

  if (view === "today") {
    const completedToday = completed.filter(
      (task) => task.completedAt && sameDay(task.completedAt, new Date()),
    );
    return [
      ...(overdue.length
        ? [{ key: "overdue", label: "Просроченные", tasks: overdue }]
        : []),
      ...(today.length
        ? [{ key: "today", label: "Сегодня", tasks: today }]
        : []),
      ...(undated.length
        ? [{ key: "undated", label: "Без даты", tasks: undated }]
        : []),
      ...(completedToday.length
        ? [
            {
              key: "completed-today",
              label: "Выполнено сегодня",
              tasks: completedToday,
              completed: true,
            },
          ]
        : []),
    ];
  }

  if (view === "upcoming") {
    return [
      ...groupByDay(future),
      ...(undated.length
        ? [{ key: "undated", label: "Без даты", tasks: undated }]
        : []),
    ];
  }

  return [
    ...(overdue.length
      ? [{ key: "overdue", label: "Просроченные", tasks: overdue }]
      : []),
    ...(today.length ? [{ key: "today", label: "Сегодня", tasks: today }] : []),
    ...groupByDay(future),
    ...(undated.length
      ? [{ key: "undated", label: "Без даты", tasks: undated }]
      : []),
    ...(completed.length
      ? [
          {
            key: "completed",
            label: "Выполненные",
            tasks: completed,
            completed: true,
          },
        ]
      : []),
  ];
}

export function TasksScreen({ reloadKey, onOpenNote, onRecord }: Props) {
  const toast = useToast();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [view, setView] = useState<View>("today");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [editing, setEditing] = useState<Task | null>(null);

  const refresh = useCallback(() => setRefreshToken((value) => value + 1), []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reloadKey/refreshToken are deliberate refetch triggers
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void Promise.all([
      api.task.list({ includeCompleted: true, limit: 500 }),
      api.folder.list().catch(() => [] as Folder[]),
    ])
      .then(([taskList, folderList]) => {
        if (cancelled) return;
        setTasks(taskList);
        setFolders(folderList);
      })
      .catch((cause) => {
        if (cancelled) return;
        setError(
          cause instanceof Error ? cause.message : "Не удалось загрузить дела",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey, refreshToken]);

  const activeCount = tasks.filter((task) => !task.completedAt).length;
  const overdueCount = tasks.filter(
    (task) => !task.completedAt && task.dueAt && diffDays(task.dueAt) < 0,
  ).length;
  const sections = buildSections(tasks, view);

  const folderNameOf = (id: string | null) =>
    id ? (folders.find((folder) => folder.id === id)?.name ?? null) : null;

  const openCreate = () => {
    setEditing(null);
    setSheetOpen(true);
  };

  const openEdit = (task: Task) => {
    setEditing(task);
    setSheetOpen(true);
  };

  const saveToList = (saved: Task) => {
    setTasks((current) => {
      const exists = current.some((task) => task.id === saved.id);
      return exists
        ? current.map((task) => (task.id === saved.id ? saved : task))
        : [saved, ...current];
    });
  };

  const toggle = async (task: Task) => {
    const completed = !task.completedAt;
    setTasks((current) =>
      current.map((item) =>
        item.id === task.id
          ? { ...item, completedAt: completed ? new Date() : null }
          : item,
      ),
    );
    try {
      const updated = await api.task.toggle({ id: task.id, completed });
      setTasks((current) =>
        current.map((item) => (item.id === task.id ? updated : item)),
      );
    } catch (cause) {
      setTasks((current) =>
        current.map((item) => (item.id === task.id ? task : item)),
      );
      toast.show(
        cause instanceof Error ? cause.message : "Не удалось обновить дело",
        "error",
      );
    }
  };

  const openSourceNote = async (noteId: string) => {
    try {
      const note = await api.note.byId({ id: noteId });
      setSheetOpen(false);
      onOpenNote(note);
    } catch (cause) {
      toast.show(
        cause instanceof Error ? cause.message : "Не удалось открыть заметку",
        "error",
      );
    }
  };

  const emptyCopy =
    view === "today"
      ? {
          title: "На сегодня всё спокойно",
          text: "Добавьте дело или надиктуйте мысль — потом превратите её в действие.",
        }
      : view === "upcoming"
        ? {
            title: "Ближайших дел нет",
            text: "Запланируйте дело на завтра или выберите дату вручную.",
          }
        : {
            title: "Здесь появятся ваши дела",
            text: "Создайте первое дело — оно будет ждать вас здесь.",
          };

  return (
    <div className="screen">
      <div className="screen-scroll">
        <div className="screen-head">
          <div>
            <p className="eyebrow">План на день</p>
            <h1>
              Дела
              {!loading && activeCount > 0 && (
                <span className="count-pill">{activeCount}</span>
              )}
            </h1>
          </div>
          <div className="head-actions">
            <button
              type="button"
              className="btn-icon"
              onClick={refresh}
              aria-label="Обновить список дел"
            >
              <Icon name="refresh" size={18} />
            </button>
            <button
              type="button"
              className="btn-icon accent"
              onClick={openCreate}
              aria-label="Новое дело"
            >
              <Icon name="plus" size={20} />
            </button>
          </div>
        </div>

        <div className="segmented" role="tablist" aria-label="Период">
          <button
            type="button"
            role="tab"
            aria-selected={view === "today"}
            className={view === "today" ? "segment active" : "segment"}
            onClick={() => setView("today")}
          >
            Сегодня
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "upcoming"}
            className={view === "upcoming" ? "segment active" : "segment"}
            onClick={() => setView("upcoming")}
          >
            Ближайшие
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === "all"}
            className={view === "all" ? "segment active" : "segment"}
            onClick={() => setView("all")}
          >
            Все
          </button>
        </div>

        {!loading && overdueCount > 0 && view === "today" && (
          <div className="task-alert">
            <Icon name="alert" size={17} />
            <span>
              {overdueCount === 1
                ? "Есть одно просроченное дело"
                : `Просрочено дел: ${overdueCount}`}
            </span>
          </div>
        )}

        {error && (
          <div className="inline-error">
            <Icon name="alert" size={18} />
            <span>{error}</span>
            <button type="button" className="btn-link" onClick={refresh}>
              Повторить
            </button>
          </div>
        )}

        {loading ? (
          <div className="skeleton-list" aria-hidden="true">
            {[0, 1, 2].map((item) => (
              <div className="skeleton-card" key={item}>
                <div className="skeleton-icon" />
                <div className="skeleton-lines">
                  <div className="skeleton-line w-70" />
                  <div className="skeleton-line w-95" />
                  <div className="skeleton-line w-40" />
                </div>
              </div>
            ))}
          </div>
        ) : sections.length === 0 ? (
          <div className="empty">
            <div className="empty-orb">
              <Icon name="calendar" size={34} />
            </div>
            <h3>{emptyCopy.title}</h3>
            <p>{emptyCopy.text}</p>
            <div className="empty-actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={openCreate}
              >
                <Icon name="plus" size={18} />
                Добавить дело
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                onClick={onRecord}
              >
                <Icon name="mic" size={17} />
                Записать
              </button>
            </div>
          </div>
        ) : (
          sections.map((section) => (
            <section className="note-group" key={section.key}>
              <h2 className="group-label">{section.label}</h2>
              <ul className="note-list task-list">
                {section.tasks.map((task) => (
                  <TaskCard
                    key={task.id}
                    task={task}
                    folderName={folderNameOf(task.folderId)}
                    onToggle={() => void toggle(task)}
                    onEdit={() => openEdit(task)}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
      </div>

      <button
        type="button"
        className="fab"
        onClick={openCreate}
        aria-label="Добавить дело"
      >
        <Icon name="plus" size={23} />
      </button>

      <TaskSheet
        open={sheetOpen}
        task={editing}
        defaultDateMode={
          view === "today" ? "today" : view === "upcoming" ? "tomorrow" : "none"
        }
        onClose={() => setSheetOpen(false)}
        onSaved={saveToList}
        onDeleted={(id) =>
          setTasks((current) => current.filter((task) => task.id !== id))
        }
        onOpenNote={(noteId) => void openSourceNote(noteId)}
      />
    </div>
  );
}

function TaskCard({
  task,
  folderName,
  onToggle,
  onEdit,
}: {
  task: Task;
  folderName: string | null;
  onToggle: () => void;
  onEdit: () => void;
}) {
  const completed = Boolean(task.completedAt);
  const due = dueText(task);
  const overdue = !completed && task.dueAt !== null && diffDays(task.dueAt) < 0;
  const important = task.priority === "important";
  const preview = task.details.replace(/\s+/g, " ").trim();

  return (
    <li>
      <div className={`task-card${completed ? " completed" : ""}`}>
        <button
          type="button"
          className={completed ? "task-check checked" : "task-check"}
          onClick={onToggle}
          aria-label={completed ? "Вернуть в активные" : "Отметить выполненным"}
        >
          <Icon name="check" size={17} strokeWidth={2.4} />
        </button>
        <button type="button" className="task-main" onClick={onEdit}>
          <span className="task-title-row">
            <span className="task-title">{task.title}</span>
            {important && (
              <span className="badge important">
                <Icon name="sparkles" size={11} />
                Важное
              </span>
            )}
          </span>
          {preview && <span className="task-preview">{preview}</span>}
          {(due || task.noteId || folderName) && (
            <span className="note-meta">
              {due && (
                <span className={`badge due${overdue ? " overdue" : ""}`}>
                  <Icon name="clock" size={11} />
                  {due}
                </span>
              )}
              {task.noteId && (
                <span className="badge kind">
                  <Icon name="file" size={11} />
                  Из заметки
                </span>
              )}
              {folderName && (
                <span className="badge folder">
                  <Icon name="folder" size={11} />
                  {folderName}
                </span>
              )}
            </span>
          )}
        </button>
        <button
          type="button"
          className="task-more"
          onClick={onEdit}
          aria-label="Изменить дело"
        >
          <Icon name="more" size={18} />
        </button>
      </div>
    </li>
  );
}
