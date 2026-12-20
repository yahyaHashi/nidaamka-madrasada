import { xogtaFasallada } from '../data/classData';
import { getFirebaseClient, schoolId } from '../lib/firebase';

const STORAGE_KEYS = {
  classes: 'school_classes_db',
  teachers: 'school_teachers_db',
  students: 'school_students_db',
  attendance: 'school_attendance_db',
  attendanceStatus: 'school_attendance_status_db',
  lessonLogs: 'school_lesson_logs_db',
};
const ATTENDANCE_UPDATED_EVENT = 'school:attendance-updated';
const CLASSES_UPDATED_EVENT = 'school:classes-updated';
const STUDENTS_UPDATED_EVENT = 'school:students-updated';
const LESSON_LOGS_UPDATED_EVENT = 'school:lesson-logs-updated';

const attendanceStatusMemory = new Map();
let attendanceStatusMemoryHydrated = false;

const isBrowser = typeof window !== 'undefined';
const CLOUD_READ_TIMEOUT_MS = 3500;
const BACKGROUND_REFRESH_INTERVAL_MS = 90 * 1000;
const BACKGROUND_REFRESH_RETRY_DELAYS_MS = [2500, 9000, 18000];

const scheduleBackgroundRefresh = (refreshFn) => {
  if (!isBrowser || typeof refreshFn !== 'function') return () => {};

  const timeoutIds = [];
  const runSafely = () => {
    try {
      const result = refreshFn();
      if (result && typeof result.then === 'function') {
        result.catch(() => {});
      }
    } catch {
      // Ignore refresh failures and keep retrying in background.
    }
  };

  BACKGROUND_REFRESH_RETRY_DELAYS_MS.forEach((delayMs) => {
    const delay = Number(delayMs);
    if (!Number.isFinite(delay) || delay <= 0) return;
    timeoutIds.push(window.setTimeout(runSafely, delay));
  });

  const intervalId =
    Number.isFinite(BACKGROUND_REFRESH_INTERVAL_MS) && BACKGROUND_REFRESH_INTERVAL_MS > 0
      ? window.setInterval(runSafely, BACKGROUND_REFRESH_INTERVAL_MS)
      : null;

  const handleOnline = () => {
    runSafely();
  };

  const handleVisibilityChange = () => {
    if (typeof document === 'undefined') return;
    if (document.visibilityState === 'visible') {
      runSafely();
    }
  };

  window.addEventListener('online', handleOnline);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange);
  }

  return () => {
    timeoutIds.forEach((timeoutId) => window.clearTimeout(timeoutId));
    if (intervalId) {
      window.clearInterval(intervalId);
    }
    window.removeEventListener('online', handleOnline);
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }
  };
};

const isOffline = () =>
  isBrowser &&
  typeof navigator !== 'undefined' &&
  typeof navigator.onLine === 'boolean' &&
  navigator.onLine === false;

const withTimeout = (promise, timeoutMs = CLOUD_READ_TIMEOUT_MS) => {
  if (!promise || typeof promise.then !== 'function') return Promise.resolve(promise);
  const ms = Number(timeoutMs);
  if (!Number.isFinite(ms) || ms <= 0) return promise;

  let timerId = null;
  const timeout = new Promise((_, reject) => {
    timerId = setTimeout(() => reject(new Error('CLOUD_READ_TIMEOUT')), ms);
  });

  return Promise.race([promise, timeout]).finally(() => {
    if (timerId) clearTimeout(timerId);
  });
};

const readLocal = (key, fallback) => {
  if (!isBrowser) return fallback;
  try {
    const parsed = JSON.parse(window.localStorage.getItem(key) || 'null');
    if (parsed === null) return fallback;
    return parsed;
  } catch {
    return fallback;
  }
};

const writeLocal = (key, value) => {
  if (!isBrowser) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Local storage quota errors are ignored on purpose.
  }
};

const sortClasses = (classes) =>
  [...classes].sort((left, right) =>
    String(left?.magacaCarabiga ?? '').localeCompare(String(right?.magacaCarabiga ?? ''), 'so', {
      sensitivity: 'base',
    })
  );

const MORNING_AISHA_NAME = 'فصل عائشة';
const MORNING_HAFSA_NAME = 'فصل حفصة';
const LEGACY_AKRAM_CLASS_ID = 'umar_bin_abdulaziz';
const TARGET_TRANSFER_CLASS_ID = 'abu_muusa';
const TARGET_TRANSFER_ARABIC_NAME = 'فصل أبو موسى الأشعري';
const TARGET_TRANSFER_TEACHER = 'Macallin Cabdi';
const TARGET_TRANSFER_SHIFT = 'Galin Danbe';
const isMorningSession = (value) =>
  String(value || '')
    .trim()
    .toLowerCase()
    .includes('hore');

const normalizeClassArabicNames = (classes = []) => {
  const source = Array.isArray(classes) ? classes : [];
  const classIdOf = (classInfo) => String(classInfo?.id || '').trim();
  const classStudentsOf = (classInfo) => (Array.isArray(classInfo?.ardayda) ? classInfo.ardayda : []);
  const studentIdOf = (student) => {
    const candidate = student?.id ?? student?.studentId ?? student?.globalId ?? student?.uid ?? null;
    return String(candidate ?? '').trim();
  };
  let changed = false;
  const next = source.map((classInfo) => {
    if (!classInfo || typeof classInfo !== 'object') return classInfo;

    const className = String(classInfo?.magacaCarabiga || '').trim();
    if (!isMorningSession(classInfo?.galin) || className !== MORNING_AISHA_NAME) {
      return classInfo;
    }

    changed = true;
    return {
      ...classInfo,
      magacaCarabiga: MORNING_HAFSA_NAME,
    };
  });

  const legacyClassIndex = next.findIndex(
    (classInfo) => classIdOf(classInfo) === LEGACY_AKRAM_CLASS_ID
  );
  if (legacyClassIndex >= 0) {
    const legacyClass = next[legacyClassIndex];
    const legacyStudents = classStudentsOf(legacyClass);
    const targetClassIndex = next.findIndex(
      (classInfo) => classIdOf(classInfo) === TARGET_TRANSFER_CLASS_ID
    );

    if (targetClassIndex >= 0) {
      const targetClass = next[targetClassIndex];
      const targetStudents = classStudentsOf(targetClass);
      const knownIds = new Set(
        targetStudents
          .map((student) => studentIdOf(student))
          .filter(Boolean)
      );
      const transferredStudents = [];

      legacyStudents.forEach((student) => {
        const studentId = studentIdOf(student);
        if (studentId && knownIds.has(studentId)) return;
        if (studentId) {
          knownIds.add(studentId);
        }
        transferredStudents.push(student);
      });

      if (transferredStudents.length > 0) {
        next[targetClassIndex] = {
          ...targetClass,
          ardayda: [...targetStudents, ...transferredStudents],
        };
        changed = true;
      }
    } else {
      next.push({
        ...legacyClass,
        id: TARGET_TRANSFER_CLASS_ID,
        magacaCarabiga: TARGET_TRANSFER_ARABIC_NAME,
        macallinka: TARGET_TRANSFER_TEACHER,
        galin: TARGET_TRANSFER_SHIFT,
        ardayda: legacyStudents,
      });
      changed = true;
    }

    next.splice(legacyClassIndex, 1);
    changed = true;
  }

  return { classes: sortClasses(next), changed };
};

const getClassId = (classInfo) => String(classInfo?.id || '').trim();

const getClassStudents = (classInfo) => (Array.isArray(classInfo?.ardayda) ? classInfo.ardayda : []);

const getClassUpdatedAtMs = (classInfo) => {
  const candidates = [
    classInfo?.updatedAt,
    classInfo?.lastUpdatedAt,
    classInfo?.modifiedAt,
    classInfo?.timestamp,
  ];

  for (const candidate of candidates) {
    const date = new Date(candidate);
    const ts = date.getTime();
    if (Number.isFinite(ts) && ts > 0) return ts;
  }

  return 0;
};

const mergeLocalAndCloudClasses = (localClasses = [], cloudClasses = []) => {
  const localList = Array.isArray(localClasses) ? localClasses : [];
  const cloudList = Array.isArray(cloudClasses) ? cloudClasses : [];
  const localById = new Map();
  const cloudById = new Map();
  const mergedById = new Map();

  localList.forEach((classInfo) => {
    const classId = getClassId(classInfo);
    if (!classId) return;
    localById.set(classId, classInfo);
  });

  cloudList.forEach((classInfo) => {
    const classId = getClassId(classInfo);
    if (!classId) return;
    cloudById.set(classId, classInfo);
  });

  const allIds = new Set([...localById.keys(), ...cloudById.keys()]);
  allIds.forEach((classId) => {
    const localClass = localById.get(classId);
    const cloudClass = cloudById.get(classId);
    if (!localClass && !cloudClass) return;
    if (!localClass) {
      mergedById.set(classId, cloudClass);
      return;
    }
    if (!cloudClass) {
      mergedById.set(classId, localClass);
      return;
    }

    const localUpdatedAt = getClassUpdatedAtMs(localClass);
    const cloudUpdatedAt = getClassUpdatedAtMs(cloudClass);

    if (localUpdatedAt && cloudUpdatedAt) {
      mergedById.set(classId, localUpdatedAt >= cloudUpdatedAt ? localClass : cloudClass);
      return;
    }

    if (localUpdatedAt && !cloudUpdatedAt) {
      mergedById.set(classId, localClass);
      return;
    }

    if (!localUpdatedAt && cloudUpdatedAt) {
      mergedById.set(classId, cloudClass);
      return;
    }

    // If neither side has a timestamp, keep cloud to preserve previous behavior.
    mergedById.set(classId, cloudClass);
  });

  const normalized = normalizeClassArabicNames(Array.from(mergedById.values()));
  return normalized.classes;
};

const toStudentRosterKey = (student) => {
  const candidate =
    student?.id ?? student?.studentId ?? student?.globalId ?? student?.uid ?? null;
  const normalized = String(candidate ?? '').trim();
  return normalized;
};
const mergeClassesWithSeedData = (sourceClasses = [], fallbackClasses = []) => {
  const sourceById = new Map();
  const sourceList = Array.isArray(sourceClasses) ? sourceClasses : [];
  const fallbackList = Array.isArray(fallbackClasses) ? fallbackClasses : [];

  sourceList.forEach((classInfo) => {
    const classId = getClassId(classInfo);
    if (!classId) return;
    sourceById.set(classId, classInfo);
  });

  let changed = false;
  const merged = [];

  fallbackList.forEach((seedClass) => {
    const classId = getClassId(seedClass);
    if (!classId) return;

    const sourceClass = sourceById.get(classId);
    if (!sourceClass) {
      merged.push(seedClass);
      changed = true;
      return;
    }

    sourceById.delete(classId);

    const sourceStudents = getClassStudents(sourceClass);
    const seedStudents = getClassStudents(seedClass);
    const shouldHydrateStudents = sourceStudents.length === 0 && seedStudents.length > 0;

    if (shouldHydrateStudents) {
      changed = true;
    }

    merged.push({
      ...seedClass,
      ...sourceClass,
      ardayda: shouldHydrateStudents ? seedStudents : sourceStudents,
    });
  });

  sourceById.forEach((classInfo) => {
    merged.push(classInfo);
  });

  const normalized = normalizeClassArabicNames(merged);
  return {
    classes: normalized.classes,
    changed: changed || normalized.changed,
  };
};

const sortAttendance = (records) =>
  [...records].sort((left, right) => {
    const leftTs = new Date(left?.timestamp || 0).getTime();
    const rightTs = new Date(right?.timestamp || 0).getTime();
    return rightTs - leftTs;
  });

const lessonLogTimestamp = (record) => {
  const rawTimestamp = record?.timestamp || record?.updatedAt || record?.createdAt || 0;
  const parsed = new Date(rawTimestamp).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

const sortLessonLogs = (records) =>
  [...(Array.isArray(records) ? records : [])].sort(
    (left, right) => lessonLogTimestamp(right) - lessonLogTimestamp(left)
  );

const lessonLogKey = (record) => {
  const explicitId = String(record?.recordId || '').trim();
  if (explicitId) return `id__${explicitId}`;

  const classId = String(record?.classId || '').trim();
  const studentId = String(record?.studentId || '').trim();
  const date = String(record?.dateKey || record?.date || '').trim();
  if (!classId || !studentId || !date) return '';
  return `${classId}__${studentId}__${parseAttendanceDateKey(date) || date}`;
};

const mergeLessonLogs = (...recordLists) => {
  const merged = new Map();

  recordLists.flat().forEach((record) => {
    if (!record || typeof record !== 'object') return;
    const key = lessonLogKey(record);
    if (!key) return;

    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, record);
      return;
    }

    if (lessonLogTimestamp(record) >= lessonLogTimestamp(existing)) {
      merged.set(key, record);
    }
  });

  return sortLessonLogs(Array.from(merged.values()));
};

const toIsoLocalDateKey = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

const parseAttendanceDateKey = (value) => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;

  const slashDate = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (slashDate) {
    const [, day, month, year] = slashDate;
    return `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`;
  }

  return toIsoLocalDateKey(raw);
};

const getTodayAttendanceKeys = () => {
  const now = new Date();
  return {
    iso: toIsoLocalDateKey(now),
    gb: now.toLocaleDateString('en-GB'),
  };
};

const isTodayAttendanceRecord = (record, todayKeys) => {
  const todayIso = String(todayKeys?.iso || '').trim();
  const todayGb = String(todayKeys?.gb || '').trim();
  if (!todayIso || !todayGb) return false;

  const recordDate = String(record?.date || '').trim();
  const recordDateKey = String(record?.dateKey || '').trim();
  const normalizedRecordDate = parseAttendanceDateKey(recordDate);
  const normalizedRecordDateKey = parseAttendanceDateKey(recordDateKey);

  return (
    recordDate === todayGb ||
    recordDateKey === todayIso ||
    normalizedRecordDate === todayIso ||
    normalizedRecordDateKey === todayIso
  );
};

const cloneAttendanceDetails = (details) => {
  if (!details || typeof details !== 'object') return {};

  return Object.entries(details).reduce((accumulator, [studentId, status]) => {
    const normalizedStudentId = String(studentId || '').trim();
    if (!normalizedStudentId) return accumulator;
    accumulator[normalizedStudentId] = status;
    return accumulator;
  }, {});
};

const toStudentRosterIds = (classInfo) => {
  const ids = [];
  const seen = new Set();
  getClassStudents(classInfo).forEach((student) => {
    const key = toStudentRosterKey(student);
    if (!key || seen.has(key)) return;
    seen.add(key);
    ids.push(key);
  });
  return ids;
};

const classByIdMap = (classes = []) => {
  const map = new Map();
  (Array.isArray(classes) ? classes : []).forEach((classInfo) => {
    const classId = getClassId(classInfo);
    if (!classId) return;
    map.set(classId, classInfo);
  });
  return map;
};

const alignAttendanceRecordWithClassRoster = (record, classInfo) => {
  if (!record || !classInfo) return record;

  const rosterIds = toStudentRosterIds(classInfo);
  const previousDetails = cloneAttendanceDetails(record?.details);
  const nextDetails = {};
  let present = 0;
  let absent = 0;

  rosterIds.forEach((studentId) => {
    const status = previousDetails[studentId] === 'present' ? 'present' : 'absent';
    nextDetails[studentId] = status;
    if (status === 'present') {
      present += 1;
      return;
    }
    absent += 1;
  });

  const previousKeys = Object.keys(previousDetails);
  const detailsChanged =
    previousKeys.length !== rosterIds.length ||
    rosterIds.some((studentId) => previousDetails[studentId] !== nextDetails[studentId]);

  const statsChanged =
    Number(record?.stats?.total) !== rosterIds.length ||
    Number(record?.stats?.present) !== present ||
    Number(record?.stats?.absent) !== absent;

  const nextClassName = String(classInfo?.magacaCarabiga || record?.className || '').trim();
  const classNameChanged = String(record?.className || '').trim() !== nextClassName;

  const nextSession = String(record?.galin || classInfo?.galin || '').trim();
  const sessionChanged = String(record?.galin || '').trim() !== nextSession;

  if (!detailsChanged && !statsChanged && !classNameChanged && !sessionChanged) {
    return record;
  }

  return {
    ...record,
    className: nextClassName,
    galin: nextSession,
    details: nextDetails,
    stats: {
      total: rosterIds.length,
      present,
      absent,
    },
    timestamp: new Date().toISOString(),
  };
};

const alignTodayAttendanceRecordsWithClasses = (records = [], classes = []) => {
  const todayKeys = getTodayAttendanceKeys();
  const lookup = classByIdMap(classes);
  const updatedRecords = [];
  const nextRecords = (Array.isArray(records) ? records : []).map((record) => {
    if (!isTodayAttendanceRecord(record, todayKeys)) return record;
    const classId = String(record?.classId || '').trim();
    const classInfo = lookup.get(classId);
    if (!classInfo) return record;
    const aligned = alignAttendanceRecordWithClassRoster(record, classInfo);
    if (aligned !== record) {
      updatedRecords.push(aligned);
    }
    return aligned;
  });

  return {
    records: sortAttendance(nextRecords),
    updatedRecords,
  };
};

const reconcileLocalTodayAttendanceWithClasses = (classes = []) => {
  const currentAttendanceRecords = readLocal(STORAGE_KEYS.attendance, []);
  const { records, updatedRecords } = alignTodayAttendanceRecordsWithClasses(
    currentAttendanceRecords,
    classes
  );

  if (updatedRecords.length > 0) {
    replaceLocalAttendanceRecords(records);
  }

  return { records, updatedRecords };
};

const attendanceRecordKey = (record) => {
  const classId = String(record?.classId || '').trim();
  const date = parseAttendanceDateKey(record?.dateKey || record?.date || '');
  const galin = String(record?.galin || '').trim();
  if (classId && date) return `${classId}__${date}__${galin || 'nosession'}`;

  const explicitId = String(record?.recordId || '').trim();
  if (explicitId) return `id__${explicitId}`;
  return '';
};

const attendanceRecordTimestamp = (record) => {
  const rawTimestamp = record?.timestamp || record?.updatedAt || record?.createdAt || 0;
  const parsed = new Date(rawTimestamp).getTime();
  return Number.isFinite(parsed) ? parsed : 0;
};

const mergeAttendanceRecords = (...recordLists) => {
  const merged = new Map();

  recordLists.flat().forEach((record) => {
    if (!record || typeof record !== 'object') return;
    const key = attendanceRecordKey(record);
    if (!key) return;

    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, record);
      return;
    }

    const existingTs = attendanceRecordTimestamp(existing);
    const nextTs = attendanceRecordTimestamp(record);
    if (nextTs >= existingTs) {
      merged.set(key, record);
    }
  });

  return sortAttendance(Array.from(merged.values()));
};

const notifyClassesUpdated = (classes) => {
  if (!isBrowser) return;
  const payload = { classes: sortClasses(Array.isArray(classes) ? classes : []) };
  window.dispatchEvent(new CustomEvent(CLASSES_UPDATED_EVENT, { detail: payload }));
};

const notifyAttendanceUpdated = (records) => {
  if (!isBrowser) return;
  const payload = { records: sortAttendance(Array.isArray(records) ? records : []) };
  window.dispatchEvent(new CustomEvent(ATTENDANCE_UPDATED_EVENT, { detail: payload }));
};

const notifyStudentsUpdated = (students) => {
  if (!isBrowser) return;
  const payload = { students: Array.isArray(students) ? students : [] };
  window.dispatchEvent(new CustomEvent(STUDENTS_UPDATED_EVENT, { detail: payload }));
};

const notifyLessonLogsUpdated = (records) => {
  if (!isBrowser) return;
  const payload = { records: sortLessonLogs(Array.isArray(records) ? records : []) };
  window.dispatchEvent(new CustomEvent(LESSON_LOGS_UPDATED_EVENT, { detail: payload }));
};

const normalizeAttendanceFilter = ({ classId, date, galin }) => ({
  classId: String(classId || '').trim(),
  date: String(date || '').trim(),
  galin: String(galin || '').trim(),
});

const isValidAttendanceFilter = (filters) => filters.classId.length > 0 && filters.date.length > 0;

const buildAttendanceScopeKey = ({ classId, date, galin }) => {
  const filters = normalizeAttendanceFilter({ classId, date, galin });
  if (!isValidAttendanceFilter(filters)) return '';
  const normalizedDate = parseAttendanceDateKey(filters.date) || filters.date;
  return `${filters.classId}__${normalizedDate}__${filters.galin || 'nosession'}`;
};

const toStatusRecord = (entry, filters, scopeKey) => ({
  recordId: entry?.recordId || `status_${scopeKey}`,
  classId: filters.classId,
  className: entry?.className || '',
  date: filters.date,
  galin: entry?.galin || filters.galin,
  stats: entry?.stats || undefined,
  details: {},
  timestamp: entry?.timestamp || new Date().toISOString(),
});

const ensureAttendanceStatusMemory = () => {
  if (attendanceStatusMemoryHydrated) return;
  const storedFlags = readLocal(STORAGE_KEYS.attendanceStatus, {});
  if (storedFlags && typeof storedFlags === 'object') {
    Object.entries(storedFlags).forEach(([scopeKey, entry]) => {
      if (!scopeKey || !entry || typeof entry !== 'object') return;
      attendanceStatusMemory.set(scopeKey, entry);
    });
  }
  attendanceStatusMemoryHydrated = true;
};

const toAttendanceScope = (record) => ({
  classId: String(record?.classId || '').trim(),
  date: String(record?.date || '').trim(),
  galin: String(record?.galin || '').trim(),
});

const matchesAttendanceRecord = (record, { classId, date, galin }) => {
  const filters = normalizeAttendanceFilter({ classId, date, galin });
  const recordClassId = String(record?.classId || '').trim();
  const recordDate = String(record?.date || '').trim();
  const recordGalin = String(record?.galin || '').trim();
  const normalizedFilterDate = parseAttendanceDateKey(filters.date);
  const normalizedRecordDate =
    parseAttendanceDateKey(record?.dateKey || recordDate || '') || '';
  const dateMatches =
    recordDate === filters.date ||
    (normalizedFilterDate && normalizedRecordDate && normalizedFilterDate === normalizedRecordDate);

  return (
    recordClassId === filters.classId &&
    dateMatches &&
    recordGalin === filters.galin
  );
};

const writeAttendanceStatusFlag = (record) => {
  const key = buildAttendanceScopeKey(record || {});
  if (!key) return;

  const entry = {
    recordId: String(record.recordId || ''),
    classId: String(record.classId || ''),
    className: String(record.className || ''),
    date: String(record.date || ''),
    galin: String(record.galin || ''),
    stats: record.stats || null,
    timestamp: record.timestamp || new Date().toISOString(),
  };

  attendanceStatusMemory.set(key, entry);
  attendanceStatusMemoryHydrated = true;

  const flags = readLocal(STORAGE_KEYS.attendanceStatus, {});
  const nextFlags = {
    ...(flags && typeof flags === 'object' ? flags : {}),
    [key]: entry,
  };
  writeLocal(STORAGE_KEYS.attendanceStatus, nextFlags);
};

const readAttendanceStatusFlag = ({ classId, date, galin }) => {
  const filters = normalizeAttendanceFilter({ classId, date, galin });
  const key = buildAttendanceScopeKey(filters);
  if (!key) return null;

  ensureAttendanceStatusMemory();
  const entry = attendanceStatusMemory.get(key);
  if (!entry) return null;

  return toStatusRecord(entry, filters, key);
};

const findLocalAttendanceRecord = ({ classId, date, galin }) => {
  const filters = normalizeAttendanceFilter({ classId, date, galin });
  if (!isValidAttendanceFilter(filters)) return null;
  const localRecords = readLocal(STORAGE_KEYS.attendance, []);
  return localRecords.find((record) => matchesAttendanceRecord(record, filters)) || null;
};

const queryAttendanceSubmissionFromCloud = async (cloud, { classId, date, galin }) => {
  const filters = normalizeAttendanceFilter({ classId, date, galin });
  if (!cloud || !isValidAttendanceFilter(filters)) return null;

  const dateScopedQuery = cloud.firestore.query(
    cloud.attendanceRef,
    cloud.firestore.where('classId', '==', filters.classId),
    cloud.firestore.where('date', '==', filters.date),
    cloud.firestore.limit(25)
  );

  const dateScopedSnapshot = await withTimeout(cloud.firestore.getDocs(dateScopedQuery));
  let records = sortAttendance(dateScopedSnapshot.docs.map((docSnap) => docSnap.data()));
  let match = records.find((record) => matchesAttendanceRecord(record, filters)) || null;

  // Backward compatibility for records that stored date in a different text format.
  if (!match) {
    const classScopedQuery = cloud.firestore.query(
      cloud.attendanceRef,
      cloud.firestore.where('classId', '==', filters.classId),
      cloud.firestore.limit(100)
    );
    const classScopedSnapshot = await withTimeout(cloud.firestore.getDocs(classScopedQuery));
    records = sortAttendance(classScopedSnapshot.docs.map((docSnap) => docSnap.data()));
    match = records.find((record) => matchesAttendanceRecord(record, filters)) || null;
  }

  if (!match) return null;

  upsertLocalAttendanceRecord(match);
  writeAttendanceStatusFlag(match);
  return match;
};

const replaceLocalAttendanceRecords = (records, { notify = true } = {}) => {
  const nextRecords = sortAttendance(Array.isArray(records) ? records : []);
  writeLocal(STORAGE_KEYS.attendance, nextRecords);
  nextRecords.forEach((record) => {
    const scope = toAttendanceScope(record);
    if (!isValidAttendanceFilter(scope)) return;
    writeAttendanceStatusFlag(record);
  });
  if (notify) {
    notifyAttendanceUpdated(nextRecords);
  }
  return nextRecords;
};

const replaceLocalClasses = (classes, { notify = true } = {}) => {
  const normalized = normalizeClassArabicNames(classes);
  const nextClasses = normalized.classes;
  writeLocal(STORAGE_KEYS.classes, nextClasses);
  if (notify) {
    notifyClassesUpdated(nextClasses);
  }
  return nextClasses;
};

const getStudentName = (student) =>
  String(student?.magaca ?? student?.student_name ?? student?.studentName ?? student?.name ?? '')
    .trim();

const normalizeStudentId = (value) => String(value ?? '').trim();

const normalizeStudentRecord = (student, { classId = '' } = {}) => {
  if (!student || typeof student !== 'object') return null;
  const normalizedClassId = String(classId || student?.classId || student?.fasalkaId || '').trim();
  const id = normalizeStudentId(toStudentRosterKey(student));
  if (!id) return null;

  return {
    id,
    magaca: getStudentName(student),
    classId: normalizedClassId,
    createdAt: student?.createdAt || null,
    updatedAt: student?.updatedAt || null,
  };
};

const sortStudentsByName = (students = []) =>
  [...(Array.isArray(students) ? students : [])].sort((left, right) =>
    String(left?.magaca ?? '').localeCompare(String(right?.magaca ?? ''), 'so', {
      sensitivity: 'base',
    })
  );

const replaceLocalStudents = (students, { notify = true } = {}) => {
  const nextStudents = sortStudentsByName(students);
  writeLocal(STORAGE_KEYS.students, nextStudents);
  if (notify) {
    notifyStudentsUpdated(nextStudents);
  }
  return nextStudents;
};

const replaceLocalStudentsForClass = (classId, students, { notify = true } = {}) => {
  const normalizedClassId = String(classId || '').trim();
  if (!normalizedClassId) return replaceLocalStudents(students, { notify });

  const current = readLocal(STORAGE_KEYS.students, []);
  const kept = (Array.isArray(current) ? current : []).filter(
    (student) => String(student?.classId || '').trim() !== normalizedClassId
  );
  const normalized = sortStudentsByName(students);
  return replaceLocalStudents([...kept, ...normalized], { notify });
};

const upsertLocalAttendanceRecord = (record) => {
  if (!record || typeof record !== 'object') return sortAttendance(readLocal(STORAGE_KEYS.attendance, []));
  const localRecords = readLocal(STORAGE_KEYS.attendance, []);
  const nextRecords = mergeAttendanceRecords(localRecords, [record]);
  return replaceLocalAttendanceRecords(nextRecords);
};

const normalizeLessonLogFilter = ({ classId = '', studentId = '', dateKey = '' } = {}) => ({
  classId: String(classId || '').trim(),
  studentId: String(studentId || '').trim(),
  dateKey: parseAttendanceDateKey(dateKey),
});

const filterLessonLogs = (records = [], { classId = '', studentId = '', dateKey = '' } = {}) => {
  const normalizedClassId = String(classId || '').trim();
  const normalizedStudentId = String(studentId || '').trim();
  const normalizedDateKey = parseAttendanceDateKey(dateKey);

  return sortLessonLogs(records).filter((record) => {
    const recordClassId = String(record?.classId || '').trim();
    const recordStudentId = String(record?.studentId || '').trim();
    const recordDateKey = parseAttendanceDateKey(record?.dateKey || record?.date || '');

    if (normalizedClassId && recordClassId !== normalizedClassId) return false;
    if (normalizedStudentId && recordStudentId !== normalizedStudentId) return false;
    if (normalizedDateKey && recordDateKey !== normalizedDateKey) return false;

    return true;
  });
};

const replaceLocalLessonLogs = (records, { notify = true } = {}) => {
  const nextRecords = sortLessonLogs(Array.isArray(records) ? records : []);
  writeLocal(STORAGE_KEYS.lessonLogs, nextRecords);
  if (notify) {
    notifyLessonLogsUpdated(nextRecords);
  }
  return nextRecords;
};

const upsertLocalLessonLog = (record) => {
  if (!record || typeof record !== 'object') {
    return sortLessonLogs(readLocal(STORAGE_KEYS.lessonLogs, []));
  }
  const localRecords = readLocal(STORAGE_KEYS.lessonLogs, []);
  const nextRecords = mergeLessonLogs(localRecords, [record]);
  return replaceLocalLessonLogs(nextRecords);
};

const getSeedClasses = (seedClasses = []) => (seedClasses.length ? seedClasses : xogtaFasallada);

const getCloudContext = async () => {
  const client = await getFirebaseClient();
  if (!client) return null;

  const { db, firestoreModule } = client;
  return {
    db,
    firestore: firestoreModule,
    classesRef: firestoreModule.collection(db, 'schools', schoolId, 'classes'),
    teachersRef: firestoreModule.collection(db, 'schools', schoolId, 'teachers'),
    studentsRef: firestoreModule.collection(db, 'schools', schoolId, 'students'),
    attendanceRef: firestoreModule.collection(db, 'schools', schoolId, 'attendance'),
    lessonLogsRef: firestoreModule.collection(db, 'schools', schoolId, 'lesson_logs'),
  };
};

export const buildTeachersFromClasses = (classes = []) => {
  const map = new Map();
  classes.forEach((classInfo) => {
    if (!map.has(classInfo.macallinka)) {
      map.set(classInfo.macallinka, {
        id: `${classInfo.id}_teacher`,
        magaca: classInfo.macallinka,
        phone: '',
        status: 'Active',
        classId: classInfo.id,
      });
    }
  });
  return Array.from(map.values());
};

const mergeTeachersWithDefaults = (sourceTeachers = [], defaultTeachers = []) => {
  const sourceList = Array.isArray(sourceTeachers) ? sourceTeachers : [];
  const defaultList = Array.isArray(defaultTeachers) ? defaultTeachers : [];
  const validClassIds = new Set(
    defaultList.map((teacher) => String(teacher?.classId || '').trim()).filter(Boolean)
  );
  const filteredSource = sourceList.filter((teacher) =>
    validClassIds.has(String(teacher?.classId || '').trim())
  );
  const existingClassIds = new Set(
    filteredSource.map((teacher) => String(teacher?.classId || '').trim()).filter(Boolean)
  );
  const merged = [...filteredSource];
  let changed = filteredSource.length !== sourceList.length;

  defaultList.forEach((teacher) => {
    const classId = String(teacher?.classId || '').trim();
    if (!classId) return;
    if (existingClassIds.has(classId)) return;
    merged.push(teacher);
    existingClassIds.add(classId);
    changed = true;
  });

  return { teachers: merged, changed };
};

const syncCollection = async ({ firestore, collectionRef, items, getId }) => {
  const snapshot = await firestore.getDocs(collectionRef);
  const incoming = new Map();

  items.forEach((item) => {
    const itemId = String(getId(item));
    if (itemId) incoming.set(itemId, item);
  });

  const operations = [];

  snapshot.forEach((docSnap) => {
    if (!incoming.has(docSnap.id)) {
      operations.push(firestore.deleteDoc(docSnap.ref));
    }
  });

  incoming.forEach((item, itemId) => {
    operations.push(firestore.setDoc(firestore.doc(collectionRef, itemId), item));
  });

  await Promise.all(operations);
};

const syncAttendanceRecordsToCloud = async (cloud, records = []) => {
  if (!cloud || !Array.isArray(records) || records.length === 0) return;
  const operations = records.map((record) => {
    const recordId = String(record?.recordId || '').trim();
    if (!recordId) return Promise.resolve();
    return cloud.firestore.setDoc(cloud.firestore.doc(cloud.attendanceRef, recordId), record);
  });

  await Promise.all(operations);
};

export const getClasses = async ({ seedClasses = [] } = {}) => {
  const fallbackClasses = getSeedClasses(seedClasses);
  const cloud = await getCloudContext();
  const localClasses = readLocal(STORAGE_KEYS.classes, fallbackClasses);

  if (!cloud) {
    const source = localClasses.length ? localClasses : fallbackClasses;
    const { classes } = mergeClassesWithSeedData(source, fallbackClasses);
    reconcileLocalTodayAttendanceWithClasses(classes);
    return classes;
  }

  try {
    const snapshot = await withTimeout(cloud.firestore.getDocs(cloud.classesRef));
    const cloudClasses = snapshot.docs.map((docSnap) => ({ ...docSnap.data(), id: docSnap.id }));
    const classes = mergeLocalAndCloudClasses(localClasses, cloudClasses);

    if (!classes.length) {
      await saveClasses(fallbackClasses);
      return sortClasses(fallbackClasses);
    }

    const merged = mergeClassesWithSeedData(classes, fallbackClasses);
    writeLocal(STORAGE_KEYS.classes, merged.classes);
    reconcileLocalTodayAttendanceWithClasses(merged.classes);
    if (merged.changed) {
      await saveClasses(merged.classes);
    }
    return merged.classes;
  } catch {
    const source = localClasses.length ? localClasses : fallbackClasses;
    const { classes } = mergeClassesWithSeedData(source, fallbackClasses);
    reconcileLocalTodayAttendanceWithClasses(classes);
    return classes;
  }
};

export const getCachedClasses = ({ seedClasses = [] } = {}) => {
  const fallbackClasses = getSeedClasses(seedClasses);
  const localClasses = readLocal(STORAGE_KEYS.classes, fallbackClasses);
  const source = localClasses.length ? localClasses : fallbackClasses;
  const merged = mergeClassesWithSeedData(source, fallbackClasses);
  if (merged.changed) {
    writeLocal(STORAGE_KEYS.classes, merged.classes);
  }
  reconcileLocalTodayAttendanceWithClasses(merged.classes);
  return merged.classes;
};

export const saveClasses = async (classes = []) => {
  const normalizedInput = normalizeClassArabicNames(classes);
  const updateTs = new Date().toISOString();
  let generatedStudentCounter = 0;
  const generateStudentId = () => {
    generatedStudentCounter += 1;
    const random = Math.random().toString(36).slice(2, 8);
    return `s_${Date.now()}_${generatedStudentCounter}_${random}`;
  };
  const nextClasses = sortClasses(
    normalizedInput.classes.map((classInfo) => {
      const roster = getClassStudents(classInfo);
      const normalizedRoster = roster.map((student) => {
        if (!student || typeof student !== 'object') return student;
        const stableId = toStudentRosterKey(student);
        if (stableId) {
          return String(student?.id ?? '').trim() === stableId
            ? student
            : { ...student, id: stableId };
        }
        return { ...student, id: generateStudentId() };
      });

      return {
        ...classInfo,
        updatedAt: updateTs,
        ardayda: normalizedRoster,
      };
    })
  );

  // Local-first publish keeps teachers/admin in sync without waiting for cloud round-trips.
  replaceLocalClasses(nextClasses);

  const nextStudents = [];
  nextClasses.forEach((classInfo) => {
    const classId = getClassId(classInfo);
    if (!classId) return;
    getClassStudents(classInfo).forEach((student) => {
      const normalized = normalizeStudentRecord(student, { classId });
      if (!normalized) return;
      nextStudents.push({
        ...normalized,
        updatedAt: updateTs,
      });
    });
  });
  replaceLocalStudents(nextStudents);
  const { updatedRecords } = reconcileLocalTodayAttendanceWithClasses(nextClasses);

  const cloud = await getCloudContext();

  if (cloud) {
    try {
      await syncCollection({
        firestore: cloud.firestore,
        collectionRef: cloud.classesRef,
        items: nextClasses,
        getId: (item) => item.id,
      });
    } catch {
      // Fall back to local cache only when offline or permission denied.
    }

    try {
      await syncCollection({
        firestore: cloud.firestore,
        collectionRef: cloud.studentsRef,
        items: nextStudents,
        getId: (item) => item.id,
      });
    } catch {
      // Fall back to local cache only when offline or permission denied.
    }

    if (updatedRecords.length > 0) {
      try {
        await syncAttendanceRecordsToCloud(cloud, updatedRecords);
      } catch {
        // Fall back to local cache only when offline or permission denied.
      }
    }
  }
};

export const getCachedStudentsByClassId = ({ classId } = {}) => {
  const normalizedClassId = String(classId || '').trim();
  if (!normalizedClassId) return [];
  const students = readLocal(STORAGE_KEYS.students, []);
  return (Array.isArray(students) ? students : []).filter(
    (student) => String(student?.classId || '').trim() === normalizedClassId
  );
};

export const getStudentsByClassId = async ({ classId } = {}) => {
  const normalizedClassId = String(classId || '').trim();
  if (!normalizedClassId) return [];

  const cached = getCachedStudentsByClassId({ classId: normalizedClassId });
  const cloud = await getCloudContext();
  if (!cloud) return sortStudentsByName(cached);

  try {
    const studentsQuery = cloud.firestore.query(
      cloud.studentsRef,
      cloud.firestore.where('classId', '==', normalizedClassId)
    );
    const snapshot = await withTimeout(cloud.firestore.getDocs(studentsQuery));
    const fromCloud = snapshot.docs
      .map((docSnap) => normalizeStudentRecord({ ...docSnap.data(), id: docSnap.id }))
      .filter(Boolean);
    replaceLocalStudentsForClass(normalizedClassId, fromCloud, { notify: false });
    return sortStudentsByName(fromCloud);
  } catch {
    return sortStudentsByName(cached);
  }
};

export const subscribeStudentsByClassId = (classId, onChange) => {
  let unsubFirestore = () => {};
  let unsubStorage = () => {};
  let unsubLocalSignal = () => {};
  let stopBackgroundRefresh = () => {};
  let cancelled = false;

  const normalizedClassId = String(classId || '').trim();
  if (!normalizedClassId) {
    onChange([]);
    return () => {};
  }

  const cached = getCachedStudentsByClassId({ classId: normalizedClassId });
  if (cached.length > 0) {
    onChange(sortStudentsByName(cached));
  }

  const refreshStudents = async () => {
    const students = await getStudentsByClassId({ classId: normalizedClassId });
    if (!cancelled) onChange(sortStudentsByName(students));
  };

  void refreshStudents();

  if (isBrowser) {
    stopBackgroundRefresh = scheduleBackgroundRefresh(async () => {
      if (cancelled) return;
      await refreshStudents();
    });
  }

  if (isBrowser) {
    const handleStorage = (event) => {
      if (event.key === STORAGE_KEYS.students) {
        onChange(sortStudentsByName(getCachedStudentsByClassId({ classId: normalizedClassId })));
      }
    };
    const handleLocalStudentsUpdate = () => {
      onChange(sortStudentsByName(getCachedStudentsByClassId({ classId: normalizedClassId })));
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener(STUDENTS_UPDATED_EVENT, handleLocalStudentsUpdate);
    unsubStorage = () => window.removeEventListener('storage', handleStorage);
    unsubLocalSignal = () => window.removeEventListener(STUDENTS_UPDATED_EVENT, handleLocalStudentsUpdate);
  }

  void getCloudContext().then((cloud) => {
    if (!cloud || cancelled) return;
    const studentsQuery = cloud.firestore.query(
      cloud.studentsRef,
      cloud.firestore.where('classId', '==', normalizedClassId)
    );
    unsubFirestore = cloud.firestore.onSnapshot(
      studentsQuery,
      (snapshot) => {
        const students = snapshot.docs
          .map((docSnap) => normalizeStudentRecord({ ...docSnap.data(), id: docSnap.id }))
          .filter(Boolean);
        replaceLocalStudentsForClass(normalizedClassId, students, { notify: false });
        onChange(sortStudentsByName(students));
      },
      async () => {
        const fallback = await getStudentsByClassId({ classId: normalizedClassId });
        onChange(sortStudentsByName(fallback));
      }
    );
  });

  return () => {
    cancelled = true;
    unsubFirestore();
    unsubStorage();
    unsubLocalSignal();
    stopBackgroundRefresh();
  };
};

export const subscribeClasses = (onChange, { seedClasses = [] } = {}) => {
  let unsubFirestore = () => {};
  let unsubStorage = () => {};
  let unsubLocalSignal = () => {};
  let stopBackgroundRefresh = () => {};
  let cancelled = false;
  const fallbackClasses = getSeedClasses(seedClasses);

  const refreshClasses = async () => {
    const classes = await getClasses({ seedClasses });
    if (!cancelled) onChange(classes);
  };

  void refreshClasses();

  if (isBrowser) {
    stopBackgroundRefresh = scheduleBackgroundRefresh(async () => {
      if (cancelled) return;
      await refreshClasses();
    });
  }

  if (isBrowser) {
    const handleStorage = (event) => {
      if (event.key === STORAGE_KEYS.classes) {
        onChange(sortClasses(readLocal(STORAGE_KEYS.classes, [])));
      }
    };
    const handleLocalClassesUpdate = (event) => {
      const classes = event?.detail?.classes;
      if (Array.isArray(classes)) {
        onChange(sortClasses(classes));
        return;
      }
      onChange(sortClasses(readLocal(STORAGE_KEYS.classes, [])));
    };
    window.addEventListener('storage', handleStorage);
    window.addEventListener(CLASSES_UPDATED_EVENT, handleLocalClassesUpdate);
    unsubStorage = () => window.removeEventListener('storage', handleStorage);
    unsubLocalSignal = () =>
      window.removeEventListener(CLASSES_UPDATED_EVENT, handleLocalClassesUpdate);
  }

  void getCloudContext().then((cloud) => {
    if (!cloud || cancelled) return;
    unsubFirestore = cloud.firestore.onSnapshot(
      cloud.classesRef,
      (snapshot) => {
        const cloudClasses = snapshot.docs.map((docSnap) => ({ ...docSnap.data(), id: docSnap.id }));
        const localClasses = readLocal(STORAGE_KEYS.classes, []);
        const classes = mergeLocalAndCloudClasses(localClasses, cloudClasses);
        const merged = mergeClassesWithSeedData(classes, fallbackClasses);
        writeLocal(STORAGE_KEYS.classes, merged.classes);
        reconcileLocalTodayAttendanceWithClasses(merged.classes);
        onChange(merged.classes);
        if (merged.changed) {
          void saveClasses(merged.classes);
        }
      },
      async () => {
        const fallback = await getClasses({ seedClasses });
        onChange(fallback);
      }
    );
  });

  return () => {
    cancelled = true;
    unsubFirestore();
    unsubStorage();
    unsubLocalSignal();
    stopBackgroundRefresh();
  };
};

export const getTeachers = async ({ seedClasses = [] } = {}) => {
  const defaultTeachers = buildTeachersFromClasses(getSeedClasses(seedClasses));
  const cloud = await getCloudContext();

  if (!cloud) {
    const localTeachers = readLocal(STORAGE_KEYS.teachers, defaultTeachers);
    const source = localTeachers.length ? localTeachers : defaultTeachers;
    const merged = mergeTeachersWithDefaults(source, defaultTeachers);
    if (merged.changed) {
      writeLocal(STORAGE_KEYS.teachers, merged.teachers);
    }
    return merged.teachers;
  }

  try {
    const snapshot = await withTimeout(cloud.firestore.getDocs(cloud.teachersRef));
    const teachers = snapshot.docs.map((docSnap) => ({ ...docSnap.data(), id: docSnap.id }));

    if (!teachers.length) {
      await saveTeachers(defaultTeachers);
      return defaultTeachers;
    }

    const merged = mergeTeachersWithDefaults(teachers, defaultTeachers);
    writeLocal(STORAGE_KEYS.teachers, merged.teachers);
    if (merged.changed) {
      await saveTeachers(merged.teachers);
    }
    return merged.teachers;
  } catch {
    const localTeachers = readLocal(STORAGE_KEYS.teachers, defaultTeachers);
    const source = localTeachers.length ? localTeachers : defaultTeachers;
    const merged = mergeTeachersWithDefaults(source, defaultTeachers);
    if (merged.changed) {
      writeLocal(STORAGE_KEYS.teachers, merged.teachers);
    }
    return merged.teachers;
  }
};

export const saveTeachers = async (teachers = []) => {
  const nextTeachers = Array.isArray(teachers) ? teachers : [];
  const cloud = await getCloudContext();

  if (cloud) {
    try {
      await syncCollection({
        firestore: cloud.firestore,
        collectionRef: cloud.teachersRef,
        items: nextTeachers,
        getId: (item) => item.id,
      });
    } catch {
      // Fall back to local cache only when offline or permission denied.
    }
  }

  writeLocal(STORAGE_KEYS.teachers, nextTeachers);
};

export const getAttendanceRecords = async () => {
  const cloud = await getCloudContext();
  const localRecords = readLocal(STORAGE_KEYS.attendance, []);

  if (!cloud) {
    return replaceLocalAttendanceRecords(localRecords);
  }

  if (isOffline()) {
    return replaceLocalAttendanceRecords(localRecords);
  }

  try {
    const snapshot = await withTimeout(cloud.firestore.getDocs(cloud.attendanceRef));
    const cloudRecords = sortAttendance(snapshot.docs.map((docSnap) => docSnap.data()));
    const mergedRecords = mergeAttendanceRecords(localRecords, cloudRecords);
    return replaceLocalAttendanceRecords(mergedRecords);
  } catch {
    return replaceLocalAttendanceRecords(localRecords);
  }
};

export const hasAttendanceSubmission = async ({ classId, date, galin }) => {
  const existing = await getAttendanceSubmission({ classId, date, galin });
  return Boolean(existing);
};

export const getCachedAttendanceSubmission = ({ classId, date, galin }) => {
  const filters = normalizeAttendanceFilter({ classId, date, galin });
  if (!isValidAttendanceFilter(filters)) return null;
  return readAttendanceStatusFlag(filters) || findLocalAttendanceRecord(filters);
};

export const verifyAttendanceSubmission = async ({ classId, date, galin }) => {
  const filters = normalizeAttendanceFilter({ classId, date, galin });
  if (!isValidAttendanceFilter(filters)) return null;

  const cloud = await getCloudContext();
  if (!cloud) {
    return getCachedAttendanceSubmission(filters);
  }

  if (isOffline()) {
    return getCachedAttendanceSubmission(filters);
  }

  try {
    const fromCloud = await withTimeout(queryAttendanceSubmissionFromCloud(cloud, filters));
    if (fromCloud) return fromCloud;
  } catch {
    // Continue with cache fallback when cloud query fails.
  }

  return getCachedAttendanceSubmission(filters);
};

export const getAttendanceSubmission = async ({ classId, date, galin }) => {
  const filters = normalizeAttendanceFilter({ classId, date, galin });
  if (!isValidAttendanceFilter(filters)) return null;

  const cached = getCachedAttendanceSubmission(filters);
  if (cached) return cached;

  return verifyAttendanceSubmission(filters);
};

const chunkArray = (items, size) => {
  const chunks = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
};

const hydrateAttendanceStatusFromRecords = (records = []) => {
  let count = 0;
  records.forEach((record) => {
    const scope = toAttendanceScope(record);
    if (!isValidAttendanceFilter(scope)) return;
    writeAttendanceStatusFlag(record);
    count += 1;
  });
  return count;
};

export const prefetchAttendanceStatus = async ({ classes = [], date }) => {
  const filtersDate = String(date || '').trim();
  const classIds = Array.isArray(classes)
    ? classes.map((cls) => String(cls?.id || '').trim()).filter(Boolean)
    : [];

  if (!filtersDate || classIds.length === 0) {
    return { fetched: 0 };
  }

  const cloud = await getCloudContext();

  if (!cloud) {
    const localRecords = readLocal(STORAGE_KEYS.attendance, []);
    const matched = localRecords.filter(
      (record) => record?.date === filtersDate && classIds.includes(String(record?.classId || ''))
    );
    return { fetched: hydrateAttendanceStatusFromRecords(matched) };
  }

  try {
    const maxIn = 10;
    const chunks = chunkArray(classIds, maxIn);
    let fetched = 0;

    for (const chunk of chunks) {
      const attendanceQuery = cloud.firestore.query(
        cloud.attendanceRef,
        cloud.firestore.where('date', '==', filtersDate),
        cloud.firestore.where('classId', 'in', chunk)
      );
      const snapshot = await cloud.firestore.getDocs(attendanceQuery);
      const records = snapshot.docs.map((docSnap) => docSnap.data());
      records.forEach((record) => {
        upsertLocalAttendanceRecord(record);
      });
      fetched += hydrateAttendanceStatusFromRecords(records);
    }

    return { fetched };
  } catch {
    const localRecords = readLocal(STORAGE_KEYS.attendance, []);
    const matched = localRecords.filter(
      (record) => record?.date === filtersDate && classIds.includes(String(record?.classId || ''))
    );
    return { fetched: hydrateAttendanceStatusFromRecords(matched) };
  }
};

export const saveAttendanceRecord = async (record) => {
  if (!record?.recordId) {
    throw new Error('Attendance record needs a recordId');
  }

  const nextRecords = upsertLocalAttendanceRecord(record);
  const recordId = String(record.recordId);

  // Local-first save for instant UX, then sync to cloud.
  const cloud = await getCloudContext();
  if (cloud) {
    try {
      // Fire-and-forget so saving attendance works while offline (Firestore will sync when online).
      void cloud.firestore
        .setDoc(cloud.firestore.doc(cloud.attendanceRef, recordId), record)
        .catch(() => {});
    } catch {
      // Keep local cache as source of truth while offline/unreachable.
    }
  }

  return nextRecords;
};

export const getCachedLessonLogs = ({ classId = '', studentId = '', dateKey = '' } = {}) => {
  const filters = normalizeLessonLogFilter({ classId, studentId, dateKey });
  const localRecords = readLocal(STORAGE_KEYS.lessonLogs, []);
  return filterLessonLogs(localRecords, filters);
};

export const getLessonLogs = async ({ classId = '', studentId = '', dateKey = '' } = {}) => {
  const filters = normalizeLessonLogFilter({ classId, studentId, dateKey });
  const cached = getCachedLessonLogs(filters);
  const cloud = await getCloudContext();

  if (!cloud || isOffline()) {
    return cached;
  }

  try {
    const constraints = [];
    if (filters.classId) {
      constraints.push(cloud.firestore.where('classId', '==', filters.classId));
    } else if (filters.studentId) {
      constraints.push(cloud.firestore.where('studentId', '==', filters.studentId));
    }
    constraints.push(cloud.firestore.limit(600));

    const lessonLogsQuery = cloud.firestore.query(cloud.lessonLogsRef, ...constraints);
    const snapshot = await withTimeout(cloud.firestore.getDocs(lessonLogsQuery));
    const cloudRecords = sortLessonLogs(snapshot.docs.map((docSnap) => docSnap.data()));
    const localRecords = readLocal(STORAGE_KEYS.lessonLogs, []);
    const mergedRecords = mergeLessonLogs(localRecords, cloudRecords);
    const normalized = replaceLocalLessonLogs(mergedRecords, { notify: false });
    return filterLessonLogs(normalized, filters);
  } catch {
    return cached;
  }
};

export const saveLessonLog = async (record) => {
  if (!record?.recordId) {
    throw new Error('Lesson log record needs a recordId');
  }

  const normalizedDateKey = parseAttendanceDateKey(record?.dateKey || record?.date || '');
  const normalizedRecord = {
    ...record,
    recordId: String(record.recordId),
    classId: String(record?.classId || '').trim(),
    studentId: String(record?.studentId || '').trim(),
    dateKey: normalizedDateKey || '',
    timestamp: record?.timestamp || new Date().toISOString(),
  };

  const nextRecords = upsertLocalLessonLog(normalizedRecord);

  const cloud = await getCloudContext();
  if (cloud) {
    try {
      // Fire-and-forget so lesson logs keep working while offline.
      void cloud.firestore
        .setDoc(cloud.firestore.doc(cloud.lessonLogsRef, normalizedRecord.recordId), normalizedRecord)
        .catch(() => {});
    } catch {
      // Keep local cache as source of truth while offline/unreachable.
    }
  }

  return nextRecords;
};

export const subscribeLessonLogs = (
  { classId = '', studentId = '', dateKey = '' } = {},
  onChange
) => {
  if (typeof onChange !== 'function') return () => {};

  const filters = normalizeLessonLogFilter({ classId, studentId, dateKey });
  let unsubFirestore = () => {};
  let unsubStorage = () => {};
  let unsubLocalSignal = () => {};
  let cancelled = false;

  const emit = (records) => {
    if (cancelled) return;
    onChange(filterLessonLogs(records, filters));
  };

  emit(readLocal(STORAGE_KEYS.lessonLogs, []));

  void (async () => {
    const records = await getLessonLogs(filters);
    if (!cancelled) onChange(records);
  })();

  if (isBrowser) {
    const onStorage = (event) => {
      if (event.key === STORAGE_KEYS.lessonLogs) {
        emit(readLocal(STORAGE_KEYS.lessonLogs, []));
      }
    };
    const onLocalLessonLogsUpdate = (event) => {
      const records = event?.detail?.records;
      if (Array.isArray(records)) {
        emit(records);
        return;
      }
      emit(readLocal(STORAGE_KEYS.lessonLogs, []));
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener(LESSON_LOGS_UPDATED_EVENT, onLocalLessonLogsUpdate);
    unsubStorage = () => window.removeEventListener('storage', onStorage);
    unsubLocalSignal = () =>
      window.removeEventListener(LESSON_LOGS_UPDATED_EVENT, onLocalLessonLogsUpdate);
  }

  void getCloudContext().then((cloud) => {
    if (!cloud || cancelled) return;

    const constraints = [];
    if (filters.classId) {
      constraints.push(cloud.firestore.where('classId', '==', filters.classId));
    } else if (filters.studentId) {
      constraints.push(cloud.firestore.where('studentId', '==', filters.studentId));
    }
    constraints.push(cloud.firestore.limit(600));

    const lessonLogsQuery = cloud.firestore.query(cloud.lessonLogsRef, ...constraints);

    unsubFirestore = cloud.firestore.onSnapshot(
      lessonLogsQuery,
      (snapshot) => {
        const cloudRecords = sortLessonLogs(snapshot.docs.map((docSnap) => docSnap.data()));
        const localRecords = readLocal(STORAGE_KEYS.lessonLogs, []);
        const mergedRecords = mergeLessonLogs(localRecords, cloudRecords);
        const normalized = replaceLocalLessonLogs(mergedRecords, { notify: false });
        emit(normalized);
      },
      async () => {
        const records = await getLessonLogs(filters);
        if (!cancelled) onChange(records);
      }
    );
  });

  return () => {
    cancelled = true;
    unsubFirestore();
    unsubStorage();
    unsubLocalSignal();
  };
};

export const subscribeAttendanceRecords = (onChange) => {
  let unsubFirestore = () => {};
  let unsubStorage = () => {};
  let unsubLocalSignal = () => {};
  let stopBackgroundRefresh = () => {};
  let cancelled = false;

  const refreshAttendance = async () => {
    const records = await getAttendanceRecords();
    if (!cancelled) onChange(records);
  };

  void refreshAttendance();

  if (isBrowser) {
    stopBackgroundRefresh = scheduleBackgroundRefresh(async () => {
      if (cancelled) return;
      await refreshAttendance();
    });
  }

  if (isBrowser) {
    const onStorage = (event) => {
      if (event.key === STORAGE_KEYS.attendance) {
        onChange(sortAttendance(readLocal(STORAGE_KEYS.attendance, [])));
      }
    };
    const onLocalAttendanceUpdate = (event) => {
      const records = event?.detail?.records;
      if (Array.isArray(records)) {
        onChange(sortAttendance(records));
        return;
      }
      onChange(sortAttendance(readLocal(STORAGE_KEYS.attendance, [])));
    };

    window.addEventListener('storage', onStorage);
    window.addEventListener(ATTENDANCE_UPDATED_EVENT, onLocalAttendanceUpdate);
    unsubStorage = () => window.removeEventListener('storage', onStorage);
    unsubLocalSignal = () =>
      window.removeEventListener(ATTENDANCE_UPDATED_EVENT, onLocalAttendanceUpdate);
  }

  void getCloudContext().then((cloud) => {
    if (!cloud || cancelled) return;

    unsubFirestore = cloud.firestore.onSnapshot(
      cloud.attendanceRef,
      (snapshot) => {
        const cloudRecords = sortAttendance(snapshot.docs.map((docSnap) => docSnap.data()));
        const localRecords = readLocal(STORAGE_KEYS.attendance, []);
        const mergedRecords = mergeAttendanceRecords(localRecords, cloudRecords);
        const normalized = replaceLocalAttendanceRecords(mergedRecords, { notify: false });
        onChange(normalized);
      },
      async () => {
        const records = await getAttendanceRecords();
        onChange(records);
      }
    );
  });

  return () => {
    cancelled = true;
    unsubFirestore();
    unsubStorage();
    unsubLocalSignal();
    stopBackgroundRefresh();
  };
};

export const syncPublicUsernamesFromUsers = async () => {
  const cloud = await getCloudContext();
  if (!cloud) return { synced: 0 };

  try {
    const usersRef = cloud.firestore.collection(cloud.db, 'schools', schoolId, 'users');
    const publicUsernamesRef = cloud.firestore.collection(
      cloud.db,
      'schools',
      schoolId,
      'public_usernames'
    );
    const usersSnapshot = await cloud.firestore.getDocs(usersRef);
    const operations = [];

    usersSnapshot.forEach((docSnap) => {
      const userData = docSnap.data() || {};
      const usernameLower = String(
        userData.usernameLower || userData.username || ''
      )
        .trim()
        .toLowerCase();
      const email = String(userData.email || '').trim().toLowerCase();

      if (!usernameLower || !email) return;

      operations.push(
        cloud.firestore.setDoc(
          cloud.firestore.doc(publicUsernamesRef, usernameLower),
          {
            email,
            uid: docSnap.id,
            updatedAt: new Date().toISOString(),
          },
          { merge: true }
        )
      );
    });

    await Promise.all(operations);
    return { synced: operations.length };
  } catch {
    return { synced: 0 };
  }
};
