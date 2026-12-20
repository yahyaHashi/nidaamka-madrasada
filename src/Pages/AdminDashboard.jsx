import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { 
  LayoutDashboard, Users, FileText, Plus, Search, 
  Trash2, Edit, CheckCircle, Clock, LogOut, TrendingUp, TrendingDown,
  Download, CalendarDays, RefreshCw, UserX, X, Sun, Moon, Printer, Menu
} from 'lucide-react';
import pdfMake from 'pdfmake/build/pdfmake';
import pdfFonts from 'pdfmake/build/vfs_fonts';
import {
  buildTeachersFromClasses,
  getCachedClasses,
  getAttendanceRecords,
  getTeachers,
  saveClasses,
  saveTeachers,
  subscribeClasses,
  subscribeAttendanceRecords,
  syncPublicUsernamesFromUsers,
} from '../services/schoolDataService';

const pdfMakeLib = pdfMake?.default || pdfMake;
const resolveVfs = (fontsModule) => {
  if (!fontsModule) return null;
  if (fontsModule.pdfMake?.vfs) return fontsModule.pdfMake.vfs;
  if (fontsModule.default?.pdfMake?.vfs) return fontsModule.default.pdfMake.vfs;
  if (fontsModule.vfs) return fontsModule.vfs;
  if (fontsModule.default) return fontsModule.default;
  return fontsModule;
};
const resolvedVfs = resolveVfs(pdfFonts);

const DEFAULT_PDF_FONTS = {
  Roboto: {
    normal: 'Roboto-Regular.ttf',
    bold: 'Roboto-Medium.ttf',
    italics: 'Roboto-Italic.ttf',
    bolditalics: 'Roboto-MediumItalic.ttf',
  },
};

const applyDefaultPdfFonts = () => {
  if (!pdfMakeLib) return false;
  const fontDefs = { ...DEFAULT_PDF_FONTS };
  if (pdfMakeLib.setFonts) {
    pdfMakeLib.setFonts(fontDefs);
    return true;
  }
  if (pdfMakeLib.addFonts) {
    pdfMakeLib.addFonts(fontDefs);
    return true;
  }
  pdfMakeLib.fonts = fontDefs;
  return true;
};

if (pdfMakeLib && resolvedVfs) {
  if (pdfMakeLib.addVirtualFileSystem) {
    pdfMakeLib.addVirtualFileSystem(resolvedVfs);
  } else {
    pdfMakeLib.vfs = { ...(pdfMakeLib.vfs || {}), ...resolvedVfs };
  }
  applyDefaultPdfFonts();
}

const PDF_LOGO_PATH = '/mainLogo.png';
const blobToDataUrl = (blob) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(typeof reader.result === 'string' ? reader.result : null);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

const loadPdfAssets = async () => {
  applyDefaultPdfFonts();
  let logo = null;
  if (typeof window !== 'undefined') {
    try {
      const response = await fetch(PDF_LOGO_PATH, { cache: 'force-cache' });
      if (response.ok) {
        const blob = await response.blob();
        logo = await blobToDataUrl(blob);
      }
    } catch {
      // ignore logo failure and continue exporting pdf without image
    }
  }
  return { font: 'Roboto', logo };
};

const downloadPdfFile = (docDefinition, filename) =>
  new Promise((resolve, reject) => {
    try {
      if (!pdfMakeLib?.createPdf) {
        reject(new Error('pdfMake not initialized'));
        return;
      }
      if (!pdfMakeLib.vfs && resolvedVfs) {
        if (pdfMakeLib.addVirtualFileSystem) {
          pdfMakeLib.addVirtualFileSystem(resolvedVfs);
        } else {
          pdfMakeLib.vfs = { ...(pdfMakeLib.vfs || {}), ...resolvedVfs };
        }
      }
      applyDefaultPdfFonts();
      const instance = pdfMakeLib.createPdf(docDefinition);
      if (!instance) {
        reject(new Error('pdfMake returned no instance'));
        return;
      }
      if (instance.download) {
        try {
          instance.download(filename);
          resolve();
          return;
        } catch (error) {
          if (!instance.getBlob) {
            reject(error);
            return;
          }
        }
      }
      if (instance.getBlob) {
        instance.getBlob((blob) => {
          const url = URL.createObjectURL(blob);
          const link = document.createElement('a');
          link.href = url;
          link.download = filename;
          document.body.appendChild(link);
          link.click();
          if (typeof link.download === 'undefined') {
            window.open(url, '_blank', 'noopener,noreferrer');
          }
          link.remove();
          window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          resolve();
        });
      } else {
        reject(new Error('pdfMake instance missing download methods'));
      }
    } catch (error) {
      reject(error);
    }
  });

const SOMALI_COLLATOR =
  typeof Intl !== 'undefined' && Intl.Collator
    ? new Intl.Collator('so', { sensitivity: 'base' })
    : null;
const compareSomali = (left, right) => {
  const a = String(left ?? '').normalize('NFC');
  const b = String(right ?? '').normalize('NFC');
  if (SOMALI_COLLATOR) return SOMALI_COLLATOR.compare(a, b);
  return a.localeCompare(b, 'so', { sensitivity: 'base' });
};
const capitalizeName = (value) =>
  String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/(^|[\s./'-])([a-z])/g, (_, prefix, letter) => `${prefix}${letter.toUpperCase()}`)
    .replace(/\s+/g, ' ')
    .trim();
const getStudentNameField = (student) =>
  String(student?.student_name ?? student?.magaca ?? student?.name ?? '').trim();
const stripAttendanceNarrative = (value) =>
  String(value ?? '')
    .replace(/\s*[—-]\s*(?:maqn|maqan|absen|critical|red alert|u baahan).*/i, '')
    .trim();
const normalizeReportStudentName = (value) => {
  const stripped = stripAttendanceNarrative(value);
  if (!stripped) return '';
  return capitalizeName(stripped);
};
const NUMERIC_IDENTIFIER_REGEX = /^\d+$/;
const CLASS_LABEL_PREFIX_REGEX = /^\s*(?:fasalka|fasal|class|classroom|fasa|الفصل|الصف|فصل)\s*[:-]?\s*/i;
const isNumericIdentifier = (value) => NUMERIC_IDENTIFIER_REGEX.test(String(value ?? '').trim());
const getReportStudentDisplayName = (value) => {
  const cleaned = normalizeReportStudentName(value);
  if (!cleaned || isNumericIdentifier(cleaned)) return 'Unknown Student';
  return cleaned;
};
const normalizeReportSession = (value) => {
  const cleaned = String(value ?? '').trim().toLowerCase();
  if (!cleaned) return '';
  if (cleaned.includes('hore')) return 'Galin Hore';
  if (cleaned.includes('danbe')) return 'Galin Danbe';
  return '';
};
const REPORT_SESSION_ORDER = ['Galin Hore', 'Galin Danbe'];
const WEEKLY_SESSION_TABLE_TITLES = {
  'Galin Hore': 'Ardaydii ugu maqnaanshiyaha badnayd usbuuca — Galinka Hore',
  'Galin Danbe': 'Ardaydii ugu maqnaanshiyaha badnayd usbuuca — Galinka Danbe',
};
const MONTHLY_SESSION_TABLE_TITLES = {
  'Galin Hore': 'Ardaydii ugu maqnaanshiyaha badnayd bisha — Galinka Hore',
  'Galin Danbe': 'Ardaydii ugu maqnaanshiyaha badnayd bisha — Galinka Danbe',
};
const DAILY_SESSION_TABLE_TITLES = {
  'Galin Hore': 'Ardaydii maqnayd maalinta — Galinka Hore',
  'Galin Danbe': 'Ardaydii maqnayd maalinta — Galinka Danbe',
};
const stripClassLabelPrefix = (value) => {
  let next = String(value ?? '').trim();
  while (next && CLASS_LABEL_PREFIX_REGEX.test(next)) {
    next = next.replace(CLASS_LABEL_PREFIX_REGEX, '').trim();
  }
  return next;
};
const buildStudentNameLookup = (students = []) => {
  const lookup = new Map();
  students.forEach((student) => {
    const studentName = normalizeReportStudentName(getStudentNameField(student));
    if (!studentName || isNumericIdentifier(studentName)) return;

    const identityKeys = [student?.id, student?.studentId, student?.globalId, student?.uid]
      .map((value) => String(value ?? '').trim())
      .filter(Boolean);

    identityKeys.forEach((key) => {
      if (!lookup.has(key)) {
        lookup.set(key, studentName);
      }
    });
  });
  return lookup;
};
const resolveStudentNameFromLookup = ({ studentId, classLookup, globalLookup }) => {
  const normalizedStudentId = String(studentId ?? '').trim();
  if (!normalizedStudentId) return 'Unknown Student';

  const candidates = [
    classLookup?.get(normalizedStudentId),
    globalLookup?.get(normalizedStudentId),
    normalizeReportStudentName(normalizedStudentId),
  ];

  for (const candidate of candidates) {
    const cleaned = normalizeReportStudentName(candidate);
    if (!cleaned || isNumericIdentifier(cleaned)) continue;
    return cleaned;
  }

  return 'Unknown Student';
};
const normalizeSearchTerm = (value) =>
  String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
const extractNameParts = (value) =>
  capitalizeName(value)
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
const extractFirstName = (value) => {
  const trimmed = String(value ?? '').trim();
  if (!trimmed) return '';
  return trimmed.split(/\s+/)[0];
};
const nameStartsWithParts = (name, term) => {
  const normalizedTerm = normalizeSearchTerm(term);
  if (!normalizedTerm) return true;

  const termParts = normalizedTerm.split(' ').filter(Boolean).slice(0, 3);
  if (!termParts.length) return true;

  const studentParts = extractNameParts(name);
  return termParts.every((termPart, index) => {
    const studentPart = studentParts[index] || '';
    return studentPart.startsWith(termPart);
  });
};
const renderStudentName = (name, term) => {
  const display = capitalizeName(name);
  if (!term) return display;
  const [firstTerm = ''] = normalizeSearchTerm(term).split(' ').filter(Boolean);
  if (!firstTerm) return display;
  const firstName = extractFirstName(display);
  if (!firstName) return display;
  const lowerFirst = firstName.toLowerCase();
  if (!lowerFirst.startsWith(firstTerm)) return display;
  const prefix = firstName.slice(0, firstTerm.length);
  const remainder = firstName.slice(firstTerm.length);
  const rest = display.slice(firstName.length);
  return (
    <>
      <span className="bg-[#d4af37]/30 rounded px-0.5">{prefix}</span>
      {remainder}
      {rest}
    </>
  );
};
const formatShiftLabel = (value) => {
  const cleaned = String(value ?? '').toLowerCase();
  if (!cleaned) return '-';
  if (cleaned.includes('hore')) return 'Hore';
  if (cleaned.includes('danbe')) return 'Danbe';
  return value;
};
const compareClassLabels = (left, right) => {
  const a = String(left ?? '').normalize('NFC');
  const b = String(right ?? '').normalize('NFC');
  const byArabic = a.localeCompare(b, 'ar', { sensitivity: 'base' });
  if (byArabic !== 0) return byArabic;
  return compareSomali(a, b);
};
const normalizeStudentIdentity = (value) =>
  String(value ?? '')
    .normalize('NFC')
    .toLowerCase()
    .replace(/\bc\s*\/\s*/g, 'cabdi ')
    .replace(/\bsh\s*\./g, 'shiikh ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\s/g, '');
const REGISTRATION_ID_MIN = Date.UTC(2000, 0, 1);
const REGISTRATION_ID_MAX = Date.UTC(2100, 0, 1);
const MS_PER_DAY = 24 * 60 * 60 * 1000;
const SCHOOL_WEEK_START_DAY = 6; // Saturday
const SCHOOL_HOLIDAY_DAYS = new Set([4, 5]); // Thursday + Friday
const SCHOOL_WEEK_WORKING_DAYS = 5;
const ACADEMIC_MONTH_WEEKS = 4;
const WEEKLY_ALERT_ABSENCE_THRESHOLD = 3;
const MONTHLY_CRITICAL_ABSENCE_THRESHOLD = 7;

const toDateOrNull = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

const getStartOfDay = (value = new Date()) => {
  const date = toDateOrNull(value);
  if (!date) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
};

const getStartOfWeek = (value = new Date()) => {
  const dayStart = getStartOfDay(value);
  if (!dayStart) return null;
  const dayIndex = (dayStart.getDay() + 6) % 7; // Monday = 0
  dayStart.setDate(dayStart.getDate() - dayIndex);
  return dayStart;
};

const shiftDays = (value, days) => {
  const date = toDateOrNull(value);
  if (!date) return null;
  return new Date(date.getTime() + days * MS_PER_DAY);
};

const getStudentRegistrationDate = (student) => {
  const candidates = [student?.createdAt, student?.registeredAt, student?.timestamp];
  for (const candidate of candidates) {
    const parsed = toDateOrNull(candidate);
    if (parsed) return parsed;
  }

  const numericId =
    typeof student?.id === 'number'
      ? student.id
      : Number(String(student?.id ?? '').trim());

  if (!Number.isFinite(numericId)) return null;
  if (numericId < REGISTRATION_ID_MIN || numericId > REGISTRATION_ID_MAX) return null;

  return toDateOrNull(numericId);
};

const getStudentIdentityKey = (student, classId = '') => {
  const normalizedClassId = String(classId || '').trim();
  const globalId = String(student?.studentId || student?.globalId || student?.uid || '').trim();
  if (globalId) return `global:${globalId}`;

  const recordId = String(student?.id ?? '').trim();
  if (recordId) return `record:${normalizedClassId}:${recordId}`;

  const nameKey = normalizeStudentIdentity(student?.magaca);
  if (nameKey) return `name:${normalizedClassId}:${nameKey}`;
  return '';
};
const getStudentRecordKeys = (student) =>
  [student?.id, student?.studentId, student?.globalId, student?.uid]
    .map((value) => String(value ?? '').trim())
    .filter(Boolean);

const isWithinRange = (value, start, endExclusive) => {
  if (!value || !start || !endExclusive) return false;
  return value >= start && value < endExclusive;
};
const toIsoLocalDateKey = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
const parseRecordDateKey = (value) => {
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
const parseDateKeyToDayStart = (value) => {
  const dateKey = parseRecordDateKey(value);
  if (!dateKey) return null;
  return toDateOrNull(`${dateKey}T00:00:00`);
};
const isAcademicSchoolDay = (value) => {
  const date = toDateOrNull(value);
  if (!date) return false;
  return !SCHOOL_HOLIDAY_DAYS.has(date.getDay());
};
const sortClassesAlphabetically = (classes) =>
  [...classes].sort((a, b) =>
    compareClassLabels(a?.magacaCarabiga || a?.id, b?.magacaCarabiga || b?.id)
  );

const AdminDashboard = ({ user, onLogout, xogta = [] }) => {
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const pdfAssetsRef = useRef({ ready: false, font: 'Roboto', logo: null });
  const initialClassesRef = useRef(getCachedClasses({ seedClasses: xogta }));
  const applyingRemoteClassesRef = useRef(false);
  const studentSearchInputRef = useRef(null);
  const [pdfAssetsLoading, setPdfAssetsLoading] = useState(false);
  const [allClasses, setAllClasses] = useState(() => initialClassesRef.current);
  const [showModal, setShowModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState(null);
  const [showTeacherModal, setShowTeacherModal] = useState(false);
  const [editingTeacher, setEditingTeacher] = useState(null);
  const [teacherSearch, setTeacherSearch] = useState('');
  const [studentSearch, setStudentSearch] = useState('');
  const [teacherDeleteTarget, setTeacherDeleteTarget] = useState(null);
  const [studentDeleteTarget, setStudentDeleteTarget] = useState(null);
  const [teacherForm, setTeacherForm] = useState({
    magaca: '',
    phone: '',
    classArabic: '',
    shift: 'Galin Hore',
  });
  const [openStudentActions, setOpenStudentActions] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [transferNotice, setTransferNotice] = useState(null);
  const [showBackToTop, setShowBackToTop] = useState(false);
  const [showScrollToBottom, setShowScrollToBottom] = useState(false);
  const [showDashboardTopNav, setShowDashboardTopNav] = useState(false);
  const [isPdfGenerating, setIsPdfGenerating] = useState(false);
  const [isPrintModeActive, setIsPrintModeActive] = useState(false);
  const [attendanceRecords, setAttendanceRecords] = useState([]);
  const [dataReady, setDataReady] = useState(false);
  const [selectedDate, setSelectedDate] = useState(() => {
    const now = new Date();
    const tzOffset = now.getTimezoneOffset() * 60000;
    return new Date(now.getTime() - tzOffset).toISOString().slice(0, 10);
  });
  const [selectedRosterClassId, setSelectedRosterClassId] = useState(
    () => initialClassesRef.current[0]?.id || ''
  );
  const [reportPreviewType, setReportPreviewType] = useState('');

  // Form State
  const [formData, setFormData] = useState({
    magaca: '',
    fasalkaId: initialClassesRef.current[0]?.id || '',
  });
  const [studentAction, setStudentAction] = useState('create');

  const [teachers, setTeachers] = useState(() =>
    buildTeachersFromClasses(initialClassesRef.current)
  );
  const adminTabs = useMemo(
    () => [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'teachers', label: 'Teachers', icon: Users },
      { id: 'students', label: 'Students', icon: Users },
      { id: 'reports', label: 'Reports', icon: FileText },
    ],
    []
  );
  const activeTabMeta = useMemo(
    () => adminTabs.find((tab) => tab.id === activeTab) || adminTabs[0],
    [adminTabs, activeTab]
  );

  // Helpers
  const parseInputDate = (value) => new Date(`${value}T00:00:00`);

  const refreshAttendance = async () => {
    const next = await getAttendanceRecords();
    setAttendanceRecords(next);
  };

  useEffect(() => {
    let cancelled = false;

    const loadData = async () => {
      const [teacherList, attendance] = await Promise.all([
        getTeachers({ seedClasses: xogta }),
        getAttendanceRecords(),
      ]);

      if (cancelled) return;

      setTeachers(teacherList);
      setAttendanceRecords(attendance);
      setDataReady(true);
    };

    loadData();

    return () => {
      cancelled = true;
    };
  }, [xogta]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;

    const handleBeforePrint = () => setIsPrintModeActive(true);
    const handleAfterPrint = () => setIsPrintModeActive(false);

    window.addEventListener('beforeprint', handleBeforePrint);
    window.addEventListener('afterprint', handleAfterPrint);

    const mediaQuery =
      typeof window.matchMedia === 'function' ? window.matchMedia('print') : null;
    const handleMediaChange = (event) => {
      setIsPrintModeActive(Boolean(event.matches));
    };

    if (mediaQuery?.addEventListener) {
      mediaQuery.addEventListener('change', handleMediaChange);
    } else if (mediaQuery?.addListener) {
      mediaQuery.addListener(handleMediaChange);
    }

    return () => {
      window.removeEventListener('beforeprint', handleBeforePrint);
      window.removeEventListener('afterprint', handleAfterPrint);
      if (mediaQuery?.removeEventListener) {
        mediaQuery.removeEventListener('change', handleMediaChange);
      } else if (mediaQuery?.removeListener) {
        mediaQuery.removeListener(handleMediaChange);
      }
    };
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeClasses(
      (nextClasses) => {
        applyingRemoteClassesRef.current = true;
        setAllClasses(nextClasses);
      },
      { seedClasses: xogta }
    );

    return () => {
      unsubscribe();
    };
  }, [xogta]);

  useEffect(() => {
    const unsubscribe = subscribeAttendanceRecords((records) => {
      setAttendanceRecords(records);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!openStudentActions) return;
    const handleClickOutside = (event) => {
      const target = event.target;
      if (target.closest('[data-student-actions="container"]')) return;
      setOpenStudentActions(null);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('touchstart', handleClickOutside);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('touchstart', handleClickOutside);
    };
  }, [openStudentActions]);

  useEffect(() => {
    if (!transferNotice) return;
    const timeoutId = window.setTimeout(() => {
      setTransferNotice(null);
    }, 8000);

    return () => {
      window.clearTimeout(timeoutId);
    };
  }, [transferNotice]);

  useEffect(() => {
    const SHOW_BACK_TO_TOP_AT = 500;
    const SHOW_SCROLL_TO_BOTTOM_AT = 200;
    const SHOW_DASHBOARD_TOP_NAV_AT = 180;
    const handleScroll = () => {
      const scrollY = window.scrollY || 0;
      const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
      const distanceToBottom = Math.max(0, maxScroll - scrollY);
      setShowBackToTop(scrollY >= SHOW_BACK_TO_TOP_AT);
      setShowScrollToBottom(distanceToBottom >= SHOW_SCROLL_TO_BOTTOM_AT);
      setShowDashboardTopNav(maxScroll > 0 && distanceToBottom <= SHOW_DASHBOARD_TOP_NAV_AT);
    };
    handleScroll();
    window.addEventListener('scroll', handleScroll);
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const preloadPdfAssets = async () => {
      setPdfAssetsLoading(true);
      try {
        const assets = await loadPdfAssets();
        if (!cancelled) {
          pdfAssetsRef.current = { ...assets, ready: true };
        }
      } catch {
        // ignore
      } finally {
        if (!cancelled) setPdfAssetsLoading(false);
      }
    };
    preloadPdfAssets();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!dataReady) return;
    void saveTeachers(teachers);
  }, [teachers, dataReady]);

  useEffect(() => {
    if (!dataReady) return;
    if (applyingRemoteClassesRef.current) {
      applyingRemoteClassesRef.current = false;
      return;
    }
    void saveClasses(allClasses);
  }, [allClasses, dataReady]);

  useEffect(() => {
    if (!dataReady || user.role !== 'admin') return;
    void syncPublicUsernamesFromUsers();
  }, [dataReady, user.role]);

  useEffect(() => {
    if (!allClasses.length) return;
    setFormData((prev) =>
      prev.fasalkaId ? prev : { ...prev, fasalkaId: allClasses[0].id }
    );
  }, [allClasses]);

  useEffect(() => {
    if (!allClasses.length) return;
    const exists = allClasses.some((c) => c.id === selectedRosterClassId);
    if (!exists) {
      setSelectedRosterClassId(allClasses[0].id);
    }
  }, [allClasses, selectedRosterClassId]);

  useEffect(() => {
    setMobileNavOpen(false);
  }, [activeTab]);

  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    const previousOverflow = document.body.style.overflow;
    if (mobileNavOpen) {
      document.body.style.overflow = 'hidden';
    }

    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [mobileNavOpen]);

  useEffect(() => {
    if (!reportPreviewType || typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    const handleEscape = (event) => {
      if (event.key === 'Escape') {
        setReportPreviewType('');
      }
    };

    document.body.classList.add('report-preview-open');
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', handleEscape);

    return () => {
      document.body.classList.remove('report-preview-open');
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleEscape);
    };
  }, [reportPreviewType]);

  const selectedDateKey = useMemo(() => {
    if (!selectedDate) return toIsoLocalDateKey(new Date());
    return selectedDate;
  }, [selectedDate]);

  const recordsForSelectedDate = useMemo(() => {
    const selectedDay = parseDateKeyToDayStart(selectedDateKey);
    if (!selectedDay || !isAcademicSchoolDay(selectedDay)) return [];

    return attendanceRecords.filter((r) => {
      const recordDate =
        parseRecordDateKey(r.dateKey) ||
        parseRecordDateKey(r.date) ||
        toIsoLocalDateKey(r.timestamp);
      const recordDay = parseDateKeyToDayStart(recordDate);
      if (!recordDay || !isAcademicSchoolDay(recordDay)) return false;
      return recordDate === selectedDateKey;
    });
  }, [attendanceRecords, selectedDateKey]);

  const latestRecordByClass = useMemo(() => {
    const map = new Map();
    recordsForSelectedDate.forEach((r) => {
      const existing = map.get(r.classId);
      if (!existing || new Date(r.timestamp) > new Date(existing.timestamp)) {
        map.set(r.classId, r);
      }
    });
    return map;
  }, [recordsForSelectedDate]);
  const sortedClasses = useMemo(() => sortClassesAlphabetically(allClasses), [allClasses]);

  const classesAttended = useMemo(
    () => sortedClasses.filter((c) => latestRecordByClass.has(c.id)),
    [sortedClasses, latestRecordByClass]
  );
  const classesNotAttended = useMemo(
    () => sortedClasses.filter((c) => !latestRecordByClass.has(c.id)),
    [sortedClasses, latestRecordByClass]
  );

  const todayCounts = useMemo(() => {
    const classLookup = new Map(
      sortedClasses.map((classInfo) => [String(classInfo?.id || '').trim(), classInfo])
    );
    const statusByStudent = new Map();

    latestRecordByClass.forEach((record) => {
      const classId = String(record?.classId || '').trim();
      const classInfo = classLookup.get(classId);
      if (!classInfo) return;

      const roster = Array.isArray(classInfo.ardayda) ? classInfo.ardayda : [];
      const rosterById = new Map();
      roster.forEach((student) => {
        const keys = getStudentRecordKeys(student);
        keys.forEach((key) => {
          if (!rosterById.has(key)) {
            rosterById.set(key, student);
          }
        });
      });
      const details = record?.details && typeof record.details === 'object' ? record.details : {};
      const recordTs = toDateOrNull(record?.timestamp)?.getTime() || 0;

      Object.entries(details).forEach(([studentId, status]) => {
        if (status !== 'present' && status !== 'absent') return;
        const normalizedStudentId = String(studentId || '').trim();
        const student = rosterById.get(normalizedStudentId);
        const identityKey =
          (student && getStudentIdentityKey(student, classId)) ||
          `${classId}__${normalizedStudentId}`;
        if (!identityKey) return;

        const existing = statusByStudent.get(identityKey);
        const shouldReplace =
          !existing ||
          recordTs > existing.timestamp ||
          (recordTs === existing.timestamp &&
            status === 'present' &&
            existing.status !== 'present');

        if (shouldReplace) {
          statusByStudent.set(identityKey, { status, timestamp: recordTs });
        }
      });
    });

    if (statusByStudent.size === 0) {
      let present = 0;
      let absent = 0;
      latestRecordByClass.forEach((record) => {
        present += record?.stats?.present || 0;
        absent += record?.stats?.absent || 0;
      });
      return { present, absent };
    }

    let present = 0;
    let absent = 0;
    statusByStudent.forEach((entry) => {
      if (entry.status === 'present') present += 1;
      if (entry.status === 'absent') absent += 1;
    });

    return { present, absent };
  }, [latestRecordByClass, sortedClasses]);

  const absentByClass = useMemo(() => {
    return sortedClasses.map((c) => {
      const record = latestRecordByClass.get(c.id);
      if (!record) {
        return { classInfo: c, record: null, absentees: [] };
      }
      const details = record.details || {};
      const roster = Array.isArray(c.ardayda) ? c.ardayda : [];
      const absentees = roster
        .filter((student) =>
          getStudentRecordKeys(student).some((key) => details[key] === 'absent')
        )
        .sort((a, b) => compareSomali(capitalizeName(a.magaca), capitalizeName(b.magaca)));
      return { classInfo: c, record, absentees };
    });
  }, [sortedClasses, latestRecordByClass]);

  const classesByTeacher = useMemo(() => {
    const map = new Map();
    allClasses.forEach((c) => {
      const list = map.get(c.macallinka) || [];
      list.push(c);
      map.set(c.macallinka, list);
    });
    return map;
  }, [allClasses]);

  const classById = useMemo(() => {
    const map = new Map();
    allClasses.forEach((c) => map.set(c.id, c));
    return map;
  }, [allClasses]);

  const filteredTeachers = useMemo(() => {
    const q = teacherSearch.trim().toLowerCase();
    return teachers.filter((t) => !q || t.magaca.toLowerCase().includes(q));
  }, [teachers, teacherSearch]);

  const morningClasses = useMemo(
    () => sortedClasses.filter((c) => c.galin === 'Galin Hore'),
    [sortedClasses]
  );
  const afternoonClasses = useMemo(
    () => sortedClasses.filter((c) => c.galin === 'Galin Danbe'),
    [sortedClasses]
  );

  const teacherStats = useMemo(() => {
    let galinHore = 0;
    let galinDanbe = 0;

    teachers.forEach((teacher) => {
      const primaryClass = teacher.classId ? classById.get(teacher.classId) : null;
      const assignedClasses = primaryClass ? [primaryClass] : classesByTeacher.get(teacher.magaca) || [];
      if (!assignedClasses.length) return;

      const hasGalinHore = assignedClasses.some((classInfo) =>
        String(classInfo?.galin || '').toLowerCase().includes('hore')
      );
      const hasGalinDanbe = assignedClasses.some((classInfo) =>
        String(classInfo?.galin || '').toLowerCase().includes('danbe')
      );

      if (hasGalinHore) galinHore += 1;
      if (hasGalinDanbe) galinDanbe += 1;
    });

    return {
      total: teachers.length,
      galinHore,
      galinDanbe,
    };
  }, [teachers, classById, classesByTeacher]);

  const studentActionKey = (classId, studentId) => `${classId}:${studentId}`;
  const showToast = (message) => {
    const id = Date.now();
    setToasts((prev) => [...prev, { id, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 6000);
  };
  const closeTransferNotice = () => {
    setTransferNotice(null);
  };
  const showTransferNotice = ({ studentName, className }) => {
    const safeStudentName = capitalizeName(studentName || 'Ardayga');
    const safeClassName = String(className || '').trim() || 'Fasalka cusub';
    const message = `Ardayga ${safeStudentName} waa la wareejiyay waxaana loo badalay ${safeClassName}.`;
    setTransferNotice({
      id: Date.now(),
      message,
    });
  };
  const notifyPdfError = () => {
    showToast('PDF-ga ma soo degin. Fadlan isku day mar kale.');
  };
  const studentSearchTerm = normalizeSearchTerm(studentSearch);
  const hasStudentSearch = studentSearchTerm.length > 0;
  const isStudentSearchMode = activeTab === 'students' && hasStudentSearch;
  const sortStudentsByName = (students) =>
    [...students].sort((a, b) => compareSomali(capitalizeName(a.magaca), capitalizeName(b.magaca)));
  const clearStudentSearch = () => {
    setStudentSearch('');
    window.requestAnimationFrame(() => {
      studentSearchInputRef.current?.focus();
    });
  };
  const getVisibleStudents = (students) => {
    const sorted = sortStudentsByName(students);
    if (!hasStudentSearch) return sorted;
    return sorted.filter((s) => nameStartsWithParts(s.magaca, studentSearchTerm));
  };
  const uniqueStudentRegistry = useMemo(() => {
    const registry = new Map();

    sortedClasses.forEach((classInfo) => {
      const classId = String(classInfo?.id || '').trim();
      const roster = Array.isArray(classInfo?.ardayda) ? classInfo.ardayda : [];

      roster.forEach((student) => {
        const key = getStudentIdentityKey(student, classId);
        if (!key) return;

        const registeredAt = getStudentRegistrationDate(student);
        const existing = registry.get(key);

        if (!existing) {
          registry.set(key, {
            key,
            student,
            classInfo,
            registeredAt,
            sources: [{ classInfo, student }],
          });
          return;
        }

        existing.sources.push({ classInfo, student });

        if (!existing.registeredAt && registeredAt) {
          existing.registeredAt = registeredAt;
        } else if (existing.registeredAt && registeredAt) {
          if (registeredAt.getTime() < existing.registeredAt.getTime()) {
            existing.registeredAt = registeredAt;
          }
        }

        const existingShift = String(existing.classInfo?.galin || '').toLowerCase();
        const currentShift = String(classInfo?.galin || '').toLowerCase();
        const preferCurrent =
          !existing.classInfo ||
          (existingShift.includes('danbe') && currentShift.includes('hore'));

        if (preferCurrent) {
          existing.classInfo = classInfo;
          existing.student = student;
        }
      });
    });

    return Array.from(registry.values());
  }, [sortedClasses]);
  const totalStudentCount = uniqueStudentRegistry.length;
  const globalStudentResults = useMemo(() => {
    if (!hasStudentSearch) return [];
    return uniqueStudentRegistry
      .filter((entry) => nameStartsWithParts(entry.student.magaca, studentSearchTerm))
      .map((entry) => ({
        key: entry.key,
        student: entry.student,
        classInfo: entry.classInfo,
      }))
      .sort((a, b) => {
      const nameCompare = compareSomali(
        capitalizeName(a.student.magaca),
        capitalizeName(b.student.magaca)
      );
      if (nameCompare !== 0) return nameCompare;
      const classCompare = compareClassLabels(
        a.classInfo.magacaCarabiga,
        b.classInfo.magacaCarabiga
      );
      if (classCompare !== 0) return classCompare;
      return compareSomali(a.classInfo.galin, b.classInfo.galin);
    });
  }, [hasStudentSearch, studentSearchTerm, uniqueStudentRegistry]);
  const ARABIC_CHARS = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/g;
  const stripArabic = (value) => String(value ?? '').replace(ARABIC_CHARS, '');
  const humanizeId = useCallback(
    (value) =>
      String(value ?? '')
        .replace(/[_-]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .replace(/\b\w/g, (char) => char.toUpperCase()),
    []
  );
  const resolveClassDisplayName = useCallback(
    (classInfo, classId = '', fallback = '') => {
      const candidates = [
        stripClassLabelPrefix(classInfo?.className),
        stripClassLabelPrefix(classInfo?.magacaCarabiga),
        stripClassLabelPrefix(classInfo?.name),
        stripClassLabelPrefix(fallback),
        stripClassLabelPrefix(humanizeId(classId)),
      ];

      return candidates.find(Boolean) || 'Unknown Class';
    },
    [humanizeId]
  );
  const pdfTableLayout = {
    hLineWidth: () => 0.5,
    vLineWidth: () => 0.5,
    hLineColor: () => '#e5e7eb',
    vLineColor: () => '#e5e7eb',
    paddingLeft: () => 6,
    paddingRight: () => 6,
    paddingTop: () => 6,
    paddingBottom: () => 6,
    fillColor: (rowIndex) => {
      if (rowIndex === 0) return '#1f2937';
      return rowIndex % 2 === 0 ? '#f3f4f6' : null;
    },
  };
  const sanitizePdfText = (value, stats) => {
    const raw = value === null || value === undefined ? '' : String(value).normalize('NFC');
    const withoutArabic = stripArabic(raw);
    const cleaned = withoutArabic
      .replace(/[^A-Za-z0-9\s\-.,'’"()/:%+_]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (stats) {
      stats.total += 1;
      if (cleaned !== raw) stats.modified += 1;
    }
    return cleaned;
  };
  const registrationTrend = useMemo(() => {
    const weekStart = getStartOfWeek(new Date());
    const nextWeekStart = shiftDays(weekStart, 7);
    const previousWeekStart = shiftDays(weekStart, -7);

    if (!weekStart || !nextWeekStart || !previousWeekStart) {
      return { current: 0, previous: 0, delta: 0 };
    }

    const current = new Set();
    const previous = new Set();

    uniqueStudentRegistry.forEach((entry) => {
      const registeredAt = entry.registeredAt;
      if (!registeredAt) return;

      if (isWithinRange(registeredAt, weekStart, nextWeekStart)) {
        current.add(entry.key);
        return;
      }

      if (isWithinRange(registeredAt, previousWeekStart, weekStart)) {
        previous.add(entry.key);
      }
    });

    return {
      current: current.size,
      previous: previous.size,
      delta: current.size - previous.size,
    };
  }, [uniqueStudentRegistry]);

  // 1. DASHBOARD CALCULATIONS (Xogta dhammaan fasallada)
  const stats = useMemo(() => {
    return {
      totalStudents: totalStudentCount,
      totalClasses: allClasses.length,
      activeTeachers: teachers.filter((teacher) => String(teacher?.status || 'Active') !== 'Inactive').length,
      classesAttended: classesAttended.length,
      classesRemaining: classesNotAttended.length,
      presentToday: todayCounts.present,
      absentToday: todayCounts.absent,
    };
  }, [
    totalStudentCount,
    allClasses.length,
    teachers,
    classesAttended.length,
    classesNotAttended.length,
    todayCounts.present,
    todayCounts.absent,
  ]);

  const openStudentModal = ({ student = null, classId = null, mode = 'create' } = {}) => {
    const fallbackClassId = classId || allClasses[0]?.id || '';
    setEditingStudent(student ? { ...student, classId: classId || '' } : null);
    setStudentAction(mode);
    setFormData({
      magaca: student?.magaca || '',
      fasalkaId: fallbackClassId,
    });
    setShowModal(true);
  };

  const handleDeleteStudent = (studentId, classId, studentName = '') => {
    if (!studentId || !classId) return;
    setStudentDeleteTarget({
      studentId,
      classId,
      studentName,
    });
  };

  const closeDeleteStudentModal = () => {
    setStudentDeleteTarget(null);
  };

  const confirmDeleteStudent = () => {
    if (!studentDeleteTarget?.studentId || !studentDeleteTarget?.classId) return;
    setAllClasses((prev) =>
      prev.map((c) =>
        c.id === studentDeleteTarget.classId
          ? {
              ...c,
              ardayda: c.ardayda.filter(
                (s) => String(s?.id ?? '') !== String(studentDeleteTarget.studentId ?? '')
              ),
            }
          : c
      )
    );
    closeDeleteStudentModal();
    showToast('Xogta ardayda iyo xaadiriska waa la cusboonaysiiyay');
  };

  // 2. STUDENT MANAGEMENT LOGIC
  const handleSaveStudent = (e) => {
    e.preventDefault();
    const name = capitalizeName(formData.magaca);
    const targetClass = allClasses.find((f) => f.id === formData.fasalkaId);
    if (!targetClass || !name) return;
    
    if (editingStudent) {
      const isTransferEvent = String(editingStudent.classId) !== String(formData.fasalkaId);
      setAllClasses((prev) => {
        const next = prev.map((c) => ({ ...c, ardayda: [...c.ardayda] }));
        const sourceClass = next.find((c) => c.id === editingStudent.classId);
        const destClass = next.find((c) => c.id === formData.fasalkaId);
        if (!sourceClass || !destClass) return prev;

        const sourceStudent = sourceClass.ardayda.find(
          (s) => String(s?.id ?? '') === String(editingStudent?.id ?? '')
        );
        const updatedStudent = {
          ...(sourceStudent || editingStudent || {}),
          id: editingStudent.id,
          magaca: name,
        };
        if (sourceClass.id === destClass.id) {
          sourceClass.ardayda = sourceClass.ardayda.map((s) =>
            String(s?.id ?? '') === String(editingStudent?.id ?? '') ? updatedStudent : s
          );
        } else {
          sourceClass.ardayda = sourceClass.ardayda.filter(
            (s) => String(s?.id ?? '') !== String(editingStudent?.id ?? '')
          );
          destClass.ardayda = [...destClass.ardayda, updatedStudent];
        }
        return next;
      });
      if (!isTransferEvent) {
        showToast('Ardayga magaciisa waa la saxay');
      } else {
        showTransferNotice({
          studentName: name,
          className: targetClass.magacaCarabiga,
        });
      }
    } else {
       // Add Logic
       const newStudent = { id: Date.now(), magaca: name, createdAt: new Date().toISOString() };
       setAllClasses((prev) =>
         prev.map((c) =>
           c.id === targetClass.id ? { ...c, ardayda: [...c.ardayda, newStudent] } : c
         )
       );
       showToast('Xogta ardayda iyo xaadiriska waa la cusboonaysiiyay');
    }
    setEditingStudent(null);
    setFormData({ magaca: '', fasalkaId: allClasses[0]?.id || '' });
    setShowModal(false);
  };

  const handleAddTeacher = (e) => {
    e.preventDefault();
    const teacherName = teacherForm.magaca.trim();
    const classArabic = teacherForm.classArabic.trim();
    if (!teacherName || !classArabic) return;
    const exists = teachers.some((t) => t.magaca.toLowerCase() === teacherName.toLowerCase());
    if (exists) {
      alert('Macallinkan hore ayuu u jiray.');
      return;
    }
    const classExists = allClasses.some(
      (c) => c.magacaCarabiga.trim().toLowerCase() === classArabic.toLowerCase()
    );
    if (classExists) {
      alert('Fasalkan hore ayuu u jiray.');
      return;
    }

    const newClassId = `class_${Date.now()}`;
    const newClass = {
      id: newClassId,
      magacaCarabiga: classArabic,
      macallinka: teacherName,
      galin: teacherForm.shift,
      ardayda: [],
    };
    setAllClasses((prev) => [newClass, ...prev]);

    const newTeacher = {
      id: `t_${Date.now()}`,
      magaca: teacherName,
      phone: teacherForm.phone.trim(),
      status: 'Active',
      classId: newClassId,
    };
    setTeachers((prev) => [newTeacher, ...prev]);
    setTeacherForm({ magaca: '', phone: '', classArabic: '', shift: 'Galin Hore' });
    setShowTeacherModal(false);
  };

  const handleEditTeacher = (teacher) => {
    const linkedClass = teacher.classId
      ? allClasses.find((c) => c.id === teacher.classId)
      : (classesByTeacher.get(teacher.magaca) || [])[0];
    setEditingTeacher(teacher);
    setTeacherForm({
      magaca: teacher.magaca,
      phone: teacher.phone || '',
      classArabic: linkedClass?.magacaCarabiga || '',
      shift: linkedClass?.galin || 'Galin Hore',
    });
    setShowTeacherModal(true);
  };

  const handleUpdateTeacher = (e) => {
    e.preventDefault();
    if (!editingTeacher) return;
    const nextName = teacherForm.magaca.trim();
    if (!nextName) return;
    const nameConflict = teachers.some(
      (t) => t.id !== editingTeacher.id && t.magaca.toLowerCase() === nextName.toLowerCase()
    );
    if (nameConflict) {
      alert('Magacan hore ayuu u jiray.');
      return;
    }

    const previousName = editingTeacher.magaca;
    setTeachers((prev) =>
      prev.map((t) =>
        t.id === editingTeacher.id
          ? { ...t, magaca: nextName, phone: teacherForm.phone.trim(), status: t.status || 'Active' }
          : t
      )
    );
    if (editingTeacher.classId) {
      setAllClasses((prev) =>
        prev.map((c) =>
          c.id === editingTeacher.classId
            ? { ...c, macallinka: nextName, galin: teacherForm.shift }
            : c
        )
      );
    } else {
      setAllClasses((prev) =>
        prev.map((c) =>
          c.macallinka === previousName
            ? { ...c, macallinka: nextName, galin: teacherForm.shift }
            : c
        )
      );
    }

    setEditingTeacher(null);
    setTeacherForm({ magaca: '', phone: '', classArabic: '', shift: 'Galin Hore' });
    setShowTeacherModal(false);
  };

  const handleDeleteTeacher = (id) => {
    setTeachers((prev) => prev.filter((t) => t.id !== id));
  };

  const openDeleteTeacherModal = (teacher) => {
    setTeacherDeleteTarget(teacher);
  };

  const closeDeleteTeacherModal = () => {
    setTeacherDeleteTarget(null);
  };

  const confirmDeleteTeacher = () => {
    if (!teacherDeleteTarget?.id) return;
    handleDeleteTeacher(teacherDeleteTarget.id);
    closeDeleteTeacherModal();
  };

  const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const endOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);
  const startOfSchoolWeek = (d) => {
    const day = d.getDay(); // 0=Sun ... 6=Sat
    const diff = (day - SCHOOL_WEEK_START_DAY + 7) % 7; // back to Saturday
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() - diff);
  };
  const endOfSchoolWeek = (start) =>
    new Date(
      start.getFullYear(),
      start.getMonth(),
      start.getDate() + (SCHOOL_WEEK_WORKING_DAYS - 1),
      23,
      59,
      59,
      999
    ); // Wed (Thu/Fri off)
  const recordDateFromAttendance = (record) => {
    const dateKey =
      parseRecordDateKey(record?.dateKey) ||
      parseRecordDateKey(record?.date) ||
      toIsoLocalDateKey(record?.timestamp);
    return parseDateKeyToDayStart(dateKey);
  };
  const recordTimestampMs = (record) => toDateOrNull(record?.timestamp)?.getTime() || 0;

  const filterRecordsByRange = (start, end, { schoolDaysOnly = false } = {}) => {
    const safeStart = startOfDay(start);
    const safeEnd = endOfDay(end);
    return attendanceRecords.filter((r) => {
      const recordDate = recordDateFromAttendance(r);
      if (!recordDate) return false;
      if (recordDate < safeStart || recordDate > safeEnd) return false;
      if (schoolDaysOnly && !isAcademicSchoolDay(recordDate)) return false;
      return true;
    });
  };

  const selectedDateObj = useMemo(
    () => (selectedDate ? parseInputDate(selectedDate) : new Date()),
    [selectedDate]
  );
  const dailyStart = startOfDay(selectedDateObj);
  const dailyEnd = endOfDay(selectedDateObj);
  const dailyRange = filterRecordsByRange(dailyStart, dailyEnd, { schoolDaysOnly: true });
  const weekStart = startOfSchoolWeek(selectedDateObj);
  const weekEnd = endOfSchoolWeek(weekStart);
  const weekRange = filterRecordsByRange(weekStart, weekEnd, { schoolDaysOnly: true });
  const monthStart = startOfSchoolWeek(shiftDays(weekStart, -((ACADEMIC_MONTH_WEEKS - 1) * 7)));
  const monthEnd = endOfSchoolWeek(weekStart);
  const monthRange = filterRecordsByRange(monthStart, monthEnd, { schoolDaysOnly: true });

  const buildAbsentReport = useCallback((records) => {
    const classesLookup = new Map(
      allClasses.map((classInfo) => [String(classInfo?.id || '').trim(), classInfo])
    );
    const globalStudentNameById = new Map();
    allClasses.forEach((classInfo) => {
      const roster = Array.isArray(classInfo?.ardayda) ? classInfo.ardayda : [];
      const lookup = buildStudentNameLookup(roster);
      lookup.forEach((studentName, lookupKey) => {
        if (!globalStudentNameById.has(lookupKey)) {
          globalStudentNameById.set(lookupKey, studentName);
        }
      });
    });

    const latestRecordByClassDate = new Map();

    records.forEach((record) => {
      const classId = String(record?.classId || '').trim();
      if (!classId) return;
      const recordDate = recordDateFromAttendance(record);
      if (!recordDate || !isAcademicSchoolDay(recordDate)) return;
      const dateKey = toIsoLocalDateKey(recordDate);
      if (!dateKey) return;

      const key = `${classId}:${dateKey}`;
      const existing = latestRecordByClassDate.get(key);
      if (!existing || recordTimestampMs(record) >= recordTimestampMs(existing)) {
        latestRecordByClassDate.set(key, record);
      }
    });

    const counter = new Map();
    latestRecordByClassDate.forEach((record) => {
      const classId = String(record?.classId || '').trim();
      if (!classId) return;

      const classInfo = classesLookup.get(classId);
      const className = resolveClassDisplayName(classInfo, classId);
      const roster = Array.isArray(classInfo?.ardayda) ? classInfo.ardayda : [];
      const rosterById = buildStudentNameLookup(roster);
      const details = record?.details && typeof record.details === 'object' ? record.details : {};

      Object.entries(details).forEach(([studentId, status]) => {
        if (status !== 'absent') return;
        const normalizedStudentId = String(studentId || '').trim();
        if (!normalizedStudentId) return;

        const studentName = resolveStudentNameFromLookup({
          studentId: normalizedStudentId,
          classLookup: rosterById,
          globalLookup: globalStudentNameById,
        });
        const key = `${classId}:${normalizedStudentId}`;
        const prev = counter.get(key) || {
          classId,
          className,
          studentId: normalizedStudentId,
          studentName,
          count: 0,
        };
        if (prev.studentName === 'Unknown Student' && studentName !== 'Unknown Student') {
          prev.studentName = studentName;
        }
        prev.count += 1;
        counter.set(key, prev);
      });
    });

    return Array.from(counter.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return compareSomali(a.studentName, b.studentName);
    });
  }, [allClasses, resolveClassDisplayName]);

  const todayAbsentReport = useMemo(() => buildAbsentReport(dailyRange), [dailyRange, buildAbsentReport]);
  const weekAbsentReport = useMemo(() => buildAbsentReport(weekRange), [weekRange, buildAbsentReport]);
  const monthAbsentReport = useMemo(() => buildAbsentReport(monthRange), [monthRange, buildAbsentReport]);
  const weeklyExceptionReport = useMemo(
    () =>
      weekAbsentReport
        .filter((entry) => entry.count >= WEEKLY_ALERT_ABSENCE_THRESHOLD)
        .map((entry) => ({ ...entry, status: 'Red Alert' })),
    [weekAbsentReport]
  );
  const monthlyExceptionReport = useMemo(
    () =>
      monthAbsentReport
        .filter((entry) => entry.count >= MONTHLY_CRITICAL_ABSENCE_THRESHOLD)
        .map((entry) => ({ ...entry, status: 'Critical Red Alert / U baahan Dabagal' })),
    [monthAbsentReport]
  );
  const buildExceptionBySession = useCallback(
    (entries) => {
      const grouped = new Map(REPORT_SESSION_ORDER.map((session) => [session, []]));

      entries.forEach((entry) => {
        const classId = String(entry?.classId || '').trim();
        const classInfo = classById.get(classId);
        const sessionValue = normalizeReportSession(classInfo?.galin || entry?.galin || '');
        if (!sessionValue || !grouped.has(sessionValue)) return;

        grouped.get(sessionValue).push({
          ...entry,
          className: resolveClassDisplayName(classInfo, classId, entry?.className),
          studentName: getReportStudentDisplayName(entry?.studentName),
        });
      });

      return REPORT_SESSION_ORDER.map((session) => ({
        session,
        entries: [...(grouped.get(session) || [])].sort((left, right) => {
          if (right.count !== left.count) return right.count - left.count;
          const classCompare = compareClassLabels(left.className, right.className);
          if (classCompare !== 0) return classCompare;
          return compareSomali(left.studentName, right.studentName);
        }),
      }));
    },
    [classById, resolveClassDisplayName]
  );
  const weeklyExceptionBySession = useMemo(
    () => buildExceptionBySession(weeklyExceptionReport),
    [buildExceptionBySession, weeklyExceptionReport]
  );
  const monthlyExceptionBySession = useMemo(
    () => buildExceptionBySession(monthlyExceptionReport),
    [buildExceptionBySession, monthlyExceptionReport]
  );
  const dailyReportBySession = useMemo(
    () => buildExceptionBySession(todayAbsentReport),
    [buildExceptionBySession, todayAbsentReport]
  );
  const weeklyExceptionEntriesBySession = useMemo(
    () => new Map(weeklyExceptionBySession.map((section) => [section.session, section.entries])),
    [weeklyExceptionBySession]
  );
  const monthlyExceptionEntriesBySession = useMemo(
    () => new Map(monthlyExceptionBySession.map((section) => [section.session, section.entries])),
    [monthlyExceptionBySession]
  );
  const dailyReportEntriesBySession = useMemo(
    () => new Map(dailyReportBySession.map((section) => [section.session, section.entries])),
    [dailyReportBySession]
  );
  const reportPreviewModel = useMemo(() => {
    if (!reportPreviewType) return null;

    if (reportPreviewType === 'daily') {
      const totalEntries = REPORT_SESSION_ORDER.reduce(
        (sum, sessionValue) => sum + (dailyReportEntriesBySession.get(sessionValue)?.length || 0),
        0
      );
      return {
        id: 'daily',
        title: 'Attendance Report Preview (Maalintaa)',
        dateLabel: selectedDateObj.toLocaleDateString('en-GB'),
        thresholdLabel: 'Maalinle (Threshold ma jiro)',
        thresholdValue: 0,
        totalEntries,
        totalStudents: totalStudentCount,
        sessionTitles: DAILY_SESSION_TABLE_TITLES,
        sessionEntries: dailyReportEntriesBySession,
        pdfPayload: {
          label: 'Maalintaa',
          records: dailyRange,
          reportDate: selectedDateObj,
          reportRange: null,
        },
      };
    }

    if (reportPreviewType === 'weekly') {
      const totalEntries = REPORT_SESSION_ORDER.reduce(
        (sum, sessionValue) => sum + (weeklyExceptionEntriesBySession.get(sessionValue)?.length || 0),
        0
      );
      return {
        id: 'weekly',
        title: 'Attendance Report Preview (Wiigaa)',
        dateLabel: `${weekStart.toLocaleDateString('en-GB')} - ${weekEnd.toLocaleDateString('en-GB')}`,
        thresholdLabel: `Red Alert (>= ${WEEKLY_ALERT_ABSENCE_THRESHOLD} days)`,
        thresholdValue: WEEKLY_ALERT_ABSENCE_THRESHOLD,
        totalEntries,
        totalStudents: totalStudentCount,
        sessionTitles: WEEKLY_SESSION_TABLE_TITLES,
        sessionEntries: weeklyExceptionEntriesBySession,
        pdfPayload: {
          label: 'Wiigaa',
          records: weekRange,
          reportDate: null,
          reportRange: { start: weekStart, end: weekEnd },
        },
      };
    }

    const totalEntries = REPORT_SESSION_ORDER.reduce(
      (sum, sessionValue) => sum + (monthlyExceptionEntriesBySession.get(sessionValue)?.length || 0),
      0
    );
    return {
      id: 'monthly',
      title: 'Attendance Report Preview (Bishaa)',
      dateLabel: `${monthStart.toLocaleDateString('en-GB')} - ${monthEnd.toLocaleDateString('en-GB')}`,
      thresholdLabel: `Critical Red Alert (>= ${MONTHLY_CRITICAL_ABSENCE_THRESHOLD} days)`,
      thresholdValue: MONTHLY_CRITICAL_ABSENCE_THRESHOLD,
      totalEntries,
      totalStudents: totalStudentCount,
      sessionTitles: MONTHLY_SESSION_TABLE_TITLES,
      sessionEntries: monthlyExceptionEntriesBySession,
      pdfPayload: {
        label: 'Bishaa',
        records: monthRange,
        reportDate: null,
        reportRange: { start: monthStart, end: monthEnd },
      },
    };
  }, [
    reportPreviewType,
    dailyRange,
    selectedDateObj,
    totalStudentCount,
    dailyReportEntriesBySession,
    weekStart,
    weekEnd,
    weekRange,
    weeklyExceptionEntriesBySession,
    monthStart,
    monthEnd,
    monthRange,
    monthlyExceptionEntriesBySession,
  ]);
  const isReportPreviewOpen = Boolean(reportPreviewModel);
  const weeklyRedAlerts = useMemo(
    () => weeklyExceptionReport,
    [weeklyExceptionReport]
  );
  const monthlyCriticalAlerts = useMemo(
    () => monthlyExceptionReport,
    [monthlyExceptionReport]
  );
  const reportButtonsDisabled = pdfAssetsLoading || isPdfGenerating;

  const downloadClassRosterPdf = async (classInfo) => {
    setIsPdfGenerating(true);
    try {
      if (!classInfo) return;
      if (!pdfMakeLib?.createPdf) {
        console.error('pdfMake is not initialized.');
        notifyPdfError();
        return;
      }
      const assets = pdfAssetsRef.current.ready ? pdfAssetsRef.current : await loadPdfAssets();
      if (!pdfAssetsRef.current.ready) {
        pdfAssetsRef.current = { ...assets, ready: true };
      }
      const { font, logo } = assets;
      const sanitizeStats = { total: 0, modified: 0 };
      const sanitize = (value, fallback = '') => {
        const cleaned = sanitizePdfText(value, sanitizeStats);
        return cleaned || fallback;
      };
      const makeCell = (value) => ({
        text: sanitize(value),
        alignment: 'left',
      });
      const teacherName = sanitize(classInfo.macallinka, 'Macallin');
      const safeName = teacherName.replace(/\s+/g, '_') || 'fasal';
      const currentDate = new Date().toLocaleDateString('en-GB');

    const tableBody = [
      [
        { text: '#', style: 'tableHeader', alignment: 'center' },
        { text: 'Liiska ardayda', style: 'tableHeader', alignment: 'left' },
      ],
      ...sortStudentsByName(classInfo.ardayda).map((s, i) => [
        { text: i + 1, alignment: 'center' },
        makeCell(capitalizeName(s.magaca)),
      ]),
    ];

    const docDefinition = {
      pageSize: 'A4',
      pageMargins: [40, 18, 40, 40],
      defaultStyle: { font, fontSize: 10 },
      styles: {
        header: { fontSize: 16, bold: true, alignment: 'center' },
        subheader: { fontSize: 10, margin: [0, 4, 0, 0] },
        docTitle: { fontSize: 14, bold: true },
        schoolName: { fontSize: 13, bold: true },
        meta: { fontSize: 10, alignment: 'right' },
        rosterMeta: { fontSize: 10, margin: [0, 4, 0, 0], color: '#052e16', bold: true },
        tableHeader: { color: 'white', bold: true, fontSize: 10 },
      },
      footer: (currentPage, pageCount) => ({
        text: `Page ${currentPage} of ${pageCount}`,
        alignment: 'center',
        fontSize: 9,
        color: '#6b7280',
        margin: [0, 10, 0, 0],
      }),
      content: [
        {
          stack: [
            ...(logo
              ? [{ image: logo, width: 128, alignment: 'center', margin: [0, 0, 0, 2] }]
              : []),
            { text: 'Muscab Binu Cumayr', style: 'schoolName', alignment: 'center' },
          ],
          margin: [0, 0, 0, 6],
        },
        {
          canvas: [
            { type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1.5, lineColor: '#000000' },
          ],
          margin: [0, 0, 0, 10],
        },
        {
          text: [
            { text: 'Galaaska: ' },
            { text: teacherName, 
  background: '#F6E7A1', // Light gold highlight
  color: '#000000',      // Ensures text stays black for readability
  bold: true             // Optional: helps the name stand out more than an underline
},
          ],
          style: 'rosterMeta',
        },
        { text: `Galinka: ${sanitize(classInfo.galin, '')}`, style: 'rosterMeta' },
        { text: `Taariikhda: ${currentDate}`, style: 'rosterMeta' },
        {
          table: {
            headerRows: 1,
            widths: [30, '*'],
            body: tableBody,
          },
          layout: pdfTableLayout,
          margin: [0, 12, 0, 0],
        },
      ],
    };

      await downloadPdfFile(docDefinition, `liiska_${safeName}.pdf`);
      console.info(
        `[PDF Sanitization] ${sanitizeStats.modified}/${sanitizeStats.total} fields sanitized for class roster.`
      );
    } catch (error) {
      console.error('PDF roster export failed', error);
      notifyPdfError();
    } finally {
      setIsPdfGenerating(false);
    }
  };

  const downloadAbsentReportPdf = async (label, records, reportDate, reportRange) => {
    setIsPdfGenerating(true);
    try {
      if (!pdfMakeLib?.createPdf) {
        console.error('pdfMake is not initialized.');
        notifyPdfError();
        return;
      }
      const assets = pdfAssetsRef.current.ready ? pdfAssetsRef.current : await loadPdfAssets();
      if (!pdfAssetsRef.current.ready) {
        pdfAssetsRef.current = { ...assets, ready: true };
      }
      const { font, logo } = assets;
      const sanitizeStats = { total: 0, modified: 0 };
      const sanitize = (value, fallback = '') => {
        const cleaned = sanitizePdfText(value, sanitizeStats);
        return cleaned || fallback;
      };
      const stripPrefixedLabel = (value, prefixes) => {
        const normalized = sanitize(value, '').trim();
        if (!normalized) return '';
        const escapedPrefixes = prefixes
          .map((prefix) => prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
          .join('|');
        if (!escapedPrefixes) return normalized;
        const labelPattern = new RegExp(`^\\s*(?:${escapedPrefixes})\\s*[:\\-]?\\s*`, 'i');
        let cleaned = normalized;
        while (labelPattern.test(cleaned)) {
          cleaned = cleaned.replace(labelPattern, '').trim();
        }
        return cleaned || normalized;
      };
      const normalizeReportShift = (value) => {
        const cleaned = stripPrefixedLabel(value, ['galinka', 'galin']).toLowerCase();
        if (!cleaned) return '-';
        if (cleaned.includes('hore')) return 'Ka hore';
        if (cleaned.includes('danbe')) return 'Ka danbe';
        return cleaned;
      };
      const resolvePdfClassLabel = (classInfo, classId, fallbackClassName = '') => {
        const cleanedClassName = sanitize(
          resolveClassDisplayName(classInfo, classId, fallbackClassName),
          ''
        );
        if (cleanedClassName) return cleanedClassName;

        const idFallback = stripClassLabelPrefix(humanizeId(classId || classInfo?.id || 'Class'));
        return sanitize(idFallback || 'Class', 'Class');
      };
      const makeCell = (value, overrides = {}) => ({
        text: sanitize(value),
        alignment: 'left',
        ...overrides,
      });
      const safeLabel = sanitize(label).replace(/\s+/g, '_') || 'report';
      const dateLabel = reportRange
        ? `${reportRange.start.toLocaleDateString('en-GB')} - ${reportRange.end.toLocaleDateString('en-GB')}`
        : reportDate
          ? reportDate.toLocaleDateString('en-GB')
          : new Date().toLocaleDateString('en-GB');
      const isDailyReport = Boolean(reportDate) && !reportRange;
      const normalizedLabel = String(label || '').toLowerCase();
      const isWeeklyReport = !isDailyReport && normalizedLabel.includes('wiig');
      const isMonthlyReport = !isDailyReport && normalizedLabel.includes('bish');
      const isExceptionReport = isWeeklyReport || isMonthlyReport;
      const exceptionThreshold = isWeeklyReport
        ? WEEKLY_ALERT_ABSENCE_THRESHOLD
        : isMonthlyReport
          ? MONTHLY_CRITICAL_ABSENCE_THRESHOLD
          : 0;
      const emptyExceptionMessage = 'No critical absences for this period';

      if (isDailyReport && reportDate) {
        if (!isAcademicSchoolDay(reportDate)) {
          showToast('Maalmahan waa fasax (Khamiis iyo Jimce).');
          return;
        }
      }

      const baseReport = buildAbsentReport(records).map((entry) => ({
        ...entry,
        studentName: getReportStudentDisplayName(entry.studentName),
      }));
      const report = isExceptionReport
        ? baseReport.filter((entry) => entry.count >= exceptionThreshold)
        : baseReport;

      const groupedByClass = new Map();
      report.forEach((entry) => {
        if (!isDailyReport) return;
        const key = String(entry?.classId || 'unknown').trim() || 'unknown';
        const list = groupedByClass.get(key) || [];
        list.push(entry);
        groupedByClass.set(key, list);
      });

      const dailySections = Array.from(groupedByClass.entries())
        .map(([classId, entries]) => {
          const classInfo = classById.get(classId);
          const classLabel = resolvePdfClassLabel(classInfo, classId, entries[0]?.className);
          const teacherValue = stripPrefixedLabel(classInfo?.macallinka, ['macallin', 'galaaska']) || '-';
          const shiftValue = normalizeReportShift(classInfo?.galin);
          const sortedEntries = [...entries].sort((a, b) => compareSomali(a.studentName, b.studentName));
          const tableBody = [
            [
              { text: '#', style: 'tableHeader', alignment: 'center' },
              { text: 'Magaca Ardayga', style: 'tableHeader', alignment: 'left' },
            ],
            ...sortedEntries.map((r, i) => [
              { text: i + 1, alignment: 'center' },
              makeCell(r.studentName),
            ]),
          ];

          return {
            classId,
            classLabel,
            teacherValue,
            shiftValue,
            count: sortedEntries.length,
            tableBody,
          };
        })
        .sort((a, b) => compareClassLabels(a.classLabel, b.classLabel));

      const exceptionSessionTitles = isWeeklyReport
        ? WEEKLY_SESSION_TABLE_TITLES
        : MONTHLY_SESSION_TABLE_TITLES;
      const exceptionRowsBySession = new Map(REPORT_SESSION_ORDER.map((session) => [session, []]));
      if (isExceptionReport) {
        report.forEach((entry) => {
          const classId = String(entry?.classId || '').trim();
          const classInfo = classById.get(classId);
          const sessionValue = normalizeReportSession(classInfo?.galin || '');
          if (!sessionValue || !exceptionRowsBySession.has(sessionValue)) return;

          exceptionRowsBySession.get(sessionValue).push({
            classId,
            studentId: String(entry?.studentId || '').trim(),
            studentName: getReportStudentDisplayName(entry?.studentName),
            className: resolvePdfClassLabel(classInfo, classId, entry?.className),
            count: entry?.count || 0,
          });
        });
      }

      const exceptionSections = REPORT_SESSION_ORDER.map((sessionValue) => {
        const rowStyle = isMonthlyReport
          ? { color: '#b91c1c', bold: true }
          : { color: '#dc2626', bold: true };
        const rows = [...(exceptionRowsBySession.get(sessionValue) || [])].sort((a, b) => {
          if (b.count !== a.count) return b.count - a.count;
          const classCompare = compareClassLabels(a.className, b.className);
          if (classCompare !== 0) return classCompare;
          return compareSomali(a.studentName, b.studentName);
        });

        const tableBody = [
          [
            { text: '#', style: 'tableHeaderPremium', alignment: 'center' },
            { text: 'Liiska Ardayda', style: 'tableHeaderPremium', alignment: 'left' },
            { text: 'Fasalka', style: 'tableHeaderPremium', alignment: 'left' },
            { text: 'Tirada Maqnaanshiyaha', style: 'tableHeaderPremium', alignment: 'center' },
          ],
          ...(rows.length
            ? rows.map((entry, index) => [
                { text: index + 1, alignment: 'center', ...rowStyle },
                makeCell(entry.studentName, rowStyle),
                makeCell(entry.className, rowStyle),
                { text: entry.count, alignment: 'center', ...rowStyle },
              ])
            : [
                [
                  {
                    text: emptyExceptionMessage,
                    colSpan: 4,
                    alignment: 'center',
                    color: '#64748b',
                    italics: true,
                    margin: [0, 2, 0, 2],
                  },
                  {},
                  {},
                  {},
                ],
              ]),
        ];

        return {
          sessionValue,
          title: exceptionSessionTitles[sessionValue] || sessionValue,
          count: rows.length,
          tableBody,
          tableWidths: [32, '*', '*', 116],
        };
      });

      const dailyAbsentTableLayout = {
        ...pdfTableLayout,
        paddingTop: () => 8,
        paddingBottom: () => 8,
        fillColor: (rowIndex) => {
          if (rowIndex === 0) return '#1f2937';
          return rowIndex % 2 === 0 ? '#f5f5f5' : null;
        },
      };
      const exceptionTableLayout = {
        ...pdfTableLayout,
        hLineWidth: () => 0.75,
        vLineWidth: () => 1,
        fillColor: (rowIndex) => {
          if (rowIndex === 0) return '#052e16';
          return rowIndex % 2 === 0 ? '#f8fafc' : null;
        },
        hLineColor: () => '#d4af37',
        vLineColor: () => '#c5a028',
      };

      const docDefinition = isDailyReport
        ? {
            pageSize: 'A4',
            pageMargins: [40, 18, 40, 40],
            defaultStyle: { font, fontSize: 10, alignment: 'left' },
            styles: {
              schoolName: { fontSize: 13, bold: true },
              metaLine: { fontSize: 11, color: '#000000' },
              tableHeader: { color: 'white', bold: true, fontSize: 10 },
            },
            content: dailySections.length
              ? dailySections.flatMap((section, idx) => [
                  {
                    stack: [
                      ...(logo
                        ? [{ image: logo, width: 128, alignment: 'center', margin: [0, 0, 0, 2] }]
                        : []),
                      { text: 'Muscab Binu Cumayr', style: 'schoolName', alignment: 'center' },
                    ],
                    margin: [0, 0, 0, 6],
                    ...(idx > 0 ? { pageBreak: 'before' } : {}),
                  },
                  {
                    canvas: [
                      { type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1.5, lineColor: '#000000' },
                    ],
                    margin: [0, 0, 0, 10],
                  },
                  {
                    columns: [
                      {
                        width: 330,
                        stack: [
                          { text: [{ text: 'Taariikh: ', bold: true }, { text: dateLabel }], style: 'metaLine' },
                          {
                            text: [{ text: 'Tirada Ardayda Maqnayd Maalintaa: ', bold: true }, { text: String(section.count) }],
                            style: 'metaLine',
                            margin: [0, 8, 0, 0],
                          },
                        ],
                      },
                      {
                        width: 'auto',
                        stack: [
                          {
                            text: [
                              { text: 'Fasalka: ', bold: true },
                              { text: ` ${section.classLabel} `, background: '#F6E7A1', bold: true },
                            ],
                            style: 'metaLine',
                          },
                          {
                            text: [{ text: 'Macallin: ', bold: true }, { text: section.teacherValue }],
                            style: 'metaLine',
                            margin: [0, 8, 0, 0],
                          },
                          {
                            text: [{ text: 'Galinka: ', bold: true }, { text: section.shiftValue }],
                            style: 'metaLine',
                            margin: [0, 8, 0, 0],
                          },
                        ],
                      },
                    ],
                    columnGap: 12,
                    margin: [0, 0, 0, 14],
                  },
                  {
                    table: {
                      headerRows: 1,
                      widths: [28, '*'],
                      body: section.tableBody,
                      dontBreakRows: true,
                    },
                    layout: dailyAbsentTableLayout,
                  },
                ])
              : [
                  {
                    stack: [
                      ...(logo
                        ? [{ image: logo, width: 128, alignment: 'center', margin: [0, 0, 0, 2] }]
                        : []),
                      { text: 'Muscab Binu Cumayr', style: 'schoolName', alignment: 'center' },
                    ],
                    margin: [0, 0, 0, 6],
                  },
                  {
                    canvas: [
                      { type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1.5, lineColor: '#000000' },
                    ],
                    margin: [0, 0, 0, 10],
                  },
                  { text: `Taariikh: ${dateLabel}`, style: 'metaLine' },
                  { text: 'Ma jiro arday maqnayd taariikhdan.', style: 'metaLine', margin: [0, 8, 0, 0] },
                ],
          }
        : {
            pageSize: 'A4',
            pageMargins: [40, 18, 40, 40],
            defaultStyle: { font, fontSize: 9 },
            styles: {
              header: { fontSize: 16, bold: true, alignment: 'center' },
              subheader: { fontSize: 10, margin: [0, 4, 0, 0] },
              sectionTitle: { fontSize: 12, bold: true, alignment: 'left' },
              sectionMeta: { fontSize: 10, alignment: 'left' },
              docTitle: { fontSize: 14, bold: true },
              schoolName: { fontSize: 13, bold: true },
              meta: { fontSize: 10, alignment: 'right' },
              tableHeader: { color: 'white', bold: true, fontSize: 10 },
              tableHeaderPremium: { color: '#f6e7a1', bold: true, fontSize: 10 },
            },
            footer: (currentPage, pageCount) => ({
              text: `Page ${currentPage} of ${pageCount}`,
              alignment: 'center',
              fontSize: 9,
              color: '#6b7280',
              margin: [0, 10, 0, 0],
            }),
            content: [
              {
                stack: [
                  ...(logo
                    ? [{ image: logo, width: 128, alignment: 'center', margin: [0, 0, 0, 2] }]
                    : []),
                  { text: 'Muscab Binu Cumayr', style: 'schoolName', alignment: 'center' },
                ],
                margin: [0, 0, 0, 6],
              },
              {
                canvas: [
                  { type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 1.5, lineColor: '#000000' },
                ],
                margin: [0, 0, 0, 10],
              },
              { text: sanitize(`Taariikh: ${dateLabel}`), style: 'subheader' },
              { text: sanitize(`Tirada Ardayda Maqnayd: ${report.length}`), style: 'subheader' },
              {
                canvas: [
                  { type: 'line', x1: 0, y1: 0, x2: 515, y2: 0, lineWidth: 0.6, lineColor: '#d1d5db' },
                ],
                margin: [0, 8, 0, 10],
              },
              ...exceptionSections.map((section, idx) => ({
                pageBreak: idx > 0 ? 'before' : undefined,
                stack: [
                  {
                    text: sanitize(section.title),
                    style: 'sectionTitle',
                    margin: [0, 0, 0, 2],
                  },
                  {
                    text: sanitize(`Tirada Ardayda Maqnayd: ${section.count}`),
                    style: 'sectionMeta',
                    margin: [0, 0, 0, 6],
                  },
                  {
                    canvas: [
                      {
                        type: 'line',
                        x1: 0,
                        y1: 0,
                        x2: 515,
                        y2: 0,
                        lineWidth: 0.5,
                        lineColor: '#e5e7eb',
                      },
                    ],
                    margin: [0, 0, 0, 8],
                  },
                  {
                    table: {
                      headerRows: 1,
                      widths: section.tableWidths,
                      body: section.tableBody,
                      dontBreakRows: true,
                    },
                    layout: exceptionTableLayout,
                    margin: [0, 0, 0, 0],
                  },
                ],
              })),
            ],
          };

      await downloadPdfFile(docDefinition, `warbixin_maqan_${safeLabel}.pdf`);
      console.info(
        `[PDF Sanitization] ${sanitizeStats.modified}/${sanitizeStats.total} fields sanitized for ${label} report.`
      );
    } catch (error) {
      console.error('PDF absent report export failed', error);
      notifyPdfError();
    } finally {
      setIsPdfGenerating(false);
    }
  };

  return (
    <div className="admin-shell min-h-screen bg-[#f8fafc] flex font-sans text-left text-slate-800 relative" dir="ltr">

      {/* SIDEBAR (Desktop) */}
      <aside className="hidden md:flex w-72 fixed inset-y-0 z-20 flex-col border-r border-[#d4af37]/55 bg-[linear-gradient(180deg,#06361f_0%,#042a18_40%,#031f12_100%)] text-white shadow-[0_28px_60px_-30px_rgba(0,0,0,0.95)]">
        <div className="border-b border-[#d4af37]/18 px-6 pb-5 pt-6">
          <div className="flex items-center gap-3">
            <div className="shrink-0 rounded-2xl border border-white/15 bg-white p-2 shadow-[0_14px_24px_-18px_rgba(0,0,0,0.8)]">
              <img src="/mainLogo.png" alt="Logo" className="h-9 w-auto" />
            </div>
            <div>
              <span className="block text-[1.9rem] font-black uppercase leading-none tracking-[-0.02em]">Muscab</span>
            </div>
          </div>
        </div>

        <nav className="flex-1 px-5 py-5">
          <div className="space-y-2">
            {adminTabs.map((tab) => {
              const isActive = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`group relative w-full overflow-hidden rounded-2xl border px-4 py-3 text-left transition-all duration-200 ${
                    isActive
                      ? 'border-[#d4af37]/70 bg-gradient-to-r from-[#d4af37] via-[#e2c14d] to-[#d4af37] text-[#052e16] shadow-[0_24px_34px_-20px_rgba(212,175,55,0.95)]'
                      : 'border-transparent bg-white/[0.02] text-[#d9e7de]/70 hover:border-[#d4af37]/30 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <span
                      className={`inline-flex h-9 w-9 items-center justify-center rounded-xl border transition-all ${
                        isActive
                          ? 'border-[#052e16]/25 bg-white/30 text-[#052e16]'
                          : 'border-white/10 bg-[#0b3f25] text-[#9cb4a5] group-hover:border-[#d4af37]/45 group-hover:text-[#d4af37]'
                      }`}
                    >
                      <tab.icon size={20} />
                    </span>
                    <span className="text-[1.05rem] font-black tracking-tight">{tab.label}</span>
                  </span>
                  {isActive ? (
                    <span className="absolute right-4 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rounded-full bg-[#052e16]/70" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </nav>

        <div className="border-t border-[#d4af37]/18 px-5 pb-6 pt-5">
          <button
            onClick={onLogout}
            className="group w-full rounded-2xl border border-red-400/20 bg-gradient-to-r from-red-500/10 to-rose-500/5 px-4 py-3.5 text-left transition-all hover:border-red-300/40 hover:from-red-500/18 hover:to-rose-500/12"
          >
            <span className="flex items-center gap-3">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-red-300/25 bg-red-500/12 text-red-300 transition-colors group-hover:text-red-200">
                <LogOut size={18} />
              </span>
              <span className="text-sm font-black tracking-wide text-red-300 transition-colors group-hover:text-red-200">Logout System</span>
            </span>
          </button>
        </div>
      </aside>

      {/* MOBILE TOP SHELL */}
      <header className="fixed top-0 inset-x-0 z-[70] border-b border-[#d4af37]/30 bg-[#052e16]/95 px-4 pb-3 pt-[calc(env(safe-area-inset-top)+10px)] backdrop-blur-md md:hidden">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileNavOpen((prev) => !prev)}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#d4af37]/30 bg-[#0a3e25] text-[#d4af37]"
              aria-label="Open menu"
              aria-controls="mobile-admin-menu"
              aria-expanded={mobileNavOpen}
            >
              {mobileNavOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
            <div className="bg-white p-1.5 rounded-lg shrink-0">
              <img src="/mainLogo.png" alt="Logo" className="h-8 w-auto" />
            </div>
            <div className="min-w-0">
              <p className="truncate text-[11px] font-black uppercase tracking-[0.18em] text-[#d4af37]">
                {activeTabMeta.label}
              </p>
              <p className="truncate text-sm font-black uppercase text-white tracking-tight">Muscab Admin</p>
            </div>
          </div>
          <p className="max-w-[34vw] truncate text-[11px] font-semibold text-[#d4af37]">
            {user.magaca}
          </p>
        </div>
      </header>

      {/* MOBILE MENU OVERLAY */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-[65] bg-black/45 backdrop-blur-[2px] md:hidden" onClick={() => setMobileNavOpen(false)}>
          <div
            id="mobile-admin-menu"
            className="absolute left-3 right-3 top-[calc(env(safe-area-inset-top)+68px)] flex max-h-[min(78vh,620px)] flex-col rounded-2xl border border-[#d4af37]/30 bg-[#052e16] p-3 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex-1 space-y-2 overflow-y-auto">
              {adminTabs.map((tab) => (
                <button
                  key={`mobile_${tab.id}`}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`w-full rounded-xl px-4 py-3 text-left text-sm font-black transition-all ${
                    activeTab === tab.id
                      ? 'bg-[#d4af37] text-[#052e16] shadow-lg shadow-[#d4af37]/20'
                      : 'bg-[#0a3e25] text-[#dbe7dd]'
                  }`}
                  aria-current={activeTab === tab.id ? 'page' : undefined}
                >
                  <span className="inline-flex items-center gap-3">
                    <tab.icon size={16} />
                    {tab.label}
                  </span>
                </button>
              ))}
            </div>
            <div className="mt-3 border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={onLogout}
                className="inline-flex w-full items-center gap-3 rounded-xl border border-red-500/20 bg-red-500/10 px-4 py-3 text-sm font-black text-red-300"
              >
                <LogOut size={18} />
                Logout System
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MAIN CONTENT */}
      <main className="midnight-main flex-1 md:ml-72 px-4 pt-[calc(env(safe-area-inset-top)+88px)] pb-24 md:p-10 bg-[#020d06] min-h-screen">
        {transferNotice && (
          <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[220] w-[min(94vw,760px)]">
            <div className="mx-auto rounded-[1.8rem] border border-[#d4af37]/45 bg-[#052e16] px-5 py-4 shadow-[0_24px_50px_-26px_rgba(5,46,22,0.95)]">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[#d4af37]/55 bg-[#d4af37]/20 text-[#d4af37]">
                    <RefreshCw size={17} />
                  </span>
                  <p className="text-sm font-black leading-relaxed text-[#f5e8c9]">
                    {transferNotice.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={closeTransferNotice}
                  className="shrink-0 rounded-xl border border-[#d4af37]/45 bg-[#d4af37] px-5 py-2 text-xs font-black uppercase tracking-wider text-[#052e16] transition-all hover:brightness-95 cursor-pointer"
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        )}
        {toasts.length > 0 && (
          <div className="fixed top-6 left-1/2 -translate-x-1/2 z-[200] space-y-3 w-[min(92vw,420px)]">
            {toasts.map((toast) => (
              <div
                key={toast.id}
                className="bg-[#052e16] text-[#d4af37] px-6 py-4 rounded-2xl shadow-2xl border border-[#d4af37]/30 text-sm font-black text-center"
              >
                {toast.message}
              </div>
            ))}
          </div>
        )}
        {!isPrintModeActive && !isPdfGenerating && (
          <div className="report-floating-nav fixed bottom-24 md:bottom-6 right-4 md:right-6 z-[180] flex flex-col gap-3">
            {showScrollToBottom && (
              <button
                type="button"
                onClick={() =>
                  window.scrollTo({
                    top: document.documentElement.scrollHeight,
                    behavior: 'smooth',
                  })
                }
                className="h-12 w-12 rounded-2xl bg-white text-[#052e16] shadow-xl shadow-[#052e16]/20 border border-[#052e16]/15 font-black hover:scale-105 active:scale-95 transition-all"
                title="Back to bottom"
              >
                ↓
              </button>
            )}
            {((activeTab === 'dashboard' && showDashboardTopNav) ||
              (activeTab !== 'dashboard' && showBackToTop)) && (
              <button
                type="button"
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="h-12 w-12 rounded-2xl bg-[#052e16] text-[#d4af37] shadow-xl shadow-[#052e16]/30 border border-[#d4af37]/30 font-black hover:scale-105 active:scale-95 transition-all"
                title="Back to top"
              >
                ↑
              </button>
            )}
          </div>
        )}
        
        {/* Header */}
        <header className="mb-8 flex flex-col gap-4 md:mb-12 md:flex-row md:items-end md:justify-between">
          <div>
            <h1 className="midnight-title-glow text-2xl md:text-4xl font-black text-white tracking-tight">
              {activeTab === 'dashboard' && 'Nidaamka Kormeerka'}
              {activeTab === 'students' && 'Maamulka Ardayda'}
              {activeTab === 'reports' && 'Warbixinta Guud'}
              {activeTab === 'teachers' && 'Maamulka Macallimiinta'}
            </h1>
            <p className="mt-1 text-[10px] font-black uppercase tracking-[0.24em] text-[#b99c56]">Administrator</p>
            <p className="text-xs font-semibold text-[#f6e7a1]">{user.magaca}</p>
          </div>
          <div
            className={`w-full overflow-hidden transition-[max-height,max-width,opacity,transform] duration-200 ease-out ${
              isStudentSearchMode
                ? 'pointer-events-none select-none max-h-0 md:max-w-0 -translate-y-1 opacity-0'
                : 'max-h-28 md:max-w-[21rem] translate-y-0 opacity-100'
            }`}
            aria-hidden={isStudentSearchMode}
          >
            <div className="midnight-date-pill flex w-full items-center gap-3 rounded-full px-3 py-2 md:w-auto md:px-4">
              <CalendarDays size={18} className="text-[#ffd700]" />
              <div className="min-w-0 flex-1">
                <p className="text-[10px] font-black text-[#cbb37a] uppercase tracking-widest">Xogta Maalinta</p>
                <input
                  type="date"
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  disabled={isStudentSearchMode}
                  className="w-full text-sm font-bold text-[#f8f6ed] bg-transparent outline-none"
                />
              </div>
              <button
                type="button"
                onClick={refreshAttendance}
                disabled={isStudentSearchMode}
                className="midnight-refresh-btn inline-flex h-11 w-11 items-center justify-center rounded-full transition-all"
                title="Refresh"
              >
                <RefreshCw size={16} className="text-[#041108]" />
              </button>
            </div>
          </div>
        </header>

        {/* 1. DASHBOARD VIEW */}
        {activeTab === 'dashboard' && (
          <div className="space-y-8 animate-in fade-in duration-500">
            {/* Stats Cards */}
            <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
              <div className="midnight-glass-card midnight-stat-card p-8 rounded-[2.5rem] relative overflow-hidden group">
                <div className="midnight-card-icon"><Users size={74} strokeWidth={1.6} /></div>
                <p className="text-[#e7dbb6]/75 text-[10px] font-black uppercase tracking-widest">Tirada Ardayda dhigata</p>
                <h3 className="midnight-gold-value text-5xl font-black mt-2">{stats.totalStudents}</h3>
                <div
                  className={`mt-4 flex items-center gap-2 text-xs font-bold ${
                    registrationTrend.delta > 0
                      ? 'text-emerald-300'
                      : registrationTrend.delta < 0
                        ? 'text-amber-300'
                        : 'text-[#d2d9d4]/70'
                  }`}
                >
                  {registrationTrend.delta < 0 ? <TrendingDown size={14} /> : <TrendingUp size={14} />}
                  <span>
                    {registrationTrend.delta > 0
                      ? `+${registrationTrend.delta} New this week`
                      : registrationTrend.delta === 0
                        ? '0 New this week'
                        : `${registrationTrend.delta} vs last week`}
                  </span>
                </div>
              </div>
              <div className="midnight-glass-card midnight-stat-card p-8 rounded-[2.5rem] relative overflow-hidden group">
                <div className="midnight-card-icon"><CheckCircle size={74} strokeWidth={1.6} /></div>
                <p className="text-[#e7dbb6]/75 text-[10px] font-black uppercase tracking-widest">Classes Attended</p>
                <h3 className="midnight-gold-value text-5xl font-black mt-2">{stats.classesAttended}</h3>
                <p className="mt-4 text-[#d2d9d4]/70 text-xs font-bold uppercase">
                  of {stats.totalClasses} classes
                </p>
              </div>
              <div className="midnight-glass-card midnight-stat-card p-8 rounded-[2.5rem] relative overflow-hidden group">
                <div className="midnight-card-icon"><Clock size={74} strokeWidth={1.6} /></div>
                <p className="text-[#e7dbb6]/75 text-[10px] font-black uppercase tracking-widest">Classes Remaining</p>
                <h3 className="midnight-gold-value text-5xl font-black mt-2">{stats.classesRemaining}</h3>
                <p className="mt-4 text-[#d2d9d4]/70 text-xs font-bold uppercase">
                  Wali la xaadirin
                </p>
              </div>
              <div className="midnight-glass-card midnight-stat-card p-8 rounded-[2.5rem] relative overflow-hidden group">
                <div className="midnight-card-icon"><UserX size={74} strokeWidth={1.6} /></div>
                <p className="text-[#e7dbb6]/75 text-[10px] font-black uppercase tracking-widest">Maqnaa (Maalintaa)</p>
                <h3 className="midnight-gold-value text-5xl font-black mt-2">{stats.absentToday}</h3>
                <p className="midnight-urgent-status mt-4 text-xs font-black uppercase tracking-wider">● In la xisaabiyo</p>
              </div>
            </div>

            {/* Live Feed Table */}
            <div className="bg-[#052e16] rounded-[2.5rem] shadow-2xl border border-white/10 overflow-hidden">
              <div className="px-10 py-6 border-b border-white/5 bg-white/5">
                <h3 className="font-black text-white uppercase tracking-widest text-sm">Xaaladda Xaadiriska (Live)</h3>
              </div>
              <div className="p-2">
                <div className="space-y-3 md:hidden">
                  {sortedClasses.map((f, i) => {
                    const record = latestRecordByClass.get(f.id);
                    const status = record ? 'La xaadiriyay' : 'Wali aan xaadirin';
                    const time = record
                      ? new Date(record.timestamp).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
                      : '--:--';
                    return (
                      <div key={`live_mobile_${f.id}`} className="rounded-2xl border border-white/10 bg-white/5 p-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-[10px] font-black uppercase tracking-widest text-white/40">#{i + 1}</p>
                            <p className="mt-1 truncate font-serif text-base text-[#d4af37]" dir="rtl">{f.magacaCarabiga}</p>
                            <p className="mt-1 truncate text-xs font-bold text-white/75">{f.macallinka}</p>
                          </div>
                          <span className="shrink-0 text-[10px] font-mono text-white/50">{time}</span>
                        </div>
                        <div className="mt-3">
                          {record ? (
                            <span className="inline-flex items-center gap-2 text-green-400 text-[10px] font-black uppercase">
                              <CheckCircle size={14}/> La xaadiriyay
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-2 text-yellow-300 text-[10px] font-black uppercase">
                              <Clock size={14}/> {status}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="hidden md:block">
                  <table className="w-full text-left border-separate border-spacing-y-2">
                    <thead className="text-[10px] uppercase text-white/30 font-black tracking-[0.2em]">
                      <tr>
                        <th className="px-8 py-4">Fasalka</th>
                        <th className="px-8 py-4">Macallinka</th>
                        <th className="px-8 py-4">Status</th>
                        <th className="px-8 py-4 text-right">Time</th>
                      </tr>
                    </thead>
                    <tbody className="text-white/80">
                      {sortedClasses.map((f, i) => {
                        const record = latestRecordByClass.get(f.id);
                        const status = record ? 'La xaadiriyay' : 'Wali aan xaadirin';
                        const time = record
                          ? new Date(record.timestamp).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
                          : '--:--';
                        return (
                          <tr key={i} className="bg-white/5 hover:bg-white/10 transition-all group">
                            <td className="px-8 py-5 font-serif text-lg text-[#d4af37]" dir="rtl">{f.magacaCarabiga}</td>
                            <td className="px-8 py-5 font-bold text-sm">{f.macallinka}</td>
                            <td className="px-8 py-5">
                              {record ? (
                                <span className="flex items-center gap-2 text-green-400 text-[10px] font-black uppercase">
                                  <CheckCircle size={14}/> La xaadiriyay
                                </span>
                              ) : (
                                <span className="flex items-center gap-2 text-yellow-300 text-[10px] font-black">
                                  <Clock size={14}/> {status}
                                </span>
                              )}
                            </td>
                            <td className="px-8 py-5 text-right font-mono text-xs text-white/40">{time}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 2. STUDENT LOGISTICS (Update to show actual classes) */}
        {activeTab === 'students' && (
           <div className="animate-in slide-in-from-right-10 duration-500">
              <div className="mb-8 flex flex-col gap-4 md:mb-10 md:flex-row md:items-center md:justify-between">
                <div className="relative group w-full md:max-w-md">
                  <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-[#d4af37] transition-colors" size={20}/>
                  <input
                    type="search"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Raadi ardayga..."
                    ref={studentSearchInputRef}
                    className="interactive-cursor bg-white w-full pl-14 pr-12 py-4 rounded-2xl border border-slate-200 placeholder:text-slate-400 focus:outline-none focus:ring-4 focus:ring-[#d4af37]/10 focus:border-[#d4af37] transition-all shadow-sm font-medium"
                  />
                  {hasStudentSearch ? (
                    <button
                      type="button"
                      onClick={clearStudentSearch}
                      className="absolute right-4 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 transition-colors cursor-pointer"
                      aria-label="Clear search"
                    >
                      <X size={16} />
                    </button>
                  ) : null}
                </div>
                <div
                  className={`w-full overflow-hidden transition-[max-height,max-width,opacity,transform] duration-200 ease-out ${
                    isStudentSearchMode
                      ? 'pointer-events-none select-none max-h-0 md:max-w-0 -translate-y-1 opacity-0'
                      : 'max-h-24 md:max-w-[18rem] translate-y-0 opacity-100'
                  }`}
                  aria-hidden={isStudentSearchMode}
                >
                  <button
                    type="button"
                    disabled={isStudentSearchMode}
                    onClick={() => openStudentModal({ mode: 'create' })}
                    className="w-full md:w-auto bg-[#052e16] text-[#d4af37] px-8 py-4 rounded-2xl font-black flex items-center justify-center gap-3 shadow-xl shadow-[#052e16]/20 hover:scale-105 active:scale-95 transition-all cursor-pointer"
                  >
                    <Plus size={22} className="text-[#d4af37]" /> Add Student
                  </button>
                </div>
              </div>

              <div className="space-y-12">
                {hasStudentSearch ? (
                  <section>
                    <div className="flex items-end justify-between mb-6">
                      <div>
                        <h2 className="text-2xl font-semibold text-white">Global Results</h2>
                        <p className="text-[#eab308] text-xs uppercase tracking-widest font-semibold">Natiijooyinka raadinta</p>
                      </div>
                      <span className="rounded-full border border-white/85 bg-[#ffd700] px-4 py-2 text-xs font-semibold text-black">
                        {globalStudentResults.length} Arday
                      </span>
                    </div>
                    {globalStudentResults.length === 0 ? (
                      <div className="bg-white rounded-2xl border border-slate-100 p-8 text-slate-400 text-center">
                        Arday magacaas bilaaba ma jiro.
                      </div>
                    ) : (
                      <div className="bg-white rounded-[20px] shadow-xl border border-slate-100 overflow-visible p-4 md:p-0">
                        <div className="space-y-3 md:hidden">
                          {globalStudentResults.map((entry, index) => (
                            <div key={`global_mobile_${entry.key}`} className="rounded-2xl border border-slate-200 p-4">
                              <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">#{index + 1}</p>
                              <p className="mt-1 font-black text-slate-800">
                                {renderStudentName(entry.student.magaca, studentSearchTerm)}
                              </p>
                              <div className="mt-2 space-y-1 text-xs font-bold text-slate-600">
                                <p dir="rtl">Fasalka: {entry.classInfo.magacaCarabiga}</p>
                                <p>Galin: {formatShiftLabel(entry.classInfo.galin)}</p>
                              </div>
                              <div className="mt-3 relative" data-student-actions="container">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setOpenStudentActions((prev) =>
                                      prev === studentActionKey(entry.classInfo.id, entry.student.id)
                                        ? null
                                        : studentActionKey(entry.classInfo.id, entry.student.id)
                                    )
                                  }
                                  className="w-full rounded-xl border border-[#d4af37]/60 bg-[#052e16] px-4 py-2 text-xs font-black uppercase tracking-widest text-[#f5e8c9] shadow-sm transition-colors hover:bg-[#0b4928]"
                                >
                                  Actions
                                </button>
                                {openStudentActions === studentActionKey(entry.classInfo.id, entry.student.id) && (
                                  <div className="absolute right-0 top-full mt-2 w-full rounded-2xl border border-slate-200 bg-white p-2 shadow-xl ring-1 ring-slate-100 z-40">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        openStudentModal({ student: entry.student, classId: entry.classInfo.id, mode: 'edit' });
                                        setOpenStudentActions(null);
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-50"
                                    >
                                      <Edit size={16} /> Edit Name
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        openStudentModal({ student: entry.student, classId: entry.classInfo.id, mode: 'transfer' });
                                        setOpenStudentActions(null);
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-50"
                                    >
                                      <RefreshCw size={16} /> Transfer Class
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        handleDeleteStudent(
                                          entry.student.id,
                                          entry.classInfo.id,
                                          entry.student.magaca
                                        );
                                        setOpenStudentActions(null);
                                      }}
                                      className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-red-600 hover:bg-red-50 cursor-pointer"
                                    >
                                      <Trash2 size={16} /> Delete Student
                                    </button>
                                  </div>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                        <div className="hidden md:block">
                          <table className="w-full text-left">
                            <thead className="bg-slate-50">
                              <tr>
                                <th className="pl-[15px] pr-4 py-4 text-left font-black uppercase text-[10px] tracking-widest text-[#1f2937]">#</th>
                                <th className="pl-[15px] pr-4 py-4 text-left font-black uppercase text-[10px] tracking-widest text-[#1f2937]">Magaca Ardayga</th>
                                <th className="px-6 py-4 font-black uppercase text-[10px] tracking-widest text-[#1f2937]">Fasalka</th>
                                <th className="px-6 py-4 font-black uppercase text-[10px] tracking-widest text-[#1f2937]">Galin</th>
                                <th className="pl-[15px] pr-4 py-4 text-left font-black uppercase text-[10px] tracking-widest text-[#1f2937]">Actions</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {globalStudentResults.map((entry, index) => (
                                <tr
                                  key={entry.key}
                                  data-clickable-row="true"
                                  className="interactive-row hover:bg-slate-50 transition-colors"
                                >
                                  <td className="pl-[15px] pr-4 py-4 text-left text-xs font-black text-slate-400">{index + 1}</td>
                                  <td className="pl-[15px] pr-4 py-4 text-left font-bold text-slate-700">
                                    {renderStudentName(entry.student.magaca, studentSearchTerm)}
                                  </td>
                                  <td className="px-6 py-4 text-sm font-bold text-slate-700" dir="rtl">
                                    {entry.classInfo.magacaCarabiga}
                                  </td>
                                  <td className="px-6 py-4 text-sm font-bold text-slate-700">
                                    {formatShiftLabel(entry.classInfo.galin)}
                                  </td>
                                  <td className="pl-[15px] pr-4 py-4">
                                    <div className="relative flex justify-start" data-student-actions="container">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setOpenStudentActions((prev) =>
                                            prev === studentActionKey(entry.classInfo.id, entry.student.id)
                                              ? null
                                              : studentActionKey(entry.classInfo.id, entry.student.id)
                                          )
                                        }
                                        className="rounded-xl border border-[#d4af37]/60 bg-[#052e16] px-4 py-2 text-xs font-black uppercase tracking-widest text-[#f5e8c9] shadow-sm transition-colors hover:bg-[#0b4928] cursor-pointer"
                                      >
                                        Actions
                                      </button>
                                      {openStudentActions === studentActionKey(entry.classInfo.id, entry.student.id) && (
                                        <div className="absolute right-0 top-full mt-2 w-48 rounded-2xl border border-slate-200 bg-white p-2 shadow-xl ring-1 ring-slate-100 z-40">
                                          <button
                                            type="button"
                                            onClick={() => {
                                              openStudentModal({ student: entry.student, classId: entry.classInfo.id, mode: 'edit' });
                                              setOpenStudentActions(null);
                                            }}
                                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-50"
                                          >
                                            <Edit size={16} /> Edit Name
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              openStudentModal({ student: entry.student, classId: entry.classInfo.id, mode: 'transfer' });
                                              setOpenStudentActions(null);
                                            }}
                                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-50"
                                          >
                                            <RefreshCw size={16} /> Transfer Class
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() => {
                                              handleDeleteStudent(
                                                entry.student.id,
                                                entry.classInfo.id,
                                                entry.student.magaca
                                              );
                                              setOpenStudentActions(null);
                                            }}
                                            className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-red-600 hover:bg-red-50 cursor-pointer"
                                          >
                                            <Trash2 size={16} /> Delete Student
                                          </button>
                                        </div>
                                      )}
                                    </div>
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </section>
                ) : null}
                {!hasStudentSearch ? (
                <>
                <section>
                  <div className="flex items-end justify-between mb-6">
                    <div>
                      <h2 className="text-2xl font-semibold text-white">Morning Session (Galin Hore)</h2>
                      <p className="text-[#eab308] text-xs uppercase tracking-widest font-semibold">Fasallada subaxda</p>
                    </div>
                    <span className="rounded-full border border-white/85 bg-[#ffd700] px-4 py-2 text-xs font-semibold text-black">
                      {morningClasses.length} Fasal
                    </span>
                  </div>

                  {morningClasses.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-100 p-8 text-slate-400">
                      Ma jiraan fasallo subax ah.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
                      {morningClasses.map((c, index) => {
                        const visibleStudents = getVisibleStudents(c.ardayda);
                        const hasSearch = studentSearchTerm.length > 0;
                        return (
                        <div key={c.id} className="bg-white rounded-[2.5rem] shadow-xl border border-slate-100 overflow-visible">
                          <div className="px-8 py-6 border-b border-slate-100 flex items-center justify-between">
                            <div>
                              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Class #{index + 1}</p>
                              <h3 className="text-xl font-black text-[#052e16] mt-1" dir="rtl">{c.magacaCarabiga}</h3>
                              <p className="text-sm text-slate-500 font-bold"> {c.macallinka}</p>
                            </div>
                            <div className="h-12 w-12 rounded-2xl bg-[#052e16] text-[#d4af37] flex items-center justify-center font-black">
                              {index + 1}
                            </div>
                          </div>
                          <div className="p-6">
                            <div className="overflow-hidden border border-slate-100 rounded-[20px] bg-white p-3 md:p-0">
                              <div className="space-y-3 md:hidden">
                                {c.ardayda.length === 0 ? (
                                  <div className="rounded-xl border border-slate-200 px-4 py-5 text-center text-sm font-bold text-slate-400">
                                    Fasalkan wali arday laguma darin.
                                  </div>
                                ) : visibleStudents.length === 0 ? (
                                  <div className="rounded-xl border border-slate-200 px-4 py-5 text-center text-sm font-bold text-slate-400">
                                    {hasSearch ? 'Arday magacaas bilaaba ma jiro.' : 'Fasalkan wali arday laguma darin.'}
                                  </div>
                                ) : (
                                  visibleStudents.map((s, i) => (
                                    <div key={`morning_mobile_${c.id}_${s.id}`} className="rounded-2xl border border-slate-200 p-4">
                                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">#{i + 1}</p>
                                      <p className="mt-1 font-black text-slate-800">
                                        {renderStudentName(s.magaca, studentSearchTerm)}
                                      </p>
                                      <p className="mt-1 text-xs font-bold text-slate-500" dir="rtl">
                                        {c.magacaCarabiga}
                                      </p>
                                      <div className="relative mt-3" data-student-actions="container">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setOpenStudentActions((prev) =>
                                              prev === studentActionKey(c.id, s.id)
                                                ? null
                                                : studentActionKey(c.id, s.id)
                                            )
                                          }
                                          className="w-full rounded-xl bg-slate-100 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-600"
                                        >
                                          Actions
                                        </button>
                                        {openStudentActions === studentActionKey(c.id, s.id) && (
                                          <div className="absolute right-0 top-full z-20 mt-2 w-full rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                openStudentModal({ student: s, classId: c.id, mode: 'edit' });
                                                setOpenStudentActions(null);
                                              }}
                                              className="w-full rounded-xl px-3 py-2 text-left text-sm font-bold text-slate-700 hover:bg-slate-50"
                                            >
                                              <span className="inline-flex items-center gap-2"><Edit size={16} /> Edit Name</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                openStudentModal({ student: s, classId: c.id, mode: 'transfer' });
                                                setOpenStudentActions(null);
                                              }}
                                              className="w-full rounded-xl px-3 py-2 text-left text-sm font-bold text-slate-700 hover:bg-slate-50"
                                            >
                                              <span className="inline-flex items-center gap-2"><RefreshCw size={16} /> Transfer Class</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                handleDeleteStudent(s.id, c.id, s.magaca);
                                                setOpenStudentActions(null);
                                              }}
                                              className="w-full rounded-xl px-3 py-2 text-left text-sm font-bold text-red-600 hover:bg-red-50"
                                            >
                                              <span className="inline-flex items-center gap-2"><Trash2 size={16} /> Delete Student</span>
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                              <div className="hidden md:block">
                                <table className="w-full text-left">
                                  <thead className="bg-slate-50">
                                    <tr>
                                      <th className="pl-[15px] pr-4 py-4 text-left font-black uppercase text-[10px] tracking-widest text-[#1f2937]">#</th>
                                      <th className="pl-[15px] pr-4 py-4 text-left font-black uppercase text-[10px] tracking-widest text-[#1f2937]">Magaca Ardayga</th>
                                      <th className="pl-[15px] pr-4 py-4 text-left font-black uppercase text-[10px] tracking-widest text-[#1f2937]">Actions</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {c.ardayda.length === 0 ? (
                                      <tr>
                                        <td colSpan="3" className="px-6 py-6 text-center text-slate-400">
                                          Fasalkan wali arday laguma darin.
                                        </td>
                                      </tr>
                                    ) : visibleStudents.length === 0 ? (
                                      <tr>
                                        <td colSpan="3" className="px-6 py-6 text-center text-slate-400">
                                          {hasSearch ? 'Arday magacaas bilaaba ma jiro.' : 'Fasalkan wali arday laguma darin.'}
                                        </td>
                                      </tr>
                                    ) : (
                                      visibleStudents.map((s, i) => (
                                        <tr
                                          key={s.id}
                                          data-clickable-row="true"
                                          className="interactive-row hover:bg-slate-50 transition-colors"
                                        >
                                          <td className="pl-[15px] pr-4 py-4 text-left text-xs font-black text-slate-400">{i + 1}</td>
                                          <td className="pl-[15px] pr-4 py-4 text-left font-bold text-slate-700">{renderStudentName(s.magaca, studentSearchTerm)}</td>
                                          <td className="pl-[15px] pr-4 py-4">
                                            <div className="relative flex justify-start" data-student-actions="container">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setOpenStudentActions((prev) =>
                                                    prev === studentActionKey(c.id, s.id)
                                                      ? null
                                                      : studentActionKey(c.id, s.id)
                                                  )
                                                }
                                                className="bg-slate-100 hover:bg-slate-200 transition-all px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest text-slate-600 cursor-pointer"
                                              >
                                                Actions
                                              </button>
                                              {openStudentActions === studentActionKey(c.id, s.id) && (
                                                <div className="absolute right-0 top-full mt-2 w-48 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 z-20">
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      openStudentModal({ student: s, classId: c.id, mode: 'edit' });
                                                      setOpenStudentActions(null);
                                                    }}
                                                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-50"
                                                  >
                                                    <Edit size={16} /> Edit Name
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      openStudentModal({ student: s, classId: c.id, mode: 'transfer' });
                                                      setOpenStudentActions(null);
                                                    }}
                                                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-50"
                                                  >
                                                    <RefreshCw size={16} /> Transfer Class
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      handleDeleteStudent(s.id, c.id, s.magaca);
                                                      setOpenStudentActions(null);
                                                    }}
                                                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-red-600 hover:bg-red-50 cursor-pointer"
                                                  >
                                                    <Trash2 size={16} /> Delete Student
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          </td>
                                        </tr>
                                      ))
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </div>
                        </div>
                      )})}
                    </div>
                  )}
                </section>

                <section>
                  <div className="flex items-end justify-between mb-6">
                    <div>
                      <h2 className="text-2xl font-semibold text-white">Afternoon Session (Galin Danbe)</h2>
                      <p className="text-[#eab308] text-xs uppercase tracking-widest font-semibold">Fasallada galabta</p>
                    </div>
                    <span className="rounded-full border border-white/85 bg-[#ffd700] px-4 py-2 text-xs font-semibold text-black">
                      {afternoonClasses.length} Fasal
                    </span>
                  </div>

                  {afternoonClasses.length === 0 ? (
                    <div className="bg-white rounded-2xl border border-slate-100 p-8 text-slate-400">
                      Ma jiraan fasallo galab ah.
                    </div>
                  ) : (
                    <div className="grid grid-cols-1 xl:grid-cols-2 gap-8">
                      {afternoonClasses.map((c, index) => {
                        const visibleStudents = getVisibleStudents(c.ardayda);
                        const hasSearch = studentSearchTerm.length > 0;
                        return (
                        <div key={c.id} className="bg-white rounded-[2.5rem] shadow-xl border border-slate-100 overflow-visible">
                          <div className="px-8 py-6 border-b border-slate-100 flex items-center justify-between">
                            <div>
                              <p className="text-[10px] font-black uppercase tracking-widest text-slate-400">Class #{index + 1}</p>
                              <h3 className="text-xl font-black text-[#052e16] mt-1" dir="rtl">{c.magacaCarabiga}</h3>
                              <p className="text-sm text-slate-500 font-bold">Macallin: {c.macallinka}</p>
                            </div>
                            <div className="h-12 w-12 rounded-2xl bg-[#052e16] text-[#d4af37] flex items-center justify-center font-black">
                              {index + 1}
                            </div>
                          </div>
                          <div className="p-6">
                            <div className="overflow-hidden border border-slate-100 rounded-[20px] bg-white p-3 md:p-0">
                              <div className="space-y-3 md:hidden">
                                {c.ardayda.length === 0 ? (
                                  <div className="rounded-xl border border-slate-200 px-4 py-5 text-center text-sm font-bold text-slate-400">
                                    Fasalkan wali arday laguma darin.
                                  </div>
                                ) : visibleStudents.length === 0 ? (
                                  <div className="rounded-xl border border-slate-200 px-4 py-5 text-center text-sm font-bold text-slate-400">
                                    {hasSearch ? 'Arday magacaas bilaaba ma jiro.' : 'Fasalkan wali arday laguma darin.'}
                                  </div>
                                ) : (
                                  visibleStudents.map((s, i) => (
                                    <div key={`afternoon_mobile_${c.id}_${s.id}`} className="rounded-2xl border border-slate-200 p-4">
                                      <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">#{i + 1}</p>
                                      <p className="mt-1 font-black text-slate-800">
                                        {renderStudentName(s.magaca, studentSearchTerm)}
                                      </p>
                                      <p className="mt-1 text-xs font-bold text-slate-500" dir="rtl">
                                        {c.magacaCarabiga}
                                      </p>
                                      <div className="relative mt-3" data-student-actions="container">
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setOpenStudentActions((prev) =>
                                              prev === studentActionKey(c.id, s.id)
                                                ? null
                                                : studentActionKey(c.id, s.id)
                                            )
                                          }
                                          className="w-full rounded-xl bg-slate-100 px-4 py-2 text-xs font-black uppercase tracking-widest text-slate-600"
                                        >
                                          Actions
                                        </button>
                                        {openStudentActions === studentActionKey(c.id, s.id) && (
                                          <div className="absolute right-0 top-full z-20 mt-2 w-full rounded-2xl border border-slate-200 bg-white p-2 shadow-xl">
                                            <button
                                              type="button"
                                              onClick={() => {
                                                openStudentModal({ student: s, classId: c.id, mode: 'edit' });
                                                setOpenStudentActions(null);
                                              }}
                                              className="w-full rounded-xl px-3 py-2 text-left text-sm font-bold text-slate-700 hover:bg-slate-50"
                                            >
                                              <span className="inline-flex items-center gap-2"><Edit size={16} /> Edit Name</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                openStudentModal({ student: s, classId: c.id, mode: 'transfer' });
                                                setOpenStudentActions(null);
                                              }}
                                              className="w-full rounded-xl px-3 py-2 text-left text-sm font-bold text-slate-700 hover:bg-slate-50"
                                            >
                                              <span className="inline-flex items-center gap-2"><RefreshCw size={16} /> Transfer Class</span>
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => {
                                                handleDeleteStudent(s.id, c.id, s.magaca);
                                                setOpenStudentActions(null);
                                              }}
                                              className="w-full rounded-xl px-3 py-2 text-left text-sm font-bold text-red-600 hover:bg-red-50"
                                            >
                                              <span className="inline-flex items-center gap-2"><Trash2 size={16} /> Delete Student</span>
                                            </button>
                                          </div>
                                        )}
                                      </div>
                                    </div>
                                  ))
                                )}
                              </div>
                              <div className="hidden md:block">
                                <table className="w-full text-left">
                                  <thead className="bg-slate-50">
                                    <tr>
                                      <th className="pl-[15px] pr-4 py-4 text-left font-black uppercase text-[10px] tracking-widest text-[#1f2937]">#</th>
                                      <th className="pl-[15px] pr-4 py-4 text-left font-black uppercase text-[10px] tracking-widest text-[#1f2937]">Magaca Ardayga</th>
                                      <th className="pl-[15px] pr-4 py-4 text-left font-black uppercase text-[10px] tracking-widest text-[#1f2937]">Actions</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-100">
                                    {c.ardayda.length === 0 ? (
                                      <tr>
                                        <td colSpan="3" className="px-6 py-6 text-center text-slate-400">
                                          Fasalkan wali arday laguma darin.
                                        </td>
                                      </tr>
                                    ) : visibleStudents.length === 0 ? (
                                      <tr>
                                        <td colSpan="3" className="px-6 py-6 text-center text-slate-400">
                                          {hasSearch ? 'Arday magacaas bilaaba ma jiro.' : 'Fasalkan wali arday laguma darin.'}
                                        </td>
                                      </tr>
                                    ) : (
                                      visibleStudents.map((s, i) => (
                                        <tr
                                          key={s.id}
                                          data-clickable-row="true"
                                          className="interactive-row hover:bg-slate-50 transition-colors"
                                        >
                                          <td className="pl-[15px] pr-4 py-4 text-left text-xs font-black text-slate-400">{i + 1}</td>
                                          <td className="pl-[15px] pr-4 py-4 text-left font-bold text-slate-700">{renderStudentName(s.magaca, studentSearchTerm)}</td>
                                          <td className="pl-[15px] pr-4 py-4">
                                            <div className="relative flex justify-start" data-student-actions="container">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  setOpenStudentActions((prev) =>
                                                    prev === studentActionKey(c.id, s.id)
                                                      ? null
                                                      : studentActionKey(c.id, s.id)
                                                  )
                                                }
                                                className="bg-slate-100 hover:bg-slate-200 transition-all px-4 py-2 rounded-xl text-xs font-black uppercase tracking-widest text-slate-600 cursor-pointer"
                                              >
                                                Actions
                                              </button>
                                              {openStudentActions === studentActionKey(c.id, s.id) && (
                                                <div className="absolute right-0 top-full mt-2 w-48 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 z-20">
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      openStudentModal({ student: s, classId: c.id, mode: 'edit' });
                                                      setOpenStudentActions(null);
                                                    }}
                                                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-50"
                                                  >
                                                    <Edit size={16} /> Edit Name
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      openStudentModal({ student: s, classId: c.id, mode: 'transfer' });
                                                      setOpenStudentActions(null);
                                                    }}
                                                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-slate-700 hover:bg-slate-50"
                                                  >
                                                    <RefreshCw size={16} /> Transfer Class
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => {
                                                      handleDeleteStudent(s.id, c.id, s.magaca);
                                                      setOpenStudentActions(null);
                                                    }}
                                                    className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-sm font-bold text-red-600 hover:bg-red-50 cursor-pointer"
                                                  >
                                                    <Trash2 size={16} /> Delete Student
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          </td>
                                        </tr>
                                      ))
                                    )}
                                  </tbody>
                                </table>
                              </div>
                            </div>
                          </div>
                        </div>
                      )})}
                    </div>
                  )}
                </section>
                </>
                ) : null}
              </div>
           </div>
        )}

        {/* 3. REPORTS & PDFS */}
        {activeTab === 'reports' && (
          <div className="space-y-10 animate-in fade-in duration-500">
            <div className="bg-white rounded-[2.5rem] shadow-xl border border-slate-100 p-8">
              <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-8">
                <div>
                  <h2 className="text-2xl font-black text-[#052e16]">Xaaladda Fasallada</h2>
                  <p className="text-slate-400 text-xs uppercase tracking-widest font-bold">La xaadiriyey iyo la sugayo</p>
                </div>
                <div className="flex items-center gap-3">
                  <div className="midnight-date-pill flex items-center gap-2 rounded-full px-4 py-2">
                    <CalendarDays size={18} className="text-[#ffd700]" />
                    <input
                      type="date"
                      value={selectedDate}
                      onChange={(e) => setSelectedDate(e.target.value)}
                      className="bg-transparent text-sm font-bold text-[#f8f6ed] outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={refreshAttendance}
                    className="midnight-refresh-btn inline-flex h-11 w-11 items-center justify-center rounded-full transition-all"
                    title="Refresh"
                  >
                    <RefreshCw size={16} className="text-[#041108]" />
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="bg-slate-50 rounded-2xl p-6 border border-slate-100">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-black text-[#052e16] uppercase text-xs tracking-widest">La Xaadiriyey</h3>
                    <span className="text-xs font-black text-green-600">{classesAttended.length}</span>
                  </div>
                  {classesAttended.length === 0 ? (
                    <p className="text-slate-400 text-sm">Ma jiro fasal maanta la xaadiriyey.</p>
                  ) : (
                    <ul className="space-y-2">
                      {classesAttended.map((c) => (
                        <li key={c.id} className="flex items-center justify-between bg-white rounded-xl px-4 py-2 border border-slate-100">
                          <span className="font-bold text-slate-700" dir="rtl">{c.magacaCarabiga}</span>
                          <span className="text-[10px] font-black uppercase text-green-600">Completed</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="bg-slate-50 rounded-2xl p-6 border border-slate-100">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-black text-[#052e16] uppercase text-xs tracking-widest">Aan Weli La Xaadirin</h3>
                    <span className="text-xs font-black text-yellow-600">{classesNotAttended.length}</span>
                  </div>
                  {classesNotAttended.length === 0 ? (
                    <p className="text-slate-400 text-sm">Dhammaan fasallada waa la xaadiriyey.</p>
                  ) : (
                    <ul className="space-y-2">
                      {classesNotAttended.map((c) => (
                        <li key={c.id} className="flex items-center justify-between bg-white rounded-xl px-4 py-2 border border-slate-100">
                          <span className="font-bold text-slate-700" dir="rtl">{c.magacaCarabiga}</span>
                          <span className="text-[10px] font-black uppercase text-yellow-600">Pending</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>

            <div className="bg-white rounded-[2.5rem] shadow-xl border border-slate-100 p-8">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <h2 className="text-2xl font-black text-[#052e16]">Ardayda Maqan (Fasal walba)</h2>
                  <p className="text-slate-400 text-xs uppercase tracking-widest font-bold">Warbixinta taariikhda la doortay</p>
                </div>
                <div className="flex items-center gap-2 text-sm font-bold text-red-500">
                  <UserX size={18} /> {stats.absentToday} Maqan
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {absentByClass.map(({ classInfo, record, absentees }) => (
                  <div key={classInfo.id} className="bg-slate-50 rounded-2xl p-6 border border-slate-100">
                    <div className="flex items-center justify-between mb-4">
                      <div>
                        <p className="font-black text-[#052e16]" dir="rtl">{classInfo.magacaCarabiga}</p>
                        <p className="text-xs text-slate-400 font-bold">{classInfo.macallinka}</p>
                      </div>
                      <span className={`text-[10px] font-black uppercase ${record ? 'text-green-600' : 'text-yellow-600'}`}>
                        {record ? 'Completed' : 'Not Marked'}
                      </span>
                    </div>
                    {!record ? (
                      <p className="text-sm text-slate-400">Fasalkan wali lama xaadirin.</p>
                    ) : absentees.length === 0 ? (
                      <p className="text-sm text-green-600 font-bold">Dhammaan waa joogeen.</p>
                    ) : (
                      <ul className="space-y-2">
                        {absentees.map((s) => (
                          <li key={s.id} className="flex items-center justify-between bg-white rounded-xl px-4 py-2 border border-slate-100">
                            <span className="text-sm font-bold text-slate-700">{capitalizeName(s.magaca)}</span>
                            <span className="text-[10px] font-black uppercase text-red-500">Maqan</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="bg-white rounded-[2.5rem] shadow-xl border border-slate-100 p-8">
                <h3 className="text-xl font-black text-[#052e16] mb-4">PDF: Liiska Ardayda Fasallada</h3>
                <div className="flex flex-col sm:flex-row gap-4">
                  <select
                    value={selectedRosterClassId}
                    onChange={(e) => setSelectedRosterClassId(e.target.value)}
                    className="flex-1 bg-slate-50 border border-slate-200 rounded-2xl p-4 font-bold text-sm"
                  >
                    {sortedClasses.map((c) => (
                      <option key={c.id} value={c.id}>{c.magacaCarabiga}</option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={reportButtonsDisabled}
                    onClick={() => {
                      const classInfo = allClasses.find((c) => c.id === selectedRosterClassId);
                      downloadClassRosterPdf(classInfo);
                    }}
                    className={`interactive-cursor bg-[#052e16] text-[#d4af37] px-6 py-4 rounded-2xl font-black flex items-center gap-2 shadow-xl shadow-[#052e16]/20 transition-all ${
                      reportButtonsDisabled ? 'opacity-60 cursor-not-allowed' : 'hover:scale-105 active:scale-95 cursor-pointer'
                    }`}
                  >
                    <Download size={20} /> Soo Dejiso PDF
                  </button>
                </div>
              </div>

              <div className="bg-white rounded-[2.5rem] shadow-xl border border-slate-100 p-8">
                <h3 className="text-xl font-black text-[#052e16] mb-2">Generate Report (Preview First)</h3>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-4">
                  Marka hore hubi xogta, kadib Soo deji ama Daabac
                </p>
                <div className="grid grid-cols-1 gap-3">
                  <button
                    type="button"
                    disabled={reportButtonsDisabled}
                    onClick={() => setReportPreviewType('daily')}
                    className={`interactive-cursor flex items-center justify-between bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 font-black text-sm text-slate-700 transition-all ${
                      reportButtonsDisabled ? 'opacity-60 cursor-not-allowed' : 'hover:bg-slate-100 cursor-pointer'
                    }`}
                  >
                    <span>Report-kii Maalintaa</span>
                    <span className="flex items-center gap-2 text-red-500">
                      {todayAbsentReport.length} <FileText size={16} />
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={reportButtonsDisabled}
                    onClick={() => setReportPreviewType('weekly')}
                    className={`interactive-cursor flex items-center justify-between bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 font-black text-sm text-slate-700 transition-all ${
                      reportButtonsDisabled ? 'opacity-60 cursor-not-allowed' : 'hover:bg-slate-100 cursor-pointer'
                    }`}
                  >
                    <span>Report-kii Wiigaa</span>
                    <span className="flex items-center gap-2 text-red-500">
                      {weeklyRedAlerts.length} <FileText size={16} />
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={reportButtonsDisabled}
                    onClick={() => setReportPreviewType('monthly')}
                    className={`interactive-cursor flex items-center justify-between bg-slate-50 border border-slate-200 rounded-2xl px-5 py-4 font-black text-sm text-slate-700 transition-all ${
                      reportButtonsDisabled ? 'opacity-60 cursor-not-allowed' : 'hover:bg-slate-100 cursor-pointer'
                    }`}
                  >
                    <span>Report-kii Bishaa</span>
                    <span className="flex items-center gap-2 text-red-500">
                      {monthlyCriticalAlerts.length} <FileText size={16} />
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* 4. TEACHER MANAGEMENT */}
        {activeTab === 'teachers' && (
          <div className="animate-in slide-in-from-right-10 duration-500 space-y-8">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 lg:gap-6">
              <div className="relative group w-full lg:max-w-md">
                <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-[#d4af37] transition-colors" size={20}/>
                <input
                  type="search"
                  placeholder="Raadi macallinka..."
                  value={teacherSearch}
                  onChange={(e) => setTeacherSearch(e.target.value)}
                  className="interactive-cursor bg-white w-full pl-14 pr-6 py-4 rounded-2xl border border-slate-200 focus:outline-none focus:ring-4 focus:ring-[#d4af37]/10 focus:border-[#d4af37] transition-all shadow-sm font-medium"
                />
              </div>
              <button
                onClick={() => {
                  setEditingTeacher(null);
                  setTeacherForm({ magaca: '', phone: '', classArabic: '', shift: 'Galin Hore' });
                  setShowTeacherModal(true);
                }}
                className="w-full lg:w-auto bg-[#052e16] text-[#d4af37] px-8 py-4 rounded-2xl font-black flex items-center justify-center gap-3 shadow-xl shadow-[#052e16]/20 hover:scale-105 active:scale-95 transition-all"
              >
                <Plus size={22} /> Add Teacher
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="group relative overflow-hidden rounded-[2rem] border border-[#e8dcc2] bg-[#fffdf8]/95 p-7 shadow-[0_14px_34px_-22px_rgba(5,46,22,0.4)] backdrop-blur-sm transition-all duration-300 hover:border-[#dcc276] hover:shadow-[0_22px_42px_-24px_rgba(212,175,55,0.55)] cursor-pointer">
                <span className="absolute inset-y-0 left-0 w-1 bg-[#d4af37]" />
                <span className="absolute inset-x-0 bottom-0 h-px bg-[#e8d59a]" />
                <span className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-[#d4af37]/10 opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-100" />
                <Users size={20} className="absolute right-6 top-6 text-[#d4af37]" />
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#516457]">Tirada Macallimiinta</p>
                <h3 className="mt-4 text-4xl font-black leading-none text-[#052e16]">{teacherStats.total}</h3>
              </div>
              <div className="group relative overflow-hidden rounded-[2rem] border border-[#e8dcc2] bg-[#fffdf8]/95 p-7 shadow-[0_14px_34px_-22px_rgba(5,46,22,0.4)] backdrop-blur-sm transition-all duration-300 hover:border-[#dcc276] hover:shadow-[0_22px_42px_-24px_rgba(212,175,55,0.55)] cursor-pointer">
                <span className="absolute inset-y-0 left-0 w-1 bg-[#d4af37]" />
                <span className="absolute inset-x-0 bottom-0 h-px bg-[#e8d59a]" />
                <span className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-[#d4af37]/10 opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-100" />
                <Sun size={20} className="absolute right-6 top-6 text-[#d4af37]" />
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#516457]">Galin Hore</p>
                <h3 className="mt-4 text-4xl font-black leading-none text-[#0f5132]">{teacherStats.galinHore}</h3>
              </div>
              <div className="group relative overflow-hidden rounded-[2rem] border border-[#e8dcc2] bg-[#fffdf8]/95 p-7 shadow-[0_14px_34px_-22px_rgba(5,46,22,0.4)] backdrop-blur-sm transition-all duration-300 hover:border-[#dcc276] hover:shadow-[0_22px_42px_-24px_rgba(212,175,55,0.55)] cursor-pointer">
                <span className="absolute inset-y-0 left-0 w-1 bg-[#d4af37]" />
                <span className="absolute inset-x-0 bottom-0 h-px bg-[#e8d59a]" />
                <span className="pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full bg-[#d4af37]/10 opacity-0 blur-2xl transition-opacity duration-300 group-hover:opacity-100" />
                <Moon size={20} className="absolute right-6 top-6 text-[#d4af37]" />
                <p className="text-[10px] font-black uppercase tracking-[0.24em] text-[#516457]">Galin Danbe</p>
                <h3 className="mt-4 text-4xl font-black leading-none text-[#b58922]">{teacherStats.galinDanbe}</h3>
              </div>
            </div>

            <div className="bg-white rounded-[2.5rem] shadow-xl border border-slate-100 overflow-hidden p-4 md:p-0">
              <div className="space-y-3 md:hidden">
                {filteredTeachers.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 p-5 text-center text-slate-400">
                    Ma jiro macallin magacaa leh.
                  </div>
                ) : (
                  filteredTeachers.map((t, index) => {
                    const primaryClass = t.classId ? classById.get(t.classId) : null;
                    const assignedClasses = primaryClass ? [primaryClass] : (classesByTeacher.get(t.magaca) || []);
                    const assignedNames = assignedClasses.map((c) => c.magacaCarabiga).join(', ');
                    const uniqueAssignedStudents = new Set();
                    assignedClasses.forEach((classInfo) => {
                      (Array.isArray(classInfo?.ardayda) ? classInfo.ardayda : []).forEach((student) => {
                        const key = getStudentIdentityKey(student, classInfo.id);
                        if (key) uniqueAssignedStudents.add(key);
                      });
                    });
                    const studentCount = uniqueAssignedStudents.size;
                    return (
                      <div key={`teacher_mobile_${t.id}`} className="rounded-2xl border border-slate-200 p-4">
                        <p className="text-[10px] font-black uppercase tracking-wider text-slate-400">#{index + 1}</p>
                        <p className="mt-1 font-black text-slate-800">{t.magaca}</p>
                        <div className="mt-2 space-y-1 text-xs font-bold text-slate-600">
                          <p>Phone: {t.phone || '—'}</p>
                          <p dir="rtl">Fasalka: {assignedNames || '—'}</p>
                          <p>Tirada Ardayda: {studentCount}</p>
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-2">
                          <button
                            onClick={() => handleEditTeacher(t)}
                            className="inline-flex items-center justify-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm font-black text-blue-700"
                          >
                            <Edit size={16}/> Edit
                          </button>
                          <button
                            onClick={() => openDeleteTeacherModal(t)}
                            className="inline-flex items-center justify-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm font-black text-red-700"
                          >
                            <Trash2 size={16}/> Delete
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
              <div className="hidden md:block">
                <table className="w-full text-left table-fixed">
                  <colgroup>
                    <col className="w-[52px]" />
                    <col className="w-[220px]" />
                    <col className="w-[150px]" />
                    <col className="w-auto" />
                    <col className="w-[88px]" />
                    <col className="w-[132px]" />
                  </colgroup>
                  <thead>
                    <tr className="bg-[#052e16] text-white">
                      <th className="px-3 py-6 font-black uppercase text-[10px] tracking-widest text-center border-r border-white/15">#</th>
                      <th className="px-8 py-6 font-black uppercase text-[10px] tracking-widest border-r border-white/15">Macallin</th>
                      <th className="px-8 py-6 font-black uppercase text-[10px] tracking-widest border-r border-white/15">Phone</th>
                      <th className="px-8 py-6 font-black uppercase text-[10px] tracking-widest border-r border-white/15">Fasalka</th>
                      <th className="px-3 py-6 font-black uppercase text-[10px] tracking-widest text-center border-r border-white/15">Tirada Ardayda</th>
                      <th className="px-8 py-6 font-black uppercase text-[10px] tracking-widest text-center">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTeachers.length === 0 ? (
                      <tr>
                        <td colSpan="6" className="px-8 py-10 text-center text-slate-400">
                          Ma jiro macallin magacaa leh.
                        </td>
                      </tr>
                    ) : (
                      filteredTeachers.map((t, index) => {
                        const primaryClass = t.classId ? classById.get(t.classId) : null;
                        const assignedClasses = primaryClass ? [primaryClass] : (classesByTeacher.get(t.magaca) || []);
                        const assignedNames = assignedClasses.map((c) => c.magacaCarabiga).join(', ');
                        const uniqueAssignedStudents = new Set();
                        assignedClasses.forEach((classInfo) => {
                          (Array.isArray(classInfo?.ardayda) ? classInfo.ardayda : []).forEach((student) => {
                            const key = getStudentIdentityKey(student, classInfo.id);
                            if (key) uniqueAssignedStudents.add(key);
                          });
                        });
                        const studentCount = uniqueAssignedStudents.size;
                        return (
                          <tr key={t.id} className="hover:bg-slate-50 transition-colors">
                            <td className="px-3 py-5 text-center font-black text-slate-400 border-r border-slate-200">
                              {index + 1}
                            </td>
                            <td className="px-8 py-5 border-r border-slate-200">
                              <p className="font-black text-slate-800 truncate">{t.magaca}</p>
                            </td>
                            <td className="px-8 py-5 text-sm text-slate-600 border-r border-slate-200 whitespace-nowrap">
                              {t.phone || '—'}
                            </td>
                            <td className="px-8 py-5 text-sm text-slate-600 border-r border-slate-200" dir="rtl">
                              <span className="block truncate">{assignedNames || '—'}</span>
                            </td>
                            <td className="px-3 py-5 text-center font-black text-[#052e16] border-r border-slate-200">{studentCount}</td>
                            <td className="px-8 py-5">
                              <div className="flex justify-center gap-3">
                                <button
                                  onClick={() => handleEditTeacher(t)}
                                  className="p-3 text-blue-600 hover:bg-blue-50 rounded-xl transition-all cursor-pointer"
                                >
                                  <Edit size={18}/>
                                </button>
                                <button
                                  onClick={() => openDeleteTeacherModal(t)}
                                  className="p-3 text-red-600 hover:bg-red-50 rounded-xl transition-all cursor-pointer"
                                >
                                  <Trash2 size={18}/>
                                </button>
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {!isReportPreviewOpen && !isPrintModeActive && !mobileNavOpen && (
          <nav className="fixed bottom-0 inset-x-0 z-[60] border-t border-[#d4af37]/25 bg-[#052e16]/95 px-2 py-2 pb-[calc(env(safe-area-inset-bottom)+8px)] backdrop-blur-md md:hidden">
            <div className="grid grid-cols-4 gap-2">
              {adminTabs.map((tab) => (
                <button
                  key={`bottom_${tab.id}`}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-xl px-2 py-2 text-center text-[11px] font-black transition-all ${
                    activeTab === tab.id
                      ? 'bg-[#d4af37] text-[#052e16] shadow-lg shadow-[#d4af37]/20'
                      : 'text-[#f6e7a1]'
                  }`}
                  aria-current={activeTab === tab.id ? 'page' : undefined}
                >
                  <tab.icon size={16} className="mx-auto mb-1" />
                  {tab.label}
                </button>
              ))}
            </div>
          </nav>
        )}
      </main>

      {isReportPreviewOpen && reportPreviewModel && (
        <div className="report-preview-modal fixed inset-0 z-[240] bg-[#052e16]/70 backdrop-blur-md">
          <div className="report-preview-print min-h-full overflow-y-auto p-4 md:p-8">
            <div className="report-preview-page mx-auto w-full max-w-6xl overflow-hidden rounded-[2rem] border-2 border-[#d4af37] bg-white shadow-[0_40px_80px_-42px_rgba(5,46,22,0.9)]">
              <div className="report-preview-actions sticky top-0 z-10 border-b border-[#d4af37]/55 bg-[#052e16] px-5 py-4 md:px-8">
                <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
                  <div className="min-w-0">
                    <p className="text-[11px] font-black uppercase tracking-[0.2em] text-[#d4af37]/90">Preview Mode</p>
                    <h2 className="mt-1 text-lg font-black text-[#f6e7a1] md:text-2xl">{reportPreviewModel.title}</h2>
                    <p className="mt-1 text-xs font-bold text-[#f6e7a1]/75">Taariikh: {reportPreviewModel.dateLabel}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={reportButtonsDisabled}
                      onClick={() => {
                        const { label, records, reportDate, reportRange } = reportPreviewModel.pdfPayload;
                        void downloadAbsentReportPdf(label, records, reportDate, reportRange);
                      }}
                      className={`inline-flex items-center gap-2 rounded-xl border border-[#d4af37] px-4 py-2 text-xs font-black uppercase tracking-wider transition-all ${
                        reportButtonsDisabled
                          ? 'cursor-not-allowed bg-[#d4af37]/35 text-[#052e16]/80'
                          : 'bg-[#d4af37] text-[#052e16] hover:brightness-95'
                      }`}
                    >
                      <Download size={16} /> Soo deji (Download PDF)
                    </button>
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-2 rounded-xl border border-[#d4af37]/70 bg-transparent px-4 py-2 text-xs font-black uppercase tracking-wider text-[#f6e7a1] transition-all hover:bg-[#d4af37]/20"
                    >
                      <Printer size={16} /> Daabac (Print)
                    </button>
                    <button
                      type="button"
                      onClick={() => setReportPreviewType('')}
                      className="inline-flex items-center gap-2 rounded-xl border border-[#d4af37]/40 px-4 py-2 text-xs font-black uppercase tracking-wider text-[#f6e7a1]/85 transition-all hover:bg-white/10"
                    >
                      <X size={16} /> Xir
                    </button>
                  </div>
                </div>
              </div>

              <div className="space-y-6 bg-[#fffdf7] p-5 md:p-8">
                {REPORT_SESSION_ORDER.map((sessionValue) => {
                  const entries = reportPreviewModel.sessionEntries.get(sessionValue) || [];
                  const sectionTitle = reportPreviewModel.sessionTitles[sessionValue] || sessionValue;
                  const highlightRows = reportPreviewModel.thresholdValue > 0;
                  const isDailyPreview = reportPreviewModel.id === 'daily';

                  return (
                    <section
                      key={`preview_session_${reportPreviewModel.id}_${sessionValue}`}
                      className="overflow-hidden rounded-2xl border border-[#c5a028] bg-white"
                    >
                      <div className="border-b border-[#d4af37]/45 bg-[#f6e7a1]/35 px-4 py-3">
                        <h3 className="text-sm font-black text-[#052e16] md:text-base">{sectionTitle}</h3>
                      </div>
                      <div className="space-y-3 p-3 md:hidden">
                        {entries.length === 0 ? (
                          <div className="rounded-xl border border-slate-200 bg-white px-4 py-5 text-center text-sm font-semibold italic text-slate-500">
                            No critical absences for this period
                          </div>
                        ) : (
                          entries.map((entry, index) => (
                            <article
                              key={`preview_card_${sessionValue}_${entry.classId}_${entry.studentId}`}
                              className="rounded-2xl border border-[#d4af37]/35 bg-[#fffdf7] p-4"
                            >
                              <p className={`text-[10px] font-black uppercase tracking-widest ${highlightRows ? 'text-red-700' : 'text-[#052e16]'}`}>
                                #{index + 1}
                              </p>
                              <p className={`mt-1 text-base font-black ${highlightRows ? 'text-red-700' : 'text-[#052e16]'}`}>
                                {getReportStudentDisplayName(entry.studentName)}
                              </p>
                              <p className={`mt-2 text-xs font-bold ${highlightRows ? 'text-red-700' : 'text-slate-600'}`}>
                                Fasalka: {entry.className}
                              </p>
                              {!isDailyPreview && (
                                <p className={`mt-1 text-xs font-black ${highlightRows ? 'text-red-700' : 'text-[#052e16]'}`}>
                                  Tirada Maqnaanshiyaha: {entry.count}
                                </p>
                              )}
                            </article>
                          ))
                        )}
                      </div>
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full table-fixed border-collapse">
                          <colgroup>
                            <col className="w-[52px]" />
                            <col className={isDailyPreview ? 'w-[50%]' : 'w-[40%]'} />
                            <col className={isDailyPreview ? 'w-[50%]' : 'w-[38%]'} />
                            {!isDailyPreview && <col className="w-[142px]" />}
                          </colgroup>
                          <thead className="bg-[#052e16] text-[#f6e7a1]">
                            <tr>
                              <th className="border-r border-[#d4af37]/70 px-2 py-3 text-center text-[10px] font-black uppercase tracking-wider">#</th>
                              <th className="border-r border-[#d4af37]/70 px-3 py-3 text-left text-[10px] font-black uppercase tracking-wider">Liiska Ardayda</th>
                              <th className={`${isDailyPreview ? '' : 'border-r border-[#d4af37]/70 '}px-3 py-3 text-left text-[10px] font-black uppercase tracking-wider`}>Fasalka</th>
                              {!isDailyPreview && (
                                <th className="px-2 py-3 text-center text-[10px] font-black uppercase tracking-wider">Tirada Maqnaanshiyaha</th>
                              )}
                            </tr>
                          </thead>
                          <tbody>
                            {entries.length === 0 ? (
                              <tr>
                                <td colSpan={isDailyPreview ? 3 : 4} className="px-4 py-5 text-center text-sm font-semibold italic text-slate-500">
                                  No critical absences for this period
                                </td>
                              </tr>
                            ) : (
                              entries.map((entry, index) => (
                                <tr
                                  key={`preview_row_${sessionValue}_${entry.classId}_${entry.studentId}`}
                                  className={index % 2 === 0 ? 'bg-[#fffdf7]' : 'bg-white'}
                                >
                                  <td className={`border-r border-slate-200 px-2 py-2 text-center text-xs font-black ${highlightRows ? 'text-red-700' : 'text-[#052e16]'}`}>
                                    {index + 1}
                                  </td>
                                  <td className={`border-r border-slate-200 px-3 py-2 text-sm font-black ${highlightRows ? 'text-red-700' : 'text-[#052e16]'}`}>
                                    {getReportStudentDisplayName(entry.studentName)}
                                  </td>
                                  <td className={`${isDailyPreview ? '' : 'border-r border-slate-200 '}px-3 py-2 text-sm font-black ${highlightRows ? 'text-red-700' : 'text-slate-700'}`}>
                                    {`Fasalka: ${entry.className}`}
                                  </td>
                                  {!isDailyPreview && (
                                    <td className={`px-2 py-2 text-center text-xs font-black ${highlightRows ? 'text-red-700' : 'text-[#052e16]'}`}>
                                      {entry.count}
                                    </td>
                                  )}
                                </tr>
                              ))
                            )}
                          </tbody>
                        </table>
                      </div>
                    </section>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* STUDENT DELETE CONFIRMATION MODAL */}
      {studentDeleteTarget && (
        <div className="fixed inset-0 bg-[#052e16]/60 backdrop-blur-md z-[112] flex items-center justify-center p-6 animate-in fade-in zoom-in duration-300">
          <div className="bg-white w-full max-w-md rounded-[2.5rem] p-8 shadow-2xl border-t-8 border-red-500">
            <h2 className="text-2xl font-black text-[#052e16] mb-3 tracking-tight">
              Xaqiijin Tirtirid
            </h2>
            <p className="text-slate-600 font-semibold mb-2">
              Ma hubtaa inaad tirtirto ardaygan?
            </p>
            {studentDeleteTarget?.studentName ? (
              <p className="text-sm font-bold text-slate-500 mb-8">
                {capitalizeName(studentDeleteTarget.studentName)}
              </p>
            ) : (
              <div className="mb-8" />
            )}
            <div className="flex gap-4">
              <button
                type="button"
                onClick={closeDeleteStudentModal}
                className="flex-1 py-3.5 rounded-2xl font-black text-slate-500 hover:bg-slate-100 transition-all cursor-pointer"
              >
                Iska daa
              </button>
              <button
                type="button"
                onClick={confirmDeleteStudent}
                className="flex-1 bg-red-600 text-white py-3.5 rounded-2xl font-black shadow-xl shadow-red-600/20 hover:bg-red-700 transition-all cursor-pointer"
              >
                Haa, Tirtir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TEACHER DELETE CONFIRMATION MODAL */}
      {teacherDeleteTarget && (
        <div className="fixed inset-0 bg-[#052e16]/60 backdrop-blur-md z-[110] flex items-center justify-center p-6 animate-in fade-in zoom-in duration-300">
          <div className="bg-white w-full max-w-md rounded-[2.5rem] p-8 shadow-2xl border-t-8 border-red-500">
            <h2 className="text-2xl font-black text-[#052e16] mb-3 tracking-tight">
              Xaqiijin Tirtirid
            </h2>
            <p className="text-slate-600 font-semibold mb-8">
              Ma hubtaa inaad tirtirto macallinkan?
            </p>
            <div className="flex gap-4">
              <button
                type="button"
                onClick={closeDeleteTeacherModal}
                className="flex-1 py-3.5 rounded-2xl font-black text-slate-500 hover:bg-slate-100 transition-all cursor-pointer"
              >
                Iska daa
              </button>
              <button
                type="button"
                onClick={confirmDeleteTeacher}
                className="flex-1 bg-red-600 text-white py-3.5 rounded-2xl font-black shadow-xl shadow-red-600/20 hover:bg-red-700 transition-all cursor-pointer"
              >
                Haa, Tirtir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL */}
      {showModal && (
        <div className="fixed inset-0 bg-[#052e16]/60 backdrop-blur-md z-[100] flex items-center justify-center p-6 animate-in fade-in zoom-in duration-300">
          <div className="bg-white w-full max-w-lg rounded-[3rem] p-10 shadow-2xl relative border-t-8 border-[#d4af37]">
            <h2 className="text-3xl font-black text-[#052e16] mb-8 tracking-tight">
              {studentAction === 'transfer'
                ? 'Wareeji Arday'
                : editingStudent
                  ? 'Update Information'
                  : 'Diiwaangeli Arday'}
            </h2>
            <form onSubmit={handleSaveStudent} className="space-y-6">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-2">Full Name</label>
                <input 
                  type="text" 
                  value={formData.magaca} 
                  onChange={(e) => setFormData({...formData, magaca: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 focus:outline-none focus:ring-4 focus:ring-[#d4af37]/20 focus:bg-white transition-all font-bold" 
                  placeholder="Geli magaca oo saddexan"
                  disabled={studentAction === 'transfer'}
                  required 
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-2">Select Class</label>
                <select 
                  value={formData.fasalkaId} 
                  onChange={(e) => setFormData({...formData, fasalkaId: e.target.value})}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 font-bold text-sm"
                  disabled={studentAction === 'edit'}
                >
                  {sortedClasses.map((f) => (
                    <option key={f.id} value={f.id}>{f.magacaCarabiga}</option>
                  ))}
                </select>
              </div>
              <div className="flex gap-4 mt-10">
                <button type="button" onClick={() => setShowModal(false)} className="flex-1 py-4 rounded-2xl font-black text-slate-400 hover:bg-slate-100 transition-all">Ka Noqo</button>
                <button type="submit" className="flex-1 bg-[#052e16] text-[#d4af37] py-4 rounded-2xl font-black shadow-xl shadow-[#052e16]/20 hover:scale-105 active:scale-95 transition-all">
                  {editingStudent ? 'Save Changes' : 'Diiwaangeli'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TEACHER MODAL */}
      {showTeacherModal && (
        <div className="fixed inset-0 bg-[#052e16]/60 backdrop-blur-md z-[100] flex items-center justify-center p-6 animate-in fade-in zoom-in duration-300">
          <div className="bg-white w-full max-w-lg rounded-[3rem] p-10 shadow-2xl relative border-t-8 border-[#d4af37]">
            <h2 className="text-3xl font-black text-[#052e16] mb-8 tracking-tight">
              {editingTeacher ? 'Cusboonaysii Macallin' : 'Diiwaangeli Macallin'}
            </h2>
            <form onSubmit={editingTeacher ? handleUpdateTeacher : handleAddTeacher} className="space-y-6">
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-2">Full Name</label>
                <input
                  type="text"
                  value={teacherForm.magaca}
                  onChange={(e) => setTeacherForm({ ...teacherForm, magaca: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 focus:outline-none focus:ring-4 focus:ring-[#d4af37]/20 focus:bg-white transition-all font-bold"
                  placeholder="Geli magaca macallinka"
                  required
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-2">Phone</label>
                <input
                  type="tel"
                  value={teacherForm.phone}
                  onChange={(e) => setTeacherForm({ ...teacherForm, phone: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 font-bold text-sm"
                  placeholder="063......"
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-2">Class Name (Arabic)</label>
                <input
                  type="text"
                  value={teacherForm.classArabic}
                  onChange={(e) => setTeacherForm({ ...teacherForm, classArabic: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 font-bold text-sm text-right"
                  placeholder="مثال: فصل عمر بن الخطاب"
                  dir="rtl"
                  lang="ar"
                  disabled={!!editingTeacher}
                  required={!editingTeacher}
                />
              </div>
              <div>
                <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest mb-2 px-2">Shift</label>
                <div className="flex flex-col sm:flex-row gap-3">
                  {['Galin Hore', 'Galin Danbe'].map((shift) => (
                    <label
                      key={shift}
                      className={`flex items-center gap-2 rounded-2xl border px-4 py-3 font-bold text-sm transition-all ${
                        teacherForm.shift === shift
                          ? 'border-[#052e16] bg-[#052e16]/5 text-[#052e16]'
                          : 'border-slate-200 text-slate-500'
                      }`}
                    >
                      <input
                        type="radio"
                        name="teacherShift"
                        value={shift}
                        checked={teacherForm.shift === shift}
                        onChange={(e) => setTeacherForm({ ...teacherForm, shift: e.target.value })}
                      />
                      {shift}
                    </label>
                  ))}
                </div>
              </div>
              <div className="flex gap-4 mt-10">
                <button
                  type="button"
                  onClick={() => {
                    setShowTeacherModal(false);
                    setEditingTeacher(null);
                    setTeacherForm({ magaca: '', phone: '', classArabic: '', shift: 'Galin Hore' });
                  }}
                  className="flex-1 py-4 rounded-2xl font-black text-slate-400 hover:bg-slate-100 transition-all"
                >
                  Ka Noqo
                </button>
                <button
                  type="submit"
                  className="flex-1 bg-[#052e16] text-[#d4af37] py-4 rounded-2xl font-black shadow-xl shadow-[#052e16]/20 hover:scale-105 active:scale-95 transition-all"
                >
                  {editingTeacher ? 'Cusboonaysii' : 'Diiwaangeli'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminDashboard;
