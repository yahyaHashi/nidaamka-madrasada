<p align="center">
  <img src="docs/banner-green-gold.webp" alt="Green and gold gradient banner: Every register. Every lesson. beside a tilted phone showing the Nidaamka Madrasada teacher dashboard" width="100%" />
</p>

<p align="center">
  <sub><strong>XAADIRISKA ARDAYDA</strong> &nbsp;·&nbsp; <strong>HORUMARKA CASHARKA</strong> &nbsp;·&nbsp; <strong>MAAMULKA FASALLADA</strong></sub>
</p>

# The register, reimagined

**Nidaamka Madrasada** is the school system built for **Malcaamada Muscab**, a Qur'an memorization school. Teachers take the daily register from a phone, log each student's surah progress as they go, and the head teacher watches all nine classes come in live — morning shift and afternoon shift, online or off.

No paper sheets. No chasing the office at the end of the day. Just one calm green register that travels in a pocket.

| The register card | |
| --- | --- |
| **School** | Malcaamada Muscab · *Muscab System* |
| **Scope** | 9 classes · 249 students · Galin Hore & Galin Dambe |
| **Built with** | React 19 · Vite 7 · Tailwind CSS 4 · Firebase Auth + Firestore · custom PWA service worker |
| **Modes** | Local demo mode with synthetic fixtures, or cloud mode with Firestore sync |
| **Reports** | PDF class rosters, per-class absentee reports, and print previews |

## What the system does

### For teachers

- **Daily attendance, one tap per student.** Mark each student `Jooga` (present) or `Maqan` (absent), watch the four totals — total, present, absent, remaining — tick toward zero, and filter to `la xaadirin` to catch anyone still unmarked.
- **One submission per class, per session, per day.** `KAYDI` unlocks only when everyone is marked; once submitted, the record is locked and the teacher sees a confirmation instead of a duplicate form.
- **Qur'an lesson progress.** Choose a surah, note how much was covered (for example *"1 bog, 5 aayadood"*), then tap `Gartay` (mastered) or `Garan Waayay` (not yet). Every tap auto-saves per student, and the dashboard keeps a running count of mastered, struggling, and pending learners.
- **Local-first saving.** Records are written locally first and synced to Firestore when a connection is available, so a weak signal in a classroom never loses the register.

### For the head teacher

- **Live dashboard.** Total enrolment, classes attended and remaining, absentees for the day, and a per-class status board showing which teachers have submitted and at what time.
- **Teacher management.** Search, add, edit, or remove teachers across both shifts, with each teacher's class, student count, and phone number.
- **Student management.** Add, edit, transfer, or remove students class by class, with fast name search across the whole school.
- **Reports and PDFs.** Pick any date, see completed versus pending classes and the absentees in every class, export class rosters as PDFs, and preview, download, or print a formatted absence report. (PDF text is normalized to Latin script for `pdfmake`; the on-screen reports keep the Arabic class names.)

### Everywhere else

- **Installable PWA.** A web manifest, bundled icons, install guidance for Android and iOS, and a production service worker that caches the app shell for offline use.
- **Role-aware routing.** Teachers land on their own hub (`/dashboard-home`) with access to their register and lesson log; admins land on `/admin`. Firestore rules enforce the same boundaries server-side.
- **Bilingual-friendly UI.** Somali interface copy, right-to-left Arabic class names, and bundled Amiri, Cairo, and Roboto fonts that keep Arabic text crisp on screen and support PDF export.

## Screenshots

> All students, teachers, and records below are **synthetic demo data** generated for this repository.

<p align="center">
  <img src="docs/screenshots/attendance.webp" alt="Daily attendance register with 30 students, 26 present, 4 absent, Jooga and Maqan buttons, and the KAYDI save bar" width="100%" />
</p>
<p align="center"><sub><strong>Daily register.</strong> Every student marked <code>Jooga</code> or <code>Maqan</code>, live totals in the header, and <code>KAYDI</code> ready at the bottom.</sub></p>

| Teacher hub | Lesson progress |
| :---: | :---: |
| <img src="docs/screenshots/teacher-home.webp" alt="Teacher home screen with cards for daily attendance and lesson progress" /> | <img src="docs/screenshots/lesson-progress.webp" alt="Lesson progress table with surah input, progress amount, and Gartay / Garan Waayay buttons" /> |
| **Main hub.** Two tasks, one tap away. | **Lesson log.** Surah, amount covered, and instant save. |

| Submitted & locked | Admin dashboard |
| :---: | :---: |
| <img src="docs/screenshots/attendance-saved.webp" alt="Attendance confirmation screen with a green check and messaged sent to the head teacher" /> | <img src="docs/screenshots/admin-dashboard.webp" alt="Admin live dashboard showing 249 students, attendance counts, and per-class live status" /> |
| **Saved.** One complete record per class and session. | **Live office.** Who has submitted, who is still pending. |

| Teachers | Students |
| :---: | :---: |
| <img src="docs/screenshots/admin-teachers.webp" alt="Admin teachers table listing nine demo teachers, their classes, and student counts" /> | <img src="docs/screenshots/admin-students.webp" alt="Admin students view with search and class groupings" /> |
| **Staff list.** Both shifts, class assignments, and contact fields. | **Enrolment.** Search, add, edit, and transfer students. |

| Reports | Sign in |
| :---: | :---: |
| <img src="docs/screenshots/admin-reports.webp" alt="Admin reports page with class status, absentees by class, and roster PDF export" /> | <img src="docs/screenshots/login.webp" alt="Login screen for Malcaamada Muscab with username/email and passphrase fields" /> |
| **Reports.** Daily status, absentees, PDFs, and print preview. | **Welcome.** Username or email plus passphrase. |

### On a phone

| Sign in | Teacher hub | Daily register |
| :---: | :---: | :---: |
| <img src="docs/screenshots/mobile-login.webp" alt="Mobile login screen" width="240" /> | <img src="docs/screenshots/mobile-home.webp" alt="Mobile teacher hub" width="240" /> | <img src="docs/screenshots/mobile-attendance.webp" alt="Mobile attendance list with Jooga and Maqan controls" width="240" /> |

## Try the demo

With no `.env` file, the app runs in **offline demo mode** — no Firebase keys needed. Run `npm run dev` and sign in with one of the clearly marked demo accounts below.

| Role | Username | Passphrase | Lands on |
| --- | --- | --- | --- |
| Teacher (Galin Hore) | `axmed` | `DemoTeacher1!` | `/dashboard-home` |
| Head teacher / admin | `maamulaha` | `DemoAdmin1!` | `/admin` |

Eight more demo teacher accounts (`hodan`, `saleebaan`, `amran`, `xasan`, `cabdi`, `maryan`, `sahra`, `tawfiiq`) follow the same pattern — `DemoTeacher2!` through `DemoTeacher9!` — one per class across both shifts. They exist for local testing only; see [Privacy & demo data](#privacy--demo-data).

## Run it locally

Requires **Node.js 20+** (Vite 7).

```bash
npm install
npm run dev        # start the dev server
npm run build      # production build in dist/
npm run preview    # serve the production build locally
npm run lint       # run ESLint
```

With no `.env` file present, the app uses the bundled demo roster and demo accounts, and stores changes in `localStorage`. Copy `.env.example` to `.env` only when you want to connect a real Firebase project.

## Connect Firebase (optional)

Cloud mode adds Firebase Auth (email/password), Firestore, and a persistent multi-tab offline cache.

1. Create a Firebase project and enable **Authentication → Email/Password**.
2. Copy `.env.example` to `.env` and fill in the client config from Project settings:

   ```dotenv
   VITE_FIREBASE_API_KEY=
   VITE_FIREBASE_AUTH_DOMAIN=
   VITE_FIREBASE_PROJECT_ID=
   VITE_FIREBASE_STORAGE_BUCKET=
   VITE_FIREBASE_MESSAGING_SENDER_ID=
   VITE_FIREBASE_APP_ID=
   VITE_FIREBASE_SCHOOL_ID=default_school
   VITE_DEFAULT_LOGIN_DOMAIN=school.local
   ```

   `VITE_DEFAULT_LOGIN_DOMAIN` is the fallback domain used to turn a username into a login email until a username lookup exists in `public_usernames`.

3. Firestore data lives under one school document:

   ```text
   schools/{schoolId}/users/{uid}              profiles + roles (teacher | admin)
   schools/{schoolId}/public_usernames/{name}  { "email": "login@example.com" }
   schools/{schoolId}/classes/{classId}        class name in Arabic, shift, teacher
   schools/{schoolId}/teachers/{teacherId}
   schools/{schoolId}/students/{studentId}
   schools/{schoolId}/attendance/{recordId}    one locked record per class/date/session
   schools/{schoolId}/lesson_logs/{recordId}   per-student surah progress entries
   ```

   When an admin opens the dashboard, the app syncs `public_usernames` from `users` so teachers can keep signing in with a username. To publish the security rules in [`firestore.rules`](firestore.rules) — which scope teachers to their own classes — and deploy the built site:

   ```bash
   npx firebase deploy --only firestore:rules
   npm run build && npx firebase deploy --only hosting
   ```

4. **Changing passphrases?** [`scripts/migrate-auth-passphrases.mjs`](scripts/migrate-auth-passphrases.mjs) updates Firebase Auth passphrases and username lookup docs from a local JSON plan. Copy the template, fill it in (the real plan file is gitignored), and dry-run first:

   ```bash
   cp scripts/passphrase-plan.example.json scripts/passphrase-plan.json
   npm run migrate:passphrases -- --school-id default_school
   npm run migrate:passphrases -- --school-id default_school --apply
   ```

## Privacy & demo data

This repository is a sanitized public showcase, and it is built to stay that way:

- **Every student and teacher name is synthetic.** The nine classes, Arabic class names, shifts, and original enrolment counts are kept, but all 249 student records were regenerated as demo fixtures with IDs `1001`–`1249`.
- **Demo passphrases are intentionally public** (`DemoTeacher1!` … `DemoTeacher9!`, `DemoAdmin1!`) and work only in local fallback mode. Real deployments use Firebase Auth; never reuse these credentials.
- **Nothing personal or secret is tracked.** `.gitignore` excludes `.env*` (except `.env.example`), `.secrets/`, Firebase service-account files, spreadsheets and Word documents (`*.docx`, `*.csv`, `*.xlsx`), Python caches, font archives, and local passphrase plans (`scripts/passphrase-plan.json`). Only the placeholder `scripts/passphrase-plan.example.json` is committed.
- **School branding is kept on purpose.** The Malcaamada Muscab name, logo, and Arabic class names are public presentation assets, not student data.
- **Teacher guide included.** [`docs/Teacher_User_Manual.md`](docs/Teacher_User_Manual.md) walks through the daily attendance workflow, common messages, and data-integrity rules, with no real account details.

## Project map

```text
src/
  Pages/
    Login.jsx              username/email sign-in with show/hide passphrase
    DashboardHome.jsx      teacher hub for the two daily tasks
    AdminDashboard.jsx     live dashboard, teachers, students, reports & PDFs
  components/
    AttendanceTable.jsx    daily register, filters, locks, local-first save
    LessonProgressTable.jsx  surah log with auto-save statuses
    PwaInstallBanner.jsx   Android/iOS install guidance
  services/
    authService.js         Firebase Auth + local demo fallback
    schoolDataService.js   Firestore/localStorage data layer & sync
  data/
    classData.js           synthetic 9-class demo roster
    users.js               public demo accounts (local mode only)
    quranSurahs.js         114-surah reference list
  lib/firebase.js          Firebase client + persistent cache setup
public/
  sw.js                    production service worker (app shell + runtime cache)
  manifest.webmanifest     PWA metadata and icons
  fonts/                   Amiri, Cairo, Roboto (OFL)
firestore.rules            role-based Firestore security rules
scripts/
  migrate-auth-passphrases.mjs
docs/
  Teacher_User_Manual.md
  screenshots/
```

## More projects

Four other products from the same workbench — an architecture studio’s digital front door, a construction company’s site, a study planner, and a local-only focus extension.

<table width="100%">
  <tr>
    <td width="48%" valign="top">
      <a href="https://yahyahashi.github.io/qarni-architects-website/"><img src="docs/projects/qarni-architects.webp" alt="Qarni Architects home page in dark mode, with a contemporary living-room render" width="100%"></a>
      <br><br>
      <a href="https://yahyahashi.github.io/qarni-architects-website/"><strong>Qarni Architects ↗</strong></a><br>
      <sub><strong>Architecture studio website</strong> · Next.js 16 · Tailwind CSS · GSAP · <a href="https://github.com/yahyaHashi/qarni-architects-website">source</a></sub>
      <br><br>
      A six-route digital front door for a Hargeisa practice — service studies, a project explorer, light and dark modes, and a draggable 3D residence model.
    </td>
    <td width="4%"></td>
    <td width="48%" valign="top">
      <a href="https://yahyahashi.github.io/HoobaanConstructionCompany_Website/"><img src="docs/projects/hoobaan-construction.webp" alt="Hoobaan Construction Company home page with the headline Building Your Vision" width="100%"></a>
      <br><br>
      <a href="https://yahyahashi.github.io/HoobaanConstructionCompany_Website/"><strong>Hoobaan Construction ↗</strong></a><br>
      <sub><strong>Construction company website</strong> · HTML · Tailwind CSS · Vanilla JS · GSAP · <a href="https://github.com/yahyaHashi/HoobaanConstructionCompany_Website">source</a></sub>
      <br><br>
      A five-page site for a Hargeisa builder — team, services, real project galleries, video showcases, and an “Adna Dhiso” brief that opens ready-to-send in WhatsApp.
    </td>
  </tr>
  <tr><td colspan="3"><br><br></td></tr>
  <tr>
    <td width="48%" valign="top">
      <a href="https://stride-chi-plum.vercel.app"><img src="docs/projects/stride-learning-planner.webp" alt="Stride dashboard with a welcome card, level, XP, streak, active course, and daily learning goal" width="100%"></a>
      <br><br>
      <a href="https://stride-chi-plum.vercel.app"><strong>Stride ↗</strong></a><br>
      <sub><strong>Study planner &amp; learning community</strong> · Next.js · TypeScript · Supabase · <a href="https://github.com/yahyaHashi/stride-learning-planner">source</a></sub>
      <br><br>
      A calm study planner for courses on any platform — dated sessions, a focus timer, learning history, streaks, and study circles.
    </td>
    <td width="4%"></td>
    <td width="48%" valign="top">
      <a href="https://github.com/yahyaHashi/tabfreezer"><img src="docs/projects/tabfreezer.webp" alt="TabFreezer popup with a focus prompt, session lengths, and Start focus session button" width="100%"></a>
      <br><br>
      <a href="https://github.com/yahyaHashi/tabfreezer"><strong>TabFreezer ↗</strong></a><br>
      <sub><strong>Local-only focus extension</strong> · WXT · TypeScript · Chrome + Firefox</sub>
      <br><br>
      Freeze every tab except the one you’re focusing on; the rest wait behind a calm “on ice” shield until the timer ends.
    </td>
  </tr>
</table>

## Credits

Built by **Yahye Abdi Hashi** — Software Engineer.

- GitHub: [@yahyaHashi](https://github.com/yahyaHashi)
- LinkedIn: [yahyahashi](https://www.linkedin.com/in/yahyahashi/)
- Email: [yahyeabdihashi189@gmail.com](mailto:yahyeabdihashi189@gmail.com)

Bundled fonts (Amiri, Cairo, Roboto) are distributed under the SIL Open Font License; see [`public/fonts/OFL.txt`](public/fonts/OFL.txt).
