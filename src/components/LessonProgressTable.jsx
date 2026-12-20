import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, BookOpen, CheckCircle2, Loader2, Search, XCircle } from 'lucide-react';
import { QURAN_SURAH_OPTIONS } from '../data/quranSurahs';
import {
  saveLessonLog,
  subscribeLessonLogs,
  subscribeStudentsByClassId,
} from '../services/schoolDataService';

const toIsoLocalDateKey = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const todayDateLabel = () => new Date().toLocaleDateString('en-GB');

const buildLessonRecordId = ({ classId, dateKey, studentId }) =>
  `lesson__${String(classId || '').trim()}__${String(dateKey || '').trim()}__${String(
    studentId || ''
  ).trim()}`;

const getStudentId = (student) =>
  String(student?.id ?? student?.studentId ?? student?.globalId ?? student?.uid ?? '').trim();

const getStudentName = (student, fallbackIndex = 0) =>
  String(student?.magaca ?? student?.student_name ?? student?.name ?? '').trim() ||
  `Arday ${fallbackIndex + 1}`;

const buildSurahLookup = () => {
  const lookup = new Map();
  QURAN_SURAH_OPTIONS.forEach((surah) => {
    const numberKey = String(surah.number).trim();
    const labelKey = String(surah.label).trim().toLowerCase();
    const nameKey = String(surah.name).trim().toLowerCase();
    if (numberKey) lookup.set(numberKey, surah.label);
    if (labelKey) lookup.set(labelKey, surah.label);
    if (nameKey) lookup.set(nameKey, surah.label);
  });
  return lookup;
};

const SURAH_LOOKUP = buildSurahLookup();

const normalizeSurahInput = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  const normalized = SURAH_LOOKUP.get(raw.toLowerCase());
  if (normalized) return normalized;
  const fromNumber = SURAH_LOOKUP.get(raw);
  return fromNumber || raw;
};

const LessonProgressTable = ({ selectedClass, user }) => {
  const selectedClassId = String(selectedClass?.id || '').trim();
  const sessionName = String(selectedClass?.galin || user?.galin || '').trim();
  const datalistId = 'lesson-progress-surah-options';

  const [search, setSearch] = useState('');
  const [studentsRoster, setStudentsRoster] = useState([]);
  const [isRosterLoading, setIsRosterLoading] = useState(
    () => Boolean(selectedClassId) && !Array.isArray(selectedClass?.ardayda)
  );
  const [latestByStudent, setLatestByStudent] = useState({});
  const [rows, setRows] = useState({});
  const [savingRows, setSavingRows] = useState({});
  const [errorRows, setErrorRows] = useState({});
  const [toast, setToast] = useState('');
  const toastTimerRef = useRef(null);

  const rosterStudents = useMemo(() => {
    const classRoster = Array.isArray(selectedClass?.ardayda) ? selectedClass.ardayda : [];
    const studentDocs = Array.isArray(studentsRoster) ? studentsRoster : [];

    if (classRoster.length === 0) return studentDocs;
    if (studentDocs.length === 0) return classRoster;

    const classById = new Map();
    const classWithoutId = [];

    classRoster.forEach((student) => {
      const id = getStudentId(student);
      if (!id) {
        classWithoutId.push(student);
        return;
      }
      if (!classById.has(id)) classById.set(id, { ...student, id });
    });

    const merged = [];
    const seen = new Set();

    studentDocs.forEach((studentDoc) => {
      const id = getStudentId(studentDoc);
      if (!id || seen.has(id)) return;
      seen.add(id);
      const classStudent = classById.get(id);
      if (classStudent) classById.delete(id);

      merged.push({
        ...(classStudent || {}),
        ...studentDoc,
        id,
      });
    });

    return [...merged, ...Array.from(classById.values()), ...classWithoutId];
  }, [selectedClass?.ardayda, studentsRoster]);

  const sortedStudents = useMemo(() => {
    const source = Array.isArray(rosterStudents) ? rosterStudents : [];
    return source
      .map((student, index) => {
        const displayName = getStudentName(student, index);
        const rawId = getStudentId(student);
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
          lessonStudentId: rawId || fallbackId,
          displayName,
        };
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName, 'so', { sensitivity: 'base' }));
  }, [rosterStudents, selectedClassId]);

  const filteredStudents = useMemo(() => {
    const term = String(search || '').trim().toLowerCase();
    if (!term) return sortedStudents;
    return sortedStudents.filter((student) => student.displayName.toLowerCase().includes(term));
  }, [search, sortedStudents]);

  useEffect(() => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!selectedClassId) {
      setIsRosterLoading(false);
      setStudentsRoster([]);
      return () => {};
    }

    if (Array.isArray(selectedClass?.ardayda)) {
      setIsRosterLoading(false);
    } else {
      setIsRosterLoading(true);
    }

    const unsubscribe = subscribeStudentsByClassId(selectedClassId, (students) => {
      setStudentsRoster(Array.isArray(students) ? students : []);
      setIsRosterLoading(false);
    });

    return () => unsubscribe();
  }, [selectedClassId, selectedClass?.ardayda]);

  useEffect(() => {
    setRows({});
    setSavingRows({});
    setErrorRows({});
    setLatestByStudent({});
  }, [selectedClassId]);

  useEffect(() => {
    if (!selectedClassId) return () => {};

    const unsubscribe = subscribeLessonLogs({ classId: selectedClassId }, (logs) => {
      const latest = {};
      (Array.isArray(logs) ? logs : []).forEach((log) => {
        const studentId = String(log?.studentId || '').trim();
        if (!studentId) return;
        const existing = latest[studentId];
        const existingTs = existing ? new Date(existing.timestamp || 0).getTime() : 0;
        const currentTs = new Date(log?.timestamp || 0).getTime();
        if (!existing || currentTs >= existingTs) {
          latest[studentId] = log;
        }
      });
      setLatestByStudent(latest);
    });

    return () => unsubscribe();
  }, [selectedClassId]);

  useEffect(() => {
    if (!sortedStudents.length) return;

    setRows((prev) => {
      const next = { ...prev };
      let changed = false;

      sortedStudents.forEach((student) => {
        const studentId = student.lessonStudentId;
        const latest = latestByStudent[studentId];
        if (!latest) return;

        const existing = next[studentId] || {};
        const hasUserSurah = String(existing.surah || '').trim().length > 0;
        if (hasUserSurah) return;

        const suggestedSurah = normalizeSurahInput(latest?.surah || '');
        if (!suggestedSurah) return;

        next[studentId] = {
          ...existing,
          surah: suggestedSurah,
        };
        changed = true;
      });

      return changed ? next : prev;
    });
  }, [latestByStudent, sortedStudents]);

  const updateRow = (studentId, updates) => {
    setRows((prev) => ({
      ...prev,
      [studentId]: {
        ...(prev[studentId] || {}),
        ...updates,
      },
    }));
  };

  const persistRow = async ({ student, status }) => {
    if (!selectedClassId || !student) return;
    const studentId = String(student.lessonStudentId || '').trim();
    if (!studentId) return;

    const current = rows[studentId] || {};
    const nextStatus = String(status || current.status || '').trim();
    const surah = normalizeSurahInput(current.surah || latestByStudent?.[studentId]?.surah || '');
    const amount = String(current.amount || '').trim();

    if (!surah) {
      setErrorRows((prev) => ({
        ...prev,
        [studentId]: 'Fadlan dooro suurad ka hor intaadan xaalada kaydin.',
      }));
      return;
    }

    if (!nextStatus) {
      setErrorRows((prev) => ({
        ...prev,
        [studentId]: 'Dooro Gartay ama Garan Waayay si xogtu u kaydsanto.',
      }));
      return;
    }

    const now = new Date();
    const dateKey = toIsoLocalDateKey(now);
    const recordId = buildLessonRecordId({
      classId: selectedClassId,
      dateKey,
      studentId,
    });

    const record = {
      recordId,
      classId: selectedClassId,
      className: String(selectedClass?.magacaCarabiga || '').trim(),
      galin: sessionName,
      date: todayDateLabel(),
      dateKey,
      studentId,
      studentName: student.displayName,
      surah,
      amount,
      status: nextStatus,
      timestamp: now.toISOString(),
      updatedBy: String(user?.id ?? user?.uid ?? '').trim(),
    };

    setSavingRows((prev) => ({ ...prev, [studentId]: true }));
    setErrorRows((prev) => {
      if (!prev[studentId]) return prev;
      const next = { ...prev };
      delete next[studentId];
      return next;
    });

    try {
      await saveLessonLog(record);
      updateRow(studentId, {
        surah,
        amount,
        status: nextStatus,
        lastSavedAt: record.timestamp,
      });
      setToast(`${student.displayName} waa la kaydiyay.`);
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
      toastTimerRef.current = window.setTimeout(() => setToast(''), 2500);
    } catch {
      setErrorRows((prev) => ({
        ...prev,
        [studentId]: 'Kaydinta way fashilantay. Hubi internet-ka ama mar kale isku day.',
      }));
    } finally {
      setSavingRows((prev) => ({ ...prev, [studentId]: false }));
    }
  };

  const handleStatusClick = (student, status) => {
    const studentId = student.lessonStudentId;
    updateRow(studentId, { status });
    void persistRow({ student, status });
  };

  const handleFieldAutoSave = (student) => {
    const studentId = student.lessonStudentId;
    const current = rows[studentId] || {};
    if (!current.status) return;
    void persistRow({ student, status: current.status });
  };

  const lessonStats = useMemo(() => {
    let mastered = 0;
    let failed = 0;

    sortedStudents.forEach((student) => {
      const studentId = student.lessonStudentId;
      const latest = latestByStudent[studentId] || null;
      const status = String(rows[studentId]?.status || latest?.status || '').trim();

      if (status === 'mastered') {
        mastered += 1;
        return;
      }

      if (status === 'failed') {
        failed += 1;
      }
    });

    const total = sortedStudents.length;
    const pending = Math.max(total - mastered - failed, 0);
    return { total, mastered, failed, pending };
  }, [latestByStudent, rows, sortedStudents]);

  return (
    <section className="relative overflow-hidden rounded-[30px] border border-[#d4af37]/45 bg-gradient-to-b from-[#014429] via-[#01341f] to-[#012818] shadow-[0_24px_70px_rgba(0,0,0,0.35)]">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_right,rgba(212,175,55,0.22),transparent_42%)]" />

      <div className="relative border-b border-[#d4af37]/30 px-4 py-5 md:px-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="mt-1 flex items-center gap-2 text-lg font-black text-white md:text-2xl">
              <BookOpen size={19} className="text-[#d4af37]" />
              Lesson Progress Dashboard
            </h2>
            <p className="mt-1 text-sm font-semibold text-green-100/90">
              Dooro suuradda, geli horumarka, kadibna guji <strong>Gartay</strong> ama{' '}
              <strong>Garan Waayay</strong> si xogtu si toos ah u kaydsanto.
            </p>

            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-xl border border-[#d4af37]/45 bg-[#032f1d]/85 px-3 py-1 text-xs font-black text-[#d4af37]">
                {lessonStats.total} ARDAY
              </span>
              <span className="inline-flex items-center rounded-xl border border-emerald-300/45 bg-emerald-900/30 px-3 py-1 text-xs font-black text-emerald-200">
                {lessonStats.mastered} GARTAY
              </span>
              <span className="inline-flex items-center rounded-xl border border-rose-300/45 bg-rose-900/30 px-3 py-1 text-xs font-black text-rose-200">
                {lessonStats.failed} GARAN WAAYAY
              </span>
              <span className="inline-flex items-center rounded-xl border border-white/25 bg-[#0a5a36]/40 px-3 py-1 text-xs font-black text-white/90">
                {lessonStats.pending} SUGAYA
              </span>
            </div>
          </div>

          <div className="w-full max-w-xs">
            <label className="sr-only" htmlFor="lesson-search">
              Raadi arday
            </label>
            <div className="relative">
              <Search
                size={18}
                className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#d4af37]"
              />
              <input
                id="lesson-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Raadi arday..."
                className="h-11 w-full rounded-xl border border-[#d4af37]/35 bg-[#05311f]/92 pl-10 pr-4 text-sm font-semibold text-white outline-none transition placeholder:text-green-200/55 focus:border-[#d4af37] focus:ring-2 focus:ring-[#d4af37]/30"
              />
            </div>
          </div>
        </div>
      </div>

      <div className="relative overflow-x-auto px-3 py-3 md:px-4">
        <table className="w-full min-w-[980px] border-separate border-spacing-y-2.5">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-[0.08em] text-[#d4af37]/95">
              <th className="px-3 py-2 font-black">#</th>
              <th className="px-3 py-2 font-black">Magaca Ardayga</th>
              <th className="px-3 py-2 font-black">Suuradda (Current)</th>
              <th className="px-3 py-2 font-black">Horumarka (Progress)</th>
              <th className="px-3 py-2 font-black">Actions (Status)</th>
            </tr>
          </thead>

          <tbody>
            {!selectedClassId && (
              <tr>
                <td colSpan={5} className="px-3 py-6 text-center text-sm font-semibold text-green-100/80">
                  Fasalka macallinka lama helin.
                </td>
              </tr>
            )}

            {selectedClassId && isRosterLoading && (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center">
                  <span className="inline-flex items-center gap-2 text-sm font-semibold text-green-100/80">
                    <Loader2 size={16} className="animate-spin" />
                    Liiska ardayda waa la soo gelinayaa...
                  </span>
                </td>
              </tr>
            )}

            {selectedClassId && !isRosterLoading && filteredStudents.length === 0 && (
              <tr>
                <td colSpan={5} className="px-3 py-8 text-center text-sm font-semibold text-green-100/80">
                  Arday lama helin.
                </td>
              </tr>
            )}

            {filteredStudents.map((student, index) => {
              const row = rows[student.lessonStudentId] || {};
              const latest = latestByStudent[student.lessonStudentId] || null;
              const isSaving = Boolean(savingRows[student.lessonStudentId]);
              const rowError = errorRows[student.lessonStudentId];
              const activeStatus = String(row.status || latest?.status || '').trim();
              const normalizedSurah = normalizeSurahInput(row.surah || '');
              const latestSurah = normalizeSurahInput(latest?.surah || '');

              return (
                <tr
                  key={student.lessonStudentId}
                  className="rounded-2xl bg-[#043421]/92 shadow-[inset_0_0_0_1px_rgba(212,175,55,0.16)]"
                >
                  <td className="px-3 py-3 align-top">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-[#d4af37]/45 bg-[#083a25] text-sm font-black text-[#d4af37]">
                      {index + 1}
                    </span>
                  </td>

                  <td className="px-3 py-3 align-top">
                    <p className="text-lg font-black text-white">{student.displayName}</p>
                  </td>

                  <td className="px-3 py-3 align-top">
                    <input
                      list={datalistId}
                      value={row.surah || ''}
                      onChange={(event) =>
                        updateRow(student.lessonStudentId, { surah: event.target.value })
                      }
                      onBlur={() => handleFieldAutoSave(student)}
                      placeholder="Tusaale: 2. Al-Baqarah"
                      className="h-11 w-full rounded-xl border border-[#d4af37]/25 bg-[#012716]/90 px-3 text-sm font-semibold text-white outline-none transition placeholder:text-green-200/55 focus:border-[#d4af37] focus:ring-2 focus:ring-[#d4af37]/25"
                    />
                    {latestSurah && !normalizedSurah && (
                      <p className="mt-1 text-[11px] font-bold text-[#d4af37]">
                        Ugu dambeysay: {latestSurah}
                      </p>
                    )}
                  </td>

                  <td className="px-3 py-3 align-top">
                    <input
                      type="text"
                      value={row.amount || ''}
                      onChange={(event) =>
                        updateRow(student.lessonStudentId, { amount: event.target.value })
                      }
                      onBlur={() => handleFieldAutoSave(student)}
                      placeholder="1 bog, 5 aayadood, 1/2 juz"
                      inputMode="numeric"
                      className="h-11 w-full rounded-xl border border-[#d4af37]/25 bg-[#012716]/90 px-3 text-sm font-semibold text-white outline-none transition placeholder:text-green-200/55 focus:border-[#d4af37] focus:ring-2 focus:ring-[#d4af37]/25"
                    />
                  </td>

                  <td className="px-3 py-3 align-top">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleStatusClick(student, 'mastered')}
                        className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-black transition ${
                          activeStatus === 'mastered'
                            ? 'border-emerald-300 bg-emerald-600 text-white shadow-sm'
                            : 'border-emerald-500/55 bg-emerald-900/25 text-emerald-200 hover:bg-emerald-800/35'
                        }`}
                      >
                        <CheckCircle2 size={14} />
                        Gartay
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStatusClick(student, 'failed')}
                        className={`inline-flex h-10 items-center gap-1.5 rounded-xl border px-3 text-xs font-black transition ${
                          activeStatus === 'failed'
                            ? 'border-rose-300 bg-rose-700 text-white shadow-sm'
                            : 'border-rose-400/45 bg-rose-900/25 text-rose-200 hover:bg-rose-800/35'
                        }`}
                      >
                        <XCircle size={14} />
                        Garan Waayay
                      </button>
                      {isSaving && <Loader2 size={14} className="animate-spin text-[#d4af37]" />}
                      {!isSaving && activeStatus && (
                        <span className="inline-flex rounded-lg border border-[#d4af37]/35 bg-[#0b3e28]/80 px-2 py-1 text-[10px] font-black uppercase tracking-wider text-[#d4af37]">
                          Kaydsan
                        </span>
                      )}
                    </div>

                    {rowError && (
                      <p className="mt-2 inline-flex items-start gap-1 text-[11px] font-semibold text-rose-300">
                        <AlertCircle size={12} className="mt-0.5 shrink-0" />
                        {rowError}
                      </p>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <datalist id={datalistId}>
        {QURAN_SURAH_OPTIONS.map((surah) => (
          <option key={surah.number} value={surah.label} />
        ))}
      </datalist>

      <div className="relative flex items-center justify-between gap-3 border-t border-[#d4af37]/30 px-4 py-3 md:px-6">
        <p className="text-xs font-semibold text-green-100/80">
          Firestore offline persistence way shaqaynaysaa; xogtu way kaydsanaysaa xitaa internet la'aan.
        </p>
        {toast && (
          <p className="inline-flex items-center gap-1 rounded-lg border border-emerald-300/35 bg-emerald-900/35 px-2 py-1 text-xs font-black text-emerald-100">
            <CheckCircle2 size={14} />
            {toast}
          </p>
        )}
      </div>
    </section>
  );
};

export default LessonProgressTable;
