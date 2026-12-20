import React, { useCallback, useEffect, useState } from 'react';
import AttendanceTable from './components/AttendanceTable';
import LessonProgressTable from './components/LessonProgressTable';
import PwaInstallBanner from './components/PwaInstallBanner';
import Login from './Pages/Login';
import AdminDashboard from './Pages/AdminDashboard';
import DashboardHome from './Pages/DashboardHome';
import { Home, LogOut } from 'lucide-react';
import { isCloudAuthEnabled, logoutUser, subscribeSessionUser } from './services/authService';
import {
  getCachedClasses,
  getClasses,
  prefetchAttendanceStatus,
  subscribeClasses,
} from './services/schoolDataService';

const initialClasses = getCachedClasses();
const normalizeId = (value) => String(value || '').trim();
const normalizePath = (value) => {
  const raw = String(value || '/').trim() || '/';
  const withLeadingSlash = raw.startsWith('/') ? raw : `/${raw}`;
  if (withLeadingSlash.length > 1 && withLeadingSlash.endsWith('/')) {
    return withLeadingSlash.slice(0, -1);
  }
  return withLeadingSlash;
};
const TEACHER_HOME_PATH = '/dashboard-home';
const TEACHER_ATTENDANCE_PATH = '/attendance';
const TEACHER_LESSON_PROGRESS_PATH = '/lesson-progress';
const TEACHER_ALLOWED_PATHS = new Set([
  TEACHER_HOME_PATH,
  TEACHER_ATTENDANCE_PATH,
  TEACHER_LESSON_PROGRESS_PATH,
]);
const ADMIN_START_PATH = '/admin';

const resolveAssignedClassIds = (user) => {
  if (!user) return [];

  const arrayClassIds = Array.isArray(user.classIds) ? user.classIds : [];
  const stringClassIds = typeof user.classIds === 'string' ? user.classIds.split(',') : [];
  const singularClassIds = [user.fasalkaId, user.classId];

  return Array.from(
    new Set(
      [...arrayClassIds, ...stringClassIds, ...singularClassIds]
        .map(normalizeId)
        .filter(Boolean)
    )
  );
};

const resolveClassRecordIds = (classInfo) =>
  Array.from(
    new Set(
      [classInfo?.id, classInfo?.classId, classInfo?.fasalkaId]
        .map(normalizeId)
        .filter(Boolean)
    )
  );

const resolveTeacherPath = (pathname) => {
  const normalized = normalizePath(pathname);
  if (TEACHER_ALLOWED_PATHS.has(normalized)) return normalized;
  return TEACHER_HOME_PATH;
};

const BrandedLoadingScreen = () => (
  <div className="flex min-h-screen items-center justify-center bg-[#ffffff] px-6">
    <div className="brand-logo-float flex h-40 w-40 items-center justify-center sm:h-44 sm:w-44">
      <img src="/mainLogo.png" alt="Muscab logo" className="h-[82%] w-[82%] object-contain" />
    </div>
  </div>
);

function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(() => Boolean(isCloudAuthEnabled));
  const [allClasses, setAllClasses] = useState(initialClasses);
  const [classesLoading, setClassesLoading] = useState(false);
  const [currentPath, setCurrentPath] = useState(() => {
    if (typeof window === 'undefined') return '/';
    return normalizePath(window.location.pathname);
  });

  const navigateToPath = useCallback((pathname, { replace = false } = {}) => {
    if (typeof window === 'undefined') return;
    const nextPath = normalizePath(pathname);
    const activePath = normalizePath(window.location.pathname);

    if (nextPath !== activePath) {
      if (replace) {
        window.history.replaceState(null, '', nextPath);
      } else {
        window.history.pushState(null, '', nextPath);
      }
    }

    setCurrentPath(nextPath);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return () => {};

    const handlePopState = () => {
      setCurrentPath(normalizePath(window.location.pathname));
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  useEffect(() => {
    if (!isCloudAuthEnabled) return () => {};

    let finishedBootstrap = false;
    let bootstrapTimer = null;

    if (typeof window !== 'undefined') {
      bootstrapTimer = window.setTimeout(() => {
        if (!finishedBootstrap) setAuthLoading(false);
      }, 4000);
    }

    const unsubscribe = subscribeSessionUser((user) => {
      finishedBootstrap = true;
      if (bootstrapTimer) {
        window.clearTimeout(bootstrapTimer);
        bootstrapTimer = null;
      }
      setCurrentUser(user);
      setClassesLoading(Boolean(user));
      setAuthLoading(false);
    });

    return () => {
      finishedBootstrap = true;
      if (bootstrapTimer) {
        window.clearTimeout(bootstrapTimer);
      }
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let isMounted = true;
    let unsubscribe = () => {};

    if (!currentUser || authLoading) {
      return () => {
        isMounted = false;
        unsubscribe();
      };
    }

    const loadInitial = async () => {
      const classes = await getClasses();
      if (!isMounted) return;
      setAllClasses(classes);
      setClassesLoading(false);
    };

    loadInitial();

    unsubscribe = subscribeClasses((nextClasses) => {
      if (!isMounted) return;
      setAllClasses(nextClasses);
      setClassesLoading(false);
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [authLoading, currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    const role = String(currentUser?.role || '').trim().toLowerCase();

    if (role === 'teacher') {
      const nextTeacherPath = resolveTeacherPath(currentPath);
      if (nextTeacherPath !== currentPath) {
        const activePath =
          typeof window === 'undefined' ? currentPath : normalizePath(window.location.pathname);
        if (activePath !== nextTeacherPath && typeof window !== 'undefined') {
          window.history.replaceState(null, '', nextTeacherPath);
        }
      }
      return;
    }

    if (role === 'admin') {
      if (currentPath !== ADMIN_START_PATH) {
        const activePath =
          typeof window === 'undefined' ? currentPath : normalizePath(window.location.pathname);
        if (activePath !== ADMIN_START_PATH && typeof window !== 'undefined') {
          window.history.replaceState(null, '', ADMIN_START_PATH);
        }
      }
    }
  }, [currentPath, currentUser]);

  useEffect(() => {
    if (!currentUser || currentUser.role !== 'teacher') return;
    if (!allClasses.length) return;

    const todayKey = new Date().toLocaleDateString('en-GB');
    const assignedClassIds = resolveAssignedClassIds(currentUser);
    if (!assignedClassIds.length) return;

    const assignedClasses = allClasses.filter(
      (cls) => resolveClassRecordIds(cls).some((id) => assignedClassIds.includes(id))
    );

    if (!assignedClasses.length) return;
    void prefetchAttendanceStatus({ classes: assignedClasses, date: todayKey });
  }, [allClasses, currentUser]);

  const handleLogout = async () => {
    await logoutUser();
    setCurrentUser(null);
    setClassesLoading(false);
  };

  let content = null;

  if (authLoading) {
    content = <BrandedLoadingScreen statusText="Connecting securely..." />;
  } else if (!currentUser) {
    content = (
      <Login
        onLogin={(user) => {
          setCurrentUser(user);
          setClassesLoading(true);
          const role = String(user?.role || '').trim().toLowerCase();
          if (role === 'teacher') {
            navigateToPath(TEACHER_HOME_PATH, { replace: true });
            return;
          }
          if (role === 'admin') {
            navigateToPath(ADMIN_START_PATH, { replace: true });
          }
        }}
      />
    );
  } else if (currentUser.role === 'admin') {
    content = <AdminDashboard user={currentUser} onLogout={handleLogout} xogta={allClasses} />;
  } else if (classesLoading) {
    content = <BrandedLoadingScreen statusText="Updating attendance data..." />;
  } else {
    const teacherPath = resolveTeacherPath(currentPath);
    const showHomeShortcut =
      teacherPath === TEACHER_ATTENDANCE_PATH || teacherPath === TEACHER_LESSON_PROGRESS_PATH;
    const assignedClassIds = resolveAssignedClassIds(currentUser);
    const fasalkaMacallinka = allClasses.find(
      (classInfo) => resolveClassRecordIds(classInfo).some((id) => assignedClassIds.includes(id))
    );

    content = (
      <div className="min-h-screen bg-[#f1f5f9] font-sans antialiased text-left" dir="ltr">
        <nav className="sticky top-0 z-50 border-b-2 border-[#d4af37] bg-[#1a4d2e]/95 text-white shadow-xl backdrop-blur-md">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+10px)] md:px-6 md:py-3">
            <div className="min-w-0 flex items-center gap-3">
              <div className="bg-white p-1.5 rounded-lg shrink-0">
                <img src="/mainLogo.png" alt="Logo" className="h-9 w-auto" />
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-sm font-black uppercase tracking-tight leading-none md:text-base">
                  Muscab Binu Cumayr
                </h1>
                <div className="mt-1 flex items-center gap-2 min-w-0">
                  <p className="truncate text-[11px] text-green-100/80 font-semibold">
                    {currentUser.magaca}
                  </p>
                  <span
                    className="inline-block shrink-0 rounded-xl bg-[#d4af37] px-3 py-1 text-[10px] font-black text-[#1a4d2e]"
                    dir="rtl"
                  >
                    {fasalkaMacallinka ? fasalkaMacallinka.magacaCarabiga : "Galaas Lama Helin"}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {showHomeShortcut && (
                <button
                  onClick={() => navigateToPath(TEACHER_HOME_PATH)}
                  className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-[#d4af37]/40 bg-[#d4af37]/15 px-3 text-sm font-bold text-[#f4df95] transition-all hover:bg-[#d4af37]/30"
                  aria-label="Home"
                >
                  <Home size={18} />
                  <span className="hidden sm:inline">Home</span>
                </button>
              )}

              <button
                onClick={handleLogout}
                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-2 rounded-xl border border-red-600/30 bg-red-600/20 px-3 text-sm font-bold transition-all hover:bg-red-600 hover:text-white"
                aria-label="Logout"
              >
                <LogOut size={18} />
                <span className="hidden sm:inline">Logout</span>
              </button>
            </div>
          </div>
        </nav>

        <main className="mx-auto w-full max-w-6xl px-3 pb-28 pt-4 md:px-6 md:py-8">
          {teacherPath === TEACHER_HOME_PATH && (
            <DashboardHome
              classLabel={fasalkaMacallinka?.magacaCarabiga || ''}
              onOpenAttendance={() => navigateToPath(TEACHER_ATTENDANCE_PATH)}
              onOpenLessonProgress={() => navigateToPath(TEACHER_LESSON_PROGRESS_PATH)}
            />
          )}

          {teacherPath === TEACHER_ATTENDANCE_PATH && (
            <AttendanceTable
              key={fasalkaMacallinka?.id || currentUser.id}
              selectedClass={fasalkaMacallinka}
              user={currentUser}
            />
          )}

          {teacherPath === TEACHER_LESSON_PROGRESS_PATH && (
            <LessonProgressTable selectedClass={fasalkaMacallinka} user={currentUser} />
          )}
        </main>
      </div>
    );
  }

  return (
    <>
      {content}
      <PwaInstallBanner user={currentUser} />
    </>
  );
}

export default App;
