import React, { useState, useMemo, useEffect, useRef } from 'react';
import { 
  Search, UserCheck, UserX, Save, 
  CheckCircle, Users, AlertCircle, ArrowUp
} from 'lucide-react';
import {
  getCachedAttendanceSubmission,
  saveAttendanceRecord,
  subscribeAttendanceRecords,
  subscribeStudentsByClassId,
  verifyAttendanceSubmission,
} from '../services/schoolDataService';

const matchesAttendanceScope = (record, scope) => {
  if (!record || !scope) return false;
  return (
    String(record?.classId || '').trim() === String(scope.classId || '').trim() &&
    String(record?.date || '').trim() === String(scope.date || '').trim() &&
    String(record?.galin || '').trim() === String(scope.galin || '').trim()
  );
};

const AttendanceTable = ({ selectedClass, user }) => {
  const SCROLL_TOP_THRESHOLD = 180;
  const toIsoLocalDateKey = (value) => {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  };
  const currentSession = selectedClass?.galin || user.galin || '';
  const selectedClassId = selectedClass?.id || '';
  const initialTodayKey = new Date().toLocaleDateString('en-GB');
  const initialAttendanceScope = selectedClass
    ? {
        classId: selectedClass.id,
        date: initialTodayKey,
        galin: currentSession,
      }
    : null;
  const initialCachedSubmission = initialAttendanceScope
    ? getCachedAttendanceSubmission(initialAttendanceScope)
    : null;

  const [search, setSearch] = useState("");
  const [attendance, setAttendance] = useState({});
  const [studentsRoster, setStudentsRoster] = useState([]);
  const [isRosterLoading, setIsRosterLoading] = useState(
    () => Boolean(selectedClassId) && !Array.isArray(selectedClass?.ardayda)
  );
  const [hasScrolledPastThreshold, setHasScrolledPastThreshold] = useState(
    () => {
      if (typeof window === 'undefined') return false;
      return window.scrollY > SCROLL_TOP_THRESHOLD;
    }
  );
  const [existingSubmission, setExistingSubmission] = useState(initialCachedSubmission);
  const [isStatusChecking, setIsStatusChecking] = useState(
    () => Boolean(selectedClass && !initialCachedSubmission)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveConfirmationMessage, setSaveConfirmationMessage] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const [showWelcome, setShowWelcome] = useState(
    () => Boolean(selectedClass && !initialCachedSubmission)
  );
  const [listFilter, setListFilter] = useState("all");
  const rowRefs = useRef({});
  const toastTimerRef = useRef(null);
  const skeletonRows = useMemo(() => Array.from({ length: 30 }, (_, index) => index), []);

  const rosterStudents = useMemo(() => {
    const classRoster = Array.isArray(selectedClass?.ardayda) ? selectedClass.ardayda : [];
    const studentDocs = Array.isArray(studentsRoster) ? studentsRoster : [];
    const getStudentId = (student) =>
      String(student?.id ?? student?.studentId ?? student?.globalId ?? student?.uid ?? '').trim();

    if (classRoster.length === 0) {
      return studentDocs;
    }

    if (studentDocs.length === 0) {
      return classRoster;
    }

    const classById = new Map();
    const classWithoutId = [];

    classRoster.forEach((student) => {
      const id = getStudentId(student);
      if (!id) {
        classWithoutId.push(student);
        return;
      }
      if (!classById.has(id)) {
        classById.set(id, { ...student, id });
      }
    });

    const merged = [];
    const seenDocIds = new Set();

    studentDocs.forEach((studentDoc) => {
      const id = getStudentId(studentDoc);
      if (!id || seenDocIds.has(id)) return;

      seenDocIds.add(id);
      const classStudent = classById.get(id);
      if (classStudent) {
        classById.delete(id);
      }

      merged.push({
        ...(classStudent || {}),
        ...studentDoc,
        id,
      });
    });

    return [...merged, ...Array.from(classById.values()), ...classWithoutId];
  }, [selectedClass?.ardayda, studentsRoster]);

  useEffect(() => {
    if (!selectedClassId) {
      setIsRosterLoading(false);
      return;
    }

    if (Array.isArray(selectedClass?.ardayda)) {
      setIsRosterLoading(false);
      return;
    }

    setIsRosterLoading(true);
  }, [selectedClassId, selectedClass?.ardayda]);

  useEffect(() => {
    let isMounted = true;

    setStudentsRoster([]);

    if (!selectedClassId) {
      setIsRosterLoading(false);
      return () => {
        isMounted = false;
      };
    }

    const unsubscribe = subscribeStudentsByClassId(selectedClassId, (students) => {
      if (!isMounted) return;
      setStudentsRoster(Array.isArray(students) ? students : []);
      setIsRosterLoading(false);
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [selectedClassId]);

  // 1. LOGIC-GA ALPHABETICAL ORDER (A-Z)
  // Halkan ayaan ku kala hormarinaynaa magacyada ka hor inta aan la raadin
  const sortedArdayda = useMemo(() => {
    const students = Array.isArray(rosterStudents) ? rosterStudents : [];

    return students
      .map((student, index) => {
        const displayName =
          String(student?.magaca ?? student?.student_name ?? student?.name ?? '').trim() ||
          `Arday ${index + 1}`;
        const rawId = student?.id ?? student?.studentId ?? student?.globalId ?? student?.uid;
        const normalizedRawId = String(rawId ?? '').trim();
        const fallbackNameKey = displayName
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '_')
          .replace(/^_+|_+$/g, '');
        const fallbackId = [
          String(selectedClassId || 'class').trim() || 'class',
          fallbackNameKey || 'arday',
          String(index + 1),
        ].join('__');

        return {
          ...student,
          attendanceId: normalizedRawId || fallbackId,
          displayName,
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'so', { sensitivity: 'base' }));
  }, [rosterStudents, selectedClassId]);

  useEffect(() => {
    const rosterIds = new Set(
      sortedArdayda
        .map((student) => String(student?.attendanceId ?? '').trim())
        .filter(Boolean)
    );

    setAttendance((prev) => {
      if (!prev || typeof prev !== 'object') return {};
      const entries = Object.entries(prev);
      let changed = false;
      const next = {};

      entries.forEach(([studentId, status]) => {
        if (!rosterIds.has(studentId)) {
          changed = true;
          return;
        }
        next[studentId] = status;
      });

      return changed ? next : prev;
    });
  }, [sortedArdayda]);

  // Hubi haddii fasalka maanta mar hore loo xaadiriyay
  useEffect(() => {
    let isMounted = true;

    const todayKey = new Date().toLocaleDateString('en-GB');
    const attendanceScope = selectedClassId
      ? {
          classId: selectedClassId,
          date: todayKey,
          galin: currentSession,
        }
      : null;
    const cachedSubmission = attendanceScope
      ? getCachedAttendanceSubmission(attendanceScope)
      : null;

    Promise.resolve().then(() => {
      if (!isMounted) return;
      setSearch('');
      setAttendance({});
      setListFilter('all');
      setExistingSubmission(cachedSubmission || null);
      setShowWelcome(Boolean(selectedClassId && !cachedSubmission));
      setIsStatusChecking(Boolean(selectedClassId && !cachedSubmission));
      setSaveConfirmationMessage(
        cachedSubmission ? 'Xaadiriska waxa loo diray maamulaha' : ''
      );
      setIsSaving(false);
    });

    if (!selectedClassId) {
      return () => {
        isMounted = false;
      };
    }

    const checkExistingSubmission = async () => {
      const submission = await verifyAttendanceSubmission(attendanceScope);

      if (!isMounted) return;

      const nextSubmission = submission || cachedSubmission || null;
      setExistingSubmission(nextSubmission);
      setShowWelcome(!nextSubmission);
      setIsStatusChecking(false);
      setSaveConfirmationMessage(
        nextSubmission ? 'Xaadiriska waxa loo diray maamulaha' : ''
      );
    };

    checkExistingSubmission().catch(() => {
      if (!isMounted) return;
      setExistingSubmission(cachedSubmission || null);
      setShowWelcome(!cachedSubmission);
      setIsStatusChecking(false);
      setSaveConfirmationMessage(
        cachedSubmission ? 'Xaadiriska waxa loo diray maamulaha' : ''
      );
    });

    return () => {
      isMounted = false;
    };
  }, [currentSession, selectedClassId]);

  useEffect(() => {
    if (!selectedClassId) return () => {};

    const todayKey = new Date().toLocaleDateString('en-GB');
    const attendanceScope = {
      classId: selectedClassId,
      date: todayKey,
      galin: currentSession,
    };

    const unsubscribe = subscribeAttendanceRecords((records) => {
      const fromRecords = records.find((record) =>
        matchesAttendanceScope(record, attendanceScope)
      );
      const fromCache = getCachedAttendanceSubmission(attendanceScope);
      const nextSubmission = fromRecords || fromCache || null;
      setExistingSubmission(nextSubmission);
      if (nextSubmission) {
        setShowWelcome(false);
      }
      setIsStatusChecking(false);
      setSaveConfirmationMessage(
        nextSubmission ? 'Xaadiriska waxa loo diray maamulaha' : ''
      );
    });

    return () => {
      unsubscribe();
    };
  }, [currentSession, selectedClassId]);

  const isAttendanceLocked = Boolean(existingSubmission);
  const rosterAvailable = !isRosterLoading && Array.isArray(rosterStudents);
  const showAttendanceForm =
    !isStatusChecking && !isAttendanceLocked && rosterAvailable && !showWelcome;
  const showTableSkeleton =
    !isAttendanceLocked && !showWelcome && (isStatusChecking || isRosterLoading || !rosterAvailable);

  // Stats Calculator
  const liveStats = useMemo(() => {
    const total = sortedArdayda.length;
    const present = Object.values(attendance).filter(v => v === 'present').length;
    const absent = Object.values(attendance).filter(v => v === 'absent').length;
    const marked = present + absent;
    const remaining = Math.max(total - marked, 0);
    return { total, present, absent, remaining, marked };
  }, [attendance, sortedArdayda]);

  const submissionStats = useMemo(() => {
    if (!existingSubmission) return null;

    const statsFromRecord =
      existingSubmission?.stats && typeof existingSubmission.stats === 'object'
        ? existingSubmission.stats
        : null;
    const details =
      existingSubmission?.details && typeof existingSubmission.details === 'object'
        ? existingSubmission.details
        : {};
    const detailsValues = Object.values(details);
    const presentFromDetails = detailsValues.filter((value) => value === 'present').length;
    const absentFromDetails = detailsValues.filter((value) => value === 'absent').length;

    const present = Number(statsFromRecord?.present ?? presentFromDetails) || 0;
    const absent = Number(statsFromRecord?.absent ?? absentFromDetails) || 0;
    const marked = present + absent;
    const total = Math.max(Number(statsFromRecord?.total ?? 0) || 0, marked);

    return { total, present, absent, marked };
  }, [existingSubmission]);

  const stats = useMemo(() => {
    if (!existingSubmission) return liveStats;
    const total = submissionStats?.total ?? sortedArdayda.length;
    const present = submissionStats?.present ?? 0;
    const absent = submissionStats?.absent ?? 0;
    const marked = submissionStats?.marked ?? present + absent;
    return { total, present, absent, remaining: Math.max(total - marked, 0), marked };
  }, [existingSubmission, liveStats, sortedArdayda.length, submissionStats]);

  const isComplete = stats.total > 0 && stats.marked === stats.total;
  const isUnmarkedView = listFilter === "unmarked";
  const hasSearch = search.trim().length > 0;
  const allUnmarkedCompleted = isUnmarkedView && stats.total > 0 && stats.remaining === 0;
  const emptyStateMessage = allUnmarkedCompleted
    ? "Hadda waad wada xaadirisay Ardayda"
    : isUnmarkedView && hasSearch
      ? "magacaas lama helin"
      : "Magacaas lama helin.";

  // 2. SEARCH LOGIC (Instant Filter)
  const filteredArdayda = useMemo(() => {
    const base = !search
      ? sortedArdayda
      : sortedArdayda.filter((arday) =>
          arday.displayName.toLowerCase().includes(search.toLowerCase())
        );

    if (listFilter === "unmarked") {
      return base.filter((arday) => !attendance[arday.attendanceId]);
    }

    return base;
  }, [sortedArdayda, search, listFilter, attendance]);

  useEffect(() => {
    const handleScroll = () => {
      setHasScrolledPastThreshold(window.scrollY > SCROLL_TOP_THRESHOLD);
    };

    handleScroll();
    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('resize', handleScroll);

    return () => {
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('resize', handleScroll);
    };
  }, []);

  const showSaveButton = showAttendanceForm && stats.total > 0;
  const showScrollTopWithSave = showSaveButton && hasScrolledPastThreshold;
  const showScrollTopStandalone = isAttendanceLocked && hasScrolledPastThreshold;

  // Handle Marking
  const handleStatus = (id, status, index) => {
    setAttendance((prev) => {
      if (prev[id] === status) {
        const next = { ...prev };
        delete next[id];
        return next;
      }

      return { ...prev, [id]: status };
    });

    const next = filteredArdayda[index + 1];
    if (next) {
      requestAnimationFrame(() => {
        rowRefs.current[next.attendanceId]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    }
  };

  // 3. KAYDINTA XOGTA (Save Logic for Admin)
  const showToast = (message) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage('');
    }, 6000);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleSave = async () => {
    if (!isComplete || !selectedClass || isSaving) return;

    setIsSaving(true);
    const todayKey = new Date().toLocaleDateString('en-GB');
    const todayIsoKey = toIsoLocalDateKey(new Date());
    const attendanceScope = {
      classId: selectedClass.id,
      date: todayKey,
      galin: currentSession,
    };

    const alreadySubmitted = getCachedAttendanceSubmission(attendanceScope);

    if (alreadySubmitted) {
      setExistingSubmission(alreadySubmitted);
      setSaveConfirmationMessage('Xaadiriska waxa loo diray maamulaha');
      setShowWelcome(false);
      setIsSaving(false);
      return;
    }

    const sanitizeForId = (value) =>
      String(value || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '');

    const stableRecordId = [
      'att',
      sanitizeForId(selectedClass.id),
      sanitizeForId(todayIsoKey),
      sanitizeForId(currentSession || 'nosession'),
    ].join('_');

    const sanitizedAttendanceDetails = Object.entries(attendance).reduce((accumulator, [id, status]) => {
      if (status !== 'present' && status !== 'absent') return accumulator;
      const normalizedStudentId = String(id || '').trim();
      if (!normalizedStudentId) return accumulator;
      accumulator[normalizedStudentId] = status;
      return accumulator;
    }, {});
    const attendanceValues = Object.values(sanitizedAttendanceDetails);
    const presentCount = attendanceValues.filter((value) => value === 'present').length;
    const absentCount = attendanceValues.filter((value) => value === 'absent').length;

    // Diyaari xogta la dirayo
    const record = {
      recordId: stableRecordId,
      classId: selectedClass.id,
      className: selectedClass.magacaCarabiga,
      teacherName: user.magaca,
      date: todayKey, // DD/MM/YYYY
      dateKey: todayIsoKey, // YYYY-MM-DD (stable cross-device key)
      timestamp: new Date().toISOString(),
      galin: currentSession,
      stats: {
        total: sortedArdayda.length,
        present: presentCount,
        absent: absentCount,
      },
      details: sanitizedAttendanceDetails // Xogta arday walba
    };

    try {
      await saveAttendanceRecord(record);
      setExistingSubmission(record);
      setShowWelcome(false);
      setSaveConfirmationMessage('Xaadiriska waxa loo diray maamulaha');
    } catch {
      setExistingSubmission(null);
      setSaveConfirmationMessage('');
      showToast('Khalad ayaa dhacay. Fadlan mar kale isku day.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 pb-36 md:pb-24 animate-in fade-in duration-700">
      {toastMessage && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center pointer-events-none">
          <div className="bg-[#052e16] text-[#d4af37] px-6 py-4 rounded-2xl shadow-2xl border border-[#d4af37]/30 text-sm font-black text-center">
            {toastMessage}
          </div>
        </div>
      )}

      {/* --- HEADER --- */}
      <div className="bg-[#052e16] rounded-[2rem] p-6 shadow-2xl border border-[#d4af37]/20 flex flex-col lg:flex-row justify-between items-center gap-6 sticky top-2 z-30 backdrop-blur-md bg-opacity-95">
        <div className="flex items-center gap-4 w-full lg:w-auto">
          <div className="text-left">
            <h1 className="text-xl md:text-2xl font-black text-[#d4af37] font-serif tracking-wide" dir="rtl">
              {selectedClass?.magacaCarabiga}
            </h1>
            <div className="flex items-center gap-2 mt-1">
               <span className="text-white/50 text-[10px] uppercase font-bold tracking-wider border border-white/10 px-2 py-0.5 rounded-md">{user.galin}</span>
               <span className="text-green-200/80 text-xs font-medium truncate"> {user.magaca}</span>
            </div>
          </div>
        </div>

        {/* Stats Summary */}
        <div className="mx-auto flex w-full flex-wrap justify-center gap-3 lg:mx-0 lg:w-auto lg:justify-end">
          <div className="bg-[#064e3b]/50 px-4 py-2 rounded-xl border border-white/5 flex items-center gap-2 shadow-inner">
            <Users className="text-blue-300" size={16} />
            <span className="text-white font-bold">{stats.total}</span>
            <span className="text-[11px] uppercase tracking-[0.12em] text-white/75">Dhammaan</span>
          </div>
          <div className="bg-[#064e3b]/50 px-4 py-2 rounded-xl border border-white/5 flex items-center gap-2 shadow-inner">
            <UserCheck className="text-green-400" size={16} />
            <span className="text-white font-bold">{stats.present}</span>
            <span className="text-[11px] uppercase tracking-[0.12em] text-white/75">Jooga</span>
          </div>
          <div className="bg-[#064e3b]/50 px-4 py-2 rounded-xl border border-white/5 flex items-center gap-2 shadow-inner">
            <UserX className="text-red-400" size={16} />
            <span className="text-white font-bold">{stats.absent}</span>
            <span className="text-[11px] uppercase tracking-[0.12em] text-white/75">Maqan</span>
          </div>
          <div className="bg-[#064e3b]/50 px-4 py-2 rounded-xl border border-white/5 flex items-center gap-2 shadow-inner">
            <AlertCircle className="text-yellow-300" size={16} />
            <span className="text-white font-bold">{stats.remaining}</span>
            <span className="text-[11px] uppercase tracking-[0.12em] text-white/75">Hadhay</span>
          </div>
        </div>
      </div>

      {showAttendanceForm && (
        <>
          {/* --- SEARCH & ACTIONS --- */}
          <div className="flex flex-col md:flex-row gap-4 items-center">
            <div className="relative w-full md:max-w-md shadow-lg">
              <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-[#d4af37]" size={20} />
              <input 
                type="search"
                placeholder="Raadi magaca ardayga..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="interactive-cursor w-full bg-[#052e16] border border-[#1a4d2e] rounded-2xl py-4 pl-14 text-white placeholder-gray-500 outline-none focus:ring-2 focus:ring-[#d4af37]/50 transition-all text-lg font-medium"
              />
            </div>
            <div className="flex w-full md:w-auto rounded-2xl border border-[#1a4d2e] bg-[#052e16] p-1 shadow-lg">
              <button
                type="button"
                onClick={() => setListFilter("all")}
                className={`flex-1 md:flex-none rounded-xl px-5 py-3 text-sm font-bold transition-all ${
                  listFilter === "all"
                    ? "bg-[#1a4d2e] text-white shadow-md"
                    : "text-white/60 hover:text-white"
                }`}
              >
                Dhammaan
              </button>
              <button
                type="button"
                onClick={() => setListFilter("unmarked")}
                className={`flex-1 md:flex-none rounded-xl px-5 py-3 text-sm font-bold transition-all ${
                  listFilter === "unmarked"
                    ? "bg-[#1a4d2e] text-white shadow-md"
                    : "text-white/60 hover:text-white"
                }`}
              >
                la xaadirin ({stats.remaining})
              </button>
            </div>
          </div>

          {/* --- STUDENT LIST (A-Z) --- */}
          <div className="bg-[#052e16] rounded-[2rem] shadow-2xl border border-[#1a4d2e] overflow-hidden">
            {filteredArdayda.length === 0 ? (
              <div className="p-10 text-center text-gray-400 flex flex-col items-center">
                <AlertCircle size={40} className="mb-2 text-[#d4af37]" />
                <p>{emptyStateMessage}</p>
              </div>
            ) : (
              <div className="space-y-3 p-3">
                {filteredArdayda.map((arday, index) => (
                  <div
                    key={arday.attendanceId}
                    ref={(el) => {
                      if (el) rowRefs.current[arday.attendanceId] = el;
                    }}
                    className="rounded-2xl border border-[#1a4d2e] bg-[#043128] px-[15px] py-4 text-left transition-all md:flex md:items-center md:justify-between md:gap-4 md:bg-transparent md:px-6 md:py-4 md:hover:bg-[#064e3b]/30 group"
                  >
                    <div className="flex items-start gap-3 w-full text-left md:w-auto md:items-center md:gap-4">
                      <div className="w-10 h-10 rounded-full bg-[#022c22] border border-[#1a4d2e] flex items-center justify-center text-[#d4af37] font-bold text-sm shadow-md shrink-0">
                        {index + 1}
                      </div>
                      <div className="min-w-0 pl-[15px] md:pl-0 text-left">
                        <h3 className="text-gray-100 font-bold text-lg text-left group-hover:text-[#d4af37] transition-colors leading-tight break-words">
                          {arday.displayName}
                        </h3>
                        <p className="mt-1 text-[11px] font-bold uppercase tracking-wider text-[#d4af37]/80 text-left" dir="rtl">
                          {selectedClass?.magacaCarabiga || '-'}
                        </p>
                      </div>
                    </div>

                    {/* Action Buttons */}
                    <div className="mt-3 grid w-full grid-cols-2 gap-2 rounded-2xl border border-[#1a4d2e] bg-[#022c22] p-1.5 shadow-inner md:mt-0 md:flex md:w-auto md:justify-start">
                      {[
                        { id: 'present', icon: UserCheck, active: 'bg-green-600', text: 'Jooga' },
                        { id: 'absent', icon: UserX, active: 'bg-red-600', text: 'Maqan' }
                      ].map((action) => (
                        <button 
                          key={action.id} 
                          onClick={() => handleStatus(arday.attendanceId, action.id, index)} 
                          className={`flex min-h-11 items-center justify-start gap-2 rounded-xl px-[15px] py-2 text-left text-sm font-bold transition-all md:justify-center md:px-3 md:text-center ${
                            attendance[arday.attendanceId] === action.id
                              ? `${action.active} text-white shadow-lg scale-[1.01]`
                              : `text-gray-300 hover:bg-[#064e3b]`
                          }`}
                        >
                          <action.icon size={18} />
                          <span>{action.text}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}

      {showTableSkeleton && (
        <>
          <div className="flex flex-col md:flex-row gap-4 items-center animate-pulse">
            <div className="w-full md:max-w-md h-[56px] rounded-2xl bg-[#052e16] border border-[#1a4d2e]" />
            <div className="w-full md:w-[280px] h-[56px] rounded-2xl bg-[#052e16] border border-[#1a4d2e]" />
          </div>

          <div className="bg-[#052e16] rounded-[2rem] shadow-2xl border border-[#1a4d2e] overflow-hidden">
            <div className="divide-y divide-[#1a4d2e] animate-pulse">
              {skeletonRows.map((rowIndex) => (
                <div
                  key={`checking-skeleton-${rowIndex}`}
                  className="flex flex-col md:flex-row justify-between items-center px-6 py-4 gap-4"
                >
                  <div className="flex items-center gap-4 w-full md:w-auto text-left">
                    <div className="w-10 h-10 rounded-full bg-[#022c22] border border-[#1a4d2e] shadow-md" />
                    <div className="h-4 w-40 rounded bg-[#1a4d2e]" />
                  </div>
                  <div className="flex w-full md:w-auto bg-[#022c22] p-1.5 rounded-2xl border border-[#1a4d2e] shadow-inner justify-between md:justify-start">
                    <div className="flex-1 md:flex-none h-9 w-20 rounded-xl bg-[#1a4d2e]" />
                    <div className="flex-1 md:flex-none h-9 w-20 rounded-xl bg-[#1a4d2e] ml-2" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}

      {isAttendanceLocked && (
        <div className="rounded-[2rem] bg-[#f3f4f6] p-8 md:p-10 border border-slate-200 shadow-xl">
          <div className="flex flex-col items-center text-center gap-4">
            <CheckCircle size={78} className="text-green-600" />
            <p className="text-base md:text-lg font-bold text-slate-800">
              Macalin/Macalimad waad xaadirisay maanta mahadsanid!
            </p>
          </div>

          <div className="mt-7 grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-white border border-slate-200 px-4 py-4 text-center">
              <p className="text-[13px] font-bold uppercase tracking-wider text-slate-500">Fasalka</p>
              <p className="mt-2 text-base font-semibold text-slate-800">
                {existingSubmission?.className || selectedClass?.magacaCarabiga || '-'}
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 px-4 py-4 text-center">
              <p className="text-[13px] font-bold uppercase tracking-wider text-slate-500">Galin</p>
              <p className="mt-2 text-base font-semibold text-slate-800">
                {existingSubmission?.galin || selectedClass?.galin || user.galin || '-'}
              </p>
            </div>
            <div className="rounded-2xl bg-white border border-slate-200 px-4 py-4 text-center">
              <p className="text-[13px] font-bold uppercase tracking-wider text-slate-500">Tirada Maqan</p>
              <p className="mt-2 text-base font-semibold text-red-600">
                {submissionStats?.absent ?? 0}
              </p>
            </div>
          </div>
        </div>
      )}

      {saveConfirmationMessage && (
        <div className="rounded-[1.9rem] border border-[#d4af37]/70 bg-gradient-to-r from-[#052e16] via-[#0d4f33] to-[#052e16] px-5 py-5 shadow-[0_28px_40px_-26px_rgba(5,46,22,0.95)]">
          <div className="flex items-center gap-3 sm:gap-4">
            <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-[#d4af37]/70 bg-[#d4af37]/20 text-[#d4af37]">
              <CheckCircle size={22} />
            </span>
            <p className="text-sm sm:text-base font-black text-[#f5e8c9]">
              {saveConfirmationMessage}
            </p>
          </div>
        </div>
      )}

      {/* --- STICKY SAVE BUTTON --- */}
      {showSaveButton && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-[#d4af37]/25 bg-[#052e16]/95 p-3 pb-[calc(env(safe-area-inset-bottom)+12px)] backdrop-blur-md">
          {showScrollTopWithSave && (
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, left: 0, behavior: 'auto' })}
                className="absolute -top-14 right-4 h-12 w-12 rounded-full bg-[#052e16] text-[#d4af37] shadow-xl shadow-[#052e16]/30 border border-[#d4af37]/30 font-black hover:scale-105 active:scale-95 transition-all"
                title="Kor u noqo"
              >
              <ArrowUp size={18} className="mx-auto" />
            </button>
          )}
          <div className="mx-auto w-full max-w-2xl">
            <button 
              onClick={handleSave} 
              disabled={!isComplete || isSaving}
              className={`flex min-h-12 w-full items-center justify-center gap-3 rounded-2xl px-6 py-3 font-black uppercase tracking-widest text-sm shadow-2xl transition-all ${
                isComplete && !isSaving
                  ? "bg-[#d4af37] text-[#052e16] hover:bg-[#c5a028] cursor-pointer"
                  : "bg-[#d4af37]/40 text-[#052e16]/60 cursor-not-allowed"
              }`}
            >
              <Save size={20} />
              {isSaving ? 'LA KAYDINAYAA...' : 'KAYDI'}
            </button>
          </div>
        </div>
      )}

      {showScrollTopStandalone && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, left: 0, behavior: 'auto' })}
          className="fixed bottom-6 right-6 z-40 h-12 w-12 rounded-full bg-[#052e16] text-[#d4af37] shadow-xl shadow-[#052e16]/30 border border-[#d4af37]/30 font-black hover:scale-105 active:scale-95 transition-all"
          title="Kor u noqo"
        >
          <ArrowUp size={18} className="mx-auto" />
        </button>
      )}

      {/* --- WELCOME MODAL --- */}
      {showWelcome && selectedClass && !isAttendanceLocked && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 animate-in fade-in duration-300">
          <div className="bg-[#052e16] border border-[#d4af37]/40 p-8 rounded-[2rem] text-center shadow-2xl max-w-sm w-full relative overflow-hidden">
            <div className="absolute top-0 left-0 w-full h-2 bg-gradient-to-r from-[#1a4d2e] via-[#d4af37] to-[#1a4d2e]"></div>
            <img src="/welcome.png" alt="Logo" className="h-16 w-auto mx-auto mb-4 opacity-90" />
            <h2 className="text-2xl font-black text-white mb-2">kusoo Dhawoow!</h2>
            <p className="text-[#d4af37] font-serif text-xl mb-1" dir="rtl">{selectedClass.magacaCarabiga}</p>
            <p className="text-green-200/60 mb-8 font-medium text-sm"> {user.magaca}</p>
            <button onClick={() => setShowWelcome(false)} className="w-full bg-[#d4af37] text-[#052e16] py-3.5 rounded-xl font-black text-lg hover:bg-[#b4941f] transition-all shadow-lg active:scale-95">
              Bilow shaqada
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default AttendanceTable;
