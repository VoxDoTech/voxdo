import type { RouterOutputs } from "@voxdo/api";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Icon } from "./components/Icon";
import { ToastProvider, useToast } from "./components/Toast";
import { API_URL, fetchSession, type SessionUser } from "./lib/api";
import { collectConnectionDiagnostics } from "./lib/connection-diagnostics";
import { initials } from "./lib/format";
import { applyTheme, readTheme, storeTheme, type ThemeMode } from "./lib/theme";
import {
  applyUpdate,
  checkForUpdate,
  markAppReady,
  resetOutdatedBundle,
} from "./lib/updater";
import {
  getVoiceUploadsSnapshot,
  setVoiceUploadUser,
  subscribeVoiceUploadErrors,
  subscribeVoiceUploadNotes,
  subscribeVoiceUploads,
} from "./lib/upload-queue";
import { LoginScreen } from "./screens/Login";
import { NoteDetailScreen } from "./screens/NoteDetail";
import { NotesScreen } from "./screens/Notes";
import { ProfileScreen } from "./screens/Profile";
import { RecordScreen } from "./screens/Record";
import { TasksScreen } from "./screens/Tasks";

type Tab = "tasks" | "notes" | "record" | "profile";
export type Note = RouterOutputs["note"]["list"][number];
export type Folder = RouterOutputs["folder"]["list"][number];
export type Task = RouterOutputs["task"]["list"][number];

export function App() {
  return (
    <ToastProvider>
      <Root />
    </ToastProvider>
  );
}

function Root() {
  const toast = useToast();
  const [user, setUser] = useState<SessionUser | null | undefined>(undefined);
  const [sessionError, setSessionError] = useState(false);
  const [connectionDiagnostics, setConnectionDiagnostics] = useState<string[]>(
    [],
  );
  const [tab, setTab] = useState<Tab>("tasks");
  const [detail, setDetail] = useState<Note | null>(null);
  const [notesVersion, setNotesVersion] = useState(0);
  const [themeMode, setThemeMode] = useState<ThemeMode>(readTheme);
  const [updateReady, setUpdateReady] = useState<string | null>(null);
  const [updateDismissed, setUpdateDismissed] = useState(false);
  const lastUserId = useRef<string | null | undefined>(undefined);
  const uploads = useSyncExternalStore(
    subscribeVoiceUploads,
    getVoiceUploadsSnapshot,
    getVoiceUploadsSnapshot,
  );

  // OTA updates: confirm the app booted fine (rollback protection), drop
  // bundles older than the installed binary, then stage a newer web bundle.
  useEffect(() => {
    void (async () => {
      await markAppReady();
      if (await resetOutdatedBundle()) return;
      void checkForUpdate().then((version) => {
        if (version) setUpdateReady(version);
      });
    })();
  }, []);

  const refreshSession = useCallback(async () => {
    try {
      setUser(await fetchSession());
      setSessionError(false);
    } catch (error) {
      setSessionError(true);
      setConnectionDiagnostics(["Собираем диагностику…"]);
      void collectConnectionDiagnostics(error).then(
        setConnectionDiagnostics,
        (diagnosticsError) => {
          setConnectionDiagnostics([
            `Не удалось собрать диагностику: ${String(diagnosticsError)}`,
          ]);
        },
      );
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    applyTheme(themeMode);
    storeTheme(themeMode);
    if (themeMode !== "system") return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => applyTheme("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [themeMode]);

  // A different signed-in user must never see the previous session's state.
  useEffect(() => {
    const id = user?.id ?? null;
    if (lastUserId.current !== undefined && id !== lastUserId.current) {
      setDetail(null);
      setTab("tasks");
    }
    lastUserId.current = id;
  }, [user]);

  useEffect(() => {
    setVoiceUploadUser(user?.id ?? null);
  }, [user]);

  useEffect(
    () =>
      subscribeVoiceUploadNotes(() => {
        setNotesVersion((value) => value + 1);
        toast.show("Запись загружена — расшифровываем", "success");
      }),
    [toast],
  );

  useEffect(
    () =>
      subscribeVoiceUploadErrors(() => {
        toast.show(
          "Не удалось загрузить запись — можно повторить в диктофоне",
          "error",
        );
      }),
    [toast],
  );

  const uploadBadge = user
    ? uploads.filter(
        (item) =>
          item.ownerId === user.id &&
          (item.status === "queued" ||
            item.status === "uploading" ||
            item.status === "error"),
      ).length
    : 0;

  if (user === undefined) {
    return sessionError ? (
      <div className="splash">
        <div className="splash-error">
          <Icon name="alert" size={26} />
        </div>
        <h1>Нет связи с сервером</h1>
        <p>Проверьте интернет и попробуйте снова.</p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => {
            setSessionError(false);
            void refreshSession();
          }}
        >
          Повторить
        </button>
        <details className="connection-diagnostics">
          <summary>Диагностика</summary>
          <pre>{connectionDiagnostics.join("\n")}</pre>
        </details>
      </div>
    ) : (
      <div className="splash">
        <div className="splash-mark">
          <span className="splash-ring" />
          <Icon name="wave" size={30} strokeWidth={1.7} />
        </div>
        <h1>VoxDo</h1>
        <p>Ваши мысли, вслух</p>
        <span className="splash-dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
    );
  }

  if (!user) return <LoginScreen onSignedIn={refreshSession} />;

  if (!API_URL) {
    return (
      <div className="splash">
        <h1>Нужна настройка</h1>
        <p>Укажите VITE_API_URL в apps/mobile/.env</p>
      </div>
    );
  }

  const openNote = (note: Note) => setDetail(note);

  const closeDetail = () => {
    setDetail(null);
    setNotesVersion((value) => value + 1);
  };

  return (
    <div className="app">
      {tab !== "record" && (
        <header className="appbar">
          <div className="brand">
            <span className="brand-mark">
              <Icon name="wave" size={16} strokeWidth={2} />
            </span>
            <span className="brand-name">VoxDo</span>
          </div>
          <div className="appbar-right">
            <span className="appbar-email">{user.email}</span>
            <button
              type="button"
              className={tab === "profile" ? "avatar active" : "avatar"}
              onClick={() => setTab("profile")}
              aria-label="Открыть профиль"
            >
              {initials(user.name, user.email)}
            </button>
          </div>
        </header>
      )}

      <main className={`app-main${tab === "record" ? " immersive" : ""}`}>
        {tab === "tasks" && (
          <TasksScreen
            reloadKey={notesVersion}
            onOpenNote={openNote}
            onRecord={() => setTab("record")}
          />
        )}
        {tab === "notes" && (
          <NotesScreen
            reloadKey={notesVersion}
            onOpen={openNote}
            onRecord={() => setTab("record")}
          />
        )}
        {tab === "record" && <RecordScreen userId={user.id} />}
        {tab === "profile" && (
          <ProfileScreen
            user={user}
            themeMode={themeMode}
            onThemeChange={setThemeMode}
            onSignedOut={refreshSession}
          />
        )}
      </main>

      <nav className="dock" aria-label="Основная навигация">
        <button
          type="button"
          className={tab === "tasks" ? "dock-item active" : "dock-item"}
          onClick={() => setTab("tasks")}
          aria-current={tab === "tasks" ? "page" : undefined}
        >
          <Icon name="calendar" size={20} />
          <span>Дела</span>
        </button>
        <button
          type="button"
          className={tab === "notes" ? "dock-item active" : "dock-item"}
          onClick={() => setTab("notes")}
          aria-current={tab === "notes" ? "page" : undefined}
        >
          <Icon name="file" size={20} />
          <span>Заметки</span>
        </button>
        <button
          type="button"
          className={
            tab === "record" ? "dock-item record active" : "dock-item record"
          }
          onClick={() => setTab("record")}
          aria-current={tab === "record" ? "page" : undefined}
          aria-label="Записать голосовую заметку"
        >
          <span className="dock-record">
            <Icon name="mic" size={24} strokeWidth={1.9} />
            {uploadBadge > 0 && (
              <span className="dock-badge" aria-hidden="true">
                {uploadBadge}
              </span>
            )}
          </span>
          <span>Записать</span>
        </button>
        <button
          type="button"
          className={tab === "profile" ? "dock-item active" : "dock-item"}
          onClick={() => setTab("profile")}
          aria-current={tab === "profile" ? "page" : undefined}
        >
          <Icon name="user" size={20} />
          <span>Профиль</span>
        </button>
      </nav>

      {updateReady && !updateDismissed && (
        <div className="update-banner" role="status">
          <span className="update-banner-text">
            Готово обновление {updateReady}
          </span>
          <button
            type="button"
            className="update-banner-apply"
            onClick={() => void applyUpdate()}
          >
            Обновить
          </button>
          <button
            type="button"
            className="update-banner-dismiss"
            aria-label="Скрыть"
            onClick={() => setUpdateDismissed(true)}
          >
            <Icon name="close" size={16} />
          </button>
        </div>
      )}

      {detail && (
        <NoteDetailScreen
          note={detail}
          onBack={closeDetail}
          onOpenTasks={() => {
            setDetail(null);
            setTab("tasks");
            setNotesVersion((value) => value + 1);
          }}
          onDeleted={() => {
            setDetail(null);
            setTab("notes");
            setNotesVersion((value) => value + 1);
          }}
        />
      )}
    </div>
  );
}
