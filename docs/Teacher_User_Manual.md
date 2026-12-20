# Teacher User Manual

## Muscab System

This guide is for teachers who take daily attendance in the Muscab System.

## 1. Purpose

- Mark each student as `Jooga` (Present) or `Maqan` (Absent).
- Submit one complete attendance record per class, per day, per session.
- Avoid duplicate or incomplete submissions.

## 2. Visual Workflow

```mermaid
flowchart TD
    A["Open App"] --> B["Login (Username/Email + Passphrase)"]
    B --> C["Teacher Dashboard Opens"]
    C --> D["Confirm Class + Session (Galin)"]
    D --> E["Tap Bilow shaqada (if welcome modal appears)"]
    E --> F["Mark each student: Jooga or Maqan"]
    F --> G["Check remaining count = 0"]
    G --> H["Tap KAYDI"]
    H --> I["Success message: Xaadiriska waxa loo diray maamulaha"]
    I --> J["Attendance becomes locked for that class/date/session"]
```

## 3. Screen Map (Visual)

### Login Screen

```text
+---------------------------------------------------------+
|                        LOGO                             |
|                   Kusoo dhawoow                         |
|                                                         |
|  Username Ama Email [___________________________]       |
|  Passphrase         [___________________________]       |
|                                                         |
|                 [        LOGIN        ]                 |
+---------------------------------------------------------+
```

### Attendance Screen

```text
+---------------------------------------------------------+
| Class Name | Teacher Name | Stats: Total/Jooga/Maqan   |
+---------------------------------------------------------+
| Search: [Raadi magaca ardayga...]                       |
| Filter: [Dhammaan] [la xaadirin]                        |
+---------------------------------------------------------+
| 1. Student Name                  [Jooga] [Maqan]        |
| 2. Student Name                  [Jooga] [Maqan]        |
| ...                                                     |
+---------------------------------------------------------+
|                      [  KAYDI  ]                        |
+---------------------------------------------------------+
```

## 4. Daily Steps

1. Open the app and login with your username/email and passphrase.
2. Confirm the class and session (`Galin`) shown in the teacher page.
3. If a welcome modal appears, tap `Bilow shaqada`.
4. For every student, tap either `Jooga` or `Maqan`.
5. Use `la xaadirin` filter to find students you have not marked yet.
6. Continue until remaining students = `0`.
7. Tap `KAYDI`.
8. Confirm success message: `Xaadiriska waxa loo diray maamulaha`.

## 5. Data Integrity Rules (Important)

- Submission is locked after successful save for the same `class + date + session`.
- `KAYDI` should only be used when all students are marked.
- Duplicate submit is blocked by existing-submission checks.
- Local-first save is used, then cloud sync follows.
- If cloud/network is slow, local record is still retained and synced.

## 6. Common Messages and What to Do

- `Username-ka ama Passphrase-ka aad gelisay waa khalad!`
  Action: Re-check credentials, then try again.
- `Khalad ayaa dhacay. Fadlan mar kale isku day.`
  Action: Check internet, retry save once.
- `Xaadiriska waxa loo diray maamulaha`
  Action: No further action needed for that class/session.
- `Macalin/Macalimad waad xaadirisay maanta mahadsanid!`
  Action: Attendance already submitted and locked.

## 7. Best Practices for Teachers

- Always complete all students before tapping `KAYDI`.
- Use search for fast lookup of late arrivals.
- Use `la xaadirin` before save to avoid missed students.
- Do not share your passphrase.
- If you switch device, confirm same class/session before marking.

## 8. Recommended Screenshot Set (for training handout)

Add these screenshots under `docs/images/teacher/` if you want a printable manual with system images:

1. `01-login-screen.png`
2. `02-dashboard-header-class-session.png`
3. `03-student-row-jooga-maqan-buttons.png`
4. `04-unmarked-filter.png`
5. `05-save-button-complete-state.png`
6. `06-success-confirmation-message.png`
7. `07-locked-after-submit.png`

You can then insert them into this manual where needed.

